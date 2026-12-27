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
import type { TokenUsage, UsageEntry, UsageMeterState, UsageMode, UsagePurpose, UsageTrail } from './usageTypes'

/**
 * Usage capture of one `requestChatDataMain` attempt. Invariants:
 *  - It never throws into a request, never delays it and never changes its result: a stream is wrapped by a
 *    pass-through that forwards the same chunk objects, the same error object and the same cancel reason.
 *  - An attempt settles at most once. Reported usage is recorded at once; the estimate for an attempt without
 *    reported usage runs afterwards and is never awaited by the request.
 *  - A failed attempt (a `fail` result, a throw, a stream that errored, or an attempt the provider parser marked
 *    failed) is counted only when it holds reported usage or finished tool rounds of a live reply, which are estimated
 *    without the request that failed. A user Stop is not a failure and falls back to the estimate.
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
    usageProgress?: (soFar: TokenUsage, estimated?: boolean) => void
    /** Set by a caller that shows the reply while it streams: its tool rounds are estimated one request at a time. */
    liveRunStream?: boolean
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
    /** With an estimate of several requests: the size of the first one's prompt. */
    firstPrompt?: number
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
    if (arg.liveRunStream) {
        meter.trail = createUsageTrail(arg, meter)
    }
    arg.usageMeter = meter
    return meter
}

/** A count that waits for nothing: four ASCII characters, or one other character, are one token. */
function roughTokens(text: string): number {
    let ascii = 0
    let other = 0
    for (const char of text) {
        if (char.charCodeAt(0) < 128) {
            ascii++
        }
        else {
            other++
        }
    }
    return Math.ceil(ascii / 4) + other
}

/** The sizes of the requests of a tool loop: each one reads the prompt and everything the earlier ones produced and were answered with. */
function sumOfRequests(prompt: number, rounds: ReadonlyArray<{ output: number, answers: number }>): { input: number, output: number, carried: number } {
    let input = 0
    let output = 0
    let carried = 0
    for (const round of rounds) {
        input += prompt + carried
        output += round.output
        carried += round.output + round.answers
    }
    return { input, output, carried }
}

/** The trail of a live attempt. `arg` is read at each call, as the request code still changes it. */
function createUsageTrail(arg: UsageCaptureArg, meter: UsageMeterState): UsageTrail {
    const trail: UsageTrail = {
        rounds: [],
        open: true,
        prefixLength: 0,
        noteToolRound(output: string): void {
            try {
                trail.open = false
                if (meter.reported() !== null) {
                    return
                }
                trail.rounds.push({ output, answers: [] })
                if (!arg.usageProgress) {
                    return
                }
                let prompt = 0
                for (const chat of arg.formated ?? []) {
                    prompt += roughTokens(chat.content)
                }
                const sum = sumOfRequests(prompt, trail.rounds.map((round) => ({
                    output: roughTokens(round.output),
                    answers: round.answers.reduce((total, answer) => total + roughTokens(answer), 0),
                })))
                arg.usageProgress({ input: sum.input, output: sum.output, cacheRead: 0, cacheWrite: 0 }, true)
            } catch (error) {}
        },
        noteFollowUp(answers: readonly string[], prefixLength: number): void {
            trail.rounds[trail.rounds.length - 1]?.answers.push(...answers)
            trail.open = true
            trail.prefixLength = prefixLength
        },
    }
    return trail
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
        const output = await textTokens(text, localOnly)
        return { input, output }
    } catch (error) {
        return null
    }
}

/** The count of one text by the attempt's counter; an empty one reaches no tokenizer. */
async function textTokens(text: string, localOnly: boolean): Promise<number> {
    return text ? (localOnly ? await localTokenCount(text) : await tokenize(text)) : 0
}

/**
 * The estimate of an attempt with tool rounds: every text is counted once and each request is summed from those counts.
 * `openText` is the text of the request still open, or null when none is to be counted.
 */
async function estimateRounds(attempt: Attempt, rounds: ReadonlyArray<{ output: string, answers: string[] }>, openText: string | null): Promise<{ estimated: { input: number, output: number } | null, firstPrompt?: number }> {
    try {
        const prompt = await estimateTokens(attempt.inputEstimate, attempt.formated, '', attempt.localOnly)
        if (prompt === null) {
            return { estimated: null }
        }
        const counted: Array<{ output: number, answers: number }> = []
        for (const round of rounds) {
            let answers = 0
            for (const answer of round.answers) {
                answers += await textTokens(answer, attempt.localOnly)
            }
            counted.push({ output: await textTokens(round.output, attempt.localOnly), answers })
        }
        const sum = sumOfRequests(prompt.input, counted)
        let { input, output } = sum
        if (openText !== null) {
            input += prompt.input + sum.carried
            output += await textTokens(openText, attempt.localOnly)
        }
        return { estimated: { input, output }, firstPrompt: prompt.input }
    } catch (error) {
        return { estimated: null }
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

function record(attempt: Attempt, entry: Pick<UsageEntry, 'reported' | 'estimated'>, firstPrompt?: number): void {
    try {
        const now = new Date()
        // Pruning first frees room under the key cap; in an unchanged month this is one string compare.
        applyUsageRetention(DBState.db, now)
        recordUsage(DBState.db?.statics, { modelKey: attempt.modelKey, purpose: attempt.purpose, ...entry }, now)
        // Last in the same `try`: a throw above writes no daily key, and nothing follows to need its own guard.
        recordDailyUsage(DBState.db?.statics, { modelKey: attempt.modelKey, purpose: attempt.purpose, ...entry }, now)
    } catch (error) {}
    try {
        attempt.sink?.({ modelKey: attempt.modelKey, reported: entry.reported, estimated: entry.estimated, ...(firstPrompt === undefined ? {} : { firstPrompt }) })
    } catch (error) {}
}

function finishAttempt(attempt: Attempt, how: Settlement, outputText: string): void {
    try {
        const reported = attempt.meter?.reported() ?? null
        if (reported !== null) {
            record(attempt, { reported, estimated: null })
            return
        }
        const failed = how === 'failed' || attempt.meter?.failed() === true
        const trail = attempt.meter?.trail
        if (trail && trail.rounds.length > 0) {
            // Copied now: the loop may still add to the trail after this attempt has settled.
            const rounds = trail.rounds.map((round) => ({ output: round.output, answers: [...round.answers] }))
            const openText = !failed && trail.open ? outputText.slice(trail.prefixLength) : null
            void estimateRounds(attempt, rounds, openText)
                .then(({ estimated, firstPrompt }) => record(attempt, { reported: null, estimated }, firstPrompt))
                .catch(() => {})
            return
        }
        if (failed) {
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
