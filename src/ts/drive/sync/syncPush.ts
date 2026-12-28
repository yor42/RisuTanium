import { sha256 } from '@noble/hashes/sha2.js'
import { keyOfTail, type CommitKey } from '../../storage/store2/format'
import type { Store2Backend } from '../../storage/store2/backend/types'
import { classifyCommitRead, replacedStamp } from '../../storage/store2/commitKey'
import { withBusy } from '../../process/memory/busyActions'
import type { SizedAssetKey } from '../../storage/tauriAssetBatch'
import type { ExportableInlay } from '../inlayBackupExport'
import type { StoreSideSectionId } from '../rtb/entryNames'
import { defaultSideBackends, type SideBackends } from '../rtb/sideStores'
import { readBase, type BaseInfoSummary, type BaseRead, type BaseSummary } from './baseRecord'
import {
    assetBucketOf, assetOidFromName, bucketOids, buildBuckets, inlayBucketOf, KIND_ASSET, KIND_BUCKET, parseBucketBody,
    type Bucket, type BucketItem, type BucketSet,
} from './buckets'
import { inlayOid, inlayPlainOf, KIND_INLAY } from './inlayPlain'
import { localState, baseState as baseStateOf, type CarriedState, type PermanentOmissions } from './localState'
import { id32FromText, id32ToText, oidOf } from './objectIds'
import { leftOutToName, lostKeysToName } from './phoneUpload'
import { KIND_LEAF, KIND_PARENT, PortableError, buildPortable, type FolderKeys, type PortableResult } from './portable'
import { pageHoldsLandedPull } from './pullCommit'
import {
    buildMax, buildOmitted, classifyRoot, encodeRoot, KIND_OMITTED_LIST, LINEAGE_CAP, SUPERSEDES_CAP,
    type OmittedItem, type RootBody, type RootDevice,
} from './snapshotRoot'
import type { SyncChoice } from './syncAsk'
import { rootSupersedes } from './syncCases'
import { randomId26, systemRng, type NotOpened, type Rng, type SlotOptions } from './syncKeys'
import {
    HELD_OWNER, PUT_CHANGED, PUT_MISMATCH, PUT_OK, PUT_RETURNED, PUT_TOO_LARGE, PUT_UNREADABLE, SyncNativeError,
    type AssetReq, type HeldSides, type ObjFrame, type PushOver, type SyncNative, type SyncSessionNative,
} from './syncNative'
import { withSyncSession, type SyncSession } from './syncSession'
import { findHeldCopy, heldInput, heldStateOf, type HeldInput } from './heldSides'
import { buildSide, KIND_SIDE, SYNCED_SIDE_IDS, unreadableSideOid } from './syncSides'
import { decodeSyncTable, encodeSyncTable, restoreSignal, type SyncTable } from './syncTable'
import { publishCheck, tipsOf } from './tips'
import { readView, type SyncView, type ViewRoot } from './syncView'

/**
 * The push of the sync folder (#410 S3b, D4.1 to D4.13): the busy entry and the flush, the key session, the folder view and
 * R, the recovery of a pending push, the preconditions, the build of the portable tree with its assets, inlays, sides,
 * buckets and state, the dedupe, the packs in class order (leaf, side, asset, tree), the table and the pending record, the
 * root, then the verify and the advance of the base, and the own-tip repair. Nothing here writes a folder or device byte
 * itself: every write is a native command, one at a time.
 *
 * What a run answers is a `PushResult`. A stop carries a plan code and never a path; `published` and `unchanged` carry
 * everything the verify, advance and own-tip steps need while the session is still open (`finish` runs inside it, and
 * `finishPush` is its default).
 *
 * Omissions (D0.3): a leaf whose seal does not match its hash rebuilds the whole tree once with that key untrusted and
 * stops `unstable` the second time; a mutable item (an inlay, a side, a literal asset) is re-hashed and sealed once more and
 * then carried from the parent root or left out `changed`; a hash-named asset that does not match its name is left out
 * `unreadable` and counted in the state at its name-derived oid, so it never makes every run push again.
 */

export type PushStopCode =
    | 'busy' | 'session-gone' | 'order' | 'folder-changed' | 'newer' | 'not-fast-forward' | 'needs-choice' | 'store-damaged'
    | 'unstable' | 'moved' | 'base-damaged' | 'verify-failed' | 'pull-pending' | 'io' | 'internal'
    /** No sync folder is recorded on this device, or the folder's marker does not read: a person can act on both. */
    | 'not-bound' | 'marker-not-ok'
    /** This page holds a landed pull: it must reload before another push or pull (D:373). */
    | 'restart'
    /** The person canceled the upload. The pending push and every finished pack stay. */
    | 'canceled'
    /** The vault gives no answer now: the settings cannot be unlocked. */
    | 'keys-locked'
    /** A phone's sync folder is bound but the app cannot reach it any more. */
    | 'access-lost'

const STOP_CODES: ReadonlySet<string> = new Set<PushStopCode>([
    'busy', 'session-gone', 'order', 'folder-changed', 'newer', 'not-fast-forward', 'needs-choice', 'store-damaged', 'unstable',
    'moved', 'base-damaged', 'verify-failed', 'pull-pending', 'io', 'internal', 'restart', 'not-bound', 'marker-not-ok', 'canceled', 'keys-locked',
    'access-lost',
])

/** Why a push stopped: a code, and for the asks and the divergence the case that decides what the person is asked. */
export interface PushStop {
    readonly code: PushStopCode
    readonly case?: 'table' | 'restore' | 'choice' | 'join' | 'base-gone' | 'ahead' | 'rollback' | 'unrelated' | 'multiple'
    readonly message?: string
}

export class PushError extends Error {
    constructor(readonly code: PushStopCode, message: string, readonly detail?: PushStop['case']) {
        super(message)
        this.name = 'PushError'
    }
}

/** A leaf did not seal under its hash: the tree is rebuilt once with that table key untrusted. */
class RebuildSignal extends Error {
    constructor(readonly tail: string) {
        super(`The leaf ${tail} did not seal under its hash.`)
        this.name = 'RebuildSignal'
    }
}

/**
 * Where a run is. `check`: the folder is bound. `upload`: the begin of a push comes next, and no pull follows in this run.
 * `publish`: every object is put and Cancel is no longer asked. `pull`: this PC's data is about to be read for another PC's.
 * `replace`: the finish of an old pull is about to write. `store`: a half-written store is about to be written back.
 */
export type SyncPhase = 'check' | 'upload' | 'publish' | 'pull' | 'replace' | 'store'

/** The plaintext bytes an upload has handed to the folder out of those it planned to send. */
export interface UploadProgress {
    readonly bytes: number
    readonly totalBytes: number
}

/** What the page is told about a run; the run waits for `phase`. Answering `cancel` to `upload` ends the upload. */
export interface SyncWatch {
    phase(phase: SyncPhase): void | Promise<void>
    upload(progress: UploadProgress): 'cancel' | void
}

/**
 * What a phone's upload needs beyond a PC's: the unlock step of its settings and the two questions that go with it. They
 * travel in one object, so no phone path has the unlock step without the questions.
 */
export interface PhoneUpload {
    readonly keys: FolderKeys
    onLostKeys(names: readonly string[]): Promise<'continue' | 'cancel'>
    onLeftOut(items: readonly OmittedItem[]): Promise<'continue' | 'cancel'>
}

export interface PushDeps {
    /** Set on a phone only. */
    readonly phone?: PhoneUpload
    readonly watch?: SyncWatch
    readonly backend: Store2Backend
    readonly assets: { listSized(): Promise<readonly SizedAssetKey[]> }
    readonly inlays: {
        ids(): Promise<readonly string[]>
        open(id: string): Promise<ExportableInlay | 'unsupported' | null>
    }
    readonly sideBackends?: SideBackends
    /** Saves every pending change to the stores before the build reads them. */
    flush(): Promise<void>
    readonly device: RootDevice
    readonly writer: string
    now(): number
    newSnapId(): string
    /** Asked when the planned upload would leave less than two pack caps free where the folder lives (G-p); Cancel writes nothing. */
    onLowSpace?(plannedBytes: number, freeBytes: number): Promise<'continue' | 'cancel'>
}

export function randomSnapId(rng: Rng = systemRng): string {
    return randomId26(rng)
}

export interface PushInput {
    readonly slots: SyncNative
    readonly session: SyncSessionNative
    readonly password: Uint8Array
    readonly deps: PushDeps
    readonly slotOptions?: SlotOptions
    /** Runs inside the session with the outcome of the publish or the no-change check; the default is `finishPush`. */
    readonly finish?: (outcome: PushedInSession, session: SyncSession) => Promise<PushResult>
}

// ---------------------------------------------------------------- the store mark

