import { v4 as uuidv4 } from 'uuid'
import { inlayMetaKey } from '../../process/files/inlayKeys'
import { legacyInlayStore, withInlayLock, writeAppInlay } from '../../process/files/inlayStore'
import { withBusy, type BusyHandle } from '../../process/memory/busyActions'
import type { ByteStore } from '../../storage/store/contract'
import { utf8ByteLength, type FilePlatform } from '../../storage/store/keyRules'
import type { Store2Read } from '../../storage/store2/backend/types'
import type { Ref } from '../../storage/store2/format'
import { classifyCommitRead } from '../../storage/store2/commitKey'
import { checkReqTokens } from '../rtb/refsFingerprint'
import type { BaseRead as DecisionBase } from '../rtbRestoreHold'
import { pullBeginRefusal, readBase } from './baseRecord'
import { assetOidFromName } from './buckets'
import { decodeInlayHead, decodeInlayPlain, type InlayMeta } from './inlayPlain'
import { id32FromText, id32ToText } from './objectIds'
import { PortableError } from './portable'
import {
    classifyAssets, classifyInlays, classifySides, hashBindViolations, keySetViolations, oneClassEach, preOmittedOf, preSidesOf,
    probeSetOf, probeTargetKeys, type ClassifiedRef, type KeyEntry, type LocalSide, type RefClass,
} from './pullClasses'
import { pageHoldsLandedPull, pullCommitRun, type PullCommitDeps } from './pullCommit'
import type { SyncChoice } from './syncAsk'
import { leafFrameStop, walkTarget, type PullTreeStop, type TargetTree } from './pullTree'
import type { OmittedItem, RootBody } from './snapshotRoot'
import type { NotOpened, SlotOptions } from './syncKeys'
import {
    PULL_OID_BATCH, SyncNativeError, type BeginOver, type HeldSides, type LocateReply, type ObjRead, type PullPre, type PullRefKind,
    type PullReplacing, type StageReadReply, type SyncNative, type SyncSessionNative,
} from './syncNative'
import { heldInput } from './heldSides'
import { unreadableSideOid } from './syncSides'
import { buildLocal, localOidOf, type LocalRun, type PushDeps } from './syncPush'
import { withSyncSession, type SyncSession } from './syncSession'
import { decodeSyncTable, type SyncTable } from './syncTable'
import { readView, type SyncView } from './syncView'

/**
 * The pull of the sync folder, steps 1 to 3 (#410 S4a, DESIGN 5.2 and 5.3): the busy entry and the flush, the key session, the
 * pre-checks that write nothing (record and view, the target walk, the key-set check, the classes, `locate`, the leaf frames,
 * the low-space ask), the pending pull, then the additive phase: the stage, every additive asset and inlay written under a
 * fresh absence check, and every item that is replacing or that another writer made present moved into `pending.replacing`
 * after its envelope is staged. Nothing here commits, holds, replaces or advances the base: `pullRun` hands the prepared pull to
 * `pullCommitRun` (S4b), and `pullPrepareRun` stops at `prepared`.
 *
 * INV-REF: identity is per ref (asset key, inlay id, side id, omitted ref). An oid is only the key a fetch, a stage entry and a
 * presence test use; two refs that share an oid are classified, written and recorded one by one.
 *
 * What a run answers is a `PullResult`: a stop carries a code and the facts the page needs (the device, the keys, a count) and
 * never a path. `declined`, `newer` and the key-set stop close the session with `discard` (T0); every other stop closes it
 * ordinarily. A session that cannot open is a stop value too.
 */

/** Rust's `READ_OBJECT_CAP`: the largest object `read_objects` answers; above it an object is read from the stage. */
export const READ_OBJECT_CAP = 64 * 1024 * 1024
/** The plaintext bytes one window of additive objects asks `read_objects` for at once; below Rust's reply cap, so none is deferred. */
const WINDOW_BYTES = 32 * 1024 * 1024
/** The size of a stage file's header (N8). */
const STAGE_HEADER_BYTES = 32

const KIND_LEAF = 1
const KIND_PARENT = 2
const KIND_ASSET = 3
const KIND_INLAY = 4
const KIND_SIDE = 5
const KIND_BUCKET = 6
const KIND_OMITTED_LIST = 7

export type PullStopCode =
    | 'newer' | 'missing' | 'damaged' | 'pull-pending' | 'needs-choice' | 'base-damaged' | 'store-damaged' | 'moved'
    | 'unstable' | 'order' | 'busy' | 'session-gone' | 'io' | 'internal'
    /** The commit key moved between the decision and the hold: nothing was replaced; Sync again. */
    | 'saved'
    /** A synced side or a replacing item changed between the decision and the hold: nothing was replaced. */
    | 'changed'
    /** The person declined the unsaved-edits question at the hold. */
    | 'guard-declined'
    /** The commit was refused before it wrote anything. */
    | 'refused'
    /** The commit may have landed and is not known flushed: the next boot's recovery decides. */
    | 'unconfirmed'
    /** A replacing item failed, was skipped or never started after the commit: recovery decides. */
    | 'replace-failed'
    /** This page holds a landed pull: it must reload before another pull or push. */
    | 'restart'
    /** The pull would not fit in the record: nothing was written. `count` is the items it would replace. */
    | 'record-full'
    /** A file or folder the pull wrote could not be made durable: no record write followed. */
    | 'flush-failed'
    /** No sync folder is recorded on this device, or the folder's marker does not read: a person can act on both. */
    | 'not-bound' | 'marker-not-ok'
    /** The vault gives no answer now: the settings cannot be unlocked. */
    | 'keys-locked'
    /** A phone's sync folder is bound but the app cannot reach it any more. */
    | 'access-lost'

const STOP_CODES: ReadonlySet<string> = new Set<PullStopCode>([
    'newer', 'missing', 'damaged', 'pull-pending', 'needs-choice', 'base-damaged', 'store-damaged', 'moved', 'unstable', 'order',
    'busy', 'session-gone', 'io', 'internal', 'saved', 'changed', 'guard-declined', 'refused', 'unconfirmed', 'replace-failed',
    'restart', 'flush-failed', 'not-bound', 'marker-not-ok', 'keys-locked', 'access-lost',
])

