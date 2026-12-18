import type { JsonObject } from '../../../storage/blockFrame'
import { costOf } from '../../../usage/usageCost'
import type { UsageSinkEntry } from '../../../usage/usageCapture'
import { addDecimals } from '../../../usage/usageView'
import type { PriceOverride, PriceSource, TokenUsage } from '../../../usage/usageTypes'
import { cutToCodePoints, MODEL_KEY_MAX } from './conversationModel'

/**
 * Per-conversation token usage and the token cap, as pure functions over the record's `usage` and `cap` fields. A
 * function that changes a value returns a new one, so a saved conversation's field is replaced, never edited in place.
 */

/** Tokens a conversation may use before the user is asked. 0 turns the cap off. */
export const DEFAULT_TOKEN_CAP = 500_000

/** The most distinct models one conversation tracks; later ones fold into the overflow row. */
export const USAGE_MODELS_MAX = 16

/** The model key of the overflow row. */
export const USAGE_OVERFLOW_KEY = '*'

/** One model's counts: reported input, output, cache read and cache write, then estimated input and output. */
export type UsageRow = {
    modelKey: string
    i: number
    o: number
    cr: number
    cw: number
    ei: number
    eo: number
    /** Members of the stored row this build does not know; written back unchanged. */
    extra?: JsonObject
}

/**
 * extra holds the unknown top-level members of the stored value, written back unchanged. memoryOnly marks a stored value
 * that was present but could not be read: the count is kept in memory and the stored value is never written over.
 */
export type ConversationUsage = {
    byModel: UsageRow[]
    extra?: JsonObject
    memoryOnly?: true
}

/** The cap field: `tokens` absent reads as the default; `allowance` is the limit in force after a Continue or an edit. */
export type CapField = {
    tokens?: number
    allowance?: number
    /** Unknown members of the stored cap, written back unchanged. */
    extra?: JsonObject
    /** The stored cap was present but unreadable: it is never written over. */
    memoryOnly?: true
}

