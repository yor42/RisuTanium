/**
 * Assistant memory: stored as data in `DBState.db.utilityMemory`, never as code.
 *
 * Format v1. The field is one open-JSON container `{v: 1, notes?, suppressed?, legacyChats?, recallCount?}`:
 * - `notes`: records `{v: 1, id, assistantId, audience: 'private', author, text, createdAt, updatedAt, edited?, disabled?,
 *   source?}`. The author is fixed at creation; an edit sets `edited`. `audience` is `'private'` only: a shared audience
 *   would be its own store and kind.
 * - `suppressed`: records `{v: 1, assistantId, conversationId, rawHash, turnId?, at}`, a source the user told the memory
 *   to forget. A suppression matches on `assistantId + conversationId + rawHash`, never on the turn id.
 * - `legacyChats`: the one profile-wide answer `{v: 1, choice: 'include' | 'exclude', at}` to whether chats without the
 *   marker-era key may be sources.
 * - `recallCount`: how many items a recall may return; an integer 1..32, anything else reads as 8 and is never rewritten.
 * - `recallBlockTokens`, `recallItemTokens`: how large the recalled block and one item in it may be, in tokens; a safe integer from
 *   the minimum in `RECALL_SIZES` up, anything else reads as the default there and is never rewritten. There is no maximum.
 * - `casualChats`: the profile-wide switch `{v: 1, on, at}` of the memory shared by chats without an assistant. Absent reads
 *   off; any other shape reads off too, and the writer refuses it and keeps it.
 * - `chatLeftOut`: records `{v: 1, conversationId, rawHash, turnId?, at}`, a message of one chat the user told the memory to
 *   forget. An entry matches on `conversationId + rawHash` and applies to that chat whichever owner it has now, so it
 *   follows the chat when the chat is bound later; nothing moves at bind. `suppressed` stays assistant-keyed.
 *
 * Nothing here throws on stored data of any shape, and nothing here writes while reading. A container that is not a plain
 * object, a `v` this version does not know, or a v1 container whose `notes` or `suppressed` member is present and not an
 * array, or whose `chatLeftOut` member is present and not an array, is `inert`: it is kept untouched, reads give nothing and
 * no writer changes it. An entry this version cannot read,
 * an entry's unknown keys and the container's unknown keys are kept as stored: lookups skip them and the writers
 * (`memoryStore.ts`) copy every other entry through untouched. There is no migration and no `req` token: a later build's
 * data is simply unreadable here.
 */

export type MemoryAuthor = { kind: 'user' } | { kind: 'assistant', assistantId: string }

export interface MemoryNoteRecord {
    v: 1
    id: string
    assistantId: string
    audience: 'private'
    author: MemoryAuthor
    text: string
    createdAt: number
    updatedAt: number
    edited?: { by: MemoryAuthor, at: number }
    disabled?: true
    /** Reserved: no writer sets it. A sourced note is recalled only while its source still checks out. */
    source?: { conversationId: string, turnId: string, rawHash: string }
    [extra: string]: unknown
}

export interface MemorySuppressionRecord {
    v: 1
    assistantId: string
    conversationId: string
    rawHash: string
    turnId?: string
    at: number
    [extra: string]: unknown
}

/** One message of one chat the memory was told to forget; it applies to the chat whichever owner the chat has now. */
export interface MemoryLeftOutRecord {
    v: 1
    conversationId: string
    rawHash: string
    turnId?: string
    at: number
    [extra: string]: unknown
}

export interface CasualChatsRecord {
    v: 1
    on: boolean
    at: number
    [extra: string]: unknown
}

export type LegacyChoiceValue = 'include' | 'exclude'

export interface LegacyChoiceRecord {
    v: 1
    choice: LegacyChoiceValue
    at: number
    [extra: string]: unknown
}

export interface UtilityMemoryContainer {
    v: 1
    notes?: MemoryNoteRecord[]
    suppressed?: MemorySuppressionRecord[]
    legacyChats?: LegacyChoiceRecord
    recallCount?: number
    recallBlockTokens?: number
    recallItemTokens?: number
    casualChats?: CasualChatsRecord
    chatLeftOut?: MemoryLeftOutRecord[]
    [extra: string]: unknown
}

export const MAX_NOTE_CODE_POINTS = 2000
export const MAX_NOTES = 500
export const MAX_SUPPRESSIONS = 1000
export const MAX_CONTAINER_BYTES = 256 * 1024
export const DEFAULT_RECALL_COUNT = 8
export const MIN_RECALL_COUNT = 1
export const MAX_RECALL_COUNT = 32
/** The recall sizes in tokens. The smallest block still holds its header and one short item. */
export const RECALL_SIZES = {
    recallBlockTokens: { min: 200, def: 1024 },
    recallItemTokens: { min: 16, def: 384 },
} as const
export type RecallSize = keyof typeof RECALL_SIZES

