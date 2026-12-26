import type { JsonObject, JsonValue } from '../../blockFrame'
import type { Database, character, groupChat } from '../../database.svelte'
import { characterCreator, stubDescription, stubTags } from '../../../process/coldCharacter'
import {
    carryUnknownFields, encodeCanonicalJson, isAltPoolRef, KNOWN_FIELDS, keyOfRef, keyOfTail, parseStore2Key, randomId26, UNIT_TYPE,
    type AltRecord, type ChatEntry, type ChunkRef, type ContentBody, type InlayList, type ListRef, type ModuleEntry, type ModuleIndex, type PluginBucket, type Ref, type Shard, type ShardEntry, type UnitType, type WorkspaceRecord,
} from '../format'
import {
    chatDraftsBody, CONFIG_PARTITIONED_FIELDS, DERIVED_COLD_FIELDS, ENTRY_MOVED_FIELDS, ENTRY_REQUIRED_MOVED_FIELDS, LORE_FIELDS, PLUGIN_LISTS,
    SCRIPT_FIELDS, VOLATILE_CHARACTER_FIELDS,
    type CharacterCoreBody, type ConfigBody, type FieldBagBody, type LoadoutsBody, type OrderBody, type PluginBody,
    type PluginList, type PluginValueBody, type PresetBody, type StaticsBody, type WorkspaceFileBody,
} from './bodies'
import { assembleChat, chunkMessageJson, splitChat, todayAltUnits } from './chat'
import { hasSharedList, shareAlt, sharedAltUnits } from './altShare'
import { emitConversations, normalizeConversations, type NormalizedConversations } from './conversations'
import { overflowInlayList } from '../lists/inlayList'
import { buildManifest, carryManifest } from './manifest'
import { carryModuleIndex, hasCurrentEntryFields, moduleBodyOf, moduleEntryFields, moduleHandles, taggedUnitRef, uniqueIdHandles } from './modules'
import { MODULE_INDEX_PARAMS } from './moduleIndexParams'
import { defineOwn, isJsonObject, listOrEmpty, omitFields, pickFields, plainObject, sameJsonValue, toPlainJson, toPlainJsonVisiting } from './normalize'
import { payloadPrint, type StoredPayloadPrint } from './payloadPrint'
import { bucketOfKey, groupKeysIntoBuckets, PLUGIN_STORAGE_BUCKETS } from './pluginStorage'
import { UnitSink, type UnitKeyKind } from './reuse'
import { runSteps, runStepsYielding, type Steps, type StepWaits } from './steps'
import { carryShards, chunkRefTuple, groupIntoShards, listRefTuple, noteShardDigest, refTuple, shardCountFor, shardDigestOf } from './shard'
import { assertChatNotPointer, assertNotStub, isColdStub } from './stub'
import {
    CodecAssembleError, CodecInputError, ModuleSetUnsavableError, StubRefusedError, type ChatCarry, type ConfigOwner, type EncodedTree, type EncodedUnit,
    type EncodeOptions, type InlayTerm, type ListDerivation, type ModuleStubReason, type PreviousEncoding, type ReusableUnit, type SkippedItem, type SplitRecorder,
    type StaticsOptions,
} from './types'
import { isModuleStub } from '../../moduleStub'
import { isRecordedStub } from '../moduleStubMatch'
import { MEASURE } from '../../../process/memory/measureFlag'

/**
 * Split: `Database` to units. Pure: no storage, and the only inputs are the
 * database, the injected list derivation, the key environment and the previous
 * encoding. Encoding is deterministic: the same input and the same random
 * sequence give the same bytes, and a unit whose bytes did not change keeps its
 * key.
 */

type Slot = character | groupChat

/**
 * The leading part of the identities that belong to one character or to the
 * module set. A carry decides by these prefixes which previous units an encode
 * that did not touch their owner keeps, so every identity built below starts
 * with one of them.
 */
export const IDENTITY = {
    char: 'char:',
    chat: 'chat:',
    alChar: 'al:char:',
    ilChar: 'il:char:',
    module: 'module:',
    alModule: 'al:module:',
    ilModule: 'il:module:',
    moduleIndex: 'moduleIndex',
} as const

/** The config fields of a database: every field outside `CONFIG_PARTITIONED_FIELDS`, unknown fields included. */
export function configFields(source: object): JsonObject {
    const rest: Record<string, unknown> = {}
    for (const key of Object.keys(source)) {
        if (!(CONFIG_PARTITIONED_FIELDS as readonly string[]).includes(key)) {
            Object.defineProperty(rest, key, {
                value: (source as Record<string, unknown>)[key], enumerable: true, writable: true, configurable: true,
            })
        }
    }
    return plainObject(rest, 'database')
}

/**
 * Whether a failure of a read of live data is a fault of that data, which a pass may go on without. A stub refusal is a
 * request to load the stub, and an assemble error is an invariant: both must reach the caller.
 */
export function isSkippableFault(error: unknown): boolean {
    return !(error instanceof StubRefusedError || error instanceof CodecAssembleError)
}

/** A name for a notice: the raw text, quoted. */
function quoted(name: string): string {
    return `"${name}"`
}

/** The non-empty string `name` of a live value, or null when it has none or the read throws. */
function guardedName(value: unknown): string | null {
    try {
        const name = typeof value === 'object' && value !== null ? (value as { name?: unknown }).name : undefined
        return typeof name === 'string' && name !== '' ? name : null
    } catch {
        return null
    }
}

/**
 * `configFields` that reads each field on its own: a field whose read is a fault of the data keeps the value the
 * previous encoding holds (`saved`), or is left out when it holds none. Valid data gives the same object as
 * `configFields`, key for key. A database with a `toJSON` field is read whole, as `configFields` reads it.
 */
export function configFieldsSkipping(source: object, previousConfig: JsonObject): { fields: JsonObject, skipped: SkippedItem[] } {
    const record = source as Record<string, unknown>
    const keys = Object.keys(source).filter(key => !(CONFIG_PARTITIONED_FIELDS as readonly string[]).includes(key))
    if (keys.includes('toJSON') && typeof record.toJSON === 'function') {
        return { fields: configFields(source), skipped: [] }
    }
    const fields: JsonObject = {}
    const skipped: SkippedItem[] = []
    for (const key of keys) {
        try {
            const value = toPlainJson(record[key])
            if (value !== undefined) {
                defineOwn(fields, key, value)
            }
        } catch (error) {
            if (!isSkippableFault(error)) {
                throw error
            }
            const saved = Object.hasOwn(previousConfig, key)
            if (saved) {
                defineOwn(fields, key, previousConfig[key])
            }
            skipped.push({ scope: 'settings', key, label: quoted(key), saved, cause: error })
        }
    }
    return { fields, skipped }
}

/** The character fields the core keeps before the moved fields are taken out: everything but chats, lore, scripts. Unknown fields stay. */
export function characterCoreFields(owner: JsonObject): JsonObject {
    return omitFields(owner, ['chats', ...LORE_FIELDS, ...SCRIPT_FIELDS])
}

export function movable(name: string, value: JsonValue): boolean {
    if (name === 'lastInteraction' || name === 'trashTime') {
        return typeof value === 'number'
    }
    // firstMsgIndex is -1 for a character that has not chosen a first message.
    const min = name === 'firstMsgIndex' ? -1 : 0
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= min
}

export interface MovedFields {
    /** The core fields without the moved ones. */
    rest: JsonObject
    /** The moved values. */
    moved: JsonObject
    /** Required moved fields the source did not have. */
    absent: string[]
}

/**
 * Takes `ENTRY_MOVED_FIELDS` out of the core fields when their value fits the
 * entry; a value that does not fit stays in the core, and an absent required
 * one is recorded in `absent` so assemble does not invent it.
 */
export function splitMovedFields(fields: JsonObject): MovedFields {
    const rest = omitFields(fields, [])
    const moved: JsonObject = {}
    const absent: string[] = []
    for (const name of ENTRY_MOVED_FIELDS) {
        if (!Object.hasOwn(fields, name)) {
            if ((ENTRY_REQUIRED_MOVED_FIELDS as readonly string[]).includes(name)) {
                absent.push(name)
            }
            continue
        }
        if (movable(name, fields[name])) {
            defineOwn(moved, name, fields[name])
            delete rest[name]
        }
    }
    return { rest, moved, absent }
}

function stringOr(value: unknown, fallback: string): string {
    return typeof value === 'string' ? value : fallback
}

/** Character handle for the entity-id lookup: the same `chaId` held twice is told apart by occurrence. */
function handleOf(chaId: string, occurrence: number): string {
    return `${chaId}#${occurrence}`
}

/**
 * The character handles of an encoding's entity map, indexed by id. `heldU` answers `entities.get(handleOf(chaId, 0))` and
 * `sharedHeld` answers `entities.has(handleOf(chaId, 1))`, so a scan looks an id up instead of building each handle string.
 */
export interface HandleIndex {
    /** The entity of occurrence 0 of each id. */
    heldU: Map<string, string>
    /** The ids whose occurrence 1 is held: the id was shared when the encoding was made. */
    sharedHeld: Set<string>
}

/**
 * The inverse of `handleOf` over a whole entity map. A handle splits at its LAST `#`, because an id may hold `#`; the suffix
 * counts only as the exact string `0` or `1`. A key with no `#`, or with another suffix, is no occurrence 0 or 1 handle and is
 * left out, as `entities.get` and `entities.has` would not match it either.
 */
export function handleIndexOf(entities: ReadonlyMap<string, string>): HandleIndex {
    const heldU = new Map<string, string>()
    const sharedHeld = new Set<string>()
    for (const [handle, u] of entities) {
        const at = handle.lastIndexOf('#')
        if (at < 0) {
            continue
        }
        const suffix = handle.slice(at + 1)
        if (suffix === '0') {
            heldU.set(handle.slice(0, at), u)
        } else if (suffix === '1') {
            sharedHeld.add(handle.slice(0, at))
        }
    }
    return { heldU, sharedHeld }
}

export class Encoder {
    readonly sink: UnitSink
    readonly entities = new Map<string, string>()
    /** The bodies of the units that name other units by Ref (shards, plugin-storage buckets, the module index, the manifest), by identity. A rekey rewrites these. */
    readonly parents = new Map<string, { type: UnitType, body: object }>()
    /** Entity id to the chat handles of that character that come from a unique real chat id. */
    readonly stableChats = new Map<string, Set<string>>()
    /** Previous module list units this encode kept without encoding them (see `encodeModules`); `finishTree` adds them to the index units. */
    readonly carried = new Map<string, ReusableUnit>()
    /** The names (else ids) of the module stubs carried by `carry`, taken when each was carried. */
    readonly carriedModuleNames: string[] = []
    /** Whether a character this encode wrote has a chat with alternatives; `finishTree` turns it into the manifest's `chat-alt` token. */
    chatAlt = false
    /** Whether a chat of this encode is named with a pool unit; `finishTree` turns it into the manifest's `chat-alt-shared` token. */
    chatAltShared = false
    /** The identity of every unit a narrowed entry of this encode names (carried chats included); `finishTree`'s index must hold each. */
    readonly narrowedIdentities: string[] = []
    /** The items of the database this encode could not read and went on without; the scoped encode reports them. */
    readonly skippedItems: SkippedItem[] = []
    /** The base entry of each workspace record `emitWorkspaces` wrote or carried, by workspace id; `finishTree` puts them in the index objects. */
    readonly workspaceBases = new Map<string, JsonObject>()
    /**
     * A preset list, a plugin list or a plugin-data value was carried from the previous encoding instead of being read, so the config
     * inlay list cannot be derived exactly: `finishTree` writes the overflow body, which keeps the sweep from deleting
     * an inlay the carried part may still use.
     */
    inlayOwnerCarried = false
    private readonly occurrences = new Map<string, number>()
    private readonly usedU = new Set<string>()

    /** Measurement builds only: the recorder the sink and the hooks below write into; never read back. */
    declare readonly split: SplitRecorder | undefined

    /**
     * `skipItems`: a module, preset list, plugin list, workspace, loadouts list, statics, character order, setting or plugin-data key whose data
     * cannot be read as plain JSON is gone without, as the front, fixed-field and module encodes describe; off, such a
     * fault fails the pass as it always did.
     */
    constructor(readonly options: EncodeOptions, readonly previous: PreviousEncoding | null, split?: SplitRecorder, readonly skipItems = false) {
        if (MEASURE && split !== undefined) {
            this.split = split
        }
        this.sink = new UnitSink(options.env, previous, options.keys, {
            ...(MEASURE && split !== undefined ? { split } : {}),
            ...(options.chunkMemo !== undefined ? { chunkMemo: options.chunkMemo } : {}),
            ...(options.workspaceMemo !== undefined ? { workspaceMemo: options.workspaceMemo } : {}),
            ...(options.content !== undefined ? { content: options.content } : {}),
        })
    }

    put(identity: string, type: UnitType, body: object, kind: UnitKeyKind = 'unit'): EncodedUnit {
        return this.sink.put(identity, type, body, kind)
    }

    putReusing(identity: string, type: UnitType, body: object, family: string, prewritten?: ReadonlyMap<object, string>): EncodedUnit {
        return this.sink.putReusing(identity, type, body, family, prewritten)
    }

    /** See `UnitSink.reuseAll`. */
    reuseAll(family: string, type: UnitType, units: Iterable<{ text: string }>): EncodedUnit[] | null {
        return this.sink.reuseAll(family, type, units)
    }

    /** `put` for a unit whose body is `{ v: 1, text }`, taken through the workspace memo when there is one. */
    putText(identity: string, type: UnitType, text: string, body: object): EncodedUnit {
        return this.sink.putText(identity, type, text, body)
    }

    /** `put` for a unit whose body holds Refs of other units. */
    putParent(identity: string, type: UnitType, body: object, kind: UnitKeyKind = 'unit'): EncodedUnit {
        this.parents.set(identity, { type, body })
        return this.sink.put(identity, type, body, kind)
    }

    putAssetList(identity: string, list: { v: number }): ListRef {
        const unit = this.put(identity, UNIT_TYPE.assetList, list)
        return listRefTuple(unit.ref, list.v)
    }

    putInlayList(identity: string, list: { v: number }): ListRef {
        const unit = this.put(identity, UNIT_TYPE.inlayList, list)
        return listRefTuple(unit.ref, list.v)
    }

    mintU(chaId: string): string {
        return this.claimU(chaId, true)
    }