/**
 * The commit key as a sync reads it: `mark` names the last tree-replacing write of the store (`none` without one), `stampSeq`
 * the commit `seq` that write took, null when the key holds no usable number, and `seq` the key's own. Every restore and the
 * pull's commit set the stamp; an ordinary save keeps it.
 */
export interface StoreMark {
    readonly mark: string
    readonly stampSeq: number | null
    readonly seq: number
}

const MARK_LENGTH = 32

export function markOfKey(key: CommitKey): StoreMark {
    const stamp = replacedStamp(key)
    if (stamp === null) {
        return { mark: 'none', stampSeq: null, seq: key.seq }
    }
    const digest = sha256(new TextEncoder().encode(stamp))
    const mark = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('').slice(0, MARK_LENGTH)
    const parsed: unknown = JSON.parse(stamp)
    const stampSeq = typeof parsed === 'object' && parsed !== null && 'seq' in parsed && typeof parsed.seq === 'number' && Number.isFinite(parsed.seq)
        ? parsed.seq
        : null
    return { mark, stampSeq, seq: key.seq }
}

export async function storeMarkOf(backend: Store2Backend): Promise<StoreMark> {
    const classified = classifyCommitRead(await backend.readCommit())
    switch (classified.status) {
        case 'parsed':
            return markOfKey(classified.value)
        case 'too-new':
            throw new PushError('newer', 'The commit key was written by a newer version.')
        case 'absent':
        case 'damaged':
            throw new PushError('store-damaged', 'The commit key cannot be used.')
    }
}

// ---------------------------------------------------------------- what a build holds

type Source =
    | { readonly kind: 'leaf', readonly tail: string }
    | { readonly kind: 'frame', readonly frame: Uint8Array }
    | { readonly kind: 'side', readonly id: StoreSideSectionId }
    | { readonly kind: 'inlay', readonly id: string }
    | { readonly kind: 'asset', readonly key: string, readonly literal: boolean }
    /** A half-written store's whole copy, read from the folder or a stage. */
    | { readonly kind: 'held', readonly id: StoreSideSectionId, load(): Promise<Uint8Array | null> }

/** One object of the run: its id, its kind byte, its plaintext length and where its bytes are read from when it is sealed. */
export interface HeldObject {
    readonly oid: Uint8Array
    readonly kind: number
    readonly len: number
    readonly source: Source
}

interface BuiltItem {
    readonly key: string
    readonly oid: Uint8Array
    readonly size: number
    readonly literal: boolean
}

interface BuiltSide {
    readonly id: StoreSideSectionId
    readonly oid: Uint8Array
    readonly len: number
    /** The store cannot be read, or it is held and its whole copy is gone. */
    readonly unreadable: boolean
    /** What the store holds now, as oid text or `unreadable`; `oid` differs from it for a held store that is not whole. */
    readonly real: string
    /** The record holds an entry for it. */
    readonly held: boolean
}

export interface PushBuild {
    readonly portable: PortableResult
    readonly assets: readonly BuiltItem[]
    readonly inlays: readonly BuiltItem[]
    readonly sides: readonly BuiltSide[]
    /** What the build itself left out: units, and assets and inlays that could not be read or hashed. */
    readonly omitted: readonly OmittedItem[]
    /** Every tree object of the build (leaves and parent frames) by oid text: the objects a repair can seal again. */
    readonly held: ReadonlyMap<string, HeldObject>
    /**
     * One object per ref (asset key, inlay id, side id) at the oid planned for it. Refs that share an oid stay separate here:
     * what a ref ends up naming is decided by its own source, never by another ref's.
     */
    readonly refs: readonly HeldObject[]
    /** The state of what this PC holds now, items at the oids this run built. */
    readonly state: string
    readonly eligible: number
    readonly hits: number
    /** The bodies of held stores read so far, by oid text. */
    readonly heldBytes: Map<string, Uint8Array>
}

export interface PushCommon {
    readonly session: SyncSession
    readonly deps: PushDeps
    readonly view: SyncView
    readonly record: BaseSummary | null
    readonly base: BaseInfoSummary | null
    readonly build: PushBuild
}

/** What the own-tip check of a run found: objects of this PC's last root put back, and objects this PC no longer holds. */
export interface RepairReport {
    readonly repaired: number
    readonly gone: number
    /** Table tails of trusted local leaves that no longer hash to their recorded oid; dropped from the table. */
    readonly rotted: readonly string[]
}

export type Unchanged = PushCommon & { readonly kind: 'unchanged', readonly repair?: RepairReport }

export type Published = PushCommon & {
    readonly kind: 'published'
    readonly snapId: string
    readonly root: RootBody
    /** Every oid the root names that is carried: what the verify step checks, reused ones included. */
    readonly closure: readonly Uint8Array[]
    /** The `pending.baseState` text recorded before the root. */
    readonly baseState: string
}

export type PushedInSession = Unchanged | Published

export type PushResult =
    | { readonly kind: 'unlock', readonly result: NotOpened }
    | { readonly kind: 'stopped', readonly stop: PushStop }
    /** The person declined at the low-space question, or at a phone's question about lost keys: nothing was written. */
    | { readonly kind: 'declined' }
    | Unchanged
    | Published

const text = id32ToText
const ZERO_OID = new Uint8Array(32)
const HASH_BATCH = 64
const NEED_BATCH = 512
const ASSET_PUT_BATCH = 16
const MEMORY_FRAMES = 64
const MEMORY_BYTES = 4 * 1024 * 1024
const MAX_SEAL_ROUNDS = 32
const PACK_CAP_BYTES = 64 * 1024 * 1024

// ---------------------------------------------------------------- the seam recovery fills

export interface RecoveryContext {
    readonly session: SyncSession
    readonly deps: PushDeps
    readonly record: BaseSummary | null
    readonly view: SyncView
}

export interface RecoveryResult {
    readonly stop: PushStop | null
    /** True when recovery changed the base record or the folder, so the page reads both again. */
    readonly reread: boolean
}

function isVerifyFailed(error: unknown): boolean {
    return error instanceof SyncNativeError && error.code === 'verify-failed'
}

export function oidsOfText(texts: Iterable<string>): Uint8Array[] {
    const out: Uint8Array[] = []
    for (const oidText of texts) {
        const oid = id32FromText(oidText)
        if (oid !== null) {
            out.push(oid)
        }
    }
    return out
}

/**
 * The recovery of a pending push at session start (D4.12). Rust removes stale tables and this PC's own temps over a parsed
 * record and classifies the pending push; this page acts only on `present`: the root's closure from the view goes to the
 * verify, a pass adopts the root with `pending.baseState` whatever the local state is now (I16), a failure leaves the root in
 * `verifyFailed` for the next push to supersede. A root already in `verifyFailed` is treated as absent: never re-verified,
 * never adopted, even if what it lacked has since been uploaded by another PC (N1). Precondition 1 has run before this call.
 */
export async function recoverPending(context: RecoveryContext): Promise<RecoveryResult> {
    const { session, record, view } = context
    const none: RecoveryResult = { stop: null, reread: false }
    const reply = await session.native.recover(session.token)
    if (reply.action !== 'present' || reply.snapId === null) {
        return none
    }
    if (record !== null && record.verifyFailed.includes(reply.snapId)) {
        return none
    }
    try {
        await session.native.pushVerify(session.token, oidsOfText(view.closures.get(reply.snapId) ?? []))
    } catch (error) {
        if (isVerifyFailed(error)) {
            return { stop: null, reread: true }
        }
        throw error
    }
    await session.native.pushAdvance(session.token)
    return { stop: null, reread: true }
}

// ---------------------------------------------------------------- entry

/** The whole push: busy entry, flush, key session, then `pushInSession`. Every stop is a value; a crash propagates. */
export async function pushSnapshot(input: PushInput): Promise<PushResult> {
    // A page that holds a landed pull stops before it waits for the busy entry or flushes anything.
    if (pageHoldsLandedPull()) {
        return stopped('restart')
    }
    return await withBusy('sync', async () => {
        await input.deps.flush()
        try {
            const outcome = await withSyncSession(input.slots, input.session, input.password, async (session): Promise<PushResult> => {
                // A newer stop writes nothing, the close included: the page marks the stops Rust cannot know (a root body or a
                // local unit newer than this build).
                const result = await pushInSession(session, input.deps).catch((error: unknown) => {
                    if (stopOf(error)?.code === 'newer') {
                        session.discardOnClose()
                    }
                    throw error
                })
                if (result.kind === 'stopped' && result.stop.code === 'newer') {
                    session.discardOnClose()
                }
                return result.kind === 'unchanged' || result.kind === 'published'
                    ? await (input.finish ?? finishPush)(result, session)
                    : result
            }, input.slotOptions)
            return outcome.kind === 'ok' ? outcome.value : { kind: 'unlock', result: outcome.result }
        } catch (error) {
            const stop = stopOf(error)
            if (stop === null) {
                throw error
            }
            return { kind: 'stopped', stop }
        }
    })
}