export interface MemoryNoteView {
    /** The stored entry itself, whatever it is; a writer finds its entry by object identity in the live list. */
    raw: unknown
    index: number
    /** Every field of the v1 note shape is present and valid, and the id is not a repeat of an earlier readable note. */
    readable: boolean
    record: MemoryNoteRecord | null
    id: string | null
    assistantId: string | null
    disabled: boolean
}

export interface MemorySuppressionView {
    raw: unknown
    index: number
    readable: boolean
    record: MemorySuppressionRecord | null
}

export interface MemoryLeftOutView {
    raw: unknown
    index: number
    readable: boolean
    record: MemoryLeftOutRecord | null
}

export type LegacyChoiceView =
    | { state: 'absent' }
    | { state: 'readable', choice: LegacyChoiceValue, record: LegacyChoiceRecord }
    | { state: 'unreadable' }

/** The casual switch: absent and unreadable both read off; only a readable record can be on. */
export type CasualChatsView =
    | { state: 'absent' }
    | { state: 'readable', on: boolean, record: CasualChatsRecord }
    | { state: 'unreadable' }

export type MemoryState =
    | { kind: 'absent' }
    | { kind: 'inert' }
    | {
        kind: 'usable'
        /** The stored container itself. */
        raw: Record<string, unknown>
        /** The stored `notes` array, or an empty list when the member is absent. */
        rawNotes: unknown[]
        rawSuppressed: unknown[]
        rawLeftOut: unknown[]
        notes: MemoryNoteView[]
        suppressions: MemorySuppressionView[]
        leftOut: MemoryLeftOutView[]
        choice: LegacyChoiceView
        casual: CasualChatsView
        recallCount: number
        recallBlockTokens: number
        recallItemTokens: number
    }

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nonEmptyString(value: unknown): value is string {
    return typeof value === 'string' && value !== ''
}

function finiteNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value)
}

function readAuthor(value: unknown): MemoryAuthor | null {
    if (!isObject(value)) {
        return null
    }
    if (value.kind === 'user') {
        return { kind: 'user' }
    }
    return value.kind === 'assistant' && nonEmptyString(value.assistantId) ? { kind: 'assistant', assistantId: value.assistantId } : null
}

/** The note list read leniently: one view per entry, in stored order. */
export function readNotes(stored: readonly unknown[]): MemoryNoteView[] {
    const seen = new Set<string>()
    return stored.map((raw: unknown, index): MemoryNoteView => {
        const record = isObject(raw) ? raw : null
        const unreadable: MemoryNoteView = { raw, index, readable: false, record: null, id: null, assistantId: null, disabled: false }
        if (
            record === null || record.v !== 1 || !nonEmptyString(record.id) || !nonEmptyString(record.assistantId)
            || record.audience !== 'private' || readAuthor(record.author) === null || typeof record.text !== 'string'
            || !finiteNumber(record.createdAt) || !finiteNumber(record.updatedAt) || seen.has(record.id)
        ) {
            return unreadable
        }
        seen.add(record.id)
        return {
            raw,
            index,
            readable: true,
            record: record as MemoryNoteRecord,
            id: record.id,
            assistantId: record.assistantId,
            disabled: record.disabled === true,
        }
    })
}

/** The suppression list read leniently: one view per entry, in stored order. */
export function readSuppressions(stored: readonly unknown[]): MemorySuppressionView[] {
    return stored.map((raw: unknown, index): MemorySuppressionView => {
        const record = isObject(raw) ? raw : null
        if (
            record === null || record.v !== 1 || !nonEmptyString(record.assistantId) || !nonEmptyString(record.conversationId)
            || !nonEmptyString(record.rawHash) || !finiteNumber(record.at)
        ) {
            return { raw, index, readable: false, record: null }
        }
        return { raw, index, readable: true, record: record as MemorySuppressionRecord }
    })
}

/** The left-out list read leniently: one view per entry, in stored order. */
export function readLeftOut(stored: readonly unknown[]): MemoryLeftOutView[] {
    return stored.map((raw: unknown, index): MemoryLeftOutView => {
        const record = isObject(raw) ? raw : null
        if (
            record === null || record.v !== 1 || !nonEmptyString(record.conversationId) || !nonEmptyString(record.rawHash)
            || !finiteNumber(record.at)
        ) {
            return { raw, index, readable: false, record: null }
        }
        return { raw, index, readable: true, record: record as MemoryLeftOutRecord }
    })
}