/** A deep copy of carried members as plain JSON, so no reactive proxy reaches the saved record. */
export function plainCopy(extra: JsonObject | undefined): JsonObject {
    return extra === undefined ? {} : JSON.parse(JSON.stringify(extra))
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The members of a stored object outside known, or undefined when there are none. Stored values are JSON by construction. */
export function unknownMembers(source: Record<string, unknown>, known: ReadonlySet<string>): JsonObject | undefined {
    let out: JsonObject | undefined
    for (const key of Object.keys(source)) {
        if (!known.has(key)) {
            out ??= {}
            // defineProperty, so a stored member named __proto__ stays an own member instead of setting the prototype.
            Object.defineProperty(out, key, { value: source[key] as JsonObject[string], enumerable: true, writable: true, configurable: true })
        }
    }
    return out
}

const CAP_KEYS: ReadonlySet<string> = new Set(['tokens', 'allowance'])
const USAGE_KEYS: ReadonlySet<string> = new Set(['byModel'])
const ROW_KEYS: ReadonlySet<string> = new Set(['modelKey', 'i', 'o', 'cr', 'cw', 'ei', 'eo'])

/** The cap as plain JSON for the record: carried members stay, an absent member is left out, never written as undefined. */
export function capJson(cap: CapField): JsonObject {
    const out: JsonObject = plainCopy(cap.extra)
    if (cap.tokens !== undefined) {
        out.tokens = cap.tokens
    }
    if (cap.allowance !== undefined) {
        out.allowance = cap.allowance
    }
    return out
}

export type PriceOf = (modelKey: string) => { price: PriceOverride | undefined, source: PriceSource | 'none' } | undefined

export type UsageCost =
    | { kind: 'priced', usd: string }
    | { kind: 'at-least', usd: string }
    | { kind: 'unknown' }

/** The usage as plain JSON for the record: fresh row objects, so no reactive proxy reaches the saved list; carried members stay. */
export function usageJson(usage: ConversationUsage): JsonObject {
    return {
        ...plainCopy(usage.extra),
        byModel: usage.byModel.map((row) => ({ ...plainCopy(row.extra), modelKey: row.modelKey, i: row.i, o: row.o, cr: row.cr, cw: row.cw, ei: row.ei, eo: row.eo })),
    }
}

export function emptyUsage(): ConversationUsage {
    return { byModel: [] }
}

export function isEmptyUsage(usage: ConversationUsage): boolean {
    return usage.byModel.length === 0
}

function count(value: unknown): number {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

function blankRow(modelKey: string): UsageRow {
    return { modelKey, i: 0, o: 0, cr: 0, cw: 0, ei: 0, eo: 0 }
}

/** The row `modelKey` adds to: its own, or a new one, or the overflow row once 16 models are held. Returns a copy of the list. */
function rowsWith(rows: UsageRow[], fullKey: string): { rows: UsageRow[], index: number } {
    // The model key is free text (a custom model name), so a stored key is bounded.
    const modelKey = cutToCodePoints(fullKey, MODEL_KEY_MAX)
    const next = rows.map((row) => ({ ...row }))
    let index = next.findIndex((row) => row.modelKey === modelKey)
    if (index >= 0) {
        return { rows: next, index }
    }
    const named = next.filter((row) => row.modelKey !== USAGE_OVERFLOW_KEY).length
    const key = named >= USAGE_MODELS_MAX ? USAGE_OVERFLOW_KEY : modelKey
    index = next.findIndex((row) => row.modelKey === key)
    if (index < 0) {
        next.push(blankRow(key))
        index = next.length - 1
    }
    return { rows: next, index }
}

function addRow(row: UsageRow, other: Omit<UsageRow, 'modelKey'>): void {
    row.i += other.i
    row.o += other.o
    row.cr += other.cr
    row.cw += other.cw
    row.ei += other.ei
    row.eo += other.eo
}

/**
 * Reads a record's `usage` field. Absent reads as empty. A present value that cannot be read, or holds a row that cannot be
 * read, counts in memory only (`memoryOnly`), so the stored value is carried unchanged. A bad count reads as 0; unknown
 * members of the value and of each row are kept. It never throws.
 */
export function readUsage(value: unknown): ConversationUsage {
    if (value === undefined) {
        return emptyUsage()
    }
    if (!isPlainObject(value) || !Array.isArray(value.byModel)) {
        return { byModel: [], memoryOnly: true }
    }
    let rows: UsageRow[] = []
    let unreadable = false
    for (const item of value.byModel) {
        if (!isPlainObject(item) || typeof item.modelKey !== 'string') {
            unreadable = true
            continue
        }
        const placed = rowsWith(rows, item.modelKey)
        rows = placed.rows
        const row = rows[placed.index]
        addRow(row, {
            i: count(item.i), o: count(item.o), cr: count(item.cr), cw: count(item.cw), ei: count(item.ei), eo: count(item.eo),
        })
        const extra = unknownMembers(item, ROW_KEYS)
        if (extra !== undefined) {
            row.extra = { ...extra, ...row.extra }
        }
    }
    const extra = unknownMembers(value, USAGE_KEYS)
    return { byModel: rows, ...(extra === undefined ? {} : { extra }), ...(unreadable ? { memoryOnly: true as const } : {}) }
}

/** The usage after one settled attempt: reported counts add to the reported columns, an estimate to the estimated ones. */
export function addUsage(usage: ConversationUsage, entry: UsageSinkEntry): ConversationUsage {
    const placed = rowsWith(usage.byModel, entry.modelKey)
    const row = placed.rows[placed.index]
    if (entry.reported !== null) {
        row.i += count(entry.reported.input)
        row.o += count(entry.reported.output)
        row.cr += count(entry.reported.cacheRead)
        row.cw += count(entry.reported.cacheWrite)
    }
    if (entry.estimated !== null) {
        row.ei += count(entry.estimated.input)
        row.eo += count(entry.estimated.output)
    }
    return { ...usage, byModel: placed.rows }
}

/** Every token the conversation has used: all reported kinds, cache included, plus the estimates. */
export function usedTokens(usage: ConversationUsage): number {
    let total = 0
    for (const row of usage.byModel) {
        total += row.i + row.o + row.cr + row.cw + row.ei + row.eo
    }
    return total
}

/** Whether any row holds an estimate. */
export function hasEstimate(usage: ConversationUsage): boolean {
    return usage.byModel.some((row) => row.ei > 0 || row.eo > 0)
}

/** Reads a record's `cap` field. Absent reads as the default; a present value that is not an object counts in memory only. Unknown members are kept. */
export function readCap(value: unknown): CapField {
    if (value === undefined) {
        return {}
    }
    if (!isPlainObject(value)) {
        return { memoryOnly: true }
    }
    const out: CapField = {}
    if (typeof value.tokens === 'number' && Number.isFinite(value.tokens) && value.tokens >= 0) {
        out.tokens = value.tokens
    }
    if (typeof value.allowance === 'number' && Number.isFinite(value.allowance) && value.allowance >= 0) {
        out.allowance = value.allowance
    }
    const extra = unknownMembers(value, CAP_KEYS)
    if (extra !== undefined) {
        out.extra = extra
    }
    return out
}

/** The cap in tokens: the stored value, else the default. 0 means off. */
export function capTokens(cap: CapField | undefined): number {
    return cap?.tokens ?? DEFAULT_TOKEN_CAP
}

/** The limit in force, or null when the cap is off. The allowance of a Continue or an edit stands in for the cap. */
export function capLimit(cap: CapField | undefined): number | null {
    const tokens = capTokens(cap)
    if (tokens === 0) {
        return null
    }
    return cap?.allowance ?? tokens
}

/** Whether `used` has reached the limit. An off cap is never reached. */
export function capReached(used: number, cap: CapField | undefined): boolean {
    const limit = capLimit(cap)
    return limit !== null && used >= limit
}

/** Continue: the next limit is the usage now plus one more cap, never the old limit plus a cap. */
export function continueCap(used: number, cap: CapField | undefined): CapField {
    return {
        ...(cap?.tokens === undefined ? {} : { tokens: cap.tokens }),
        ...(cap?.extra === undefined ? {} : { extra: cap.extra }),
        ...(cap?.memoryOnly === undefined ? {} : { memoryOnly: true as const }),
        allowance: used + capTokens(cap),
    }
}

/** An edit of the cap. 0 turns it off; any other value counts from the usage now. Null for a value that is not a whole number of at least 0. */
export function editCap(used: number, cap: CapField | undefined, newTokens: number): CapField | null {
    if (!Number.isSafeInteger(newTokens) || newTokens < 0) {
        return null
    }
    const carried: CapField = {
        ...(cap?.extra === undefined ? {} : { extra: cap.extra }),
        ...(cap?.memoryOnly === undefined ? {} : { memoryOnly: true as const }),
    }
    if (newTokens === 0) {
        return { ...carried, tokens: 0 }
    }
    return { ...carried, tokens: newTokens, allowance: used + newTokens }
}

function tokensOfRow(row: UsageRow): TokenUsage {
    return { input: row.i + row.ei, output: row.o + row.eo, cacheRead: row.cr, cacheWrite: row.cw }
}

/**
 * The price of the usage. Every row priced gives `priced`; some priced or partly priced gives `at-least` with what could
 * be priced (the overflow row is never priced); none gives `unknown`. An unpriced model is never shown as 0.
 */
export function usageCost(usage: ConversationUsage, priceOf: PriceOf): UsageCost {
    let usd: string | undefined
    let allPriced = true
    for (const row of usage.byModel) {
        if (row.modelKey === USAGE_OVERFLOW_KEY) {
            allPriced = false
            continue
        }
        const resolved = priceOf(row.modelKey)
        const cost = resolved === undefined ? { status: 'unpriced' as const } : costOf(tokensOfRow(row), resolved.price, resolved.source === 'override' ? 'override' : 'catalog')
        if (cost.status !== 'priced') {
            allPriced = false
        }
        if (cost.usd !== undefined) {
            usd = usd === undefined ? cost.usd : addDecimals(usd, cost.usd)
        }
    }
    if (usd === undefined) {
        return { kind: 'unknown' }
    }
    return allPriced ? { kind: 'priced', usd } : { kind: 'at-least', usd }
}