export function stopOf(error: unknown): PushStop | null {
    if (error instanceof SyncNativeError) {
        return { code: STOP_CODES.has(error.code) ? error.code as PushStopCode : 'internal', message: error.code }
    }
    if (error instanceof PortableError) {
        return { code: error.code, message: error.message }
    }
    if (error instanceof PushError) {
        return { code: error.code, ...(error.detail === undefined ? {} : { case: error.detail }), message: error.message }
    }
    return null
}

function stopped(code: PushStopCode, detail?: PushStop['case']): PushResult {
    return { kind: 'stopped', stop: detail === undefined ? { code } : { code, case: detail } }
}

export interface Run {
    readonly session: SyncSession
    readonly deps: PushDeps
    readonly native: SyncSessionNative
    readonly token: number
    readonly kId: Uint8Array
}

export function runOf(session: SyncSession, deps: PushDeps): Run {
    return { session, deps, native: session.native, token: session.token, kId: session.kId }
}

function divergenceCase(base: BaseInfoSummary | null, view: SyncView): NonNullable<PushStop['case']> {
    if (base === null) {
        return 'join'
    }
    const tips = tipsOf(view.kept)
    if (tips.length >= 2) {
        return 'multiple'
    }
    if (tips.length === 0) {
        return 'base-gone'
    }
    const tip = tips[0]
    if (tip.lineage.includes(base.snapId)) {
        return 'ahead'
    }
    if (base.lineage.includes(tip.snapId)) {
        return 'rollback'
    }
    return 'unrelated'
}

function verifyFailedOf(read: BaseRead): readonly string[] {
    return read.kind === 'ok' ? read.record.verifyFailed : []
}

/** The push over an open session, through the publish of the root (or the finding that nothing changed). */
export async function pushInSession(session: SyncSession, deps: PushDeps): Promise<PushResult> {
    const run = runOf(session, deps)
    const look = async (): Promise<{ read: BaseRead, view: SyncView }> => {
        const read = await readBase(run.native, run.token)
        const view = await readView({ native: run.native, token: run.token, folderId: session.folderId, verifyFailed: verifyFailedOf(read) })
        return { read, view }
    }
    let { read, view } = await look()
    if (read.kind === 'damaged') {
        return stopped('base-damaged')
    }
    // Precondition 1, before recovery may write anything (I12).
    if (view.newer) {
        return stopped('newer')
    }
    const recovered = await recoverPending({ session, deps, record: read.kind === 'ok' ? read.record : null, view })
    if (recovered.stop !== null) {
        return { kind: 'stopped', stop: recovered.stop }
    }
    if (recovered.reread) {
        ({ read, view } = await look())
        if (read.kind === 'damaged') {
            return stopped('base-damaged')
        }
        if (view.newer) {
            return stopped('newer')
        }
    }
    const record = read.kind === 'ok' ? read.record : null
    const base = record?.base ?? null
    const pending = record?.pending ?? null
    const verifyFailed = record?.verifyFailed ?? []

    // A pending pull is the pull's to resume or drop. It stops here, after recovery (which leaves it alone) and before the
    // fast-forward check, which would answer not-fast-forward over the pull's own target.
    if (pending !== null && pending.kind === 'pull') {
        return stopped('pull-pending')
    }
    // Precondition 2.
    if (!publishCheck(base?.snapId ?? null, view.roots, verifyFailed).ok) {
        return stopped('not-fast-forward', divergenceCase(base, view))
    }
    // Precondition 4.
    if (pending !== null && pending.choice !== null) {
        return stopped('needs-choice', 'choice')
    }

    let table: SyncTable | null = null
    if (read.kind === 'ok' && base !== null && read.table === 'ok') {
        const decoded = decodeSyncTable(read.tableBytes)
        if (decoded.status === 'newer') {
            return stopped('newer')
        }
        table = decoded.status === 'ok' ? decoded.table : null
    }
    const tableUsable = base === null || table !== null

    const untrusted = new Set<string>()
    for (;;) {
        try {
            const build = await buildLocal(run, table, untrusted, heldInput(record, view))
            const common: PushCommon = { session, deps, view, record, base, build }
            if (base !== null && pending === null && build.state === base.state) {
                return { kind: 'unchanged', ...common }
            }
            // Precondition 3.
            if (!tableUsable) {
                return stopped('needs-choice', 'table')
            }
            if (restoreSignal({ table: base === null ? null : table, eligible: build.eligible, hits: build.hits })) {
                return stopped('needs-choice', 'restore')
            }
            return await publishBuild(run, common, verifyFailed, { kind: 'plain' }, untrusted.size > 0)
        } catch (error) {
            if (!(error instanceof RebuildSignal)) {
                throw error
            }
            if (untrusted.size > 0) {
                return stopped('unstable')
            }
            untrusted.add(error.tail)
        }
    }
}

// ---------------------------------------------------------------- reading the sources

async function plainOfLeaf(run: Pick<Run, 'deps'>, tail: string): Promise<Uint8Array | null> {
    const key = keyOfTail(tail)
    try {
        return (await run.deps.backend.readUnits([key])).get(key) ?? null
    } catch {
        return null
    }
}

async function readInlayPlain(run: Pick<Run, 'deps'>, id: string): Promise<Uint8Array | null> {
    try {
        const inlay = await run.deps.inlays.open(id)
        if (inlay === null || inlay === 'unsupported') {
            return null
        }
        return await inlayPlainOf(id, inlay)
    } catch {
        return null
    }
}

/** The plaintext of a memory-kind object, read now; null when the source can no longer be read. */
export async function plainOf(run: Pick<Run, 'deps' | 'kId'>, held: HeldObject): Promise<Uint8Array | null> {
    const source = held.source
    switch (source.kind) {
        case 'frame': return source.frame
        case 'leaf': return await plainOfLeaf(run, source.tail)
        case 'side': {
            const built = await buildSide(run.kId, source.id, run.deps.sideBackends ?? defaultSideBackends)
            return built.status === 'ok' ? built.body : null
        }
        case 'inlay': return await readInlayPlain(run, source.id)
        case 'held': return await source.load()
        case 'asset': return null
    }
}

// ---------------------------------------------------------------- the build

function trimmed(table: SyncTable | null, untrusted: ReadonlySet<string>): SyncTable | null {
    if (table === null || untrusted.size === 0) {
        return table
    }
    return new Map([...table].filter(([tail]) => !untrusted.has(tail)))
}

/** What a build reads from: the stores of the deps, the native session and the folder's key id. */
export type LocalRun = Pick<Run, 'deps' | 'native' | 'token' | 'kId'>

/** The store item whose oid this PC holds now: an asset at its listed size, or an inlay by id. */
export type LocalRef =
    | { readonly kind: 'asset', readonly key: string, readonly size: number }
    | { readonly kind: 'inlay', readonly id: string }

export type LocalOid =
    | { readonly status: 'ok', readonly oid: Uint8Array, readonly size: number, readonly literal: boolean }
    | { readonly status: 'unreadable' | 'too-large' }

/** The literal assets of `batch` hashed by Rust, one answer per asset in order. */
async function hashLiteral(run: Pick<Run, 'native' | 'token'>, batch: readonly SizedAssetKey[]): Promise<LocalOid[]> {
    const reqs: AssetReq[] = batch.map(item => ({ literal: true, oid: ZERO_OID, key: item.key }))
    const results = await run.native.hashAssets(run.token, reqs)
    if (results.length !== batch.length) {
        throw new PushError('internal', 'A hash pass answered another number of assets than it was asked.')
    }
    return results.map((result): LocalOid => {
        if (result.status === PUT_OK) {
            return { status: 'ok', oid: result.oid, size: result.size, literal: true }
        }
        return { status: result.status === PUT_TOO_LARGE ? 'too-large' : 'unreadable' }
    })
}

/**
 * The oid this PC gives one item now, by the rule the build uses: a hash-named asset has its oid from its name and is never
 * read, a literal asset is hashed by Rust, an inlay is read and sealed as its plaintext. An item that cannot be read or is too
 * large to hash is not an oid.
 */
export async function localOidOf(run: LocalRun, ref: LocalRef): Promise<LocalOid> {
    if (ref.kind === 'inlay') {
        const plain = await readInlayPlain(run, ref.id)
        return plain === null
            ? { status: 'unreadable' }
            : { status: 'ok', oid: inlayOid(run.kId, plain), size: plain.length, literal: true }
    }
    const named = assetOidFromName(run.kId, ref.key)
    if (named !== null) {
        return { status: 'ok', oid: named, size: ref.size, literal: false }
    }
    return (await hashLiteral(run, [{ key: ref.key, size: ref.size }]))[0]
}

