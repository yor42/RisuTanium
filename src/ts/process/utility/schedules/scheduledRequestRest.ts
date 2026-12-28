import type { JsonObject } from 'src/ts/storage/blockFrame'
import type { OpenAIChat } from '../../index.svelte'
import type { PresetRequestRest } from '../../mcp/delegateSink'
import type { ToolLoopState } from '../../request/toolLoop'
import type { ScheduleClaimPort } from './scheduleClaimPort'

/**
 * The request fields of a scheduled run and the contract of the due-entry preparer. A leaf: it imports types only, so the
 * runner and the preparer share one request shape and no runner module is pulled into the preparer.
 *
 * The page runner and the preparer build the same request: one reply, streamed, no tools, no JSON extraction (a Node tool run adds its tools and is not streamed; the preparer never does). A plugin model is
 * not blocked here: the page runner reaches its provider, and the preparer refuses a plugin model itself (`needs-plugin`). The
 * preparer adds `previewBody` and a `usageSink`-free copy; nothing else may differ, so a preview is what the runner would send.
 */

export type ScheduledRestInput = {
    formated: OpenAIChat[]
    /** Undefined leaves the length to the app's own setting. */
    maxTokens: number | undefined
    temperature: number | undefined
    toolLoop: ToolLoopState
    usagePurpose: PresetRequestRest['usagePurpose']
    usageSink?: PresetRequestRest['usageSink']
    usageProgress?: PresetRequestRest['usageProgress']
    /** The tools a tool loop advertises; present only for a Node tool run, which then does not stream. Absent: the request is the tool-free one. */
    tools?: PresetRequestRest['tools']
}

/** The request fields of one scheduled run, before the preset's own model, pin and overrides are written over them. */
export function scheduledRequestRest(input: ScheduledRestInput): PresetRequestRest {
    const rest: PresetRequestRest = {
        formated: input.formated,
        bias: {},
        tools: [],
        toolLoop: input.toolLoop,
        noMultiGen: true,
        useStreaming: true,
        forceStreaming: true,
        maxTokens: input.maxTokens,
        temperatureOverride: input.temperature,
        extractJson: '',
        noJsonSchema: true,
        usagePurpose: input.usagePurpose,
    }
    if (input.usageSink !== undefined) {
        rest.usageSink = input.usageSink
    }
    if (input.usageProgress !== undefined) {
        rest.usageProgress = input.usageProgress
    }
    if (input.tools !== undefined) {
        // Some stream readers have no tool handling, so a tool request is answered whole, as a sub-task's is.
        rest.tools = input.tools
        rest.useStreaming = false
        delete rest.forceStreaming
        // The reply lands in a conversation, so it keeps the text written before a tool.
        rest.keepToolText = true
    }
    return rest
}

/** The schedule definition a preparer reads: its id and the stored record, as the list holds it. */
export type PrepareItem = { id: string, raw: JsonObject }

/**
 * What a preparer needs from its caller. `port` supplies the merged ledger and the caps of the active claim port; the preparer
 * reads the state file's arm itself and never writes.
 */
export type PrepareContext = {
    now: number
    zone: string
    port: Pick<ScheduleClaimPort, 'snapshot'>
    /** The prompt size counter; the runner's own tokenizer count when absent. */
    estimate?: (messages: readonly OpenAIChat[], localOnly: boolean) => Promise<number>
}

/** Every reason a definition cannot be prepared. The event carries the reason; `runCopy` groups the reasons into the words a person reads. */
export type PrepareRefusal =
    | 'unarmed' | 'paused' | 'conversation' | 'stamp-unknown'
    | 'format' | 'vertex' | 'bedrock' | 'http'
    | 'secret-ref' | 'key-unknown' | 'key-pending' | 'key-not-wrapped' | 'key-unavailable' | 'key-changed' | 'key-reentry'
    | 'multi-line-key' | 'key-mismatch'
    | 'needs-plugin' | 'needs-tools' | 'tools-marked' | 'header-control'
    | 'placement' | 'tripwire' | 'too-large'
    | 'ledger-unreadable' | 'no-slots' | 'prepare-threw'

/**
 * Refusals that mean a key change is in flight or the vault cannot answer yet. They are kept, never revoked: the old entry stays
 * and the caller retries. Every other refusal is final until the definition or its credential changes.
 */
const TRANSIENT_REFUSALS: ReadonlySet<PrepareRefusal> = new Set<PrepareRefusal>(['key-unavailable', 'key-changed', 'key-pending'])

export function isTransientRefusal(reason: PrepareRefusal): boolean {
    return TRANSIENT_REFUSALS.has(reason)
}

/** The entry sent to native (the `due` v1 run entry shape) and the content token it carries as `rev`. */
export type PrepareResult =
    | { ok: true, entry: JsonObject, token: string }
    | { ok: false, reason: PrepareRefusal, transient?: true }

export type PrepareDueEntry = (item: PrepareItem, ctx: PrepareContext) => Promise<PrepareResult>