/** What became of one item the commit replaces after it landed. */
export interface PullItemState {
    readonly kind: PullRefKind
    readonly ref: string
    readonly state: 'failed' | 'skipped' | 'not-started'
    /** Of `failed`: the staged copy could not be read, the store write failed, or the file could not be made durable. */
    readonly cause?: 'io' | 'write' | 'flush'
}

/** Why a pull stopped. `missing` and `damaged` name the device that made the root; `damaged`/`key` also names the keys. */
export interface PullStop {
    readonly code: PullStopCode
    /** Of `damaged`: no location opens (`unreadable`), the bytes are authentic and not what the format says (`invalid`), or a key this PC cannot hold (`key`). */
    readonly detail?: 'unreadable' | 'invalid' | 'key'
    readonly message?: string
    /** The asset key or inlay id a step-3 `io` stop is about. */
    readonly ref?: string
    readonly device?: string
    readonly createdAt?: number
    /** How many objects (`missing`, `damaged`) or keys (`damaged`/`key`) the stop names. */
    readonly count?: number
    readonly keys?: readonly KeyEntry[]
    /** The refs a `changed` stop names, or the first keys a `flush-failed` stop could not make durable (`count` is all of them). */
    readonly refs?: readonly string[]
    /** The items a `replace-failed` or post-commit `io` stop lists. */
    readonly items?: readonly PullItemState[]
    /** Of a recovery stop: an item failed its write in two recoveries, so the mixed-state Keep mine is offered (G-s, M17). */
    readonly offer?: 'keep-mine'
}

/** A step that ends the pull at once with a value; thrown inside the run and caught by `pullPrepare`. */
export class PullAbort extends Error {
    constructor(readonly stop: PullStop) {
        super(stop.message ?? stop.code)
        this.name = 'PullAbort'
    }
}

export const abort = (code: PullStopCode, message: string, extra: Partial<PullStop> = {}): PullAbort => new PullAbort({ code, message, ...extra })

/** The store the pull writes into: the app byte store, with the piece writer assets are written through. */
export type PullStore = ByteStore & Required<Pick<ByteStore, 'openWriter'>>

/** What the pre-checks and the additive phase need beyond what a push builds from: the stores they write, the platform's key rules and the questions they ask. */
export interface PullPrepareDeps extends PushDeps {
    readonly store: PullStore
    /** The inlay ids the legacy LocalForage store lists; a rejection stops `io`. */
    legacyInlayIds(): Promise<ReadonlySet<string>>
    readonly platform: FilePlatform
    /** Notes `key` as written this page and settles the asset deletion in flight (`noteAndSettleAssetWrite`); before every `has`, write and finish. */
    noteAndSettle(key: string): Promise<void>
    /** The free-space ask (MC-15340); required, unlike the push's. Cancel closes the pull with nothing written. */
    onLowSpace(estimateBytes: number, freeBytes: number): Promise<'continue' | 'cancel'>
    /** The largest object read whole; defaults to Rust's cap. */
    readonly readObjectCap?: number
    /** The bytes a pull's record members must stay under; defaults to `PULL_RECORD_LIMIT`. */
    readonly recordLimit?: number
}

/** What a pull was decided for. */
export interface PullPrepareOptions {
    /** The decision a person made, held by the pending pull. */
    readonly choice?: SyncChoice
    /** The pending, or the damaged record, `pull_begin` replaces. */
    readonly over?: BeginOver
    /** The half-written stores the record keeps. */
    readonly held?: HeldSides
    /** This PC's state the decision rested on: a build with another one stops `saved` before any write. */
    readonly expect?: { readonly state: string, readonly held: Readonly<Record<string, string>> }
}

/** 512 KiB under Rust's record cap of 8 MiB, left for the rest of the record. */
export const PULL_RECORD_LIMIT = 7_864_320
/** `,"failed":` and a u32, which a recovery may add to a replacing entry after the landing. */
const FAILED_RESERVE = 20

/** The record bytes a pull's `pre` and replacing entries can come to. */
export function pullRecordBytes(pre: PullPre, replacing: readonly PullReplacing[]): number {
    const bytes = (value: PullPre | PullReplacing): number => utf8ByteLength(JSON.stringify(value))
    return replacing.reduce((total, entry) => total + bytes(entry) + FAILED_RESERVE, bytes(pre))
}

/** Everything a whole pull needs: the prepare side and the commit side, which is wired through `pullCommitDepsOf` and the page's hold. */
export interface PullDeps extends PullPrepareDeps, PullCommitDeps {}

export interface PullPrepareInput {
    readonly slots: SyncNative
    readonly session: SyncSessionNative
    readonly password: Uint8Array
    readonly deps: PullPrepareDeps
    /** The root to pull: an ok root of the view. */
    readonly snapId: string
    readonly slotOptions?: SlotOptions
}

export interface PullInput extends PullPrepareInput {
    readonly deps: PullDeps
}

/** One ref of the plan. `omitted` items are the refs the target left out: never classified or fetched. */
export interface PullPlanItem {
    /** `asset:`, `inlay:`, `side:` or `omit:` followed by the ref. */
    readonly key: string
    readonly kind: PullRefKind | 'omitted'
    readonly ref: string
    readonly cls: RefClass | 'omitted'
    readonly targetOid: string | null
    /** This PC's oid when the pull decided; only a replacing item carries one, and an omitted ref its A-1 value. */
    readonly preOid: string | null
    /** The envelope of `targetOid` is in the stage. */
    readonly staged: boolean
    /** An additive item the pull wrote. */
    readonly written: boolean
}

/** A leaf of the target: carried from a local unit (its tail), or fetched from the stage. */
export interface PullLeaf {
    readonly oid: string
    readonly tail: string | null
    /**
     * The Ref of the local unit, set where it differs from the target's in length and checksum: the settings leaf of a
     * phone, whose stored keys are wrapped.
     */
    readonly local?: Ref
    readonly staged: boolean
}