    /** Whether the previous encoding holds the first holder of this id: a read only, nothing is claimed. */
    holdsCharacter(chaId: string): boolean {
        return this.previous?.entities.has(handleOf(chaId, 0)) === true
    }

    /** The entity id the previous encoding holds for this character; a character it does not hold cannot be carried. */
    carriedU(chaId: string): string {
        return this.claimU(chaId, false)
    }

    private claimU(chaId: string, mayMint: boolean): string {
        const occurrence = this.occurrences.get(chaId) ?? 0
        this.occurrences.set(chaId, occurrence + 1)
        const handle = handleOf(chaId, occurrence)
        const known = this.previous?.entities.get(handle)
        if (known === undefined && !mayMint) {
            throw new CodecInputError(`The character ${chaId} is carried from the previous encoding, which does not hold it.`)
        }
        const u = known ?? randomId26(this.options.env)
        if (this.usedU.has(u)) {
            throw new CodecInputError(`The entity id ${u} is used by two characters.`)
        }
        this.usedU.add(u)
        this.entities.set(handle, u)
        return u
    }
}

/**
 * Chat handle (`cid`): the chat's real id when it is non-empty and held by no
 * other chat of the character, else the positional `~<index>`. Only the first
 * kind is stable across edits, so only it carries unknown entry fields; a
 * repeated id is positional for every holder, so a real-id handle in a previous
 * entry always came from a unique id.
 */
function chatHandle(chat: JsonObject, index: number, used: Set<string>, idCounts: ReadonlyMap<string, number>): { cid: string, stable: boolean } {
    // An id starting with `~` is never stable: it could equal a positional handle of a previous entry.
    const stable = typeof chat.id === 'string' && chat.id.length > 0 && !chat.id.startsWith('~') && idCounts.get(chat.id) === 1 && !used.has(chat.id)
    let cid = stable ? chat.id as string : `~${index}`
    while (used.has(cid)) {
        cid += '~'
    }
    used.add(cid)
    return { cid, stable: stable && cid === chat.id }
}

/**
 * A character read out of the live object: plain JSON, with its chats split. Every read of live user data that can
 * throw happens in `normalizeCharacter`, and nothing in this step touches an `Encoder`.
 */
export interface NormalizedCharacter {
    readonly slot: Slot
    readonly chaId: string
    readonly owner: JsonObject
    readonly chatObjects: readonly JsonObject[]
    readonly split: readonly SplitChat[]
    readonly listOwner: JsonObject
    /**
     * Narrowed read only: the chats left unread, by index. Such a chat's `chatObjects` entry holds only its `id`, its
     * `split` entry is the empty placeholder and its `listOwner.chats` entry is `{}`; the emit names its acknowledged units.
     */
    readonly carried?: ReadonlyMap<number, CarriedChat>
    /** The key object of each live chat by index (undefined: none), taken in the read's synchronous stretch; absent without a carry memo. */
    readonly chatKeys?: readonly (object | undefined)[]
}

type SplitChat = ReturnType<typeof splitChat>

/** A chat a narrowed read did not read: its acknowledged entry fields, the units it names in put order, and its remembered inlay term. */
export interface CarriedChat {
    readonly cid: string
    readonly entry: ChatEntry
    readonly units: readonly { identity: string, type: UnitType }[]
    readonly term: InlayTerm
}

const UNREAD_CHAT: SplitChat = { core: { v: 1, f: {} }, chunks: [], alt: [] }

/** The refs of a chat entry as one string: what a chat's emit named, and what the acknowledged entry names, compared by `chatSig`. */
export function chatSig(entry: ChatEntry): string {
    return JSON.stringify([entry.core, entry.chunks, entry.alt ?? null])
}

/** The key object of each of the first `count` chats of `slot`, read in one stretch; undefined for a chat with no key or a list that is not `count` long. */
export function chatKeysOf(slot: Slot, count: number, carry: ChatCarry): (object | undefined)[] {
    const keys: (object | undefined)[] = new Array<object | undefined>(count).fill(undefined)
    try {
        const chats: unknown = (slot as { chats?: unknown }).chats
        if (Array.isArray(chats) && chats.length === count) {
            for (let i = 0; i < count; i++) {
                const chat: unknown = chats[i]
                if (typeof chat === 'object' && chat !== null) {
                    keys[i] = carry.keyOf(chat)
                }
            }
        }
    } catch {
        keys.fill(undefined)
    }
    return keys
}

/** What a narrowed read needs of the encode: the acknowledged entry it carries from, the memo, and which chats must be read. */
export interface NarrowedInput {
    readonly before: ShardEntry
    readonly previous: PreviousEncoding
    readonly carry: ChatCarry
    mustRead(chat: object, key: object | undefined): boolean
}

function hasToJson(value: object): boolean {
    return typeof (value as { toJSON?: unknown }).toJSON === 'function'
}

function isBoxed(value: object): boolean {
    return value instanceof Number || value instanceof String || value instanceof Boolean
}

/** The units a chat entry names, in the order the emit puts them: core, chunks, alternatives. */
function unitsOfChatEntry(u: string, entry: ChatEntry): { identity: string, type: UnitType, ref: readonly JsonValue[] }[] {
    const base = `${IDENTITY.chat}${u}:${entry.cid}:`
    return [
        { identity: `${base}core`, type: UNIT_TYPE.chatCore, ref: entry.core },
        ...entry.chunks.map((ref, k) => ({ identity: `${base}chunk:${k}`, type: UNIT_TYPE.chatChunk, ref })),
        ...(entry.alt ?? []).map((ref, k) => ({ identity: `${base}alt:${k}`, type: UNIT_TYPE.chatAlt, ref })),
    ]
}

/**
 * Names a carried chat's acknowledged units in the new tree, in the order the full emit puts them. A unit the sink
 * cannot hand back after the read's precheck is an internal fault: nothing is written from a guess.
 */
function emitCarriedChat(kept: CarriedChat, encoder: Encoder): ChatEntry {
    const reused: EncodedUnit[] = kept.units.map(({ identity, type }) => {
        const unit = encoder.sink.reuseAt(identity, type)
        if (unit === null) {
            throw new CodecAssembleError(`The carried unit "${identity}" is not the previous encoding's unit.`)
        }
        encoder.narrowedIdentities.push(identity)
        return unit
    })
    const [core, ...rest] = reused
    const chunkCount = kept.entry.chunks.length
    const entry: ChatEntry = {
        cid: kept.cid,
        core: refTuple(core.ref),
        chunks: kept.entry.chunks.map((ref, k) => chunkRefTuple(rest[k].ref, ref[3])),
    }
    if (kept.entry.alt !== undefined) {
        entry.alt = kept.entry.alt.map((ref, k) => chunkRefTuple(rest[chunkCount + k].ref, ref[3]))
        encoder.chatAlt = true
        encoder.chatAltShared ||= entry.alt.some(isAltPoolRef)
    }
    return entry
}

/** The carried chat for `cid`, or null when anything of the memo, the acknowledged entry or its units does not hold. */
function carriedChatOf(key: object, cid: string, input: NarrowedInput): CarriedChat | null {
    const remembered = input.carry.memo.get(key)
    if (remembered === undefined || remembered.u !== input.before.u || remembered.cid !== cid) {
        return null
    }
    const held = input.before.chats.find(chat => chat.cid === cid)
    if (held === undefined || chatSig(held) !== remembered.sig) {
        return null
    }
    const units = unitsOfChatEntry(input.before.u, held)
    for (const { identity, type, ref } of units) {
        const unit = input.previous.units.get(identity)
        if (unit === undefined || unit.type !== type || unit.digest === undefined || unit.bytes !== undefined
            || unit.ref[0] !== ref[0] || unit.ref[1] !== ref[1] || unit.ref[2] !== ref[2]) {
            return null
        }
    }
    const entry: ChatEntry = { cid, core: refTuple(held.core), chunks: held.chunks.map(ref => chunkRefTuple(ref, ref[3])) }
    if (held.alt !== undefined && held.alt.length > 0) {
        entry.alt = held.alt.map(ref => chunkRefTuple(ref, ref[3]))
    }
    return { cid, entry, units: units.map(({ identity, type }) => ({ identity, type })), term: remembered.term }
}

/**
 * `normalizeCharacter` that does not read the chats `input` carries. Every read of live data happens in this one
 * synchronous stretch, and the result is the same as the full read's wherever a chat is read: the core through the same
 * plain-JSON rules, the chats list a real array with no `toJSON`, no holes and only plain-object chats with a string or absent
 * `id`, the handles computed over every chat's id. A chat is carried only when its memo entry, the acknowledged entry and
 * the acknowledged units agree. Any doubt, and any throw, answers null: the caller runs the whole read, which fails or
 * succeeds exactly as before.
 */
export function normalizeCharacterNarrowed(slot: Slot, position: number, input: NarrowedInput): NormalizedCharacter | null {
    try {
        return narrowedRead(slot, position, input)
    } catch {
        return null
    }
}

/** Whether a narrowed read refuses `slot` outright: not a plain object, boxed, with a `toJSON`, or a cold stub. */
function slotRefusedByNarrowedRead(slot: Slot): boolean {
    return typeof slot !== 'object' || slot === null || Array.isArray(slot) || isBoxed(slot) || hasToJson(slot) || isColdStub(slot)
}

/**
 * The core half of the narrowed read: the character id and the owner, which is every non-`chats` field as plain JSON
 * minus the derived and volatile ones. A slot the narrowed read refuses answers null, as `readChatListOf` does, so
 * neither half reads from a slot the other would refuse.
 */
export function readCoreOf(slot: Slot): { chaId: string, owner: JsonObject } | null {
    if (slotRefusedByNarrowedRead(slot)) {
        return null
    }
    const chaId = String((slot as { chaId?: unknown }).chaId ?? '')
    const record = slot as unknown as Record<string, unknown>
    const core: JsonObject = {}
    for (const name of Object.keys(record)) {
        if (name !== 'chats') {
            const item = toPlainJson(record[name])
            if (item !== undefined) {
                defineOwn(core, name, item)
            }
        }
    }
    return { chaId, owner: omitFields(core, [...DERIVED_COLD_FIELDS, ...VOLATILE_CHARACTER_FIELDS]) }
}

/** The chats list of a narrowed read, in one synchronous stretch: each chat object, its id stub, its handle and its carry key. */
export interface ChatListRead {
    readonly live: object[]
    readonly stubs: JsonObject[]
    readonly cids: string[]
    readonly keys: (object | undefined)[]
}

/**
 * The chats half of the narrowed read. It refuses the same slots `readCoreOf` refuses (so a caller that reads only this
 * half never reads the chats of a slot the narrowed read would refuse) and a chats list that is not a real array
 * with no `toJSON`, no holes and only plain-object chats with a string or absent `id`. The handles are computed over
 * every chat's id.
 */
export function readChatListOf(slot: Slot, keyOf: (chat: object) => object | undefined): ChatListRead | null {
    if (slotRefusedByNarrowedRead(slot)) {
        return null
    }
    const chats: unknown = (slot as unknown as Record<string, unknown>).chats
    if (!Array.isArray(chats) || hasToJson(chats)) {
        return null
    }
    const live: object[] = []
    const stubs: JsonObject[] = []
    const idCounts = new Map<string, number>()
    for (let index = 0; index < chats.length; index++) {
        if (!(index in chats)) {
            return null
        }
        const chat: unknown = chats[index]
        if (typeof chat !== 'object' || chat === null || Array.isArray(chat) || isBoxed(chat) || hasToJson(chat)) {
            return null
        }
        const rawId: unknown = (chat as { id?: unknown }).id
        if (rawId !== undefined && typeof rawId !== 'string') {
            return null
        }
        const id = typeof rawId === 'string' ? rawId : undefined
        live.push(chat)
        stubs.push(id === undefined ? {} : { id })
        if (id !== undefined) {
            idCounts.set(id, (idCounts.get(id) ?? 0) + 1)
        }
    }
    const used = new Set<string>()
    const cids: string[] = []
    const keys: (object | undefined)[] = []
    for (let index = 0; index < live.length; index++) {
        cids.push(chatHandle(stubs[index], index, used, idCounts).cid)
        keys.push(keyOf(live[index]))
    }
    return { live, stubs, cids, keys }
}

function narrowedRead(slot: Slot, position: number, input: NarrowedInput): NormalizedCharacter | null {
    const where = `characters[${position}]`
    const read = readCoreOf(slot)
    if (read === null) {
        return null
    }
    const { chaId, owner } = read
    const list = readChatListOf(slot, chat => input.carry.keyOf(chat))
    if (list === null) {
        return null
    }
    const { live, stubs, cids, keys } = list
    const chatObjects: JsonObject[] = []
    const split: SplitChat[] = []
    const assembled: JsonObject[] = []
    const carried = new Map<number, CarriedChat>()
    for (let index = 0; index < live.length; index++) {
        const cid = cids[index]
        const key = keys[index]
        const kept = key !== undefined && !input.mustRead(live[index], key) ? carriedChatOf(key, cid, input) : null
        if (kept !== null) {
            carried.set(index, kept)
            chatObjects.push(stubs[index])
            split.push(UNREAD_CHAT)
            assembled.push({})
            continue
        }
        const plain = toPlainJson(live[index])
        if (!isJsonObject(plain)) {
            return null
        }
        assertChatNotPointer(plain, chaId, index)
        const one = splitChat(plain, `${where}.chats[${index}]`)
        chatObjects.push(plain)
        split.push(one)
        assembled.push(assembleChat(one.core, one.chunks, `${where}.chats[${index}]`, one.alt))
    }
    const listOwner: JsonObject = { ...owner, chats: assembled }
    return { slot, chaId, owner, chatObjects, split, listOwner, carried, chatKeys: keys }
}

/**
 * The part of `encodeCharacter` that reads the live character: a value that is not plain JSON (a cycle, a BigInt, a
 * `toJSON` or getter that throws, nesting too deep) or a malformed chat fails here, before the encoder has claimed
 * an entity id or stored a unit. A `StubRefusedError` for a stub or a chat pointer also comes from here.
 */
export function normalizeCharacter(slot: Slot, position: number): NormalizedCharacter {
    const where = `characters[${position}]`
    if (typeof slot !== 'object' || slot === null) {
        throw new CodecInputError(`${where} is not an object.`)
    }
    const chaId = String((slot as { chaId?: unknown }).chaId ?? '')
    assertNotStub(slot, chaId)
    return normalizeCharacterFromPlain(slot, chaId, plainObject(slot, where), position)
}

