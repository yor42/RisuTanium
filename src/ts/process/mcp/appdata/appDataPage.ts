/**
 * Byte-budgeted paging of the app-data read tools. Every cost is the size of the JSON the item adds to a page, so a
 * page built from these helpers stays under `PAGE_BUDGET` plus its fixed envelope. Offsets of text are code points.
 */

/** The bytes one page of results may add up to. The 64 KiB tool-result cap stays a backstop only. */
export const PAGE_BUDGET = 48 * 1024

export const CLIP_ID_NAME_BYTES = 1024
export const CLIP_PREVIEW_BYTES = 4096
export const CLIP_SNIPPET_CODE_POINTS = 200
/** The most bytes one list entry may cost, so a page always holds several. */
export const ENTRY_MAX_BYTES = 8192

const encoder = new TextEncoder()

function utf8Length(text: string): number {
    return encoder.encode(text).length
}

/** The bytes one code point adds inside a JSON string: its escaped form less the two quotes (a lone surrogate costs 6). */
function codePointCost(point: string): number {
    return utf8Length(JSON.stringify(point)) - 2
}

function wholeOffset(offset: number): number {
    return Number.isFinite(offset) && offset > 0 ? Math.floor(offset) : 0
}

export interface TextPage {
    text: string
    /** The code point offset the text starts at. */
    offset: number
    /** The offset of the next page, or null when this one reaches the end. */
    next: number | null
    /** The number of code points of the whole text. */
    total: number
}

/**
 * The code points of `text` from `offset` whose JSON-escaped size fits `budget`. It stops before the budget and takes
 * at least one code point, so a page always advances.
 */
export function takeWithinBytes(text: string, offset: number, budget: number): TextPage {
    const points = Array.from(text)
    const start = Math.min(wholeOffset(offset), points.length)
    let used = 0
    let end = start
    while (end < points.length) {
        const cost = codePointCost(points[end])
        if (end > start && used + cost > budget) {
            break
        }
        used += cost
        end++
    }
    return {
        text: points.slice(start, end).join(''),
        offset: start,
        next: end < points.length ? end : null,
        total: points.length,
    }
}

/** `text` cut to `maxBytes` of JSON size, and whether anything was cut. */
export function clipBytes(text: string, maxBytes: number): { text: string, truncated: boolean } {
    const page = takeWithinBytes(text, 0, maxBytes)
    return { text: page.text, truncated: page.next !== null }
}

/** `text` cut to `max` code points, and whether anything was cut. */
export function clipCodePoints(text: string, max: number): { text: string, truncated: boolean } {
    const points = Array.from(text)
    return points.length > max
        ? { text: points.slice(0, max).join(''), truncated: true }
        : { text, truncated: false }
}

export interface EntryPage<T> {
    taken: T[]
    /** The index of the next entry, or null when this page reaches the end. */
    next: number | null
}

/**
 * The entries from `start` whose JSON sizes (one separator each) fit `budget`. It stops before the budget and takes at
 * least one entry when any remain.
 */
export function takeEntriesWithinBytes<T>(entries: readonly T[], start: number, budget: number): EntryPage<T> {
    const first = Math.min(wholeOffset(start), entries.length)
    let used = 0
    let end = first
    while (end < entries.length) {
        const cost = utf8Length(JSON.stringify(entries[end])) + 1
        if (end > first && used + cost > budget) {
            break
        }
        used += cost
        end++
    }
    return { taken: entries.slice(first, end), next: end < entries.length ? end : null }
}
