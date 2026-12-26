import type { JsonObject } from '../blockFrame'
import { isStore2Key } from '../store/keyRules'
import { Store2BackendError } from './backend/errors'
import type { Store2Backend } from './backend/types'
import { firstUnresolved } from './codec/altMemory'
import { bodyCountMismatch, checkUnit, type UnitCheck } from './codec/assemble'
import type { ConfigBody, PluginBody } from './codec/bodies'
import { moduleHandles, moduleIndexOfParts } from './codec/modules'
import type { UnitSource } from './codec/types'
import { classifyCommitRead } from './commitKey'
import {
    isAltPoolRef, keyOfRef, readUnit, UNIT_TYPE,
    type ChatAltBody, type ContentBody, type ConversationPage, type Manifest, type ModuleBucket, type ModuleEntry, type ModuleIndex, type ModuleIndexRoot, type PluginBucket, type Ref, type Shard, type ShardEntry, type UnitBody, type UnitType, type WorkspaceRecord,
} from './format'
import type { StoredTree } from './previousOfTree'
import { checkManifestKey, readBatch } from './tree'

/**
 * The byte-keeping tree read of a boot: every unit of a stored tree that a load needs, read once, checked by the
 * codec's own unit check, and kept as framed bytes so `previousOfTree` can register digests and the first save finds
 * every untouched unit unchanged. A unit is judged by what its role allows:
 *   fixed units (manifest, shards, config, lists of the config, statics, order, loadouts, module index and its units,
 *   presets, plugins, plugin-storage buckets and values, workspace records and their files) cannot be replaced by an empty value, so one that is missing
 *   or damaged makes the read `structure`;
 *   leaves (an entity's core, lore, scripts, lists, chat cores and chat chunks, and a task preset) are `flagged`, and the tree still
 *   reads `ok`;
 *   a conversation's record and turn chunks are `kept`: the tree reads `ok`, the unit is listed in `kept` and no question is asked,
 *   and the conversation is held as a placeholder (its page, a parent, is fixed);
 *   the draft unit is `dropped`: the tree still reads `ok`, the unit is listed in `dropped` and no question is asked;
 *   any unit a newer build wrote makes the read `too-new`, which wins over every other finding of the same read;
 *   a backend failure makes the read `unreadable` and is never read as damage or absence.
 * A flagged unit's bytes are withheld from the source, so the unit is registered without a digest and is rewritten by
 * the first pass. A read that is about to report `structure`, `too-new` or a flagged leaf first reads the commit key
 * again: a `current` that is no longer this tree's manifest is `moved`, because a peer commit or a collection pass
 * between the reads is not damage.
 */

export type CharacterPart = 'core' | 'lore' | 'scripts' | 'al' | 'il'

/**
 * The unit of a chat a flag names: its core, a message chunk, an alternatives unit that holds records (`alt`), or the
 * memory those records share (`altMemory`: a pool unit, or a record unit that names an item no pool unit holds).
 */
export type ChatPart = 'core' | 'chunk' | 'alt' | 'altMemory'

/** The part a flag on the alternatives unit `ref` names carries; known from the Ref alone, before any body is read. */
export function altPartOf(ref: Ref): 'alt' | 'altMemory' {
    return isAltPoolRef(ref) ? 'altMemory' : 'alt'
}

export type FlaggedLeaf =
    | { kind: 'chat', chaId: string, chatId: string, part: ChatPart, key: string, why: 'missing' | 'damaged' }
    | { kind: 'character-part', chaId: string, part: CharacterPart, key: string, why: 'missing' | 'damaged' }
    /** A task preset's unit; `position` is its place in the manifest's list. Its name is unreadable, so the position names it. */
    | { kind: 'task-preset', position: number, key: string, why: 'missing' | 'damaged' }
    /**
     * A workspace file's unit, named by its workspace's id and the file's path in the record; `wsName` is the record's
     * name for the workspace (its id when the record has none). The record itself is never flagged.
     */
    | { kind: 'workspace-file', wsId: string, wsName?: string, path: string, key: string, why: 'missing' | 'damaged' }

export type TreeBytesRead =
    /** `newerLists` holds the readable lists above this build's version: never flagged, and the profile opens. */
    | { status: 'ok', tree: StoredTree, flagged: readonly FlaggedLeaf[], newerLists: readonly string[], dropped?: readonly DroppedUnit[], kept?: readonly KeptUnit[] }
    /** A manifest, shard or fixed unit is missing or damaged: the recovery screen's route. `tree` is `missing` only when every such unit is absent. */
    | { status: 'structure', manifestKey: string, keys: string[], reason: string, tree: 'missing' | 'damaged' }
    | { status: 'too-new', manifestKey: string, keys: string[], reason: string }
    /** The backend failed: nothing is known about the tree. */
    | { status: 'unreadable', manifestKey: string, cause: Store2BackendError }
    /** The commit key's `current` changed since the tree was named: classify again. */
    | { status: 'moved' }