/** What step 3 leaves for S4b: the decision, the plan, the stage and the durable pending pull's content. */
export interface PullPrepared {
    readonly snapId: string
    readonly root: RootBody
    readonly device: { readonly label: string, readonly createdAt: number }
    readonly tree: TargetTree
    readonly items: readonly PullPlanItem[]
    readonly leaves: readonly PullLeaf[]
    /** The decision-time read of the commit key. */
    readonly base: DecisionBase
    readonly pre: PullPre
    /** The packs a push pending handed on to the pull pending. */
    readonly packs: number
    /** Target side refs and omitted side refs outside the synced list: counted, never classified or recorded. */
    readonly ignored: number
    /** The plaintext length of every object in the stage by oid: what a staged read asks for. */
    readonly plainLens: ReadonlyMap<string, number>
    /** The size this PC held an omitted asset or inlay at when the pull decided (`omittedSizeKey`). */
    readonly omittedSizes: ReadonlyMap<string, number>
}

export type PullPrepareResult =
    /** `began`: the record holds the pull this call made; without it the record is as it was before the call. */
    | { readonly kind: 'stopped', readonly stop: PullStop, readonly began?: true }
    /** The person declined at the low-space question: nothing was written. */
    | { readonly kind: 'declined' }
    | { readonly kind: 'prepared', readonly prepared: PullPrepared }

/** The pull landed and the base advanced; the page reloads. `omittedUnits` are the units the target left out (MC-15730). */
export interface PullDone {
    readonly kind: 'pulled'
    readonly omittedUnits: readonly OmittedItem[]
}

/** A pull finished by recovery whose staged left-out list could not be read: the removed items cannot be listed (MC-15735). */
export interface PullDoneUnlisted {
    readonly kind: 'pulled'
    readonly omittedUnits: null
    readonly omittedUnreadable: true
}

export type PullResult = PullPrepareResult | PullDone | { readonly kind: 'unlock', readonly result: NotOpened }

// ---------------------------------------------------------------- entry

/**
 * The whole pull: busy entry, flush, key session, `pullPrepare`, then the commit and the replacing phase (`pullCommitRun`).
 * The session closes when the callback returns (T0).
 */
export async function pullRun(input: PullInput): Promise<PullResult> {
    return await runPull(input, (session, prepared, busy) => pullCommitRun({ session, deps: input.deps, prepared, busy }))
}

/** The same entry ending at `prepared`: steps 1 to 3 with the page's busy entry, flush, session and close rules, and no commit. */
export async function pullPrepareRun(input: PullPrepareInput): Promise<PullResult> {
    return await runPull(input, async (_session, prepared) => ({ kind: 'prepared', prepared }))
}

async function runPull(
    input: PullPrepareInput,
    afterPrepared: (session: SyncSession, prepared: PullPrepared, busy: BusyHandle) => Promise<PullResult>,
): Promise<PullResult> {
    if (pageHoldsLandedPull()) {
        return { kind: 'stopped', stop: { code: 'restart', message: 'A pull landed on this page; reload before pulling again.' } }
    }
    return await withBusy('sync', async busy => {
        await input.deps.flush()
        try {
            const outcome = await withSyncSession(input.slots, input.session, input.password, async (session): Promise<PullResult> => {
                const prepared = await pullPrepare(session, input.deps, input.snapId)
                const result = prepared.kind === 'prepared' ? await afterPrepared(session, prepared.prepared, busy) : prepared
                if (closesWithDiscard(result)) {
                    session.discardOnClose()
                }
                return result
            }, input.slotOptions)
            return outcome.kind === 'ok' ? outcome.value : { kind: 'unlock', result: outcome.result }
        } catch (error) {
            // A session that cannot open (`busy`, `io`, `not-bound`) or a slot read that fails is a stop; a crash propagates.
            const stop = stopFromError(error)
            if (stop === null) {
                throw error
            }
            return { kind: 'stopped', stop }
        }
    })
}

/** A newer stop, the key-set stop and a declined ask write nothing, the close included (T0). */
function closesWithDiscard(result: PullResult): boolean {
    if (result.kind === 'declined') {
        return true
    }
    return result.kind === 'stopped' && (result.stop.code === 'newer' || (result.stop.code === 'damaged' && result.stop.detail === 'key'))
}

/** The ok root named by `snapId`, or null when the view holds no such ok root. */
export function targetRootOf(view: SyncView, snapId: string): RootBody | null {
    const found = view.roots.find(root => root.snapId === snapId)
    return found !== undefined && found.status === 'ok' ? found.body : null
}

/** The ids the legacy LocalForage inlay store lists. */
export async function pageLegacyInlayIds(): Promise<ReadonlySet<string>> {
    return new Set(await legacyInlayStore.keys())
}

/** The stop a thrown value is, or null for a value that is no stop (a crash or a programming error propagates). */
export function stopFromError(error: unknown): PullStop | null {
    if (error instanceof PullAbort) {
        return error.stop
    }
    if (error instanceof SyncNativeError) {
        return { code: STOP_CODES.has(error.code) ? error.code as PullStopCode : 'internal', message: error.code }
    }
    if (error instanceof PortableError) {
        return { code: error.code, message: error.message }
    }
    return null
}

// ---------------------------------------------------------------- the decision read (step 1.4)

/** The commit key as the pull decides on it, by `baseOfRead`'s rule (rtbRestoreHold.ts): the `seq` of a parsed key with a current manifest. */
export function decisionBaseOf(read: Store2Read): DecisionBase {
    const classified = classifyCommitRead(read)
    switch (classified.status) {
        case 'too-new':
            throw abort('newer', 'The commit key was written by a newer version.')
        case 'absent':
        case 'damaged':
            throw abort('store-damaged', 'The commit key cannot be used.')
        case 'parsed':
            if (classified.value.current === null) {
                throw abort('store-damaged', 'The commit key names no current manifest.')
            }
            return { seq: classified.value.seq, at: classified.value.current.at, currentKey: classified.value.current.key }
    }
}

// ---------------------------------------------------------------- helpers

const idOf = (oid: string): Uint8Array => {
    const id = id32FromText(oid)
    if (id === null) {
        throw abort('internal', 'An object id is not canonical text.')
    }
    return id
}

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

const deviceOf = (root: RootBody): { device: string, createdAt: number } => ({ device: root.device.label, createdAt: root.createdAt })

/** The stop a walk or frame finding is, with the device and the number of objects it names. */
export function stopOfFinding(root: RootBody, stop: PullTreeStop, count: number): PullStop {
    switch (stop.code) {
        case 'newer':
            return { code: 'newer', message: stop.reason }
        case 'internal':
            return { code: 'internal', message: stop.reason }
        case 'missing':
            return { code: 'missing', message: stop.reason, ...deviceOf(root), count }
        case 'damaged':
            return { code: 'damaged', detail: stop.detail ?? 'invalid', message: stop.reason, ...deviceOf(root), count }
    }
}