/**
 * The build of this PC's state: the portable tree, the assets, inlays and sides at the oids this PC gives them now. A held
 * store that is not whole enters at the whole copy it stands for, so its half value is neither counted nor published.
 */
export async function buildLocal(run: LocalRun, table: SyncTable | null, untrusted: ReadonlySet<string>, heldStores: HeldInput): Promise<PushBuild> {
    const { deps, kId } = run
    const portable = await buildPortable({ backend: deps.backend, kId, table: trimmed(table, untrusted), keys: deps.phone?.keys })
    const omitted: OmittedItem[] = portable.omitted.map(item => ({ kind: 'unit', ref: item.ref, reason: item.reason }))
    const held = new Map<string, HeldObject>()
    for (const [oidText, source] of portable.sources) {
        const oid = id32FromText(oidText)
        if (oid === null) {
            throw new PushError('internal', 'A portable object has an id that is not canonical text.')
        }
        switch (source.kind) {
            case 'leaf':
                held.set(oidText, { oid, kind: KIND_LEAF, len: source.bytes, source: { kind: 'leaf', tail: source.tail } })
                break
            // The length is the unlocked frame's: `source.bytes` is the stored unit's.
            case 'unlocked':
                held.set(oidText, { oid, kind: KIND_LEAF, len: source.frame.length, source: { kind: 'frame', frame: source.frame } })
                break
            case 'parent':
                held.set(oidText, { oid, kind: KIND_PARENT, len: source.frame.length, source: { kind: 'frame', frame: source.frame } })
                break
        }
    }

    // Assets: a hash-named one has its oid from its name and is never read here; a literal one is hashed by Rust.
    const assetRule = portable.referenced.assets
    const listing = (await deps.assets.listSized()).filter(item => assetRule.mode === 'all' || assetRule.holds(item.key))
    const assets: BuiltItem[] = []
    const literal: SizedAssetKey[] = []
    for (const item of listing) {
        const named = assetOidFromName(kId, item.key)
        if (named === null) {
            literal.push(item)
        } else {
            assets.push({ key: item.key, oid: named, size: item.size, literal: false })
        }
    }
    for (let at = 0; at < literal.length; at += HASH_BATCH) {
        const batch = literal.slice(at, at + HASH_BATCH)
        const results = await hashLiteral(run, batch)
        results.forEach((result, index) => {
            const key = batch[index].key
            if (result.status === 'ok') {
                assets.push({ key, oid: result.oid, size: result.size, literal: true })
            } else {
                omitted.push({ kind: 'asset', ref: key, reason: result.status })
            }
        })
    }
    const refs: HeldObject[] = []
    for (const item of assets) {
        refs.push({ oid: item.oid, kind: KIND_ASSET, len: item.size, source: { kind: 'asset', key: item.key, literal: item.literal } })
    }

    // Inlays: read and hashed now, read again when sealed.
    const inlayRule = portable.referenced.inlays
    const inlays: BuiltItem[] = []
    for (const id of (await deps.inlays.ids()).filter(id => inlayRule.mode === 'all' || inlayRule.includes(id))) {
        const local = await localOidOf(run, { kind: 'inlay', id })
        if (local.status !== 'ok') {
            omitted.push({ kind: 'inlay', ref: id, reason: 'unreadable' })
            continue
        }
        inlays.push({ key: id, oid: local.oid, size: local.size, literal: true })
        refs.push({ oid: local.oid, kind: KIND_INLAY, len: local.size, source: { kind: 'inlay', id } })
    }

    // Sides.
    const sides: BuiltSide[] = []
    const heldBytes = heldStores.bytes ?? new Map<string, Uint8Array>()
    for (const id of SYNCED_SIDE_IDS) {
        const built = await buildSide(kId, id, deps.sideBackends ?? defaultSideBackends)
        const real = built.status === 'ok' ? text(built.oid) : 'unreadable'
        const entry = heldStores.entries[id]
        const isHeld = entry !== undefined
        if (entry !== undefined && heldStateOf(entry, real) !== 'whole') {
            const oid = id32FromText(entry.target)
            const copy = oid === null ? null : await findHeldCopy(run, { ...heldStores, bytes: heldBytes }, entry.target)
            if (oid !== null && copy !== null) {
                sides.push({ id, oid, len: copy.len, unreadable: false, real, held: isHeld })
                refs.push({ oid, kind: KIND_SIDE, len: copy.len, source: { kind: 'held', id, load: () => copy.load() } })
            } else {
                sides.push({ id, oid: unreadableSideOid(), len: 0, unreadable: true, real, held: isHeld })
            }
        } else if (built.status === 'ok') {
            sides.push({ id, oid: built.oid, len: built.body.length, unreadable: false, real, held: isHeld })
            refs.push({ oid: built.oid, kind: KIND_SIDE, len: built.body.length, source: { kind: 'side', id } })
        } else {
            sides.push({ id, oid: built.oid, len: 0, unreadable: true, real, held: isHeld })
        }
    }

    const state = localState(kId, {
        manifestOid: portable.manifestOid,
        assets: assets.map(({ key, oid, size }) => ({ key, oid, size })),
        inlays: inlays.map(({ key, oid, size }) => ({ key, oid, size })),
        sides: new Map(sides.map(side => [side.id, side.oid])),
    })
    return { portable, assets, inlays, sides, omitted, held, refs, state, eligible: portable.eligible, hits: portable.hits, heldBytes }
}

// ---------------------------------------------------------------- dedupe and sealing

async function neededOf(run: Run, view: SyncView, objects: readonly HeldObject[]): Promise<Set<string>> {
    const out = new Set<string>()
    for (let at = 0; at < objects.length; at += NEED_BATCH) {
        const batch = objects.slice(at, at + NEED_BATCH)
        const answers = await run.native.need(run.token, batch.map(object => ({ oid: object.oid, inR: view.closure.has(text(object.oid)) })))
        if (answers.length !== batch.length) {
            throw new PushError('internal', 'A need answer is not one per object.')
        }
        batch.forEach((object, index) => {
            if (answers[index]) {
                out.add(text(object.oid))
            }
        })
    }
    return out
}

/** What sealing one ref ended in. `ok` names the object the ref's own source was sealed under and the length of the bytes sealed. */
type Outcome =
    | { readonly status: 'ok', readonly oid: Uint8Array, readonly size: number }
    | { readonly status: 'changed' | 'unreadable' | 'too-large' }

interface Entry {
    readonly item: HeldObject
    readonly attempt: number
    readonly claimed: Uint8Array
    /** The length of the bytes the claim was computed from. */
    readonly size: number
}

const TREE_KINDS: readonly number[] = [KIND_LEAF, KIND_PARENT, KIND_BUCKET, KIND_OMITTED_LIST]

const assetRef = (key: string): string => `asset\0${key}`
const inlayRef = (id: string): string => `inlay\0${id}`
const sideRef = (id: string): string => `side\0${id}`

/** What an object is sealed for: the ref of an asset, inlay or side, or the oid of a tree object. Refs may share an oid; they never share an outcome. */
function refOf(item: HeldObject): string {
    const source = item.source
    switch (source.kind) {
        case 'asset': return assetRef(source.key)
        case 'inlay': return inlayRef(source.id)
        case 'side':
        case 'held': return sideRef(source.id)
        case 'leaf':
        case 'frame': return `oid\0${text(item.oid)}`
    }
}

function uniqueRefs(items: readonly HeldObject[]): HeldObject[] {
    return [...new Map(items.map(item => [refOf(item), item])).values()]
}

/** The bytes one upload handed over, told to the page after each put. An object sent again is counted once. */
class UploadMeter {
    private readonly counted = new Set<string>()
    private bytes = 0

    constructor(private readonly watch: SyncWatch | undefined, private readonly totalBytes: number) {}

    handed(oidText: string, len: number): void {
        if (!this.counted.has(oidText)) {
            this.counted.add(oidText)
            this.bytes += len
        }
    }

    /** Tells the page how far the upload is; its cancel answer ends the upload. */
    report(): void {
        const progress = { bytes: Math.min(this.bytes, this.totalBytes), totalBytes: this.totalBytes }
        if (this.watch?.upload(progress) === 'cancel') {
            throw new PushError('canceled', 'The upload was canceled.')
        }
    }
}

/**
 * Seals objects through the put commands and keeps one outcome per ref. Objects are deduplicated by oid only at the pack: refs
 * that claim one oid share one object, but each ref's outcome comes from its own source, or from the sealed object of an oid
 * its claim equals. Packs, ranks and returned frames are Rust's rules.
 */