/**
 * What the residency planner sees: every entry of every shard that checked and the checked fixed bodies it may need,
 * so a decision that depends on the whole tree (a `chaId` held by two entries, a setting in the config) is made once
 * over all of it and never entry by entry.
 */
export interface ResidentPlanInput {
    /** The entries of the shards that checked, in shard order. */
    entries: readonly ShardEntry[]
    /** The config unit's fields; null when that unit did not check. */
    config: JsonObject | null
    /** The plugin units that checked. */
    plugins: readonly PluginBody[]
    /** The module index's entries, in index order; absent when the module index did not check. */
    modules?: readonly ModuleEntry[]
}

export interface TreeBytesOptions {
    /**
     * Which entries are read, by `u`; absent reads every entry. An entry left out has no unit read and no flag. The
     * planner runs once, after the fixed units have been read and checked.
     */
    resident?: (input: ResidentPlanInput) => ReadonlySet<string>
    /**
     * Which modules are read, by handle (`moduleHandles` over the index); `null` or absent reads every module. A module
     * left out has none of its three units read and no flag. It runs with `resident`, once, over the same input.
     */
    residentModules?: (input: ResidentPlanInput) => ReadonlySet<string> | null
    /** Awaited between batches of reads, so a long read hands the thread back. */
    yield?: () => Promise<void>
    /**
     * Framed bytes already read from this manifest's tree (`readTree`'s manifest and units): they are not read again but are
     * checked like any other unit. The caller's map is copied, never changed.
     */
    known?: ReadonlyMap<string, Uint8Array>
}

/** The commit key could not be read again before a finding was acted on: never `moved`, never damage. */
export class CommitKeyRecheckError extends Error {
    constructor(readonly cause: Store2BackendError) {
        super(`The commit key could not be read again: ${cause.message}`)
        this.name = 'CommitKeyRecheckError'
    }
}

/** How many keys one backend call reads. */
const READ_BATCH = 256

type Why = 'missing' | 'damaged'

/** What the role of a unit allows when it is not usable. */
type Role =
    | { kind: 'fixed' }
    | { kind: 'leaf', flag: (key: string, why: Why) => FlaggedLeaf }
    /** Optional data nothing else depends on: a missing or damaged unit is left out and reported, and asks no question. */
    | { kind: 'dropped' }
    /**
     * A saved conversation's record or turn chunk: a missing or damaged unit leaves its bytes out of the source and is
     * reported in `kept`, asks no question, and its conversation is held as a placeholder that carries the stored unit
     * Refs, so the unit is never rewritten from nothing.
     */
    | { kind: 'kept' }

interface Wanted {
    ref: Ref
    type: UnitType
    role: Role
    /** Chat chunks and alternatives units only: the type whose item count the Ref holds, checked against the body. */
    count: UnitType | null
}

/** A unit of the `dropped` role that was missing or damaged: left out of the load, its bytes untouched. */
export interface DroppedUnit {
    key: string
    type: UnitType
    why: 'missing' | 'damaged'
}

/** A unit of the `kept` role that was missing or damaged: its conversation is held as a placeholder, the unit's bytes untouched. */
export interface KeptUnit {
    key: string
    type: UnitType
    why: 'missing' | 'damaged'
}

interface Findings {
    flagged: FlaggedLeaf[]
    dropped: DroppedUnit[]
    kept: KeptUnit[]
    structure: string[]
    structureReason: string
    /** Every structure finding so far is an absent unit. */
    structureAllMissing: boolean
    tooNew: string[]
    tooNewReason: string
    newerLists: string[]
}

type BytesBatch = { status: 'read' } | { status: 'unreadable', cause: Store2BackendError }

/** Frame bytes of an entry that exists but is not binary: shorter than any frame, so the unit check calls it damaged. */
const NOT_BINARY = new Uint8Array(0)

interface ByteReader {
    bytes: Map<string, Uint8Array>
    source: UnitSource
    /** Reads the keys not read yet into `bytes`; an absent key stays out of the map. */
    load(keys: readonly string[]): Promise<BytesBatch>
}

