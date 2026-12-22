import type { JsonObject, JsonValue } from '../../blockFrame'
import type { Database } from '../../database.svelte'
import { canonicalJson, keyOfTail, parseStore2Key, UNIT_TYPE, type Ref, type UnitType } from '../format'
import { sealChunks } from './chat'
import { MAX_PAGES } from '../../../process/utility/conversations/conversationModel'
import { isJsonObject, listOrEmpty, plainObject, utf8Length } from './normalize'
import { chunkRefTuple, refTuple } from './shard'
import { CodecInputError, type EncodeOptions, type ReusableUnit } from './types'
import type { Encoder } from './split'

/**
 * Saved Utility conversations as store2 units: one type 31 page per group of conversations (creation order), one type 32
 * record and type 33 turn chunks per conversation. The writer parameters below are not format: a reader assumes none of
 * them (no split rule, cap, page size or unit size), so a store written with other values reads the same.
 */

/** Writer parameter: a chunk is sealed before the turn that would take its canonical list above this many bytes. */
export const CONVERSATION_CHUNK_CAP_BYTES = 131_072
/** Writer parameter: a page closes at this many entries... */
export const PAGE_ENTRIES = 64
/** ...or before an entry that would take its canonical body past this many bytes (an entry larger than it gets a page of its own). */
export const PAGE_CAP_BYTES = 262_144

export interface ConversationParams {
    chunkCapBytes: number
    pageEntries: number
    pageCapBytes: number
    /** A readable conversation that would need a page beyond this many is not saved (the manifest names every page). */
    maxPages: number
}

export const DEFAULT_CONVERSATION_PARAMS: Readonly<ConversationParams> = {
    chunkCapBytes: CONVERSATION_CHUNK_CAP_BYTES,
    pageEntries: PAGE_ENTRIES,
    pageCapBytes: PAGE_CAP_BYTES,
    maxPages: MAX_PAGES,
}

/** Bytes of a page body around its entries: `{"conversations":[` and `],"v":1}`. */
const PAGE_FRAME_BYTES = 26

/** The identity prefixes of the units, in-memory reuse handles that are never stored. */
export const IDENTITY_CONVERSATION_PAGE = 'ucp:'
export const IDENTITY_CONVERSATION = 'uc:'
export const IDENTITY_CONVERSATION_CHUNK = 'uct:'
/** A unit a placeholder's page entry names, carried by its own key. */
export const IDENTITY_CONVERSATION_KEPT = 'uck:'

/** A conversation the pass could read: the record without its body version, and the turns, as plain JSON. */
export interface ReadConversation {
    readonly kind: 'conversation'
    readonly id: string
    readonly record: JsonObject
    readonly turns: readonly JsonObject[]
}

/** A placeholder: the page entry the boot read, copied verbatim, so every unit it names is carried by the same Refs. */
export interface HeldConversation {
    readonly kind: 'held'
    readonly id: string
    readonly entry: JsonObject
}

export interface NormalizedConversations {
    readonly items: readonly (ReadConversation | HeldConversation)[]
}

/**
 * Reads `db.utilityConversations` as plain JSON, in list order; nothing here touches an `Encoder`. A readable
 * conversation has a `turns` list, a `record` object and a non-empty string id that no other readable conversation
 * holds; a placeholder has a `storedEntry` object. Anything else is a fault of the data and fails the pass.
 */
export function normalizeConversations(db: Database): NormalizedConversations {
    const seen = new Set<string>()
    const items = listOrEmpty(db.utilityConversations, 'utilityConversations').map((value, index): ReadConversation | HeldConversation => {
        const where = `utilityConversations[${index}]`
        const plain = plainObject(value, where)
        if (Array.isArray(plain.turns)) {
            if (typeof plain.id !== 'string' || plain.id === '') {
                throw new CodecInputError(`${where}.id is not a non-empty string.`)
            }
            if (seen.has(plain.id)) {
                throw new CodecInputError(`${where} repeats the conversation id ${plain.id}.`)
            }
            seen.add(plain.id)
            const turns = plain.turns.map((turn, turnIndex): JsonObject => {
                if (!isJsonObject(turn)) {
                    throw new CodecInputError(`${where}.turns[${turnIndex}] is not an object.`)
                }
                return turn
            })
            const record = plain.record
            if (!isJsonObject(record)) {
                throw new CodecInputError(`${where}.record is not an object.`)
            }
            return { kind: 'conversation', id: plain.id, record, turns }
        }
        const stored = plain.storedEntry
        if (!isJsonObject(stored)) {
            throw new CodecInputError(`${where} is neither a conversation nor a placeholder.`)
        }
        return { kind: 'held', id: typeof plain.id === 'string' ? plain.id : '', entry: stored }
    })
    return { items }
}