class Sealer {
    /** One outcome per ref (`refOf`). */
    readonly outcomes = new Map<string, Outcome>()
    /** Every ref sealed under an oid, by that oid (several refs may share bytes, so one object serves several refs). Assets and inlays share one pack class, so one map serves both puts. */
    private readonly sealed = new Map<string, Entry[]>()
    /** Asset-class refs an abandoned pack handed back from the other put, sent again by `drain`. */
    private readonly assetRetry: HeldObject[] = []
    private readonly memoryRetry: HeldObject[] = []

    /**
     * `rotted` is given in repair mode: a leaf that no longer seals under its hash is noted there, not rebuilt around.
     * `meter` is given by an upload alone, so a repair is never canceled.
     */
    constructor(private readonly run: Run, private readonly rotted: Set<string> | null = null, private readonly meter: UploadMeter | null = null) {}

    /** True when an object is sealed under the oid in this run and no abandoned pack has handed it back since. */
    holds(oidText: string): boolean {
        return this.sealed.has(oidText)
    }

    private rot(tail: string, item: HeldObject): void {
        if (this.rotted === null) {
            throw new RebuildSignal(tail)
        }
        this.rotted.add(tail)
        this.outcomes.set(refOf(item), { status: 'unreadable' })
    }

    /** The ref is bound to the object sealed under its claim. */
    private bind(entry: Entry): void {
        this.outcomes.set(refOf(entry.item), { status: 'ok', oid: entry.claimed, size: entry.size })
        this.remember(text(entry.claimed), entry)
    }

    /** Memory kinds: leaf, side, inlay and the page-built tree objects. */
    async memory(items: readonly HeldObject[]): Promise<void> {
        let queue: Entry[] = items.map(item => ({ item, attempt: 0, claimed: item.oid, size: item.len }))
        for (let round = 0; queue.length > 0; round++) {
            if (round >= MAX_SEAL_ROUNDS) {
                throw new PushError('internal', 'A pack kept returning its objects.')
            }
            const next: Entry[] = []
            let frames: ObjFrame[] = []
            // One group per frame: the refs whose own bytes just hashed to the frame's oid. One put call never holds two frames
            // of one oid, so an answer names its group by oid.
            let groups: Entry[][] = []
            const open = new Map<string, Entry[]>()
            let bytes = 0
            const flush = async (): Promise<void> => {
                if (frames.length === 0) {
                    return
                }
                const sent = groups
                const sending = frames
                frames = []
                groups = []
                open.clear()
                bytes = 0
                const results = await this.run.native.putObjects(this.run.token, sending)
                for (const frame of sending) {
                    this.meter?.handed(text(frame.oid), frame.plain.length)
                }
                await this.settle(sent, results, next)
                this.meter?.report()
            }
            for (const entry of queue) {
                const plain = await plainOf(this.run, entry.item)
                if (plain === null) {
                    if (entry.item.source.kind === 'leaf') {
                        this.rot(entry.item.source.tail, entry.item)
                        continue
                    }
                    this.outcomes.set(refOf(entry.item), { status: 'unreadable' })
                    continue
                }
                const read: Entry = { ...entry, size: plain.length }
                // A ref's claim must be the hash of the bytes just read from its own source; Rust checks the same for the one
                // frame that carries it, so a ref that shares the frame of another is checked here.
                if (!TREE_KINDS.includes(entry.item.kind) && text(oidOf(this.run.kId, entry.item.kind, plain)) !== text(entry.claimed)) {
                    await this.moved(read, next)
                    continue
                }
                const claim = text(entry.claimed)
                if (this.sealed.has(claim)) {
                    this.bind(read)
                    continue
                }
                const group = open.get(claim)
                if (group !== undefined) {
                    group.push(read)
                    continue
                }
                const fresh = [read]
                open.set(claim, fresh)
                groups.push(fresh)
                frames.push({ kind: entry.item.kind, oid: entry.claimed, plain })
                bytes += plain.length
                if (frames.length >= MEMORY_FRAMES || bytes >= MEMORY_BYTES) {
                    await flush()
                }
            }
            await flush()
            queue = next
        }
    }

    private async settle(sent: readonly (readonly Entry[])[], results: readonly { status: number, oid: Uint8Array }[], next: Entry[]): Promise<void> {
        const answered = new Map<string, number>()
        const returned = new Set<string>()
        for (const result of results) {
            if (result.status === PUT_RETURNED) {
                returned.add(text(result.oid))
            } else {
                answered.set(text(result.oid), result.status)
            }
        }
        for (const group of sent) {
            const claim = text(group[0].claimed)
            const status = answered.get(claim)
            if (status === undefined || returned.has(claim)) {
                next.push(...group)
            } else if (status === PUT_OK) {
                group.forEach(entry => this.bind(entry))
            } else if (status === PUT_MISMATCH) {
                for (const entry of group) {
                    await this.moved(entry, next)
                }
            } else if (status === PUT_TOO_LARGE && !TREE_KINDS.includes(group[0].item.kind)) {
                group.forEach(entry => this.outcomes.set(refOf(entry.item), { status: 'too-large' }))
            } else {
                throw new PushError('internal', `An object was refused with status ${status}.`)
            }
        }
        for (const oidText of returned) {
            for (const prior of this.takeSealed(oidText)) {
                if (prior.item.kind === KIND_ASSET) {
                    this.assetRetry.push(prior.item)
                } else {
                    next.push(prior)
                }
            }
        }
    }

    private remember(oidText: string, entry: Entry): void {
        const held = this.sealed.get(oidText)
        if (held === undefined) {
            this.sealed.set(oidText, [entry])
        } else {
            held.push(entry)
        }
    }

    /** Every object sealed under the oid, outcomes dropped: an abandoned pack handed that oid back. */
    private takeSealed(oidText: string): Entry[] {
        const held = this.sealed.get(oidText) ?? []
        this.sealed.delete(oidText)
        for (const prior of held) {
            this.outcomes.delete(refOf(prior.item))
        }
        return held
    }

    /** A source that changed since it was hashed: a leaf rebuilds the tree; a mutable ref is hashed again and sealed once more, on its own evidence. */
    private async moved(entry: Entry, next: Entry[]): Promise<void> {
        const source = entry.item.source
        if (source.kind === 'leaf') {
            this.rot(source.tail, entry.item)
            return
        }
        const key = refOf(entry.item)
        if (entry.attempt > 0) {
            this.outcomes.set(key, { status: 'changed' })
            return
        }
        const plain = await plainOf(this.run, entry.item)
        if (plain === null) {
            this.outcomes.set(key, { status: 'unreadable' })
            return
        }
        next.push({ item: entry.item, attempt: 1, claimed: oidOf(this.run.kId, entry.item.kind, plain), size: plain.length })
    }

    /**
     * Asset refs: one request per oid that refs still claim, read by Rust from the first of them; Rust re-seals a literal one
     * once and answers per request, naming the request. A ref that sealed under its claim binds every ref claiming that oid.
     * A ref whose own file is no longer what was hashed leaves its group alone, and the next ref of the group is sent.
     * Only a handed-back pack uses a round of `MAX_SEAL_ROUNDS`; moving on inside a group does not.
     */
    async assets(items: readonly HeldObject[]): Promise<void> {
        let queue = uniqueRefs(items)
        for (let abandoned = 0; queue.length > 0;) {
            const groups = new Map<string, HeldObject[]>()
            for (const item of queue) {
                const group = groups.get(text(item.oid))
                if (group === undefined) {
                    groups.set(text(item.oid), [item])
                } else {
                    group.push(item)
                }
            }
            const next: HeldObject[] = []
            let handedBack = false
            const requests = [...groups.values()]
            for (let at = 0; at < requests.length; at += ASSET_PUT_BATCH) {
                const batch = requests.slice(at, at + ASSET_PUT_BATCH)
                const reqs: AssetReq[] = batch.map(group => {
                    const source = group[0].source
                    if (source.kind !== 'asset') {
                        throw new PushError('internal', 'A non-asset reached the asset put.')
                    }
                    return { literal: source.literal, oid: group[0].oid, key: source.key }
                })
                const results = await this.run.native.putAssets(this.run.token, reqs)
                // Every answer names its request (`owner`), or none when an abandoned pack hands back an object an earlier
                // request sealed. A request settles only from the answer naming it; nothing is read from order or from oid equality.
                const answered = new Set<number>()
                for (const result of results) {
                    if (result.owner === HELD_OWNER) {
                        if (result.status !== PUT_RETURNED) {
                            throw new PushError('internal', 'An answer without a request was not a returned object.')
                        }
                        handedBack = true
                        this.release(text(result.oid), next)
                        continue
                    }
                    if (result.owner >= batch.length || answered.has(result.owner)) {
                        throw new PushError('internal', 'A put answered an unknown or repeated asset.')
                    }
                    answered.add(result.owner)
                    const group = batch[result.owner]
                    if (result.status === PUT_RETURNED) {
                        handedBack = true
                        next.push(...group)
                    } else {
                        await this.settleAsset(group, result.status, result.oid, next)
                    }
                }
                if (answered.size !== batch.length) {
                    throw new PushError('internal', 'A put left an asset unanswered.')
                }
                for (const [first] of batch) {
                    this.meter?.handed(text(first.oid), first.len)
                }
                this.meter?.report()
            }
            queue = uniqueRefs(next)
            if (handedBack) {
                abandoned++
            }
            if (queue.length > 0 && abandoned >= MAX_SEAL_ROUNDS) {
                throw new PushError('internal', 'A pack kept returning its assets.')
            }
        }
    }

