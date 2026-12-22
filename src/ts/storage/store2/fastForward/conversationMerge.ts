import type { JsonObject } from '../../blockFrame'
import type { Database } from '../../database.svelte'
import type { SavedConversation } from '../../../process/utility/conversations/conversationModel'
import {
    assembleConversationEntry, CodecAssembleError, CodecInputError, conversationChunkBody, conversationEntryOf, conversationPageBody, conversationRecordBody,
    groupConversationPages, IDENTITY_CONVERSATION, IDENTITY_CONVERSATION_CHUNK, isJsonObject, normalizeConversations, sameJsonValue, sealTurnChunks, storedEntryOf,
    toPlainJson, unitDigest,
    type ConversationParams, type HeldConversation, type PreviousEncoding, type ReadConversation, type UnitSource,
} from '../codec'
import { canonicalJson, encodeUnit, keyOfRef, readUnit, UNIT_TYPE, type ConversationEntry, type ConversationPage } from '../format'
import { checkedBytes, type StoredTree } from '../previousOfTree'
import type { GuardEntry } from './guard'
import type { ConversationFastForwardHost, Step } from './prepare'

/**
 * The saved Utility conversations of a peer's tree against this page's list. A conversation the peer changed, added or
 * removed and this page did not change is taken; so is one both pages changed into the same content (equal turn ids in
 * order, copies that differ only in turn `at` and record `updatedAt`); every other case parks. A change to a conversation
 * a reply is running in here waits instead: the result then names the ids and takes and drops nothing, so the whole run
 * decides again once they are idle. Another park wins over a wait. Nothing here writes: the result is the steps and the
 * guard entries, a wait, or a park that leaves the database as it was.
 */

export type ConversationMerge =
    | { kind: 'park' }
    | { kind: 'wait', ids: string[] }
    | { kind: 'ok', steps: Step[], guard: GuardEntry[] }

export interface ConversationMergeInput {
    db: Database
    old: PreviousEncoding
    target: StoredTree
    next: PreviousEncoding
    /** Absent when the page offers no conversation seam: every peer change to a conversation parks. */
    host: ConversationFastForwardHost | undefined
    params: ConversationParams
}

/** A unit of a conversation as the acknowledged encoding holds it. */
interface BaseUnit {
    identity: string
    key: string
    digest: string | undefined
}

/** One place of the merged list: this page's own object, or a conversation assembled from the peer's tree. */
type Placed =
    | { kind: 'kept', index: number }
    | { kind: 'fresh', id: string, value: JsonObject }

const PARK: ConversationMerge = { kind: 'park' }

/** The record and the chunks of `id` the acknowledged encoding holds, in order; null when it holds no record of the id. */
function baseUnitsOf(old: PreviousEncoding, id: string): BaseUnit[] | null {
    const record = old.units.get(`${IDENTITY_CONVERSATION}${id}`)
    if (record === undefined) {
        return null
    }
    const units: BaseUnit[] = [{ identity: `${IDENTITY_CONVERSATION}${id}`, key: record.key, digest: record.digest }]
    for (let chunk = 0; ; chunk++) {
        const identity = `${IDENTITY_CONVERSATION_CHUNK}${id}:${chunk}`
        const held = old.units.get(identity)
        if (held === undefined) {
            return units
        }
        units.push({ identity, key: held.key, digest: held.digest })
    }
}

/** The keys of a peer entry's record and chunks, in the order `baseUnitsOf` lists them. */
const keysOfEntry = (entry: ConversationEntry): string[] => [keyOfRef(entry.record), ...entry.chunks.map(chunk => keyOfRef(chunk))]

/** Whether this page's conversation encodes, with the writer's body helpers, to the very units the acknowledged encoding digests. */
function digestEqual(item: ReadConversation, base: readonly BaseUnit[], params: ConversationParams): boolean {
    if (unitDigest(encodeUnit(UNIT_TYPE.utilityConversationRecord, conversationRecordBody(item.record))) !== base[0].digest) {
        return false
    }
    const chunks = sealTurnChunks(item.turns, params.chunkCapBytes)
    return chunks.length === base.length - 1
        && chunks.every((turns, index) => unitDigest(encodeUnit(UNIT_TYPE.utilityTurnChunk, conversationChunkBody(turns))) === base[index + 1].digest)
}

