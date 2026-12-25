import type { JsonObject } from '../../blockFrame'
import type { Database } from '../../database.svelte'
import { isPlaceholder, type Conversation, type SavedConversation } from '../../../process/utility/conversations/conversationModel'
import { irisHistoryClassOf, sideChatSubjectOf } from '../../../process/utility/conversations/sideChat'
import {
    assembleConversationEntry, CodecAssembleError, CodecInputError, conversationChunkBody, conversationEntryOf, conversationPageBody, conversationRecordBody,
    groupConversationPages, IDENTITY_CONVERSATION, IDENTITY_CONVERSATION_CHUNK, isJsonObject, normalizeConversations, sameJsonValue, sealTurnChunks, storedEntryOf,
    toPlainJson, unitDigest, worstCaseEntry,
    type ConversationParams, type HeldConversation, type PreviousEncoding, type ReadConversation, type UnitSource,
} from '../codec'
import { canonicalJson, encodeUnit, keyOfRef, readUnit, UNIT_TYPE, type ConversationEntry, type ConversationPage } from '../format'
import { checkedBytes, type StoredTree } from '../previousOfTree'
import { conversationCopyTitle } from './chatCopy'
import type { GuardEntry } from './guard'
import type { ConversationFastForwardHost, Step } from './prepare'
import type { EntityUnit } from './read'
import { answerFor, valueFingerprint, type ConflictAnswers, type ConflictRecord, type ConversationSubject } from './records'

/**
 * The saved Utility conversations of a peer's tree against this page's list. A conversation the peer changed, added or
 * removed and this page did not change is taken; so is one both pages changed or both added with the same content (equal
 * turn ids in order, copies that differ only in turn `at` and record `updatedAt`). When one page deleted a conversation
 * and the other changed it, the change wins: the peer's copy replaces this page's deletion (its tombstone is lifted), and
 * this page's changed copy stays when the peer deleted it. A peer add of an id this page deleted is taken the same way.
 * A conversation both pages changed or both added with different content is a row of a `conflict` result when the page can
 * ask: keep mine takes nothing, keep theirs takes the peer's, keep both takes the peer's and adds this page's as a copy
 * directly before it. It parks when the page cannot ask, or when a copy would not fit the page limit. A change to a
 * conversation a reply is running in here waits instead: the result then names the ids and takes and drops nothing, so
 * the whole run decides again once they are idle. The results rank park, wait, need, conflict, ok. A conversation whose
 * units are needed and the peer's source lacks them is a `need`: the units are named, read and the run decides again.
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
    | { kind: 'conflict', conflicts: ConflictRecord[] }
    | { kind: 'ok', steps: Step[], guard: GuardEntry[] }

export interface ConversationMergeInput {
    db: Database
    old: PreviousEncoding
    target: StoredTree
    next: PreviousEncoding
    /** Absent when the page offers no conversation seam: every peer change to a conversation parks. */
    host: ConversationFastForwardHost | undefined
    params: ConversationParams
    /** The page can ask: a conversation both pages changed is a row of a `conflict` result instead of a park. */
    collect: boolean
    /** The answers of a resolution; each applies only while both fingerprints still match. */
    answers: ConflictAnswers | undefined
    /** The id a keep-both copy gets. */
    newId: () => string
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

/** The record and the chunks a peer entry names, as units to read. */
const unitsOfEntry = (entry: ConversationEntry): EntityUnit[] => [
    { ref: entry.record, type: UNIT_TYPE.utilityConversationRecord },
    ...entry.chunks.map((ref): EntityUnit => ({ ref, type: UNIT_TYPE.utilityTurnChunk })),
]

/** The units of `entry` that are neither in the peer's source nor among the bytes this page supplies. */
function lackedUnits(source: UnitSource, entry: ConversationEntry, supplied: ReadonlyMap<string, Uint8Array> | undefined): EntityUnit[] {
    return unitsOfEntry(entry).filter(unit => checkedBytes(source, unit.ref) === undefined && supplied?.has(keyOfRef(unit.ref)) !== true)
}

/** What a side chat, or an import of an Iris history, is about; null for any other, a general and an unreadable one. */
function subjectOf(conversation: Conversation, slots: Database['characters']): ConversationSubject | null {
    const about = sideChatSubjectOf(conversation, slots) ?? irisHistoryClassOf(conversation, slots)
    if (about === null || about.kind === 'general' || about.kind === 'unreadable') {
        return null
    }
    const kind = about.kind === 'group' ? 'group' : 'character'
    const id = about.kind === 'group' ? about.id : about.chaId
    const holder = slots.find(slot => slot?.chaId === id)
    if (holder === undefined) {
        return { kind, name: null }
    }
    const name: unknown = holder.name
    return { kind, name: typeof name === 'string' ? name : '' }
}