/**
 * The part of `normalizeCharacter` after the live read: the character's plain JSON object, already read from `slot`,
 * is split into its chats. It reads nothing from `slot` and never writes into `plain` (or any container of it), so a
 * caller may hand in a tree it keeps and compares later.
 */
export function normalizeCharacterFromPlain(slot: Slot, chaId: string, plain: JsonObject, position: number): NormalizedCharacter {
    const where = `characters[${position}]`
    const owner = omitFields(plain, [...DERIVED_COLD_FIELDS, ...VOLATILE_CHARACTER_FIELDS])
    const rawChats = listOrEmpty(owner.chats, `${where}.chats`) as JsonValue[]
    const chatObjects = rawChats.map((chat, index) => {
        if (typeof chat !== 'object' || chat === null || Array.isArray(chat)) {
            throw new CodecInputError(`${where}.chats[${index}] is not an object.`)
        }
        assertChatNotPointer(chat, chaId, index)
        return chat
    })
    const split = chatObjects.map((chat, index) => splitChat(chat, `${where}.chats[${index}]`))
    const listOwner: JsonObject = { ...owner, chats: split.map((one, index) => assembleChat(one.core, one.chunks, `${where}.chats[${index}]`, one.alt)) }
    return { slot, chaId, owner, chatObjects, split, listOwner }
}

export function encodeCharacter(slot: Slot, position: number, encoder: Encoder): ShardEntry {
    return emitCharacter(normalizeCharacter(slot, position), encoder)
}

/**
 * The entry fields that come from the live slot rather than from the plain tree: the `type` (read once), the member
 * list of a group, and the tags and creator of anything else. A caller that yields between its read of the slot and
 * the emit takes them in the same synchronous stretch as the read (`entryLiveFieldsOf`), so the entry is the one the
 * character had when it was read. The arrays are fresh copies.
 */
export interface EntryLiveFields {
    readonly type: unknown
    readonly characters?: string[]
    readonly tags?: string[]
    readonly creator?: string
}

export function entryLiveFieldsOf(slot: Slot): EntryLiveFields {
    const type: unknown = slot.type
    if (type === 'group') {
        const members = (slot as groupChat).characters
        return { type, characters: Array.isArray(members) ? members.filter((member): member is string => typeof member === 'string') : [] }
    }
    return { type, tags: stubTags(slot), creator: characterCreator(slot) }
}

/**
 * The part of `encodeCharacter` that writes: it claims the entity id and stores the units. A fault here is an
 * internal inconsistency, never a property of the user's data, so it is not skippable. The live entry fields are
 * read at the start, so the emit reads nothing from the slot afterwards.
 */
export function emitCharacter(normalized: NormalizedCharacter, encoder: Encoder): ShardEntry {
    return runSteps(characterSteps(normalized, encoder, entryLiveFieldsOf(normalized.slot)))
}

/**
 * `emitCharacter` with `pause` awaited between the stages (see `characterSteps`); without a pause it runs as one
 * synchronous stretch. `live` is what `entryLiveFieldsOf` read in the same stretch as the character's read.
 */
export async function emitCharacterYielding(
    normalized: NormalizedCharacter, encoder: Encoder, live: EntryLiveFields, pause: (() => Promise<void>) | undefined, waits?: StepWaits,
): Promise<ShardEntry> {
    const steps = characterSteps(normalized, encoder, live)
    return pause === undefined ? runSteps(steps) : runStepsYielding(steps, pause, waits)
}

/** What `coreSideSteps` leaves for the entry and the chats: the moved fields, the units it put, and the per-chat inlay terms when the list was derived from terms. */
interface CoreSide {
    readonly moved: JsonObject
    readonly core: EncodedUnit
    readonly lore: EncodedUnit | null
    readonly scripts: EncodedUnit | null
    readonly al: ListRef
    readonly il: ListRef | null
    readonly terms: InlayTerm[] | null
}

/** What `coreHeadSteps` puts: the moved fields and the units of the core, the lore, the scripts and the asset list. */
export interface CoreHead {
    readonly moved: JsonObject
    readonly core: EncodedUnit
    readonly lore: EncodedUnit | null
    readonly scripts: EncodedUnit | null
    readonly al: ListRef
}

/**
 * The first stages of `coreSideSteps`: the core, the lore, the scripts and the asset list, with the yields between
 * them. The asset list reads no chat, so `listOwner` may hold an empty chats list. `u` is the entity id the caller minted.
 */
export function* coreHeadSteps(owner: JsonObject, listOwner: JsonObject, encoder: Encoder, u: string): Steps<CoreHead> {
    const { rest, moved, absent } = splitMovedFields(characterCoreFields(owner))
    const coreBody: CharacterCoreBody = { v: 1, f: rest }
    if (absent.length > 0) {
        coreBody.a = absent
    }
    const core = encoder.put(`${IDENTITY.char}${u}:core`, UNIT_TYPE.characterCore, coreBody)
    const loreFields = pickFields(owner, LORE_FIELDS)
    let lore: EncodedUnit | null = null
    if (Object.keys(loreFields).length > 0) {
        yield
        lore = encoder.put(`${IDENTITY.char}${u}:lore`, UNIT_TYPE.lore, { v: 1, f: loreFields } satisfies FieldBagBody)
    }
    const scriptFields = pickFields(owner, SCRIPT_FIELDS)
    let scripts: EncodedUnit | null = null
    if (Object.keys(scriptFields).length > 0) {
        yield
        scripts = encoder.put(`${IDENTITY.char}${u}:scripts`, UNIT_TYPE.scripts, { v: 1, f: scriptFields } satisfies FieldBagBody)
    }

    const lists: ListDerivation = encoder.options.lists
    yield
    const assets = lists.characterAssets(listOwner)
    yield
    const al = encoder.putAssetList(`${IDENTITY.alChar}${u}`, assets)
    return { moved, core, lore, scripts, al }
}

/**
 * The stages of `characterSteps` before the chats: the core, the lore, the scripts, the asset list and the inlay list,
 * with the yields between them. `u` is the entity id the caller minted.
 */
function* coreSideSteps(normalized: NormalizedCharacter, encoder: Encoder, u: string): Steps<CoreSide> {
    const { owner, split, listOwner } = normalized
    const { moved, core, lore, scripts, al } = yield* coreHeadSteps(owner, listOwner, encoder, u)
    const lists: ListDerivation = encoder.options.lists
    yield
    // With a carry memo and a derivation that offers terms, the list is the union of the core's term and each chat's term
    // (equal to the derivation over the whole owner), so the terms of the chats read here are remembered for a later carry.
    const carry = encoder.options.chatCarry
    const carriedChats = normalized.carried
    let terms: InlayTerm[] | null = null
    let inlays: InlayList | null
    const termOf = lists.characterInlayTerm?.bind(lists)
    const inlaysOfTerms = lists.characterInlaysOfTerms?.bind(lists)
    if (carry !== undefined && termOf !== undefined && inlaysOfTerms !== undefined) {
        const assembled = listOwner.chats
        if (!Array.isArray(assembled) || assembled.length !== split.length) {
            throw new CodecAssembleError('The assembled chats of the character do not match its split.')
        }
        terms = split.map((_, index) => {
            const kept = carriedChats?.get(index)
            const part = assembled[index]
            if (kept !== undefined) {
                return kept.term
            }
            if (!isJsonObject(part)) {
                throw new CodecAssembleError('An assembled chat is not an object.')
            }
            return termOf(part)
        })
        inlays = inlaysOfTerms([termOf({ ...owner, chats: [] }), ...terms])
    } else if (carriedChats !== undefined && carriedChats.size > 0) {
        throw new CodecAssembleError('A narrowed read needs a derivation with inlay terms and a carry memo.')
    } else {
        inlays = lists.characterInlays(listOwner)
    }
    let il: ListRef | null = null
    if (inlays !== null) {
        yield
        il = encoder.putInlayList(`${IDENTITY.ilChar}${u}`, inlays)
    }
    return { moved, core, lore, scripts, al, il, terms }
}

/** One live chat read for a sliced verdict: its split and the assembled chat the inlay term is taken over. */
export interface ChatMemberRead {
    readonly one: SplitChat
    readonly assembled: JsonObject
}

/**
 * Reads one live chat the way the whole read does (plain JSON, the pointer refusal, the split and the assembly), in one
 * synchronous stretch. `index` is the chat's position in the character's list. Throws what the whole read throws.
 */
export function readChatMember(chat: object, chaId: string, index: number): ChatMemberRead {
    const where = `characters[0].chats[${index}]`
    const plain = toPlainJson(chat)
    if (!isJsonObject(plain)) {
        throw new CodecInputError(`${where} is not an object.`)
    }
    assertChatNotPointer(plain, chaId, index)
    const one = splitChat(plain, where)
    return { one, assembled: assembleChat(one.core, one.chunks, where, one.alt) }
}

/** The puts of one chat that is read, not carried: its core, chunks and alternatives, and the entry that names them. */
export function chatUnitsOf(one: SplitChat, cid: string, u: string, encoder: Encoder): ChatEntry {
    const coreUnit = encoder.put(`${IDENTITY.chat}${u}:${cid}:core`, UNIT_TYPE.chatCore, one.core)
    const chunks = one.chunks.map((chunk, k) => {
        const family = `${IDENTITY.chat}${u}:${cid}:chunk:`
        const strings = chunkMessageJson(chunk)
        // The messages' strings were written by the split that built this chunk; the array is `[` + strings + `]`.
        const prewritten = strings === undefined ? undefined : new Map<object, string>([[chunk.msgs, '[' + strings.join(',') + ']']])
        const unit = encoder.putReusing(`${family}${k}`, UNIT_TYPE.chatChunk, chunk, family, prewritten)
        return chunkRefTuple(unit.ref, chunk.msgs.length)
    })
    const entry: ChatEntry = { cid, core: refTuple(coreUnit.ref), chunks }
    if (one.alt.length > 0) {
        encoder.chatAlt = true
        entry.alt = altRefsOf(one.alt.flatMap(unit => unit.recs), `${IDENTITY.chat}${u}:${cid}:alt:`, encoder)
    }
    return entry
}

/**
 * The puts of the alternatives of one chat. A chat whose previous units are today's form of these records keeps them;
 * otherwise a chat with a list to share is written in the shared-memory form, unless two items give one id, and every other
 * chat in today's form. The choice depends only on the records and the previous units.
 */
function altRefsOf(records: AltRecord[], family: string, encoder: Encoder): ChunkRef[] {
    if (hasSharedList(records)) {
        const counts: number[] = []
        const kept = encoder.reuseAll(family, UNIT_TYPE.chatAlt, (function* () {
            for (const unit of todayAltUnits(records)) {
                counts.push(unit.body.recs.length)
                yield unit
            }
        })())
        if (kept !== null) {
            return kept.map((unit, k) => chunkRefTuple(unit.ref, counts[k]))
        }
        const shared = shareAlt(records)
        if (shared !== null) {
            encoder.chatAltShared = true
            return sharedAltUnits(shared).map(({ body, count, prewritten }, k) => {
                const unit = encoder.putReusing(`${family}${k}`, UNIT_TYPE.chatAlt, body, family, prewritten)
                return chunkRefTuple(unit.ref, count)
            })
        }
    }
    return [...todayAltUnits(records)].map(({ body }, k) => {
        const unit = encoder.put(`${family}${k}`, UNIT_TYPE.chatAlt, body)
        return chunkRefTuple(unit.ref, body.recs.length)
    })
}

/**
 * The emit as stages: it yields before each stage after the first (the core, the lore, the scripts, the asset list's
 * derive and its put, the inlay list's derive and its put, and each chat), so a driver can hand control back between
 * them; none after the last. The statements and their order are the synchronous emit's, so a driver that resumes
 * straight through makes the same calls on the encoder. After the first step nothing reads the live slot: the entry
 * fields come from `live`.
 */
export function* characterSteps(normalized: NormalizedCharacter, encoder: Encoder, live: EntryLiveFields): Steps<ShardEntry> {
    const { chaId, owner, chatObjects, split } = normalized
    const u = encoder.mintU(chaId)
    const { moved, core, lore, scripts, al, il, terms } = yield* coreSideSteps(normalized, encoder, u)
    const carry = encoder.options.chatCarry
    const carriedChats = normalized.carried

    const used = new Set<string>()
    const idCounts = new Map<string, number>()
    for (const chat of chatObjects) {
        if (typeof chat.id === 'string') {
            idCounts.set(chat.id, (idCounts.get(chat.id) ?? 0) + 1)
        }
    }
    const stableCids = new Set<string>()
    encoder.stableChats.set(u, stableCids)
    const chats: ChatEntry[] = []
    for (let index = 0; index < split.length; index++) {
        yield
        const one = split[index]
        const { cid, stable } = chatHandle(chatObjects[index], index, used, idCounts)
        if (stable) {
            stableCids.add(cid)
        }
        const kept = carriedChats?.get(index)
        if (kept !== undefined) {
            if (kept.cid !== cid) {
                throw new CodecAssembleError(`The carried chat ${kept.cid} is emitted under the handle ${cid}.`)
            }
            chats.push(emitCarriedChat(kept, encoder))
            continue
        }
        const entry = chatUnitsOf(one, cid, u, encoder)
        chats.push(entry)
        if (carriedChats !== undefined) {
            const base = `${IDENTITY.chat}${u}:${cid}:`
            encoder.narrowedIdentities.push(`${base}core`, ...entry.chunks.map((_, k) => `${base}chunk:${k}`), ...(entry.alt ?? []).map((_, k) => `${base}alt:${k}`))
        }
        const key = normalized.chatKeys?.[index]
        if (carry !== undefined && terms !== null && key !== undefined) {
            carry.memo.set(key, { u, cid, sig: chatSig(entry), term: terms[index] })
        }
    }

    if (carriedChats !== undefined) {
        encoder.narrowedIdentities.push(`${IDENTITY.char}${u}:core`, `${IDENTITY.alChar}${u}`, ...(il === null ? [] : [`${IDENTITY.ilChar}${u}`]))
    }
    const entry: ShardEntry = {
        u,
        type: live.type === 'group' ? 'group' : 'character',
        name: stringOr(owner.name, ''),
        chaId,
        creatorNotes: stubDescription(owner.creatorNotes),
        // A value the entry cannot hold (a first-message index below -1, a fraction) stays in the core; the entry shows 0.
        chatPage: typeof moved.chatPage === 'number' ? moved.chatPage : 0,
        firstMsgIndex: typeof moved.firstMsgIndex === 'number' ? moved.firstMsgIndex : 0,
        core: refTuple(core.ref),
        lore: lore === null ? null : refTuple(lore.ref),
        scripts: scripts === null ? null : refTuple(scripts.ref),
        al,
        il,
        // Whether the character needs display scripts is not traced yet; unsure means true.
        dsp: true,
        chats,
    }
    if (typeof owner.image === 'string') {
        entry.image = owner.image
    }
    if (typeof moved.lastInteraction === 'number') {
        entry.lastInteraction = moved.lastInteraction
    }
    if (typeof moved.trashTime === 'number') {
        entry.trashTime = moved.trashTime
    }
    if (live.type === 'group') {
        entry.characters = live.characters ?? []
    } else {
        entry.tags = live.tags ?? []
        entry.creator = live.creator ?? ''
    }
    return entry
}

