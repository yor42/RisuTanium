import { invoke } from '@tauri-apps/api/core'
import { bytesToBase64, isAndroidTransport, WRITE_CHUNK_BYTES } from '../../storage/tauriByteTransport'
import { tauriAddressableViolation, tauriCreatableViolation, utf8ByteLength, type FilePlatform } from '../../storage/store/keyRules'
import { isId26 } from './objectIds'

/**
 * The page's side of the sync folder's slot commands (#410, `slots.rs`). The folder rules live
 * in Rust (the marker, the slot classes, the prune guard); this module only carries bytes and
 * ids across. Every failure is a bare code string from Rust, never a path. Nothing calls it
 * from the UI yet.
 */

export type MarkerName = 'absent' | 'ok' | 'newer' | 'damaged'

export interface SlotEntry {
    readonly slotId: string
    readonly created: number
    readonly replaces: string | null
    /** Base64 of the 220 slot bytes. */
    readonly bytes: string
}

export interface SlotsListReply {
    readonly marker: MarkerName
    readonly copies: boolean
    readonly folderId: string | null
    readonly created: number | null
    /** Candidates, newest first; empty unless the marker is ok. */
    readonly slots: readonly SlotEntry[]
    readonly newerPresent: boolean
    readonly damagedPresent: boolean
    readonly tooMany: boolean
    /** Set by a phone's folder only: a password change must not delete the old key files. */
    readonly keepsOldSlots?: boolean
}

export type InitBeginState = 'fresh' | 'leftoverData' | 'markerOk' | 'markerNewer' | 'markerDamaged'

export interface InitBeginReply {
    readonly state: InitBeginState
    readonly folderId: string | null
    readonly slotId: string | null
}

export type InitCommitState = 'created' | 'joinExisting' | 'leftoverData' | 'markerNewer' | 'markerDamaged'

export interface PruneReply {
    readonly deleted: readonly string[]
    readonly sizeChanged: readonly string[]
}

/** The commands, injectable so a test drives the page logic against a fake folder. */
export interface SyncNative {
    slotsList(): Promise<SlotsListReply>
    initBegin(): Promise<InitBeginReply>
    initCommit(slot: Uint8Array, folderId: string, slotId: string): Promise<{ readonly state: InitCommitState }>
    slotPublish(slot: Uint8Array): Promise<{ readonly flushed: boolean }>
    slotsPrune(keep: string): Promise<PruneReply>
}

// ---------------------------------------------------------------- the key session (S3b)

/** A bare lower-case code Rust answered with (`busy`, `session-gone`, `newer`, `not-fast-forward`, ...), never a path. */
export class SyncNativeError extends Error {
    readonly code: string

    constructor(code: string) {
        super(code)
        this.name = 'SyncNativeError'
        this.code = code
    }
}

const WIRE_CODE = /^[a-z-]+$/

/** Runs one command; a rejection that is a bare code becomes a `SyncNativeError`, anything else passes through. */
async function command<T>(run: () => Promise<T>): Promise<T> {
    try {
        return await run()
    } catch (error) {
        if (typeof error === 'string' && WIRE_CODE.test(error)) {
            throw new SyncNativeError(error)
        }
        throw error
    }
}

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }

export type RootStateName = 'ok' | 'damaged' | 'newer'

export interface ViewRootReply {
    readonly snapId: string
    readonly state: RootStateName
    readonly row: string | null
    readonly size: number
    /** The authenticated plaintext of an ok root. */
    readonly plain: Uint8Array | null
    readonly sightings: number | null
    /** When a damaged root was first seen, in ms; null for one the run has no entry for. */
    readonly firstSeen: number | null
}

export interface ViewProblemReply {
    readonly pack: string
    readonly row: string
    readonly sightings: number | null
    readonly firstSeen: number | null
}

export interface ViewReply {
    readonly roots: readonly ViewRootReply[]
    readonly damagedIndexes: readonly ViewProblemReply[]
    readonly newerIndexes: readonly ViewProblemReply[]
    readonly shortIndexes: readonly string[]
    readonly completePacks: number
    readonly objects: number
    readonly blocked: number
    /** Any newer root or index. */
    readonly newer: boolean
    /** Stray copies of the marker in the folder's top level. */
    readonly markerCopies: number
}

export type ObjRead =
    | { readonly status: 'ok', readonly oid: Uint8Array, readonly kind: number, readonly plain: Uint8Array }
    | { readonly status: 'missing' | 'damaged' | 'deferred' | 'tooLarge', readonly oid: Uint8Array }

export interface NeedItem {
    readonly oid: Uint8Array
    /** Whether R holds the oid. */
    readonly inR: boolean
}

/** The answer codes of a put call, per object. */
export const PUT_OK = 0
export const PUT_MISMATCH = 1
export const PUT_INTERNAL = 2
export const PUT_TOO_LARGE = 3
export const PUT_UNREADABLE = 4
export const PUT_CHANGED = 5
/** The object was in a pack that had to be abandoned: send it again. */
export const PUT_RETURNED = 6

export interface PutResult {
    readonly status: number
    readonly oid: Uint8Array
}

/** The owner of an answer that names no request of the call: an object an abandoned pack handed back. */
export const HELD_OWNER = 0xffffffff

/** One answer of `putAssets`: the ordinal of the request it answers, or `HELD_OWNER`. */
export interface AssetPutResult extends PutResult {
    readonly owner: number
}

export interface ObjFrame {
    readonly kind: number
    readonly oid: Uint8Array
    readonly plain: Uint8Array
}

export interface AssetReq {
    /** A literal asset is hashed by Rust; a hash-named one's oid is the one its name stands for. */
    readonly literal: boolean
    readonly oid: Uint8Array
    readonly key: string
}

export interface HashResult {
    readonly status: number
    readonly oid: Uint8Array
    readonly size: number
}

export type BaseReadStatus = 'ok' | 'missing' | 'damaged'
export type BaseTableState = 'none' | 'ok' | 'missing' | 'damaged'

/** What `base_read` answered: the raw summary JSON of a parsed record and the table bytes of an ok table. */
export interface BaseReadReply {
    readonly status: BaseReadStatus
    readonly summary: unknown
    readonly table: Uint8Array
}

export interface RecoverReply {
    /** `none`, `absent`, `verify-failed` or `present`. */
    readonly action: string
    readonly snapId: string | null
    readonly packs: number
    readonly tablesRemoved: number
    readonly tempsRemoved: number
    /** The stage directories no pending pull names that the run removed (N9). */
    readonly stagesRemoved: number
}

// ---------------------------------------------------------------- the sweep and the clean-up (#410 S6)

/** Why a sweep left the files: the first reason that holds. */
export type SweepStop =
    | 'newer' | 'set-up-twice' | 'delete-rules' | 'clock' | 'io' | 'blocked' | 'vanished' | 'no-head' | 'absence'
    | 'damaged-root' | 'damaged-index' | 'arriving' | 'incomplete' | 'not-verified'