    /** A sealed object an abandoned pack handed back: its outcome is dropped and it is sent again. */
    private release(oidText: string, next: HeldObject[]): void {
        for (const prior of this.takeSealed(oidText)) {
            if (prior.item.kind === KIND_ASSET) {
                next.push(prior.item)
            } else {
                this.memoryRetry.push(prior.item)
            }
        }
    }

    /** Sends again what the other put's abandoned pack handed back, until nothing is handed back. */
    async drain(): Promise<void> {
        for (let round = 0; this.assetRetry.length > 0 || this.memoryRetry.length > 0; round++) {
            if (round >= MAX_SEAL_ROUNDS) {
                throw new PushError('internal', 'A pack kept returning its objects.')
            }
            const assets = uniqueRefs(this.assetRetry.splice(0))
            const memory = uniqueRefs(this.memoryRetry.splice(0))
            if (assets.length > 0) {
                await this.assets(assets)
            }
            if (memory.length > 0) {
                await this.memory(memory)
            }
        }
    }

    /**
     * The answer of the request that carried `group[0]`. The outcome belongs to that ref alone; the others that claim its oid are
     * bound only when the object sealed under that very oid, and are otherwise sent again with their own file read.
     */
    private async settleAsset(group: readonly HeldObject[], status: number, oid: Uint8Array, next: HeldObject[]): Promise<void> {
        const [read, ...rest] = group
        const key = refOf(read)
        if (status === PUT_OK && text(oid) === text(read.oid)) {
            for (const item of group) {
                this.bind({ item, attempt: 0, claimed: oid, size: item.len })
            }
            return
        }
        next.push(...rest)
        if (status === PUT_OK) {
            const size = await this.sealedSize(read, oid)
            if (size === null) {
                this.outcomes.set(key, { status: 'changed' })
            } else {
                this.bind({ item: read, attempt: 0, claimed: oid, size })
            }
        } else if (status === PUT_CHANGED) {
            this.outcomes.set(key, { status: 'changed' })
        } else if (status === PUT_UNREADABLE) {
            this.outcomes.set(key, { status: 'unreadable' })
        } else if (status === PUT_TOO_LARGE) {
            this.outcomes.set(key, { status: 'too-large' })
        } else {
            throw new PushError('internal', `An asset was refused with status ${status}.`)
        }
    }

    /** The size of a literal asset that sealed under an oid other than its claim: Rust hashes the file again, and the size counts only when it hashes to the sealed oid. */
    private async sealedSize(item: HeldObject, sealedOid: Uint8Array): Promise<number | null> {
        const source = item.source
        if (source.kind !== 'asset' || !source.literal) {
            return null
        }
        const [result] = await this.run.native.hashAssets(this.run.token, [{ literal: true, oid: item.oid, key: source.key }])
        return result !== undefined && result.status === PUT_OK && text(result.oid) === text(sealedOid) ? result.size : null
    }
}

// ---------------------------------------------------------------- carrying the parent's entry

class Parent {
    constructor(private readonly run: Run, private readonly view: SyncView, readonly body: RootBody | null) {}

    private async present(oid: Uint8Array): Promise<boolean> {
        const answers = await this.run.native.need(this.run.token, [{ oid, inR: this.view.closure.has(text(oid)) }])
        return answers.length === 1 && !answers[0]
    }

    async side(id: string): Promise<Uint8Array | null> {
        const oidText = this.body?.side[id]
        const oid = oidText === undefined ? null : id32FromText(oidText)
        return oid !== null && await this.present(oid) ? oid : null
    }

    async item(set: BucketSet, key: string): Promise<BucketItem | null> {
        if (this.body === null) {
            return null
        }
        const index = set === 'assets' ? assetBucketOf(key) : inlayBucketOf(key)
        const bucketOid = id32FromText((set === 'assets' ? this.body.assets : this.body.inlays)[index] ?? '')
        if (bucketOid === null) {
            return null
        }
        const [read] = await this.run.native.readObjects(this.run.token, [bucketOid])
        if (read === undefined || read.status !== 'ok' || read.kind !== KIND_BUCKET) {
            return null
        }
        const found = parseBucketBody(set, index, read.plain)?.find(entry => entry.key === key)
        return found !== undefined && await this.present(found.oid) ? found : null
    }
}

// ---------------------------------------------------------------- seal, publish

function sizeOf(objects: Iterable<HeldObject>): number {
    let total = 0
    for (const object of objects) {
        total += object.len
    }
    return total
}

function unique(entries: readonly HeldObject[]): HeldObject[] {
    return [...new Map(entries.map(entry => [text(entry.oid), entry])).values()]
}

/** The plaintext bytes an upload of `objects` sends: one object per oid. */
export function plannedBytesOf(objects: readonly HeldObject[]): number {
    return sizeOf(unique(objects))
}

/**
 * Asks the low-space question (G-p) when an upload of `plannedBytes` would leave less than two pack caps free on the file
 * system of the sync folder; true when the person cancels. A free size that cannot be read asks nothing.
 */
export async function declinesLowSpace(run: Run, plannedBytes: number): Promise<boolean> {
    const free = (await run.native.pullFree(run.token)).folder
    if (free === null || free >= plannedBytes + 2 * PACK_CAP_BYTES) {
        return false
    }
    return run.deps.onLowSpace !== undefined && await run.deps.onLowSpace(plannedBytes, free) === 'cancel'
}

/**
 * What a publish puts into the folder and the record. `plain` is an ordinary push; without a `mark` none is recorded or
 * compared. `choice` is a publish that was answered: `over` is the pending the first begin replaces, `held` the half-written
 * stores it records, `parent` the root it descends from and `supersedes` the ids its losers leave.
 */
export type PublishPlan =
    | { readonly kind: 'plain', readonly mark?: string }
    | {
        readonly kind: 'choice'
        readonly choice: SyncChoice
        readonly mark: string
        readonly over?: PushOver
        readonly held?: HeldSides
        readonly parent: string | null
        readonly supersedes: readonly string[]
    }

/**
 * Publishes this PC's state by `plan`, from the build of `common` and, after a leaf that did not seal, from a rebuild. A plan
 * with a `mark` stops `moved` before a begin when the store was replaced since that mark. It never answers `unchanged`.
 */
export async function publishAs(run: Run, common: PushCommon, plan: PublishPlan, table: SyncTable | null): Promise<PushResult> {
    const untrusted = new Set<string>()
    let build = common.build
    let attempt = plan
    for (;;) {
        try {
            return await publishBuild(run, { ...common, build }, common.record?.verifyFailed ?? [], attempt, untrusted.size > 0)
        } catch (error) {
            if (!(error instanceof RebuildSignal)) {
                throw error
            }
            if (untrusted.size > 0) {
                return stopped('unstable')
            }
            untrusted.add(error.tail)
            // The begin of the failed attempt consumed `over` and recorded `held`, and the next one replaces that push itself,
            // under a new snap id.
            if (attempt.kind === 'choice') {
                attempt = { ...attempt, choice: { ...attempt.choice, snapId: null }, over: undefined, held: undefined }
            }
            build = await buildLocal(run, table, untrusted, {
                ...heldInput(common.record, common.view, plan.kind === 'choice' ? plan.held : undefined),
                stage: null, bytes: common.build.heldBytes,
            })
        }
    }
}