/** A plugin list one of whose plugins could not be read: the first fault, and every faulted plugin's name for the notice. */
interface PluginListFault {
    readonly cause: unknown
    readonly labels: string[]
}

/**
 * The plugins of both lists as plain JSON, in list order, each with its position in its own list. A list in `faults`
 * holds a plugin that is a fault of the data; its readable plugins are still in `items`, and the emit does not write them.
 */
export interface NormalizedPlugins {
    readonly items: readonly { list: PluginList, index: number, object: JsonObject }[]
    readonly faults: ReadonlyMap<PluginList, PluginListFault>
}

/** The notice name of a live plugin: its quoted `displayName`, else `name`, else null; a throwing read is null. */
function guardedPluginName(value: unknown): string | null {
    try {
        if (typeof value !== 'object' || value === null) {
            return null
        }
        const { displayName, name } = value as { displayName?: unknown, name?: unknown }
        if (typeof displayName === 'string' && displayName !== '') {
            return displayName
        }
        return typeof name === 'string' && name !== '' ? name : null
    } catch {
        return null
    }
}

/**
 * Reads the plugins out of the live database; nothing here touches an `Encoder`. With `skip`, a plugin that is a fault of
 * the data is recorded under its list and the rest of the list is still read; otherwise the first fault fails here.
 */
export function normalizePlugins(db: Database, skip: boolean): NormalizedPlugins {
    const items: { list: PluginList, index: number, object: JsonObject }[] = []
    const faults = new Map<PluginList, PluginListFault>()
    for (const list of PLUGIN_LISTS) {
        listOrEmpty((db as unknown as Record<PluginList, unknown>)[list], list).forEach((plugin, index) => {
            try {
                items.push({ list, index, object: plainObject(plugin, `${list}[${index}]`) })
            } catch (error) {
                if (!skip || !isSkippableFault(error)) {
                    throw error
                }
                const fault = faults.get(list) ?? { cause: error, labels: [] }
                fault.labels.push(quoted(guardedPluginName(plugin) ?? `${list}[${index}]`))
                faults.set(list, fault)
            }
        })
    }
    return { items, faults }
}

/**
 * The previous encoding's plugins of the list `held`, taken as the previous manifest names them: each manifest plugin
 * ref is attributed to the one list whose previous unit at the next position of that list it names (by ref head and
 * type), and the units of `held` go into `encoder.carried` so the next acknowledged encoding still holds them. The other
 * list's units are never carried. Null when there is no previous manifest, or a ref matches both lists or neither: a
 * partial or invented list is never written, and the boundary never comes from the live lists. An acknowledged empty list
 * is carried as the empty list.
 */
function carriedPluginRefs(encoder: Encoder, held: PluginList): Ref[] | null {
    const previous = encoder.previous
    const manifest = previous?.objects?.manifest
    if (previous === null || manifest === undefined) {
        return null
    }
    const counters: Record<PluginList, number> = { plugins: 0, pluginV2: 0 }
    const refs: Ref[] = []
    const found: [string, ReusableUnit][] = []
    for (const named of manifest.fixed.plugins) {
        const ref = refTuple(named)
        const matches = PLUGIN_LISTS.flatMap((list) => {
            const identity = `plugin:${list}:${counters[list]}`
            const unit = previousUnitByHead(previous, identity, UNIT_TYPE.plugin, ref)
            return unit === undefined ? [] : [{ list, identity, unit }]
        })
        if (matches.length !== 1) {
            return null
        }
        const [{ list, identity, unit }] = matches
        counters[list]++
        if (list === held) {
            refs.push(ref)
            found.push([identity, unit])
        }
    }
    for (const [identity, unit] of found) {
        encoder.carried.set(identity, unit)
    }
    return refs
}

/**
 * Puts the plugins of each list in list order, or carries the previous list when a plugin of it could not be read: the
 * whole list is held (a plugin's position is its identity, so a shifted list cannot be saved in part), and the live
 * list's other plugins are not written. Without a carry the first fault is thrown.
 */
export function emitPlugins(normalized: NormalizedPlugins, encoder: Encoder): { refs: Ref[], plain: JsonObject[] } {
    const refs: Ref[] = []
    const plain: JsonObject[] = []
    for (const list of PLUGIN_LISTS) {
        const fault = normalized.faults.get(list)
        if (fault !== undefined) {
            const held = carriedPluginRefs(encoder, list)
            if (held === null) {
                throw fault.cause
            }
            refs.push(...held)
            encoder.skippedItems.push({ scope: 'plugins', key: list, label: fault.labels.join(', '), saved: true, cause: fault.cause })
            encoder.inlayOwnerCarried = true
            continue
        }
        for (const item of normalized.items) {
            if (item.list === list) {
                plain.push(item.object)
                const body: PluginBody = { v: 1, list, plugin: item.object }
                refs.push(refTuple(encoder.put(`plugin:${list}:${item.index}`, UNIT_TYPE.plugin, body).ref))
            }
        }
    }
    return { refs, plain }
}

export function encodePlugins(db: Database, encoder: Encoder): { refs: Ref[], plain: JsonObject[] } {
    return emitPlugins(normalizePlugins(db, false), encoder)
}

/** The plugin storage as plain JSON; a key whose value could not be read is in `faults` and in no other part. */
export interface NormalizedPluginStorage {
    readonly plain: JsonObject
    readonly faults: readonly { key: string, cause: unknown }[]
}

/**
 * Whether the plugin storage root can be read one key at a time with the same result as the whole-object read: a plain
 * object with no `toJSON` and no boxed primitive. Any read of the root that throws answers false, and the whole read
 * then fails with its own error.
 */
function readsPerKey(root: unknown): root is Record<string, unknown> {
    try {
        return typeof root === 'object' && root !== null && !Array.isArray(root)
            && !(root instanceof Number || root instanceof String || root instanceof Boolean)
            && typeof (root as { toJSON?: unknown }).toJSON !== 'function'
    } catch {
        return false
    }
}

/**
 * Reads the plugin storage out of the live database. With `skip`, a key whose own value is a fault of the data is
 * recorded in `faults` and the other keys are read; otherwise (or when the root cannot be read per key) the whole
 * object is read and a fault fails here.
 */
export function normalizePluginStorage(db: Database, skip: boolean): NormalizedPluginStorage {
    const root: unknown = db.pluginCustomStorage ?? {}
    if (!skip || !readsPerKey(root)) {
        return { plain: plainObject(root, 'pluginCustomStorage'), faults: [] }
    }
    const plain: JsonObject = {}
    const faults: { key: string, cause: unknown }[] = []
    for (const key of Object.keys(root)) {
        try {
            const value = toPlainJson(root[key])
            if (value !== undefined) {
                defineOwn(plain, key, value)
            }
        } catch (error) {
            if (!isSkippableFault(error)) {
                throw error
            }
            faults.push({ key, cause: error })
        }
    }
    return { plain, faults }
}

/**
 * Plugin storage values are stored as they are. The values that the
 * `_coldplugin` mapping names stay in cold storage; the converter must bring
 * them into units so a restore rolls plugin storage back with the backup.
 *
 * A key that could not be read keeps the unit the previous encoding holds for it, named from its bucket as before; one
 * with no such unit is left out. The puts run bucket by bucket (the units of a bucket's keys, then the bucket), which
 * fixes the order the real keys are minted in.
 */
export function emitPluginStorage(normalized: NormalizedPluginStorage, encoder: Encoder): { refs: Ref[], plain: JsonObject } {
    const storage = normalized.plain
    const held = new Map<string, ReusableUnit>()
    for (const { key, cause } of normalized.faults) {
        const unit = encoder.previous?.units.get(`psv:${key}`)
        const saved = unit !== undefined && unit.type === UNIT_TYPE.pluginStorageValue
        if (saved) {
            held.set(key, unit)
            encoder.inlayOwnerCarried = true
        }
        encoder.skippedItems.push({ scope: 'pluginData', key, label: quoted(key), saved, cause })
    }
    const groups = groupKeysIntoBuckets([...Object.keys(storage), ...held.keys()], PLUGIN_STORAGE_BUCKETS)
    const refs = groups.map((keys, bucket) => {
        const entries = keys.map((key) => {
            const unit = held.get(key)
            if (unit !== undefined) {
                encoder.carried.set(`psv:${key}`, unit)
                return { k: key, ref: refTuple(unit.ref) }
            }
            const body: PluginValueBody = { v: 1, value: storage[key] }
            return { k: key, ref: refTuple(encoder.put(`psv:${key}`, UNIT_TYPE.pluginStorageValue, body).ref) }
        })
        const bucketBody: PluginBucket = { v: 1, entries }
        return refTuple(encoder.putParent(`bucket:${bucket}`, UNIT_TYPE.pluginStorageBucket, bucketBody).ref)
    })
    return { refs, plain: storage }
}

export function encodePluginStorage(db: Database, encoder: Encoder): { refs: Ref[], plain: JsonObject } {
    return emitPluginStorage(normalizePluginStorage(db, false), encoder)
}

/** A workspace the pass could read: its own fields apart from its files, and its files with their text. */
interface ReadWorkspace {
    id: string
    /** The workspace's fields except `files`; unknown fields stay. */
    ws: JsonObject
    files: readonly {
        id: string
        /** The file's record fields except `text`: `id`, `path`, `size`, `mtime` and any field this build does not know. */
        fields: JsonObject
        text: string | undefined
    }[]
}

/** A workspace, a file of it included, that is a fault of the data: it has a valid unique id and is held whole or left out. */
interface FaultedWorkspace {
    readonly id: string
    /** What a notice calls it: the quoted name, else the quoted id. */
    readonly label: string
    readonly cause: unknown
}

/** The utility workspaces as plain JSON, in list order; a workspace that could not be read is a `FaultedWorkspace` in its position. */
export interface NormalizedWorkspaces {
    readonly items: readonly (ReadWorkspace | FaultedWorkspace)[]
}

/** An id that names a unit identity (`ws:<id>`, `wsf:<id>:<id>`): a non-empty string that holds no `:`, so an identity splits one way. */
function workspaceIdOf(value: unknown, where: string): string {
    if (typeof value !== 'string' || value === '' || value.includes(':')) {
        throw new CodecInputError(`${where}.id is not a non-empty string without ":".`)
    }
    return value
}

/** The id of a live workspace when it is a valid identity part (`workspaceIdOf`'s rules); null when it is not or the read throws. */
function guardedWorkspaceId(value: unknown): string | null {
    try {
        const id = typeof value === 'object' && value !== null ? (value as { id?: unknown }).id : undefined
        return typeof id === 'string' && id !== '' && !id.includes(':') ? id : null
    } catch {
        return null
    }
}

/**
 * Reads the workspaces out of the live database; nothing here touches an `Encoder`. With `skip`, a workspace that is a
 * fault of the data (its own fields, or any file including the text) is recorded in its position when its id is valid
 * and not repeated; a workspace whose id cannot be read, or that repeats an id, still fails the pass, as does every
 * field check on a readable workspace. A file without `text` is legal here (the boot read gives a damaged file none);
 * the emit decides what happens to it.
 */
export function normalizeWorkspaces(db: Database, skip: boolean): NormalizedWorkspaces {
    const seen = new Set<string>()
    const items = listOrEmpty(db.utilityWorkspaces, 'utilityWorkspaces').map((value, index): ReadWorkspace | FaultedWorkspace => {
        const where = `utilityWorkspaces[${index}]`
        let plain: JsonObject
        try {
            plain = plainObject(value, where)
        } catch (error) {
            const faulted = skip && isSkippableFault(error) ? guardedWorkspaceId(value) : null
            if (faulted === null) {
                throw error
            }
            if (seen.has(faulted)) {
                throw new CodecInputError(`${where} repeats the workspace id ${faulted}.`)
            }
            seen.add(faulted)
            return { id: faulted, label: quoted(guardedName(value) ?? faulted), cause: error }
        }
        const id = workspaceIdOf(plain.id, where)
        if (seen.has(id)) {
            throw new CodecInputError(`${where} repeats the workspace id ${id}.`)
        }
        seen.add(id)
        const seenFiles = new Set<string>()
        const files = listOrEmpty(plain.files, `${where}.files`).map((entry, fileIndex) => {
            const fileWhere = `${where}.files[${fileIndex}]`
            const file = plainObject(entry, fileWhere)
            const fileId = workspaceIdOf(file.id, fileWhere)
            if (seenFiles.has(fileId)) {
                throw new CodecInputError(`${fileWhere} repeats the file id ${fileId}.`)
            }
            seenFiles.add(fileId)
            if (typeof file.path !== 'string') {
                throw new CodecInputError(`${fileWhere}.path is not a string.`)
            }
            if (typeof file.size !== 'number' || !Number.isSafeInteger(file.size) || file.size < 0) {
                throw new CodecInputError(`${fileWhere}.size is not a whole number.`)
            }
            if (typeof file.mtime !== 'number' || !Number.isFinite(file.mtime)) {
                throw new CodecInputError(`${fileWhere}.mtime is not a number.`)
            }
            const text = file.text
            if (text !== undefined && typeof text !== 'string') {
                throw new CodecInputError(`${fileWhere}.text is not a string.`)
            }
            return { id: fileId, fields: omitFields(file, ['text']), text: typeof text === 'string' ? text : undefined }
        })
        return { id, ws: omitFields(plain, ['files']), files }
    })
    return { items }
}

/**
 * The stored type 29 unit a file entry without `text` names by its own `ref` field, or undefined when the field is not a
 * well-formed Ref to a unit key. An import has no previous encoding; the importer reads the page's own manifest and
 * sets this field on a file the boot flagged, so the damaged unit stays named. A file with text overwrites the field.
 */