/** Why the roots stayed. */
export type RetentionStop =
    | 'newer' | 'set-up-twice' | 'delete-rules' | 'io' | 'blocked' | 'vanished' | 'damaged-root' | 'no-head' | 'not-verified'
/** Why a clean-up offers or does nothing. With items in the list, a stop closes only the deletes. */
export type CleanStop = Exclude<SweepStop, 'not-verified'> | 'record'

/** A sync a reply names, as its root body says. */
export interface NamedSync {
    readonly snapId: string
    readonly device: string
    readonly createdAt: number
}

/** A sync with something it names missing. */
export interface SyncGap extends NamedSync {
    readonly count: number
}

export interface Tally {
    readonly deleted: number
    readonly failed: number
}

/** The files that have an age and stayed. */
export interface Waiting {
    readonly count: number
    readonly bytes: number
}

export interface SweepReply {
    /** `phone`: a phone's folder is never cleaned. */
    readonly stop: SweepStop | 'phone' | null
    readonly retention: Tally & { readonly stop: RetentionStop | null }
    readonly packs: Tally
    readonly halves: Tally
    readonly temps: Tally
    readonly freedBytes: number
    readonly deadBytes: number
    readonly waiting: Waiting
    /** The sync behind a `clock` or `delete-rules` stop. */
    readonly by: NamedSync | null
    readonly gaps: readonly SyncGap[]
    /** Whether the local list took a line for every delete, or none was needed. */
    readonly logged: boolean
}

export type CleanKind = 'root' | 'index' | 'pack' | 'half' | 'temp' | 'stray'

/** One file, or one pack pair, the user may choose. */
export interface CleanItem {
    readonly kind: CleanKind
    /** The file name without a path; for a pair the `.rtp`. */
    readonly name: string
    /** The size of the file, for a pair of its first file. */
    readonly size: number
    /** The bytes of every file of the item. */
    readonly bytes: number
    readonly firstSeen: number
    /** For a root: `bytes` when it does not open, `body` when this build refuses what is in it. */
    readonly why: 'bytes' | 'body' | null
}

/** A copy of a root that is not here: it is never offered. */
export interface HeldFile {
    readonly name: string
    readonly size: number
}

export interface CleanListReply {
    readonly stop: CleanStop | null
    readonly by: NamedSync | null
    readonly items: readonly CleanItem[]
    readonly held: readonly HeldFile[]
    /** Null on a stop for everything: nothing is offered as waiting before a Sync has looked. */
    readonly waiting: Waiting | null
    readonly gaps: readonly SyncGap[]
}

export interface CleanApplyReply {
    readonly stop: CleanStop | null
    readonly by: NamedSync | null
    readonly moved: number
    readonly deleted: number
    readonly failed: number
    /** Chosen items that were not done because they are no longer what was shown. */
    readonly skipped: number
    readonly freedBytes: number
    readonly logged: boolean
}

// ---------------------------------------------------------------- Check and repair (#410 S6)

/** Why a Check did not start. A walk that ended early is the code `io`, as any command's failure. */
export type CheckStop = 'newer' | 'set-up-twice'

export interface CheckBeginReply {
    readonly stop: CheckStop | null
    /** The oids to check, those with no place in the folder included. */
    readonly objects: number
    /** The bytes the steps will read. */
    readonly bytes: number
    /** Not everything in use could be named, so the lists may miss something. */
    readonly incomplete: boolean
}

/** One step of a Check. The three lists, of oid texts, are empty until `done`. */
export interface CheckStepReply {
    readonly done: boolean
    /** The bytes this step dealt with. */
    readonly bytes: number
    /** The oids whose every place was read, or that have none, over the steps so far. */
    readonly checked: number
    /** Oids with a place that failed to open and none that read well. */
    readonly damaged: readonly string[]
    /** Oids with no place at all. */
    readonly missing: readonly string[]
    /** Oids with a place that could not be read now; they are in neither list above. */
    readonly unchecked: readonly string[]
}

// ---------------------------------------------------------------- the pull's commands (#410 S4a)

/** What a ref of a pull names: a store asset key, an inlay id or a side id. */
export type PullRefKind = 'asset' | 'inlay' | 'side'

/** The root a pull fetches. */
export interface PullTarget {
    readonly state: string
    readonly manifestOid: string
}

/** What the target left out, and this PC's value for it when the pull decided (`null` when this PC holds none). */
export interface PullOmitted {
    readonly kind: PullRefKind
    readonly ref: string
    readonly oid: string | null
}

/** This PC as the pull decided: its state and manifest, the store sequence the decision read, its side oids (`unreadable` for a side it could not read) and the omitted refs. */
export interface PullPre {
    readonly state: string
    readonly manifestOid: string
    readonly baseSeq: number
    readonly sides: Readonly<Record<string, string>>
    readonly omitted: readonly PullOmitted[]
}

/** An item this PC holds that the pull will replace after its commit. */
export interface PullReplacing {
    readonly ref: string
    readonly kind: PullRefKind
    readonly preOid: string | null
    readonly targetOid: string
}

/** How far a pull pending has got, as `over` names it. */
export type PullPhase = 'pending' | 'committing' | 'landed'

/** The pending pull a begin replaces in its own record write. */
export interface OverPull {
    readonly kind: 'pull'
    readonly snapId: string
    readonly phase: PullPhase
}

/** The pending push a `pull_begin` replaces. */
export interface OverPush {
    readonly kind: 'push'
    readonly snapId: string
}

/** What `pull_begin` may replace: a pull pending, a push pending or a damaged record. */
export type BeginOver = OverPull | OverPush | 'damaged'
/** What `push_begin` may replace; it takes a `choice` when it names one. */
export type PushOver = OverPull | 'damaged'

/** A half-written side store: the whole copy it stands for and the value the page last saw (`at` null: not known). */
export interface HeldSide {
    readonly target: string
    readonly at: string | null
}

export type HeldSides = Readonly<Record<string, HeldSide>>

export interface PullBeginBody {
    readonly snapId: string
    readonly target: PullTarget
    readonly pre: PullPre
    /** Opaque to Rust, but for its `snapId` at the base advance. */
    readonly choice?: JsonValue
    readonly over?: BeginOver
    /** Replaces the record's held sides. */
    readonly held?: HeldSides
}

/** What the commit adopts as the base, written with `committing` in one record write (N16): the state digest, the lineage, the staged omitted-units list (`null`: none) and the superseded ids. */
export interface PullCommitting {
    readonly baseState: string
    readonly lineage: readonly string[]
    readonly omittedList: string | null
    /** What the target root superseded, adopted by the base advance; absent is none. */
    readonly supersedes?: readonly string[]
}

/** The (kind, ref) of an item the pull replaces; `pull_item_failed` counts a failure on its entry (N20). */
export interface PullItem {
    readonly kind: PullRefKind
    readonly ref: string
}

/** `locate` per oid: where an index entry says it is, or that it is not there or only in locations already known bad. */
export type LocateReply =
    | { readonly status: 'ok', readonly oid: Uint8Array, readonly kind: number, readonly plainLen: number, readonly len: number }
    | { readonly status: 'missing' | 'bad-only', readonly oid: Uint8Array }

