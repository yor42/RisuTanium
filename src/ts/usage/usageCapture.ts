import { DBState } from '../stores.svelte'
import { ChatTokenizer, encodeWithTokenizer, tokenize } from '../tokenizer'
import type { OpenAIChat } from '../process/index.svelte'
import type { requestDataResponse, StreamResponseChunk } from '../process/request/request'
import type { ReplyUsageContext } from '../nativeReply/blob'
import { recordDailyUsage } from './usageDaily'
import { recordUsage } from './usageLedger'
import { createUsageMeter } from './usageMeter'
import { usagePurposeOf } from './usagePurpose'
import { applyUsageRetention } from './usageRetention'
import type { TokenUsage, UsageEntry, UsageMeterState, UsageMode, UsagePurpose } from './usageTypes'

/**
 * Usage capture of one `requestChatDataMain` attempt. Invariants:
 *  - It never throws into a request, never delays it and never changes its result: a stream is wrapped by a
 *    pass-through that forwards the same chunk objects, the same error object and the same cancel reason.
 *  - An attempt settles at most once. Reported usage is recorded at once; the estimate for an attempt without
 *    reported usage runs afterwards and is never awaited by the request.
 *  - A failed attempt (a `fail` result, a throw, a stream that errored, or an attempt the provider parser marked
 *    failed) is counted only when it holds reported usage. A user Stop is not a failure and falls back to the estimate.
 */

/** What capture reads from the request argument; `RequestDataArgumentExtended` satisfies it. */
export interface UsageCaptureArg {
    usageMeter?: UsageMeterState
    usagePurpose?: UsagePurpose
    usageInputEstimate?: number
    mainSend?: boolean
    previewBody?: boolean
    aiModel?: string
    formated?: OpenAIChat[]
    usageSink?: (entry: UsageSinkEntry) => void
    usageProgress?: (soFar: TokenUsage) => void
    /** Set by the entry gate of a pinned request: the fallback estimate counts locally and never calls a global tokenizer. */
    usageLocalOnly?: boolean
    /** Set by the entry gate of a pinned `reverse_proxy` request: the request model its ledger label carries. */
    usageRequestModel?: string
}

/** One settled attempt as a sink sees it: the ledger's model label plus what the ledger recorded. */
export interface UsageSinkEntry {
    modelKey: string
    reported: TokenUsage | null
    estimated: { input: number, output: number } | null
}

type Settlement = 'finished' | 'failed'

/**
 * Starts a fresh meter on the argument: a meter left by an earlier attempt on a reused argument is never reused.
 * With `usageProgress` set, each report is followed by a call with the running sum; that call never throws into the provider.
 */
export function beginUsageCapture(arg: UsageCaptureArg): UsageMeterState {
    const meter = createUsageMeter()
    const progress = arg.usageProgress
    if (progress) {
        const report = meter.report.bind(meter)
        meter.report = (usage: TokenUsage): void => {
            report(usage)
            try {
                const soFar = meter.reported()
                if (soFar !== null) {
                    progress(soFar)
                }
            } catch (error) {}
        }
    }
    arg.usageMeter = meter
    return meter
}

/** The ledger's model label: routed entries carry the model they route to. */
export function usageModelKey(aiModel: string, db: {
    openrouterRequestModel?: string
    customProxyRequestModel?: string
    nanogptRequestModel?: string
    ollamaModel?: string
    ollamaCloudModel?: string
} | undefined, requestModel?: string): string {
    switch (aiModel) {
        case 'openrouter': return `openrouter>${db?.openrouterRequestModel ?? ''}`
        case 'reverse_proxy': return `reverse_proxy>${requestModel ?? db?.customProxyRequestModel ?? ''}`
        case 'nanogpt': return `nanogpt>${db?.nanogptRequestModel ?? ''}`
        case 'ollama-hosted': return `ollama>${db?.ollamaModel ?? ''}`
        case 'ollama-cloud': return `ollama>${db?.ollamaCloudModel ?? ''}`
        default: return aiModel
    }
}

function textOfMultiline(result: [string, string][]): string {
    return result.map((pair) => pair[1]).join('\n')
}

/** The size of `text` by the bundled `tik` tokenizer alone: no remote count and no account is reached. */
async function localTokenCount(text: string): Promise<number> {
    return (await encodeWithTokenizer(text, 'tik')).length
}

async function estimateTokens(inputEstimate: number | undefined, formated: OpenAIChat[] | undefined, text: string, localOnly: boolean): Promise<{ input: number, output: number } | null> {
    try {
        let input = inputEstimate
        if (input === undefined) {
            input = 0
            if (localOnly) {
                for (const chat of formated ?? []) {
                    input += (await localTokenCount(chat.content)) + 4
                }
            }
            else {
                const tokenizer = new ChatTokenizer(0, 'noName')
                for (const chat of formated ?? []) {
                    input += await tokenizer.tokenizeChat(chat)
                }
            }
        }
        const output = text ? (localOnly ? await localTokenCount(text) : await tokenize(text)) : 0
        return { input, output }
    } catch (error) {
        return null
    }
}