function storedWorkspaceFileOf(value: JsonValue | undefined): ReusableUnit | undefined {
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
    return { key, type: UNIT_TYPE.workspaceFile, ref: [tail, bytes, crc] }
}

/**
 * What an encoding keeps of a workspace record (see `PreviousObjects.workspaces`): the whole record, unknown fields
 * included, without `v` and without each file's `ref`. Neither survives a rekey or means anything apart from the record.
 */
export function workspaceBaseOf(record: WorkspaceRecord): JsonObject {
    const { v: _v, files, ...rest } = record
    return { ...rest, files: files.map(({ ref: _ref, ...fields }) => fields) } as JsonObject
}

/**
 * One type 29 unit per file, then the workspace's type 28 record over their Refs (`putParent`; children precede their
 * parent in the units). A file is keyed by its own id, so a rename or move rewrites only the record. A file with
 * `text` goes through the workspace memo. A file without it (damaged at boot) is never written empty: the previous
 * encoding's type 29 unit under its key is carried and its Ref kept in the record. With no such unit the file is left
 * out and reported in `skippedItems` when the pass skips items; any other pass fails, as a plugin value does.
 *
 * A workspace that could not be read is held whole: the previous encoding's `ws:<id>` record and every `wsf:<id>:` file
 * unit go into `encoder.carried` and the record's Ref stays in the list (a per-file carry would need the previous record
 * body, which the previous encoding does not hold). One the previous encoding never held is left out and reported as
 * never saved.
 */
export function emitWorkspaces(normalized: NormalizedWorkspaces, encoder: Encoder): Ref[] {
    return normalized.items.flatMap((item): Ref[] => {
        if ('cause' in item) {
            const units = encoder.previous?.units
            const held = units?.get(`ws:${item.id}`)
            if (units === undefined || held === undefined || held.type !== UNIT_TYPE.workspace) {
                encoder.skippedItems.push({ scope: 'workspaces', key: `ws:${item.id}`, label: item.label, saved: false, cause: item.cause })
                return []
            }
            encoder.carried.set(`ws:${item.id}`, held)
            // The carried record body is the one the base entry describes, unknown fields included; the next previous
            // encoding must keep the entry, or a later save of the readable workspace would write the record without them.
            const base = encoder.previous?.objects?.workspaces?.get(item.id)
            if (base !== undefined) {
                encoder.workspaceBases.set(item.id, base)
            }
            const prefix = `wsf:${item.id}:`
            for (const [identity, unit] of units) {
                if (identity.startsWith(prefix) && unit.type === UNIT_TYPE.workspaceFile) {
                    encoder.carried.set(identity, unit)
                }
            }
            encoder.skippedItems.push({ scope: 'workspaces', key: `ws:${item.id}`, label: item.label, saved: true, cause: item.cause })
            return [refTuple(held.ref)]
        }
        const files = item.files.flatMap((file): WorkspaceRecord['files'][number][] => {
            const identity = `wsf:${item.id}:${file.id}`
            if (file.text === undefined) {
                const held = encoder.previous?.units.get(identity) ?? storedWorkspaceFileOf(file.fields.ref)
                if (held !== undefined && held.type === UNIT_TYPE.workspaceFile) {
                    encoder.carried.set(identity, held)
                    return [{ ...file.fields, ref: refTuple(held.ref) } as WorkspaceRecord['files'][number]]
                }
                const cause = new CodecInputError(`The workspace file ${item.id}/${file.id} has no text to store.`)
                if (!encoder.skipItems) {
                    throw cause
                }
                encoder.skippedItems.push({ scope: 'workspaces', key: identity, label: quoted(String(file.fields.path)), saved: false, cause })
                return []
            }
            const body: WorkspaceFileBody = { v: 1, text: file.text }
            const unit = encoder.putText(identity, UNIT_TYPE.workspaceFile, file.text, body)
            return [{ ...file.fields, ref: refTuple(unit.ref) } as WorkspaceRecord['files'][number]]
        })
        // The previous record's other top-level fields are put back beneath the known ones, which always win.
        const record: WorkspaceRecord = { ...encoder.previous?.objects?.workspaces?.get(item.id), v: 1, ws: item.ws, files }
        encoder.workspaceBases.set(item.id, workspaceBaseOf(record))
        return [refTuple(encoder.putParent(`ws:${item.id}`, UNIT_TYPE.workspace, record).ref)]
    })
}

/** One file of `readWorkspaces`. */
export interface EncodedWorkspaceFile {
    /** The file's fields except `text`, as the live list holds them. */
    fields: JsonObject
    text: string | undefined
    /** The key of the unit the file encodes to. A key `against` does not hold was minted for this read only. */
    key: string
    /** That unit's digest. For a file without `text` it is the carried unit's, which may have none. */
    digest: string | undefined
}

/** One workspace of `readWorkspaces`. */
export interface EncodedWorkspace {
    id: string
    /** The record the list encodes to, the previous record's unknown fields included. */
    record: WorkspaceRecord
    /** The record's key: the one `against` holds exactly when the record and every file Ref are unchanged. */
    key: string
    /** In list order, one for each entry of `record.files`. */
    files: EncodedWorkspaceFile[]
}

/**
 * The database's workspace list as it encodes over `against`, one entry per workspace in list order. It encodes every
 * workspace (it does not stop at the first difference, which would hide the units a faulted or flagged file is carried
 * by) and adopts nothing. Any fault answers null.
 */
export function readWorkspaces(db: Database, against: PreviousEncoding, options: EncodeOptions): EncodedWorkspace[] | null {
    try {
        const normalized = normalizeWorkspaces(db, false)
        const encoder = new Encoder(options, against)
        emitWorkspaces(normalized, encoder)
        const units = new Map<string, { key: string, digest?: string }>(encoder.carried)
        for (const unit of encoder.sink.units) {
            units.set(unit.identity, unit)
        }
        return normalized.items.map((item): EncodedWorkspace => {
            // Unreachable without `skip`, under which alone a workspace is read as faulted.
            if ('cause' in item) {
                throw item.cause
            }
            const identity = `ws:${item.id}`
            const record = encoder.parents.get(identity)?.body as WorkspaceRecord
            return {
                id: item.id,
                record,
                key: units.get(identity)!.key,
                files: item.files.map((file): EncodedWorkspaceFile => {
                    const unit = units.get(`wsf:${item.id}:${file.id}`)!
                    return { fields: file.fields, text: file.text, key: unit.key, digest: unit.digest }
                }),
            }
        })
    } catch {
        return null
    }
}

/**
 * Whether the database's workspace list encodes to exactly the records `against` holds, in its order: a record's key
 * stands for its files' keys, so it is also a statement about every file. Any fault answers false, and so does a unit of
 * `against` without a digest, which is never taken as equal.
 */
export function workspacesMatch(db: Database, against: PreviousEncoding, options: EncodeOptions): boolean {
    const read = readWorkspaces(db, against, options)
    // An encoding with objects but no manifest names no record list, so it matches nothing.
    if (read === null || (against.objects !== undefined && against.objects.manifest === undefined)) {
        return false
    }
    const held = against.objects?.manifest?.fixed.workspaces ?? []
    return read.length === held.length && read.every((workspace, index) => workspace.key === keyOfRef(held[index]))
}

/** The first three elements of a Ref and of a ListRef (tail, bytes, crc) agree. */
function sameRefHead(a: Ref | ListRef, b: Ref | ListRef): boolean {
    return a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
}

/** The previous unit under `identity` when it is a stored, digested unit of `type` that the index ref `ref` names; else undefined. */
function previousUnitOf(previous: PreviousEncoding, identity: string, type: UnitType, ref: Ref | ListRef): ReusableUnit | undefined {
    const unit = previous.units.get(identity)
    return unit !== undefined && unit.type === type && unit.digest !== undefined && sameRefHead(unit.ref, ref) ? unit : undefined
}

/**
 * The previous list units of a module whose unit this encode reused, when carrying them is allowed; null means
 * derive. Carrying needs every one of: the derivation opts in (`moduleListVersions`); the previous module index holds
 * an entry for the handle and its module ref agrees with the units map; the entry names a digested asset list unit
 * and a digested inlay list unit (an entry without an inlay list is derived), each agreeing with the units map and
 * at the opted-in version. A list that is not carried is derived as before.
 *
 * A carried list equals a fresh derivation only under the writer invariant that every module list unit an index entry
 * names was derived from the module unit that same entry names, which `encodeModules` guarantees for every tree this
 * build writes. The module unit is reused only when its bytes (and so its plain module) are the previous ones.
 */
function carriedModuleLists(
    encoder: Encoder, previousEntries: ReadonlyMap<string, ModuleEntry> | null, handle: string,
): { al: ListRef, il: ListRef, units: [string, ReusableUnit][] } | null {
    const previous = encoder.previous
    const entry = previousEntries?.get(handle)
    if (previous === null || entry === undefined) {
        return null
    }
    return moduleListsCarriable(previous, entry, handle, encoder.options.lists.moduleListVersions)
}

/**
 * The previous list units that the module entry `entry` names under `handle`, when a save may carry them; null means
 * derive. It is the rule `carriedModuleLists` applies to a reused module unit, shared so that a check made before a
 * save and the save itself agree: the module unit at the entry's head, the opted-in list versions and both list units
 * at the entry's heads.
 */
export function moduleListsCarriable(
    previous: PreviousEncoding, entry: ModuleEntry, handle: string, versions: ListDerivation['moduleListVersions'],
): { al: ListRef, il: ListRef, units: [string, ReusableUnit][] } | null {
    if (versions === undefined || entry.il === null) {
        return null
    }
    if (previousUnitOf(previous, `${IDENTITY.module}${handle}`, UNIT_TYPE.module, entry.unit) === undefined) {
        return null
    }
    const alId = `${IDENTITY.alModule}${handle}`
    const alUnit = entry.al[3] === versions.asset ? previousUnitOf(previous, alId, UNIT_TYPE.assetList, entry.al) : undefined
    if (alUnit === undefined) {
        return null
    }
    const ilId = `${IDENTITY.ilModule}${handle}`
    const ilUnit = entry.il[3] === versions.inlay ? previousUnitOf(previous, ilId, UNIT_TYPE.inlayList, entry.il) : undefined
    if (ilUnit === undefined) {
        return null
    }
    // Copies, not the previous arrays; `listRefTuple` also drops an unknown trailing element exactly as a fresh list ref does.
    return { al: listRefTuple(entry.al, entry.al[3]), il: listRefTuple(entry.il, entry.il[3]), units: [[alId, alUnit], [ilId, ilUnit]] }
}

/**
 * Whether a save of `module` would reuse the module unit that `entry` names under `handle` and carry its lists. False
 * whenever that cannot be proved, and it never throws: a module this cannot read as plain JSON, or one whose payload is
 * not the stored unit's, is not the stored module.
 *
 * The save frames the canonical payload of the module body, so a module whose payload equals the stored unit's payload
 * is the stored unit. `stored` is the length and print of that stored payload, taken when the unit was read; it counts
 * only for the very unit the previous encoding holds now (same key, same digest). The payload is built by the save's own
 * normalisation, with no frame, checksum or digest.
 */
export function moduleIsStoredUnit(
    module: unknown, entry: ModuleEntry, handle: string, previous: PreviousEncoding, versions: ListDerivation['moduleListVersions'],
    stored: StoredPayloadPrint | undefined,
): boolean {
    return stored !== undefined && storedPrintHolds(entry, handle, previous, versions, stored) && payloadIsStored(module, stored)
}

/**
 * Whether `stored` still describes the very unit the previous encoding holds for `entry` under `handle` (same key, same
 * digest) and a save would carry that module's lists. It reads no module and never throws.
 */
export function storedPrintHolds(
    entry: ModuleEntry, handle: string, previous: PreviousEncoding, versions: ListDerivation['moduleListVersions'],
    stored: StoredPayloadPrint,
): boolean {
    try {
        if (moduleListsCarriable(previous, entry, handle, versions) === null) {
            return false
        }
        const unit = previous.units.get(`${IDENTITY.module}${handle}`)
        return unit !== undefined && unit.digest !== undefined && unit.key === stored.unitKey && unit.digest === stored.digest
    } catch {
        return false
    }
}

/**
 * Whether the canonical payload of `module` has the length and print of `stored`. It never throws: a module this cannot
 * read as plain JSON is not the stored payload.
 */
export function payloadIsStored(module: unknown, stored: StoredPayloadPrint): boolean {
    try {
        const payload = encodeCanonicalJson(moduleBodyOf(plainObject(module, 'module')))
        return payload.length === stored.length && payloadPrint(payload) === stored.print
    } catch {
        return false
    }
}

/**
 * Whether a module stub may stand for `entry` without its body. `handles` is the unique-handle set of the whole module
 * list (`uniqueIdHandles`), so a stub's handle `${id}#0` is in it only for a non-empty, non-positional id that exactly
 * one module holds. All five must hold: that handle; a derivation that opts into list versions; an asset list at the
 * current version; an inlay list that exists and is at the current version; and an entry-fields version this build
 * knows. `carryStubAt` carries a stub only when this holds; a stub met with no previous module index at all is refused
 * by `moduleBodyOf`.
 */
export function stubEligible(
    entry: ModuleEntry, handles: ReadonlySet<string>, versions: ListDerivation['moduleListVersions'],
): boolean {
    return handles.has(`${entry.id}#0`)
        && versions !== undefined
        && entry.al[3] === versions.asset
        && entry.il !== null && entry.il[3] === versions.inlay
        && hasCurrentEntryFields(entry)
}

/** The previous unit under `identity` when it is a unit of `type` that the index ref `ref` names by head; a digest is not required. */
function previousUnitByHead(previous: PreviousEncoding, identity: string, type: UnitType, ref: Ref | ListRef): ReusableUnit | undefined {
    const unit = previous.units.get(identity)
    return unit !== undefined && unit.type === type && sameRefHead(unit.ref, ref) ? unit : undefined
}

/**
 * The unique-handle set of a module list snapshot when it holds a module stub, else null (no stub needs it). Ids are read
 * the way `moduleEntryFields` reads them, so the handles are the ones the encode names.
 */
function moduleStubHandles(slots: readonly unknown[]): ReadonlySet<string> | null {
    if (!slots.some(slot => isModuleStub(slot))) {
        return null
    }
    return uniqueIdHandles(slots.map((slot) => {
        const id = typeof slot === 'object' && slot !== null ? (slot as { id?: unknown }).id : undefined
        return { id: typeof id === 'string' ? id : '' }
    }))
}