const missingFinding = (oid: string): PullTreeStop => ({ code: 'missing', discard: false, oid, reason: 'The object is not in the folder.' })
const unreadableFinding = (oid: string): PullTreeStop => ({ code: 'damaged', detail: 'unreadable', discard: false, oid, reason: 'No location of the object opens.' })

/** A `newer` finding wins over any other, then the first one met. */
function firstFinding(findings: readonly PullTreeStop[]): PullTreeStop | null {
    return findings.find(finding => finding.code === 'newer') ?? findings[0] ?? null
}

const dirOf = (key: string): string => key.slice(0, key.lastIndexOf('/'))

const sizeOf = (item: { readonly size: number | null }): number => item.size ?? 0

/** `read_objects` over `oids`, a batch at a time; a deferred oid is asked again first, and `visit` sees each batch before the next is asked. */
async function readEach(native: SyncSessionNative, token: number, oids: readonly string[], visit: (oid: string, read: ObjRead) => void): Promise<void> {
    let queue = [...oids]
    while (queue.length > 0) {
        const batch = queue.slice(0, PULL_OID_BATCH)
        queue = queue.slice(PULL_OID_BATCH)
        const reads = await native.readObjects(token, batch.map(idOf))
        if (reads.length !== batch.length) {
            throw abort('internal', 'A read answered another number of objects than it was asked.')
        }
        const deferred: string[] = []
        batch.forEach((oid, index) => {
            const read = reads[index]
            if (id32ToText(read.oid) !== oid) {
                throw abort('internal', 'A read answered another object than the one asked for at that position.')
            }
            if (read.status === 'deferred') {
                deferred.push(oid)
            } else {
                visit(oid, read)
            }
        })
        if (deferred.length === batch.length) {
            throw abort('internal', 'A read deferred every object it was asked for.')
        }
        queue = [...deferred, ...queue]
    }
}

/** A store or listing failure of step 1 is `io`; a native failure and a programming error pass through. */
async function ioOf<T>(work: () => Promise<T>, message: string): Promise<T> {
    try {
        return await work()
    } catch (error) {
        if (stopFromError(error) !== null || error instanceof RangeError || error instanceof TypeError) {
            throw error
        }
        throw abort('io', message)
    }
}

// ---------------------------------------------------------------- the run

/** What the steps share: the session, the deps, the target and the position the run is at. */
interface Run extends LocalRun {
    readonly session: SyncSession
    readonly deps: PullPrepareDeps
    readonly root: RootBody
    readonly snapId: string
    readonly readCap: number
}

/** What `locate` says of an object. */
type Located = Extract<LocateReply, { status: 'ok' }>

/** One ref of the plan while the run works on it. */
interface Planned {
    readonly kind: PullRefKind
    readonly ref: string
    cls: RefClass
    preOid: string | null
    readonly targetOid: string
    readonly size: number | null
    staged: boolean
    written: boolean
}

const keyOfItem = (kind: PullRefKind | 'omitted', ref: string): string => `${kind === 'omitted' ? 'omit' : kind}:${ref}`

function plannedOf(item: ClassifiedRef): Planned {
    return { kind: item.kind, ref: item.ref, cls: item.cls, preOid: item.preOid, targetOid: item.targetOid, size: item.size, staged: false, written: false }
}

/**
 * Steps 1 to 3 over an open session. Every stop is a value; a crash or a programming error propagates. Step 1 writes nothing;
 * `pull_begin` is the first write, and from there a stop keeps the pending pull and the stage.
 */
export async function pullPrepare(
    session: SyncSession, deps: PullPrepareDeps, snapId: string, options: PullPrepareOptions = {},
): Promise<PullPrepareResult> {
    const progress = { began: false }
    try {
        return await prepare(session, deps, snapId, options, progress)
    } catch (error) {
        const stop = stopFromError(error)
        if (stop === null) {
            throw error
        }
        return progress.began ? { kind: 'stopped', stop, began: true } : { kind: 'stopped', stop }
    }
}