/**
 * The framed bytes of the units this page's conversation encodes to, by the key the acknowledged encoding holds them under.
 * The read does not fetch a unit whose key the acknowledged encoding already names, and a conversation this page did not
 * change (`digestEqual`) is those units, so the taken conversation's unchanged units are read from here.
 */
function unitBytesOf(item: ReadConversation, base: readonly BaseUnit[], params: ConversationParams): Map<string, Uint8Array> {
    const bytes = new Map<string, Uint8Array>()
    bytes.set(base[0].key, encodeUnit(UNIT_TYPE.utilityConversationRecord, conversationRecordBody(item.record)))
    sealTurnChunks(item.turns, params.chunkCapBytes).forEach((turns, index) => {
        bytes.set(base[index + 1].key, encodeUnit(UNIT_TYPE.utilityTurnChunk, conversationChunkBody(turns)))
    })
    return bytes
}

/**
 * The framed bytes of the units this page's conversation encodes to that are the very units the acknowledged encoding
 * holds (equal digest at the same position), by the key it holds them under. Positions past the acknowledged encoding's
 * units are left out: a conversation that grew a chunk has more units than `base`. A unit that differs is not offered, so
 * the peer's entry is only ever checked against bytes the acknowledged encoding already vouches for.
 */
function matchingUnitBytesOf(item: ReadConversation, base: readonly BaseUnit[], params: ConversationParams): Map<string, Uint8Array> {
    const bytes = new Map<string, Uint8Array>()
    const offer = (position: number, framed: Uint8Array): void => {
        if (position < base.length && unitDigest(framed) === base[position].digest) {
            bytes.set(base[position].key, framed)
        }
    }
    offer(0, encodeUnit(UNIT_TYPE.utilityConversationRecord, conversationRecordBody(item.record)))
    sealTurnChunks(item.turns, params.chunkCapBytes).forEach((turns, index) => {
        offer(index + 1, encodeUnit(UNIT_TYPE.utilityTurnChunk, conversationChunkBody(turns)))
    })
    return bytes
}

/** `value` without its own top-level member `name`. */
function withoutMember(value: JsonObject, name: string): JsonObject {
    const copy: JsonObject = { ...value }
    delete copy[name]
    return copy
}

/**
 * Whether this page's copy and the peer's assembled copy of one conversation hold the same content: the turn ids equal in
 * order, every turn equal apart from its `at`, and the records equal apart from `updatedAt`. Compared as plain JSON by
 * value, never by key order. Two racing imports of one scheduled pair differ in exactly those two clocks.
 */
function sameContent(mine: ReadConversation, theirs: JsonObject): boolean {
    const theirTurns = theirs.turns
    const theirRecord = theirs.record
    if (!Array.isArray(theirTurns) || !isJsonObject(theirRecord) || theirTurns.length !== mine.turns.length) {
        return false
    }
    if (!sameJsonValue(withoutMember(mine.record, 'updatedAt'), withoutMember(theirRecord, 'updatedAt'))) {
        return false
    }
    return mine.turns.every((turn, index) => {
        const other = theirTurns[index]
        return typeof turn.id === 'string' && isJsonObject(other) && other.id === turn.id && sameJsonValue(withoutMember(turn, 'at'), withoutMember(other, 'at'))
    })
}