export interface StageReply {
    readonly status: 'staged' | 'missing' | 'damaged'
    readonly oid: Uint8Array
}

/** One authenticated chunk of a staged object, or why there is none. */
export type StageReadReply =
    | { readonly status: 'ok', readonly plain: Uint8Array }
    | { readonly status: 'missing' | 'damaged' }

/** The plaintext length of a staged object, as its stage file records it, or why there is none. */
export type StageLenReply =
    | { readonly status: 'ok', readonly plainLen: number }
    | { readonly status: 'missing' | 'damaged' }

/**
 * What an asset key holds in this PC's app data: nothing, a file, a folder, or `cannot-hold`: no entry can exist at the key's
 * path and none can be created there. That is a path the host cannot name (over its name or path limit, or on Windows a device
 * path), a key under a file, under a link that leads nowhere or to a file, or a link at the key.
 */
export type ProbeAnswer = 'absent' | 'file' | 'folder' | 'cannot-hold'

/**
 * What `pull_flush` (N24) answers per entry: `flushed` (the file's data, or every file and folder of the tree, and every folder
 * from its parent up to the app data root are synced), `absent` (nothing is at the key; nothing was synced) or `failed`. Only
 * `flushed` lets a commit write follow; `absent` and `failed` are both a flush that did not happen.
 */
export type FlushAnswer = 'flushed' | 'absent' | 'failed'

/** The free bytes of the two file systems a pull writes to and of the sync folder's; `null` for one that cannot be read. */
export interface PullFree {
    readonly appDir: number | null
    readonly stage: number | null
    readonly folder: number | null
}

/** Oids per request of `locate`, `leaf_head` and `stage_objects` and of the pull's own `read_objects` calls; at most Rust's `MAX_REQUEST_OIDS` (N15). */
export const PULL_OID_BATCH = 512
/** The longest key any sync_folder command takes, in UTF-8 bytes (Rust's `KEY_CAP`). */
export const KEY_CAP = 4096
/** The largest body `pull_probe_keys` takes (Rust's `PROBE_BODY_CAP`). */
export const PROBE_BODY_CAP = 4 * 1024 * 1024
/** The most keys one `pull_probe_keys` request holds (Rust's `MAX_REQUEST_OIDS`). */
export const PROBE_MAX_KEYS = 65_536

/** The commands of an open key session, token-bound; the page issues them one at a time. */
export interface SyncSessionNative {
    /** `kId || kEnc` goes to Rust as one byte body; the page wipes its own byte arrays, though not the text a phone sends. */
    sessionOpen(kId: Uint8Array, kEnc: Uint8Array, folderId: string): Promise<{ readonly token: number, readonly newlyBound: boolean }>
    /** `discard` drops the dirty base record: set after a stop only the page can decide (a `newer` stop writes nothing). */
    sessionClose(token: number, discard?: boolean): Promise<void>
    view(token: number): Promise<ViewReply>
    readObjects(token: number, oids: readonly Uint8Array[]): Promise<ObjRead[]>
    need(token: number, items: readonly NeedItem[]): Promise<boolean[]>
    baseRead(token: number): Promise<BaseReadReply>
    recover(token: number): Promise<RecoverReply>
    /** Cleans the folder after this session's verified push; `not-verified` otherwise. */
    sweep(token: number): Promise<SweepReply>
    cleanList(token: number): Promise<CleanListReply>
    /** `items` are the listed items unchanged; Rust lists anew and acts on those it still finds. */
    cleanApply(token: number, items: readonly CleanItem[]): Promise<CleanApplyReply>
    /** Lists what a Check will read. Any begin of a push, pull or repair drops the list. */
    checkBegin(token: number): Promise<CheckBeginReply>
    /** Reads the next part of the list; `order` without one. */
    checkStep(token: number): Promise<CheckStepReply>
    /** `over` needs a `choice`; `held` replaces the record's held sides and `mark` is what the advance adopts. */
    pushBegin(token: number, snapId: string, choice?: JsonValue, over?: PushOver, held?: HeldSides, mark?: string): Promise<{ readonly carried: number }>
    putObjects(token: number, frames: readonly ObjFrame[]): Promise<PutResult[]>
    objOpen(token: number, kind: number, oid: Uint8Array, plainLen: number): Promise<PutResult[]>
    objWrite(token: number, bytes: Uint8Array): Promise<PutResult[]>
    objClose(token: number): Promise<PutResult[]>
    hashAssets(token: number, reqs: readonly AssetReq[]): Promise<HashResult[]>
    putAssets(token: number, reqs: readonly AssetReq[]): Promise<AssetPutResult[]>
    /** `baseState` null keeps the state a root-only publish recorded. */
    pushPrepare(token: number, table: Uint8Array, baseState: string | null): Promise<{ readonly tableGen: number }>
    pushPublishRoot(token: number, body: Uint8Array): Promise<void>
    pushVerify(token: number, closure: readonly Uint8Array[]): Promise<void>
    pushAdvance(token: number): Promise<void>
    repairBegin(token: number): Promise<void>
    /** `table` is the table without the rotted tails, or empty. */
    repairEnd(token: number, table: Uint8Array): Promise<void>
    // ---- the pull (#410 S4a); every list is split at `PULL_OID_BATCH` and joined in request order
    locate(token: number, oids: readonly Uint8Array[]): Promise<LocateReply[]>
    /** An `ok` answer carries the first bytes of the plaintext (`plain`), only after the whole oid matched. */
    leafHead(token: number, oids: readonly Uint8Array[]): Promise<ObjRead[]>
    stageObjects(token: number, snapId: string, oids: readonly Uint8Array[]): Promise<StageReply[]>
    /** `plainLen` is the object's size: an ok chunk that is empty or longer is `internal`. */
    stageRead(token: number, snapId: string, oid: Uint8Array, chunk: number, plainLen: number): Promise<StageReadReply>
    /** A staged object's plaintext length from its stage file alone: no folder index is asked, so a recovery needs none. */
    stageLen(token: number, snapId: string, oid: Uint8Array): Promise<StageLenReply>
    /** The pending pull is durable when it answers; `packs` counts the packs a push pending handed on. */
    pullBegin(token: number, body: PullBeginBody): Promise<{ readonly packs: number }>
    pullAddReplacing(token: number, entry: PullReplacing): Promise<void>
    pullDrop(token: number): Promise<void>
    pullFree(token: number): Promise<PullFree>
    pullProbeKeys(token: number, keys: readonly string[]): Promise<ProbeAnswer[]>
    // ---- the pull's commit (#410 S4b); each is one durable record write, or none where it says so
    /** N16: `committing` and the four members the base advance adopts, `supersedes` among them. */
    pullCommitting(token: number, body: PullCommitting): Promise<void>
    /** N17: a commit that did not happen is undone and its members cleared. */
    pullUncommit(token: number): Promise<void>
    /** N18: the commit is durable, and the record's `mark` becomes `mark`, removed without one; an already landed pull answers ok and writes nothing. */
    pullLanded(token: number, mark?: string): Promise<void>
    /** N27: the push pending loses its `choice`. */
    choiceDrop(token: number): Promise<void>
    /** N30: sets one held side, or removes it (`null`). */
    heldSide(token: number, id: string, entry: HeldSide | null): Promise<void>
    /** N19: the side whose write begins, durable before it does. */
    pullSideStarted(token: number, id: string): Promise<void>
    /** N20: one more failed write of an item the pull names. */
    pullItemFailed(token: number, item: PullItem): Promise<void>
    /** N21: the landed pull becomes the base; `table` is the new base's table bytes. */
    pullAdvance(token: number, table: Uint8Array): Promise<void>
    /**
     * N24: one answer per key in request order, split at the request caps. A key is a file under `assets/`, `inlays/m-`,
     * `inlays/b-` or `derived/chromemory-vectors/`, or exactly the tree `derived/chromemory-vectors/`. Writes no record.
     */
    pullFlush(token: number, keys: readonly string[]): Promise<FlushAnswer[]>
}