function createByteReader(backend: Store2Backend, yieldBetween: (() => Promise<void>) | undefined, known?: ReadonlyMap<string, Uint8Array>): ByteReader {
    const bytes = new Map<string, Uint8Array>(known)
    const source: UnitSource = { get: key => bytes.get(key) }
    const attempted = new Set<string>(known?.keys())

    async function load(keys: readonly string[]): Promise<BytesBatch> {
        const pending = [...new Set(keys)].filter(key => !attempted.has(key) && isStore2Key(key))
        for (let offset = 0; offset < pending.length; offset += READ_BATCH) {
            if (offset > 0) {
                await yieldBetween?.()
            }
            let batch = pending.slice(offset, offset + READ_BATCH)
            while (batch.length > 0) {
                const read = await readBatch(backend, batch)
                if (read.status === 'unreadable') {
                    return read
                }
                if (read.status === 'not-binary') {
                    // The rest of the batch is read again without the entry that could not be read as bytes.
                    bytes.set(read.key, NOT_BINARY)
                    batch = batch.filter(key => key !== read.key)
                    continue
                }
                for (const [key, value] of read.units) {
                    if (value !== null) {
                        bytes.set(key, value)
                    }
                }
                break
            }
        }
        pending.forEach(key => attempted.add(key))
        return { status: 'read' }
    }

    return { bytes, source, load }
}

function newFindings(): Findings {
    return { flagged: [], dropped: [], kept: [], structure: [], structureReason: '', structureAllMissing: true, tooNew: [], tooNewReason: '', newerLists: [] }
}

/**
 * The one check of `wanted` that a boot read and an entity load share, so the two cannot disagree on what damaged
 * means: each unit goes through the codec's unit check and is filed under the finding its role gives it (a flagged
 * unit's bytes leave the map), and a chat chunk whose body holds a different message count than its Ref says is as
 * damaged as one that fails its checksum. Answers the bodies of the units that checked.
 */
function checkWanted(wanted: readonly Wanted[], reader: ByteReader, findings: Findings): Map<string, unknown> {
    const bodies = new Map<string, unknown>()
    for (const item of wanted) {
        const key = keyOfRef(item.ref)
        const checked = isStore2Key(key)
            ? checkUnit(reader.source, item.ref, item.type)
            : { status: 'damaged', reason: `${key} is not a store2 unit key.`, byRef: true } satisfies UnitCheck
        record(findings, item, key, checked, reader.bytes)
        if (checked.status === 'ok') {
            bodies.set(key, checked.body)
        }
    }
    return bodies
}

/** The second half of `checkWanted`, run once the bodies are known: a chunk or alternatives unit of the wrong item count is damaged. */
function checkChunkCounts(wanted: readonly Wanted[], bodies: Map<string, unknown>, reader: ByteReader, findings: Findings): void {
    for (const item of wanted) {
        const key = keyOfRef(item.ref)
        const body = bodies.get(key)
        if (item.count !== null && body !== undefined && bodyCountMismatch(item.count, body as UnitBody, item.ref)) {
            record(findings, item, key, { status: 'damaged', reason: 'The unit holds a different number of items than its Ref says.', byRef: false }, reader.bytes)
            bodies.delete(key)
        }
    }
}

/**
 * Flags, per chat, the first record unit that names a memory item no pool unit holds (part `altMemory`, `why: 'missing'`),
 * which happens when a pool Ref is gone from the entry. The record unit's bytes stay in the source: its records are read,
 * without that memory. A chat whose pool unit did not check is already flagged and is skipped.
 */
function checkAltMemory(entries: readonly ShardEntry[], bodies: ReadonlyMap<string, unknown>, findings: Findings): void {
    for (const entry of entries) {
        for (const chat of entry.chats) {
            const refs = chat.alt ?? []
            if (refs.length === 0 || refs.some(ref => isAltPoolRef(ref) && !bodies.has(keyOfRef(ref)))) {
                continue
            }
            const held = refs.flatMap((ref) => {
                const key = keyOfRef(ref)
                const body = bodies.get(key) as ChatAltBody | undefined
                return body === undefined ? [] : [{ key, body }]
            })
            const index = firstUnresolved(held.map(unit => unit.body))
            if (index >= 0) {
                findings.flagged.push({ kind: 'chat', chaId: entry.chaId, chatId: chat.cid, part: 'altMemory', key: held[index].key, why: 'missing' })
            }
        }
    }
}

