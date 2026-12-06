// The one place that turns the dense side of Lore Plus into a line of text: the status line under the Lore Plus switch
// (classic and Studio) and the dense row of the ChroMemory last-send tab. Pure over its inputs apart from the English
// or translated `language` table; no store is read here.
import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { EMBEDDING_RECIPES, type HypaModel } from '../embeddingModels'
import { loreDenseFloor } from './loreDense'
import type { ChroLoreTrace, LoreDenseStatus } from './loreRecall'

export type LoreStatusKey =
    | 'loreStatusNoSend'
    | 'loreStatusAsOf'
    | 'loreStatusNoneChecked'
    | 'loreStatusReady'
    | 'loreStatusPreparing'
    | 'loreStatusPaused'
    | 'loreStatusPhone'
    | 'loreStatusRemoteOff'
    | 'loreStatusScript'
    | 'loreStatusNoStore'
    | 'loreStatusSessionOnly'
    | 'loreStatusReadOnly'
    | 'loreStatusFull'
    | 'loreStatusKeywordsOnly'
    | 'loreStatusNoCandidates'

export interface LoreStatusLine {
    key: LoreStatusKey
    params: Record<string, string>
}

/**
 * The text of every dense reason the recall step or the embedder gate reports with a state other than `paused`. A
 * reason missing here reads as the generic keywords-only line; the drift test scans the emitters against this table.
 */
export const LORE_REASON_KEYS: Readonly<Record<string, LoreStatusKey>> = {
    loading: 'loreStatusPreparing',
    'no-vectors': 'loreStatusPreparing',
    'fill-busy': 'loreStatusPreparing',
    'query-pending': 'loreStatusPreparing',
    script: 'loreStatusScript',
    'no-store': 'loreStatusNoStore',
    'persist-failed': 'loreStatusSessionOnly',
    'read-only': 'loreStatusReadOnly',
    cap: 'loreStatusFull',
    'local-model-on-phone': 'loreStatusPhone',
    'remote-not-enabled': 'loreStatusRemoteOff',
    'no-candidates': 'loreStatusNoCandidates',
    'no-floor': 'loreStatusKeywordsOnly',
    unavailable: 'loreStatusKeywordsOnly',
    internal: 'loreStatusKeywordsOnly',
    timeout: 'loreStatusKeywordsOnly',
}

/** The pause reason of a paused fill or query as text; any reason but a timeout or a refused key reads as a failed request. */
export function denseReasonText(reason: string | null): string {
    switch (reason) {
        case 'timeout': return language.chroMemoryDenseReasonTimeout
        case 'auth': return language.chroMemoryDenseReasonAuth
        case 'local-model-on-phone': return language.chroMemoryDenseReasonPhoneLocal
        default: return language.chroMemoryDenseReasonError
    }
}

/** What one send's dense status says, without any "as of" framing. An absent status is a send that never reached the dense step. */
export function loreDenseLine(dense: LoreDenseStatus | undefined): LoreStatusLine {
    if (!dense) return { key: 'loreStatusNoneChecked', params: {} }
    if (dense.state === 'paused') return { key: 'loreStatusPaused', params: { reason: denseReasonText(dense.reason) } }
    const byReason = dense.reason === null ? undefined : LORE_REASON_KEYS[dense.reason]
    if (byReason) return { key: byReason, params: {} }
    switch (dense.state) {
        case 'ready': return { key: 'loreStatusReady', params: {} }
        case 'building':
        case 'partial': return { key: 'loreStatusPreparing', params: {} }
        default: return { key: 'loreStatusKeywordsOnly', params: {} }
    }
}

/** True for a model that runs on this device: a recipe with a pooling. A key with no recipe is read as a remote one, like the embedder gate. */
export function isLocalEmbeddingModel(model: string): boolean {
    const recipe = (EMBEDDING_RECIPES as Partial<Record<string, { pooling: unknown }>>)[model]
    return recipe !== undefined && recipe.pooling !== null
}

/**
 * What the settings page assumes `LORE_REMOTE_DENSE` is. The embedder module pulls in the embedding runtime, which a
 * settings component must not import, so the value is repeated here and a test pins that the two agree.
 */
export const LORE_STATUS_REMOTE_DENSE = false

/** The refusal the settings alone decide, before any send; null when the settings allow dense matching. Order follows the embedder gate. */
export function loreStaticRefusal(input: { model: string, mobile: boolean, remoteEnabled: boolean }): LoreStatusKey | null {
    const local = isLocalEmbeddingModel(input.model)
    if (!local && !input.remoteEnabled) return 'loreStatusRemoteOff'
    if (local && input.mobile) return 'loreStatusPhone'
    if (loreDenseFloor(input.model) === null) return 'loreStatusKeywordsOnly'
    return null
}

/** The newest lore trace when it belongs to this owner (a trace's chat key is `chaId:chatId`), else null. */
export function ownerLoreTrace(trace: Readonly<ChroLoreTrace> | null, chaId: string | undefined): Readonly<ChroLoreTrace> | null {
    if (!trace || !chaId) return null
    return trace.chatKey.startsWith(chaId + ':') ? trace : null
}

export interface LoreStatusInput {
    /** The embedding model setting, with the default already applied. */
    model: HypaModel | string
    mobile: boolean
    remoteEnabled: boolean
    /** The owner's last trace (`ownerLoreTrace`), or null. */
    trace: Readonly<ChroLoreTrace> | null
}

/**
 * The status line of the settings page. A refusal from the settings wins over any trace. Otherwise the line reports the
 * owner's last send, framed as of that message because the trace is not live, or says the first check is still to come.
 */
export function loreStatusOf(input: LoreStatusInput): LoreStatusLine {
    const refusal = loreStaticRefusal(input)
    if (refusal) return { key: refusal, params: {} }
    if (!input.trace) return { key: 'loreStatusNoSend', params: {} }
    return { key: 'loreStatusAsOf', params: { text: loreStatusText(loreDenseLine(input.trace.dense)) } }
}

export function loreStatusText(line: LoreStatusLine): string {
    return fillLang(language[line.key], line.params)
}