// ---------------------------------------------------------------- wire codecs

const ID32 = 32
const U64_HEAD = ID32 + 8

function view(bytes: Uint8Array): DataView {
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

function oidChecked(oid: Uint8Array): Uint8Array {
    if (oid.length !== ID32) {
        throw new RangeError('an oid is 32 bytes')
    }
    return oid
}

function join(parts: readonly Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
    let at = 0
    for (const part of parts) {
        out.set(part, at)
        at += part.length
    }
    return out
}

function u64le(value: number): Uint8Array {
    if (!Number.isSafeInteger(value) || value < 0) {
        throw new RangeError('a length is a non-negative safe integer')
    }
    const out = new Uint8Array(8)
    view(out).setBigUint64(0, BigInt(value), true)
    return out
}

function readU64(data: DataView, at: number): number {
    const value = data.getBigUint64(at, true)
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new RangeError('a length above 2^53')
    }
    return Number(value)
}

export function encodeOids(oids: readonly Uint8Array[]): Uint8Array {
    return join(oids.map(oidChecked))
}

export function encodeNeedItems(items: readonly NeedItem[]): Uint8Array {
    return join(items.map(item => join([oidChecked(item.oid), Uint8Array.of(item.inR ? 1 : 0)])))
}

/** `kind u8 | oid[32] | plainLen u64le | plaintext` per object. */
export function encodeFrames(frames: readonly ObjFrame[]): Uint8Array {
    return join(frames.map(frame => join([Uint8Array.of(frame.kind), oidChecked(frame.oid), u64le(frame.plain.length), frame.plain])))
}

/** `mode u8 (0 literal, 1 hash-named) | oid[32] | keyLen u32le | key` per asset. */
export function encodeAssetReqs(reqs: readonly AssetReq[]): Uint8Array {
    const encoder = new TextEncoder()
    return join(reqs.map(req => {
        const key = encoder.encode(req.key)
        const len = new Uint8Array(4)
        view(len).setUint32(0, key.length, true)
        return join([Uint8Array.of(req.literal ? 0 : 1), oidChecked(req.oid), len, key])
    }))
}

const READ_STATUS: readonly ObjRead['status'][] = ['ok', 'missing', 'damaged', 'deferred', 'tooLarge']

/** `status u8 | oid[32] | kind u8 | plainLen u64le | plaintext` per requested oid, in request order. */
export function decodeReads(bytes: Uint8Array): ObjRead[] {
    const data = view(bytes)
    const out: ObjRead[] = []
    let at = 0
    while (at < bytes.length) {
        if (bytes.length - at < 1 + ID32 + 1 + 8) {
            throw new RangeError('a read frame is cut off')
        }
        const status = READ_STATUS[bytes[at]]
        const oid = bytes.slice(at + 1, at + 1 + ID32)
        const kind = bytes[at + 1 + ID32]
        const len = readU64(data, at + 2 + ID32)
        const start = at + 2 + ID32 + 8
        if (status === undefined || start + len > bytes.length) {
            throw new RangeError('a read frame is malformed')
        }
        out.push(status === 'ok' ? { status, oid, kind, plain: bytes.slice(start, start + len) } : { status, oid })
        at = start + len
    }
    return out
}

/** `status u8 | oid[32]` per entry. */
export function decodePuts(bytes: Uint8Array): PutResult[] {
    const width = 1 + ID32
    if (bytes.length % width !== 0) {
        throw new RangeError('a put reply is not whole entries')
    }
    const out: PutResult[] = []
    for (let at = 0; at < bytes.length; at += width) {
        out.push({ status: bytes[at], oid: bytes.slice(at + 1, at + width) })
    }
    return out
}

/** `owner u32le | status u8 | oid[32]` per answer. */
export function decodeAssetPuts(bytes: Uint8Array): AssetPutResult[] {
    const width = 4 + 1 + ID32
    if (bytes.length % width !== 0) {
        throw new RangeError('an asset put reply is not whole entries')
    }
    const data = view(bytes)
    const out: AssetPutResult[] = []
    for (let at = 0; at < bytes.length; at += width) {
        out.push({ owner: data.getUint32(at, true), status: bytes[at + 4], oid: bytes.slice(at + 5, at + width) })
    }
    return out
}

/** `status u8 | oid[32] | size u64le` per request. */
export function decodeHashes(bytes: Uint8Array): HashResult[] {
    const width = 1 + U64_HEAD
    if (bytes.length % width !== 0) {
        throw new RangeError('a hash reply is not whole entries')
    }
    const data = view(bytes)
    const out: HashResult[] = []
    for (let at = 0; at < bytes.length; at += width) {
        out.push({ status: bytes[at], oid: bytes.slice(at + 1, at + 1 + ID32), size: readU64(data, at + 1 + ID32) })
    }
    return out
}

const BASE_STATUS: readonly BaseReadStatus[] = ['ok', 'missing', 'damaged']

/** `status u8 | summaryLen u32le | summary JSON | table bytes`. */
export function decodeBaseRead(bytes: Uint8Array): BaseReadReply {
    if (bytes.length < 5) {
        throw new RangeError('a base reply is cut off')
    }
    const status = BASE_STATUS[bytes[0]]
    const len = view(bytes).getUint32(1, true)
    if (status === undefined || 5 + len > bytes.length) {
        throw new RangeError('a base reply is malformed')
    }
    const summary: unknown = len === 0 ? null : JSON.parse(new TextDecoder().decode(bytes.subarray(5, 5 + len)))
    return { status, summary, table: bytes.slice(5 + len) }
}

// ---------------------------------------------------------------- the pull's wire codecs

/** A reply that is not the shape Rust writes, or is out of place: the page never trusts it. */
function internal(): never {
    throw new SyncNativeError('internal')
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
    return a.length === b.length && a.every((byte, at) => byte === b[at])
}

const UTF8 = new TextEncoder()

function snapBytes(snapId: string): Uint8Array {
    if (!isId26(snapId)) {
        throw new RangeError('a snapId is 26 id characters')
    }
    return UTF8.encode(snapId)
}