export async function readTreeBytes(backend: Store2Backend, manifestKey: string, options: TreeBytesOptions = {}): Promise<TreeBytesRead> {
    const refused = checkManifestKey(manifestKey)
    if (refused !== null) {
        return { status: 'structure', manifestKey, keys: [manifestKey], reason: refused.status === 'damaged' ? refused.reason : `${manifestKey} is not a manifest key.`, tree: 'damaged' }
    }
    const reader = createByteReader(backend, options.yield, options.known)
    const { bytes, source, load } = reader

    const manifestLoad = await load([manifestKey])
    if (manifestLoad.status === 'unreadable') {
        return { status: 'unreadable', manifestKey, cause: manifestLoad.cause }
    }
    const manifestBytes = bytes.get(manifestKey)
    if (manifestBytes === undefined) {
        return recheck(backend, manifestKey, { status: 'structure', manifestKey, keys: [manifestKey], reason: `${manifestKey} is missing.`, tree: 'missing' })
    }
    const manifestUnit = readUnit(manifestBytes, UNIT_TYPE.manifest)
    if (manifestUnit.status === 'too-new' || manifestUnit.status === 'unreadable') {
        return recheck(backend, manifestKey, { status: 'too-new', manifestKey, keys: [manifestKey], reason: manifestUnit.reason })
    }
    if (manifestUnit.status === 'damaged') {
        return recheck(backend, manifestKey, { status: 'structure', manifestKey, keys: [manifestKey], reason: manifestUnit.reason, tree: 'damaged' })
    }
    const manifest = manifestUnit.value.body as Manifest

    const findings = newFindings()
    const fixed: Role = { kind: 'fixed' }
    const dropped: Role = { kind: 'dropped' }

    /** Reads and checks `wanted`; answers the bodies of the units whose body a later step needs. */
    async function readAndCheck(wanted: readonly Wanted[]): Promise<{ status: 'checked', bodies: Map<string, unknown> } | { status: 'unreadable', cause: Store2BackendError }> {
        const loaded = await load(wanted.map(item => keyOfRef(item.ref)))
        if (loaded.status === 'unreadable') {
            return loaded
        }
        return { status: 'checked', bodies: checkWanted(wanted, reader, findings) }
    }

    const fixedUnits: Wanted[] = [
        { ref: manifest.fixed.config, type: UNIT_TYPE.configRoot, role: fixed, count: null },
        { ref: manifest.fixed.configAl, type: UNIT_TYPE.assetList, role: fixed, count: null },
        { ref: manifest.fixed.il, type: UNIT_TYPE.inlayList, role: fixed, count: null },
        { ref: manifest.fixed.statics, type: UNIT_TYPE.statics, role: fixed, count: null },
        { ref: manifest.fixed.order, type: UNIT_TYPE.order, role: fixed, count: null },
        { ref: manifest.fixed.loadouts, type: UNIT_TYPE.loadouts, role: fixed, count: null },
        // Present only when the store holds a draft or a hint flag. Unsent edits are never a reason to refuse the profile: a
        // missing or damaged unit is left out and the boot goes on without drafts, its bytes untouched under their key.
        ...(manifest.fixed.chatDrafts === undefined ? [] : [{ ref: manifest.fixed.chatDrafts, type: UNIT_TYPE.chatDrafts, role: dropped, count: null } satisfies Wanted]),
        { ref: manifest.fixed.moduleIndex, type: UNIT_TYPE.moduleIndex, role: fixed, count: null },
        ...(manifest.fixed.moduleBuckets ?? []).map((ref): Wanted => ({ ref, type: UNIT_TYPE.moduleBucket, role: fixed, count: null })),
        ...manifest.fixed.presets.map((ref): Wanted => ({ ref, type: UNIT_TYPE.preset, role: fixed, count: null })),
        // A task preset is a leaf: a damaged one is dropped and named at open, not a reason to refuse the profile.
        ...(manifest.fixed.taskPresets ?? []).map((ref, position): Wanted => ({
            ref, type: UNIT_TYPE.taskPreset, count: null,
            role: { kind: 'leaf', flag: (key, why): FlaggedLeaf => ({ kind: 'task-preset', position, key, why }) },
        })),
        // A workspace record is a parent: absent or damaged, the tree is `structure`, as for a plugin-storage bucket.
        ...(manifest.fixed.workspaces ?? []).map((ref): Wanted => ({ ref, type: UNIT_TYPE.workspace, role: fixed, count: null })),
        // A conversation page is a parent: absent or damaged, the tree is `structure`. Its records and chunks are `kept`.
        ...(manifest.fixed.utilityConversations ?? []).map((ref): Wanted => ({ ref, type: UNIT_TYPE.utilityConversationPage, role: fixed, count: null })),
        ...manifest.fixed.plugins.map((ref): Wanted => ({ ref, type: UNIT_TYPE.plugin, role: fixed, count: null })),
        ...manifest.fixed.pluginStorage.refs.map((ref): Wanted => ({ ref, type: UNIT_TYPE.pluginStorageBucket, role: fixed, count: null })),
        ...manifest.shards.map((ref): Wanted => ({ ref, type: UNIT_TYPE.shard, role: fixed, count: null })),
    ]
    const first = await readAndCheck(fixedUnits)
    if (first.status === 'unreadable') {
        return { status: 'unreadable', manifestKey, cause: first.cause }
    }
    // A draft unit whose body does not hold the list the assembly reads is as damaged as one that fails its checksum.
    if (manifest.fixed.chatDrafts !== undefined) {
        const draftsKey = keyOfRef(manifest.fixed.chatDrafts)
        const draftsBody = first.bodies.get(draftsKey) as ContentBody | undefined
        if (draftsBody !== undefined && !Array.isArray(draftsBody.chats)) {
            findings.dropped.push({ key: draftsKey, type: UNIT_TYPE.chatDrafts, why: 'damaged' })
            bytes.delete(draftsKey)
        }
    }

    // The units the bodies of the first group name. A parent that did not check names nothing here: its own finding stands.
    const second: Wanted[] = []
    const root = first.bodies.get(keyOfRef(manifest.fixed.moduleIndex)) as ModuleIndexRoot | undefined
    let moduleIndex: ModuleIndex | undefined
    if (root !== undefined) {
        try {
            const buckets = manifest.fixed.moduleBuckets?.map(ref => first.bodies.get(keyOfRef(ref)) as ModuleBucket | undefined)
            if (buckets?.some(bucket => bucket === undefined) !== true) {
                moduleIndex = moduleIndexOfParts(root, buckets as ModuleBucket[] | undefined)
            }
        } catch (error) {
            findings.structure.push(keyOfRef(manifest.fixed.moduleIndex))
            findings.structureReason ||= error instanceof Error ? error.message : 'The module index is damaged.'
            findings.structureAllMissing = false
        }
    }
    for (const ref of manifest.fixed.pluginStorage.refs) {
        const bucket = first.bodies.get(keyOfRef(ref)) as PluginBucket | undefined
        for (const entry of bucket?.entries ?? []) {
            second.push({ ref: entry.ref, type: UNIT_TYPE.pluginStorageValue, role: fixed, count: null })
        }
    }
    // The files a workspace record names; a record that did not check names none, and its own finding stands. A file is a
    // leaf: a damaged one is flagged, and the open leaves it without text.
    for (const ref of manifest.fixed.workspaces ?? []) {
        const record = first.bodies.get(keyOfRef(ref)) as WorkspaceRecord | undefined
        const wsId = String(record?.ws.id)
        const wsName = typeof record?.ws.name === 'string' && record.ws.name.trim() !== '' ? record.ws.name : wsId
        for (const file of record?.files ?? []) {
            second.push({
                ref: file.ref, type: UNIT_TYPE.workspaceFile, count: null,
                role: { kind: 'leaf', flag: (key, why): FlaggedLeaf => ({ kind: 'workspace-file', wsId, wsName, path: file.path, key, why }) },
            })
        }
    }
    // The records and chunks a conversation page names; a page that did not check names none, and its own finding stands.
    const keptRole: Role = { kind: 'kept' }
    for (const ref of manifest.fixed.utilityConversations ?? []) {
        const page = first.bodies.get(keyOfRef(ref)) as ConversationPage | undefined
        for (const entry of page?.conversations ?? []) {
            second.push({ ref: entry.record, type: UNIT_TYPE.utilityConversationRecord, role: keptRole, count: null })
            for (const chunk of entry.chunks) {
                second.push({ ref: chunk, type: UNIT_TYPE.utilityTurnChunk, role: keptRole, count: UNIT_TYPE.utilityTurnChunk })
            }
        }
    }
    const shards = manifest.shards.map(ref => first.bodies.get(keyOfRef(ref)) as Shard | undefined)
    let resident: ReadonlySet<string> | null = null
    let residentModules: ReadonlySet<string> | null = null
    if (options.resident !== undefined || options.residentModules !== undefined) {
        const config = first.bodies.get(keyOfRef(manifest.fixed.config)) as ConfigBody | undefined
        const input: ResidentPlanInput = {
            entries: shards.flatMap(shard => shard?.entries ?? []),
            config: config === undefined ? null : config.f,
            plugins: manifest.fixed.plugins.flatMap((ref) => {
                const body = first.bodies.get(keyOfRef(ref)) as PluginBody | undefined
                return body === undefined ? [] : [body]
            }),
            ...(moduleIndex === undefined ? {} : { modules: moduleIndex.entries }),
        }
        resident = options.resident?.(input) ?? null
        residentModules = options.residentModules?.(input) ?? null
    }
    // The module units are named only now: a module the planner left out has no unit read, so no finding is made for it.
    const moduleEntries = moduleIndex?.entries ?? []
    const moduleHandleList = moduleHandles(moduleEntries)
    for (const [position, entry] of moduleEntries.entries()) {
        if (residentModules !== null && !residentModules.has(moduleHandleList[position])) {
            continue
        }
        second.push({ ref: entry.unit, type: UNIT_TYPE.module, role: fixed, count: null })
        second.push({ ref: entry.al, type: UNIT_TYPE.assetList, role: fixed, count: null })
        if (entry.il !== null) {
            second.push({ ref: entry.il, type: UNIT_TYPE.inlayList, role: fixed, count: null })
        }
    }
    const residentEntries = shards.flatMap(shard => shard?.entries ?? []).filter(entry => resident === null || resident.has(entry.u))
    for (const entry of residentEntries) {
        // One at a time: a chat count in the tens of thousands overflows the stack when spread into one call.
        for (const leaf of leavesOf(entry)) {
            second.push(leaf)
        }
    }
    const rest = await readAndCheck(second)
    if (rest.status === 'unreadable') {
        return { status: 'unreadable', manifestKey, cause: rest.cause }
    }
    checkChunkCounts(second, rest.bodies, reader, findings)
    checkAltMemory(residentEntries, rest.bodies, findings)

    if (findings.tooNew.length > 0) {
        return recheck(backend, manifestKey, { status: 'too-new', manifestKey, keys: findings.tooNew, reason: findings.tooNewReason })
    }
    if (findings.structure.length > 0) {
        return recheck(backend, manifestKey, {
            status: 'structure', manifestKey, keys: findings.structure, reason: findings.structureReason,
            tree: findings.structureAllMissing ? 'missing' : 'damaged',
        })
    }
    const ok: TreeBytesRead = {
        status: 'ok',
        tree: { manifestKey, manifest, source },
        flagged: findings.flagged,
        newerLists: findings.newerLists,
        ...(findings.dropped.length > 0 ? { dropped: findings.dropped } : {}),
        ...(findings.kept.length > 0 ? { kept: findings.kept } : {}),
    }
    return findings.flagged.length > 0 || findings.dropped.length > 0 || findings.kept.length > 0 ? recheck(backend, manifestKey, ok) : ok
}