/** Everything the settle step reads off the argument, taken synchronously so a later change to it cannot leak in. */
function snapshotAttempt(arg: UsageCaptureArg, mode: UsageMode) {
    const db = DBState.db
    return {
        meter: arg.usageMeter,
        modelKey: usageModelKey(arg.aiModel ?? '', db, arg.usageRequestModel),
        purpose: usagePurposeOf(arg, mode),
        inputEstimate: arg.usageInputEstimate,
        localOnly: arg.usageLocalOnly === true,
        formated: arg.formated,
        sink: arg.usageSink,
    }
}

type Attempt = ReturnType<typeof snapshotAttempt>

function record(attempt: Attempt, entry: Pick<UsageEntry, 'reported' | 'estimated'>): void {
    try {
        const now = new Date()
        // Pruning first frees room under the key cap; in an unchanged month this is one string compare.
        applyUsageRetention(DBState.db, now)
        recordUsage(DBState.db?.statics, { modelKey: attempt.modelKey, purpose: attempt.purpose, ...entry }, now)
        // Last in the same `try`: a throw above writes no daily key, and nothing follows to need its own guard.
        recordDailyUsage(DBState.db?.statics, { modelKey: attempt.modelKey, purpose: attempt.purpose, ...entry }, now)
    } catch (error) {}
    try {
        attempt.sink?.({ modelKey: attempt.modelKey, reported: entry.reported, estimated: entry.estimated })
    } catch (error) {}
}

function finishAttempt(attempt: Attempt, how: Settlement, outputText: string): void {
    try {
        const reported = attempt.meter?.reported() ?? null
        if (reported !== null) {
            record(attempt, { reported, estimated: null })
            return
        }
        if (how === 'failed' || attempt.meter?.failed()) {
            return
        }
        void estimateTokens(attempt.inputEstimate, attempt.formated, outputText, attempt.localOnly)
            .then((estimated) => record(attempt, { reported: null, estimated }))
            .catch(() => {})
    } catch (error) {}
}

/**
 * Settles the usage of a reply that was recovered from a native record, once. The model and the input estimate come from
 * the record's blob, never from the current settings; the purpose is the main send's, the only one that owns records. The
 * rules are the live ones: reported usage if the replay found any, else an estimate unless `how` is `failed`. It never throws.
 */
export function settleRecoveredUsage(context: ReplyUsageContext, meter: UsageMeterState, how: Settlement, outputText: string): void {
    try {
        finishAttempt({
            meter,
            modelKey: context.modelKey,
            purpose: 'chat',
            inputEstimate: context.inputEstimate,
            localOnly: false,
            formated: undefined,
            sink: undefined,
        }, how, outputText)
    } catch (error) {}
}

/** Pass-through of `inner`. Pull-based with no read-ahead; settles exactly once on close, error or cancel. */
function wrapStream(inner: ReadableStream<StreamResponseChunk>, settle: (how: Settlement, lastText: string) => void): ReadableStream<StreamResponseChunk> {
    const reader = inner.getReader()
    let lastText = ''
    let settled = false
    const settleOnce = (how: Settlement) => {
        if (settled) {
            return
        }
        settled = true
        try {
            settle(how, lastText)
        } catch (error) {}
    }
    return new ReadableStream<StreamResponseChunk>({
        async pull(controller) {
            let read: ReadableStreamReadResult<StreamResponseChunk>
            try {
                read = await reader.read()
            } catch (error) {
                settleOnce('failed')
                controller.error(error)
                return
            }
            if (read.done) {
                settleOnce('finished')
                controller.close()
                return
            }
            try {
                lastText = read.value?.['0'] ?? lastText
            } catch (error) {}
            controller.enqueue(read.value)
        },
        cancel(reason) {
            settleOnce('finished')
            return reader.cancel(reason)
        },
    }, { highWaterMark: 0 })
}

/**
 * Settles the attempt that produced `result` and returns the result the request hands on: the same object unless it
 * is a stream, which is replaced by the pass-through. A `previewBody` attempt is never recorded.
 */
export function settleUsage(arg: UsageCaptureArg, mode: UsageMode, result: requestDataResponse): requestDataResponse {
    try {
        if (arg.previewBody || !arg.usageMeter) {
            return result
        }
        const attempt = snapshotAttempt(arg, mode)
        switch (result.type) {
            case 'streaming':
                return { ...result, result: wrapStream(result.result, (how, lastText) => finishAttempt(attempt, how, lastText)) }
            case 'multiline':
                finishAttempt(attempt, 'finished', textOfMultiline(result.result))
                return result
            case 'success':
                finishAttempt(attempt, 'finished', result.result)
                return result
            default:
                finishAttempt(attempt, 'failed', '')
                return result
        }
    } catch (error) {
        return result
    }
}

/** An attempt that threw: counted only when a tool round already reported usage. */
export function settleUsageFailure(arg: UsageCaptureArg, mode: UsageMode): void {
    try {
        if (arg.previewBody || !arg.usageMeter) {
            return
        }
        finishAttempt(snapshotAttempt(arg, mode), 'failed', '')
    } catch (error) {}
}
