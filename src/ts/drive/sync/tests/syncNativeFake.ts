import { toBase64, KEY_CAP, SyncNativeError, HELD_OWNER, PUT_CHANGED, PUT_INTERNAL, PUT_MISMATCH, PUT_OK, PUT_RETURNED, PUT_UNREADABLE } from '../syncNative'
import type {
    AssetPutResult, AssetReq, BaseReadReply, BeginOver, CheckBeginReply, CheckStepReply, CleanApplyReply, CleanItem, CleanListReply, FlushAnswer, HashResult, HeldSide, HeldSides, InitBeginReply, InitCommitState, JsonValue, LocateReply, NeedItem, ObjFrame, ObjRead, ProbeAnswer, PushOver,
    PruneReply, PullBeginBody, PullCommitting, PullFree, PullItem, PullPre, PullReplacing, PullTarget, PutResult, RecoverReply, SlotsListReply, StageLenReply, StageReadReply, StageReply, SyncNative,
    SweepReply, SyncSessionNative, ViewReply,
} from '../syncNative'
import { pullBeginRefusal, pushBeginRefusal, type BaseRead, type PendingSummary, type PushViewRoot, type PushViewState } from '../baseRecord'
import { classifySlot } from '../syncKeys'
import { id32FromText, id32ToText, isId26, oidOf } from '../objectIds'
import { buildBuckets, type BucketItem } from '../buckets'
import { encodeInlayPlain } from '../inlayPlain'
import { sha256 } from '@noble/hashes/sha2.js'
import { VECTORS_KEY_PREFIX } from '../../rtb/sideStoreConfig'
import type { RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { classifyRoot, encodeRoot, type RootBody } from '../snapshotRoot'
import { tipsOf } from '../tips'
import type { Kdf } from '../../rtb/sealed/kdf'
import type { SyncAnswer, SyncAsk } from '../syncAsk'
import type { SyncDid, SyncResult, SyncStop } from '../syncRun'
import type { SideBackends } from '../../rtb/sideStores'
import type { ForageStoreConfig } from '../../rtb/sideStoreConfig'
import type { MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import type { MemoryBackend } from 'src/ts/storage/store2/backend'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { buildSlotWith, deriveKey } from '../syncKeys'
import type { PushDeps, PushInput, PushResult } from '../syncPush'
import type { PullDeps, PullResult, PullStore } from '../syncPull'
import type { RecoverResult } from '../pullRecovery'
import type { Committer, CommitResult } from 'src/ts/storage/store2/commit'
import { canonicalJson } from 'src/ts/storage/store2/format/canonicalJson'
import type { Manifest, Ref, ShardEntry, UnitType } from 'src/ts/storage/store2/format'

/**
 * A recording fake of the whole native surface of the sync folder (#410 S3b): the slot commands and the key session, over an
 * in-memory folder (packs of objects, roots) and an in-memory base record with its tables. It follows Rust's rules where the
 * page depends on them (`order`, `busy`, `session-gone`, `newer`, a verify-failed snapId never adopted, `pending` durable
 * before the first pack, the table durable before the record names it) and nothing else. A test plants state with the
 * helpers, names crash points with `crashAt`, and reads the call log and the keys the page handed over.
 *
 * Crash points are `before:<command>` and `after:<command>` (for example `after:pushPrepare`): the command either did not run or
 * ran and its effect is durable, and the call then throws `CrashError`, as a killed page would leave it.
 */

/** An answer of `putAssets` naming request `owner`. */
export function owned(owner: number, result: PutResult): AssetPutResult {
    return { owner, status: result.status, oid: result.oid }
}

/** An answer of `putAssets` naming no request: an object an abandoned pack handed back. */
export function held(result: PutResult): AssetPutResult {
    return owned(HELD_OWNER, result)
}

export class CrashError extends Error {
    readonly point: string

    constructor(point: string) {
        super(`crash at ${point}`)
        this.name = 'CrashError'
        this.point = point
    }
}

export interface FakeBase {
    snapId: string
    state: string
    manifestOid: string
    lineage: string[]
    tableGen: number
    tableCheck: string
    /** Absent when the adopted root superseded nothing. */
    supersedes?: string[]
}

/** A replacing entry with the failed writes N20 counted; the count is absent at zero in the record Rust writes. */
export interface FakeReplacing extends PullReplacing {
    failed?: number
}

export interface FakePending {
    kind: 'push' | 'pull'
    snapId: string
    packs: string[]
    choice: JsonValue | null
    tableGen: number | null
    tableCheck: string | null
    baseState: string | null
    /** The members of a pull pending (N14); a push pending holds none of them. */
    target?: PullTarget
    pre?: PullPre
    replacing?: FakeReplacing[]
    committing?: boolean
    landed?: boolean
    /** The side whose write began (N19); null or absent while none did. */
    sideStarted?: string | null
    /** What N16 recorded for the base advance; absent otherwise. */
    lineage?: string[]
    omittedList?: string
    /** A push pending only: what the advance copies into the record. */
    mark?: string
    /** A pull pending only, absent when empty. */
    supersedes?: string[]
}

export interface FakeRecord {
    base: FakeBase | null
    pending: FakePending | null
    verifyFailed: string[]
    /** A dropped pull run left writes unflushed (N5 sets it, N21 clears it); absent for a record that never owed. */
    flushOwed?: boolean
    /** Absent when no side is held. */
    heldSides?: Record<string, HeldSide>
    mark?: string
}

export interface FakeRoot {
    snapId: string
    state: 'ok' | 'damaged' | 'newer'
    plain: Uint8Array | null
}

export interface FakeObject {
    kind: number
    plain: Uint8Array
}

type Phase = 'idle' | 'begun' | 'prepared' | 'published' | 'verified' | 'advanced' | 'repair' | 'failed'

function idBytes(text: string): Uint8Array {
    const out = id32FromText(text)
    if (out === null) {
        throw new Error('Not an oid text')
    }
    return out
}

/** A table's check as Rust names it: the SHA-256 of its bytes as lower-case hex. */
function checkOf(bytes: Uint8Array): string {
    return Array.from(sha256(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}

/** A replacing entry as Rust's summary shows it: `failed` only when it is above zero. */
function summaryEntry(entry: FakeReplacing): FakeReplacing {
    const { failed, ...rest } = entry
    return failed !== undefined && failed > 0 ? { ...rest, failed } : rest
}

const LINEAGE_CAP = 256
const REF_CAP = 1024
const TOKEN_TEXT = /^[A-Za-z0-9_-]{1,128}$/
const SUPERSEDES_CAP = 256
const HELD_CAP = 64

function idList(value: unknown, cap: number): value is string[] {
    return Array.isArray(value) && value.length <= cap && value.every(id => typeof id === 'string' && isId26(id))
}

function sideIdValid(id: string): boolean {
    return id.length > 0 && new TextEncoder().encode(id).length <= REF_CAP
}

function heldEntryValid(id: string, entry: HeldSide): boolean {
    return sideIdValid(id) && TOKEN_TEXT.test(entry.target) && (entry.at === null || TOKEN_TEXT.test(entry.at))
}

function heldValid(held: HeldSides): boolean {
    const entries = Object.entries(held)
    return entries.length <= HELD_CAP && entries.every(([id, entry]) => heldEntryValid(id, entry))
}

/** Rust's `Over::parse` for the values the page's types admit: an id that parses and, for a pull, a phase. */
function overValid(over: BeginOver): boolean {
    return over === 'damaged' || (isId26(over.snapId) && (over.kind === 'push' || ['pending', 'committing', 'landed'].includes(over.phase)))
}

function setHeldSides(record: FakeRecord, held: HeldSides): void {
    if (Object.keys(held).length === 0) {
        delete record.heldSides
    } else {
        record.heldSides = structuredClone(held) as Record<string, HeldSide>
    }
}

/**
 * Rust's `parse_root_body` for the members the preconditions read: `null` for a body it cannot read, `newer` for a later
 * root version.
 */
function rootLinksOf(plain: Uint8Array): { snapId: string, folderId: string, lineage: string[], supersedes: string[], manifestOid: string } | 'newer' | null {
    let value: unknown
    try {
        value = JSON.parse(new TextDecoder().decode(plain))
    } catch {
        return null
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return null
    }
    const top = value as Record<string, unknown>
    if (typeof top.rts === 'number' && top.rts > 1) {
        return 'newer'
    }
    const manifest = top.manifest !== null && typeof top.manifest === 'object' ? (top.manifest as Record<string, unknown>).oid : undefined
    if (top.rts !== 1 || typeof top.snapId !== 'string' || !isId26(top.snapId) || typeof top.folderId !== 'string' || !isId26(top.folderId)
        || !idList(top.lineage, LINEAGE_CAP) || !idList(top.supersedes, SUPERSEDES_CAP) || typeof manifest !== 'string' || !TOKEN_TEXT.test(manifest)) {
        return null
    }
    return { snapId: top.snapId, folderId: top.folderId, lineage: top.lineage, supersedes: top.supersedes, manifestOid: manifest }
}
/** An object a fake Check lists, with its one place, or none when `len` is `null`. */
interface CheckPlace {
    readonly oid: string
    readonly len: number | null
}

/** A Check in hand: what is left to read and what the steps found so far. */
interface FakeCheck {
    readonly places: readonly CheckPlace[]
    next: number
    checked: number
    readonly damaged: string[]
    readonly unchecked: string[]
}

/** The quoted oid texts of a tree object's bytes. */
const QUOTED_OID = /"([0-9a-v]{52})(?=")/g
/** The object kinds whose bytes name other objects: the parent and the bucket. */
const TREE_KINDS: ReadonlySet<number> = new Set([2, 6])
/** The bytes before a parent object's body. */
const PARENT_FRAME = 16
/** Rust's Check step size. */
const CHECK_STEP_BYTES = 64 * 1024 * 1024
/** Rust's `TABLE_READ_CAP`: the largest table `pull_advance` takes. */
const TABLE_READ_CAP = 256 * 1024 * 1024
/** The commands whose success writes the base record, and with it what the session's copy holds of `seen`. */
const RECORD_WRITERS: ReadonlySet<string> = new Set([
    'pushBegin', 'pushPrepare', 'pushAdvance', 'repairEnd', 'pullBegin', 'pullAddReplacing', 'pullDrop', 'pullCommitting',
    'pullUncommit', 'pullLanded', 'pullSideStarted', 'pullItemFailed', 'pullAdvance', 'choiceDrop', 'heldSide',
])
type SeenFiles = Map<string, { firstSeen: number, sightings: number }>
const copySeen = (seen: SeenFiles): SeenFiles => new Map([...seen].map(([key, entry]) => [key, { ...entry }]))
/** What `stage_objects` holds for an oid: the object's kind and plaintext (Rust holds the folder envelope; the page never sees it). */
export interface StagedObject {
    readonly kind: number
    readonly plain: Uint8Array
}

/**
 * N12: this PC's app data folder as the page's store and the native probe see it. A written key or an opened writer creates
 * every folder above it; `finish` refuses a final key outside the writer's folder and onto a folder; `abort` keeps the
 * folders; `remove` never removes a folder and nothing prunes one; a writer's temp hides from the listing; a key under a
 * file cannot be held. Each answer is replayed against Rust's own on a real temp directory (S4a-VEC, `rust.s4a.folderCases`).
 */
export class FolderModel {
    private readonly fileKeys = new Set<string>()
    private readonly folderKeys = new Set<string>()
    private readonly unholdable = new Set<string>()
    private readonly writers = new Map<string, string>()
    /** Power-loss model: files whose data a sync made durable, and entries (files and folders) whose directory entry a sync of their folder made durable. */
    private readonly durableData = new Set<string>()
    private readonly durableEntries = new Set<string>()

    private folderOf(key: string): string {
        const at = key.lastIndexOf('/')
        return at < 0 ? '' : key.slice(0, at)
    }

    /** Whether a proper prefix of the key, cut at a `/`, is a file: nothing can be held under a file. */
    private underAFile(key: string): boolean {
        for (let at = key.indexOf('/'); at >= 0; at = key.indexOf('/', at + 1)) {
            if (this.fileKeys.has(key.slice(0, at))) {
                return true
            }
        }
        return false
    }

    private makeFolders(key: string): boolean {
        const parts = key.split('/')
        parts.pop()
        const made: string[] = []
        let path = ''
        for (const part of parts) {
            path = path === '' ? part : `${path}/${part}`
            if (this.fileKeys.has(path)) {
                return false
            }
            made.push(path)
        }
        for (const folder of made) {
            if (!this.folderKeys.has(folder)) {
                this.events.push(`mkdir:${folder}`)
                this.ghosts.delete(folder)
            }
            this.folderKeys.add(folder)
        }
        return true
    }

    /** A new or rewritten file: its data and, if it is a new name, its entry are not durable yet. */
    private changed(key: string, entry: boolean): void {
        this.durableData.delete(key)
        if (entry) {
            this.durableEntries.delete(key)
        }
    }

    /** Removed entries (files and folders) whose folder was not synced since: a power cut brings them back. */
    private readonly ghosts = new Set<string>()
    /** Every file and folder event in order (`write:`, `finish:`, `remove:`, `mkdir:`, `rmdir:`), for the write-set rows. */
    readonly events: string[] = []

    /** The state now is durable: the start of a power-loss scenario. */
    settle(): void {
        for (const key of this.fileKeys) {
            this.durableData.add(key)
        }
        for (const key of [...this.fileKeys, ...this.folderKeys]) {
            this.durableEntries.add(key)
        }
        this.ghosts.clear()
    }

    /** The files and folders a power cut brings back because their removal was never made durable. */
    revived(): string[] {
        return [...this.ghosts].sort()
    }

    /** A folder is gone once nothing is under it (a vector chat folder after its last record went). */
    pruneEmpty(prefix: string): void {
        for (const folder of [...this.folderKeys]) {
            const held = [...this.fileKeys, ...this.folderKeys].some(key => key.startsWith(`${folder}/`))
            if (folder.startsWith(prefix) && folder !== prefix.slice(0, -1) && !held) {
                this.folderKeys.delete(folder)
                this.durableEntries.delete(folder)
                for (const ghost of [...this.ghosts]) {
                    if (ghost.startsWith(`${folder}/`)) {
                        this.ghosts.delete(ghost)
                    }
                }
                this.ghosts.add(folder)
                this.events.push(`rmdir:${folder}`)
            }
        }
    }

    /** A whole key written; false when the write fails. */
    write(key: string): boolean {
        if (!this.makeFolders(key) || this.folderKeys.has(key)) {
            return false
        }
        this.changed(key, !this.fileKeys.has(key))
        this.fileKeys.add(key)
        this.ghosts.delete(key)
        this.events.push(`write:${key}`)
        return true
    }

    /** A writer opened for `key`: its temp sits in the key's folder. */
    open(key: string): boolean {
        if (!this.makeFolders(key)) {
            return false
        }
        this.writers.set(key, this.folderOf(key))
        return true
    }

    abort(key: string): boolean {
        this.writers.delete(key)
        return true
    }

    finish(key: string, finalKey: string): boolean {
        const folder = this.writers.get(key)
        this.writers.delete(key)
        if (folder === undefined || this.folderOf(finalKey) !== folder || this.folderKeys.has(finalKey)) {
            return false
        }
        this.changed(finalKey, !this.fileKeys.has(finalKey))
        this.fileKeys.add(finalKey)
        this.ghosts.delete(finalKey)
        this.events.push(`finish:${finalKey}`)
        return true
    }

    remove(key: string): boolean {
        if (this.fileKeys.delete(key)) {
            this.ghosts.add(key)
            this.events.push(`remove:${key}`)
        }
        this.changed(key, true)
        return true
    }

    /** Marks a key this host cannot name: the probe answers `cannot-hold` for it (Rust's answer for a path over the host's limit). */
    cannotHold(key: string): void {
        this.unholdable.add(key)
    }

    probe(key: string): ProbeAnswer {
        if (this.unholdable.has(key) || this.underAFile(key)) {
            return 'cannot-hold'
        }
        return this.folderKeys.has(key) ? 'folder' : this.fileKeys.has(key) ? 'file' : 'absent'
    }

    /** The files a listing shows: no folder and no writer temp. */
    listed(): string[] {
        return [...this.fileKeys].sort()
    }

    hasFile(key: string): boolean {
        return this.fileKeys.has(key)
    }

    hasFolder(key: string): boolean {
        return this.folderKeys.has(key)
    }

    /** A folder with nothing in it, made with every folder above it (a created or emptied folder of the vector tree). */
    makeDir(key: string): void {
        this.makeFolders(`${key}/x`)
    }

    /** The vector tree as the flush plan sees it: `derived` and the tree's folders, and the tree's files. */
    treeWorld(): TreeWorld {
        const inTree = (key: string): boolean => key.startsWith(VECTORS_KEY_PREFIX)
        return {
            dirs: [...this.folderKeys].filter(key => key === 'derived' || key === TREE_KEY || inTree(key)).sort(),
            files: [...this.fileKeys].filter(inTree).sort(),
        }
    }

    syncFile(key: string): void {
        this.durableData.add(key)
    }

    /** Every entry now in the folder `key` (`''` is the app data root) is durable. */
    syncDir(key: string): void {
        for (const entry of [...this.fileKeys, ...this.folderKeys]) {
            if (this.folderOf(entry) === key && entry !== '') {
                this.durableEntries.add(entry)
            }
        }
        for (const ghost of [...this.ghosts]) {
            if (this.folderOf(ghost) === key) {
                this.ghosts.delete(ghost)
            }
        }
    }

    /** The files a power cut would take: data not synced, or an entry of its own or of a folder above it not made durable. */
    lost(): string[] {
        return [...this.fileKeys].filter(key => {
            if (!this.durableData.has(key)) {
                return true
            }
            const parts = key.split('/')
            return parts.some((_, i) => !this.durableEntries.has(parts.slice(0, i + 1).join('/')))
        }).sort()
    }
}

/** The one tree an N24 entry may name, without its trailing slash. */
const TREE_KEY = VECTORS_KEY_PREFIX.slice(0, -1)

/** What the flush plan reads of this PC's vector tree: the folders (`derived` and the tree's own) and the tree's files, as keys. */
export interface TreeWorld {
    readonly dirs: readonly string[]
    readonly files: readonly string[]
}

/** `key`'s folders from its parent up to and including the app data root (`''`). */
function ancestorDirs(key: string): string[] {
    const out: string[] = []
    for (let at = key.lastIndexOf('/'); at >= 0; at = key.lastIndexOf('/', at - 1)) {
        out.push(key.slice(0, at))
        if (at === 0) {
            break
        }
    }
    out.push('')
    return out
}

/**
 * Rust's `flush_plan` (pull.rs), one list of steps per entry, `f:<key>` for a file sync and `d:<key>` for a folder sync: a file
 * key, then its folders up to the root; the tree entry (a key that is the vector prefix) its files sorted, its inner folders
 * deepest first, the tree, `derived` and the root; an absent tree `derived` (when there) and the root. Bound to
 * `rust.s4b.flushPlan`, so the fake's power-loss model cannot drift from Rust's.
 */
export function flushPlanOf(entries: readonly string[], world: TreeWorld): string[][] {
    const there = (key: string): boolean => world.dirs.includes(key)
    return entries.map(entry => {
        if (entry !== VECTORS_KEY_PREFIX) {
            return [`f:${entry}`, ...ancestorDirs(entry).map(dir => `d:${dir}`)]
        }
        if (!there(TREE_KEY)) {
            return there('derived') ? ['d:derived', 'd:'] : ['d:']
        }
        const depth = (key: string): number => key.split('/').length
        const inner = world.dirs.filter(dir => dir.startsWith(VECTORS_KEY_PREFIX)).sort((a, b) => depth(b) - depth(a) || (a < b ? -1 : a > b ? 1 : 0))
        return [...[...world.files].sort().map(key => `f:${key}`), ...inner.map(dir => `d:${dir}`), `d:${TREE_KEY}`, 'd:derived', 'd:']
    })
}

/** The codes `failAt` may inject, per command: the codes that command's seam line lists, and the session codes every command can answer. */
const FAILABLE: Readonly<Record<string, readonly string[]>> = {
    locate: ['io'],
    leafHead: ['io'],
    stageObjects: ['io'],
    stageRead: ['io'],
    stageLen: ['io'],
    pullBegin: ['io'],
    pullAddReplacing: ['io', 'internal'],
    pullDrop: ['io'],
    choiceDrop: ['io'],
    heldSide: ['io'],
    pullCommitting: ['io'],
    pullUncommit: ['io'],
    pullLanded: ['io'],
    pullSideStarted: ['io'],
    pullItemFailed: ['io', 'internal'],
    pullAdvance: ['io', 'internal'],
    pullFree: ['io'],
    sweep: ['io', 'newer'],
    cleanList: ['io', 'newer'],
    cleanApply: ['io', 'newer'],
    checkBegin: ['io', 'base-damaged'],
    checkStep: ['io', 'order'],
    pullProbeKeys: ['io', 'bad-request'],
    pullFlush: ['io', 'bad-request'],
    readObjects: ['io'],
}

/** A copy of a scripted reply; a call no test scripted is a fault of the test. */
function scripted<T>(reply: T | null, name: string): T {
    if (reply === null) {
        throw new Error(`No ${name} reply is scripted.`)
    }
    return structuredClone(reply)
}

export class FakeSyncNative implements SyncNative, SyncSessionNative {
    // ---- the folder
    readonly objects = new Map<string, FakeObject>()
    readonly roots = new Map<string, FakeRoot>()
    /** Object oids whose every location fails to open. */
    readonly damaged = new Set<string>()
    /** Oids whose bytes changed since they were hashed: the put answers a mismatch. */
    readonly mismatch = new Set<string>()
    /** Oids whose every location is in the record's `bad` set: `locate` answers them bad-only (N7). */
    readonly bad = new Set<string>()
    /** Asset files Rust can read, by store key. */
    readonly assets = new Map<string, Uint8Array>()
    /** Called at every asset read; a returned array replaces the file's bytes for that read (a source changing under the seal). */
    assetRead: ((key: string) => Uint8Array | undefined) | null = null
    /** The oids of the objects in this device's pending packs, kept across a crash. */
    readonly pendingOids = new Set<string>()
    /** Seal the open pack after this many objects (0: only at a class change or at the prepare). */
    packObjects = 0
    private packClass: number | null = null
    /** Every object put, in order: oid text and kind byte. */
    readonly putLog: { oid: string, kind: number }[] = []
    newerIndex = false
    /** Pack ids whose index does not open. */
    readonly damagedIndexes: string[] = []
    /** The oids each published pack holds; a pack is a folder file, so no restart or record change forgets it. */
    private readonly packOids = new Map<string, Set<string>>()
    private packsPublished = 0
    /** `damagedIndexes` as the run's view read them. */
    private viewDamaged: readonly string[] = []
    // ---- the sweep and the clean-up: scripted replies and their calls, no rule of their own; a sweep without one deletes nothing
    sweepReply: SweepReply = {
        stop: null, retention: { stop: null, deleted: 0, failed: 0 }, packs: { deleted: 0, failed: 0 },
        halves: { deleted: 0, failed: 0 }, temps: { deleted: 0, failed: 0 }, freedBytes: 0, deadBytes: 0,
        waiting: { count: 0, bytes: 0 }, by: null, gaps: [], logged: true,
    }
    cleanListReply: CleanListReply | null = null
    cleanApplyReply: CleanApplyReply | null = null
    /** Every call of those three, in order. */
    readonly cleanCalls: { command: 'sweep' | 'cleanList' | 'cleanApply', token: number, items?: readonly CleanItem[] }[] = []
    // ---- the Check
    /** Oids whose place cannot be read now (a locked file, say): a step leaves them unchecked. */
    readonly unreadable = new Set<string>()
    /** The bytes one `checkStep` may read. */
    checkStepBytes = CHECK_STEP_BYTES
    private check: FakeCheck | null = null
    /** Set by a Check begin that met something newer or a second marker: this session writes nothing more. */
    private checkStopped = false
    /** Stray copies of the marker in the folder's top level. */
    markerCopies = 0
    /** The time, in ms, a view notes a damaged file first. */
    viewNow = 1
    /** Damaged files by `rts:<snapId>` and `rti:<pack>`: the run's view state, the session's record copy and the record on disk. */
    private seen: SeenFiles = new Map()
    private baseSeen: SeenFiles = new Map()
    private savedSeen: SeenFiles = new Map()
    /** Whether this session holds a run view, and whether it counted its sighting. */
    private viewed = false
    private sightingCounted = false
    /** The roots and newer indexes of this session's last view: the begins and the stale stop judge these, not the folder now. */
    private viewRoots: FakeRoot[] = []
    private viewIndexNewer = false
    /** Objects a pack published since the last view brought in: the reads do not locate them before the next view. */
    private readonly unviewed = new Set<string>()
    /** Oids a pack published again since the last view: their old locations stop deciding at the next one. */
    private readonly healed = new Set<string>()
    /** Those of `healed` that did not open: until that view the reads know only the old locations. */
    private readonly staleDamage = new Set<string>()
    /** The record a view or a read made and no write has put on disk: a discarding close takes it. */
    private unsavedRecord: FakeRecord | null = null
    /** Set by a record writer that found nothing to write, so the view state stays unsaved. */
    private wroteNothing = false
    /** What stood in the place of each damaged record a begin replaced, `null` when the fake held no parsed record. */
    readonly asideRecords: (FakeRecord | null)[] = []
    // ---- the device
    record: FakeRecord | null = null
    recordDamaged = false
    recordNewer = false
    readonly tables = new Map<number, Uint8Array>()
    /** Table generations whose bytes fail the recorded check. */
    readonly rottedTables = new Set<number>()
    // ---- the session
    readonly keyCopies: { kId: Uint8Array, kEnc: Uint8Array, folderId: string }[] = []
    readonly keyRefs: { kId: Uint8Array, kEnc: Uint8Array }[] = []
    running = false
    /** Every `sessionClose` call and whether it asked to drop the dirty base record. */
    readonly closes: { discard: boolean }[] = []
    /** Called with the command name at the start of every native call: lets a test observe the page state while a call is in flight. */
    onCall: ((name: string) => void) | null = null
    folderId: string
    private token = 0
    private nextToken = 1
    // ---- the push
    private phase: Phase = 'idle'
    /** The push machine's snapId, the class of the last object it took and the open pack. */
    private pushSnap: string | null = null
    private rank = 0
    private heldPacks: FakeObject[] = []
    private heldOids: string[] = []
    private rootBody: { snapId: string, lineage: string[], supersedes: string[], manifestOid: string } | null = null
    private streamed: { kind: number, oid: Uint8Array, parts: Uint8Array[] } | null = null
    /** Closures whose verify fails: the snapId of the root and nothing else. */
    readonly failVerify = new Set<string>()
    /** Every `pushVerify` call: the pending snapId it ran for and the closure oids it was given. */
    readonly verifiedClosures: { snapId: string, closure: string[] }[] = []
    // ---- recording
    readonly log: string[] = []
    /** Every oid text a `readObjects` asked for. */
    readonly readRequests: string[] = []
    /** The oid count of every `readObjects`, `locate`, `leafHead` and `stageObjects` request, in call order. */
    readonly oidCounts: { command: string, oids: number }[] = []
    // ---- the pull
    /** The stage directories on this PC by snapId, each holding the objects `stageObjects` copied (N8, N9). */
    readonly stageDirs = new Map<string, Map<string, StagedObject>>()
    /** Chunks `stageRead` finds damaged, as `<snapId>:<oidText>:<chunk>`. */
    readonly stageDamaged = new Set<string>()
    /** The plaintext bytes of one stage chunk (Rust's chunk size is the envelope's; a row sets it small). */
    stageChunk = 65_536
    /** What `pullFree` answers; a value the host cannot read is null. */
    freeBytes: PullFree = { appDir: null, stage: null, folder: null }
    /** This PC's app data folder, which `pullProbeKeys` answers from (N12). */
    readonly folders = new FolderModel()
    /** Every sync `pullFlush` made, in order (`f:<key>` / `d:<key>`): a folder once per call. */
    readonly flushLog: string[] = []
    /** Steps (`f:<key>` / `d:<key>`) whose sync fails: the entry is `failed` and so is every later one under that folder. */
    readonly failSyncs = new Set<string>()
    private readonly failures = new Map<string, string>()
    overlapped = false
    private inFlight = 0
    private readonly crashes = new Set<string>()
    // ---- the slots
    readonly slotFiles = new Map<string, Uint8Array>()
    marker: 'absent' | 'ok' | 'newer' | 'damaged' = 'ok'
    initState: InitBeginReply = { state: 'fresh', folderId: null, slotId: null }
    commitState: InitCommitState = 'created'

    constructor(folderId: string) {
        this.folderId = folderId
    }

    crashAt(...points: string[]): void {
        for (const point of points) {
            this.crashes.add(point)
        }
    }

    /** The named command answers `code` and does nothing else. It models no state: only a code its seam line lists is accepted. */
    failAt(command: string, code: string): void {
        if (!(FAILABLE[command] ?? []).includes(code) && code !== 'busy' && code !== 'session-gone') {
            throw new Error(`The seam does not list ${code} for ${command}`)
        }
        this.failures.set(command, code)
    }

    /** The named command answers normally again. */
    healAt(command: string): void {
        this.failures.delete(command)
    }

    // ---- planting

    plantRoot(snapId: string, plain: Uint8Array | null, state: FakeRoot['state'] = 'ok'): void {
        this.roots.set(snapId, { snapId, state, plain })
    }

    plantObject(oid: Uint8Array, kind: number, plain: Uint8Array): void {
        this.objects.set(id32ToText(oid), { kind, plain })
    }

    /** The index of a published pack stops opening: from the next view on, what only such packs hold has no location. */
    damageIndex(pack: string): void {
        this.damagedIndexes.push(pack)
    }

    ensureRecord(): FakeRecord {
        this.record ??= { base: null, pending: null, verifyFailed: [] }
        return this.record
    }

    /** A base whose table file is `table` at generation `gen`, or gone when `table` is null. */
    setBase(snapId: string, state: string, table: Uint8Array | null, gen = 1, lineage: string[] = []): FakeBase {
        const record = this.ensureRecord()
        const base: FakeBase = { snapId, state, manifestOid: 'm'.repeat(52), lineage, tableGen: gen, tableCheck: table === null ? 'none' : checkOf(table) }
        record.base = base
        if (table !== null) {
            this.tables.set(gen, table.slice())
        }
        return base
    }

    /** What the next run sees: sessions and the push machine reset, the folder and the device state kept. */
    restart(): void {
        this.running = false
        this.token = 0
        this.phase = 'idle'
        this.viewed = false
        this.sightingCounted = false
        this.checkStopped = false
        this.resetMachine(null)
        this.crashes.clear()
        this.inFlight = 0
        // A crash loses a record that was never written.
        if (this.unsavedRecord !== null && this.record === this.unsavedRecord) {
            this.record = null
        }
        this.unsavedRecord = null
    }

    // ---- plumbing

    private async call<T>(name: string, run: () => T | Promise<T>, needsToken: number | null = null): Promise<T> {
        this.log.push(name)
        this.onCall?.(name)
        this.inFlight++
        if (this.inFlight > 1) {
            this.overlapped = true
        }
        try {
            await Promise.resolve()
            if (needsToken !== null && (!this.running || needsToken !== this.token)) {
                throw new SyncNativeError('session-gone')
            }
            this.hit(`before:${name}`)
            const injected = this.failures.get(name)
            if (injected !== undefined) {
                throw new SyncNativeError(injected)
            }
            this.wroteNothing = false
            const running = run()
            // Read before any other call can run: every record writer is synchronous.
            const wrote = RECORD_WRITERS.has(name) && !this.wroteNothing
            const result = await running
            if (wrote) {
                this.saveRecord()
            }
            this.hit(`after:${name}`)
            return result
        } finally {
            this.inFlight--
        }
    }

    /** The record copy of the session, view state included, is now the one on disk. */
    private saveRecord(): void {
        this.savedSeen = copySeen(this.baseSeen)
        this.unsavedRecord = null
    }

    private hit(point: string): void {
        if (this.crashes.has(point)) {
            throw new CrashError(point)
        }
    }

    private order(): never {
        throw new SyncNativeError('order')
    }

    private usableRecord(): FakeRecord {
        if (this.recordNewer) {
            throw new SyncNativeError('newer')
        }
        if (this.recordDamaged) {
            throw new SyncNativeError('base-damaged')
        }
        return this.ensureRecord()
    }

    // ---- slots

    slotsList(): Promise<SlotsListReply> {
        return this.call('slotsList', () => {
            const slots = []
            let newerPresent = false
            let damagedPresent = false
            for (const [slotId, bytes] of this.slotFiles) {
                const got = classifySlot(slotId, bytes, bytes.length, this.folderId)
                if (got.class === 'candidate') {
                    slots.push({ slotId, created: Number(got.slot.created), replaces: got.slot.replaces, bytes: toBase64(bytes) })
                } else if (got.class === 'newer') {
                    newerPresent = true
                } else if (got.class === 'damaged') {
                    damagedPresent = true
                }
            }
            slots.sort((a, b) => b.created - a.created)
            return {
                marker: this.marker,
                copies: false,
                folderId: this.marker === 'ok' ? this.folderId : null,
                created: null,
                slots,
                newerPresent,
                damagedPresent,
                tooMany: false,
            }
        })
    }

    initBegin(): Promise<InitBeginReply> {
        return this.call('initBegin', () => this.initState)
    }

    initCommit(slot: Uint8Array, _folderId: string, slotId: string): Promise<{ state: InitCommitState }> {
        return this.call('initCommit', () => {
            if (this.commitState === 'created') {
                this.slotFiles.set(slotId, slot)
            }
            return { state: this.commitState }
        })
    }

    slotPublish(slot: Uint8Array): Promise<{ flushed: boolean }> {
        return this.call('slotPublish', () => {
            this.slotFiles.set(`published-${this.slotFiles.size}`, slot)
            return { flushed: true }
        })
    }

    slotsPrune(keep: string): Promise<PruneReply> {
        return this.call(`slotsPrune:${keep}`, () => ({ deleted: [], sizeChanged: [] }))
    }

    // ---- session

    sessionOpen(kId: Uint8Array, kEnc: Uint8Array, folderId: string): Promise<{ token: number, newlyBound: boolean }> {
        return this.call('sessionOpen', () => {
            if (this.running) {
                throw new SyncNativeError('busy')
            }
            if (folderId !== this.folderId) {
                throw new SyncNativeError('folder-changed')
            }
            this.keyCopies.push({ kId: kId.slice(), kEnc: kEnc.slice(), folderId })
            this.keyRefs.push({ kId, kEnc })
            this.running = true
            this.token = this.nextToken++
            this.phase = 'idle'
            this.viewed = false
            this.sightingCounted = false
            this.checkStopped = false
            this.baseSeen = copySeen(this.savedSeen)
            this.resetMachine(null)
            return { token: this.token, newlyBound: false }
        })
    }

    sessionClose(token: number, discard?: boolean): Promise<void> {
        return this.call('sessionClose', () => {
            this.closes.push({ discard: discard === true })
            if (!this.running || token !== this.token) {
                throw new SyncNativeError('session-gone')
            }
            this.running = false
            this.check = null
            if (discard !== true && !this.checkStopped) {
                this.saveRecord()
            } else if (this.unsavedRecord !== null && this.record === this.unsavedRecord) {
                this.record = null
                this.unsavedRecord = null
            }
        })
    }

    /** Entries of files that are no longer damaged go; only the first view of a session counts a sighting. */
    private noteDamaged(): void {
        if (!this.sightingCounted) {
            this.seen = this.recordDamaged || this.recordNewer ? new Map() : copySeen(this.baseSeen)
        }
        const damaged = [
            ...[...this.roots.values()].filter(root => root.state === 'damaged').map(root => `rts:${root.snapId}`),
            ...this.damagedIndexes.map(pack => `rti:${pack}`),
        ]
        for (const key of [...this.seen.keys()]) {
            if (!damaged.includes(key)) {
                this.seen.delete(key)
            }
        }
        for (const key of damaged) {
            const entry = this.seen.get(key)
            if (entry === undefined) {
                this.seen.set(key, { firstSeen: this.viewNow, sightings: 1 })
            } else if (!this.sightingCounted) {
                entry.sightings++
            }
        }
        this.sightingCounted = true
    }

    /** Takes the run's view of the folder, as `view` and a verify do. */
    private takeView(): void {
        this.noteDamaged()
        this.viewed = true
        this.viewRoots = [...this.roots.values()].map(root => ({ ...root }))
        this.viewIndexNewer = this.newerIndex
        this.viewDamaged = [...this.damagedIndexes]
        this.unviewed.clear()
        for (const text of this.healed) {
            this.bad.delete(text)
        }
        this.healed.clear()
        this.staleDamage.clear()
    }

    /** The view state goes into the record copy, and makes one when there is none; a newer view or record is left alone. */
    private persistView(readFoundDamage = false): void {
        if (this.viewNewer() || this.recordDamaged || this.recordNewer) {
            return
        }
        if (this.record === null && (this.seen.size > 0 || readFoundDamage)) {
            this.unsavedRecord = this.ensureRecord()
        }
        this.baseSeen = copySeen(this.seen)
    }

    private requireView(): void {
        if (!this.viewed) {
            this.order()
        }
    }

    /** The object the run view locates under an oid. */
    private located(text: string): FakeObject | undefined {
        return this.unviewed.has(text) || this.lostToDamage(text) ? undefined : this.objects.get(text)
    }

    /** Whether every pack that holds the oid has an index the view found damaged; an object no pack holds is not lost. */
    private lostToDamage(text: string, damagedIndexes: readonly string[] = this.viewDamaged): boolean {
        let held = false
        for (const [pack, oids] of this.packOids) {
            if (oids.has(text)) {
                if (!damagedIndexes.includes(pack)) {
                    return false
                }
                held = true
            }
        }
        return held
    }

    /** Whether no location of a located object opens; a read that finds it so keeps it in `bad`. */
    private failsToOpen(text: string): boolean {
        if (!this.damaged.has(text) && !this.staleDamage.has(text)) {
            return false
        }
        this.bad.add(text)
        return true
    }

    /** A read that found a damaged location records it, as a view records damaged files. */
    private noteBad(before: number): void {
        if (this.bad.size > before) {
            this.persistView(true)
        }
    }

    view(token: number): Promise<ViewReply> {
        return this.call('view', () => {
            this.takeView()
            this.persistView()
            const seenOf = (key: string): { sightings: number | null, firstSeen: number | null } => ({
                sightings: this.seen.get(key)?.sightings ?? null, firstSeen: this.seen.get(key)?.firstSeen ?? null,
            })
            return {
                roots: [...this.roots.values()].map(root => ({
                    snapId: root.snapId, state: root.state, row: root.state === 'ok' ? null : root.state, size: root.plain?.length ?? 0,
                    plain: root.state === 'ok' ? root.plain : null, ...seenOf(`rts:${root.snapId}`),
                })),
                damagedIndexes: this.damagedIndexes.map(pack => ({ pack, row: 'damaged', ...seenOf(`rti:${pack}`) })),
                newerIndexes: this.newerIndex ? [{ pack: 'p'.repeat(26), row: 'newer', sightings: null, firstSeen: null }] : [],
                shortIndexes: [],
                completePacks: 0,
                objects: this.objects.size,
                blocked: 0,
                newer: this.viewNewer(),
                markerCopies: this.markerCopies,
            }
        }, token)
    }

    readObjects(token: number, oids: readonly Uint8Array[]): Promise<ObjRead[]> {
        return this.call('readObjects', () => {
            this.requireView()
            this.oidCounts.push({ command: 'readObjects', oids: oids.length })
            const before = this.bad.size
            const reads = oids.map((oid): ObjRead => {
                const text = id32ToText(oid)
                this.readRequests.push(text)
                const held = this.located(text)
                if (held === undefined) {
                    return { status: 'missing', oid }
                }
                if (this.failsToOpen(text)) {
                    return { status: 'damaged', oid }
                }
                return { status: 'ok', oid, kind: held.kind, plain: held.plain }
            })
            this.noteBad(before)
            return reads
        }, token)
    }

    need(token: number, items: readonly NeedItem[]): Promise<boolean[]> {
        return this.call('need', () => {
            this.requireView()
            // Only a push pending's packs count, and only in a record Rust can read.
            const pushing = !this.recordNewer && !this.recordDamaged && this.record?.pending?.kind === 'push'
            return items.map(item => {
                const text = id32ToText(item.oid)
                const good = this.located(text) !== undefined && !this.bad.has(text)
                return !(good && (item.inR || (pushing && this.pendingOids.has(text))))
            })
        }, token)
    }

    baseRead(token: number): Promise<BaseReadReply> {
        return this.call('baseRead', () => {
            if (this.recordNewer) {
                throw new SyncNativeError('newer')
            }
            if (this.recordDamaged) {
                return { status: 'damaged', summary: null, table: new Uint8Array(0) }
            }
            if (this.record === null) {
                return { status: 'missing', summary: null, table: new Uint8Array(0) }
            }
            const { base, pending, verifyFailed, flushOwed, heldSides, mark } = this.record
            let table: 'none' | 'ok' | 'missing' | 'damaged' = 'none'
            let bytes = new Uint8Array(0)
            if (base !== null) {
                const held = this.tables.get(base.tableGen)
                if (held === undefined) {
                    table = 'missing'
                } else if (this.rottedTables.has(base.tableGen) || checkOf(held) !== base.tableCheck) {
                    table = 'damaged'
                } else {
                    table = 'ok'
                    bytes = held.slice()
                }
            }
            return {
                status: 'ok',
                summary: {
                    v: 1,
                    folderId: this.folderId,
                    base,
                    pending: pending === null ? null : {
                        kind: pending.kind,
                        snapId: pending.snapId,
                        packs: pending.packs,
                        startedAt: 1,
                        ...(pending.choice === null ? {} : { choice: pending.choice }),
                        ...(pending.tableGen === null ? {} : { tableGen: pending.tableGen }),
                        ...(pending.tableCheck === null ? {} : { tableCheck: pending.tableCheck }),
                        ...(pending.baseState === null ? {} : { baseState: pending.baseState }),
                        ...(pending.mark === undefined ? {} : { mark: pending.mark }),
                        ...(pending.kind === 'pull' ? {
                            target: pending.target, pre: pending.pre, replacing: (pending.replacing ?? []).map(summaryEntry),
                            committing: pending.committing ?? false, landed: pending.landed ?? false, sideStarted: pending.sideStarted ?? false,
                            ...(pending.lineage === undefined ? {} : { lineage: pending.lineage }),
                            ...(pending.omittedList === undefined ? {} : { omittedList: pending.omittedList }),
                            ...(pending.supersedes === undefined ? {} : { supersedes: pending.supersedes }),
                        } : {}),
                    },
                    verifyFailed,
                    ...(flushOwed === undefined ? {} : { flushOwed }),
                    ...(heldSides === undefined ? {} : { heldSides }),
                    ...(mark === undefined ? {} : { mark }),
                    table,
                },
                table: bytes,
            }
        }, token)
    }

    sweep(token: number): Promise<SweepReply> {
        return this.call('sweep', () => {
            this.cleanCalls.push({ command: 'sweep', token })
            return structuredClone(this.sweepReply)
        }, token)
    }

    cleanList(token: number): Promise<CleanListReply> {
        return this.call('cleanList', () => {
            this.cleanCalls.push({ command: 'cleanList', token })
            return scripted(this.cleanListReply, 'clean list')
        }, token)
    }

    cleanApply(token: number, items: readonly CleanItem[]): Promise<CleanApplyReply> {
        return this.call('cleanApply', () => {
            this.cleanCalls.push({ command: 'cleanApply', token, items: structuredClone(items) })
            return scripted(this.cleanApplyReply, 'clean apply')
        }, token)
    }

    /** A look at the folder as it is now: no view is taken and no damaged file is counted. */
    checkBegin(token: number): Promise<CheckBeginReply> {
        return this.call('checkBegin', (): CheckBeginReply => {
            this.check = null
            if (this.checkStopped) {
                throw new SyncNativeError('io')
            }
            const rootNewer = [...this.roots.values()].some(root => root.state === 'newer' || (root.plain !== null && rootLinksOf(root.plain) === 'newer'))
            const stop = this.newerIndex || this.recordNewer || rootNewer ? 'newer' : this.markerCopies > 0 ? 'set-up-twice' : null
            if (stop !== null) {
                this.checkStopped = true
                return { stop, objects: 0, bytes: 0, incomplete: false }
            }
            const before = this.bad.size
            const { live, unknown } = this.walkLive()
            this.noteBad(before)
            const places: CheckPlace[] = []
            for (const [text, held] of this.objects) {
                if ((live.has(text) || this.bad.has(text)) && !this.lostToDamage(text, this.damagedIndexes)) {
                    places.push({ oid: text, len: this.envelopeLen(held.plain.length) })
                }
            }
            const placed = new Set(places.map(place => place.oid))
            for (const text of live) {
                if (!placed.has(text)) {
                    places.push({ oid: text, len: null })
                }
            }
            places.sort((a, b) => Number(a.len !== null) - Number(b.len !== null))
            const first = places.findIndex(place => place.len !== null)
            const next = first === -1 ? places.length : first
            this.check = { places, next, checked: next, damaged: [], unchecked: [] }
            return { stop: null, objects: places.length, bytes: places.reduce((sum, place) => sum + (place.len ?? 0), 0), incomplete: unknown }
        }, token)
    }

    /** Reads the next places up to `checkStepBytes`, at least one. The lists come with the last step. */
    checkStep(token: number): Promise<CheckStepReply> {
        return this.call('checkStep', (): CheckStepReply => {
            const check = this.check
            if (check === null) {
                this.order()
            }
            const before = this.bad.size
            let cleared = false
            let bytes = 0
            const from = check.next
            for (; check.next < check.places.length; check.next++) {
                const { oid, len } = check.places[check.next]
                const size = len ?? 0
                if (check.next > from && bytes + size > this.checkStepBytes) {
                    break
                }
                bytes += size
                if (this.unreadable.has(oid)) {
                    check.unchecked.push(oid)
                    continue
                }
                if (this.failsToOpen(oid)) {
                    check.damaged.push(oid)
                } else {
                    cleared = this.bad.delete(oid) || cleared
                }
                check.checked++
            }
            if (cleared) {
                this.persistView()
            }
            this.noteBad(before)
            const done = check.next >= check.places.length
            if (done) {
                this.check = null
            }
            const sorted = (list: string[]): string[] => done ? [...list].sort() : []
            return {
                done,
                bytes,
                checked: check.checked,
                damaged: sorted(check.damaged),
                missing: sorted(check.places.filter(place => place.len === null).map(place => place.oid)),
                unchecked: sorted(check.unchecked),
            }
        }, token)
    }

    /** What the roots in the folder use: their positions and every quoted oid of the tree objects under them. */
    private walkLive(): { live: Set<string>, unknown: boolean } {
        const live = new Set<string>()
        let unknown = this.damagedIndexes.length > 0
        const queue: string[] = []
        const found = (text: string): void => {
            if (!live.has(text)) {
                live.add(text)
                queue.push(text)
            }
        }
        const good = (text: string): boolean => this.objects.has(text) && !this.lostToDamage(text, this.damagedIndexes) && !this.bad.has(text)
        for (const root of this.roots.values()) {
            if (root.state !== 'ok' || root.plain === null || rootLinksOf(root.plain) === null) {
                unknown = true
                continue
            }
            const body = JSON.parse(new TextDecoder().decode(root.plain)) as Partial<RootBody>
            const named = [body.manifest?.oid, ...(body.assets ?? []), ...(body.inlays ?? []), body.omitted?.list]
            for (const text of named) {
                if (typeof text === 'string') {
                    unknown ||= !good(text)
                    found(text)
                }
            }
            for (const text of Object.values(body.side ?? {})) {
                found(text)
            }
        }
        for (let i = 0; i < queue.length; i++) {
            const held = this.objects.get(queue[i])
            if (held === undefined || !TREE_KINDS.has(held.kind) || this.lostToDamage(queue[i], this.damagedIndexes) || this.failsToOpen(queue[i])) {
                continue
            }
            const text = new TextDecoder().decode(held.kind === 2 ? held.plain.subarray(PARENT_FRAME) : held.plain)
            for (const match of text.matchAll(QUOTED_OID)) {
                found(match[1])
            }
        }
        return { live, unknown }
    }

    recover(token: number): Promise<RecoverReply> {
        return this.call('recover', () => {
            this.stopStale()
            if (this.phase !== 'idle' && this.phase !== 'advanced' && this.phase !== 'failed') {
                this.order()
            }
            const tablesRemoved = this.cleanupTables()
            const stagesRemoved = this.cleanupStages()
            const reply = (action: string, snapId: string | null, packs: number): RecoverReply => ({
                action, snapId, packs, tablesRemoved, tempsRemoved: 0, stagesRemoved,
            })
            const pending = this.record?.pending ?? null
            const record = this.record
            if (record === null || pending === null || pending.kind !== 'push') {
                return reply('none', null, 0)
            }
            if (record.verifyFailed.includes(pending.snapId)) {
                return reply('verify-failed', pending.snapId, pending.packs.length)
            }
            if (!this.viewRoots.some(root => root.snapId === pending.snapId)) {
                return reply('absent', pending.snapId, pending.packs.length)
            }
            this.resetMachine(pending.snapId)
            this.phase = 'published'
            return reply('present', pending.snapId, pending.packs.length)
        }, token)
    }

    // ---- pull (N1-N5, N7-N12)

    /** A newer index, a newer root, or an intact root whose body is a later root version. */
    private viewNewer(): boolean {
        return this.viewIndexNewer || this.viewRoots.some(root => root.state === 'newer'
            || (root.state === 'ok' && root.plain !== null && rootLinksOf(root.plain) === 'newer'))
    }

    /** Rust's `stop_stale`: a session without a run view, then a newer or unparsable record, then a newer view. */
    private stopStale(): void {
        if (!this.viewed) {
            this.order()
        }
        if (this.recordNewer) {
            throw new SyncNativeError('newer')
        }
        if (this.recordDamaged) {
            throw new SyncNativeError('base-damaged')
        }
        if (this.viewNewer()) {
            throw new SyncNativeError('newer')
        }
    }

    /** Over a record there is, the table files neither its base nor its pending names go, counted. */
    private cleanupTables(): number {
        if (this.record === null) {
            return 0
        }
        const kept = [this.record.base?.tableGen, this.record.pending?.tableGen]
        const stale = [...this.tables.keys()].filter(gen => !kept.includes(gen))
        stale.forEach(gen => this.tables.delete(gen))
        return stale.length
    }

    /** N9: the stage directories no pull pending of the record names, counted; the record as it is before the command's own write. */
    private cleanupStages(): number {
        const pending = this.record?.pending ?? null
        const kept = pending !== null && pending.kind === 'pull' ? pending.snapId : null
        let removed = 0
        for (const dir of [...this.stageDirs.keys()]) {
            if (dir !== kept) {
                this.stageDirs.delete(dir)
                removed++
            }
        }
        return removed
    }

    private pullPendingOf(): FakePending & { kind: 'pull' } {
        const pending = this.record?.pending ?? null
        if (pending === null || pending.kind !== 'pull') {
            this.order()
        }
        return pending as FakePending & { kind: 'pull' }
    }

    /** The record as `readBase` would read it, for the classifier the page shares with Rust (T1). */
    private readOfRecord(): BaseRead {
        if (this.record === null) {
            return { kind: 'missing' }
        }
        const { base, pending, verifyFailed, flushOwed, heldSides, mark } = this.record
        const summary: PendingSummary | null = pending === null ? null : {
            kind: pending.kind, snapId: pending.snapId, packs: pending.packs, startedAt: 1, choice: pending.choice,
            tableGen: pending.tableGen, tableCheck: pending.tableCheck, baseState: pending.baseState,
            target: pending.target ?? null, pre: pending.pre ?? null, replacing: (pending.replacing ?? []).map(entry => ({ ...entry, failed: entry.failed ?? 0 })),
            committing: pending.committing ?? false, landed: pending.landed ?? false, sideStarted: pending.sideStarted ?? null,
            lineage: pending.lineage ?? null, omittedList: pending.omittedList ?? null, mark: pending.mark ?? null, supersedes: pending.supersedes ?? [],
        }
        const read = {
            folderId: this.folderId, base: base === null ? null : { ...base, supersedes: base.supersedes ?? [] }, pending: summary, verifyFailed,
            flushOwed: flushOwed === true, heldSides: heldSides ?? {}, mark: mark ?? null,
        }
        return { kind: 'ok', record: read, table: 'none', tableBytes: new Uint8Array(0) }
    }

    /** The record a begin that names `over` classifies: a newer one stops, a damaged one is what `over: 'damaged'` asks for. */
    private readForBegin(): BaseRead {
        if (this.recordNewer) {
            throw new SyncNativeError('newer')
        }
        return this.recordDamaged ? { kind: 'damaged' } : this.readOfRecord()
    }

    /** The damaged record goes to the side and a fresh one takes its place. */
    private replaceDamaged(): FakeRecord {
        this.asideRecords.push(structuredClone(this.record))
        this.baseSeen = new Map()
        this.savedSeen = new Map()
        this.record = { base: null, pending: null, verifyFailed: [] }
        this.recordDamaged = false
        this.pendingOids.clear()
        return this.record
    }

    pullBegin(token: number, body: PullBeginBody): Promise<{ packs: number }> {
        return this.call('pullBegin', () => {
            const { over, held } = body
            if (!isId26(body.snapId) || (over !== undefined && !overValid(over)) || (held !== undefined && !heldValid(held))) {
                throw new SyncNativeError('bad-request')
            }
            if (over === undefined) {
                this.stopStale()
            } else if (!this.viewed) {
                this.order()
            }
            const refusal = pullBeginRefusal(
                over === undefined ? this.readOfRecord() : this.readForBegin(), { newer: this.viewNewer(), rootIds: new Set(this.viewRoots.map(root => root.snapId)) }, over,
            )
            if (refusal !== null) {
                throw new SyncNativeError(refusal)
            }
            let record: FakeRecord
            if (over === 'damaged') {
                record = this.replaceDamaged()
            } else {
                this.cleanupStages()
                record = this.ensureRecord()
            }
            const prior = record.pending
            const carried = prior?.packs ?? []
            const handedMark = prior?.kind === 'push' && prior.choice !== null ? prior.mark : undefined
            if (prior?.kind === 'pull') {
                record.flushOwed = true
            }
            record.pending = {
                kind: 'pull', snapId: body.snapId, packs: [...carried], choice: structuredClone(body.choice ?? null), tableGen: null, tableCheck: null,
                baseState: null, target: structuredClone(body.target), pre: structuredClone(body.pre), replacing: [], committing: false, landed: false,
                sideStarted: null,
            }
            if (record.mark === undefined && handedMark !== undefined) {
                record.mark = handedMark
            }
            if (held !== undefined) {
                setHeldSides(record, held)
            }
            if (over !== undefined && over !== 'damaged' && over.kind === 'pull' && over.snapId !== body.snapId) {
                this.stageDirs.delete(over.snapId)
            }
            this.check = null
            return { packs: carried.length }
        }, token)
    }

    pullAddReplacing(token: number, entry: PullReplacing): Promise<void> {
        return this.call('pullAddReplacing', () => {
            this.stopStale()
            const pending = this.pullPendingOf()
            const list = pending.replacing ?? []
            const held = list.find(item => item.kind === entry.kind && item.ref === entry.ref)
            if (held === undefined) {
                pending.replacing = [...list, { ...entry }]
            } else if (held.preOid !== entry.preOid || held.targetOid !== entry.targetOid) {
                throw new SyncNativeError('internal')
            } else {
                this.wroteNothing = true
            }
        }, token)
    }

    pullDrop(token: number): Promise<void> {
        return this.call('pullDrop', () => {
            this.stopStale()
            const pending = this.pullPendingOf()
            if (pending.committing === true) {
                this.order()
            }
            const record = this.ensureRecord()
            record.pending = null
            record.flushOwed = true
            // No pending pack is left, so none of their objects counts as present.
            this.pendingOids.clear()
            this.stageDirs.delete(pending.snapId)
        }, token)
    }

    /** The pull pending the N16-N21 edits act on: a record that stops comes first, then no pull pending is `order`. */
    private pullEdit(): FakePending & { kind: 'pull' } {
        this.stopStale()
        return this.pullPendingOf()
    }

    /** N16: `committing` and the three members the advance adopts; a body Rust would refuse is `bad-request` before the record is looked at. */
    pullCommitting(token: number, body: PullCommitting): Promise<void> {
        return this.call('pullCommitting', () => {
            if (!TOKEN_TEXT.test(body.baseState) || body.lineage.length > LINEAGE_CAP || !body.lineage.every(isId26)
                || (body.supersedes !== undefined && !idList(body.supersedes, SUPERSEDES_CAP))
                || (body.omittedList !== null && !TOKEN_TEXT.test(body.omittedList))) {
                throw new SyncNativeError('bad-request')
            }
            const pending = this.pullEdit()
            if (pending.committing === true || pending.landed === true) {
                this.order()
            }
            pending.committing = true
            pending.baseState = body.baseState
            pending.lineage = [...body.lineage]
            if (body.omittedList === null) {
                delete pending.omittedList
            } else {
                pending.omittedList = body.omittedList
            }
            if (body.supersedes === undefined || body.supersedes.length === 0) {
                delete pending.supersedes
            } else {
                pending.supersedes = [...body.supersedes]
            }
        }, token)
    }

    /** N17: a commit that did not happen is undone and the members N16 wrote are cleared. */
    pullUncommit(token: number): Promise<void> {
        return this.call('pullUncommit', () => {
            const pending = this.pullEdit()
            if (pending.committing !== true || pending.landed === true) {
                this.order()
            }
            pending.committing = false
            pending.baseState = null
            delete pending.lineage
            delete pending.omittedList
            delete pending.supersedes
        }, token)
    }

    /** N18: the commit is durable and the record's mark becomes `mark`, removed without one; a pull already landed changes nothing. */
    pullLanded(token: number, mark?: string): Promise<void> {
        return this.call('pullLanded', () => {
            if (mark !== undefined && !TOKEN_TEXT.test(mark)) {
                throw new SyncNativeError('bad-request')
            }
            const pending = this.pullEdit()
            if (pending.landed === true) {
                this.wroteNothing = true
                return
            }
            if (pending.committing !== true) {
                this.order()
            }
            pending.landed = true
            const record = this.ensureRecord()
            if (mark === undefined) {
                delete record.mark
            } else {
                record.mark = mark
            }
        }, token)
    }

    /** N27: the push pending loses its choice and, when the record has no mark, leaves it the pending's. */
    choiceDrop(token: number): Promise<void> {
        return this.call('choiceDrop', () => {
            this.stopStale()
            const record = this.record
            const pending = record?.pending ?? null
            if (record === null || pending === null || pending.kind !== 'push' || pending.choice === null) {
                this.order()
            }
            pending.choice = null
            if (record.mark === undefined && pending.mark !== undefined) {
                record.mark = pending.mark
            }
        }, token)
    }

    /** N30: sets or removes one held side; no record or a pull pending is `order`. */
    heldSide(token: number, id: string, entry: HeldSide | null): Promise<void> {
        return this.call('heldSide', () => {
            if (!sideIdValid(id) || (entry !== null && !heldEntryValid(id, entry))) {
                throw new SyncNativeError('bad-request')
            }
            this.stopStale()
            const record = this.record
            if (record === null || record.pending?.kind === 'pull') {
                this.order()
            }
            const held = new Map(Object.entries(record.heldSides ?? {}))
            if (entry === null) {
                if (!held.delete(id)) {
                    this.wroteNothing = true
                    return
                }
            } else {
                if (!held.has(id) && held.size >= HELD_CAP) {
                    throw new SyncNativeError('io')
                }
                held.set(id, { target: entry.target, at: entry.at })
            }
            setHeldSides(record, Object.fromEntries(held))
        }, token)
    }

    /** N19: the side whose write begins; an empty id or one over 1,024 bytes is `bad-request`, a pull not landed is `order`. */
    pullSideStarted(token: number, id: string): Promise<void> {
        return this.call('pullSideStarted', () => {
            if (id.length === 0 || new TextEncoder().encode(id).length > REF_CAP) {
                throw new SyncNativeError('bad-request')
            }
            const pending = this.pullEdit()
            if (pending.landed !== true) {
                this.order()
            }
            pending.sideStarted = id
        }, token)
    }

    /** N20: one more failure on the entry of (kind, ref), saturating at u32; no entry is `internal` and none is made. */
    pullItemFailed(token: number, item: PullItem): Promise<void> {
        return this.call('pullItemFailed', () => {
            const pending = this.pullEdit()
            if (pending.landed !== true) {
                this.order()
            }
            const entry = pending.replacing?.find(held => held.kind === item.kind && held.ref === item.ref)
            if (entry === undefined) {
                throw new SyncNativeError('internal')
            }
            entry.failed = Math.min((entry.failed ?? 0) + 1, 0xffffffff)
        }, token)
    }

    /** N21: the landed pull becomes the base in one step, the table first; the old table and the stage go with it. */
    pullAdvance(token: number, table: Uint8Array): Promise<void> {
        return this.call('pullAdvance', () => {
            if (table.length === 0 || table.length > TABLE_READ_CAP) {
                throw new SyncNativeError('bad-request')
            }
            const pending = this.pullEdit()
            const record = this.ensureRecord()
            if (pending.landed !== true || record.verifyFailed.includes(pending.snapId)) {
                this.order()
            }
            if (pending.baseState === null || pending.lineage === undefined || pending.target === undefined) {
                throw new SyncNativeError('internal')
            }
            const superseding = this.supersedingOf(pending, record)
            const gen = Math.max(0, ...this.tables.keys(), record.base?.tableGen ?? 0, pending.tableGen ?? 0) + 1
            this.tables.set(gen, table.slice())
            const oldGen = record.base?.tableGen
            record.base = {
                snapId: pending.snapId, state: pending.baseState, manifestOid: pending.target.manifestOid, lineage: [...pending.lineage],
                tableGen: gen, tableCheck: checkOf(table), ...(pending.supersedes === undefined ? {} : { supersedes: [...pending.supersedes] }),
            }
            const held = { ...record.heldSides }
            for (const item of pending.replacing ?? []) {
                if (item.kind === 'side') {
                    delete held[item.ref]
                }
            }
            setHeldSides(record, held)
            record.pending = superseding === null ? null : {
                kind: 'push', snapId: superseding, packs: [], choice: pending.choice, tableGen: null, tableCheck: null, baseState: null,
            }
            delete record.flushOwed
            // No pending pack is left, so none of their objects counts as present.
            this.pendingOids.clear()
            this.stageDirs.delete(pending.snapId)
            if (oldGen !== undefined && oldGen !== gen) {
                this.tables.delete(oldGen)
            }
        }, token)
    }
    /** The snapId a landed pull's choice leaves pending, `null` without one; a choice or id Rust refuses is `internal`. */
    private supersedingOf(pending: FakePending, record: FakeRecord): string | null {
        const choice = pending.choice
        if (choice === null) {
            return null
        }
        if (typeof choice !== 'object' || Array.isArray(choice)) {
            throw new SyncNativeError('internal')
        }
        const next = choice.snapId
        if (next === undefined || next === null) {
            return null
        }
        if (typeof next !== 'string' || !isId26(next) || next === pending.snapId || record.verifyFailed.includes(next)) {
            throw new SyncNativeError('internal')
        }
        return next
    }

    /** Rust's envelope length: the 16-byte salt, the plaintext and one 16-byte tag per chunk of `stageChunk` (at least one chunk). */
    private envelopeLen(plainLen: number): number {
        return 16 + plainLen + 16 * Math.max(1, Math.ceil(plainLen / this.stageChunk))
    }

    locate(token: number, oids: readonly Uint8Array[]): Promise<LocateReply[]> {
        return this.call('locate', () => {
            this.requireView()
            this.oidCounts.push({ command: 'locate', oids: oids.length })
            return oids.map((oid): LocateReply => {
                const text = id32ToText(oid)
                const held = this.located(text)
                if (held === undefined) {
                    return { status: 'missing', oid }
                }
                // Rust opens no envelope here, so a damaged object is located good (T7, T8).
                return this.bad.has(text)
                    ? { status: 'bad-only', oid }
                    : { status: 'ok', oid, kind: held.kind, plainLen: held.plain.length, len: this.envelopeLen(held.plain.length) }
            })
        }, token)
    }

    leafHead(token: number, oids: readonly Uint8Array[]): Promise<ObjRead[]> {
        return this.call('leafHead', () => {
            this.requireView()
            this.oidCounts.push({ command: 'leafHead', oids: oids.length })
            const before = this.bad.size
            const reads = oids.map((oid): ObjRead => {
                const text = id32ToText(oid)
                const held = this.located(text)
                if (held === undefined) {
                    return { status: 'missing', oid }
                }
                if (this.failsToOpen(text)) {
                    return { status: 'damaged', oid }
                }
                return { status: 'ok', oid, kind: held.kind, plain: held.plain.slice(0, 16) }
            })
            this.noteBad(before)
            return reads
        }, token)
    }

    stageObjects(token: number, snapId: string, oids: readonly Uint8Array[]): Promise<StageReply[]> {
        return this.call('stageObjects', () => {
            this.requireView()
            this.oidCounts.push({ command: 'stageObjects', oids: oids.length })
            // The directory is made before the first object is looked at.
            const dir = this.stageDirs.get(snapId) ?? new Map<string, StagedObject>()
            this.stageDirs.set(snapId, dir)
            const before = this.bad.size
            const replies = oids.map((oid): StageReply => {
                const text = id32ToText(oid)
                const held = this.located(text)
                if (held === undefined) {
                    return { status: 'missing', oid }
                }
                if (this.failsToOpen(text)) {
                    return { status: 'damaged', oid }
                }
                dir.set(text, { kind: held.kind, plain: held.plain })
                return { status: 'staged', oid }
            })
            this.noteBad(before)
            return replies
        }, token)
    }

    stageRead(token: number, snapId: string, oid: Uint8Array, chunk: number, _plainLen: number): Promise<StageReadReply> {
        return this.call('stageRead', () => {
            const text = id32ToText(oid)
            const held = this.stageDirs.get(snapId)?.get(text)
            if (held === undefined) {
                return { status: 'missing' }
            }
            if (this.stageDamaged.has(`${snapId}:${text}:${chunk}`) || chunk * this.stageChunk >= held.plain.length) {
                return { status: 'damaged' }
            }
            return { status: 'ok', plain: held.plain.slice(chunk * this.stageChunk, (chunk + 1) * this.stageChunk) }
        }, token)
    }

    stageLen(token: number, snapId: string, oid: Uint8Array): Promise<StageLenReply> {
        return this.call('stageLen', () => {
            const held = this.stageDirs.get(snapId)?.get(id32ToText(oid))
            return held === undefined ? { status: 'missing' } : { status: 'ok', plainLen: held.plain.length }
        }, token)
    }

    pullFree(token: number): Promise<PullFree> {
        return this.call('pullFree', () => ({ ...this.freeBytes }), token)
    }

    pullProbeKeys(token: number, keys: readonly string[]): Promise<ProbeAnswer[]> {
        return this.call('pullProbeKeys', () => keys.map(key => this.folders.probe(key)), token)
    }

    /**
     * N24: one status per key in request order. A key outside the four prefixes (or the exact vector tree), with a backslash, a
     * `.`/`..`/empty segment or over `KEY_CAP` bytes is `bad-request` for the whole request; then the record stops and no pull
     * pending and no held side is `order`. A file is synced, then each folder above it once per call; a failed folder fails every later entry
     * under it. A missing key is `absent` and syncs nothing; a folder at the key is `failed`.
     */
    pullFlush(token: number, keys: readonly string[]): Promise<FlushAnswer[]> {
        return this.call('pullFlush', () => {
            const treeKey = VECTORS_KEY_PREFIX
            for (const key of keys) {
                const segments = key.split('/')
                const prefixed = ['assets/', 'inlays/m-', 'inlays/b-', VECTORS_KEY_PREFIX].some(prefix => key.startsWith(prefix))
                if (new TextEncoder().encode(key).length > KEY_CAP || (key !== treeKey && (!prefixed || key.includes('\\') || segments.some(part => part === '' || part === '.' || part === '..')))) {
                    throw new SyncNativeError('bad-request')
                }
            }
            this.stopStale()
            if (this.record?.pending?.kind !== 'pull' && Object.keys(this.record?.heldSides ?? {}).length === 0) {
                this.order()
            }
            const done = new Map<string, boolean>()
            const run = (step: string): boolean => {
                const dir = step.startsWith('d:')
                const known = dir ? done.get(step) : undefined
                if (known !== undefined) {
                    return known
                }
                this.flushLog.push(step)
                const ok = !this.failSyncs.has(step)
                if (ok) {
                    if (dir) {
                        this.folders.syncDir(step.slice(2))
                    } else {
                        this.folders.syncFile(step.slice(2))
                    }
                }
                if (dir) {
                    done.set(step, ok)
                }
                return ok
            }
            const plan = flushPlanOf(keys, this.folders.treeWorld())
            return keys.map((key, i): FlushAnswer => {
                if (key !== treeKey && !this.folders.hasFile(key)) {
                    return this.folders.hasFolder(key) ? 'failed' : 'absent'
                }
                return plan[i].every(run) ? 'flushed' : 'failed'
            })
        }, token)
    }

    // ---- push

    /** Puts the open session's push at a phase it reaches by its own commands, with `snapId`'s root as the one published. */
    atPhase(phase: 'prepared' | 'published' | 'verified' | 'failed', snapId: string): void {
        this.phase = phase
        this.pushSnap = this.record?.pending?.snapId ?? snapId
        this.adoptRootBody(snapId)
    }

    /** The roots as the push preconditions read them. */
    pushViewOf(): PushViewState {
        const roots = this.viewRoots.map((root): PushViewRoot => {
            const links = root.state === 'ok' && root.plain !== null ? rootLinksOf(root.plain) : null
            const own = links !== null && links !== 'newer' && links.snapId === root.snapId && links.folderId === this.folderId
            return { snapId: root.snapId, links: own ? links : null }
        })
        return { newer: this.viewNewer(), roots }
    }

    pushBegin(token: number, snapId: string, choice?: JsonValue, over?: PushOver, held?: HeldSides, mark?: string): Promise<{ carried: number }> {
        return this.call('pushBegin', () => {
            // The body is judged before the view and the record. Which `over` a push takes is the classifier's rule, asked over
            // no record and no view; only its `bad-request` is an answer about the body.
            const shape = over === undefined ? null : pushBeginRefusal({ kind: 'missing' }, { newer: false, roots: [] }, { choice, over })
            if (!isId26(snapId) || (over !== undefined && !overValid(over)) || shape === 'bad-request' || (held !== undefined && !heldValid(held))
                || (mark !== undefined && !TOKEN_TEXT.test(mark))) {
                throw new SyncNativeError('bad-request')
            }
            if (!this.viewed) {
                this.order()
            }
            const refusal = pushBeginRefusal(this.readForBegin(), this.pushViewOf(), { choice, over })
            if (refusal !== null) {
                throw new SyncNativeError(refusal)
            }
            if (this.phase !== 'idle' && this.phase !== 'advanced' && this.phase !== 'begun' && this.phase !== 'failed') {
                this.order()
            }
            const record = over === 'damaged' ? this.replaceDamaged() : this.ensureRecord()
            // As Rust, in the one write that makes the new pending: a pack whose index the view found damaged is left out,
            // whatever kind of pending carried it. Its file stays, and its objects have no location, so they are sent again.
            const carried = (record.pending?.packs ?? []).filter(pack => !this.viewDamaged.includes(pack))
            if (record.pending?.kind === 'pull') {
                record.flushOwed = true
            }
            record.pending = {
                kind: 'push', snapId, packs: [...carried], choice: choice ?? null, tableGen: null, tableCheck: null, baseState: null,
                ...(mark === undefined ? {} : { mark }),
            }
            if (held !== undefined) {
                setHeldSides(record, held)
            }
            if (over !== undefined && over !== 'damaged') {
                this.stageDirs.delete(over.snapId)
            }
            this.resetMachine(snapId)
            this.phase = 'begun'
            return { carried: carried.length }
        }, token)
    }

    private kId(): Uint8Array | null {
        return this.keyCopies.length === 0 ? null : this.keyCopies[this.keyCopies.length - 1].kId
    }

    private classOf(kind: number): number {
        return kind === 1 ? 0 : kind === 5 ? 1 : kind === 3 || kind === 4 ? 2 : 3
    }

    /** Rust's rule: an object under an oid the open pack already holds answers ok without its bytes being read (`pack.rs` `Duplicate`). */
    private packHolds(kind: number, text: string): boolean {
        return this.packClass === this.classOf(kind) && this.heldOids.includes(text)
    }

    private store(kind: number, oid: Uint8Array, plain: Uint8Array): PutResult {
        const text = id32ToText(oid)
        if (this.packHolds(kind, text)) {
            return { status: PUT_OK, oid }
        }
        const cls = this.classOf(kind)
        if (cls < this.rank) {
            this.order()
        }
        this.rank = cls
        const kId = this.kId()
        const hashed = this.mismatch.has(text) || (kId !== null && id32ToText(oidOf(kId, kind, plain)) !== text)
        if (hashed) {
            // A page-built tree kind has no source to change: Rust answers internal for it.
            return { status: kind === 1 || kind === 3 || kind === 4 || kind === 5 ? PUT_MISMATCH : PUT_INTERNAL, oid }
        }
        if (this.packClass !== null && this.packClass !== cls) {
            this.flushPack()
        }
        this.packClass = cls
        this.heldPacks.push({ kind, plain })
        this.heldOids.push(text)
        this.putLog.push({ oid: text, kind })
        if (this.packObjects > 0 && this.heldPacks.length >= this.packObjects) {
            this.flushPack()
        }
        return { status: PUT_OK, oid }
    }

    putObjects(token: number, frames: readonly ObjFrame[]): Promise<PutResult[]> {
        return this.call('putObjects', () => {
            if ((this.phase !== 'begun' && this.phase !== 'repair') || this.streamed !== null) {
                this.order()
            }
            return frames.map(frame => this.store(frame.kind, frame.oid, frame.plain))
        }, token)
    }

    objOpen(token: number, kind: number, oid: Uint8Array, _plainLen: number): Promise<PutResult[]> {
        return this.call('objOpen', () => {
            if ((this.phase !== 'begun' && this.phase !== 'repair') || this.streamed !== null) {
                this.order()
            }
            this.streamed = { kind, oid, parts: [] }
            return []
        }, token)
    }

    objWrite(token: number, bytes: Uint8Array): Promise<PutResult[]> {
        return this.call('objWrite', () => {
            if (this.streamed === null) {
                this.order()
            }
            this.streamed.parts.push(bytes.slice())
            return []
        }, token)
    }

    objClose(token: number): Promise<PutResult[]> {
        return this.call('objClose', () => {
            const open = this.streamed
            if (open === null) {
                this.order()
            }
            this.streamed = null
            const plain = new Uint8Array(open.parts.reduce((n, part) => n + part.length, 0))
            let at = 0
            for (const part of open.parts) {
                plain.set(part, at)
                at += part.length
            }
            return [this.store(open.kind, open.oid, plain)]
        }, token)
    }

    hashAssets(token: number, reqs: readonly AssetReq[]): Promise<HashResult[]> {
        return this.call('hashAssets', () => {
            if (this.phase === 'prepared' || this.phase === 'published' || this.phase === 'verified') {
                this.order()
            }
            return reqs.map((req): HashResult => {
                if (!req.literal) {
                    return { status: PUT_OK, oid: req.oid, size: 0 }
                }
                const bytes = this.assetBytes(req.key)
                const kId = this.kId()
                if (bytes === undefined || kId === null) {
                    return { status: PUT_UNREADABLE, oid: req.oid, size: 0 }
                }
                return { status: PUT_OK, oid: oidOf(kId, 3, bytes), size: bytes.length }
            })
        }, token)
    }

    putAssets(token: number, reqs: readonly AssetReq[]): Promise<AssetPutResult[]> {
        return this.call('putAssets', () => {
            if ((this.phase !== 'begun' && this.phase !== 'repair') || this.streamed !== null) {
                this.order()
            }
            return reqs.map((req, owner) => owned(owner, this.putAsset(req)))
        }, token)
    }

    private assetBytes(key: string): Uint8Array | undefined {
        return this.assetRead?.(key) ?? this.assets.get(key)
    }

    /** Rust's rule: a source that no longer hashes to its oid is `unreadable` when hash-named, re-hashed and sealed once more when literal. */
    private putAsset(req: AssetReq): PutResult {
        const kId = this.kId()
        if (this.packHolds(3, id32ToText(req.oid)) && this.assets.has(req.key)) {
            return { status: PUT_OK, oid: req.oid }
        }
        const first = this.assetBytes(req.key)
        if (first === undefined || kId === null) {
            return { status: PUT_UNREADABLE, oid: req.oid }
        }
        if (id32ToText(oidOf(kId, 3, first)) === id32ToText(req.oid)) {
            return this.store(3, req.oid, first)
        }
        if (!req.literal) {
            return { status: PUT_UNREADABLE, oid: req.oid }
        }
        const second = this.assetBytes(req.key)
        if (second === undefined) {
            return { status: PUT_UNREADABLE, oid: req.oid }
        }
        const oid = oidOf(kId, 3, second)
        const third = this.assetBytes(req.key)
        if (third === undefined || id32ToText(oidOf(kId, 3, third)) !== id32ToText(oid)) {
            return { status: PUT_CHANGED, oid: req.oid }
        }
        return this.store(3, oid, third)
    }

    /** The oids the open pack holds; `PUT_RETURNED` is only answered by a test that scripts an abandoned pack. */
    returned(oids: readonly Uint8Array[]): PutResult[] {
        return oids.map(oid => ({ status: PUT_RETURNED, oid }))
    }

    /** The open pack is abandoned: what it holds is answered as returned, and the page sends it again. */
    abandon(): PutResult[] {
        const returned = this.heldOids.map(text => ({ status: PUT_RETURNED, oid: idBytes(text) }))
        this.heldPacks = []
        this.heldOids = []
        this.packClass = null
        return returned
    }

    /** Discards the open pack and what is streaming into it. */
    private dropPack(): void {
        this.heldPacks = []
        this.heldOids = []
        this.packClass = null
    }

    /** A machine that starts over on `snap`: no pack, no stream and no verified root. */
    private resetMachine(snap: string | null): void {
        this.check = null
        this.dropPack()
        this.streamed = null
        this.rank = 0
        this.rootBody = null
        this.pushSnap = snap
    }

    /** Publishes the open pack. Outside a repair a push pending names it; over any other record the push fails. */
    private flushPack(): void {
        const named = this.phase !== 'repair'
        // An id of its own per published pack, so a new pack never takes the place of a damaged one.
        const packId = `pack${this.packsPublished}`.padEnd(26, 'a')
        for (let i = 0; i < this.heldPacks.length; i++) {
            if (!this.objects.has(this.heldOids[i]) || this.lostToDamage(this.heldOids[i])) {
                this.unviewed.add(this.heldOids[i])
            }
            this.objects.set(this.heldOids[i], this.heldPacks[i])
            if (named) {
                this.pendingOids.add(this.heldOids[i])
            }
            // A fresh location of an oid that did not open: the folder holds a good copy now, and from the next view on
            // the reads find it.
            if (this.damaged.delete(this.heldOids[i])) {
                this.staleDamage.add(this.heldOids[i])
                this.healed.add(this.heldOids[i])
            } else if (this.bad.has(this.heldOids[i])) {
                this.healed.add(this.heldOids[i])
            }
        }
        const published = this.heldPacks.length > 0
        if (published) {
            this.packOids.set(packId, new Set(this.heldOids))
            this.packsPublished++
        }
        this.dropPack()
        if (!published || !named) {
            return
        }
        const pending = this.record?.pending ?? null
        if (pending === null || pending.kind !== 'push') {
            this.phase = 'failed'
            this.streamed = null
            this.order()
        }
        pending.packs.push(packId)
        this.saveRecord()
    }

    pushPrepare(token: number, table: Uint8Array, baseState: string | null): Promise<{ tableGen: number }> {
        return this.call('pushPrepare', () => {
            // A prepare may be asked again until the root is published.
            if ((this.phase !== 'begun' && this.phase !== 'prepared') || this.streamed !== null) {
                this.order()
            }
            const record = this.usableRecord()
            if (record.pending === null || record.pending.kind !== 'push' || (baseState === null && record.pending.baseState === null)) {
                this.order()
            }
            this.flushPack()
            const gen = Math.max(0, ...this.tables.keys(), record.base?.tableGen ?? 0) + 1
            this.tables.set(gen, table.slice())
            record.pending.tableGen = gen
            record.pending.tableCheck = checkOf(table)
            if (baseState !== null) {
                record.pending.baseState = baseState
            }
            this.phase = 'prepared'
            return { tableGen: gen }
        }, token)
    }

    pushPublishRoot(token: number, body: Uint8Array): Promise<void> {
        return this.call('pushPublishRoot', () => {
            const record = this.usableRecord()
            if (this.phase !== 'prepared' || this.pushSnap === null) {
                this.order()
            }
            const parsed = rootLinksOf(body)
            if (parsed === null || parsed === 'newer') {
                throw new SyncNativeError('bad-request')
            }
            if (parsed.snapId !== this.pushSnap || parsed.folderId !== this.folderId
                || record.verifyFailed.some(id => !parsed.supersedes.includes(id))) {
                this.order()
            }
            this.roots.set(parsed.snapId, { snapId: parsed.snapId, state: 'ok', plain: body.slice() })
            this.phase = 'published'
        }, token)
    }

    private adoptRootBody(snapId: string): void {
        const plain = this.roots.get(snapId)?.plain
        if (plain === undefined || plain === null) {
            return
        }
        const parsed = JSON.parse(new TextDecoder().decode(plain)) as { snapId: string, lineage: string[], supersedes: string[], manifest: { oid: string } }
        this.rootBody = { snapId, lineage: parsed.lineage, supersedes: parsed.supersedes, manifestOid: parsed.manifest.oid }
    }

    /** Takes a new view, then checks the machine's root and the closure over it; a pass and a failure both keep that view. */
    pushVerify(token: number, closure: readonly Uint8Array[]): Promise<void> {
        return this.call('pushVerify', () => {
            const record = this.usableRecord()
            const snapId = this.pushSnap
            if (this.phase !== 'published' || snapId === null) {
                this.order()
            }
            this.takeView()
            const pushing = record.pending?.kind === 'push'
            // Rust reads the index of every pending pack of a push, and a damaged one fails the verify.
            const damagedPending = pushing && (record.pending?.packs.some(pack => this.viewDamaged.includes(pack)) ?? false)
            // Rust opens every envelope of the pending packs, in the closure or not, and only those; a location already
            // known bad is left to the closure check.
            let unopened = false
            for (const text of pushing ? this.pendingOids : []) {
                if (this.objects.has(text) && !this.bad.has(text) && this.failsToOpen(text)) {
                    unopened = true
                }
            }
            let missing = false
            for (const text of closure.map(id32ToText)) {
                missing ||= this.located(text) === undefined || this.bad.has(text)
            }
            const root = this.viewRoots.find(held => held.snapId === snapId)
            const links = root?.state === 'ok' && root.plain !== null ? rootLinksOf(root.plain) : null
            const own = links !== null && links !== 'newer' && links.snapId === snapId && links.folderId === this.folderId ? links : null
            this.verifiedClosures.push({ snapId, closure: closure.map(id32ToText) })
            if (damagedPending || unopened || missing || own === null || this.failVerify.has(snapId)) {
                this.persistView()
                if (!record.verifyFailed.includes(snapId)) {
                    record.verifyFailed.push(snapId)
                }
                this.saveRecord()
                this.resetMachine(snapId)
                this.phase = 'failed'
                throw new SyncNativeError('verify-failed')
            }
            this.rootBody = { snapId, lineage: own.lineage, supersedes: own.supersedes, manifestOid: own.manifestOid }
            this.phase = 'verified'
        }, token)
    }

    pushAdvance(token: number): Promise<void> {
        return this.call('pushAdvance', () => {
            const record = this.usableRecord()
            const pending = record.pending
            if (this.phase !== 'verified' || pending === null || pending.kind !== 'push' || pending.snapId !== this.pushSnap || record.verifyFailed.includes(pending.snapId)
                || pending.tableGen === null || pending.tableCheck === null || pending.baseState === null || this.rootBody === null) {
                this.order()
            }
            const oldGen = record.base?.tableGen
            record.base = {
                snapId: pending.snapId,
                state: pending.baseState,
                manifestOid: this.rootBody.manifestOid,
                lineage: this.rootBody.lineage,
                tableGen: pending.tableGen,
                tableCheck: pending.tableCheck,
                ...(this.rootBody.supersedes.length === 0 ? {} : { supersedes: this.rootBody.supersedes.slice(0, SUPERSEDES_CAP) }),
            }
            if (pending.mark !== undefined) {
                record.mark = pending.mark
            }
            record.verifyFailed = record.verifyFailed.filter(id => !this.rootBody?.supersedes.includes(id))
            record.pending = null
            this.pendingOids.clear()
            if (oldGen !== undefined && oldGen !== pending.tableGen) {
                this.tables.delete(oldGen)
            }
            this.phase = 'advanced'
        }, token)
    }

    repairBegin(token: number): Promise<void> {
        return this.call('repairBegin', () => {
            this.stopStale()
            if (this.phase !== 'idle' && this.phase !== 'advanced' && this.phase !== 'failed') {
                this.order()
            }
            this.resetMachine(null)
            this.phase = 'repair'
        }, token)
    }

    repairEnd(token: number, table: Uint8Array): Promise<void> {
        return this.call('repairEnd', () => {
            if (this.phase !== 'repair' || this.streamed !== null) {
                this.order()
            }
            this.flushPack()
            // An empty table does not look at the record; any other needs a base to take it.
            if (table.length > 0) {
                const record = this.usableRecord()
                if (record.base === null) {
                    this.order()
                }
                const gen = Math.max(0, ...this.tables.keys()) + 1
                this.tables.set(gen, table.slice())
                this.tables.delete(record.base.tableGen)
                record.base.tableGen = gen
                record.base.tableCheck = checkOf(table)
            } else {
                this.wroteNothing = true
            }
            this.phase = 'idle'
        }, token)
    }

    /** A session of its own that reads the objects' heads, by real commands: one that does not open is then in `bad`. */
    async readHeads(...oids: string[]): Promise<void> {
        const { token } = await this.sessionOpen(new Uint8Array(32), new Uint8Array(32), this.folderId)
        await this.view(token)
        await this.leafHead(token, oids.map(idBytes))
        await this.sessionClose(token)
    }

    sessionToken(): number {
        return this.token
    }
}

// ---------------------------------------------------------------- the push harness

export const PUSH_FOLDER = 'f'.repeat(26)
export const PUSH_PASSWORD = new TextEncoder().encode('correct horse')
const PUSH_FK = Uint8Array.from({ length: 32 }, (_, i) => 0x90 + i)
export const cheapKdf: Kdf = async (password, salt) => sha256(Uint8Array.from([...password, ...salt]))

/**
 * A store's power-cut model: `data` is what the running page reads; `durable` is what is on disk, and `ops` are the writes
 * made since, in order.
 */
class PowerStore<T> {
    readonly data = new Map<string, T>()
    private durable = new Map<string, T>()
    private ops: ((into: Map<string, T>) => void)[] = []
    /** The key of the last write. */
    lastKey: string | null = null
    protected record(key: string | null, op: (into: Map<string, T>) => void): void {
        this.lastKey = key
        op(this.data)
        this.ops.push(op)
    }
    settle(): void {
        this.durable = new Map(this.data)
        this.ops = []
    }
    /** Power is lost: only the first `k` writes since the last settle reached the disk. */
    cut(k: number): void {
        const left = new Map(this.durable)
        this.ops.slice(0, k).forEach(op => op(left))
        this.data.clear()
        left.forEach((value, key) => this.data.set(key, value))
        this.settle()
    }
    get pending(): number {
        return this.ops.length
    }
    /** What a cut right now would leave. */
    get onDisk(): ReadonlyMap<string, T> {
        return this.durable
    }
}

class FakeForage extends PowerStore<unknown> {
    failKeys = false
    /** `clear` rejects: the store itself fails at the restore's clear. */
    failClear = false
    async clear(): Promise<void> {
        if (this.failClear) {
            throw new Error('the store cannot be cleared')
        }
        this.record(null, into => into.clear())
    }
    async setItem(key: string, value: unknown): Promise<void> {
        this.record(key, into => into.set(key, value))
    }
    async removeItem(key: string): Promise<void> {
        this.record(key, into => into.delete(key))
    }
    async ready(): Promise<void> {}
    async keys(): Promise<string[]> {
        if (this.failKeys) {
            throw new Error('keys failed')
        }
        return [...this.data.keys()]
    }
    async getItem(key: string): Promise<unknown> {
        return this.data.has(key) ? this.data.get(key) : null
    }
}

/** localStorage is one batch: its writes reach the disk in order, across every key. */
class FakeStorage extends PowerStore<string> {
    get length(): number {
        return this.data.size
    }
    key(index: number): string | null {
        return [...this.data.keys()][index] ?? null
    }
    getItem(key: string): string | null {
        return this.data.get(key) ?? null
    }
    setItem(key: string, value: string): void {
        this.record(key, into => into.set(key, value))
    }
    removeItem(key: string): void {
        this.record(key, into => into.delete(key))
    }
}

/** How much of the writes since the last settle survives a cut; `only` cuts one store and leaves the others as they are. */
export interface PowerCut {
    readonly forage?: number
    readonly storage?: number
    readonly only?: ForageStoreConfig | 'storage'
}

/** The side stores of a page as fakes: forage databases by name, local storage and a vector byte store. */
export interface SideFakes {
    readonly backends: SideBackends
    readonly forages: Map<string, FakeForage>
    readonly storage: FakeStorage
    readonly vectors: Map<string, Uint8Array>
    /** The forage databases the code under test opened through the backends. */
    readonly opened: string[]
    forage(config: ForageStoreConfig): FakeForage
    /** Everything written so far is on disk. */
    settle(): void
    cut(cut?: PowerCut): void
}

export function sideFakes(): SideFakes {
    const forages = new Map<string, FakeForage>()
    const vectors = new Map<string, Uint8Array>()
    const storage = new FakeStorage()
    const opened: string[] = []
    const forage = (config: ForageStoreConfig): FakeForage => {
        const name = `${config.name}/${config.storeName ?? 'keyvaluepairs'}`
        let found = forages.get(name)
        if (found === undefined) {
            found = new FakeForage()
            forages.set(name, found)
        }
        return found
    }
    const byteStore = {
        async list(prefix: string): Promise<string[]> {
            return [...vectors.keys()].filter(key => key.startsWith(prefix))
        },
        async read(key: string): Promise<{ bytes: Uint8Array | null }> {
            return { bytes: vectors.get(key) ?? null }
        },
    } as unknown as ByteStore
    return {
        forages, storage, vectors, forage, opened,
        settle: () => {
            forages.forEach(store => store.settle())
            storage.settle()
        },
        cut: ({ forage: forageOps = 0, storage: storageOps = 0, only } = {}) => {
            if (only === 'storage') {
                storage.cut(storageOps)
            } else if (only !== undefined) {
                forage(only).cut(forageOps)
            } else {
                forages.forEach(store => store.cut(forageOps))
                storage.cut(storageOps)
            }
        },
        backends: {
            forage: config => {
                opened.push(`${config.name}/${config.storeName ?? 'keyvaluepairs'}`)
                return forage(config) as unknown as LocalForage
            },
            local: () => storage as unknown as Storage,
            vectors: async () => byteStore,
            flushForage: async config => {
                forage(config).settle()
            },
        },
    }
}

export interface PushWorld {
    readonly native: FakeSyncNative
    readonly backend: MemoryBackend
    readonly sides: SideFakes
    /** The app byte store the inlays live in. */
    readonly inlayStore: MemoryByteStore
    readonly deps: PushDeps
    /** K_id of this folder, as the page derives it. */
    readonly kId: Uint8Array
    flushes: number
    snaps: number
    /** One push with the real verify, advance and own-tip steps, unless a test names another `finish`. */
    run(extra?: Partial<PushInput>): Promise<PushResult>
}

export function snapIdOf(n: number): string {
    return `${'a'.repeat(26)}${n.toString(32)}`.slice(-26)
}

export async function pushWorld(backend: MemoryBackend, overrides: Partial<PushDeps> = {}, native?: FakeSyncNative): Promise<PushWorld> {
    const fake = native ?? new FakeSyncNative(PUSH_FOLDER)
    const slot = await buildSlotWith({ fk: PUSH_FK, folderId: PUSH_FOLDER, slotId: 's'.repeat(26), replaces: null, created: 10n, password: PUSH_PASSWORD, kdf: cheapKdf, cost: { m: 8, t: 1 } })
    fake.slotFiles.set('s'.repeat(26), slot)
    const sides = sideFakes()
    // Loaded here so the tests that only need the fake do not pull the push, the inlay store and their page modules.
    const { pushSnapshot } = await import('../syncPush')
    const { listAppInlayKeys, readAppInlayRecord } = await import('src/ts/process/files/inlayStore')
    const { createMemoryByteStore } = await import('src/ts/process/files/tests/memoryByteStore')
    const inlayStore = createMemoryByteStore()
    let clock = 1_000
    const world: PushWorld = {
        native: fake, backend, sides, inlayStore, kId: deriveKey(PUSH_FK, PUSH_FOLDER, 'id'), flushes: 0, snaps: 0,
        deps: {
            backend,
            assets: { listSized: async () => [...fake.assets].map(([key, bytes]) => ({ key, size: bytes.length })) },
            inlays: {
                ids: async () => (await listAppInlayKeys(inlayStore)).ids,
                // What `openInlay` answers for an app-store inlay: its record and its body read whole.
                open: async id => {
                    const record = await readAppInlayRecord(inlayStore, id)
                    const body = record === null ? null : (await inlayStore.read(record.body)).bytes
                    if (record === null || body === null || body.length !== record.len) {
                        return null
                    }
                    let sent = false
                    return {
                        repr: record.repr, mime: record.mime, fields: record.fields, len: record.len,
                        source: {
                            take: async () => {
                                sent = true
                                return body
                            },
                            close: async () => { void sent },
                        },
                    }
                },
            },
            sideBackends: sides.backends,
            flush: async () => { world.flushes++ },
            device: { label: 'Test PC', platform: 'test', tag: 'abcdefgh' },
            writer: 'test',
            now: () => clock++,
            newSnapId: () => snapIdOf(++world.snaps),
            ...overrides,
        },
        run: extra => pushSnapshot({
            slots: fake, session: fake, password: PUSH_PASSWORD, deps: world.deps, slotOptions: { kdf: cheapKdf }, ...extra,
        }),
    }
    return world
}

export const hex = (bytes: Uint8Array): string => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
export const bytesOfText = (value: string): Uint8Array => new TextEncoder().encode(value)

/** The name a hash-named asset has: the SHA-256 of its bytes. */
export const hashName = (bytes: Uint8Array, ext = 'png'): string => `assets/${hex(sha256(bytes))}.${ext}`

export const NAMED_BYTES = bytesOfText('named asset bytes')
export const NAMED_KEY = hashName(NAMED_BYTES)
export const LITERAL_KEY = 'assets/custom-one'
export const LITERAL_BYTES = bytesOfText('literal asset bytes')

/** A real profile whose first character names the given asset keys, so the export's referenced set holds them. */
export async function profileWith(keys: readonly string[] = [NAMED_KEY, LITERAL_KEY], seed = 3): Promise<RtbWorld> {
    const { buildSmall } = await import('src/ts/storage/tests/store2/codecFixtures')
    const { rtbWorld } = await import('src/ts/storage/tests/store2/rtbFixtures')
    const database = JSON.parse(JSON.stringify(buildSmall(2))) as Record<string, unknown>
    ;((database.characters as Record<string, unknown>[])[0]).additionalAssets = keys.map((key, index) => [`a${index}`, key, 'png'])
    // The first message names an inlay, so the referenced set holds `inlay-one.png`; two task presets are units a damage can omit.
    const first = (database.characters as Record<string, unknown>[])[0]
    const messages = ((first.chats as Record<string, unknown>[])[0]).message as Record<string, unknown>[]
    messages.push({ role: 'user', data: 'see {{inlay::inlay-one.png}}', time: 1_700_000_000_000 })
    database.taskPresets = [{ name: 'tp1', x: 1 }, { name: 'tp2', y: 2 }]
    return await rtbWorld({ layout: 1, database, seed })
}

export async function plainWorld(keys: readonly string[] = [NAMED_KEY, LITERAL_KEY]): Promise<{ push: PushWorld, store: RtbWorld }> {
    const store = await profileWith(keys)
    const push = await pushWorld(await store.open())
    push.native.assets.set(NAMED_KEY, NAMED_BYTES)
    push.native.assets.set(LITERAL_KEY, LITERAL_BYTES)
    return { push, store }
}

export function publishedOf(result: PushResult): Extract<PushResult, { kind: 'published' }> {
    if (result.kind !== 'published') {
        throw new Error(`Expected a published push, got ${result.kind}${result.kind === 'stopped' ? ` ${JSON.stringify(result.stop)}` : ''}`)
    }
    return result
}

export function rootOf(world: PushWorld, snapId: string): RootBody {
    const root = world.native.roots.get(snapId)
    const got = classifyRoot(root?.plain as Uint8Array, { snapId, folderId: world.native.folderId })
    if (got.status !== 'ok') {
        throw new Error('The published root does not classify as ok.')
    }
    return got.root
}

export async function addInlay(world: PushWorld, id: string, text: string): Promise<void> {
    const { writeAppInlay } = await import('src/ts/process/files/inlayStore')
    await writeAppInlay(world.inlayStore, id, { data: new Blob([bytesOfText(text) as unknown as Uint8Array<ArrayBuffer>], { type: 'image/png' }) })
}

// ---------------------------------------------------------------- the pull harness

/** The busy guard's refusal at the flip, as the test's guarded committer throws it. */
export class FakeBusyAbort extends Error {
    constructor() {
        super('Work started while the pull was being prepared.')
        this.name = 'FakeBusyAbort'
    }
}

/** What a pull test steers: the answers of the injected platform and the log of what it was asked. */
export interface PullPlatformState {
    /** What the hold's unsaved-edits guard answers. */
    guard: boolean
    /** What `commitDurable` answers. */
    durable: boolean
    /** The guarded committer throws the busy refusal in the build. */
    busy: boolean
    /** Runs before the hold is granted: a save that slips in between the flush and the hold. */
    beforeHold: (() => Promise<void>) | null
    /** The hold's events (`acquire`, `release:false`, `release:true`) and `finish`, in order. */
    readonly events: string[]
}

export interface PullWorldSpec {
    /** What B pushes. Default: the named and the literal asset. */
    readonly target?: readonly (readonly [string, Uint8Array])[]
    readonly targetInlay?: string | null
    /** What this PC holds before the pull. */
    readonly local?: readonly (readonly [string, Uint8Array])[]
    readonly localInlay?: string | null
    /** Frames of B's store2 profile replaced before it pushes (a damaged unit the target then leaves out). */
    readonly targetReplace?: (profile: RtbWorld) => ReadonlyMap<string, Uint8Array | null>
    /** A literal asset B's push reads differently every time, so the root leaves it out as `changed`. */
    readonly targetDrift?: string
    /** Fills B's side stores before it pushes, so the target holds side data this PC lacks. */
    readonly targetSides?: (sides: SideFakes) => void
    /** The search vectors this PC holds, as keys under the vector prefix; they live in the file model, so their folders can be created and removed. */
    readonly localVectors?: readonly (readonly [string, Uint8Array])[]
    /** The device labels B and this PC (`a`) push under; without it both push as `Test PC`. */
    readonly labels?: { readonly a: string, readonly b: string }
}

export const PULL_INLAY_ID = 'inlay-one.png'

/** The recording hooks of the pull store. */
export interface PullStoreHooks {
    /** Runs when a writer is opened for `key`. */
    onOpen: ((key: string) => void) | null
    /** A write or writer finish for a key matching this fails. */
    failKey: ((key: string) => boolean) | null
}

export interface PullWorld {
    readonly b: PushWorld
    readonly a: PushWorld
    readonly native: FakeSyncNative
    readonly snapId: string
    readonly root: RootBody
    /** Every native command and store operation in order. */
    readonly ops: string[]
    readonly platform: PullPlatformState
    readonly hooks: PullStoreHooks
    readonly deps: PullDeps
    /** The search vectors of this PC by key (the recording store behind `backends.vectors`; empty unless `localVectors` was given). */
    readonly vectors: Map<string, Uint8Array>
    pull(overrides?: Partial<PullDeps>): Promise<PullResult>
    /** B changes its state with `change` and pushes again over its own record; the folder gains a root on top of the target. Returns its snap id. */
    pushOnB(change: (b: PushWorld) => Promise<void>): Promise<string>
    /** Recovery of an interrupted pull in a fresh session and busy entry, as a boot would run it. */
    recover(overrides?: Partial<PullDeps>, targetValid?: (snapId: string) => boolean): Promise<RecoverResult>
}

/**
 * Two PCs over one fake folder. B pushes the target with the real push; A is another profile with real stores, a real store2
 * committer and a store that mirrors the native file system model (every written key is a file the flush plan can sync). The
 * platform side (hold, guarded committer, reload) is injected as plain recorders.
 */
export async function pullWorld(spec: PullWorldSpec = {}): Promise<PullWorld> {
    const target = spec.target ?? [[NAMED_KEY, NAMED_BYTES], [LITERAL_KEY, LITERAL_BYTES]]
    const profileB = await profileWith(target.map(([key]) => key))
    const labelled = (label: string | undefined): Partial<PushDeps> => (
        label === undefined ? {} : { device: { label, platform: 'test', tag: 'abcdefgh' } }
    )
    const b = await pushWorld(await profileB.open(spec.targetReplace?.(profileB)), labelled(spec.labels?.b))
    const native = b.native
    for (const [key, bytes] of target) {
        native.assets.set(key, bytes)
    }
    if (spec.targetInlay !== null) {
        await addInlay(b, PULL_INLAY_ID, spec.targetInlay ?? 'inlay body')
    }
    if (spec.targetDrift !== undefined) {
        const drifting = spec.targetDrift
        let reads = 0
        native.assetRead = key => {
            if (key !== drifting) {
                return undefined
            }
            reads++
            return (native.assets.get(key) ?? new Uint8Array(1)).map((byte, index) => (index === 0 ? (byte + reads) & 0xff : byte))
        }
    }
    spec.targetSides?.(b.sides)
    const pushed = publishedOf(await b.run())
    native.assetRead = null
    const root = rootOf(b, pushed.snapId)
    const profile = await profileWith(['assets/local-only.png'], 11)
    const a = await pushWorld(await profile.open(), labelled(spec.labels?.a), native)
    // What a device keeps outside the folder (record, tables, pull stages) is one device's: B's is put aside, and A has none.
    const bRecord = { held: structuredClone(native.record), tables: new Map(native.tables), stages: new Map(native.stageDirs) }
    native.record = null
    native.tables.clear()
    native.stageDirs.clear()
    native.assets.clear()
    for (const [key, bytes] of spec.local ?? []) {
        native.assets.set(key, bytes)
        native.folders.write(key)
    }
    if (spec.localInlay !== undefined && spec.localInlay !== null) {
        await addInlay(a, PULL_INLAY_ID, spec.localInlay)
    }
    for (const key of await a.inlayStore.list('inlays/')) {
        native.folders.write(key)
    }
    const ops: string[] = []
    native.log.length = 0
    native.onCall = name => ops.push(`native:${name}`)
    const hooks: PullStoreHooks = { onOpen: null, failKey: null }
    const platform: PullPlatformState = { guard: true, durable: true, busy: false, beforeHold: null, events: [] }

    const { readAppInlayRecord } = await import('src/ts/process/files/inlayStore')
    const { Store2BulkAbortError } = await import('src/ts/storage/store2/commit')
    const { committerOf, createClock } = await import('src/ts/storage/tests/store2/commitFixtures')
    const { pullRun } = await import('../syncPull')
    const isAsset = (key: string): boolean => key.startsWith('assets/')
    const { inlayStore } = a
    const vectors = new Map<string, Uint8Array>()
    const removeVector = (key: string): void => {
        if (vectors.delete(key)) {
            ops.push(`vec:remove:${key}`)
            native.folders.remove(key)
            native.folders.pruneEmpty(VECTORS_KEY_PREFIX)
        }
    }
    const vectorStore = {
        list: async (prefix: string) => [...vectors.keys()].filter(key => key.startsWith(prefix)).sort(),
        read: async (key: string) => ({ bytes: vectors.get(key) ?? null }),
        write: async (key: string, bytes: Uint8Array) => {
            ops.push(`vec:write:${key}`)
            native.folders.write(key)
            vectors.set(key, bytes.slice())
            return {}
        },
        delete: async (key: string) => { removeVector(key) },
        deleteMany: async (entries: readonly { key: string }[]) => { entries.forEach(entry => removeVector(entry.key)) },
    } as unknown as ByteStore
    for (const [key, bytes] of spec.localVectors ?? []) {
        vectors.set(key, bytes.slice())
        native.folders.write(key)
    }
    const store: PullStore = {
        ...inlayStore,
        delete: async (key, condition) => {
            ops.push(`store:delete:${key}`)
            native.folders.remove(key)
            await inlayStore.delete(key, condition)
        },
        deleteMany: async entries => {
            for (const entry of entries) {
                ops.push(`store:delete:${entry.key}`)
                native.folders.remove(entry.key)
            }
            await inlayStore.deleteMany(entries)
        },
        has: async key => (isAsset(key) ? native.assets.has(key) : await inlayStore.has(key)),
        write: async (key, bytes, condition) => {
            ops.push(`store:write:${key}`)
            if (hooks.failKey?.(key) === true) {
                throw new Error('the store write failed')
            }
            native.folders.write(key)
            return await inlayStore.write(key, bytes, condition)
        },
        openWriter: key => {
            ops.push(`store:open:${key}`)
            const opened = native.folders.open(key)
            hooks.onOpen?.(key)
            const pieces: Uint8Array[] = []
            return {
                write: async data => {
                    if (!opened || hooks.failKey?.(key) === true) {
                        throw new Error('the writer cannot write')
                    }
                    pieces.push(data.slice())
                },
                finish: async finalKey => {
                    const at = finalKey ?? key
                    ops.push(finalKey === undefined ? `store:finish:${key}` : `store:finish-to:${finalKey}`)
                    // As the PieceWriter contract: a final key that already holds a value keeps it and drops the pieces.
                    if (finalKey !== undefined && (isAsset(finalKey) ? native.assets.has(finalKey) : await inlayStore.has(finalKey))) {
                        native.folders.abort(key)
                        return
                    }
                    if (!native.folders.finish(key, at)) {
                        throw new Error('the writer cannot finish onto that key')
                    }
                    const whole = new Uint8Array(pieces.reduce((total, piece) => total + piece.length, 0))
                    let offset = 0
                    for (const piece of pieces) {
                        whole.set(piece, offset)
                        offset += piece.length
                    }
                    native.assets.set(at, whole)
                },
                abort: async () => {
                    ops.push(`store:abort:${key}`)
                    native.folders.abort(key)
                },
            }
        },
    }
    const committer = committerOf(a.backend, createClock(), 7)
    const deps: PullDeps = {
        ...a.deps,
        ...(spec.localVectors === undefined ? {} : { sideBackends: { ...a.sides.backends, vectors: async () => vectorStore } }),
        store,
        legacyInlayIds: async () => new Set<string>(),
        platform: 'posix',
        noteAndSettle: async key => { ops.push(`note:${key}`) },
        onLowSpace: async () => 'continue',
        committer,
        acquireHold: async busy => {
            await platform.beforeHold?.()
            platform.events.push('acquire')
            return {
                kind: 'held',
                hold: {
                    busy,
                    guard: { check: async () => platform.guard },
                    release: async keep => { platform.events.push(`release:${keep}`) },
                },
            }
        },
        guardCommitter: (inner, _busy) => ({
            ...inner,
            commit: (read, request) => inner.commit(read, {
                ...request,
                build: context => {
                    if (platform.busy) {
                        throw new FakeBusyAbort()
                    }
                    return request.build(context)
                },
            }),
        }),
        isBusyAbort: error => error instanceof FakeBusyAbort || (error instanceof Store2BulkAbortError && error.original instanceof FakeBusyAbort),
        finishLanded: async hold => {
            platform.events.push('finish')
            await hold?.release(true)
        },
        commitDurable: async () => platform.durable,
        readInlayBody: async id => (await readAppInlayRecord(inlayStore, id))?.body ?? null,
    }
    return {
        b, a, native, snapId: pushed.snapId, root, ops, platform, hooks, deps, vectors,
        pull: (overrides = {}) => pullRun({
            slots: native, session: native, password: PUSH_PASSWORD, deps: { ...deps, ...overrides }, snapId: pushed.snapId, slotOptions: { kdf: cheapKdf },
        }),
        pushOnB: async change => {
            const aRecord = native.record
            const aTables = new Map(native.tables)
            const aStages = new Map(native.stageDirs)
            const put = <T>(into: Map<T, unknown>, from: Map<T, unknown>): void => {
                into.clear()
                from.forEach((value, key) => into.set(key, value))
            }
            native.record = structuredClone(bRecord.held)
            put(native.tables, bRecord.tables)
            put(native.stageDirs, bRecord.stages)
            try {
                await change(b)
                const published = publishedOf(await b.run())
                bRecord.held = structuredClone(native.record)
                bRecord.tables = new Map(native.tables)
                bRecord.stages = new Map(native.stageDirs)
                return published.snapId
            } finally {
                native.record = aRecord
                put(native.tables, aTables)
                put(native.stageDirs, aStages)
            }
        },
        recover: async (overrides = {}, targetValid = () => true) => {
            const { pullRecover } = await import('../pullRecovery')
            const { withSyncSession } = await import('../syncSession')
            const { withBusy } = await import('src/ts/process/memory/busyActions')
            const commit: PullDeps = { ...deps, ...overrides }
            return await withBusy('sync', async busy => {
                // A run reads its view before it recovers: the record edits of a recovery are refused without one.
                const outcome = await withSyncSession(native, native, PUSH_PASSWORD, async session => {
                    await session.native.view(session.token)
                    return pullRecover({ session, deps: commit, busy, targetValid })
                }, { kdf: cheapKdf })
                if (outcome.kind !== 'ok') {
                    throw new Error('The recovery session did not open.')
                }
                return outcome.value
            })
        },
    }
}

/** A commit of a peer: the same manifest content under a new `seq`, so a decision's `seq` is stale. */
export async function peerCommit(world: PullWorld): Promise<void> {
    await commitManifest(world, body => body, 'restore')
}

/** An ordinary save that changes nothing in the manifest: the `seq` moves and no restore stamp is made. */
export async function resave(world: PullWorld): Promise<void> {
    await commitManifest(world, body => body, 'save')
}

/** A unit edit: an ordinary save whose manifest lacks the first task preset, so this PC's portable manifest is neither of any pull's two. */
export async function unitEdit(world: PullWorld): Promise<void> {
    await commitManifest(world, body => ({ ...body, fixed: { ...body.fixed, taskPresets: (body.fixed.taskPresets ?? []).slice(1) } }), 'save')
}

/** `restore`: a tree-replacing commit, which stamps the commit key as every restore does. `save`: an ordinary one, which keeps the stamp. */
async function commitManifest(world: PullWorld, change: (body: Manifest) => Manifest, how: 'save' | 'restore'): Promise<void> {
    const { classifyCommitRead } = await import('src/ts/storage/store2/commitKey')
    const { readUnit, UNIT_TYPE } = await import('src/ts/storage/store2/format')
    const committer = world.deps.committer as Committer
    const read = await committer.readCommit()
    const classified = classifyCommitRead(read)
    if (classified.status !== 'parsed' || classified.value.current === null) {
        throw new Error('The commit key names no current manifest.')
    }
    const key = classified.value.current.key
    const bytes = (await world.a.backend.readUnits([key])).get(key)
    const parsed = readUnit(bytes as Uint8Array, UNIT_TYPE.manifest)
    if (parsed.status !== 'ok') {
        throw new Error('The current manifest does not parse.')
    }
    const body = parsed.value.body as Manifest
    const result = await committer.commit(read, {
        newUnits: 1, ...(how === 'restore' ? { label: 'import', force: true } : {}), carry: { from: key, units: 0 },
        build: context => ({ units: [], manifest: { key: context.mint.manifest(), body: { ...change(body), seq: context.seq, createdAt: context.now } } }),
    })
    if (result.status !== 'committed') {
        throw new Error(`The peer commit ended ${result.status}.`)
    }
}


// ---------------------------------------------------------------- the run harness

let editSeed = 1000

/**
 * Writes `note` into the first task preset of a store2 profile as a new unit, so the profile's state and manifest change and
 * the folder holds no leaf for it yet. `restore` commits it as a tree-replacing write does.
 */
export async function editPreset(backend: MemoryBackend, note: string, how: 'save' | 'restore' = 'save'): Promise<void> {
    const { classifyCommitRead } = await import('src/ts/storage/store2/commitKey')
    const { decodeFrame, encodeUnit, keyOfTail, readUnit, refOfFrame, UNIT_TYPE } = await import('src/ts/storage/store2/format')
    const { committerOf, createClock } = await import('src/ts/storage/tests/store2/commitFixtures')
    // A seed of its own per edit, so that no edit mints a unit key another one took.
    const committer = committerOf(backend, createClock(), ++editSeed)
    const read = await committer.readCommit()
    const classified = classifyCommitRead(read)
    if (classified.status !== 'parsed' || classified.value.current === null) {
        throw new Error('The commit key names no current manifest.')
    }
    const from = classified.value.current.key
    const manifest = readUnit((await backend.readUnits([from])).get(from) as Uint8Array, UNIT_TYPE.manifest)
    if (manifest.status !== 'ok') {
        throw new Error('The current manifest does not parse.')
    }
    const body = manifest.value.body as Manifest
    const [first, ...rest] = body.fixed.taskPresets ?? []
    const unitKey = keyOfTail(first[0])
    const stored = (await backend.readUnits([unitKey])).get(unitKey)
    const frame = stored === undefined ? null : decodeFrame(stored)
    if (frame === null || frame.status !== 'ok') {
        throw new Error('The first task preset does not parse.')
    }
    const preset = JSON.parse(new TextDecoder().decode(frame.payload)) as Record<string, unknown>
    const result = await committer.commit(read, {
        newUnits: 2, ...(how === 'restore' ? { label: 'import', force: true } : {}), carry: { from, units: 0 },
        build: context => {
            const key = context.mint.unit()
            const bytes = encodeUnit(frame.type, { ...preset, note } as never)
            return {
                units: [{ key, bytes }],
                manifest: {
                    key: context.mint.manifest(),
                    body: { ...body, fixed: { ...body.fixed, taskPresets: [refOfFrame(key, bytes), ...rest] }, seq: context.seq, createdAt: context.now },
                },
            }
        },
    })
    if (result.status !== 'committed') {
        throw new Error(`The edit ended ${result.status}.`)
    }
}

export interface RunWorld extends PullWorld {
    /** One Sync of this PC; `overrides` replace deps for this run. It asserts that no two native calls overlapped. */
    sync(answer?: SyncAnswer, overrides?: Partial<PullDeps>): Promise<SyncResult>
    /** B edits its store and pushes: a new root on top of its last one. Returns its snap id. */
    advanceB(note: string): Promise<string>
}

/** The pull world with a `syncRun` of this PC. Its snap ids are its own, apart from those B pushes under. */
export async function runWorld(spec: PullWorldSpec = {}): Promise<RunWorld> {
    const { clearLandedPageForTests } = await import('../pullCommit')
    // A new page: a pull an earlier world of the same test landed does not count here.
    clearLandedPageForTests()
    const world = await pullWorld(spec)
    const { syncRun } = await import('../syncRun')
    let snaps = 100
    const deps: PullDeps = { ...world.deps, newSnapId: () => snapIdOf(++snaps) }
    return Object.assign(world, {
        deps,
        sync: async (answer?: SyncAnswer, overrides: Partial<PullDeps> = {}) => {
            const result = await syncRun({
                slots: world.native, session: world.native, password: PUSH_PASSWORD, deps: { ...deps, ...overrides },
                slotOptions: { kdf: cheapKdf }, ...(answer === undefined ? {} : { answer }),
            })
            if (world.native.overlapped) {
                throw new Error('Two native calls overlapped.')
            }
            return result
        },
        advanceB: async (note: string) => await world.pushOnB(async b => { await editPreset(b.backend, note) }),
    })
}

/** A run world whose PC has pulled B's root, so it has a base and nothing to push; the page is a new one. */
export async function syncedWorld(spec: PullWorldSpec = {}): Promise<RunWorld> {
    const world = await runWorld(spec)
    const pulled = await world.pull()
    if (pulled.kind !== 'pulled') {
        throw new Error(`The first pull ended ${pulled.kind}.`)
    }
    const { clearLandedPageForTests } = await import('../pullCommit')
    clearLandedPageForTests()
    return world
}

// ---------------------------------------------------------------- reading a run

export function askOfResult(result: SyncResult): SyncAsk {
    if (result.kind !== 'ask') {
        throw new Error(`Expected a question, got ${JSON.stringify(result)}`)
    }
    return result.ask
}

export function didOf(result: SyncResult): SyncDid {
    if (result.kind !== 'done') {
        throw new Error(`Expected a completed run, got ${JSON.stringify(result)}`)
    }
    return result.did
}

export function stopOfResult(result: SyncResult): SyncStop {
    if (result.kind !== 'stopped') {
        throw new Error(`Expected a stop, got ${JSON.stringify(result)}`)
    }
    return result.stop
}

export const mineAnswer = (ask: SyncAsk): SyncAnswer => ({ act: 'mine', fingerprint: ask.fingerprint })

export const useAnswer = (ask: SyncAsk, snapId: string): SyncAnswer => ({ act: 'use', snapId, fingerprint: ask.fingerprint })

/** The record as its bytes, the tables and the whole folder with its contents, to compare after a run that must write nothing. */
export function folderSnapshot(world: PullWorld): unknown {
    const { native } = world
    const bytes = (value: Uint8Array | null): string | null => (value === null ? null : hex(value))
    return {
        record: JSON.stringify(native.record),
        tables: [...native.tables].map(([gen, table]) => [gen, bytes(table)]),
        roots: [...native.roots.values()].map(root => [root.snapId, root.state, bytes(root.plain)]),
        objects: [...native.objects].map(([oid, held]) => [oid, held.kind, bytes(held.plain)]),
        stages: [...native.stageDirs].map(([snapId, dir]) => [snapId, [...dir.keys()]]),
    }
}

/** The tips of the folder over every ok root in it. */
export function tipsInFolder(world: PullWorld): string[] {
    const roots = [...world.native.roots.values()].flatMap(root => {
        const got = root.plain === null || root.state !== 'ok' ? null : classifyRoot(root.plain, { snapId: root.snapId, folderId: world.native.folderId })
        return got?.status === 'ok'
            ? [{ snapId: root.snapId, status: 'ok' as const, lineage: got.root.lineage, supersedes: got.root.supersedes }]
            : []
    })
    return tipsOf(roots).map(root => root.snapId)
}

/** A root encoded from `like` under `snapId` with these links, planted as a second writer would leave it. */
export function forgeRoot(
    world: PullWorld, like: RootBody, snapId: string, links: { lineage?: string[], supersedes?: string[] } = {},
    change: (root: RootBody) => void = () => {},
): string {
    const root = structuredClone(like)
    root.snapId = snapId
    root.lineage = links.lineage ?? []
    root.parent = root.lineage[0] ?? null
    root.supersedes = links.supersedes ?? []
    change(root)
    world.native.plantRoot(snapId, encodeRoot(root))
    return snapId
}

/** A Sync that is killed at `point`, and the next page. */
export async function killedSync(world: RunWorld, point: string, answer?: SyncAnswer): Promise<void> {
    const { clearLandedPageForTests } = await import('../pullCommit')
    world.native.crashAt(point)
    let crashed: unknown = null
    try {
        await world.sync(answer)
    } catch (error) {
        crashed = error
    }
    world.native.restart()
    clearLandedPageForTests()
    if (!(crashed instanceof CrashError)) {
        throw new Error(`The run did not reach ${point}: ${String(crashed)}`)
    }
}

/** The body of the current manifest of this PC's store. */
export async function manifestBodyOf(world: PullWorld): Promise<Manifest> {
    const { classifyCommitRead } = await import('src/ts/storage/store2/commitKey')
    const { readUnit, UNIT_TYPE } = await import('src/ts/storage/store2/format')
    const classified = classifyCommitRead(await (world.deps.committer as Committer).readCommit())
    if (classified.status !== 'parsed' || classified.value.current === null) {
        throw new Error('The commit key names no current manifest.')
    }
    const key = classified.value.current.key
    const parsed = readUnit((await world.a.backend.readUnits([key])).get(key) as Uint8Array, UNIT_TYPE.manifest)
    if (parsed.status !== 'ok') {
        throw new Error('The current manifest does not parse.')
    }
    return parsed.value.body as Manifest
}

/** A restore of an earlier content of this PC's store: a tree-replacing commit that names that content's units again. */
export async function restoreManifest(world: PullWorld, earlier: Manifest): Promise<void> {
    await commitManifest(world, () => earlier, 'restore')
}

// ---------------------------------------------------------------- unfinished pulls

/** A Sync cut at `point`, whatever the run makes of the cut, and the next page. */
export async function cutSync(world: RunWorld, point: string, answer?: SyncAnswer, overrides: Partial<PullDeps> = {}): Promise<void> {
    const { clearLandedPageForTests } = await import('../pullCommit')
    world.native.crashAt(point)
    try {
        await world.sync(answer, overrides)
    } catch (error) {
        if (!(error instanceof CrashError)) {
            throw error
        }
    }
    world.native.restart()
    clearLandedPageForTests()
}

/** A pull of B's first root cut at `point`, and the next page. */
export async function cutPull(world: PullWorld, point: string): Promise<void> {
    const { clearLandedPageForTests } = await import('../pullCommit')
    world.native.crashAt(point)
    try {
        await world.pull()
    } catch (error) {
        if (!(error instanceof CrashError)) {
            throw error
        }
    }
    world.native.restart()
    clearLandedPageForTests()
}

export interface TargetWorld {
    readonly world: RunWorld
    /** B's first root, which this PC's base is, as a body to plant further roots from. */
    readonly like: RootBody
    /** The root B pushed on top of it, which the next Sync pulls without a question. */
    readonly target: string
}

export async function targetWorld(spec: PullWorldSpec = {}): Promise<TargetWorld> {
    const world = await syncedWorld(spec)
    const like = rootOf(world.b, world.snapId)
    return { world, like, target: await world.advanceB('one') }
}

/** A root of `like` on top of the folder's first sync with an inlay of its own, so that its pull has an object to fetch; its oid. */
export function ownInlayRoot(held: TargetWorld, snapId: string): Uint8Array {
    const { world, like } = held
    const bytes = new TextEncoder().encode(`an inlay of ${snapId}`)
    const plain = encodeInlayPlain({ id: 'new.png', repr: 'blob', mime: 'image/png', fields: {} }, bytes)
    const oid = oidOf(world.b.kId, 4, plain)
    world.native.plantObject(oid, 4, plain)
    const items: BucketItem[] = [{ key: 'new.png', oid, size: plain.length }]
    const buckets = buildBuckets(world.b.kId, 'inlays', items)
    for (const bucket of buckets) {
        world.native.plantObject(bucket.oid, 6, bucket.body)
    }
    forgeRoot(world, like, snapId, { lineage: [world.snapId] }, root => { root.inlays = buckets.map(bucket => id32ToText(bucket.oid)) })
    return oid
}

export type UnfinishedPhase = 'pending' | 'committing' | 'landed'

/** Where each phase is cut: before the commit, after a commit that is not recorded as landed, and after that record. */
export const CUT_AT: Readonly<Record<UnfinishedPhase, string>> = {
    pending: 'before:pullCommitting', committing: 'before:pullLanded', landed: 'after:pullLanded',
}

/** A commit that answers that it does not know, and commits nothing: the record stays `committing`. */
export function unknownCommit(world: PullWorld): Partial<PullDeps> {
    const committer = world.deps.committer as Committer
    return { committer: { ...committer, commit: async () => ({ status: 'unknown' }) as unknown as CommitResult } }
}

/**
 * The pull's own commit under a bulk marker: the marker takes one `seq` and the commit over the standing marker the next, so
 * the commit's stamp is at `baseSeq` plus 2.
 */
export function bulkCommit(world: PullWorld, killed = false): Partial<PullDeps> {
    const committer = world.deps.committer as Committer
    return {
        committer: {
            ...committer,
            commit: async (read, request) => {
                const opened = await committer.openHeldBulk?.(read, { label: 'import' })
                if (opened?.status !== 'opened') {
                    throw new Error('The bulk marker was not set.')
                }
                const result = await committer.commit(opened.read, request)
                if (result.status !== 'committed') {
                    throw new Error(`The commit over the marker ended ${result.status}.`)
                }
                if (killed) {
                    throw new CrashError('after the bulk commit')
                }
                return result
            },
        },
    }
}

export const bulkCommitThenKill = (world: PullWorld): Partial<PullDeps> => bulkCommit(world, true)

/** The key of this PC's current manifest, to restore later as the in-app restore does. */
export async function currentManifestKey(world: PullWorld): Promise<string> {
    const { classifyCommitRead } = await import('src/ts/storage/store2/commitKey')
    const classified = classifyCommitRead(await (world.deps.committer as Committer).readCommit())
    if (classified.status !== 'parsed' || classified.value.current === null) {
        throw new Error('The commit key names no current manifest.')
    }
    return classified.value.current.key
}

export async function restorePointOf(world: PullWorld, manifestKey: string): Promise<void> {
    const committer = world.deps.committer as Committer
    const result = await committer.restore(await committer.readCommit(), manifestKey)
    if (result.status !== 'committed') {
        throw new Error(`The restore ended ${JSON.stringify(result)}.`)
    }
}

/** This PC's store as it is now; calling the result puts every entry back, so that its `seq` goes back with it. */
export function storeCopy(world: PullWorld): () => void {
    const held = world.a.backend.snapshot()
    return () => {
        for (const key of world.a.backend.snapshot().keys()) {
            if (!held.has(key)) {
                world.a.backend.poke(key, null)
            }
        }
        for (const [key, bytes] of held) {
            world.a.backend.poke(key, bytes)
        }
    }
}

export const finishAnswer = (ask: SyncAsk): SyncAnswer => ({ act: 'finish', fingerprint: ask.fingerprint })

// ---------------------------------------------------------------- characters and chats

/** The current manifest of a profile and the entries of all its shards, in shard order. */
async function shardsOf(backend: MemoryBackend): Promise<{ from: string, body: Manifest, entries: ShardEntry[] }> {
    const { classifyCommitRead } = await import('src/ts/storage/store2/commitKey')
    const { keyOfTail, readUnit, UNIT_TYPE } = await import('src/ts/storage/store2/format')
    const classified = classifyCommitRead(await backend.readCommit())
    if (classified.status !== 'parsed' || classified.value.current === null) {
        throw new Error('The commit key names no current manifest.')
    }
    const from = classified.value.current.key
    const read = async <T>(key: string, type: Parameters<typeof readUnit>[1]): Promise<T> => {
        const parsed = readUnit((await backend.readUnits([key])).get(key) as Uint8Array, type)
        if (parsed.status !== 'ok') {
            throw new Error(`The unit ${key} does not parse.`)
        }
        return parsed.value.body as unknown as T
    }
    const body = await read<Manifest>(from, UNIT_TYPE.manifest)
    const entries: ShardEntry[] = []
    for (const ref of body.shards) {
        entries.push(...(await read<{ entries: ShardEntry[] }>(keyOfTail(ref[0]), UNIT_TYPE.shard)).entries)
    }
    return { from, body, entries }
}

export async function shardEntriesOf(backend: MemoryBackend): Promise<ShardEntry[]> {
    return (await shardsOf(backend)).entries
}

/** Writes a new chat core holding `name` and answers its ref. */
export type AddChatCore = (name: string) => Ref

/**
 * Commits the characters of a profile as `change` leaves them: every entry goes into the first shard, the others are written
 * empty, and `addCore` mints a chat core. `restore` commits it as a tree-replacing write does.
 */
export async function editShards(
    backend: MemoryBackend, change: (entries: ShardEntry[], addCore: AddChatCore) => ShardEntry[], how: 'save' | 'restore' = 'save',
): Promise<void> {
    const { encodeUnit, refOfFrame, UNIT_TYPE } = await import('src/ts/storage/store2/format')
    const { committerOf, createClock } = await import('src/ts/storage/tests/store2/commitFixtures')
    const { from, body, entries } = await shardsOf(backend)
    const committer = committerOf(backend, createClock(), ++editSeed)
    const read = await committer.readCommit()
    // The build must hold exactly the declared number of units, so the change is run once first to count its chat cores.
    let cores = 0
    change(structuredClone(entries), () => (cores++, ['', 0, 0]))
    const result = await committer.commit(read, {
        newUnits: cores + body.shards.length + 1, ...(how === 'restore' ? { label: 'import', force: true } : {}), carry: { from, units: 0 },
        build: context => {
            const units: { key: string, bytes: Uint8Array }[] = []
            const add = (type: Parameters<typeof encodeUnit>[0], unit: object): Ref => {
                const key = context.mint.unit()
                const bytes = encodeUnit(type, unit as never)
                units.push({ key, bytes })
                return refOfFrame(key, bytes)
            }
            const next = change(structuredClone(entries), name => add(UNIT_TYPE.chatCore, { v: 1, f: { name } }))
            const shards = body.shards.map((_, index) => add(UNIT_TYPE.shard, { v: 1, entries: index === 0 ? next : [] }))
            return { units, manifest: { key: context.mint.manifest(), body: { ...body, shards, seq: context.seq, createdAt: context.now } } }
        },
    })
    if (result.status !== 'committed') {
        throw new Error(`The edit ended ${result.status}.`)
    }
}

/** Writes a new unit body and answers its ref. */
export type AddUnit = (type: UnitType, body: object) => Ref

/**
 * Commits the characters of a profile as `change` leaves them, each entry in the shard it is in: a shard with no change keeps
 * its Ref. `change` edits the entries in place and may not add or remove one. `restore` commits as a tree-replacing write does.
 */
export async function editEntries(
    backend: MemoryBackend, change: (entries: ShardEntry[], add: AddUnit) => void, how: 'save' | 'restore' = 'save',
): Promise<void> {
    const { encodeUnit, keyOfTail, readUnit, refOfFrame, UNIT_TYPE } = await import('src/ts/storage/store2/format')
    const { committerOf, createClock } = await import('src/ts/storage/tests/store2/commitFixtures')
    const { from, body } = await shardsOf(backend)
    const shards: ShardEntry[][] = []
    for (const ref of body.shards) {
        const key = keyOfTail(ref[0])
        const parsed = readUnit((await backend.readUnits([key])).get(key) as Uint8Array, UNIT_TYPE.shard)
        if (parsed.status !== 'ok') {
            throw new Error(`The shard ${key} does not parse.`)
        }
        shards.push((parsed.value.body as unknown as { entries: ShardEntry[] }).entries)
    }
    const changedBy = (add: AddUnit): { next: ShardEntry[][], changed: number[] } => {
        const next = structuredClone(shards)
        change(next.flat(), add)
        return { next, changed: next.flatMap((held, index) => (canonicalJson(held) === canonicalJson(shards[index]) ? [] : [index])) }
    }
    const committer = committerOf(backend, createClock(), ++editSeed)
    const read = await committer.readCommit()
    // The build must hold exactly the declared number of units, so the change is run once first to count them.
    let added = 0
    const counted = changedBy(() => (added++, ['', 0, 0])).changed.length
    const result = await committer.commit(read, {
        newUnits: added + counted + 1, ...(how === 'restore' ? { label: 'import', force: true } : {}), carry: { from, units: 0 },
        build: context => {
            const units: { key: string, bytes: Uint8Array }[] = []
            const add: AddUnit = (type, unit) => {
                const key = context.mint.unit()
                const bytes = encodeUnit(type, unit as never)
                units.push({ key, bytes })
                return refOfFrame(key, bytes)
            }
            const { next, changed } = changedBy(add)
            const refs = body.shards.map((ref, index) => (
                changed.includes(index) ? add(UNIT_TYPE.shard, { v: 1, entries: next[index] }) : ref
            ))
            return { units, manifest: { key: context.mint.manifest(), body: { ...body, shards: refs, seq: context.seq, createdAt: context.now } } }
        },
    })
    if (result.status !== 'committed') {
        throw new Error(`The edit ended ${result.status}.`)
    }
}