export type EntityBytesRead =
    /**
     * Every unit of the entity checked, except that an alternatives unit may be absent or damaged: `source` holds the
     * bytes of the units that checked, `bytes` is their total length, and `droppedAlt` lists the alternatives units left out
     * (part `alt` or `altMemory`) and the record units whose memory could not be resolved (part `altMemory`; their bytes stay).
     */
    | { status: 'ok', source: UnitSource, bytes: number, droppedAlt: readonly FlaggedLeaf[] }
    /** A unit other than an alternatives unit is absent or damaged (a flag of the boot read, whatever its role). */
    | { status: 'damaged', flagged: readonly FlaggedLeaf[], reason: string }
    /** Alternatives units were to be dropped, but the commit key no longer names the tree the entry came from: nothing is read as damage. */
    | { status: 'moved' }
    | { status: 'too-new', keys: string[], reason: string }
    /** The backend failed: nothing is known about the entity. */
    | { status: 'unreadable', cause: Store2BackendError }

/**
 * Reads the units of one entity for a load. It judges them as the boot read judges the leaves of a resident entity
 * (the same check and the same flags), but an entity that is opened as a whole cannot go on without a part: any
 * absent or damaged unit makes the read `damaged`, with no fallback and no partial result. The one exception is an
 * alternatives unit, or the memory it shares: the conversation opens without it, which `droppedAlt` reports. `manifestKey` is the manifest of the
 * encoding the entry came from; with it, a read that drops alternatives first confirms that the commit key still names
 * that manifest, because a moved key is a peer commit or a collection pass, not damage.
 */