function moduleStubRefusal(fields: Pick<ModuleEntry, 'id' | 'name'>, reason: ModuleStubReason): StubRefusedError {
    return new StubRefusedError('module', fields.id, null, { name: fields.name, reason })
}

/**
 * The previous units (module, asset list and, when the entry has one, inlay list) that the index entry for `handle`
 * names, matched by ref head and unit type with no digest needed, under the identities `encodeModules` gives them. Null
 * when a unit is missing or the entry's refs are not lists of numbers.
 */
function namedModuleUnits(entry: ModuleEntry, handle: string, previous: PreviousEncoding): [string, ReusableUnit][] | null {
    const wanted: [string, UnitType, Ref | ListRef][] = [
        [`${IDENTITY.module}${handle}`, UNIT_TYPE.module, entry.unit],
        [`${IDENTITY.alModule}${handle}`, UNIT_TYPE.assetList, entry.al],
    ]
    if (entry.il !== null) {
        wanted.push([`${IDENTITY.ilModule}${handle}`, UNIT_TYPE.inlayList, entry.il])
    }
    const found: [string, ReusableUnit][] = []
    for (const [identity, type, ref] of wanted) {
        const unit = previousUnitByHead(previous, identity, type, ref)
        if (unit === undefined) {
            return null
        }
        found.push([identity, unit])
    }
    return found
}

/**
 * The index entry a module stub is carried as, with the three previous units it names (module, asset list, inlay list)
 * set into `encoder.carried` so the next acknowledged encoding still holds them. Refusals, in this order, so a stub that
 * differs from its recorded entry is always `edited` and never reaches a loader that would drop that edit:
 *
 * 1. no well-formed recorded entry for the handle: `uncarriable`;
 * 2. the slot is not exactly the stub minted from that entry: `edited`;
 * 3. a named unit the previous encoding lacks (matched by ref head and unit type, no digest needed), or the entry not
 *    eligible for a stub:
 *    `uncarriable`.
 *
 * The returned entry is a fresh copy and copies `unit`, `al` and `il` element for element, as `moduleStubOf` does: a
 * divergence makes an untouched stub compare as edited, or a carried entry differ from the stub minted from it. The
 * previous entry object is never returned, because the index merge mutates entries.
 */
function carryStubAt(
    module: JsonObject, fields: ReturnType<typeof moduleEntryFields>, handle: string, encoder: Encoder,
    previousEntries: ReadonlyMap<string, ModuleEntry>, handles: ReadonlySet<string> | null,
): ModuleEntry {
    const previous = encoder.previous
    const entry = previousEntries.get(handle)
    if (previous === null || entry === undefined || entry.id !== fields.id || !Array.isArray(entry.unit) || !Array.isArray(entry.al)
        || (entry.il !== null && !Array.isArray(entry.il))) {
        throw moduleStubRefusal(fields, 'uncarriable')
    }
    if (!isRecordedStub(module, entry)) {
        throw moduleStubRefusal(fields, 'edited')
    }
    const found = namedModuleUnits(entry, handle, previous)
    if (found === null) {
        throw moduleStubRefusal(fields, 'uncarriable')
    }
    if (handles === null || !stubEligible(entry, handles, encoder.options.lists.moduleListVersions)) {
        throw moduleStubRefusal(fields, 'uncarriable')
    }
    for (const [identity, unit] of found) {
        encoder.carried.set(identity, unit)
    }
    encoder.carriedModuleNames.push(entry.name !== '' ? entry.name : entry.id)
    return { ...entry, unit: [...entry.unit], al: [...entry.al], il: entry.il === null ? null : [...entry.il] }
}

/** The previous module index entries by handle; null when there is no previous index, which carries nothing. */
function previousModuleEntries(encoder: Encoder): ReadonlyMap<string, ModuleEntry> | null {
    const previousIndex = encoder.previous?.objects?.moduleIndex
    return previousIndex === undefined ? null : new Map(moduleHandles(previousIndex.entries).map((handle, position) => [handle, previousIndex.entries[position]]))
}

/** What an unreadable module needs from the whole pass: whether its id is unique, and how often the previous index holds it. Each is taken once, when first asked. */
interface ModuleFaults {
    liveUnique(): ReadonlySet<string>
    previousCount(id: string): number
}

/** The id of a live module slot, '' when it has none; null when the read throws. */
function rawModuleId(slot: unknown): string | null {
    try {
        const id = typeof slot === 'object' && slot !== null ? (slot as { id?: unknown }).id : undefined
        return typeof id === 'string' ? id : ''
    } catch {
        return null
    }
}

/**
 * The module list snapshot of one pass. A module whose id cannot be read is counted as having none: it fails its own
 * turn and takes the whole set with it, so it never makes another module's id look unique.
 */
function moduleFaultsOf(slots: readonly unknown[], previousEntries: ReadonlyMap<string, ModuleEntry> | null): ModuleFaults {
    let unique: ReadonlySet<string> | null = null
    let counts: Map<string, number> | null = null
    return {
        liveUnique() {
            unique ??= uniqueIdHandles(slots.map(slot => ({ id: rawModuleId(slot) ?? '' })))
            return unique
        },
        previousCount(id) {
            if (counts === null) {
                counts = new Map<string, number>()
                for (const entry of previousEntries?.values() ?? []) {
                    counts.set(entry.id, (counts.get(entry.id) ?? 0) + 1)
                }
            }
            return counts.get(id) ?? 0
        },
    }
}

/**
 * What a pass does with a module it cannot read as plain JSON, when the pass may go on without it. The module is
 * carried singly only when it can be told from every other module on both sides: its id is non-empty, not positional,
 * and held once by the live list and once by the previous index, and every unit its previous entry names is held. A
 * module the previous index does not hold at all is left out. Anything else throws `ModuleSetUnsavableError`, and the
 * caller carries the whole acknowledged module set. `seen` counts the ids met so far, as `encodeModuleAt` does.
 */
function skipModule(
    raw: unknown, fault: unknown, seen: Map<string, number>, encoder: Encoder, previousEntries: ReadonlyMap<string, ModuleEntry> | null,
    faults: ModuleFaults,
): ModuleEntry | null {
    const id = rawModuleId(raw)
    if (id === null) {
        throw new ModuleSetUnsavableError('', '', fault)
    }
    seen.set(id, (seen.get(id) ?? 0) + 1)
    const previous = encoder.previous
    if (previousEntries === null || previous === null) {
        throw fault
    }
    const handle = `${id}#0`
    const name = guardedName(raw)
    if (faults.liveUnique().has(handle)) {
        const count = faults.previousCount(id)
        if (count === 0) {
            encoder.skippedItems.push({ scope: 'module', key: id, label: quoted(name ?? id), saved: false, cause: fault })
            return null
        }
        const entry = previousEntries.get(handle)
        const found = count === 1 && entry !== undefined && entry.id === id && Array.isArray(entry.unit) && Array.isArray(entry.al)
            && (entry.il === null || Array.isArray(entry.il)) ? namedModuleUnits(entry, handle, previous) : null
        if (entry !== undefined && found !== null) {
            for (const [identity, unit] of found) {
                encoder.carried.set(identity, unit)
            }
            encoder.skippedItems.push({ scope: 'module', key: id, label: quoted(entry.name !== '' ? entry.name : entry.id), saved: true, cause: fault })
            return { ...entry, unit: [...entry.unit], al: [...entry.al], il: entry.il === null ? null : [...entry.il] }
        }
    }
    throw new ModuleSetUnsavableError(id, name ?? '', fault)
}

/**
 * One module's turn: its plain copy, unit, both lists and index entry, all produced in this one synchronous call so a
 * module is never torn. `seen` counts the ids met so far and so must run in module order. The sync and the yielding
 * module set both loop this step. With `faults` set, a module whose data cannot be read is skipped (see `skipModule`)
 * and the turn gives no entry.
 */
function encodeModuleAt(
    raw: unknown, index: number, seen: Map<string, number>, encoder: Encoder, previousEntries: ReadonlyMap<string, ModuleEntry> | null,
    handles: ReadonlySet<string> | null, faults: ModuleFaults | null,
): ModuleEntry | null {
    const split = MEASURE ? encoder.split : undefined
    const turnStarted = MEASURE && split !== undefined ? split.now() : 0
    let module: JsonObject
    try {
        module = plainObject(raw, `modules[${index}]`)
    } catch (error) {
        if (faults === null || !isSkippableFault(error)) {
            throw error
        }
        return skipModule(raw, error, seen, encoder, previousEntries, faults)
    }
    if (MEASURE && split !== undefined) {
        split.addMs('splitModuleReadMs', split.now() - turnStarted)
    }
    const fields = moduleEntryFields(module)
    const occurrence = seen.get(fields.id) ?? 0
    seen.set(fields.id, occurrence + 1)
    const handle = `${fields.id}#${occurrence}`
    if (isModuleStub(module) && previousEntries !== null) {
        return carryStubAt(module, fields, handle, encoder, previousEntries, handles)
    }
    const unit = encoder.put(`${IDENTITY.module}${handle}`, UNIT_TYPE.module, moduleBodyOf(module))
    const kept = unit.reused ? carriedModuleLists(encoder, previousEntries, handle) : null
    let entry: ModuleEntry
    if (kept !== null) {
        for (const [identity, listUnit] of kept.units) {
            encoder.carried.set(identity, listUnit)
        }
        entry = { ...fields, unit: taggedUnitRef(unit.ref), al: kept.al, il: kept.il }
    } else {
        const assetsStarted = MEASURE && split !== undefined ? split.now() : 0
        const assets = encoder.options.lists.moduleAssets(module)
        if (MEASURE && split !== undefined) {
            split.addMs('splitModuleListsMs', split.now() - assetsStarted)
        }
        const al = encoder.putAssetList(`${IDENTITY.alModule}${handle}`, assets)
        const inlaysStarted = MEASURE && split !== undefined ? split.now() : 0
        const inlays = encoder.options.lists.moduleInlays(module)
        if (MEASURE && split !== undefined) {
            split.addMs('splitModuleListsMs', split.now() - inlaysStarted)
        }
        const il = inlays === null ? null : encoder.putInlayList(`${IDENTITY.ilModule}${handle}`, inlays)
        entry = { ...fields, unit: taggedUnitRef(unit.ref), al, il }
    }
    if (MEASURE && split !== undefined) {
        split.addMs('splitModulesMs', split.now() - turnStarted)
        split.splitModuleCount()
    }
    return entry
}

export function encodeModules(db: Database, encoder: Encoder): ModuleEntry[] {
    const seen = new Map<string, number>()
    const previousEntries = previousModuleEntries(encoder)
    const slots = listOrEmpty(db.modules, 'modules')
    const handles = moduleStubHandles(slots)
    const faults = encoder.skipItems ? moduleFaultsOf(slots, previousEntries) : null
    const entries: ModuleEntry[] = []
    slots.forEach((raw, index) => {
        const entry = encodeModuleAt(raw, index, seen, encoder, previousEntries, handles, faults)
        if (entry !== null) {
            entries.push(entry)
        }
    })
    return entries
}

/**
 * Splits `db` into units and the manifest naming them. Throws `StubRefusedError`
 * for a cold-stub character or pointer chat, and `CodecInputError` for a shape
 * the codec cannot store faithfully. The result holds every unit; those flagged
 * `reused` are already stored under the same key.
 */
export function encodeDatabase(db: Database, options: EncodeOptions): EncodedTree {
    checkDatabase(db, options)
    const encoder = new Encoder(options, options.previous ?? null)
    const front = encodeFront(db, encoder)
    const moduleSet = encodeModuleSet(db, encoder)
    const entries = db.characters.map((slot, position) => encodeCharacter(slot, position, encoder))
    return finishTree(db, encoder, front, moduleSet, entries, new Map())
}

/** Refuses the inputs no encode can work with. */
export function checkDatabase(db: Database, options: EncodeOptions): void {
    if (typeof options.lists !== 'object' || options.lists === null) {
        throw new TypeError('encodeDatabase needs the asset and inlay list derivation; there is no default.')
    }
    if (!Array.isArray(db.characters)) {
        throw new CodecInputError('characters is not a list.')
    }
    if (!Array.isArray(db.botPresets)) {
        throw new CodecInputError('botPresets is not a list.')
    }
    if (db.taskPresets !== undefined && !Array.isArray(db.taskPresets)) {
        throw new CodecInputError('taskPresets is not a list.')
    }
}

/** The units of the first part of the tree: presets, plugins and plugin storage. */
export interface FrontParts {
    presets: Ref[]
    presetPlain: JsonObject[]
    /** One type 26 unit per task preset; empty when the database has none. */
    taskPresets: Ref[]
    plugins: { refs: Ref[], plain: JsonObject[] }
    pluginStorage: { refs: Ref[], plain: JsonObject }
    /** One type 28 record per utility workspace, each over its type 29 file units; empty when the database has none. */
    workspaces: Ref[]
    /** One type 31 page per group of saved Utility conversations, each over its record and chunk units; empty when the database has none. */
    utilityConversations: Ref[]
    /** The bot preset list is the previous encoding's, so `config.botPresetsId` must not name any stored preset (see `finishTree`). */
    botPresetsCarried: boolean
}

/** One preset list read out of the live database: every preset as plain JSON, or the faults of the list. */
interface NormalizedPresets {
    readonly plain: readonly JsonObject[]
    /** The first fault of the list and the quoted names of every preset that faulted; null when the list is whole. */
    readonly fault: { cause: unknown, labels: readonly string[] } | null
}

/** Reads the front of the live database; nothing here touches an `Encoder`, so a skip never has to undo a put. */
interface NormalizedFront {
    readonly presets: NormalizedPresets
    readonly taskPresets: NormalizedPresets
    readonly plugins: NormalizedPlugins
    readonly pluginStorage: NormalizedPluginStorage
    readonly workspaces: NormalizedWorkspaces
    readonly conversations: NormalizedConversations
}

/**
 * The presets of one list as plain JSON. With `skip`, a preset that is a fault of the data is recorded under its name
 * (else its position) and the rest of the list is still read; otherwise the first fault fails here.
 */
function normalizePresets(list: readonly unknown[], where: 'botPresets' | 'taskPresets', skip: boolean): NormalizedPresets {
    const plain: JsonObject[] = []
    const labels: string[] = []
    const causes: unknown[] = []
    // The preset object is written whole, as a bot preset is: a key this build does not know travels with it.
    list.forEach((preset, index) => {
        try {
            plain.push(plainObject(preset, `${where}[${index}]`))
        } catch (error) {
            if (!skip || !isSkippableFault(error)) {
                throw error
            }
            causes.push(error)
            labels.push(quoted(guardedName(preset) ?? `${where}[${index}]`))
        }
    })
    return { plain, fault: causes.length === 0 ? null : { cause: causes[0], labels } }
}