/** `snapId[26] | oid[32]...`: the request of `stage_objects`. */
export function encodeSnapOids(snapId: string, oids: readonly Uint8Array[]): Uint8Array {
    return join([snapBytes(snapId), encodeOids(oids)])
}

/** `snapId[26] | oid[32] | chunk u32le`: the request of `stage_read`. */
export function encodeStageRead(snapId: string, oid: Uint8Array, chunk: number): Uint8Array {
    if (!Number.isSafeInteger(chunk) || chunk < 0 || chunk > 0xffffffff) {
        throw new RangeError('a chunk index is a u32')
    }
    const index = new Uint8Array(4)
    view(index).setUint32(0, chunk, true)
    return join([snapBytes(snapId), oidChecked(oid), index])
}

/** The chunk number of a `stage_read` that asks for the object's plaintext length instead of a chunk. */
export const STAGE_LEN_CHUNK = 0xffffffff

/** An `over` as Rust takes it: `"damaged"` or an object with exactly the named members. */
function wireOver(over: BeginOver): string | OverPull | OverPush {
    if (over === 'damaged') {
        return over
    }
    return over.kind === 'pull' ? { kind: over.kind, snapId: over.snapId, phase: over.phase } : { kind: over.kind, snapId: over.snapId }
}

function wireHeld(held: HeldSides): HeldSides {
    return Object.fromEntries(Object.entries(held).map(([id, entry]) => [id, { target: entry.target, at: entry.at }]))
}

/** The JSON body of `push_begin`: a member that is not given is not written. */
export function encodePushBegin(snapId: string, choice?: JsonValue, over?: PushOver, held?: HeldSides, mark?: string): Uint8Array {
    return UTF8.encode(JSON.stringify({
        snapId,
        choice,
        over: over === undefined ? undefined : wireOver(over),
        held: held === undefined ? undefined : wireHeld(held),
        mark,
    }))
}

/** The JSON body of `pull_landed`: `{}` when no mark is given. */
export function encodePullLanded(mark?: string): Uint8Array {
    return UTF8.encode(JSON.stringify({ mark }))
}

/** The JSON body of `held_side`; `entry` is always written, `null` removing the entry. */
export function encodeHeldSide(id: string, entry: HeldSide | null): Uint8Array {
    return UTF8.encode(JSON.stringify({ id, entry: entry === null ? null : { target: entry.target, at: entry.at } }))
}

/** The JSON body of `pull_begin`: exactly the members Rust takes, nothing else. */
export function encodePullBegin(body: PullBeginBody): Uint8Array {
    const { snapId, target, pre, choice, over, held } = body
    return UTF8.encode(JSON.stringify({
        snapId,
        target: { state: target.state, manifestOid: target.manifestOid },
        pre: {
            state: pre.state,
            manifestOid: pre.manifestOid,
            baseSeq: pre.baseSeq,
            sides: pre.sides,
            omitted: pre.omitted.map(item => ({ kind: item.kind, ref: item.ref, oid: item.oid })),
        },
        choice,
        over: over === undefined ? undefined : wireOver(over),
        held: held === undefined ? undefined : wireHeld(held),
    }))
}

/** The JSON body of `pull_add_replacing`. */
export function encodePullReplacing(entry: PullReplacing): Uint8Array {
    return UTF8.encode(JSON.stringify({ ref: entry.ref, kind: entry.kind, preOid: entry.preOid, targetOid: entry.targetOid }))
}

/** The JSON body of `pull_committing`: exactly the members Rust takes, `supersedes` only when given. */
export function encodePullCommitting(body: PullCommitting): Uint8Array {
    return UTF8.encode(JSON.stringify({ baseState: body.baseState, lineage: body.lineage, omittedList: body.omittedList, supersedes: body.supersedes }))
}

/** The JSON body of `pull_side_started`. */
export function encodePullSide(id: string): Uint8Array {
    return UTF8.encode(JSON.stringify({ id }))
}

/** The JSON body of `pull_item_failed`. */
export function encodePullItem(item: PullItem): Uint8Array {
    return UTF8.encode(JSON.stringify({ kind: item.kind, ref: item.ref }))
}

/** `keyLen u32le | key` per key, in order. */
export function encodeProbeKeys(keys: readonly string[]): Uint8Array {
    return join(keys.map(key => {
        const bytes = UTF8.encode(key)
        const len = new Uint8Array(4)
        view(len).setUint32(0, bytes.length, true)
        return join([len, bytes])
    }))
}

/** Checks a reply to a request of `requested` oids: whole entries of `width` bytes, each a status byte and then the oid asked for at that position. */
function entriesOf(bytes: Uint8Array, requested: readonly Uint8Array[], width: number): void {
    if (bytes.length !== requested.length * width) {
        internal()
    }
    requested.forEach((oid, i) => {
        if (!sameBytes(bytes.subarray(i * width + 1, i * width + 1 + ID32), oid)) {
            internal()
        }
    })
}

const LOCATE_WIDTH = 1 + ID32 + 1 + 8 + 8
const LOCATE_STATUS: readonly (LocateReply['status'])[] = ['ok', 'missing', 'bad-only']

/** `status u8 | oid[32] | kind u8 | plainLen u64le | len u64le` per oid, in request order. */
export function decodeLocates(bytes: Uint8Array, requested: readonly Uint8Array[]): LocateReply[] {
    entriesOf(bytes, requested, LOCATE_WIDTH)
    const data = view(bytes)
    return requested.map((oid, i): LocateReply => {
        const at = i * LOCATE_WIDTH
        const status = LOCATE_STATUS[bytes[at]]
        if (status === undefined) {
            return internal()
        }
        if (status !== 'ok') {
            return { status, oid }
        }
        try {
            return { status, oid, kind: bytes[at + 1 + ID32], plainLen: readU64(data, at + 2 + ID32), len: readU64(data, at + 10 + ID32) }
        } catch {
            return internal()
        }
    })
}

const STAGE_WIDTH = 1 + ID32
const STAGE_STATUS: readonly (StageReply['status'])[] = ['staged', 'missing', 'damaged']

/** `status u8 | oid[32]` per oid, in request order. */
export function decodeStaged(bytes: Uint8Array, requested: readonly Uint8Array[]): StageReply[] {
    entriesOf(bytes, requested, STAGE_WIDTH)
    return requested.map((oid, i): StageReply => {
        const status = STAGE_STATUS[bytes[i * STAGE_WIDTH]]
        return status === undefined ? internal() : { status, oid }
    })
}

/** The `read_objects` frames of `leaf_head`: only `ok`, `missing` and `damaged` are answers, one per requested oid, in order. */
export function decodeHeads(bytes: Uint8Array, requested: readonly Uint8Array[]): ObjRead[] {
    let frames: ObjRead[]
    try {
        frames = decodeReads(bytes)
    } catch {
        return internal()
    }
    if (frames.length !== requested.length) {
        internal()
    }
    return frames.map((frame, i) => {
        if (!sameBytes(frame.oid, requested[i]) || (frame.status !== 'ok' && frame.status !== 'missing' && frame.status !== 'damaged')) {
            return internal()
        }
        return frame
    })
}

