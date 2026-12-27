import type { Database } from 'src/ts/storage/database.svelte'
import { QUERY_TIMEOUT_MS } from './dense'

export interface LtmSettings {
    budgetTokens: number
    /** Run the engine without injecting; only an explicit `true` turns it on. */
    shadow: boolean
    /** Recall lore entries the scan did not activate; only an explicit boolean is read. */
    searchLore: boolean
    /** The most tokens recalled lore may take in one send. */
    loreRecallCap: number
    /** How units are ranked: keywords only, or keywords fused with vector similarity. Only an exact 'hybrid' reads as hybrid. */
    retrieval: RetrievalMode
}

export type RetrievalMode = 'lexical' | 'hybrid'

/** The most tokens a recalled-memory block may take by default. */
export const BUDGET_CAP_TOKENS = 2400

/** Lore recall ships off until the S4 usefulness gate passes. */
export const SEARCH_LORE_DEFAULT = false

/** The default ceiling on recalled lore tokens per send. */
export const LORE_RECALL_CAP_DEFAULT = 5000

export function defaultBudgetTokens(maxContext: number): number {
    return Number.isFinite(maxContext) && maxContext > 0 ? Math.min(BUDGET_CAP_TOKENS, Math.floor(0.15 * maxContext)) : BUDGET_CAP_TOKENS
}

/**
 * Reads the persisted settings without touching them: unknown keys stay where
 * they are and a bad shape reads as the defaults. Nothing is written back.
 */
export function readLtmSettings(raw: unknown, maxContext: number): LtmSettings {
    if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
        const { budgetTokens, shadow, searchLore, loreRecallCap, retrieval } = raw as { budgetTokens?: unknown, shadow?: unknown, searchLore?: unknown, loreRecallCap?: unknown, retrieval?: unknown }
        return {
            budgetTokens: normalizeBudgetInput(budgetTokens) ?? defaultBudgetTokens(maxContext),
            shadow: shadow === true,
            searchLore: typeof searchLore === 'boolean' ? searchLore : SEARCH_LORE_DEFAULT,
            loreRecallCap: normalizeBudgetInput(loreRecallCap) ?? LORE_RECALL_CAP_DEFAULT,
            retrieval: retrieval === 'hybrid' ? 'hybrid' : 'lexical',
        }
    }
    return { budgetTokens: defaultBudgetTokens(maxContext), shadow: false, searchLore: SEARCH_LORE_DEFAULT, loreRecallCap: LORE_RECALL_CAP_DEFAULT, retrieval: 'lexical' }
}

/** A positive integer, else null: any other value is treated as no budget set, as the reader does. */
export function normalizeBudgetInput(v: unknown): number | null {
    return typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null
}

/** The stored budget when it is a positive integer, else null (the input shows blank). */
export function budgetInputValue(raw: unknown): number | null {
    if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
        return normalizeBudgetInput((raw as { budgetTokens?: unknown }).budgetTokens)
    }
    return null
}

/** The stored lore recall cap when it is a positive integer, else null (the input shows blank). */
export function loreRecallCapInputValue(raw: unknown): number | null {
    if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
        return normalizeBudgetInput((raw as { loreRecallCap?: unknown }).loreRecallCap)
    }
    return null
}

/** The longest wait a timer can hold; a longer one would fire at once. */
const LONGEST_WAIT_MS = 2_147_483_647

/** Seconds typed by the user as whole milliseconds, else null: any other value counts as no wait set. */
export function waitMsFromSeconds(seconds: number): number | null {
    return Number.isFinite(seconds) ? normalizeBudgetInput(Math.min(LONGEST_WAIT_MS, Math.round(seconds * 1000))) : null
}

/** The stored wait for the embedding server in milliseconds when it is a positive integer, else null. */
export function storedQueryWaitMs(raw: unknown): number | null {
    if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
        const stored = normalizeBudgetInput((raw as { queryWaitMs?: unknown }).queryWaitMs)
        return stored === null ? null : Math.min(LONGEST_WAIT_MS, stored)
    }
    return null
}

/** How long a send waits for the query's vector before it goes out on the keyword order. */
export function queryWaitMsOf(raw: unknown): number {
    return storedQueryWaitMs(raw) ?? QUERY_TIMEOUT_MS
}

/** A typed similarity threshold held to 0..1, else null: any value that is not a number counts as none set. */
export function normalizeLoreFloor(v: unknown): number | null {
    return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null
}

/** The stored LoreBook+ similarity threshold of the custom embedding model, or null when none is set. */
export function customLoreFloorOf(raw: unknown): number | null {
    if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
        return normalizeLoreFloor((raw as { customLoreFloor?: unknown }).customLoreFloor)
    }
    return null
}

/**
 * The only writer of `ltmSettings`; call it from a user action only, never from
 * a reader, getter or mount. An object is replaced by a copy that keeps every
 * unknown key, and `budgetTokens: null`, `loreRecallCap: null`, `queryWaitMs: null` or `customLoreFloor: null`
 * removes the key (blank means automatic, or no threshold). A value that is not an object is replaced by the patch alone.
 */
export function writeLtmSettings(
    db: Pick<Database, 'ltmSettings'>,
    patch: { shadow?: boolean, budgetTokens?: number | null, searchLore?: boolean, loreRecallCap?: number | null, retrieval?: RetrievalMode, queryWaitMs?: number | null, customLoreFloor?: number | null },
): void {
    const set: { shadow?: boolean, budgetTokens?: number, searchLore?: boolean, loreRecallCap?: number, retrieval?: RetrievalMode, queryWaitMs?: number, customLoreFloor?: number } = {}
    if (patch.shadow !== undefined) set.shadow = patch.shadow
    if (typeof patch.budgetTokens === 'number') set.budgetTokens = patch.budgetTokens
    if (patch.searchLore !== undefined) set.searchLore = patch.searchLore
    if (typeof patch.loreRecallCap === 'number') set.loreRecallCap = patch.loreRecallCap
    if (patch.retrieval === 'lexical' || patch.retrieval === 'hybrid') set.retrieval = patch.retrieval
    if (typeof patch.queryWaitMs === 'number') set.queryWaitMs = patch.queryWaitMs
    if (typeof patch.customLoreFloor === 'number') set.customLoreFloor = patch.customLoreFloor
    const old = db.ltmSettings
    if (typeof old === 'object' && old !== null && !Array.isArray(old)) {
        const next: Record<string, unknown> = { ...old, ...set }
        if (patch.budgetTokens === null) delete next.budgetTokens
        if (patch.loreRecallCap === null) delete next.loreRecallCap
        if (patch.queryWaitMs === null) delete next.queryWaitMs
        if (patch.customLoreFloor === null) delete next.customLoreFloor
        db.ltmSettings = next
    } else {
        db.ltmSettings = set
    }
}