async function prepare(
    session: SyncSession, deps: PullPrepareDeps, snapId: string, options: PullPrepareOptions, progress: { began: boolean },
): Promise<PullPrepareResult> {
    const native = session.native
    const token = session.token

    // 1.1 Record and view; the record refusals run before the target walk, any listing and any ask.
    const read = await readBase(native, token)
    const view = await readView({
        native, token, folderId: session.folderId, verifyFailed: read.kind === 'ok' ? read.record.verifyFailed : [],
    })
    const refusal = pullBeginRefusal(read, { newer: view.newer, rootIds: new Set(view.roots.map(root => root.snapId)) }, options.over)
    if (refusal !== null) {
        throw abort(refusal, 'The record or the folder refuses a pull.')
    }
    const root = targetRootOf(view, snapId)
    if (root === null) {
        throw abort('order', 'The target is not an ok root of the folder.')
    }
    const run: Run = { session, deps, native, token, kId: session.kId, root, snapId, readCap: deps.readObjectCap ?? READ_OBJECT_CAP }

    // 1.2 The `req` tokens the store must know.
    const req = checkReqTokens(root.manifest.req)
    if (req.kind === 'newer') {
        throw abort('newer', 'The root needs a feature this version does not have.')
    }
    if (req.kind === 'damaged') {
        throw abort('damaged', req.reason, { detail: 'invalid', ...deviceOf(root), count: 1 })
    }

    // 1.3 The target walk.
    const walked = await walkTarget({ native, token, root })
    if (walked.status === 'stopped') {
        throw new PullAbort(stopOfFinding(root, walked.stop, 1))
    }
    const tree = walked.tree

    // 1.4 The decision-time read of the commit key, before the local build.
    const base = decisionBaseOf(await deps.backend.readCommit())

    // 1.5 The local build, with the push's table rule.
    const baseRecord = read.kind === 'ok' ? read.record.base : null
    let table: SyncTable | null = null
    if (read.kind === 'ok' && baseRecord !== null && read.table === 'ok') {
        const decoded = decodeSyncTable(read.tableBytes)
        if (decoded.status === 'newer') {
            throw abort('newer', 'The base table was written by a newer version.')
        }
        table = decoded.status === 'ok' ? decoded.table : null
    }
    const record = read.kind === 'ok' ? read.record : null
    const build = await buildLocal(run, table, new Set(), heldInput(record, view, options.held))
    const expect = options.expect
    if (expect !== undefined && (build.state !== expect.state
        || Object.entries(expect.held).some(([id, value]) => build.sides.find(side => side.id === id)?.real !== value))) {
        throw abort('saved', 'This PC changed since the pull was decided.')
    }
    const listing = await ioOf(() => deps.assets.listSized(), 'The asset listing failed.')

    // 1.6 The key-set check, the hash binding and the classes.
    const assetKeys = tree.assets.map(item => item.ref)
    const omittedAssets = tree.omitted.filter(item => item.kind === 'asset').map(item => item.ref)
    const inlayIds = tree.inlays.map(item => item.ref)
    const local = listing.map(item => item.key)
    const probed = await probeTargetKeys(native, token, probeSetOf({ platform: deps.platform, assetKeys, omittedAssets, local }))
    const keys = keySetViolations({ platform: deps.platform, assetKeys, omittedAssets, inlayIds, local, ...probed })
    if (keys.length > 0) {
        throw abort('damaged', 'This PC cannot hold every key of the target.', { detail: 'key', ...deviceOf(root), count: keys.length, keys })
    }
    const lying = hashBindViolations(run.kId, tree.assets)
    if (lying.length > 0) {
        throw abort('damaged', 'A hash-named asset key is bound to another object.', { detail: 'invalid', ...deviceOf(root), count: lying.length })
    }
    const legacyIds = await ioOf(() => deps.legacyInlayIds(), 'The legacy inlay listing failed.')
    // The store's value now, also for a held one: that is what the pull replaces and what the check before its commit reads.
    const localSides: LocalSide[] = build.sides.map((side): LocalSide => {
        const oid = side.real === 'unreadable' ? null : id32FromText(side.real)
        return { id: side.id, oid: oid ?? unreadableSideOid(), unreadable: oid === null }
    })
    const assets = await ioOf(() => classifyAssets(run, tree.assets, listing), 'The assets could not be classified.')
    const inlays = await ioOf(() => classifyInlays(run, tree.inlays, { has: key => deps.store.has(key), legacyIds }), 'The inlays could not be classified.')
    const sideClasses = classifySides(tree.sides, localSides)
    if (!oneClassEach(tree.assets, assets) || !oneClassEach(tree.inlays, inlays)) {
        throw abort('internal', 'A ref of the target has no class or more than one.')
    }
    const preSides = preSidesOf(localSides)
    const localInlayIds = await ioOf(() => deps.inlays.ids(), 'The inlay listing failed.')
    const omittedPre = await preOmittedOf(run, {
        omitted: tree.omitted, listing, inlayIds: new Set(localInlayIds), sides: preSides, targetSideIds: new Set(tree.sides.map(item => item.ref)),
    })

    // A held store the target carries is replaced also when it holds the target's value, so that the advance releases its entry.
    const held = new Set<string>(build.sides.filter(side => side.held).map(side => side.id))
    const sides = sideClasses.sides.map((item): ClassifiedRef => item.cls === 'equal' && held.has(item.ref)
        ? { ...item, cls: 'replacing', preOid: item.targetOid }
        : item)
    const planned: Planned[] = [...assets, ...inlays, ...sides].map(plannedOf)
    const leaves = tree.leaves.map(oid => {
        const source = build.portable.sources.get(oid)
        if (source?.kind === 'unlocked') {
            const local: Ref = [source.tail, source.bytes, source.crc]
            return { oid, tail: source.tail, local }
        }
        return { oid, tail: source?.kind === 'leaf' ? source.tail : null }
    })
    const fetched = leaves.filter(leaf => leaf.tail === null).map(leaf => leaf.oid)

    // 1.7 Locate every object to fetch or stage.
    const located = await locateAll(run, tree, planned, fetched)

    // 1.8 The frame of every fetched leaf, before any write.
    await checkLeaves(run, fetched, located)

    // A pending pull the record cannot hold is refused before the question and the first write.
    const pre: PullPre = {
        state: build.state, manifestOid: id32ToText(build.portable.manifestOid), baseSeq: base.seq, sides: preSides, omitted: omittedPre.omitted,
    }
    const replacing = planned.filter(item => item.cls === 'replacing')
        .map(({ ref, kind, preOid, targetOid }): PullReplacing => ({ ref, kind, preOid, targetOid }))
    if (pullRecordBytes(pre, replacing) >= (deps.recordLimit ?? PULL_RECORD_LIMIT)) {
        throw abort('record-full', 'The pull is too large for the record.', { ...deviceOf(root), count: replacing.length })
    }

    // 1.9 The low-space ask, last.
    const stageOids = stagePlan(tree, planned, fetched, located, run.readCap)
    const additiveBytes = planned.filter(item => item.cls === 'additive').reduce((sum, item) => sum + sizeOf(item), 0)
    const stageBytes = stageOids.reduce((sum, oid) => sum + STAGE_HEADER_BYTES + (located.get(oid)?.len ?? 0), 0)
    const estimate = additiveBytes + stageBytes
    const free = await freeBytesOf(run)
    if (free !== null && free < estimate && await deps.onLowSpace(estimate, free) === 'cancel') {
        return { kind: 'declined' }
    }

    // 2 The pending pull: the first write.
    const begun = await native.pullBegin(token, {
        snapId, target: { state: root.state, manifestOid: root.manifest.oid }, pre,
        ...(options.choice === undefined ? {} : { choice: options.choice }),
        ...(options.over === undefined ? {} : { over: options.over }),
        ...(options.held === undefined ? {} : { held: options.held }),
    })
    progress.began = true

    // 3 The additive phase.
    const phase = new AdditivePhase(run, planned, legacyIds, located)
    await phase.stage(stageOids)
    await phase.appendReplacing()
    await phase.writeAssets()
    await phase.writeInlays()

    const omittedItems: PullPlanItem[] = tree.omitted.map(item => {
        const value = omittedPre.omitted.find(entry => entry.kind === item.kind && entry.ref === item.ref)
        return {
            key: keyOfItem('omitted', item.ref), kind: 'omitted', ref: item.ref, cls: 'omitted', targetOid: null, preOid: value?.oid ?? null,
            staged: false, written: false,
        }
    })
    return {
        kind: 'prepared',
        prepared: {
            snapId, root, device: { label: root.device.label, createdAt: root.createdAt }, tree,
            items: [
                ...planned.map((item): PullPlanItem => ({
                    key: keyOfItem(item.kind, item.ref), kind: item.kind, ref: item.ref, cls: item.cls, targetOid: item.targetOid, preOid: item.preOid,
                    staged: item.staged, written: item.written,
                })),
                ...omittedItems,
            ],
            leaves: leaves.map(leaf => ({ ...leaf, staged: phase.isStaged(leaf.oid) })),
            base, pre, packs: begun.packs, ignored: sideClasses.ignored + omittedPre.ignored,
            plainLens: new Map([...located].filter(([oid]) => phase.isStaged(oid)).map(([oid, held]): [string, number] => [oid, held.plainLen])),
            omittedSizes: omittedPre.sizes,
        },
    }
}