/** `status u8` and, for ok, the chunk's plaintext: never empty and never longer than the object. */
export function decodeStageRead(bytes: Uint8Array, plainLen: number): StageReadReply {
    if (bytes.length === 0) {
        return internal()
    }
    if (bytes[0] === 0) {
        const plain = bytes.slice(1)
        return plain.length === 0 || plain.length > plainLen ? internal() : { status: 'ok', plain }
    }
    if (bytes.length !== 1 || (bytes[0] !== 1 && bytes[0] !== 2)) {
        return internal()
    }
    return { status: bytes[0] === 1 ? 'missing' : 'damaged' }
}

/** `status u8` and, for ok, the plaintext length `u64le`; status 1 and 2 stand alone. */
export function decodeStageLen(bytes: Uint8Array): StageLenReply {
    if (bytes.length === 9 && bytes[0] === 0) {
        try {
            return { status: 'ok', plainLen: readU64(view(bytes), 1) }
        } catch {
            return internal()
        }
    }
    if (bytes.length !== 1 || (bytes[0] !== 1 && bytes[0] !== 2)) {
        return internal()
    }
    return { status: bytes[0] === 1 ? 'missing' : 'damaged' }
}

const PROBE_ANSWERS: readonly ProbeAnswer[] = ['absent', 'file', 'folder', 'cannot-hold']

/** One byte per key in request order: 0 absent, 1 file, 2 folder, 3 cannot-hold. */
export function decodeProbe(bytes: Uint8Array, count: number): ProbeAnswer[] {
    if (bytes.length !== count) {
        internal()
    }
    return Array.from(bytes, byte => PROBE_ANSWERS[byte] ?? internal())
}

const FLUSH_ANSWERS: readonly FlushAnswer[] = ['flushed', 'absent', 'failed']

/** One byte per key in request order: 0 flushed, 1 absent, 2 failed. A reply of another length or with another byte is `internal`, never a flush. */
export function decodeFlush(bytes: Uint8Array, count: number): FlushAnswer[] {
    if (bytes.length !== count) {
        internal()
    }
    return Array.from(bytes, byte => FLUSH_ANSWERS[byte] ?? internal())
}