/** The stored unit a Ref value names, or undefined when the value is not a well-formed Ref to a unit key. */
function heldUnitOf(value: JsonValue | undefined, type: UnitType): ReusableUnit | undefined {
    if (!Array.isArray(value) || value.length < 3) {
        return undefined
    }
    const [tail, bytes, crc] = value
    if (typeof tail !== 'string' || typeof bytes !== 'number' || typeof crc !== 'number') {
        return undefined
    }
    const key = keyOfTail(tail)
    if (parseStore2Key(key)?.shape !== 'unit') {
        return undefined
    }
    return { key, type, ref: [tail, bytes, crc] }
}

/** Every unit a placeholder's entry names (the record, then the chunks), or undefined when any Ref of it is not well-formed. */
function heldUnitsOf(entry: JsonObject): ReusableUnit[] | undefined {
    const record = heldUnitOf(entry.record, UNIT_TYPE.utilityConversationRecord)
    if (record === undefined || !Array.isArray(entry.chunks)) {
        return undefined
    }
    const units = [record]
    for (const chunk of entry.chunks) {
        const unit = heldUnitOf(chunk, UNIT_TYPE.utilityTurnChunk)
        if (unit === undefined) {
            return undefined
        }
        units.push(unit)
    }
    return units
}

/**
 * The keys of every unit the page's placeholders name. It runs ahead of a peer read and never decides anything: a list or
 * an entry that does not read contributes nothing (the merge parks a list it cannot read), and a readable conversation is
 * never copied.
 */
export function heldUnitKeysOf(db: Database): Set<string> {
    const keys = new Set<string>()
    const list: unknown = db.utilityConversations
    if (!Array.isArray(list)) {
        return keys
    }
    for (const value of list) {
        if (typeof value !== 'object' || value === null) {
            continue
        }
        const { turns, storedEntry } = value as { turns?: unknown, storedEntry?: unknown }
        if (Array.isArray(turns)) {
            continue
        }
        try {
            for (const unit of heldUnitsOf(plainObject(storedEntry, 'storedEntry')) ?? []) {
                keys.add(unit.key)
            }
        } catch (error) {
            if (!(error instanceof CodecInputError)) {
                throw error
            }
        }
    }
    return keys
}

/**
 * The chunks of a turn list: sealed before the turn that would take the canonical list over `cap`, a larger turn alone
 * in its own chunk. Boundaries depend only on earlier turns, so an append rewrites the last chunk (or adds one) and
 * removing a tail moves no earlier boundary. No turns give no chunk.
 */
export function sealTurnChunks(turns: readonly JsonObject[], cap: number): JsonObject[][] {
    return turns.length === 0 ? [] : sealChunks(turns, cap)
}

/**
 * Groups the page entries in order: a page closes at `pageEntries` entries or before an entry that would take its
 * canonical body past `pageCapBytes`; an entry larger than the cap gets a page of its own. Membership is greedy, so an
 * entry whose growth crosses the cap re-flows the later pages (a cost, never a correctness matter).
 */
export function groupConversationPages(entries: readonly JsonObject[], pageEntries: number, pageCapBytes: number): JsonObject[][] {
    const pages: JsonObject[][] = []
    let current: JsonObject[] = []
    let size = PAGE_FRAME_BYTES
    for (const entry of entries) {
        const length = utf8Length(canonicalJson(entry))
        const added = length + (current.length > 0 ? 1 : 0)
        if (current.length > 0 && (current.length >= pageEntries || size + added > pageCapBytes)) {
            pages.push(current)
            current = []
            size = PAGE_FRAME_BYTES
        }
        size += length + (current.length > 0 ? 1 : 0)
        current.push(entry)
    }
    if (current.length > 0) {
        pages.push(current)
    }
    return pages
}

/**
 * The bodies the writer puts, in one place so anything that must reproduce its bytes (a digest comparison, a page
 * re-emit check) builds them the same way: a record unit is the record with the body version, a chunk unit its turns,
 * a page its entries, an entry its id and the Refs of its record and chunks.
 */
export function conversationRecordBody(record: JsonObject): JsonObject {
    return { ...record, v: 1 }
}

export function conversationChunkBody(turns: JsonObject[]): JsonObject {
    return { v: 1, turns }
}

export function conversationPageBody(conversations: JsonObject[]): JsonObject {
    return { v: 1, conversations }
}

export function conversationEntryOf(id: string, record: Ref, chunks: readonly { ref: Ref, turns: number }[]): JsonObject {
    return { id, record: refTuple(record), chunks: chunks.map(chunk => chunkRefTuple(chunk.ref, chunk.turns)) }
}

/** The longest a Ref of any unit can print: a 26-character tail, 10-digit size and checksum and a 6-digit item count. */
const WORST_REF_JSON = `["u-${'x'.repeat(26)}",4294967295,4294967295]`
const WORST_CHUNK_REF_JSON = `["u-${'x'.repeat(26)}",4294967295,4294967295,999999]`

/**
 * The canonical length a readable conversation's page entry cannot exceed, known before its units are put: the id and the
 * Refs at their longest. The guard below uses it, so a conversation that will not fit is never put.
 */