export async function readEntityBytes(
    backend: Store2Backend, entry: ShardEntry, options: { yield?: () => Promise<void>, manifestKey?: string } = {},
): Promise<EntityBytesRead> {
    const reader = createByteReader(backend, options.yield)
    const wanted = leavesOf(entry)
    const loaded = await reader.load(wanted.map(item => keyOfRef(item.ref)))
    if (loaded.status === 'unreadable') {
        return { status: 'unreadable', cause: loaded.cause }
    }
    const findings = newFindings()
    const bodies = checkWanted(wanted, reader, findings)
    checkChunkCounts(wanted, bodies, reader, findings)
    checkAltMemory([entry], bodies, findings)
    if (findings.tooNew.length > 0) {
        return { status: 'too-new', keys: findings.tooNew, reason: findings.tooNewReason }
    }
    const droppedAlt = findings.flagged.filter(leaf => leaf.kind === 'chat' && (leaf.part === 'alt' || leaf.part === 'altMemory'))
    if (findings.flagged.length > droppedAlt.length) {
        const first = findings.flagged.find(leaf => !droppedAlt.includes(leaf)) ?? findings.flagged[0]
        return { status: 'damaged', flagged: findings.flagged, reason: first.why === 'missing' ? `${first.key} is missing.` : `${first.key} is damaged.` }
    }
    if (droppedAlt.length > 0 && options.manifestKey !== undefined && !await commitNames(backend, options.manifestKey)) {
        return { status: 'moved' }
    }
    let total = 0
    for (const unit of reader.bytes.values()) {
        total += unit.length
    }
    return { status: 'ok', source: reader.source, bytes: total, droppedAlt }
}