// ---------------------------------------------------------------- step 1.7 and 1.8

/** One object a position of the target names: the kinds that position allows and the size a bucket gives it. */
interface Want {
    readonly oid: string
    readonly kinds: readonly number[]
    readonly size: number | null
}

/** `locate` over every oid the pull fetches or stages: the tree, the fetched leaves, additive and replacing items. */
async function locateAll(run: Run, tree: TargetTree, planned: readonly Planned[], fetched: readonly string[]): Promise<Map<string, Located>> {
    const wants: Want[] = []
    for (const object of tree.tree) {
        wants.push({ oid: object.oid, kinds: [object.role === 'parent' ? KIND_PARENT : object.role === 'bucket' ? KIND_BUCKET : KIND_OMITTED_LIST], size: null })
    }
    const bigParents = new Set(tree.bigParents)
    for (const oid of fetched) {
        wants.push({ oid, kinds: bigParents.has(oid) ? [KIND_LEAF] : [KIND_LEAF, KIND_PARENT], size: null })
    }
    for (const item of planned) {
        if (item.cls !== 'equal') {
            wants.push({ oid: item.targetOid, kinds: [item.kind === 'asset' ? KIND_ASSET : item.kind === 'inlay' ? KIND_INLAY : KIND_SIDE], size: item.size })
        }
    }
    const oids = [...new Set(wants.map(want => want.oid))]
    const replies = await run.native.locate(run.token, oids.map(idOf))
    const located = new Map<string, Located>()
    const missing: string[] = []
    const badOnly: string[] = []
    replies.forEach((reply, index) => {
        if (reply.status === 'ok') {
            located.set(oids[index], reply)
        } else if (reply.status === 'missing') {
            missing.push(oids[index])
        } else {
            badOnly.push(oids[index])
        }
    })
    const lies = new Set(wants.filter(want => {
        const found = located.get(want.oid)
        return found !== undefined && (!want.kinds.includes(found.kind) || (want.size !== null && want.size !== found.plainLen))
    }).map(want => want.oid))
    if (missing.length > 0) {
        throw new PullAbort(stopOfFinding(run.root, missingFinding(missing[0]), missing.length))
    }
    if (badOnly.length > 0) {
        throw new PullAbort(stopOfFinding(run.root, unreadableFinding(badOnly[0]), badOnly.length))
    }
    if (lies.size > 0) {
        const finding: PullTreeStop = { code: 'damaged', detail: 'invalid', discard: false, oid: [...lies][0], reason: 'An object is not the kind or size its position names.' }
        throw new PullAbort(stopOfFinding(run.root, finding, lies.size))
    }
    return located
}

/** Every fetched leaf judged by its frame (at or below the cap) or its header (above it) before any write; a too-new one is `newer` (I12). */
async function checkLeaves(run: Run, fetched: readonly string[], located: ReadonlyMap<string, Located>): Promise<void> {
    const small = fetched.filter(oid => (located.get(oid)?.plainLen ?? 0) <= run.readCap)
    const large = fetched.filter(oid => (located.get(oid)?.plainLen ?? 0) > run.readCap)
    const findings: PullTreeStop[] = []
    const judge = (oid: string, read: ObjRead, head: boolean): void => {
        if (read.status === 'ok') {
            const stop = leafFrameStop(read.plain, oid, { head })
            if (stop !== null) {
                findings.push(stop)
            }
        } else if (read.status === 'missing') {
            findings.push(missingFinding(oid))
        } else if (read.status === 'damaged') {
            findings.push(unreadableFinding(oid))
        } else {
            throw abort('internal', 'A leaf was answered as too large or deferred.')
        }
    }
    await readEach(run.native, run.token, small, (oid, read) => judge(oid, read, false))
    if (large.length > 0) {
        const heads = await run.native.leafHead(run.token, large.map(idOf))
        if (heads.length !== large.length) {
            throw abort('internal', 'A head answered another number of objects than it was asked.')
        }
        large.forEach((oid, index) => {
            if (id32ToText(heads[index].oid) !== oid) {
                throw abort('internal', 'A head answered another object than the one asked for at that position.')
            }
            judge(oid, heads[index], true)
        })
    }
    const chosen = firstFinding(findings)
    if (chosen !== null) {
        const same = findings.filter(finding => finding.code === chosen.code && finding.detail === chosen.detail).length
        throw new PullAbort(stopOfFinding(run.root, chosen, same))
    }
}

/** The distinct oids step 3 stages: the tree, the fetched leaves, every replacing item and every additive object above the read cap. */
function stagePlan(tree: TargetTree, planned: readonly Planned[], fetched: readonly string[], located: ReadonlyMap<string, Located>, readCap: number): string[] {
    const out = new Set<string>()
    for (const object of tree.tree) {
        out.add(object.oid)
    }
    for (const oid of fetched) {
        out.add(oid)
    }
    for (const item of planned) {
        if (item.cls === 'replacing' || (item.cls === 'additive' && (located.get(item.targetOid)?.plainLen ?? 0) > readCap)) {
            out.add(item.targetOid)
        }
    }
    return [...out]
}