export function entryLengthBound(id: string, chunkCount: number): number {
    return utf8Length(canonicalJson({ id })) - 1
        + utf8Length(`,"record":${WORST_REF_JSON},"chunks":[${Array.from({ length: chunkCount }, () => WORST_CHUNK_REF_JSON).join(',')}]}`)
}

/**
 * A page entry as long as `entryLengthBound` says, for a writer that must know how many pages a list will need before it
 * accepts a change (the pages a pass cannot put are dropped from the save, so the writer refuses to reach them).
 */
export function worstCaseEntry(id: string, chunkCount: number): JsonObject {
    const tail = `u-${'x'.repeat(26)}`
    return {
        id,
        record: [tail, 4294967295, 4294967295],
        chunks: Array.from({ length: chunkCount }, () => [tail, 4294967295, 4294967295, 999999]),
    }
}

function paramsOf(options: EncodeOptions): ConversationParams {
    return { ...DEFAULT_CONVERSATION_PARAMS, ...options.conversationParams }
}

/**
 * Puts the units of every conversation, then the pages over them (`putParent`, so the scoped plan rewrites each page over
 * the final child Refs; children precede their parents). A readable conversation is a type 32 record (`uc:<id>`) and
 * type 33 chunks (family `uct:<id>:`); a placeholder is emitted as its stored entry and every unit it names goes into
 * `encoder.carried` by those stored Refs, never by identity from the previous encoding. A placeholder whose Refs are not
 * well-formed unit keys (an in-memory fault) is left out and reported as never saved when the pass skips items, and fails the pass otherwise. Page, entry and chunk top-level
 * fields are writer-owned: only `v`, `conversations`, `id`, `record`, `chunks` and `turns` are written.
 * A readable conversation that would need a page past `maxPages` is left out under `skipItems`, but the conversation writer
 * refuses every list that reaches that page, so the skip is a backstop for a list the writer did not build.
 */
export function emitConversations(normalized: NormalizedConversations, encoder: Encoder): Ref[] {
    const params = paramsOf(encoder.options)
    const entries: JsonObject[] = []
    // The pages the entries so far need, counted the way `groupConversationPages` closes them.
    let pageCount = 0
    let inPage = 0
    let pageSize = 0
    const opensPage = (length: number): boolean => inPage === 0 || inPage >= params.pageEntries || pageSize + length + 1 > params.pageCapBytes
    const place = (length: number): void => {
        if (opensPage(length)) {
            pageCount++
            inPage = 0
            pageSize = PAGE_FRAME_BYTES
        }
        pageSize += length + (inPage > 0 ? 1 : 0)
        inPage++
    }
    for (const item of normalized.items) {
        if (item.kind === 'held') {
            const units = heldUnitsOf(item.entry)
            if (units === undefined) {
                const cause = new CodecInputError(`The stored entry of the unreadable conversation ${item.id} names a unit that is not a store2 unit key.`)
                if (!encoder.skipItems) {
                    throw cause
                }
                encoder.skippedItems.push({ scope: 'conversations', key: `${IDENTITY_CONVERSATION}${item.id}`, label: `"${item.id}"`, saved: false, cause })
                continue
            }
            for (const unit of units) {
                encoder.carried.set(`${IDENTITY_CONVERSATION_KEPT}${unit.key}`, unit)
            }
            entries.push(item.entry)
            place(utf8Length(canonicalJson(item.entry)))
            continue
        }
        const sealed = sealTurnChunks(item.turns, params.chunkCapBytes)
        const bound = entryLengthBound(item.id, sealed.length)
        if (opensPage(bound) && pageCount >= params.maxPages) {
            const cause = new CodecInputError(`The conversation ${item.id} would need more than ${params.maxPages} pages.`)
            if (!encoder.skipItems) {
                throw cause
            }
            encoder.skippedItems.push({ scope: 'conversations', key: `${IDENTITY_CONVERSATION}${item.id}`, label: `"${item.id}"`, saved: false, cause })
            continue
        }
        place(bound)
        const record = encoder.put(`${IDENTITY_CONVERSATION}${item.id}`, UNIT_TYPE.utilityConversationRecord, conversationRecordBody(item.record))
        const family = `${IDENTITY_CONVERSATION_CHUNK}${item.id}:`
        const chunks = sealed.map((turns, k) => {
            const unit = encoder.putReusing(`${family}${k}`, UNIT_TYPE.utilityTurnChunk, conversationChunkBody(turns), family)
            return { ref: unit.ref, turns: turns.length }
        })
        entries.push(conversationEntryOf(item.id, record.ref, chunks))
    }
    const pages = groupConversationPages(entries, params.pageEntries, params.pageCapBytes)
    if (pages.length > params.maxPages) {
        throw new CodecInputError(`The saved conversations need ${pages.length} pages, more than the ${params.maxPages} a manifest names.`)
    }
    return pages.map((conversations, index) =>
        refTuple(encoder.putParent(`${IDENTITY_CONVERSATION_PAGE}${index}`, UNIT_TYPE.utilityConversationPage, conversationPageBody(conversations)).ref))
}