/** A free-space member that is a safe non-negative integer; anything else is unknown. */
function freeOf(value: unknown): number | null {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

export function pullFreeOf(value: unknown): PullFree {
    const record = value !== null && typeof value === 'object' ? value as Record<string, unknown> : {}
    return { appDir: freeOf(record.appData), stage: freeOf(record.stage), folder: freeOf(record.folder) }
}

/**
 * Step 1.6a rule 1 (MC-15342): whether this PC's store can create an asset key the target holds, and its sync commands carry
 * it. The answer is the reason a key is refused, or null. A key passes when it starts with `assets/`, is at most `KEY_CAP` UTF-8
 * bytes and passes the store's create rule for the platform; every such key is admitted by the native probe's own guard.
 */
export function probeKeyViolation(key: string, platform: FilePlatform): string | null {
    if (!key.startsWith('assets/')) {
        return 'a key is under assets/'
    }
    if (utf8ByteLength(key) > KEY_CAP) {
        return `a key is at most ${KEY_CAP} UTF-8 bytes`
    }
    return tauriAddressableViolation(key, platform) ?? tauriCreatableViolation(key)
}

/** Sends `oids` in requests of at most `PULL_OID_BATCH` and joins the answers in request order; each decoder checks its own batch by position and oid. */
async function inOidBatches<T>(oids: readonly Uint8Array[], send: (batch: readonly Uint8Array[]) => Promise<readonly T[]>): Promise<T[]> {
    const out: T[] = []
    for (let at = 0; at < oids.length; at += PULL_OID_BATCH) {
        const batch = oids.slice(at, at + PULL_OID_BATCH)
        out.push(...await send(batch))
    }
    return out
}

/** Splits `keys` into requests within `PROBE_MAX_KEYS` keys and `PROBE_BODY_CAP` bytes, keeping order. A key over `KEY_CAP` is what Rust refuses `bad-request`. */
export function probeBatches(keys: readonly string[]): string[][] {
    const batches: string[][] = []
    let current: string[] = []
    let size = 0
    for (const key of keys) {
        const entry = 4 + UTF8.encode(key).length
        if (entry - 4 > KEY_CAP) {
            internal()
        }
        if (current.length >= PROBE_MAX_KEYS || size + entry > PROBE_BODY_CAP) {
            batches.push(current)
            current = []
            size = 0
        }
        current.push(key)
        size += entry
    }
    if (current.length > 0) {
        batches.push(current)
    }
    return batches
}

// ---------------------------------------------------------------- the tauri commands

const TOKEN_HEADER = 'x-risu-token'
const FOLDER_HEADER = 'x-risu-folder'
const BASE_STATE_HEADER = 'x-risu-base-state'

/**
 * The body of a command that takes bytes. Android's bridge sends every call as JSON and takes no raw body, so there the bytes
 * go as base64 text; a PC sends the bytes themselves.
 */
function wireBody(bytes: Uint8Array): Uint8Array | { bodyBase64: string } {
    return isAndroidTransport() ? { bodyBase64: bytesToBase64(bytes) } : bytes
}

function raw(name: string, token: number, body: Uint8Array, extra: Record<string, string> = {}): Promise<Uint8Array> {
    return command(async () => new Uint8Array(await invoke<ArrayBuffer>(name, wireBody(body), { headers: { [TOKEN_HEADER]: String(token), ...extra } })))
}

function rawVoid(name: string, token: number, body: Uint8Array): Promise<void> {
    return command(async () => {
        await invoke<void>(name, wireBody(body), { headers: { [TOKEN_HEADER]: String(token) } })
    })
}

async function putFrames(token: number, frames: readonly ObjFrame[]): Promise<PutResult[]> {
    return decodePuts(await raw('sync_folder_put_objects', token, encodeFrames(frames)))
}

/**
 * One object above `WRITE_CHUNK_BYTES` as `obj_open`, pieces of at most that size and `obj_close`. An answer to the open or
 * to a piece that is not empty is already the object's result, and Rust holds nothing open after it, so nothing more is sent.
 */
async function putStreamed(token: number, frame: ObjFrame): Promise<PutResult[]> {
    const opened = await tauriSyncSessionNative.objOpen(token, frame.kind, frame.oid, frame.plain.length)
    if (opened.length > 0) {
        return opened
    }
    for (let at = 0; at < frame.plain.length; at += WRITE_CHUNK_BYTES) {
        const answered = await tauriSyncSessionNative.objWrite(token, frame.plain.subarray(at, at + WRITE_CHUNK_BYTES))
        if (answered.length > 0) {
            return answered
        }
    }
    return tauriSyncSessionNative.objClose(token)
}

/**
 * A phone sends at most `WRITE_CHUNK_BYTES` of object bytes in one call: the objects go in their order, as many to a call as
 * fit, and one larger than that goes in pieces after what was collected before it. The answers come back as of one call.
 */
async function putInPieces(token: number, frames: readonly ObjFrame[]): Promise<PutResult[]> {
    const out: PutResult[] = []
    let batch: ObjFrame[] = []
    let bytes = 0
    const send = async (): Promise<void> => {
        if (batch.length === 0) {
            return
        }
        const sending = batch
        batch = []
        bytes = 0
        out.push(...await putFrames(token, sending))
    }
    for (const frame of frames) {
        if (bytes + frame.plain.length > WRITE_CHUNK_BYTES) {
            await send()
        }
        if (frame.plain.length > WRITE_CHUNK_BYTES) {
            out.push(...await putStreamed(token, frame))
        } else {
            batch.push(frame)
            bytes += frame.plain.length
        }
    }
    await send()
    return out
}

interface ViewWire {
    roots: { snapId: string, state: RootStateName, row: string | null, size: number, plain: string | null, sightings: number | null, firstSeen: number | null }[]
    damagedIndexes: ViewProblemReply[]
    newerIndexes: ViewProblemReply[]
    shortIndexes: string[]
    completePacks: number
    objects: number
    blocked: number
    newer: boolean
    markerCopies: number
}

export const tauriSyncSessionNative: SyncSessionNative = {
    sessionOpen: (kId, kEnc, folderId) => {
        const body = join([oidChecked(kId), oidChecked(kEnc)])
        return command(async () => {
            try {
                return await invoke<{ token: number, newlyBound: boolean }>('sync_folder_session_open', wireBody(body), { headers: { [FOLDER_HEADER]: folderId } })
            } finally {
                body.fill(0)
            }
        })
    },
    sessionClose: (token, discard) => command(() => invoke<void>('sync_folder_session_close', discard === true ? { token, discard } : { token })),
    view: token => command(async () => {
        const wire = await invoke<ViewWire>('sync_folder_view', { token })
        return { ...wire, roots: wire.roots.map(root => ({ ...root, plain: root.plain === null ? null : fromBase64(root.plain) })) }
    }),
    readObjects: async (token, oids) => decodeReads(await raw('sync_folder_read_objects', token, encodeOids(oids))),
    need: async (token, items) => Array.from(await raw('sync_folder_need', token, encodeNeedItems(items)), byte => byte === 1),
    baseRead: async token => decodeBaseRead(new Uint8Array(await command(() => invoke<ArrayBuffer>('sync_folder_base_read', { token })))),
    recover: token => command(() => invoke<RecoverReply>('sync_folder_recover', { token })),
    sweep: token => command(() => invoke<SweepReply>('sync_folder_sweep', { token })),
    cleanList: token => command(() => invoke<CleanListReply>('sync_folder_clean_list', { token })),
    cleanApply: (token, items) => command(() => invoke<CleanApplyReply>('sync_folder_clean_apply', { token, items })),
    checkBegin: token => command(() => invoke<CheckBeginReply>('sync_folder_check_begin', { token })),
    checkStep: token => command(() => invoke<CheckStepReply>('sync_folder_check_step', { token })),
    pushBegin: (token, snapId, choice, over, held, mark) => command(() => invoke<{ carried: number }>(
        'sync_folder_push_begin', wireBody(encodePushBegin(snapId, choice, over, held, mark)), { headers: { [TOKEN_HEADER]: String(token) } },
    )),
    putObjects: (token, frames) => isAndroidTransport() ? putInPieces(token, frames) : putFrames(token, frames),
    objOpen: async (token, kind, oid, plainLen) => decodePuts(await raw('sync_folder_obj_open', token, join([Uint8Array.of(kind), oidChecked(oid), u64le(plainLen)]))),
    objWrite: async (token, bytes) => decodePuts(await raw('sync_folder_obj_write', token, bytes)),
    objClose: async token => decodePuts(new Uint8Array(await command(() => invoke<ArrayBuffer>('sync_folder_obj_close', { token })))),
    hashAssets: async (token, reqs) => decodeHashes(await raw('sync_folder_hash_assets', token, encodeAssetReqs(reqs))),
    putAssets: async (token, reqs) => decodeAssetPuts(await raw('sync_folder_put_assets', token, encodeAssetReqs(reqs))),
    pushPrepare: (token, table, baseState) => command(() => invoke<{ tableGen: number }>('sync_folder_push_prepare', wireBody(table), {
        headers: baseState === null ? { [TOKEN_HEADER]: String(token) } : { [TOKEN_HEADER]: String(token), [BASE_STATE_HEADER]: baseState },
    })),
    pushPublishRoot: (token, body) => rawVoid('sync_folder_push_publish_root', token, body),
    pushVerify: (token, closure) => rawVoid('sync_folder_push_verify', token, encodeOids(closure)),
    pushAdvance: token => command(() => invoke<void>('sync_folder_push_advance', { token })),
    repairBegin: token => command(() => invoke<void>('sync_folder_repair_begin', { token })),
    repairEnd: (token, table) => rawVoid('sync_folder_repair_end', token, table),
    locate: (token, oids) => inOidBatches(oids, async batch => decodeLocates(await raw('sync_folder_locate', token, encodeOids(batch)), batch)),
    leafHead: (token, oids) => inOidBatches(oids, async batch => decodeHeads(await raw('sync_folder_leaf_head', token, encodeOids(batch)), batch)),
    stageObjects: (token, snapId, oids) => inOidBatches(oids, async batch => decodeStaged(await raw('sync_folder_stage_objects', token, encodeSnapOids(snapId, batch)), batch)),
    stageRead: async (token, snapId, oid, chunk, plainLen) => decodeStageRead(await raw('sync_folder_stage_read', token, encodeStageRead(snapId, oid, chunk)), plainLen),
    stageLen: async (token, snapId, oid) => decodeStageLen(await raw('sync_folder_stage_read', token, encodeStageRead(snapId, oid, STAGE_LEN_CHUNK))),
    pullBegin: async (token, body) => {
        const reply = await command(() => invoke<unknown>('sync_folder_pull_begin', wireBody(encodePullBegin(body)), { headers: { [TOKEN_HEADER]: String(token) } }))
        const packs = reply !== null && typeof reply === 'object' ? (reply as { packs?: unknown }).packs : undefined
        return typeof packs === 'number' && Number.isSafeInteger(packs) && packs >= 0 ? { packs } : internal()
    },
    pullAddReplacing: (token, entry) => rawVoid('sync_folder_pull_add_replacing', token, encodePullReplacing(entry)),
    pullDrop: token => command(() => invoke<void>('sync_folder_pull_drop', { token })),
    pullCommitting: (token, body) => rawVoid('sync_folder_pull_committing', token, encodePullCommitting(body)),
    pullUncommit: token => command(() => invoke<void>('sync_folder_pull_uncommit', { token })),
    pullLanded: (token, mark) => rawVoid('sync_folder_pull_landed', token, encodePullLanded(mark)),
    choiceDrop: token => command(() => invoke<void>('sync_folder_choice_drop', { token })),
    heldSide: (token, id, entry) => rawVoid('sync_folder_held_side', token, encodeHeldSide(id, entry)),
    pullSideStarted: (token, id) => rawVoid('sync_folder_pull_side_started', token, encodePullSide(id)),
    pullItemFailed: (token, item) => rawVoid('sync_folder_pull_item_failed', token, encodePullItem(item)),
    pullAdvance: (token, table) => rawVoid('sync_folder_pull_advance', token, table),
    pullFlush: async (token, keys) => {
        const out: FlushAnswer[] = []
        for (const batch of probeBatches(keys)) {
            let reply: Uint8Array
            try {
                reply = await raw('sync_folder_pull_flush', token, encodeProbeKeys(batch))
            } catch (error) {
                // No key the pull builds draws a bad request (N24), so one is the page's own fault.
                throw error instanceof SyncNativeError && error.code === 'bad-request' ? new SyncNativeError('internal') : error
            }
            out.push(...decodeFlush(reply, batch.length))
        }
        return out
    },
    pullFree: async token => pullFreeOf(await command(() => invoke<unknown>('sync_folder_pull_free', { token }))),
    pullProbeKeys: async (token, keys) => {
        const out: ProbeAnswer[] = []
        for (const batch of probeBatches(keys)) {
            let reply: Uint8Array
            try {
                reply = await raw('sync_folder_pull_probe_keys', token, encodeProbeKeys(batch))
            } catch (error) {
                // No key rule 1 admits draws a bad request (N13), so one is the page's own fault.
                throw error instanceof SyncNativeError && error.code === 'bad-request' ? new SyncNativeError('internal') : error
            }
            out.push(...decodeProbe(reply, batch.length))
        }
        return out
    },
}

export function toBase64(bytes: Uint8Array): string {
    let text = ''
    for (let i = 0; i < bytes.length; i += 0x8000) {
        text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    }
    return btoa(text)
}

export function fromBase64(text: string): Uint8Array {
    const raw = atob(text)
    const out = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) {
        out[i] = raw.charCodeAt(i)
    }
    return out
}