/** The row of a conversation both pages changed. */
function conflictOf(id: string, live: SavedConversation, mine: ReadConversation, entry: ConversationEntry, slots: Database['characters']): ConflictRecord {
    const title = mine.record.title
    return {
        id: `conversation:${id}`,
        label: { kind: 'conversation', title: typeof title === 'string' ? title : '', subject: isPlaceholder(live) ? null : subjectOf(live, slots) },
        choices: ['mine', 'theirs', 'both'],
        keepBoth: 'copy',
        preselect: 'both',
        fingerprint: { mine: valueFingerprint({ record: mine.record, turns: [...mine.turns] }), theirs: valueFingerprint(keysOfEntry(entry)) },
        legacy: 'conversations',
    }
}

/** A conversation both pages changed: this page's version and the peer's entry. */
interface BothChanged {
    mine: ReadConversation
    entry: ConversationEntry
}

/** A stand-in of the length of the id a copy gets. */
const COPY_ID_STAND_IN = 'x'.repeat(36)

/**
 * Whether the merged list still fits `maxPages` with one more conversation for every row, whatever is answered: the writer
 * drops a conversation past the last page. Each row's original is counted at the larger of its two chunk counts. Every
 * page holds at least one entry, so a short enough list always fits and nothing is measured.
 */
function copiesFit(
    placed: readonly Placed[], items: readonly (ReadConversation | HeldConversation)[], taken: ReadonlyMap<string, ConversationEntry>,
    rows: ReadonlyMap<string, BothChanged>, params: ConversationParams,
): boolean {
    if (placed.length + rows.size <= params.maxPages) {
        return true
    }
    const entries: JsonObject[] = []
    for (const place of placed) {
        const item = place.kind === 'kept' ? items[place.index] : undefined
        if (item?.kind === 'held') {
            entries.push(item.entry)
            continue
        }
        const id = place.kind === 'kept' ? (item as ReadConversation).id : place.id
        const row = rows.get(id)
        let chunks = place.kind === 'kept' ? sealTurnChunks((item as ReadConversation).turns, params.chunkCapBytes).length : taken.get(id)?.chunks.length ?? 0
        if (row !== undefined) {
            const mine = sealTurnChunks(row.mine.turns, params.chunkCapBytes).length
            chunks = Math.max(mine, row.entry.chunks.length)
            entries.push(worstCaseEntry(COPY_ID_STAND_IN, mine))
        }
        entries.push(worstCaseEntry(id, chunks))
    }
    return groupConversationPages(entries, params.pageEntries, params.pageCapBytes).length <= params.maxPages
}

/** One entry of the peer's list: the conversation of its id, or a stored entry this page holds as a placeholder and only carries. */
type Classified =
    | { kind: 'primary', entry: ConversationEntry }
    | { kind: 'opaque', heldIndex: number }