function normalizeFront(db: Database, encoder: Encoder): NormalizedFront {
    // Without an earlier encoding there is no saved copy to fall back on: the fault fails the pass.
    const skip = encoder.skipItems && encoder.previous !== null
    const presets = normalizePresets(db.botPresets, 'botPresets', skip)
    const taskPresets = normalizePresets(db.taskPresets ?? [], 'taskPresets', skip)
    const plugins = normalizePlugins(db, skip)
    const pluginStorage = normalizePluginStorage(db, skip)
    const workspaces = normalizeWorkspaces(db, skip)
    const conversations = normalizeConversations(db)
    return { presets, taskPresets, plugins, pluginStorage, workspaces, conversations }
}

/**
 * The previous encoding's list of presets, taken as it stands: the refs the previous manifest names, each checked
 * against the previous unit under the same identity by ref head and type, and the units set into `encoder.carried` so
 * the next acknowledged encoding still holds them. Null when there is no previous manifest or a unit does not match: a
 * partial or invented list is never written. An acknowledged empty list is carried as the empty list.
 */
function carriedPresetRefs(encoder: Encoder, kind: 'presets' | 'taskPresets'): Ref[] | null {
    const previous = encoder.previous
    const manifest = previous?.objects?.manifest
    if (previous === null || manifest === undefined) {
        return null
    }
    const held = kind === 'presets' ? manifest.fixed.presets : manifest.fixed.taskPresets ?? []
    const prefix = kind === 'presets' ? 'preset:' : 'taskPreset:'
    const type = kind === 'presets' ? UNIT_TYPE.preset : UNIT_TYPE.taskPreset
    const refs = held.map(ref => refTuple(ref))
    const found: [string, ReusableUnit][] = []
    for (let index = 0; index < refs.length; index++) {
        const unit = previousUnitByHead(previous, `${prefix}${index}`, type, refs[index])
        if (unit === undefined) {
            return null
        }
        found.push([`${prefix}${index}`, unit])
    }
    for (const [identity, unit] of found) {
        encoder.carried.set(identity, unit)
    }
    return refs
}

/**
 * Puts one preset list, or carries the previous one when a preset of it could not be read: the whole list is held
 * (a preset's position is its identity, so a shifted list cannot be saved in part), and the live list's other presets
 * are not written. Without a carry the first fault is thrown.
 */
function emitPresets(
    normalized: NormalizedPresets, kind: 'presets' | 'taskPresets', encoder: Encoder,
): { refs: Ref[], plain: JsonObject[], carried: boolean } {
    if (normalized.fault !== null) {
        const refs = carriedPresetRefs(encoder, kind)
        if (refs === null) {
            throw normalized.fault.cause
        }
        encoder.skippedItems.push({
            scope: kind, key: kind, label: normalized.fault.labels.join(', '), saved: true, cause: normalized.fault.cause,
        })
        encoder.inlayOwnerCarried = true
        return { refs, plain: [], carried: true }
    }
    const refs = normalized.plain.map((object, index) => {
        const body: PresetBody = { v: 1, preset: object }
        return kind === 'presets'
            ? refTuple(encoder.put(`preset:${index}`, UNIT_TYPE.preset, body).ref)
            : refTuple(encoder.put(`taskPreset:${index}`, UNIT_TYPE.taskPreset, body).ref)
    })
    return { refs, plain: [...normalized.plain], carried: false }
}

/** Every read of the live database that can throw happens in `normalizeFront`; `emitFront` then puts in the order the real keys are minted in. */
export function encodeFront(db: Database, encoder: Encoder): FrontParts {
    const normalized = normalizeFront(db, encoder)
    const bot = emitPresets(normalized.presets, 'presets', encoder)
    const task = emitPresets(normalized.taskPresets, 'taskPresets', encoder)
    const plugins = emitPlugins(normalized.plugins, encoder)
    const pluginStorage = emitPluginStorage(normalized.pluginStorage, encoder)
    const workspaces = emitWorkspaces(normalized.workspaces, encoder)
    const utilityConversations = emitConversations(normalized.conversations, encoder)
    return { presets: bot.refs, presetPlain: bot.plain, taskPresets: task.refs, plugins, pluginStorage, workspaces, utilityConversations, botPresetsCarried: bot.carried }
}

/** The module index as the manifest names it and as the next encode carries unknown fields from it. */
export interface ModuleSet {
    body: ModuleIndex
    ref: Ref
    buckets: Ref[] | null
}

/** Encodes the modules and the module index. */
export function encodeModuleSet(db: Database, encoder: Encoder): ModuleSet {
    return finishModuleSet(encodeModules(db, encoder), encoder)
}

/** The module index over the encoded entries. */
function finishModuleSet(moduleEntries: ModuleEntry[], encoder: Encoder): ModuleSet {
    const split = MEASURE ? encoder.split : undefined
    const started = MEASURE && split !== undefined ? split.now() : 0
    const body = carryModuleIndex(encoder.previous?.objects?.moduleIndex, { v: 1, entries: moduleEntries })
    if (MODULE_INDEX_PARAMS.MODULE_INDEX_LAYOUT === 2) {
        const count = Math.min(16, 2 ** Math.ceil(Math.log2(Math.max(1, Math.ceil(body.entries.length / 16)))))
        const grouped = Array.from({ length: count }, (): ModuleEntry[] => [])
        for (const entry of body.entries) {
            grouped[bucketOfKey(entry.id, count)].push(entry)
        }
        const buckets = grouped.map((entries, index) => {
            entries.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
            return refTuple(encoder.putParent(`moduleIndex:bucket:${index}`, UNIT_TYPE.moduleBucket, { v: 1, entries }).ref)
        })
        const handles = moduleHandles(body.entries)
        const root = carryUnknownFields(body, { v: 2 as const, handles }, KNOWN_FIELDS.moduleIndex)
        const unit = encoder.put(IDENTITY.moduleIndex, UNIT_TYPE.moduleIndex, root)
        if (MEASURE && split !== undefined) {
            split.addMs('splitModulesMs', split.now() - started)
        }
        return { body, ref: refTuple(unit.ref), buckets }
    }
    const unit = encoder.putParent(IDENTITY.moduleIndex, UNIT_TYPE.moduleIndex, body)
    if (MEASURE && split !== undefined) {
        split.addMs('splitModulesMs', split.now() - started)
    }
    return { body, ref: refTuple(unit.ref), buckets: null }
}

/**
 * `encodeModuleSet` that awaits `yieldFn` after each module, so no single task holds the page for the whole set. The
 * module list is copied before the first await and only that copy is read: a module added, removed or reordered
 * during a yield reaches the next pass, and the committed index names exactly this list. A module edited inside its
 * own turn is whole; one edited after its turn is the next pass's.
 */
export async function encodeModuleSetYielding(db: Database, encoder: Encoder, yieldFn: (() => Promise<void>) | undefined): Promise<ModuleSet> {
    const modules = [...listOrEmpty(db.modules, 'modules')]
    const seen = new Map<string, number>()
    const previousEntries = previousModuleEntries(encoder)
    const handles = moduleStubHandles(modules)
    const faults = encoder.skipItems ? moduleFaultsOf(modules, previousEntries) : null
    const moduleEntries: ModuleEntry[] = []
    for (let index = 0; index < modules.length; index++) {
        const entry = encodeModuleAt(modules[index], index, seen, encoder, previousEntries, handles, faults)
        if (entry !== null) {
            moduleEntries.push(entry)
        }
        await yieldFn?.()
    }
    return finishModuleSet(moduleEntries, encoder)
}

/** Whether both lists hold the same entry objects in the same order. */
function sameEntryObjects(a: readonly ShardEntry[], b: readonly ShardEntry[]): boolean {
    if (a.length !== b.length) {
        return false
    }
    for (let index = 0; index < a.length; index++) {
        if (a[index] !== b[index]) {
            return false
        }
    }
    return true
}

/**
 * The unit of shard `index`. A shard whose entries are the previous shard's entry objects, in the same order, is the
 * previous unit: it is taken without being framed or digested. That holds only when the previous body is one this
 * encoder framed (`shardDigestOf`) and the previous unit carries that same digest; a body parsed at boot is not
 * trusted, and the pass encodes it. The new body equals the previous one canonically, because `carryShards` copies the
 * previous body's unknown fields when the shard count is equal, so `put` would have reused the same unit.
 */
function putShard(encoder: Encoder, index: number, shard: Shard, previousShard: Shard | undefined): EncodedUnit {
    const identity = `shard:${index}`
    if (previousShard !== undefined) {
        const trusted = shardDigestOf(previousShard)
        if (trusted !== undefined && encoder.previous?.units.get(identity)?.digest === trusted
            && sameEntryObjects(shard.entries, previousShard.entries)) {
            encoder.parents.set(identity, { type: UNIT_TYPE.shard, body: shard })
            const unit = encoder.sink.reuseAt(identity, UNIT_TYPE.shard)
            if (unit !== null) {
                return unit
            }
        }
    }
    return encoder.putParent(identity, UNIT_TYPE.shard, shard, 'shard')
}

/**
 * The config fields of `db`. With `skipItems` and a previous config to fall back on, a field that cannot be read keeps
 * its saved value (see `configFieldsSkipping`); without one the field fails the pass. While the bot preset list is
 * carried, `botPresetsId` is the first index past the end of the carried list: it names no stored preset, so a later
 * preset switch cannot write the working settings into one, and boot repair appends them as a new preset instead.
 */
function configOf(db: Database, encoder: Encoder, botPresetsCarried: boolean): JsonObject {
    const held = encoder.previous?.objects?.config
    let config: JsonObject
    if (encoder.skipItems && held !== undefined) {
        const { fields, skipped } = configFieldsSkipping(db, held)
        encoder.skippedItems.push(...skipped)
        config = fields
    } else {
        config = configFields(db)
    }
    if (botPresetsCarried) {
        const length = encoder.previous?.objects?.manifest?.fixed.presets.length
        if (length === undefined) {
            throw new CodecInputError('The carried bot presets have no previous manifest to name them.')
        }
        defineOwn(config, 'botPresetsId', length)
    }
    return config
}

/**
 * Whether the stored config root holds a skill library: the `utilityLibrary` field is present and is anything but an
 * empty array. A non-array container counts as present, so a build without the `skill-library` token opens the store
 * read-only and its sweep never deletes the assets it names.
 */
function skillLibraryPresent(config: JsonObject): boolean {
    if (!Object.hasOwn(config, 'utilityLibrary') || config.utilityLibrary === undefined) {
        return false
    }
    return !(Array.isArray(config.utilityLibrary) && config.utilityLibrary.length === 0)
}

/**
 * Whether the stored config root holds MCP servers: the `utilityMcpServers` field is present and is anything but an
 * empty array. A non-array container counts as present, so a build without the `mcp-servers` token opens the store
 * read-only and a `.bin` import it would run can never drop the field.
 */
function mcpServersPresent(config: JsonObject): boolean {
    if (!Object.hasOwn(config, 'utilityMcpServers') || config.utilityMcpServers === undefined) {
        return false
    }
    return !(Array.isArray(config.utilityMcpServers) && config.utilityMcpServers.length === 0)
}

/** The loadouts list, the statics and the character order of the live database as plain JSON, each possibly kept at its last saved value. */
interface FixedFields {
    loadouts: JsonValue[]
    statics: StaticsRead
    characterOrder: JsonValue | undefined
}

/**
 * What the statics step of one pass decided before any read of statics content: the generation sampled first, then the
 * object held under `db.statics` (a single `get` on the db), and whether the memo may stand in for the read. The memo
 * stands in only when the generation is known and unchanged, the container is the same object, and the acknowledged
 * statics unit is the one the memo's value was framed into.
 */
interface StaticsStep {
    options: StaticsOptions
    signal: number | null
    container: unknown
    /** The memo as it was before this pass; the verify compares the fresh digest with it. */
    last: NonNullable<StaticsOptions['memo']['last']> | undefined
    candidate: boolean
}

/** The statics value of one pass and how it was obtained. `reused` means no read happened and `value` is the memo's. */
interface StaticsRead {
    value: JsonValue | undefined
    reused: boolean
    /** The value came from a read of the live data (not the kept value of a fault fallback). */
    live: boolean
    /** Every object of the read, and the container, was tracked by the write hook. */
    tracked: boolean
    /** A read happened, so the verify clock restarts when the unit is put. */
    read: boolean
}

function beginStatics(db: Database, encoder: Encoder): StaticsStep | null {
    const options = encoder.options.statics
    if (options === undefined) {
        return null
    }
    const signal = options.signal()
    const container: unknown = db.statics
    const last = options.memo.last
    const candidate = !options.memo.distrusted && encoder.previous !== null && encoder.previous !== undefined && signal !== null
        && last !== undefined && last.signal === signal && last.container === container
        && encoder.previous.units.get('statics')?.digest === last.digest
    return { options, signal, container, last, candidate }
}

/** The statics of one pass: the memo's value when the step allows it, otherwise a read of the live data as before. */
function readStaticsField(
    db: Database, encoder: Encoder, step: StaticsStep | null, held: ContentBody | undefined, keepOnFault: boolean, forceRead: boolean,
): StaticsRead {
    if (step === null) {
        const value = keepOnFault
            ? readFieldKeeping(() => toPlainJson(db.statics), held, 'value', 'statics', encoder.skippedItems)
            : toPlainJson(db.statics)
        return { value, reused: false, live: true, tracked: false, read: true }
    }
    if (step.candidate && !step.options.verify && !forceRead && step.last !== undefined) {
        return { value: step.last.value, reused: true, live: true, tracked: true, read: false }
    }
    const container = step.container
    const tracked = step.options.tracked
    let allTracked = true
    const read = (): JsonValue | undefined => toPlainJsonVisiting(container, (node) => {
        allTracked = allTracked && tracked(node, false)
    })
    let live = true
    let value: JsonValue | undefined
    if (keepOnFault) {
        value = readFieldKeeping(() => {
            live = false
            const fresh = read()
            live = true
            return fresh
        }, held, 'value', 'statics', encoder.skippedItems)
    } else {
        value = read()
    }
    const topTracked = typeof container !== 'object' || container === null || tracked(container, true)
    return { value, reused: false, live, tracked: allTracked && topTracked, read: true }
}