/** The smaller of the free bytes the stage and the app data volumes report; null when neither is known. */
async function freeBytesOf(run: Run): Promise<number | null> {
    const free = await run.native.pullFree(run.token)
    const known = [free.appDir, free.stage].filter((value): value is number => value !== null)
    return known.length === 0 ? null : Math.min(...known)
}

// ---------------------------------------------------------------- step 3

/** One asset or inlay body as an async sequence of pieces. */
type Pieces = AsyncIterable<Uint8Array>

/** A store failure of step 3 is `io` naming the ref; a stop, a native failure and a crash pass through. */
function guardFor(ref: string, message: string): <T>(work: () => Promise<T>) => Promise<T> {
    return async <T>(work: () => Promise<T>): Promise<T> => {
        try {
            return await work()
        } catch (error) {
            if (error instanceof PullAbort || error instanceof SyncNativeError) {
                throw error
            }
            throw abort('io', message, { ref })
        }
    }
}

class AdditivePhase {
    private readonly stagedOids = new Set<string>()
    private window = new Map<string, Uint8Array>()

    constructor(
        private readonly run: Run,
        private readonly planned: Planned[],
        private readonly legacyIds: ReadonlySet<string>,
        private readonly located: ReadonlyMap<string, Located>,
    ) {}

    isStaged(oid: string): boolean {
        return this.stagedOids.has(oid)
    }

    private get native(): SyncSessionNative {
        return this.run.native
    }

    /** 3.1: the verified copies. A missing or damaged object stops here, before any write. */
    async stage(oids: readonly string[]): Promise<void> {
        const todo = oids.filter(oid => !this.stagedOids.has(oid))
        if (todo.length > 0) {
            const replies = await this.native.stageObjects(this.run.token, this.run.snapId, todo.map(idOf))
            if (replies.length !== todo.length) {
                throw abort('internal', 'A stage answered another number of objects than it was asked.')
            }
            const findings: PullTreeStop[] = []
            replies.forEach((reply, index) => {
                const oid = todo[index]
                if (id32ToText(reply.oid) !== oid) {
                    throw abort('internal', 'A stage answered another object than the one asked for at that position.')
                }
                if (reply.status === 'staged') {
                    this.stagedOids.add(oid)
                } else {
                    findings.push(reply.status === 'missing' ? missingFinding(oid) : unreadableFinding(oid))
                }
            })
            const chosen = findings.find(finding => finding.code === 'missing') ?? findings[0]
            if (chosen !== undefined) {
                throw new PullAbort(stopOfFinding(this.run.root, chosen, findings.filter(finding => finding.code === chosen.code).length))
            }
        }
        for (const item of this.planned) {
            item.staged = this.stagedOids.has(item.targetOid)
        }
    }

    /** Every item classified replacing goes into `pending.replacing` once its envelope is staged. */
    async appendReplacing(): Promise<void> {
        for (const item of this.planned) {
            if (item.cls === 'replacing') {
                await this.append(item)
            }
        }
    }

    private async append(item: Planned): Promise<void> {
        await this.native.pullAddReplacing(this.run.token, { ref: item.ref, kind: item.kind, preOid: item.preOid, targetOid: item.targetOid })
    }

    /** An item another writer made present: its envelope is staged, then it is appended (the stage reply first). */
    private async move(item: Planned, preOid: string | null): Promise<void> {
        item.cls = 'replacing'
        item.preOid = preOid
        await this.stage([item.targetOid])
        await this.append(item)
    }

    // ---- the plaintext of an object

    /** The plaintext of one object at or below the cap, read in windows of the next items that need one. */
    private async plainOf(oid: string, upcoming: readonly Planned[]): Promise<Uint8Array> {
        const held = this.window.get(oid)
        if (held !== undefined) {
            return held
        }
        const wanted: string[] = [oid]
        let bytes = 0
        for (const item of upcoming) {
            if (wanted.length >= PULL_OID_BATCH || bytes + sizeOf(item) > WINDOW_BYTES) {
                break
            }
            if (!wanted.includes(item.targetOid) && (this.located.get(item.targetOid)?.plainLen ?? 0) <= this.run.readCap) {
                wanted.push(item.targetOid)
                bytes += sizeOf(item)
            }
        }
        const next = new Map<string, Uint8Array>()
        const findings: PullTreeStop[] = []
        await readEach(this.native, this.run.token, wanted, (read, answer) => {
            if (answer.status === 'ok') {
                next.set(read, answer.plain)
            } else if (answer.status === 'missing') {
                findings.push(missingFinding(read))
            } else if (answer.status === 'damaged') {
                findings.push(unreadableFinding(read))
            } else {
                throw abort('internal', 'An object at or below the cap was answered as too large.')
            }
        })
        if (findings.length > 0) {
            throw new PullAbort(stopOfFinding(this.run.root, findings[0], findings.length))
        }
        this.window = next
        const got = next.get(oid)
        if (got === undefined) {
            throw abort('internal', 'A read left out an object it was asked for.')
        }
        return got
    }

    /** The pieces of a staged object, chunk by chunk, until `plainLen` bytes are held. A failed read is `io` naming `ref`. */
    private async *stagePieces(oid: string, plainLen: number, ref: string): Pieces {
        const id = idOf(oid)
        let held = 0
        for (let chunk = 0; held < plainLen; chunk++) {
            let reply: StageReadReply
            try {
                reply = await this.native.stageRead(this.run.token, this.run.snapId, id, chunk, plainLen)
            } catch (error) {
                if (error instanceof SyncNativeError && error.code === 'io') {
                    throw abort('io', 'The staged copy could not be read.', { ref })
                }
                throw error
            }
            if (reply.status !== 'ok') {
                throw abort('io', 'The staged copy could not be read.', { ref })
            }
            held += reply.plain.length
            yield reply.plain
        }
    }

    private locatedOf(item: Planned): Located {
        const found = this.located.get(item.targetOid)
        if (found === undefined) {
            throw abort('internal', 'An object to write was not located.')
        }
        return found
    }

    // ---- 3.2 assets

    async writeAssets(): Promise<void> {
        const todo = this.planned.filter(item => item.kind === 'asset' && item.cls === 'additive').sort((a, b) => compareText(a.ref, b.ref))
        for (let index = 0; index < todo.length; index++) {
            await this.writeAsset(todo[index], todo.slice(index))
        }
    }