export type ModuleBytesRead =
    /** The module unit checked; `source` holds its bytes and those of the lists that checked (not an absent, damaged or newer-version list), and `bytes` is their total length. */
    | { status: 'ok', source: UnitSource, bytes: number }
    /** The module unit is absent or damaged. */
    | { status: 'damaged', reason: string }
    /** A unit the module names is in a newer frame format (or the module unit is of a newer version): nothing of the module is read. */
    | { status: 'too-new', reason: string }
    /** The backend failed: nothing is known about the module. */
    | { status: 'unreadable', cause: Store2BackendError }

/**
 * Reads the units of one module for a load. The module unit cannot be replaced by an empty value, so one that is absent
 * or damaged makes the read `damaged`, and a module unit in a newer frame format makes it `too-new`. The asset and
 * inlay lists are derived from the module: one that is absent, damaged, or whose version is above this build's (a
 * newer list, as the boot read reports it) does not fail the read; its bytes are withheld from the source, and the
 * load leaves that list without a digest so the next pass derives it again from the body. A list in a newer frame
 * format is `too-new` like the module unit and is never read around.
 */
export async function readModuleBytes(backend: Store2Backend, entry: ModuleEntry, options: { yield?: () => Promise<void> } = {}): Promise<ModuleBytesRead> {
    const reader = createByteReader(backend, options.yield)
    const lists: { ref: Ref, type: UnitType }[] = [{ ref: entry.al, type: UNIT_TYPE.assetList }]
    if (entry.il !== null) {
        lists.push({ ref: entry.il, type: UNIT_TYPE.inlayList })
    }
    const loaded = await reader.load([keyOfRef(entry.unit), ...lists.map(list => keyOfRef(list.ref))])
    if (loaded.status === 'unreadable') {
        return { status: 'unreadable', cause: loaded.cause }
    }
    const unitKey = keyOfRef(entry.unit)
    const unit: UnitCheck = isStore2Key(unitKey)
        ? checkUnit(reader.source, entry.unit, UNIT_TYPE.module)
        : { status: 'damaged', reason: `${unitKey} is not a store2 unit key.`, byRef: true }
    switch (unit.status) {
        case 'ok':
            break
        case 'missing':
            return { status: 'damaged', reason: `${unitKey} is missing.` }
        case 'damaged':
            return { status: 'damaged', reason: `${unitKey}: ${unit.reason}` }
        case 'too-new':
        case 'newer-list':
            return { status: 'too-new', reason: unit.reason }
    }
    for (const list of lists) {
        const key = keyOfRef(list.ref)
        const checked = isStore2Key(key) ? checkUnit(reader.source, list.ref, list.type) : { status: 'missing' } satisfies UnitCheck
        if (checked.status === 'too-new') {
            // A list in a newer frame format is kept as it is: deriving it again would overwrite data this build cannot read.
            return { status: 'too-new', reason: checked.reason }
        }
        if (checked.status !== 'ok') {
            reader.bytes.delete(key)
        }
    }
    let total = 0
    for (const bytes of reader.bytes.values()) {
        total += bytes.length
    }
    return { status: 'ok', source: reader.source, bytes: total }
}

