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
import type { EntityUnit } from './read'

/**
 * The saved Utility conversations of a peer's tree against this page's list. A conversation the peer changed, added or
 * removed and this page did not change is taken; so is one both pages changed into the same content (equal turn ids in
 * order, copies that differ only in turn `at` and record `updatedAt`). When one page deleted a conversation and the other
 * changed it, the change wins: the peer's copy replaces this page's deletion (its tombstone is lifted), and this page's
 * changed copy stays when the peer deleted it. A peer add of an id this page deleted is taken the same way. Every other
 * case parks. A change to a conversation a reply is running in here waits instead: the result then names the ids and takes
 * and drops nothing, so the whole run decides again once they are idle. Another park wins over a wait. A taken
 * conversation whose units the peer's source lacks is a `need`: the units are named, read and the run decides again.
 *
 * A conversation this page holds as a placeholder (unreadable, or a repeat of an id) is carried by reference, never read:
 * the peer's entry equal to it is placed in the peer's order as this page's own object, and only a placeholder no peer
 * entry matches, or a repeat that matches none, parks. Nothing here writes: the result is the steps and the guard
 * entries, a wait, a need, or a park that leaves the database as it was.
 */

export type ConversationMerge =
    | { kind: 'park' }
    | { kind: 'wait', ids: string[] }
    | { kind: 'need', units: EntityUnit[] }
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

/**
 * The Guard B entries of a converge for this page's own copy: every unit it encodes to (the record, then each sealed chunk)
 * whose digest differs from the acknowledged encoding's unit at that position (or has none there) and from the digest `next`
 * holds under the same identity. A stale writer that still holds this pre-take copy writes exactly those units back; a unit
 * `next` already holds with the same digest is never written, so an entry for it could not hit.
 */