export const tauriSyncNative: SyncNative = {
    slotsList: () => command(() => invoke<SlotsListReply>('sync_folder_slots_list')),
    initBegin: () => command(() => invoke<InitBeginReply>('sync_folder_init_begin')),
    initCommit: (slot, folderId, slotId) => command(() => invoke<{ state: InitCommitState }>('sync_folder_init_commit', { slot: toBase64(slot), folderId, slotId })),
    slotPublish: slot => command(() => invoke<{ flushed: boolean }>('sync_folder_slot_publish', { slot: toBase64(slot) })),
    slotsPrune: keep => command(() => invoke<PruneReply>('sync_folder_slots_prune', { keep })),
}

// ---------------------------------------------------------------- the folder itself (#410 S7), no session

export type SyncFolderState = 'none' | 'bound' | 'unreadable' | 'newer'

export interface SyncFolderStatus {
    readonly state: SyncFolderState
    /** The folder's own name, never a path; null unless `bound`, empty for a whole drive. */
    readonly label: string | null
    readonly driveRoot: boolean
    readonly running: boolean
    /** The folder has its entry in this PC's record, which the first session writes; only then can a name be saved. */
    readonly paired: boolean
    readonly name: string | null
    readonly hostName: string | null
    readonly tag: string | null
}

export type PickResult =
    | { readonly kind: 'picked', readonly label: string, readonly overlap: boolean, readonly pageReach: boolean, readonly driveRoot: boolean }
    | { readonly kind: 'cancelled' }

/**
 * The commands about the chosen folder. None needs a session. A refusal is a `SyncNativeError` with the code Rust sent, and
 * a reply of another shape is the code `internal`, so neither is ever read as done.
 */
export interface SyncFolderCommands {
    pick(): Promise<PickResult>
    forget(): Promise<void>
    status(): Promise<SyncFolderStatus>
    /** `saved` false: the folder has no entry yet and nothing was written. A name the rule refuses is the code `bad-name`. */
    setName(name: string): Promise<{ readonly saved: boolean }>
    /** Saves this PC's list of what it deleted or moved in the folder to a file the user chooses. `empty`: there is no list, so no dialog opened. */
    saveRemoved(): Promise<'saved' | 'empty' | 'cancelled'>
}

const FOLDER_STATES: Readonly<Record<SyncFolderState, true>> = { none: true, bound: true, unreadable: true, newer: true }

/** A reply as Rust serialises an object, its members still unchecked. */
function replyObject(reply: unknown): Readonly<Record<string, unknown>> {
    return typeof reply === 'object' && reply !== null && !Array.isArray(reply) ? reply as Readonly<Record<string, unknown>> : internal()
}

function flagOf(value: unknown): boolean {
    return typeof value === 'boolean' ? value : internal()
}

function textOrNull(value: unknown): string | null {
    if (typeof value === 'string') {
        return value
    }
    return value === null ? null : internal()
}

function pickOf(reply: unknown): PickResult {
    const value = replyObject(reply)
    if (value.cancelled !== undefined) {
        return value.cancelled === true && value.label === undefined ? { kind: 'cancelled' } : internal()
    }
    return {
        kind: 'picked',
        label: typeof value.label === 'string' ? value.label : internal(),
        overlap: flagOf(value.overlap),
        pageReach: flagOf(value.pageReach),
        driveRoot: flagOf(value.driveRoot),
    }
}

function statusOf(reply: unknown): SyncFolderStatus {
    const value = replyObject(reply)
    const state = value.state
    return {
        state: typeof state === 'string' && Object.hasOwn(FOLDER_STATES, state) ? state as SyncFolderState : internal(),
        label: textOrNull(value.label),
        driveRoot: flagOf(value.driveRoot),
        running: flagOf(value.running),
        paired: flagOf(value.paired),
        name: textOrNull(value.name),
        hostName: textOrNull(value.hostName),
        tag: textOrNull(value.tag),
    }
}

/** One member out of `saved`, `empty` and `cancelled`, and it is true. */
function removedSaveOf(reply: unknown): 'saved' | 'empty' | 'cancelled' {
    const value = replyObject(reply)
    const names = Object.keys(value)
    const name = names[0]
    if (names.length !== 1 || value[name] !== true) {
        return internal()
    }
    return name === 'saved' || name === 'empty' || name === 'cancelled' ? name : internal()
}

export const tauriSyncFolderCommands: SyncFolderCommands = {
    pick: () => command(async () => pickOf(await invoke<unknown>('sync_folder_pick'))),
    forget: () => command(async () => {
        if (Object.keys(replyObject(await invoke<unknown>('sync_folder_forget'))).length > 0) {
            internal()
        }
    }),
    status: () => command(async () => statusOf(await invoke<unknown>('sync_folder_status'))),
    setName: name => command(async () => ({ saved: flagOf(replyObject(await invoke<unknown>('sync_folder_set_name', { name })).saved) })),
    saveRemoved: () => command(async () => removedSaveOf(await invoke<unknown>('sync_folder_removed_save'))),
}