    private async writeAsset(item: Planned, upcoming: readonly Planned[]): Promise<void> {
        const { deps } = this.run
        const key = item.ref
        const guard = guardFor(key, 'The asset could not be written.')
        await deps.noteAndSettle(key)
        if (await guard(() => deps.store.has(key))) {
            await this.recheckPresent(item)
            return
        }
        const located = this.locatedOf(item)
        const first = located.plainLen > this.run.readCap ? null : await this.plainOf(item.targetOid, upcoming)
        const pieces: Pieces = first === null
            ? this.stagePieces(item.targetOid, located.plainLen, key)
            : (async function* (): Pieces { yield first })()
        const writer = deps.store.openWriter(`${dirOf(key)}/incoming-${uuidv4()}`)
        try {
            for await (const piece of pieces) {
                await guard(() => writer.write(piece))
            }
            await guard(() => writer.finish(key))
        } catch (error) {
            await writer.abort()
            throw error
        }
        item.written = true
        if (assetOidFromName(this.run.kId, key) !== null) {
            return
        }
        // Another writer may have won between the absence check and `finish`, which kept its value.
        const now = await localOidOf(this.run, { kind: 'asset', key, size: item.size ?? 0 })
        const text = now.status === 'ok' ? id32ToText(now.oid) : null
        if (text !== item.targetOid) {
            item.written = false
            await this.move(item, text)
        }
    }

    /** The key was present at its re-check: classify it again by the step 1.6 rule; equal is skipped, another value is moved. */
    private async recheckPresent(item: Planned): Promise<void> {
        const { deps, kId } = this.run
        const key = item.ref
        const named = assetOidFromName(kId, key)
        if (named !== null) {
            const listed = (await deps.assets.listSized()).find(entry => entry.key === key)
            if (listed !== undefined && listed.size === item.size) {
                item.cls = 'equal'
            } else {
                await this.move(item, id32ToText(named))
            }
            return
        }
        const now = await localOidOf(this.run, { kind: 'asset', key, size: item.size ?? 0 })
        const text = now.status === 'ok' ? id32ToText(now.oid) : null
        if (text === item.targetOid) {
            item.cls = 'equal'
        } else {
            await this.move(item, text)
        }
    }

    // ---- 3.3 inlays

    async writeInlays(): Promise<void> {
        const todo = this.planned.filter(item => item.kind === 'inlay' && item.cls === 'additive').sort((a, b) => compareText(a.ref, b.ref))
        for (let index = 0; index < todo.length; index++) {
            await this.writeInlay(todo[index], todo.slice(index))
        }
    }

    private async writeInlay(item: Planned, upcoming: readonly Planned[]): Promise<void> {
        const { deps } = this.run
        const id = item.ref
        const meta = inlayMetaKey(id)
        if (meta === null) {
            throw abort('internal', 'An inlay id has no meta key.')
        }
        const guard = guardFor(id, 'The inlay could not be written.')
        // The lock is held for the check and the write only; a moved inlay is staged after it is released.
        const outcome = await withInlayLock(id, async (): Promise<{ readonly kind: 'written' } | { readonly kind: 'equal' } | { readonly kind: 'moved', readonly preOid: string | null }> => {
            const present = await guard(() => deps.store.has(meta))
            if (!present && this.legacyIds.has(id)) {
                return { kind: 'moved', preOid: null }
            }
            if (!present) {
                await this.putInlay(item, upcoming, guard)
                return { kind: 'written' }
            }
            const now = await localOidOf(this.run, { kind: 'inlay', id })
            const text = now.status === 'ok' ? id32ToText(now.oid) : null
            return text === item.targetOid ? { kind: 'equal' } : { kind: 'moved', preOid: text }
        })
        if (outcome.kind === 'written') {
            item.written = true
        } else if (outcome.kind === 'equal') {
            item.cls = 'equal'
        } else {
            await this.move(item, outcome.preOid)
        }
    }

    /** Reads the inlay's plaintext, binds its meta to the id and writes it through `writeAppInlay`. */
    private async putInlay(item: Planned, upcoming: readonly Planned[], guard: <T>(work: () => Promise<T>) => Promise<T>): Promise<void> {
        const id = item.ref
        const located = this.locatedOf(item)
        const invalid = (reason: string): PullAbort => abort('damaged', reason, { detail: 'invalid', ...deviceOf(this.run.root), count: 1 })
        const typeOf = (meta: InlayMeta): string => (meta.repr === 'blob' ? meta.mime : '')
        let meta: InlayMeta
        let body: Blob
        if (located.plainLen <= this.run.readCap) {
            const parsed = decodeInlayPlain(await this.plainOf(item.targetOid, upcoming))
            if (parsed === null) {
                throw invalid('The inlay is not the plaintext its format names.')
            }
            meta = parsed.meta
            body = new Blob([parsed.body.slice()], { type: typeOf(parsed.meta) })
        } else {
            const head: Uint8Array<ArrayBuffer>[] = []
            const rest: Uint8Array<ArrayBuffer>[] = []
            let headBytes = 0
            let parsed: InlayMeta | null = null
            for await (const piece of this.stagePieces(item.targetOid, located.plainLen, id)) {
                if (parsed !== null) {
                    rest.push(piece.slice())
                    continue
                }
                head.push(piece.slice())
                headBytes += piece.length
                const prefix = new Uint8Array(headBytes)
                let at = 0
                for (const part of head) {
                    prefix.set(part, at)
                    at += part.length
                }
                const attempt = decodeInlayHead(prefix)
                if (attempt.status === 'invalid' || (attempt.status === 'short' && attempt.need !== null && attempt.need > located.plainLen)) {
                    throw invalid('The inlay head is not the head its format names.')
                }
                if (attempt.status === 'ok') {
                    parsed = attempt.meta
                    rest.push(prefix.slice(attempt.bodyAt))
                }
            }
            if (parsed === null) {
                throw invalid('The inlay ends inside its head.')
            }
            meta = parsed
            body = new Blob(rest, { type: typeOf(parsed) })
        }
        if (meta.id !== id) {
            throw invalid('The inlay names another id than its ref.')
        }
        const textRepr = meta.repr === 'blob' ? undefined : meta.repr
        await guard(() => writeAppInlay(this.run.deps.store, id, { ...meta.fields, data: body }, { textRepr }))
    }
}