/** The leaf units one entry names, each with the flag its damage raises. */
function leavesOf(entry: ShardEntry): Wanted[] {
    const part = (name: CharacterPart) => (key: string, why: Why): FlaggedLeaf => ({ kind: 'character-part', chaId: entry.chaId, part: name, key, why })
    const wanted: Wanted[] = [
        { ref: entry.core, type: UNIT_TYPE.characterCore, role: { kind: 'leaf', flag: part('core') }, count: null },
    ]
    if (entry.lore !== null) {
        wanted.push({ ref: entry.lore, type: UNIT_TYPE.lore, role: { kind: 'leaf', flag: part('lore') }, count: null })
    }
    if (entry.scripts !== null) {
        wanted.push({ ref: entry.scripts, type: UNIT_TYPE.scripts, role: { kind: 'leaf', flag: part('scripts') }, count: null })
    }
    wanted.push({ ref: entry.al, type: UNIT_TYPE.assetList, role: { kind: 'leaf', flag: part('al') }, count: null })
    if (entry.il !== null) {
        wanted.push({ ref: entry.il, type: UNIT_TYPE.inlayList, role: { kind: 'leaf', flag: part('il') }, count: null })
    }
    for (const chat of entry.chats) {
        const flag = (chatPart: ChatPart) => (key: string, why: Why): FlaggedLeaf => ({ kind: 'chat', chaId: entry.chaId, chatId: chat.cid, part: chatPart, key, why })
        wanted.push({ ref: chat.core, type: UNIT_TYPE.chatCore, role: { kind: 'leaf', flag: flag('core') }, count: null })
        for (const ref of chat.chunks) {
            wanted.push({ ref, type: UNIT_TYPE.chatChunk, role: { kind: 'leaf', flag: flag('chunk') }, count: UNIT_TYPE.chatChunk })
        }
        for (const ref of chat.alt ?? []) {
            wanted.push({ ref, type: UNIT_TYPE.chatAlt, role: { kind: 'leaf', flag: flag(altPartOf(ref)) }, count: UNIT_TYPE.chatAlt })
        }
    }
    return wanted
}

/** Files one unit's check under the finding its role gives it; a flagged unit's bytes leave the source. */
function record(findings: Findings, item: Wanted, key: string, checked: UnitCheck, bytes: Map<string, Uint8Array>): void {
    switch (checked.status) {
        case 'ok':
            return
        case 'newer-list':
            if (!findings.newerLists.includes(key)) {
                findings.newerLists.push(key)
            }
            return
        case 'too-new':
            findings.tooNew.push(key)
            findings.tooNewReason ||= checked.reason
            return
        case 'missing':
        case 'damaged': {
            const why: Why = checked.status
            const reason = checked.status === 'missing' ? `${key} is missing.` : `${key}: ${checked.reason}`
            if (item.role.kind === 'leaf') {
                findings.flagged.push(item.role.flag(key, why))
                bytes.delete(key)
            } else if (item.role.kind === 'dropped') {
                findings.dropped.push({ key, type: item.type, why })
                bytes.delete(key)
            } else if (item.role.kind === 'kept') {
                findings.kept.push({ key, type: item.type, why })
                bytes.delete(key)
            } else {
                findings.structure.push(key)
                findings.structureReason ||= reason
                findings.structureAllMissing &&= why === 'missing'
            }
        }
    }
}

/**
 * Acts on a finding only while the commit key still names this tree: a different `current` is `moved`. A failed read
 * throws `CommitKeyRecheckError`, which is neither `moved` nor damage.
 */
async function recheck(backend: Store2Backend, manifestKey: string, finding: TreeBytesRead): Promise<TreeBytesRead> {
    return await commitNames(backend, manifestKey) ? finding : { status: 'moved' }
}

/** Whether the commit key, read again now, still names `manifestKey` as `current`. A failed read throws `CommitKeyRecheckError`. */
async function commitNames(backend: Store2Backend, manifestKey: string): Promise<boolean> {
    let bytes: Uint8Array | null
    try {
        bytes = (await backend.readCommit()).bytes
    } catch (error) {
        if (error instanceof Store2BackendError) {
            throw new CommitKeyRecheckError(error)
        }
        throw error
    }
    const parsed = classifyCommitRead({ bytes })
    return parsed.status === 'parsed' && parsed.value.current?.key === manifestKey
}