/** `rebuilt` marks the second build of one publish, which does not ask about lost keys again. */
async function publishBuild(
    run: Run, common: PushCommon, verifyFailed: readonly string[], plan: PublishPlan, rebuilt: boolean,
): Promise<PushResult> {
    const { deps, native, token, kId } = run
    const { build, view, base, session } = common
    const startedAt = deps.now()
    const portable = build.portable

    // Before anything is written, so that cancel leaves the folder and the record as they were.
    if (deps.phone !== undefined && !rebuilt) {
        const names = await lostKeysToName(run, view, base, plan.kind === 'choice', portable.lost)
        if (names.length > 0 && await deps.phone.onLostKeys(names) === 'cancel') {
            return { kind: 'declined' }
        }
    }

    // D4.6 dedupe over the objects of the first phase.
    // Presence and space are questions about content: one answer per oid. What each ref ends up naming is the sealer's per-ref outcome.
    const firstPhase = [...build.held.values(), ...build.refs]
    const distinct = unique(firstPhase)
    const needed = await neededOf(run, view, distinct)
    const plannedBytes = plannedBytesOf(distinct.filter(object => needed.has(text(object.oid))))
    if (await declinesLowSpace(run, plannedBytes)) {
        return { kind: 'declined' }
    }

    // The data built may be published only while the store is still the one the question or the row was judged on.
    if (plan.mark !== undefined && (await storeMarkOf(deps.backend)).mark !== plan.mark) {
        return stopped('moved')
    }

    // A held body is read before the begin, which may delete the stage that holds it.
    for (const object of firstPhase) {
        if (object.source.kind === 'held' && needed.has(text(object.oid))) {
            await object.source.load()
        }
    }

    // D4.7 pending, then the packs in class order. A choice that already names its new root keeps that id.
    const snapId = plan.kind === 'choice' && plan.choice.snapId !== null ? plan.choice.snapId : deps.newSnapId()
    await deps.watch?.phase('upload')
    if (plan.kind === 'choice') {
        await native.pushBegin(token, snapId, { ...plan.choice, snapId }, plan.over, plan.held, plan.mark)
    } else if (plan.mark !== undefined) {
        await native.pushBegin(token, snapId, undefined, undefined, undefined, plan.mark)
    } else {
        await native.pushBegin(token, snapId)
    }
    const meter = new UploadMeter(deps.watch, plannedBytes)
    const sealer = new Sealer(run, null, meter)
    const todo = (kind: number): HeldObject[] => firstPhase.filter(object => object.kind === kind && needed.has(text(object.oid)))
    await sealer.memory(todo(KIND_LEAF))
    await sealer.memory(todo(KIND_SIDE))
    await sealer.assets(todo(KIND_ASSET))
    await sealer.memory(todo(KIND_INLAY))
    await sealer.drain()

    // A ref whose planned object is already in the folder names it; any other ref names what its own seal ended in. A needed ref
    // without an outcome is a lost work item, never a success.
    const outcomeOf = (ref: string, planned: Uint8Array, size: number): Outcome => {
        if (!needed.has(text(planned))) {
            return { status: 'ok', oid: planned, size }
        }
        const outcome = sealer.outcomes.get(ref)
        if (outcome === undefined) {
            throw new PushError('internal', 'An object that had to be sealed has no outcome.')
        }
        return outcome
    }
    // The objects the final entries name because this run sealed them, and the size of every object the root counts.
    const sealedNames: Uint8Array[] = []
    const lens = new Map<string, number>()
    for (const object of build.held.values()) {
        lens.set(text(object.oid), object.len)
    }
    const nameSealed = (planned: Uint8Array, outcome: { readonly oid: Uint8Array, readonly size: number }): void => {
        if (needed.has(text(planned))) {
            sealedNames.push(outcome.oid)
        }
        lens.set(text(outcome.oid), outcome.size)
    }

    // The final entries: what sealed, what the parent root carries, what is left out and why.
    const parentRoot = base === null ? null : view.kept.find((root: ViewRoot) => root.snapId === base.snapId && root.body !== null)?.body ?? null
    const parent = new Parent(run, view, parentRoot)
    const omitted: OmittedItem[] = [...build.omitted]
    const permanent = {
        assets: [] as BucketItem[], inlays: [] as BucketItem[], unreadableSides: [] as string[], sides: new Map<string, Uint8Array>(),
    }
    const assets: BucketItem[] = []
    for (const item of build.assets) {
        const outcome = outcomeOf(assetRef(item.key), item.oid, item.size)
        if (outcome.status === 'ok') {
            assets.push({ key: item.key, oid: outcome.oid, size: outcome.size })
            nameSealed(item.oid, outcome)
        } else if (outcome.status === 'changed') {
            const carried = await parent.item('assets', item.key)
            if (carried === null) {
                omitted.push({ kind: 'asset', ref: item.key, reason: 'changed' })
            } else {
                assets.push(carried)
            }
        } else {
            omitted.push({ kind: 'asset', ref: item.key, reason: outcome.status })
            if (!item.literal) {
                permanent.assets.push({ key: item.key, oid: item.oid, size: item.size })
            }
        }
    }
    const inlays: BucketItem[] = []
    for (const item of build.inlays) {
        const outcome = outcomeOf(inlayRef(item.key), item.oid, item.size)
        if (outcome.status === 'ok') {
            inlays.push({ key: item.key, oid: outcome.oid, size: outcome.size })
            nameSealed(item.oid, outcome)
        } else if (outcome.status === 'changed') {
            const carried = await parent.item('inlays', item.key)
            if (carried === null) {
                omitted.push({ kind: 'inlay', ref: item.key, reason: 'changed' })
            } else {
                inlays.push(carried)
            }
        } else {
            omitted.push({ kind: 'inlay', ref: item.key, reason: outcome.status })
            if (outcome.status === 'too-large') {
                permanent.inlays.push({ key: item.key, oid: item.oid, size: item.size })
            }
        }
    }
    const sides = new Map<string, Uint8Array>()
    for (const side of build.sides) {
        if (side.unreadable) {
            permanent.unreadableSides.push(side.id)
            const carried = await parent.side(side.id)
            if (carried === null) {
                omitted.push({ kind: 'side', ref: side.id, reason: 'unreadable' })
            } else {
                sides.set(side.id, carried)
            }
            continue
        }
        const outcome = outcomeOf(sideRef(side.id), side.oid, side.len)
        if (outcome.status === 'ok') {
            sides.set(side.id, outcome.oid)
            nameSealed(side.oid, outcome)
        } else if (outcome.status === 'too-large') {
            omitted.push({ kind: 'side', ref: side.id, reason: 'too-large' })
            permanent.sides.set(side.id, side.oid)
        } else {
            const carried = await parent.side(side.id)
            if (carried === null) {
                omitted.push({ kind: 'side', ref: side.id, reason: outcome.status === 'unreadable' ? 'unreadable' : 'changed' })
            } else {
                sides.set(side.id, carried)
            }
        }
    }

    // Asked once the list is complete and before the buckets and the tree are sealed; the finished packs stay.
    if (deps.phone !== undefined) {
        const items = await leftOutToName(run, view, base, plan.kind === 'choice', omitted)
        if (items.length > 0 && await deps.phone.onLeftOut(items) === 'cancel') {
            throw new PushError('canceled', 'The upload was canceled.')
        }
    }

    // Buckets, omittedList, state and the root body from the final entries.
    const assetBuckets = buildBuckets(kId, 'assets', assets)
    const inlayBuckets = buildBuckets(kId, 'inlays', inlays)
    const omittedBuilt = buildOmitted(kId, omitted)
    const treeObjects: HeldObject[] = [...assetBuckets, ...inlayBuckets].map((bucket: Bucket) => (
        { oid: bucket.oid, kind: KIND_BUCKET, len: bucket.body.length, source: { kind: 'frame', frame: bucket.body } }
    ))
    if (omittedBuilt.list !== null) {
        treeObjects.push({ oid: omittedBuilt.list.oid, kind: KIND_OMITTED_LIST, len: omittedBuilt.list.body.length, source: { kind: 'frame', frame: omittedBuilt.list.body } })
    }
    const treeUnique = unique(treeObjects)
    const treeNeeded = await neededOf(run, view, treeUnique)
    const parents = firstPhase.filter(object => object.kind === KIND_PARENT && needed.has(text(object.oid)))
    await sealer.memory([...parents, ...treeUnique.filter(object => treeNeeded.has(text(object.oid)))])
    // The tree packs follow the asset and inlay packs and cannot hand their objects back; a root must never name one that was.
    for (const oid of sealedNames) {
        if (!sealer.holds(text(oid))) {
            throw new PushError('internal', 'An object the root names was handed back after it was sealed.')
        }
    }
    for (const object of treeUnique) {
        lens.set(text(object.oid), object.len)
    }

    const carried: CarriedState = { manifestOid: portable.manifestOid, assets, inlays, sides }
    const permanentOmissions: PermanentOmissions = {
        assets: permanent.assets, inlays: permanent.inlays, unreadableSides: permanent.unreadableSides, sides: permanent.sides,
    }
    const baseState = baseStateOf(kId, carried, permanentOmissions)
    const rootState = localState(kId, carried)

    const supersedes = plan.kind === 'choice'
        ? rootSupersedes(verifyFailed, plan.supersedes, parentRoot?.supersedes ?? base?.supersedes ?? [])
        : [...new Set([...verifyFailed, ...(parentRoot?.supersedes ?? [])])].slice(0, SUPERSEDES_CAP)
    const lineage = base === null ? [] : [base.snapId, ...base.lineage].slice(0, LINEAGE_CAP)
    const closure: Uint8Array[] = []
    const seen = new Set<string>()
    const include = (oid: Uint8Array): void => {
        const key = text(oid)
        if (!seen.has(key)) {
            seen.add(key)
            closure.push(oid)
        }
    }
    for (const object of firstPhase) {
        if (object.kind === KIND_LEAF || object.kind === KIND_PARENT) {
            include(object.oid)
        }
    }
    for (const bucket of [...assetBuckets, ...inlayBuckets]) {
        include(bucket.oid)
    }
    for (const entry of [...assets, ...inlays]) {
        include(entry.oid)
    }
    for (const oid of sides.values()) {
        include(oid)
    }
    if (omittedBuilt.list !== null) {
        include(omittedBuilt.list.oid)
    }
    let bytes = 0
    for (const [oidText, len] of lens) {
        if (seen.has(oidText)) {
            bytes += len
        }
    }
    const root: RootBody = {
        rts: 1,
        snapId,
        folderId: session.folderId,
        parent: plan.kind === 'choice' ? plan.parent : base?.snapId ?? null,
        lineage,
        supersedes,
        device: deps.device,
        writer: deps.writer,
        createdAt: startedAt,
        committedAt: deps.now(),
        state: rootState,
        manifest: { oid: text(portable.manifestOid), req: portable.req },
        max: buildMax(portable.max, sides.keys()),
        assets: bucketOids(assetBuckets).map(text),
        inlays: bucketOids(inlayBuckets).map(text),
        side: Object.fromEntries([...sides].map(([id, oid]) => [id, text(oid)])),
        omitted: { counts: omittedBuilt.counts, list: omittedBuilt.list === null ? null : text(omittedBuilt.list.oid) },
        counts: { objects: closure.length, bytes },
    }

    // The last look at Cancel: from `publish` on, the upload runs to its root.
    meter.report()
    await deps.watch?.phase('publish')

    // D4.8: the table, then the record naming it and the state to adopt, then the root.
    await native.pushPrepare(token, encodeSyncTable(portable.table), baseState)
    await native.pushPublishRoot(token, encodeRoot(root))
    return { kind: 'published', ...common, snapId, root, closure, baseState }
}