export function mergeConversations(input: ConversationMergeInput): ConversationMerge {
    const { db, old, target, next, host, params, collect, answers, newId } = input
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
    /** Changed ids a reply is running or stopping in here: the slot stays this page's own and the run waits. */
    const waitIds = new Set<string>()
    const localDeletes = new Set<string>()
    const mineOnly = new Set<number>()
    const guard: GuardEntry[] = []
    /** Units a decision or a take needs and the peer's source lacks. */
    const needed = new Map<string, EntityUnit>()
    /** The conversations both pages changed that the page is asked about, answered or not. */
    const rows = new Map<string, BothChanged>()
    const asked: ConflictRecord[] = []
    /** This page's version of each conversation answered keep both. */
    const copies = new Map<string, ReadConversation>()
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
        if (base !== null) {
            if (entry !== undefined && keysOfEntry(entry).join() === base.map(unit => unit.key).join()) {
                if (mine === undefined) {
                    localDeletes.add(id)
                }
                continue
            }
            if (base.some(unit => unit.digest === undefined)) {
                return PARK
            }
        }
        // Both pages deleted it, or only this page holds it and no record of it is acknowledged: nothing of the peer's applies.
        if (entry === undefined && (mine === undefined || base === null)) {
            if (mine !== undefined) {
                mineOnly.add(readableAt.get(id) as number)
            }
            continue
        }
        // A stopping reply alone holds back only what would lift this page's deletion; a conversation both pages changed asks for it below.
        if (host.busy(id) || (mine === undefined && host.unwinding(id) && (base !== null || host.tombstoned(id)))) {
            waitIds.add(id)
            continue
        }
        if (entry === undefined) {
            if (mine !== undefined && base !== null) {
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
            continue
        }
        if (mine === undefined) {
            // The peer added it, or changed what this page deleted: the peer's copy is taken and a deletion undone.
            taken.set(id, entry)
            if (base !== null) {
                restored.push(id)
                guardReplaced(base)
            } else if (host.tombstoned(id)) {
                restored.push(id)
            }
            continue
        }
        if (base !== null && digestEqual(mine, base, params)) {
            unchanged.set(id, unitBytesOf(mine, base, params))
            taken.set(id, entry)
            guardReplaced(base)
            continue
        }
        // Both pages changed it, or both added it: only a copy that holds the same content as the peer's is taken unasked.
        const held = base ?? []
        const offered = matchingUnitBytesOf(mine, held, params)
        const lacked = lackedUnits(target.source, entry, offered)
        if (lacked.length > 0) {
            for (const unit of lacked) {
                needed.set(keyOfRef(unit.ref), unit)
            }
            continue
        }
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
            if (!collect) {
                return PARK
            }
            // A stopped reply can still settle a turn into the version being asked about.
            if (host.unwinding(id)) {
                waitIds.add(id)
                continue
            }
            rows.set(id, { mine, entry })
            const record = conflictOf(id, liveItems[readableAt.get(id) as number], mine, entry, db.characters)
            const choice = answerFor(answers, record)
            if (choice === undefined) {
                asked.push(record)
                continue
            }
            if (choice === 'mine') {
                continue
            }
            if (choice === 'both') {
                copies.set(id, mine)
            }
        }
        unchanged.set(id, offered)
        taken.set(id, entry)
        guardReplaced(held)
        guard.push(...convergedGuardEntries(mine, held, next, params))
    }

    // Every unit of a taken conversation must be in hand: the peer's source, or the bytes of this page's own unchanged copy.
    // A missing one is named and the whole run reads it and decides again (a wait comes first: it takes nothing).
    for (const [id, entry] of taken) {
        for (const unit of lackedUnits(target.source, entry, unchanged.get(id))) {
            needed.set(keyOfRef(unit.ref), unit)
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
    if (rows.size > 0 && !copiesFit(placed, items, taken, rows, params)) {
        return PARK
    }
    if (asked.length > 0) {
        return { kind: 'conflict', conflicts: asked }
    }
    const copied: Array<[from: string, to: string]> = []
    if (copies.size > 0) {
        const titles = new Set<string>()
        for (const place of placed) {
            const item = place.kind === 'kept' ? items[place.index] : undefined
            const record = place.kind === 'fresh' ? place.value.record : item?.kind === 'conversation' ? item.record : undefined
            if (record !== undefined && isJsonObject(record) && typeof record.title === 'string') {
                titles.add(record.title)
            }
        }
        for (const [id, mine] of copies) {
            const at = placed.findIndex(place => place.kind === 'fresh' && place.id === id)
            const title = conversationCopyTitle(typeof mine.record.title === 'string' ? mine.record.title : '', titles)
            const copyId = newId()
            placed.splice(at, 0, { kind: 'fresh', id: copyId, value: { id: copyId, record: { ...mine.record, title }, turns: [...mine.turns] } })
            titles.add(title)
            copied.push([id, copyId])
        }
    }
    if (taken.size === 0 && dropped.length === 0 && placed.length === items.length && placed.every((place, index) => place.kind === 'kept' && place.index === index)) {
        return { kind: 'ok', steps: [], guard }
    }
    const takenIds = order.flatMap(item => item.kind === 'primary' && taken.has(item.entry.id) ? [item.entry.id] : [])
    return { kind: 'ok', steps: [conversationsStep(db, liveItems, placed, host, dropped, restored, copied, takenIds)], guard }
}

/** Writes the merged list as one new array: this page's own objects by reference, the taken ones fresh. */
function conversationsStep(
    db: Database, live: readonly SavedConversation[], placed: readonly Placed[], host: ConversationFastForwardHost, dropped: readonly string[],
    restored: readonly string[], copied: ReadonlyArray<[from: string, to: string]>, taken: readonly string[],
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
            const run = (hook: () => void): void => {
                try {
                    hook()
                } catch (error) {
                    console.error(error)
                }
            }
            dropped.forEach(id => run(() => host.dropped(id)))
            // The tombstone is lifted before the view reloads: the reload reads through the tombstone.
            restored.forEach(id => run(() => host.restored(id)))
            copied.forEach(([from, to]) => run(() => host.copied(from, to)))
            taken.forEach(id => run(() => host.taken(id)))
        },
    }
}