function readCasual(container: Record<string, unknown>): CasualChatsView {
    const stored = container.casualChats
    if (stored === undefined) {
        return { state: 'absent' }
    }
    if (isObject(stored) && stored.v === 1 && typeof stored.on === 'boolean' && finiteNumber(stored.at)) {
        return { state: 'readable', on: stored.on, record: stored as CasualChatsRecord }
    }
    return { state: 'unreadable' }
}

function readChoice(container: Record<string, unknown>): LegacyChoiceView {
    const stored = container.legacyChats
    if (stored === undefined) {
        return { state: 'absent' }
    }
    if (isObject(stored) && stored.v === 1 && (stored.choice === 'include' || stored.choice === 'exclude')) {
        return { state: 'readable', choice: stored.choice, record: stored as LegacyChoiceRecord }
    }
    return { state: 'unreadable' }
}

/** The recall count of a stored value: an integer in 1..32, else the default of 8. The stored value is never rewritten. */
export function readRecallCount(stored: unknown): number {
    return typeof stored === 'number' && Number.isInteger(stored) && stored >= MIN_RECALL_COUNT && stored <= MAX_RECALL_COUNT
        ? stored
        : DEFAULT_RECALL_COUNT
}

/** Whether a value of any shape is a recall size this build can use. */
export function isRecallSize(name: RecallSize, value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= RECALL_SIZES[name].min
}

function readRecallSize(name: RecallSize, stored: unknown): number {
    return isRecallSize(name, stored) ? stored : RECALL_SIZES[name].def
}

/** The stored container read leniently: absent, inert (kept untouched) or usable with every entry viewed. */
export function readMemory(stored: unknown): MemoryState {
    if (stored === undefined) {
        return { kind: 'absent' }
    }
    if (!isObject(stored) || stored.v !== 1) {
        return { kind: 'inert' }
    }
    const notes = stored.notes
    const suppressed = stored.suppressed
    const leftOut = stored.chatLeftOut
    if ((notes !== undefined && !Array.isArray(notes)) || (suppressed !== undefined && !Array.isArray(suppressed))
        || (leftOut !== undefined && !Array.isArray(leftOut))) {
        return { kind: 'inert' }
    }
    const rawNotes: unknown[] = Array.isArray(notes) ? notes : []
    const rawSuppressed: unknown[] = Array.isArray(suppressed) ? suppressed : []
    const rawLeftOut: unknown[] = Array.isArray(leftOut) ? leftOut : []
    return {
        kind: 'usable',
        raw: stored,
        rawNotes,
        rawSuppressed,
        rawLeftOut,
        notes: readNotes(rawNotes),
        suppressions: readSuppressions(rawSuppressed),
        leftOut: readLeftOut(rawLeftOut),
        choice: readChoice(stored),
        casual: readCasual(stored),
        recallCount: readRecallCount(stored.recallCount),
        recallBlockTokens: readRecallSize('recallBlockTokens', stored.recallBlockTokens),
        recallItemTokens: readRecallSize('recallItemTokens', stored.recallItemTokens),
    }
}

/** Whether an entry of any shape names exactly this assistant at its top level (the delete of an assistant removes it). */
export function entryCarriesAssistant(entry: unknown, assistantId: string): boolean {
    return isObject(entry) && entry.assistantId === assistantId
}

/** The length of a text in code points. */
export function codePointLength(text: string): number {
    let length = 0
    for (const _ of text) {
        length++
    }
    return length
}

/** The size of a value as canonical JSON in UTF-8 bytes; a value that cannot be serialized counts as infinitely large. */
export function containerBytes(value: unknown): number {
    try {
        return new TextEncoder().encode(JSON.stringify(value)).length
    }
    catch {
        return Number.POSITIVE_INFINITY
    }
}

/**
 * What a `.bin` leaves out of the memory: the notes. `count` is every stored note entry, `unreadable` the ones this version
 * cannot read; an inert container counts as one unreadable. An absent container, a container with no notes and the parts that
 * are dropped silently (the legacy choice, the recall count and the suppressions) name nothing.
 */
export function memoryLeftOut(db: { utilityMemory?: unknown }): { count: number, unreadable: number } {
    const state = readMemory(db.utilityMemory)
    if (state.kind === 'absent') {
        return { count: 0, unreadable: 0 }
    }
    if (state.kind === 'inert') {
        return { count: 1, unreadable: 1 }
    }
    return { count: state.notes.length, unreadable: state.notes.filter((note) => !note.readable).length }
}