/** A root plaintext as the view reads it; for the repair step. */
export function rootOfPlain(plain: Uint8Array, expected: { snapId: string, folderId: string }): RootBody | null {
    const got = classifyRoot(plain, expected)
    return got.status === 'ok' ? got.root : null
}

// ---------------------------------------------------------------- verify, advance, own-tip repair

/**
 * The end of a run inside the open session. A published root is verified over its whole closure (reused oids included) and
 * only then does the base advance (D4.9, D4.10); a failed verify stops `verify-failed` with the base unmoved and the push
 * pending, and nothing else runs. A run that found nothing to push checks the closure of this PC's own base root (D4.13).
 */
export async function finishPush(outcome: PushedInSession, session: SyncSession): Promise<PushResult> {
    if (outcome.kind === 'published') {
        try {
            await session.native.pushVerify(session.token, outcome.closure)
        } catch (error) {
            if (isVerifyFailed(error)) {
                return stopped('verify-failed')
            }
            throw error
        }
        await session.native.pushAdvance(session.token)
        return outcome
    }
    return { ...outcome, repair: await repairOwnTip(outcome) }
}

/**
 * What this run's build can seal again, by oid text: every tree object it holds, every ref planned under the oid (several refs
 * may claim one oid, and any of them whose own source still hashes to it can seal it), and the buckets and omitted list it
 * would write.
 */
function holdableOf(run: Run, build: PushBuild): Map<string, HeldObject[]> {
    const found = new Map<string, HeldObject[]>()
    const add = (object: HeldObject): void => {
        const list = found.get(text(object.oid))
        if (list === undefined) {
            found.set(text(object.oid), [object])
        } else {
            list.push(object)
        }
    }
    for (const object of [...build.held.values(), ...build.refs]) {
        add(object)
    }
    const asBucket = (bucket: Bucket): HeldObject => (
        { oid: bucket.oid, kind: KIND_BUCKET, len: bucket.body.length, source: { kind: 'frame', frame: bucket.body } }
    )
    const items = (set: readonly BuiltItem[]): BucketItem[] => set.map(({ key, oid, size }) => ({ key, oid, size }))
    for (const bucket of [...buildBuckets(run.kId, 'assets', items(build.assets)), ...buildBuckets(run.kId, 'inlays', items(build.inlays))]) {
        found.set(text(bucket.oid), [asBucket(bucket)])
    }
    const list = buildOmitted(run.kId, build.omitted).list
    if (list !== null) {
        found.set(text(list.oid), [{ oid: list.oid, kind: KIND_OMITTED_LIST, len: list.body.length, source: { kind: 'frame', frame: list.body } }])
    }
    return found
}

/** What `build` can seal again for `oids`: one object per source, none for an oid this PC does not hold. */
export function repairableOf(run: Run, build: PushBuild, oids: readonly string[]): HeldObject[] {
    const holdable = holdableOf(run, build)
    return uniqueRefs(oids.flatMap(oidText => holdable.get(oidText) ?? []))
}

/** The oids of a repair that are sealed again, and the tails of the trusted local leaves that no longer seal under their hash. */
export interface Repaired {
    readonly sealed: readonly string[]
    readonly rotted: readonly string[]
}

/**
 * Seals what `build` holds of `oids` into new packs (repair mode: no pending push, no root). With nothing held it writes
 * nothing. `table` says what happens to the rotted tails: `commit` writes the build's table without them over the base's
 * table, `keep` leaves the record as it is.
 */
export async function repairObjects(run: Run, build: PushBuild, oids: readonly string[], table: 'commit' | 'keep'): Promise<Repaired> {
    const repairable = repairableOf(run, build, oids)
    if (repairable.length === 0) {
        return { sealed: [], rotted: [] }
    }
    await run.native.repairBegin(run.token)
    const rotted = new Set<string>()
    const sealer = new Sealer(run, rotted)
    const ofKind = (kind: number): HeldObject[] => repairable.filter(object => object.kind === kind)
    await sealer.memory(ofKind(KIND_LEAF))
    await sealer.memory(ofKind(KIND_SIDE))
    await sealer.assets(ofKind(KIND_ASSET))
    await sealer.memory(ofKind(KIND_INLAY))
    await sealer.drain()
    await sealer.memory(repairable.filter(object => object.kind !== KIND_LEAF && TREE_KINDS.includes(object.kind)))
    const bytes = rotted.size === 0 || table === 'keep'
        ? new Uint8Array(0)
        : encodeSyncTable(new Map([...build.portable.table].filter(([tail]) => !rotted.has(tail))))
    await run.native.repairEnd(run.token, bytes)
    return { sealed: oids.filter(oidText => sealer.holds(oidText)), rotted: [...rotted] }
}

/**
 * D4.13. Every oid of the closure of this PC's base root needs a complete location that is not bad. What is missing or
 * damaged and this run's build still holds is sealed into new packs (repair mode: no pending push, no root); the rest is
 * counted gone. A trusted local leaf that no longer seals under its recorded hash counts gone and its tail leaves the table,
 * which `repair_end` commits so the next build reads and judges that unit (E-f).
 */
export async function repairOwnTip(common: PushCommon): Promise<RepairReport> {
    const { session, deps, view, base, build } = common
    const nothing: RepairReport = { repaired: 0, gone: 0, rotted: [] }
    const closure = base === null ? undefined : view.closures.get(base.snapId)
    if (closure === undefined) {
        return nothing
    }
    const run = runOf(session, deps)
    const oids = oidsOfText(closure)
    const missing: string[] = []
    for (let at = 0; at < oids.length; at += NEED_BATCH) {
        const batch = oids.slice(at, at + NEED_BATCH)
        const answers = await run.native.need(run.token, batch.map(oid => ({ oid, inR: true })))
        if (answers.length !== batch.length) {
            throw new PushError('internal', 'A need answer is not one per object.')
        }
        batch.forEach((oid, index) => {
            if (answers[index]) {
                missing.push(text(oid))
            }
        })
    }
    if (missing.length === 0) {
        return nothing
    }
    const { sealed, rotted } = await repairObjects(run, build, missing, 'commit')
    // Repaired means an object under the missing oid itself is sealed again; a ref re-sealed under another oid repaired nothing.
    return { repaired: sealed.length, gone: missing.length - sealed.length, rotted: [...rotted] }
}