function convergedGuardEntries(mine: ReadConversation, base: readonly BaseUnit[], next: PreviousEncoding, params: ConversationParams): GuardEntry[] {
    const entries: GuardEntry[] = []
    const consider = (position: number, identity: string, framed: Uint8Array): void => {
        const digest = unitDigest(framed)
        if (digest !== (position < base.length ? base[position].digest : undefined) && digest !== next.units.get(identity)?.digest) {
            entries.push({ kind: 'unit', identity, digest })
        }
    }
    consider(0, `${IDENTITY_CONVERSATION}${mine.id}`, encodeUnit(UNIT_TYPE.utilityConversationRecord, conversationRecordBody(mine.record)))
    sealTurnChunks(mine.turns, params.chunkCapBytes).forEach((turns, index) => {
        consider(index + 1, `${IDENTITY_CONVERSATION_CHUNK}${mine.id}:${index}`, encodeUnit(UNIT_TYPE.utilityTurnChunk, conversationChunkBody(turns)))
    })
    return entries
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

/** One entry of the peer's list: the conversation of its id, or a stored entry this page holds as a placeholder and only carries. */
type Classified =
    | { kind: 'primary', entry: ConversationEntry }
    | { kind: 'opaque', heldIndex: number }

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
    const regrouped = groupConversationPages(
        theirs.map(entry => conversationEntryOf(entry.id, entry.record, entry.chunks.map(chunk => ({ ref: chunk, turns: chunk[3] })))),
        params.pageEntries, params.pageCapBytes,
    )
    if (regrouped.length !== pageBytes.length
        || regrouped.some((page, index) => unitDigest(encodeUnit(UNIT_TYPE.utilityConversationPage, conversationPageBody(page))) !== unitDigest(pageBytes[index]))) {
        return PARK
    }

    // Mine (M): the list as the writer reads it, and the objects the list holds. A readable id is unique here (the read
    // refuses a repeat); a placeholder is matched by its stored entry, never by its id.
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
    const heldIds = new Set<string>()
    /** The indices of this page's placeholders by their canonical stored entry; a match takes the first one left. */
    const heldByEntry = new Map<string, number[]>()
    let heldCount = 0
    for (const [index, item] of items.entries()) {
        if (item.kind === 'conversation') {
            readableAt.set(item.id, index)
        } else {
            heldIds.add(item.id)
            const canonical = canonicalJson(item.entry)
            heldByEntry.set(canonical, [...heldByEntry.get(canonical) ?? [], index])
            heldCount++
        }
    }
    const readable = (id: string): ReadConversation | undefined => {
        const index = readableAt.get(id)
        const item = index === undefined ? undefined : items[index]
        return item?.kind === 'conversation' ? item : undefined
    }

    // Classify every peer entry in page order. The first holder of an id this page reads is the conversation (primary). An
    // entry equal to one of this page's placeholders is opaque: kept by reference, never read, never assembled. Any other
    // first holder is the conversation; any other repeat has no counterpart here and parks, as does a placeholder no
    // entry matches (the peer removed or changed it).
    const classified: Classified[] = []
    const primaryById = new Map<string, ConversationEntry>()
    const opaqueIds = new Set<string>()
    const seenIds = new Set<string>()
    let matched = 0
    for (const entry of theirs) {
        const first = !seenIds.has(entry.id)
        seenIds.add(entry.id)
        if (first && readableAt.has(entry.id)) {
            classified.push({ kind: 'primary', entry })
            primaryById.set(entry.id, entry)
            continue
        }
        const heldIndex = heldByEntry.get(canonicalJson(storedEntryOf(entry)))?.shift()
        if (heldIndex !== undefined) {
            classified.push({ kind: 'opaque', heldIndex })
            opaqueIds.add(entry.id)
            matched++
        } else if (first) {
            classified.push({ kind: 'primary', entry })
            primaryById.set(entry.id, entry)
        } else {
            return PARK
        }
    }
    if (matched !== heldCount) {
        return PARK
    }

    // The ids this page's encoding holds a record of (B), the ids the peer holds as conversations, and what this page reads.
    const ids = new Set<string>()
    for (const identity of old.units.keys()) {
        if (identity.startsWith(IDENTITY_CONVERSATION)) {
            ids.add(identity.slice(IDENTITY_CONVERSATION.length))
        }
    }
    for (const id of primaryById.keys()) {
        ids.add(id)
    }
    for (const id of readableAt.keys()) {
        ids.add(id)
    }

    const taken = new Map<string, ConversationEntry>()
    /** For a taken conversation this page held: the bytes of its units under the acknowledged keys. */
    const unchanged = new Map<string, ReadonlyMap<string, Uint8Array>>()
    const dropped: string[] = []
    /** Taken ids whose tombstone here is lifted: the peer's copy replaces this page's deletion. */
    const restored: string[] = []
    /** Changed ids a reply is running in here: the slot stays this page's own and the run waits. */
    const waitIds = new Set<string>()
    const localDeletes = new Set<string>()
    const mineOnly = new Set<number>()
    const guard: GuardEntry[] = []
    /** The units of `base` the take replaces: a stale writer that still holds them is caught by Guard B. */
    const guardReplaced = (base: readonly BaseUnit[]): void => {
        for (const unit of base) {
            if (next.units.get(unit.identity)?.key !== unit.key) {
                guard.push({ kind: 'unit', identity: unit.identity, digest: unit.digest as string })
            }
        }
    }
    for (const id of ids) {
        const entry = primaryById.get(id)
        const mine = readable(id)
        if (entry === undefined && mine === undefined && (heldIds.has(id) || opaqueIds.has(id))) {
            // Only placeholders carry this id: they are kept as they are, whatever the acknowledged encoding holds of it.
            continue
        }
        const base = baseUnitsOf(old, id)
        const touched = base !== null && (entry === undefined || keysOfEntry(entry).join() !== base.map(unit => unit.key).join())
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
                if (host.busy(id) || (mine === undefined && host.unwinding(id))) {
                    waitIds.add(id)
                    continue
                }
                if (mine === undefined) {
                    // This page deleted it and the peer changed it: the peer's copy is taken and the deletion undone.
                    taken.set(id, entry)
                    restored.push(id)
                    guardReplaced(base)
                    continue
                }
                let converged = false
                if (digestEqual(mine, base, params)) {
                    unchanged.set(id, unitBytesOf(mine, base, params))
                } else {
                    converged = true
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
                guardReplaced(base)
                if (converged) {
                    guard.push(...convergedGuardEntries(mine, base, next, params))
                }
            } else if (mine !== undefined) {
                if (host.busy(id)) {
                    waitIds.add(id)
                    continue
                }
                if (!digestEqual(mine, base, params)) {
                    // The peer removed it and this page changed it: this page's copy stays, and the next commit writes it again.
                    mineOnly.add(readableAt.get(id) as number)
                    continue
                }
                dropped.push(id)
                for (const unit of base) {
                    guard.push({ kind: 'unit', identity: unit.identity, digest: unit.digest as string })
                }
            }
        } else if (entry !== undefined) {
            if (mine !== undefined) {
                return PARK
            }
            if (host.busy(id) || (host.tombstoned(id) && host.unwinding(id))) {
                waitIds.add(id)
                continue
            }
            taken.set(id, entry)
            if (host.tombstoned(id)) {
                restored.push(id)
            }
        } else if (mine !== undefined) {
            mineOnly.add(readableAt.get(id) as number)
        }
    }

    // Every unit of a taken conversation must be in hand: the peer's source, or the bytes of this page's own unchanged copy.
    // A missing one is named and the whole run reads it and decides again (a wait comes first: it takes nothing).
    const needed = new Map<string, EntityUnit>()
    for (const [id, entry] of taken) {
        const offered = unchanged.get(id)
        const named: EntityUnit[] = [
            { ref: entry.record, type: UNIT_TYPE.utilityConversationRecord },
            ...entry.chunks.map((ref): EntityUnit => ({ ref, type: UNIT_TYPE.utilityTurnChunk })),
        ]
        for (const unit of named) {
            if (checkedBytes(target.source, unit.ref) === undefined && offered?.has(keyOfRef(unit.ref)) !== true) {
                needed.set(keyOfRef(unit.ref), unit)
            }
        }
    }
    if (needed.size > 0) {
        return waitIds.size > 0 ? { kind: 'wait', ids: [...waitIds] } : { kind: 'need', units: [...needed.values()] }
    }

    // The merged list: the peer's order for every entry it holds, a conversation only this page has after its predecessor.
    const order = classified.filter(item => item.kind === 'opaque' || !localDeletes.has(item.entry.id))
    const placeKey = (item: Classified): string => item.kind === 'opaque' ? `held:${item.heldIndex}` : `id:${item.entry.id}`
    const inOrder = new Set(order.map(placeKey))
    const groups = new Map<string | null, number[]>()
    for (const index of [...mineOnly].sort((a, b) => a - b)) {
        let anchor: string | null = null
        for (let back = index - 1; back >= 0; back--) {
            const key = items[back].kind === 'held' ? `held:${back}` : `id:${items[back].id}`
            if (inOrder.has(key)) {
                anchor = key
                break
            }
        }
        groups.set(anchor, [...groups.get(anchor) ?? [], index])
    }
    const placed: Placed[] = (groups.get(null) ?? []).map((index): Placed => ({ kind: 'kept', index }))
    for (const item of order) {
        if (item.kind === 'opaque') {
            placed.push({ kind: 'kept', index: item.heldIndex })
        } else {
            const id = item.entry.id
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
                const index = readableAt.get(id)
                if (index === undefined) {
                    return PARK
                }
                placed.push({ kind: 'kept', index })
            }
        }
        for (const index of groups.get(placeKey(item)) ?? []) {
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
    return { kind: 'ok', steps: [conversationsStep(db, liveItems, placed, host, dropped, restored, order.flatMap(item => item.kind === 'primary' && taken.has(item.entry.id) ? [item.entry.id] : []))], guard }
}

/** Writes the merged list as one new array: this page's own objects by reference, the taken ones fresh. */
function conversationsStep(
    db: Database, live: readonly SavedConversation[], placed: readonly Placed[], host: ConversationFastForwardHost, dropped: readonly string[],
    restored: readonly string[], taken: readonly string[],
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
            // The tombstone is lifted before the view reloads: the reload reads through the tombstone.
            const hooks: Array<[(id: string) => void, readonly string[]]> = [[id => host.dropped(id), dropped], [id => host.restored(id), restored], [id => host.taken(id), taken]]
            for (const [hook, ids] of hooks) {
                for (const id of ids) {
                    try {
                        hook(id)
                    } catch (error) {
                        console.error(error)
                    }
                }
            }
        },
    }
}