/**
 * Puts the statics unit and keeps the memo. A reused value takes the acknowledged unit; when the sink cannot hand it
 * out the value is read after all. The memo is recorded only from a live, fully tracked read taken under a known
 * generation, and a read that fell back to the kept value clears it. When the pass asked for a verify and the fresh
 * digest differs from the memo it was compared with, the memo is distrusted and the disagreement reported.
 * Called inside the synchronous stretch of `finishTree` after the sample, with no `await` between them.
 */
function putStatics(db: Database, encoder: Encoder, step: StaticsStep | null, held: ContentBody | undefined, keepOnFault: boolean, fields: StaticsRead): { unit: EncodedUnit, value: JsonValue | undefined } {
    let read = fields
    let unit: EncodedUnit | null = null
    if (read.reused) {
        unit = encoder.sink.reuseAt('statics', UNIT_TYPE.statics)
        if (unit === null) {
            read = readStaticsField(db, encoder, step, held, keepOnFault, true)
        }
    }
    if (unit === null) {
        const body: StaticsBody = read.value === undefined ? { v: 1 } : { v: 1, value: read.value }
        unit = encoder.put('statics', UNIT_TYPE.statics, body)
    }
    if (step !== null && read.read) {
        step.options.onFullRead?.()
        const memo = step.options.memo
        memo.last = step.signal !== null && read.live && read.tracked
            ? { signal: step.signal, container: step.container, digest: unit.digest, value: read.value }
            : undefined
        if (step.candidate && step.options.verify && step.last !== undefined && unit.digest !== step.last.digest) {
            memo.distrusted = true
            step.options.onDisagree()
        }
    }
    return { unit, value: read.value }
}

/**
 * The loadouts of the live database as plain JSON. The list is held whole (an item's position and the config asset list
 * both depend on the whole list): when the list or any item cannot be read, the previous encoding's items are returned
 * and every faulty loadout is reported under its name (else its position). Without those items the first fault is thrown.
 */
function readLoadoutsKeeping(db: Database, previous: PreviousEncoding, skipped: SkippedItem[]): JsonValue[] {
    const items: JsonValue[] = []
    const labels: string[] = []
    const causes: unknown[] = []
    let list: unknown[] = []
    try {
        list = listOrEmpty(db.loadouts, 'loadouts')
    } catch (error) {
        if (!isSkippableFault(error)) {
            throw error
        }
        causes.push(error)
        labels.push(quoted('loadouts'))
    }
    list.forEach((item, index) => {
        try {
            items.push(toPlainJson(item) ?? null)
        } catch (error) {
            if (!isSkippableFault(error)) {
                throw error
            }
            causes.push(error)
            labels.push(quoted(guardedName(item) ?? `loadouts[${index}]`))
        }
    })
    if (causes.length === 0) {
        return items
    }
    const held = previous.objects?.loadouts
    if (held === undefined) {
        throw causes[0]
    }
    skipped.push({ scope: 'loadouts', key: 'loadouts', label: labels.join(', '), saved: true, cause: causes[0] })
    return [...held]
}

/** The draft unit as `finishTree` places it: the Ref the manifest names and, when known, the list the next pass keeps as its base. */
interface ChatDraftsPart {
    ref: Ref
    items: readonly JsonValue[] | undefined
}

/**
 * Puts the draft unit: one whole unit over `db.chatDrafts`, none when the value is absent or an empty list. The entries are
 * written as held, never sorted, deduplicated, capped or checked: a draft fault must not fail a pass. Under `skipItems` a
 * value that cannot be read as plain JSON keeps the last saved set (the previous encoding's list, else its unit carried as it
 * is) and is reported as saved; with neither, nothing was ever saved, the unit is left out and the item is reported unsaved.
 * Without `skipItems` the fault is thrown, as for the loadouts.
 */
function putChatDrafts(db: Database, encoder: Encoder): ChatDraftsPart | undefined {
    const memo = encoder.options.chatDraftsMemo
    let items: JsonValue[]
    try {
        const list = listOrEmpty(db.chatDrafts, 'chatDrafts')
        if (list.length === 0) {
            // Deleted text is not kept alive by the memo.
            if (memo !== undefined) {
                memo.last = undefined
            }
            return undefined
        }
        items = list.map((item) => toPlainJson(item) ?? null)
    } catch (error) {
        if (!encoder.skipItems || !isSkippableFault(error)) {
            throw error
        }
        const held = encoder.previous?.objects?.chatDrafts
        const heldUnit = encoder.previous?.units.get('chatDrafts')
        const skip = (saved: boolean): void => {
            encoder.skippedItems.push({ scope: 'chatDrafts', key: 'chatDrafts', label: quoted('chatDrafts'), saved, cause: error })
        }
        if (held !== undefined) {
            skip(true)
            const kept = encoder.put('chatDrafts', UNIT_TYPE.chatDrafts, chatDraftsBody(held))
            return { ref: refTuple(kept.ref), items: held }
        }
        if (heldUnit !== undefined) {
            skip(true)
            encoder.carried.set('chatDrafts', heldUnit)
            return { ref: refTuple(heldUnit.ref), items: undefined }
        }
        skip(false)
        return undefined
    }
    // The live list is read on every pass, so no mutation needs a signal. The length is compared by itself: `sameJsonValue`
    // counts keys, so a trailing hole would compare equal. The previous unit is taken only with the digest of that equal list;
    // otherwise the unit is framed as without a memo.
    const last = memo?.last
    let unit: EncodedUnit | null = null
    if (last !== undefined && encoder.previous?.units.get('chatDrafts')?.digest === last.digest
        && items.length === last.items.length && sameDraftList(items, last.items)) {
        unit = encoder.sink.reuseAt('chatDrafts', UNIT_TYPE.chatDrafts)
    }
    if (unit === null) {
        unit = encoder.put('chatDrafts', UNIT_TYPE.chatDrafts, chatDraftsBody(items))
        if (memo !== undefined) {
            memo.last = { items, digest: unit.digest }
        }
    }
    return { ref: refTuple(unit.ref), items }
}

/**
 * Whether two plain draft lists are equal. A compare that throws counts as not equal: it can exhaust the stack on a value
 * the canonical writer still handles, and the pass then goes on to `put`, which raises whatever it raises without the memo.
 */
function sameDraftList(items: readonly JsonValue[], last: readonly JsonValue[]): boolean {
    try {
        return sameJsonValue(items, last)
    } catch {
        return false
    }
}

/**
 * One whole field of the live database as plain JSON. A fault of the data keeps the value the previous encoding's body
 * holds under `field`, or leaves the field out when that body holds none (`saved` false); without a body the fault is thrown.
 */
function readFieldKeeping(
    read: () => JsonValue | undefined, held: ContentBody | undefined, field: 'value' | 'characterOrder',
    scope: 'statics' | 'characterOrder', skipped: SkippedItem[],
): JsonValue | undefined {
    try {
        return read()
    } catch (error) {
        if (!isSkippableFault(error) || held === undefined) {
            throw error
        }
        const saved = Object.hasOwn(held, field) && held[field] !== undefined
        skipped.push({ scope, key: scope, label: quoted(scope), saved, cause: error })
        return saved ? held[field] : undefined
    }
}

/**
 * Reads the three fixed fields in the order they are put in. Without `skipItems`, or without an earlier encoding to fall
 * back on, the first fault fails the pass; otherwise each field keeps its last saved value on a fault of its data.
 */
function readFixedFields(db: Database, encoder: Encoder, step: StaticsStep | null): FixedFields {
    const previous = encoder.previous
    if (!encoder.skipItems || previous === null) {
        const loadouts = listOrEmpty(db.loadouts, 'loadouts').map((item) => toPlainJson(item) ?? null)
        const statics = readStaticsField(db, encoder, step, undefined, false, false)
        const characterOrder = toPlainJson(db.characterOrder)
        return { loadouts, statics, characterOrder }
    }
    const loadouts = readLoadoutsKeeping(db, previous, encoder.skippedItems)
    const statics = readStaticsField(db, encoder, step, previous.objects?.statics, true, false)
    const characterOrder = readFieldKeeping(
        () => toPlainJson(db.characterOrder), previous.objects?.order, 'characterOrder', 'characterOrder', encoder.skippedItems,
    )
    return { loadouts, statics, characterOrder }
}

/**
 * Completes the tree from the parts the caller produced: the shards of `entries`,
 * the fixed units and the manifest. `carried` are the previous units this
 * encode kept without encoding them; they are part of the next `previous`.
 */
export function finishTree(
    db: Database, encoder: Encoder, front: FrontParts, moduleSet: ModuleSet, entries: ShardEntry[],
    carried: ReadonlyMap<string, ReusableUnit>,
): EncodedTree {
    const options = encoder.options
    const split = MEASURE ? encoder.split : undefined
    if (MEASURE && split !== undefined) {
        split.section = 'finish'
    }
    const shardsStarted = MEASURE && split !== undefined ? split.now() : 0
    const { presets, presetPlain, taskPresets, plugins, pluginStorage, workspaces, utilityConversations } = front
    const shardCount = shardCountFor(entries.length, encoder.previous?.objects?.manifest?.shardCount)
    const shardBodies = carryShards(encoder.previous?.objects?.shards, groupIntoShards(entries, shardCount), encoder.stableChats)
    const previousShards = encoder.previous?.objects?.shards
    const shards = shardBodies.map((shard, index) => {
        const unit = putShard(encoder, index, shard, previousShards?.length === shardCount ? previousShards[index] : undefined)
        // The unit's digest is the digest of this body's canonical frame, whether it was just framed or taken from the previous unit.
        noteShardDigest(shard, unit.digest)
        return refTuple(unit.ref)
    })
    const fixedStarted = MEASURE && split !== undefined ? split.now() : 0
    if (MEASURE && split !== undefined) {
        split.addMs('splitFinishShardsMs', fixedStarted - shardsStarted)
    }

    // Sample, read, put and record of the statics memo are one synchronous stretch: no `await` may enter it.
    const staticsStep = beginStatics(db, encoder)
    const { loadouts: loadoutItems, statics: staticsRead, characterOrder } = readFixedFields(db, encoder, staticsStep)
    const loadouts = encoder.put('loadouts', UNIT_TYPE.loadouts, { v: 1, items: loadoutItems } satisfies LoadoutsBody)
    const chatDrafts = putChatDrafts(db, encoder)
    const keepStatics = encoder.skipItems && encoder.previous !== null
    const staticsHeld = keepStatics ? encoder.previous?.objects?.statics : undefined
    const { unit: staticsUnit, value: statics } = putStatics(db, encoder, staticsStep, staticsHeld, keepStatics, staticsRead)
    const staticsBody: StaticsBody = statics === undefined ? { v: 1 } : { v: 1, value: statics }
    const orderBody: OrderBody = { v: 1, chars: entries.map(entry => entry.u) }
    if (characterOrder !== undefined) {
        orderBody.characterOrder = characterOrder
    }
    const order = encoder.put('order', UNIT_TYPE.order, orderBody)

    if (MEASURE && split !== undefined) {
        split.addMs('splitFinishFixedMs', split.now() - fixedStarted)
    }
    const configStarted = MEASURE && split !== undefined ? split.now() : 0
    const config = configOf(db, encoder, front.botPresetsCarried)
    const configOwner: ConfigOwner = {
        config,
        presets: presetPlain,
        plugins: plugins.plain,
        pluginStorage: pluginStorage.plain,
        loadouts: loadoutItems,
        statics,
        characterOrder,
    }
    const configUnit = encoder.put('config', UNIT_TYPE.configRoot, { v: 1, f: config } satisfies ConfigBody)
    const configAl = encoder.putAssetList('al:config', options.lists.configAssets(configOwner))
    // A carried preset list or plugin-data value is not in `configOwner`, so the list cannot be exact: it is the overflow body.
    const fixedIl = encoder.putInlayList('il:config', encoder.inlayOwnerCarried ? overflowInlayList() : options.lists.configInlays(configOwner))

    if (MEASURE && split !== undefined) {
        split.addMs('splitFinishConfigMs', split.now() - configStarted)
    }
    const manifestStarted = MEASURE && split !== undefined ? split.now() : 0
    const manifest = carryManifest(encoder.previous?.objects?.manifest, buildManifest({
        chatAlt: encoder.chatAlt,
        chatAltShared: encoder.chatAltShared,
        seq: options.seq,
        createdAt: options.createdAt,
        shardCount,
        shards,
        config: refTuple(configUnit.ref),
        configAl,
        il: fixedIl,
        statics: refTuple(staticsUnit.ref),
        order: refTuple(order.ref),
        loadouts: refTuple(loadouts.ref),
        moduleIndex: refTuple(moduleSet.ref),
        moduleBuckets: moduleSet.buckets ?? undefined,
        presets,
        taskPresets,
        plugins: plugins.refs,
        pluginStorageRefs: pluginStorage.refs,
        workspaces,
        utilityConversations,
        chatDrafts: chatDrafts?.ref,
        skillLibrary: skillLibraryPresent(config),
        mcpServers: mcpServersPresent(config),
    }))
    encoder.parents.set('manifest', { type: UNIT_TYPE.manifest, body: manifest })
    const manifestUnit = encoder.sink.putFresh('manifest', UNIT_TYPE.manifest, manifest, 'manifest')

    const presetBodies = front.botPresetsCarried ? encoder.previous?.objects?.presets : presetPlain
    const units = encoder.sink.units
    const indexUnits = new Map<string, ReusableUnit>([...carried, ...encoder.carried])
    for (const unit of units) {
        indexUnits.set(unit.identity, { key: unit.key, type: unit.type, ref: unit.ref, digest: unit.digest })
    }
    if (MEASURE && split !== undefined) {
        split.addMs('splitFinishManifestMs', split.now() - manifestStarted)
    }
    return {
        manifestKey: manifestUnit.key,
        manifest,
        units,
        index: {
            units: indexUnits,
            entities: encoder.entities,
            objects: {
                manifest, shards: shardBodies, moduleIndex: moduleSet.body, config, statics: { ...staticsBody }, order: { ...orderBody }, loadouts: loadoutItems,
                ...(chatDrafts?.items === undefined ? {} : { chatDrafts: chatDrafts.items }),
                // A carried preset list keeps the bodies of the encoding it was carried from; one that held none holds none.
                ...(presetBodies === undefined ? {} : { presets: presetBodies }),
                ...(encoder.workspaceBases.size === 0 ? {} : { workspaces: encoder.workspaceBases }),
            },
        },
    }
}