export function mergeConversations(input: ConversationMergeInput): ConversationMerge {
    const { db, old, target, next, host, params } = input
    if (host === undefined) {
        return PARK
    }

    // Theirs (T): the peer's entries in page and entry order, and the proof that this build would have written those pages.
    const theirs: ConversationEntry[] = []
    const pageBytes: Uint8Array[] = []
    for (const ref of target.manifest.fixed.utilityConversations ?? []) {
        const bytes = checkedBytes(target.source, ref)
        const parsed = bytes === undefined ? null : readUnit(bytes, UNIT_TYPE.utilityConversationPage)
        if (bytes === undefined || parsed === null || parsed.status !== 'ok') {
            return PARK
        }
        pageBytes.push(bytes)
        theirs.push(...(parsed.value.body as ConversationPage).conversations)
    }
    const theirsById = new Map<string, ConversationEntry>()
    for (const entry of theirs) {
        if (theirsById.has(entry.id)) {
            return PARK
        }
        theirsById.set(entry.id, entry)
    }
    const regrouped = groupConversationPages(
        theirs.map(entry => conversationEntryOf(entry.id, entry.record, entry.chunks.map(chunk => ({ ref: chunk, turns: chunk[3] })))),
        params.pageEntries, params.pageCapBytes,
    )
    if (regrouped.length !== pageBytes.length
        || regrouped.some((page, index) => unitDigest(encodeUnit(UNIT_TYPE.utilityConversationPage, conversationPageBody(page))) !== unitDigest(pageBytes[index]))) {
        return PARK
    }

    // Mine (M): the list as the writer reads it, and the objects the list holds.
    let items: readonly (ReadConversation | HeldConversation)[]
    try {
        items = normalizeConversations(db).items
    } catch (error) {
        if (error instanceof CodecInputError) {
            return PARK
        }
        throw error
    }
    const liveItems: SavedConversation[] = db.utilityConversations ?? []
    if (liveItems.length !== items.length) {
        return PARK
    }
    const readableAt = new Map<string, number>()
    const heldAt = new Map<string, number>()
    for (const [index, item] of items.entries()) {
        if (item.id === '') {
            return PARK
        }
        if (readableAt.has(item.id) || heldAt.has(item.id)) {
            // An id this page lists twice (a placeholder beside a readable twin, or two placeholders): the merge does not keep them apart.
            return PARK
        }
        (item.kind === 'conversation' ? readableAt : heldAt).set(item.id, index)
    }
    const readable = (id: string): ReadConversation | undefined => {
        const index = readableAt.get(id)
        const item = index === undefined ? undefined : items[index]
        return item?.kind === 'conversation' ? item : undefined
    }

    // The ids this page's encoding holds a record of (B), the ids the peer holds, and what this page lists.
    const ids = new Set<string>()
    for (const identity of old.units.keys()) {
        if (identity.startsWith(IDENTITY_CONVERSATION)) {
            ids.add(identity.slice(IDENTITY_CONVERSATION.length))
        }
    }
    for (const id of theirsById.keys()) {
        ids.add(id)
    }
    for (const id of [...readableAt.keys(), ...heldAt.keys()]) {
        ids.add(id)
    }

    const taken = new Map<string, ConversationEntry>()
    /** For a taken conversation this page held: the bytes of its units under the acknowledged keys. */
    const unchanged = new Map<string, ReadonlyMap<string, Uint8Array>>()
    const dropped: string[] = []
    /** Changed ids a reply is running in here: the slot stays this page's own and the run waits. */
    const waitIds = new Set<string>()
    const localDeletes = new Set<string>()
    const mineOnly = new Set<number>()
    const guard: GuardEntry[] = []
    for (const id of ids) {
        const entry = theirsById.get(id)
        const base = baseUnitsOf(old, id)
        const touched = base !== null && (entry === undefined || keysOfEntry(entry).join() !== base.map(unit => unit.key).join())
        const heldIndex = heldAt.get(id)
        if (heldIndex !== undefined) {
            const held = items[heldIndex] as HeldConversation
            if (entry === undefined || canonicalJson(held.entry) !== canonicalJson(storedEntryOf(entry)) || touched) {
                return PARK
            }
            continue
        }
        const mine = readable(id)
        if (base !== null) {
            if (!touched) {
                if (mine === undefined) {
                    localDeletes.add(id)
                }
                continue
            }
            if (base.some(unit => unit.digest === undefined)) {
                return PARK
            }
            if (entry !== undefined) {
                if (mine === undefined) {
                    return PARK
                }
                if (host.busy(id)) {
                    waitIds.add(id)
                    continue
                }
                if (digestEqual(mine, base, params)) {
                    unchanged.set(id, unitBytesOf(mine, base, params))
                } else {
                    // Both pages changed it: only a copy that holds the same content as the peer's is taken.
                    const offered = matchingUnitBytesOf(mine, base, params)
                    let theirsCopy: JsonObject
                    try {
                        theirsCopy = assembleConversationEntry({ get: key => target.source.get(key) ?? offered.get(key) }, entry, `conversation ${id}`)
                    } catch (error) {
                        if (error instanceof CodecAssembleError) {
                            return PARK
                        }
                        throw error
                    }
                    if (!sameContent(mine, theirsCopy)) {
                        return PARK
                    }
                    unchanged.set(id, offered)
                }
                taken.set(id, entry)
                for (const unit of base) {
                    if (next.units.get(unit.identity)?.key !== unit.key) {
                        guard.push({ kind: 'unit', identity: unit.identity, digest: unit.digest as string })
                    }
                }
            } else if (mine !== undefined) {
                if (host.busy(id)) {
                    waitIds.add(id)
                    continue
                }
                if (!digestEqual(mine, base, params)) {
                    return PARK
                }
                dropped.push(id)
                for (const unit of base) {
                    guard.push({ kind: 'unit', identity: unit.identity, digest: unit.digest as string })
                }
            }
        } else if (entry !== undefined) {
            if (mine !== undefined || host.tombstoned(id)) {
                return PARK
            }
            if (host.busy(id)) {
                waitIds.add(id)
                continue
            }
            taken.set(id, entry)
        } else if (mine !== undefined) {
            mineOnly.add(readableAt.get(id) as number)
        }
    }

    // The merged list: the peer's order for every id it holds, a conversation only this page has after its predecessor.
    const order = theirs.map(entry => entry.id).filter(id => !localDeletes.has(id))
    const inOrder = new Set(order)
    const groups = new Map<string | null, number[]>()
    for (const index of [...mineOnly].sort((a, b) => a - b)) {
        let anchor: string | null = null
        for (let back = index - 1; back >= 0; back--) {
            if (inOrder.has(items[back].id)) {
                anchor = items[back].id
                break
            }
        }
        groups.set(anchor, [...groups.get(anchor) ?? [], index])
    }
    const placed: Placed[] = (groups.get(null) ?? []).map((index): Placed => ({ kind: 'kept', index }))
    for (const id of order) {
        if (waitIds.has(id)) {
            continue
        }
        const entry = taken.get(id)
        if (entry !== undefined) {
            let assembled: JsonObject
            const held = unchanged.get(id)
            const source: UnitSource = held === undefined ? target.source : { get: key => target.source.get(key) ?? held.get(key) }
            try {
                assembled = assembleConversationEntry(source, entry, `conversation ${id}`)
            } catch (error) {
                if (error instanceof CodecAssembleError) {
                    return PARK
                }
                throw error
            }
            placed.push({ kind: 'fresh', id, value: assembled })
        } else {
            const index = readableAt.get(id) ?? heldAt.get(id)
            if (index === undefined) {
                return PARK
            }
            placed.push({ kind: 'kept', index })
        }
        for (const index of groups.get(id) ?? []) {
            placed.push({ kind: 'kept', index })
        }
    }

    // Every park above and in the placement wins; a wait carries no take, drop or guard entry.
    if (waitIds.size > 0) {
        return { kind: 'wait', ids: [...waitIds] }
    }
    if (taken.size === 0 && dropped.length === 0 && placed.length === items.length && placed.every((place, index) => place.kind === 'kept' && place.index === index)) {
        return { kind: 'ok', steps: [], guard }
    }
    return { kind: 'ok', steps: [conversationsStep(db, liveItems, placed, host, dropped, order.filter(id => taken.has(id)))], guard }
}

/** Writes the merged list as one new array: this page's own objects by reference, the taken ones fresh. */
function conversationsStep(
    db: Database, live: readonly SavedConversation[], placed: readonly Placed[], host: ConversationFastForwardHost, dropped: readonly string[], taken: readonly string[],
): Step {
    const key = 'utilityConversations'
    return {
        apply() {
            const had = Object.hasOwn(db, key)
            const before: unknown = Reflect.get(db, key)
            Reflect.set(db, key, placed.map(place => place.kind === 'kept' ? live[place.index] : structuredClone(place.value)))
            return () => {
                if (had) {
                    Reflect.set(db, key, before)
                } else {
                    Reflect.deleteProperty(db, key)
                }
            }
        },
        verify() {
            const now: unknown = Reflect.get(db, key)
            return Array.isArray(now) && now.length === placed.length
                && placed.every((place, index) => place.kind === 'kept' ? now[index] === live[place.index] : sameJsonValue(toPlainJson(now[index]), place.value))
        },
        after() {
            for (const id of dropped) {
                try {
                    host.dropped(id)
                } catch (error) {
                    console.error(error)
                }
            }
            for (const id of taken) {
                try {
                    host.taken(id)
                } catch (error) {
                    console.error(error)
                }
            }
        },
    }
}
