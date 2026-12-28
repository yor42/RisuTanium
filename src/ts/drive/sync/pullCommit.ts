import { withInlayLock, writeAppInlay } from '../../process/files/inlayStore'
import type { BusyHandle } from '../../process/memory/busyActions'
import type { Store2Read, UnitWrite } from '../../storage/store2/backend/types'
import type { BuildContext, BuiltCommit, CommitResult, Committer } from '../../storage/store2/commit'
import { classifyCommitRead } from '../../storage/store2/commitKey'
import {
    decodeFrame, encodeUnit, readUnit, refOfFrame, refsOfWith, unionReq, UNIT_TYPE,
    type Manifest, type Ref, type UnitBody, type UnitType,
} from '../../storage/store2/format'
import { PATH_TYPES, withReplacedRefs } from '../../storage/store2/recoveryPick'
import { WALK_PARENT_TYPES, WALK_TABLE } from '../../storage/store2/rtb/rows'
import type { Store2Session } from '../../storage/store2/session'
import { applySideAction, defaultSideBackends, type SideBackends, type SideRestoreResult } from '../rtb/sideStores'
import { readBase, type BaseRead } from './baseRecord'
import type { BucketItem } from './buckets'
import { decodeInlayHead, decodeInlayPlain, type InlayMeta } from './inlayPlain'
import { localState } from './localState'
import { id32FromText, id32ToText } from './objectIds'
import { buildPortable } from './portable'
import { omittedSizeKey } from './pullClasses'
import { leafFrameStop } from './pullTree'
import { pullWriteSet } from './pullWriteSet'
import { browserSidesOf, settleBrowserSide } from './sideDurable'
import type { OmittedItem } from './snapshotRoot'
import { SyncNativeError, type PullReplacing, type SyncSessionNative } from './syncNative'
import { localOidOf, markOfKey, type LocalRun } from './syncPush'
import type { SyncSession } from './syncSession'
import { buildSide, isSyncedSide, SYNCED_SIDE_IDS, unreadableSideOid } from './syncSides'
import { decodeSyncTable, encodeSyncTable, type SyncTable } from './syncTable'
import {
    abort, PullAbort, READ_OBJECT_CAP, stopFromError, stopOfFinding,
    type PullDeps, type PullDone, type PullDoneUnlisted, type PullItemState, type PullPrepared, type PullResult, type PullStop, type PullStopCode,
} from './syncPull'

/**
 * The pull's commit and replacing phase (#410 S4b, DESIGN 5.3 steps 4 to 8), over the prepared pull of S4a. Stages, in the order
 * their writes may be cut off:
 *
 *  - b1 plans the one commit from the stage (reads and parses; writes nothing and holds nothing);
 *  - W1 makes every file the additive phase wrote durable, then b2 takes the tab hold, b3 re-checks what the decision rested
 *    on, b4 records `committing` with the base state to adopt (N16);
 *  - b5 commits once through the store2 committer, b6 records `landed` only after the commit key is known flushed (N18);
 *  - b7 writes the replacing items from the stage, W2 makes them durable, b8 advances the base (N21), b9 reloads.
 *
 * Durability rule: N16 is written only after every key of the write set's `pre` answered `flushed`, N21 only after every key
 * of `post` did. A hold kept closed (a non-definite commit outcome, and every stage from b6) stays closed until the reload, and
 * the page then refuses another pull or push (`pageHoldsLandedPull`).
 *
 * The platform (hold, guarded committer, busy-abort test, reload, durability re-flush of the commit key) is injected through
 * `PullCommitDeps`; this module imports none of it, so it loads in a node-run test.
 */

// ---------------------------------------------------------------- the injected platform

/** The tab hold of the run: what `acquireRestoreHold` answers, as far as the pull uses it. */
export interface PullHold {
    readonly busy: BusyHandle
    /** Edits accepted before are not asked about again; false means the person declined. */
    readonly guard: { check(): Promise<boolean> }
    /** Idempotent. `true` keeps `dbWriteLock` closed for the life of the page. */
    release(keepWriteLock: boolean): Promise<void>
}

export type PullHoldAcquire =
    | { readonly kind: 'held', readonly hold: PullHold }
    /** Another tab is open or a reload is in flight; unreachable on a desktop or Android page. */
    | { readonly kind: 'refused' }
    | { readonly kind: 'declined' }

export interface PullCommitDeps {
    /** The page's store2 committer; built with `commitDurable` by `pullCommitDepsOf`. */
    readonly committer: Committer
    acquireHold(busy: BusyHandle): Promise<PullHoldAcquire>
    /** The committer whose commit asks the busy guard once more at the flip. */
    guardCommitter(committer: Committer, busy: BusyHandle): Committer
    /** Whether a commit's throw is the busy guard's refusal, raw or wrapped by a bulk commit. */
    isBusyAbort(error: unknown): boolean
    /** The end of a landed pull: the in-run end releases the hold for good (`hold` is null in recovery), marks the reload app-initiated and reloads. */
    finishLanded(hold: PullHold | null): Promise<void>
    /** Whether the commit key is known on stable storage: the commit's own report, else the session's re-flush. */
    commitDurable(flushed: boolean | undefined): Promise<boolean>
    /** The body key an inlay's meta record names now, or null when it has no readable record. */
    readInlayBody(id: string): Promise<string | null>
}

/** The deps of a whole pull: the prepare side and the whole commit side. */
export type CommitCapableDeps = PullDeps

/**
 * The committer and the durability answer of one store2 session. They are built together so a commit and its re-flush always
 * name the same session's backend; the page wires the pull through this factory only. A commit reported unflushed is made
 * durable by the Tauri re-flush of the top-level keys; a session that is not Tauri has none and its commit stands.
 */
export function pullCommitDepsOf(session: Pick<Store2Session, 'committer' | 'backend' | 'reflush'>): Pick<PullCommitDeps, 'committer' | 'commitDurable'> {
    const { committer, backend } = session
    if (committer === null || backend === null) {
        throw new RangeError('A read-only store2 session cannot commit a pull.')
    }
    return {
        committer,
        commitDurable: async flushed => {
            if (flushed === true || session.reflush === null) {
                return true
            }
            // Loaded here so a node-run module that only plans a commit does not load the Tauri backend.
            const { reflushTopLevel } = await import('../../storage/store2/session')
            return (await reflushTopLevel(backend)).ok
        },
    }
}

// ---------------------------------------------------------------- the landed page (b0)

let landedPage = false

/** Whether this page kept a hold closed for a pull that may have landed: it must reload before another pull or push. */
export function pageHoldsLandedPull(): boolean {
    return landedPage
}

/** For a page that writes pulled data outside a commit: it must reload before another pull or push. */
export function markLandedPage(): void {
    landedPage = true
}

/** Tests only: a page that kept a hold for a landed pull. */
export function markLandedPageForTests(): void {
    markLandedPage()
}

/** Tests only: a new page. */
export function clearLandedPageForTests(): void {
    landedPage = false
}

// ---------------------------------------------------------------- the decision checks (b3)

export type AuthoritativeRead =
    | { readonly kind: 'ok' }
    | { readonly kind: 'base-unreadable' }
    | { readonly kind: 'base-moved' }

/** The authoritative read of the commit key against the decision: it must parse, name a current manifest and carry the decision's `seq`. */
export function authoritativeOf(base: PullPrepared['base'], read: Store2Read): AuthoritativeRead {
    const classified = classifyCommitRead(read)
    if (classified.status !== 'parsed' || classified.value.current === null) {
        return { kind: 'base-unreadable' }
    }
    return classified.value.seq === base.seq ? { kind: 'ok' } : { kind: 'base-moved' }
}

// ---------------------------------------------------------------- the stage

/** A staged object that cannot be read after the pull began. */
class StageReadFailure extends Error {
    constructor(readonly oid: string) {
        super('The staged copy could not be read.')
        this.name = 'StageReadFailure'
    }
}

/** A staged object that reads and is not what its place needs. */
class StagedInvalid extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'StagedInvalid'
    }
}

/** What reading the stage needs: the session, the pull's stage and the plaintext length of each object in it. */
interface StageRun {
    readonly native: SyncSessionNative
    readonly token: number
    readonly snapId: string
    plainLenOf(oid: string): number | null
}

type Pieces = AsyncGenerator<Uint8Array, void, undefined>

/** The chunks of a staged object until its `plainLen` bytes are held. A missing, damaged or unreadable chunk is a `StageReadFailure`; any other native failure passes. */
async function* stagePieces(run: StageRun, oid: string): Pieces {
    const plainLen = run.plainLenOf(oid)
    const id = id32FromText(oid)
    if (plainLen === null || id === null) {
        throw new StageReadFailure(oid)
    }
    let held = 0
    for (let chunk = 0; held < plainLen; chunk++) {
        let reply: Awaited<ReturnType<SyncSessionNative['stageRead']>>
        try {
            reply = await run.native.stageRead(run.token, run.snapId, id, chunk, plainLen)
        } catch (error) {
            if (error instanceof SyncNativeError && error.code === 'io') {
                throw new StageReadFailure(oid)
            }
            throw error
        }
        if (reply.status !== 'ok') {
            throw new StageReadFailure(oid)
        }
        held += reply.plain.length
        yield reply.plain
    }
}

async function readStaged(run: StageRun, oid: string): Promise<Uint8Array> {
    const parts: Uint8Array[] = []
    for await (const piece of stagePieces(run, oid)) {
        parts.push(piece)
    }
    const whole = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
    let at = 0
    for (const part of parts) {
        whole.set(part, at)
        at += part.length
    }
    return whole
}

// ---------------------------------------------------------------- b1: the plan

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/** The commit one pull makes: the request fields, the base state it adopts and the units it names as left out. */
export interface CommitPlan {
    readonly newUnits: number
    readonly carry: { readonly from: string, readonly units: number }
    build(context: BuildContext): BuiltCommit
    /** The `base.state` the pull adopts: the digest of what this PC holds once every item is replaced (D 0.4). */
    readonly baseStateAfter: string
    readonly omittedUnits: readonly OmittedItem[]
}

/** The unit a parent or leaf of the target becomes: staged frame, its unit type and, for a parent that names units, its parsed body. */
interface PlannedUnit {
    readonly tail: string
    readonly type: UnitType
    readonly frame: Uint8Array
    readonly parent: UnitBody | null
}

interface Seen {
    readonly type: UnitType
    readonly bytes: number | null
    readonly crc: number | null
}

const DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function invalidTarget(prepared: PullPrepared, oid: string, reason: string): PullAbort {
    return new PullAbort(stopOfFinding(prepared.root, { code: 'damaged', detail: 'invalid', discard: false, oid, reason }, 1))
}

function newerTarget(prepared: PullPrepared, oid: string, reason: string): PullAbort {
    return new PullAbort(stopOfFinding(prepared.root, { code: 'newer', discard: true, oid, reason }, 1))
}

/** The staged copy of `oid`; any failure is an `io` stop naming the oid (T20). */
async function stagedForPlan(run: StageRun, oid: string): Promise<Uint8Array> {
    try {
        return await readStaged(run, oid)
    } catch (error) {
        if (error instanceof StageReadFailure) {
            throw abort('io', 'The staged copy could not be read.', { ref: oid })
        }
        throw error
    }
}

/** The manifest and parents the stage holds are the portable form: a parent parses by its unit type, the manifest by its frame alone. */
function parentBody(prepared: PullPrepared, oid: string, frame: Uint8Array, type: UnitType): UnitBody {
    if (type === UNIT_TYPE.manifest) {
        const decoded = decodeFrame(frame)
        if (decoded.status === 'too-new') {
            throw newerTarget(prepared, oid, decoded.reason)
        }
        if (decoded.status !== 'ok' || decoded.type !== UNIT_TYPE.manifest) {
            throw invalidTarget(prepared, oid, 'The target manifest is not a manifest frame.')
        }
        try {
            return JSON.parse(DECODER.decode(decoded.payload)) as Manifest
        } catch {
            throw invalidTarget(prepared, oid, 'The target manifest body does not parse.')
        }
    }
    const parsed = readUnit(frame, type)
    if (parsed.status === 'ok' || parsed.status === 'stale') {
        return parsed.value.body
    }
    if (parsed.status === 'too-new') {
        throw newerTarget(prepared, oid, parsed.reason)
    }
    throw invalidTarget(prepared, oid, parsed.reason)
}

/** The value of this PC's side after the pull: the target's oid for a synced id it names, else the value the pull decided on. */
function sideStateOf(prepared: PullPrepared): Map<string, Uint8Array> {
    const sides = new Map<string, Uint8Array>()
    for (const id of SYNCED_SIDE_IDS) {
        const target = prepared.root.side[id]
        const text = target !== undefined ? target : prepared.pre.sides[id]
        const oid = text === undefined || text === 'unreadable' ? null : id32FromText(text)
        sides.set(id, oid === null ? unreadableSideOid() : oid)
    }
    return sides
}

/**
 * The state digest of this PC once the pull is done, in the form `localState` gives: the target's manifest, the target's asset
 * and inlay entries, each ref the target left out at the value and size this PC held when the pull decided (A-1), and the sides.
 */
export function baseStateAfterOf(kId: Uint8Array, prepared: PullPrepared): string {
    const manifestOid = id32FromText(prepared.root.manifest.oid)
    if (manifestOid === null) {
        throw abort('internal', 'The target manifest id is not canonical text.')
    }
    const itemOf = (key: string, text: string, size: number | null): BucketItem => {
        const oid = id32FromText(text)
        if (oid === null) {
            throw abort('internal', 'A bucket item has an id that is not canonical text.')
        }
        return { key, oid, size: size ?? 0 }
    }
    const assets = prepared.tree.assets.map(item => itemOf(item.ref, item.oid, item.size))
    const inlays = prepared.tree.inlays.map(item => itemOf(item.ref, item.oid, item.size))
    for (const entry of prepared.pre.omitted) {
        if (entry.oid === null || entry.kind === 'side') {
            continue
        }
        const size = prepared.omittedSizes.get(omittedSizeKey(entry.kind, entry.ref)) ?? 0
        ;(entry.kind === 'asset' ? assets : inlays).push(itemOf(entry.ref, entry.oid, size))
    }
    return localState(kId, { manifestOid, assets, inlays, sides: sideStateOf(prepared) })
}

/**
 * b1: the one commit, from the stage, with no hold. The target's units are read from the stage (every parent and every fetched
 * leaf), each fetched leaf passes its full frame check and each parent parses by its unit type; a leaf this PC already holds is
 * carried by its local key and never read. Every other unit is new, parents are framed again over the local keys, and the
 * manifest adds what a device owns (`seq`, `createdAt`, `req`, `fixed.legacyKeep`). Units the target left out are not restored
 * (MC-15730): the target tree is committed as it is.
 */
export async function planCommit(session: SyncSession, deps: PullDeps, prepared: PullPrepared): Promise<CommitPlan> {
    const run: StageRun = {
        native: session.native, token: session.token, snapId: prepared.snapId, plainLenOf: oid => prepared.plainLens.get(oid) ?? null,
    }
    const parentOids = new Set(prepared.tree.tree.filter(object => object.role === 'parent').map(object => object.oid))
    const carriedLeaves = new Map(prepared.leaves.filter(leaf => leaf.tail !== null).map(leaf => [leaf.oid, leaf]))

    const baseKey = prepared.base.currentKey
    let baseBytes: Uint8Array | null
    try {
        baseBytes = (await deps.backend.readUnits([baseKey])).get(baseKey) ?? null
    } catch {
        throw abort('io', 'The current manifest could not be read.')
    }
    const baseRead = baseBytes === null ? null : readUnit(baseBytes, UNIT_TYPE.manifest)
    if (baseRead === null || (baseRead.status !== 'ok' && baseRead.status !== 'stale')) {
        throw abort('store-damaged', 'The current manifest cannot be read.')
    }
    const base = baseRead.value.body as Manifest

    const seen = new Map<string, Seen>()
    const order: PlannedUnit[] = []
    const carried = new Map<string, Ref>()
    const rootOid = prepared.root.manifest.oid
    const rootFrame = await stagedForPlan(run, rootOid)
    const rootBody = parentBody(prepared, rootOid, rootFrame, UNIT_TYPE.manifest) as Manifest

    const visit = async (type: UnitType, body: UnitBody): Promise<void> => {
        for (const target of refsOfWith(WALK_TABLE, type, body)) {
            const childType = PATH_TYPES[target.path]
            if (childType === undefined) {
                throw abort('internal', `No unit type is known for the reference position ${target.path}.`)
            }
            const known = seen.get(target.tail)
            if (known !== undefined) {
                if (known.type !== childType || known.bytes !== target.bytes || known.crc !== target.crc) {
                    throw invalidTarget(prepared, target.tail, 'A unit is named with a different type, length or checksum.')
                }
                continue
            }
            seen.set(target.tail, { type: childType, bytes: target.bytes, crc: target.crc })
            const leaf = carriedLeaves.get(target.tail)
            if (leaf !== undefined) {
                if (target.bytes === null || target.crc === null) {
                    throw invalidTarget(prepared, target.tail, 'A carried leaf is named without its length and checksum.')
                }
                // A carried Ref names the local unit, so it takes that unit's own length and checksum where they differ from the target's.
                carried.set(target.tail, leaf.local ?? [leaf.tail as string, target.bytes, target.crc])
                continue
            }
            const frame = await stagedForPlan(run, target.tail)
            if (parentOids.has(target.tail)) {
                const child = parentBody(prepared, target.tail, frame, childType)
                await visit(childType, child)
                // A parent that names nothing walkable is copied as its stored frame.
                order.push({ tail: target.tail, type: childType, frame, parent: refsOfWith(WALK_TABLE, childType, child).length > 0 ? child : null })
            } else {
                const stop = leafFrameStop(frame, target.tail)
                if (stop !== null) {
                    throw new PullAbort(stopOfFinding(prepared.root, stop, 1))
                }
                const decoded = decodeFrame(frame)
                if (decoded.status !== 'ok' || WALK_PARENT_TYPES.has(decoded.type)) {
                    throw invalidTarget(prepared, target.tail, 'A leaf position holds a unit that names further units.')
                }
                order.push({ tail: target.tail, type: decoded.type, frame, parent: null })
            }
        }
    }
    await visit(UNIT_TYPE.manifest, rootBody)

    return {
        newUnits: order.length + 1,
        carry: { from: baseKey, units: carried.size },
        baseStateAfter: baseStateAfterOf(session.kId, prepared),
        omittedUnits: prepared.tree.omitted.filter(item => item.kind === 'unit'),
        build(context) {
            const { mint } = context
            const refs = new Map<string, Ref>(carried)
            const units: UnitWrite[] = []
            for (const unit of order) {
                const key = unit.type === UNIT_TYPE.shard ? mint.shard() : mint.unit()
                const bytes = unit.parent === null ? unit.frame : encodeUnit(unit.type, withReplacedRefs(unit.type, unit.parent, refs, WALK_TABLE))
                refs.set(unit.tail, refOfFrame(key, bytes))
                units.push({ key, bytes })
            }
            const rewritten = withReplacedRefs(UNIT_TYPE.manifest, rootBody, refs, WALK_TABLE)
            const keep = context.legacyKeep !== undefined ? context.legacyKeep : base.fixed.legacyKeep
            const body: Manifest = {
                ...rewritten,
                req: unionReq(prepared.root.manifest.req, base.req),
                seq: context.seq,
                createdAt: context.now,
                fixed: { ...rewritten.fixed, legacyKeep: structuredClone(keep) },
            }
            return { units, manifest: { key: mint.manifest(), body } }
        },
    }
}

// ---------------------------------------------------------------- durability (W1, W2)

const FIRST_REFS = 8

/** The keys of `keys` N24 did not answer `flushed`. */
async function unflushedOf(native: SyncSessionNative, token: number, keys: readonly string[]): Promise<string[]> {
    if (keys.length === 0) {
        return []
    }
    const answers = await native.pullFlush(token, keys)
    if (answers.length !== keys.length) {
        throw abort('internal', 'A flush answered another number of keys than it was asked.')
    }
    return keys.filter((_, index) => answers[index] !== 'flushed')
}

async function readRecord(native: SyncSessionNative, token: number): Promise<Extract<BaseRead, { kind: 'ok' }>> {
    const read = await readBase(native, token)
    if (read.kind !== 'ok') {
        throw abort('base-damaged', 'The base record cannot be read.')
    }
    return read
}

// ---------------------------------------------------------------- the run

export interface CommitRunInput {
    readonly session: SyncSession
    readonly deps: CommitCapableDeps
    readonly prepared: PullPrepared
    readonly busy: BusyHandle
    /** Runs after the base advance and before the finish; see `LandedContext.afterAdvance`. */
    readonly afterAdvance?: (table: Uint8Array) => Promise<void>
}

function stopped(code: PullStopCode, message: string, extra: Partial<PullStop> = {}): PullResult {
    return { kind: 'stopped', stop: { code, message, ...extra } }
}

/** What differs now from what the pull decided on: the synced sides as `side:<id>`, the replacing assets and inlays as `<kind>:<ref>`. */
async function changedRefs(session: SyncSession, deps: PullDeps, prepared: PullPrepared): Promise<string[]> {
    const changed: string[] = []
    const backends: SideBackends = deps.sideBackends ?? defaultSideBackends
    for (const id of SYNCED_SIDE_IDS) {
        const built = await buildSide(session.kId, id, backends)
        const now = built.status === 'ok' ? id32ToText(built.oid) : 'unreadable'
        if (now !== prepared.pre.sides[id]) {
            changed.push(`side:${id}`)
        }
    }
    const run: LocalRun = { deps, native: session.native, token: session.token, kId: session.kId }
    const sizes = new Map((await deps.assets.listSized()).map(item => [item.key, item.size]))
    for (const item of prepared.items) {
        if (item.cls !== 'replacing' || item.kind === 'side' || item.kind === 'omitted') {
            continue
        }
        let now: string | null = null
        if (item.kind === 'asset') {
            const size = sizes.get(item.ref)
            const local = size === undefined ? null : await localOidOf(run, { kind: 'asset', key: item.ref, size })
            now = local?.status === 'ok' ? id32ToText(local.oid) : null
        } else {
            const local = await localOidOf(run, { kind: 'inlay', id: item.ref })
            now = local.status === 'ok' ? id32ToText(local.oid) : null
        }
        if (now !== item.preOid) {
            changed.push(`${item.kind}:${item.ref}`)
        }
    }
    return changed
}

/** How a commit ended, judged: landed and durable, refused before it wrote, or not known. */
type Verdict =
    | { readonly kind: 'landed' }
    | { readonly kind: 'definite', readonly code: 'saved' | 'refused' | 'busy', readonly message: string }
    | { readonly kind: 'unconfirmed' }

async function judgeCommit(deps: CommitCapableDeps, outcome: CommitResult | null, thrown: unknown): Promise<Verdict> {
    if (outcome === null) {
        return deps.isBusyAbort(thrown)
            ? { kind: 'definite', code: 'busy', message: 'Other work started while the pull was being prepared.' }
            : { kind: 'unconfirmed' }
    }
    switch (outcome.status) {
        case 'committed': {
            let durable = false
            try {
                durable = await deps.commitDurable(outcome.flushed)
            } catch {
                durable = false
            }
            return durable ? { kind: 'landed' } : { kind: 'unconfirmed' }
        }
        case 'refused':
            return outcome.reason === 'base-unnamed'
                ? { kind: 'definite', code: 'saved', message: 'The commit key no longer names the manifest the pull was planned over.' }
                : { kind: 'definite', code: 'refused', message: outcome.detail }
        default:
            return { kind: 'unconfirmed' }
    }
}

/**
 * b1 to b9 over a prepared pull, in the busy entry and key session `pullRun` holds. Every stop is a value. A stop before b5 keeps
 * the pending pull and the stage and replaces nothing; the tab hold is released on every exit that did not reach the commit and
 * is kept from a non-definite commit outcome on.
 */
export async function pullCommitRun(input: CommitRunInput): Promise<PullResult> {
    const { session, deps, prepared, busy } = input
    const native = session.native
    const token = session.token
    try {
        const plan = await planCommit(session, deps, prepared)

        // W1: every file the additive phase wrote is durable before the record names the commit.
        const owed = await readRecord(native, token)
        const set = await pullWriteSet({ items: prepared.items, replacing: [], flushOwed: owed.record.flushOwed, readInlayBody: deps.readInlayBody })
        const unflushed = await unflushedOf(native, token, set.pre)
        if (unflushed.length > 0) {
            return stopped('flush-failed', 'A file the pull wrote could not be made durable.', { count: unflushed.length, refs: unflushed.slice(0, FIRST_REFS) })
        }

        // b2 to b4 under the hold; the hold is released on every exit but the one that enters the commit.
        await deps.flush()
        const acquired = await deps.acquireHold(busy)
        if (acquired.kind !== 'held') {
            return stopped('busy', 'The tab hold was not granted.')
        }
        const hold = acquired.hold
        let committing = false
        let read: Store2Read
        try {
            read = await deps.committer.readCommit()
            const authoritative = authoritativeOf(prepared.base, read)
            if (authoritative.kind === 'base-moved') {
                return stopped('saved', 'The commit key moved since the pull decided.')
            }
            if (authoritative.kind === 'base-unreadable') {
                return stopped('store-damaged', 'The commit key cannot be used.')
            }
            const changed = await changedRefs(session, deps, prepared)
            if (changed.length > 0) {
                return stopped('changed', 'Something the pull replaces changed since it decided.', { refs: changed, count: changed.length })
            }
            if (!await hold.guard.check()) {
                return stopped('guard-declined', 'The person declined to go on with unsaved edits.')
            }
            await native.pullCommitting(token, {
                baseState: plan.baseStateAfter, lineage: prepared.root.lineage, omittedList: prepared.root.omitted.list,
                ...(prepared.root.supersedes.length === 0 ? {} : { supersedes: prepared.root.supersedes }),
            })
            committing = true
        } finally {
            if (!committing) {
                await hold.release(false)
            }
        }

        // b5: the one commit.
        let outcome: CommitResult | null = null
        let thrown: unknown = null
        try {
            outcome = await deps.guardCommitter(deps.committer, hold.busy).commit(read, {
                newUnits: plan.newUnits, build: plan.build, label: 'import', force: true, carry: plan.carry,
            })
        } catch (error) {
            thrown = error
        }
        const verdict = await judgeCommit(deps, outcome, thrown)
        if (verdict.kind === 'definite') {
            try {
                await native.pullUncommit(token)
            } finally {
                await hold.release(false)
            }
            return stopped(verdict.code, verdict.message)
        }
        if (verdict.kind === 'unconfirmed') {
            markLandedPage()
            return stopped('unconfirmed', 'The commit may have landed and is not known to be on disk.')
        }

        // b6: the commit key is known flushed.
        markLandedPage()
        try {
            // The mark of this commit's own key, so that the pull's commit is not taken for a restore later.
            await native.pullLanded(token, outcome?.status === 'committed' ? markOfKey(outcome.value).mark : undefined)
        } catch (error) {
            if (error instanceof SyncNativeError) {
                return stopped('unconfirmed', 'The commit landed and its record could not be written.')
            }
            throw error
        }
        return await landedPhase({
            session, deps, snapId: prepared.snapId, hold, countFailures: false,
            items: prepared.items.flatMap((item): PullReplacing[] =>
                item.cls === 'replacing' && item.kind !== 'omitted' && item.targetOid !== null
                    ? [{ ref: item.ref, kind: item.kind, preOid: item.preOid, targetOid: item.targetOid }]
                    : []),
            plainLenOf: oid => prepared.plainLens.get(oid) ?? null,
            afterAdvance: input.afterAdvance,
            done: { kind: 'pulled', omittedUnits: plan.omittedUnits },
        })
    } catch (error) {
        const stop = stopFromError(error)
        return { kind: 'stopped', stop: stop ?? { code: 'internal', message: 'An unexpected failure ended the pull.' } }
    }
}

// ---------------------------------------------------------------- b7 to b9: the landed phase

/** What the landed phase works from; recovery supplies the same shape from the record and the stage. */
export interface LandedContext<D extends PullDone | PullDoneUnlisted = PullDone> {
    readonly session: SyncSession
    readonly deps: CommitCapableDeps
    readonly snapId: string
    /** The hold of the run; null in recovery, whose page holds none. */
    readonly hold: PullHold | null
    /** The replacing items: each is written from the stage. */
    readonly items: readonly PullReplacing[]
    /** The oid an inlay must hold now to be replaced; the decision's `preOid` unless recovery says another. */
    readonly expectOf?: (item: PullReplacing) => string | null
    readonly plainLenOf: (oid: string) => number | null
    /** Recovery counts each failed item in the record (N20); a first run does not. */
    readonly countFailures: boolean
    /**
     * Runs after the base advance, with the table bytes written by it, and before the finish. Whatever it does, the finish
     * runs; what it throws is thrown after the finish.
     */
    readonly afterAdvance?: (table: Uint8Array) => Promise<void>
    readonly done: D
}

/** The staged copy of `oid` read whole by recovery; null when the stage cannot give it. Any other native failure passes. */
export async function readStagedObject(session: SyncSession, snapId: string, oid: string, plainLen: number): Promise<Uint8Array | null> {
    const run: StageRun = { native: session.native, token: session.token, snapId, plainLenOf: () => plainLen }
    try {
        return await readStaged(run, oid)
    } catch (error) {
        if (error instanceof StageReadFailure) {
            return null
        }
        throw error
    }
}

function failure(item: PullReplacing, cause: 'io' | 'write'): PullItemState {
    return { kind: item.kind, ref: item.ref, state: 'failed', cause }
}

/** An asset from the stage over its key: noted, written through a writer opened on the key and finished with no final key. */
async function writeAsset(ctx: LandedContext<PullDone | PullDoneUnlisted>, stage: StageRun, item: PullReplacing): Promise<void> {
    const { deps } = ctx
    await deps.noteAndSettle(item.ref)
    const writer = deps.store.openWriter(item.ref)
    try {
        for await (const piece of stagePieces(stage, item.targetOid)) {
            await writer.write(piece)
        }
        await writer.finish()
    } catch (error) {
        await writer.abort()
        throw error
    }
}

/** An inlay's meta and body from its staged plaintext. */
async function inlayOfStage(stage: StageRun, id: string, oid: string, readCap: number): Promise<{ meta: InlayMeta, body: Blob }> {
    const length = stage.plainLenOf(oid)
    const typeOf = (meta: InlayMeta): string => (meta.repr === 'blob' ? meta.mime : '')
    if (length === null) {
        throw new StageReadFailure(oid)
    }
    if (length <= readCap) {
        const parsed = decodeInlayPlain(await readStaged(stage, oid))
        if (parsed === null || parsed.meta.id !== id) {
            throw new StagedInvalid('The staged inlay is not the plaintext its format names.')
        }
        return { meta: parsed.meta, body: new Blob([parsed.body.slice()], { type: typeOf(parsed.meta) }) }
    }
    const head: Uint8Array<ArrayBuffer>[] = []
    const rest: Uint8Array<ArrayBuffer>[] = []
    let headBytes = 0
    let parsed: InlayMeta | null = null
    for await (const piece of stagePieces(stage, oid)) {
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
        if (attempt.status === 'invalid' || (attempt.status === 'short' && attempt.need !== null && attempt.need > length)) {
            throw new StagedInvalid('The staged inlay head is not the head its format names.')
        }
        if (attempt.status === 'ok') {
            parsed = attempt.meta
            rest.push(prefix.slice(attempt.bodyAt))
        }
    }
    if (parsed === null || parsed.id !== id) {
        throw new StagedInvalid('The staged inlay does not name its id.')
    }
    return { meta: parsed, body: new Blob(rest, { type: typeOf(parsed) }) }
}

type InlayOutcome = 'written' | 'skipped'

async function writeInlay(ctx: LandedContext<PullDone | PullDoneUnlisted>, stage: StageRun, item: PullReplacing, readCap: number): Promise<InlayOutcome> {
    const { deps, session } = ctx
    const expected = ctx.expectOf === undefined ? item.preOid : ctx.expectOf(item)
    const run: LocalRun = { deps, native: session.native, token: session.token, kId: session.kId }
    return await withInlayLock(item.ref, async (): Promise<InlayOutcome> => {
        const now = await localOidOf(run, { kind: 'inlay', id: item.ref })
        if ((now.status === 'ok' ? id32ToText(now.oid) : null) !== expected) {
            return 'skipped'
        }
        const { meta, body } = await inlayOfStage(stage, item.ref, item.targetOid, readCap)
        await writeAppInlay(deps.store, item.ref, { ...meta.fields, data: body }, { textRepr: meta.repr === 'blob' ? undefined : meta.repr })
        return 'written'
    })
}

/** One side from the stage through `applySideAction`; anything but an `ok` with nothing skipped is a failed item. */
async function writeSide(ctx: LandedContext<PullDone | PullDoneUnlisted>, stage: StageRun, item: PullReplacing, failedRead: { oid: string | null }): Promise<boolean> {
    const { deps, session } = ctx
    if (!isSyncedSide(item.ref)) {
        return false
    }
    await session.native.pullSideStarted(session.token, item.ref)
    const reader = async (sink: (chunk: Uint8Array) => void | Promise<void>): Promise<{ ok: true } | { ok: false, reason: string }> => {
        try {
            for await (const piece of stagePieces(stage, item.targetOid)) {
                await sink(piece)
            }
            return { ok: true }
        } catch (error) {
            if (error instanceof StageReadFailure) {
                failedRead.oid = error.oid
                return { ok: false, reason: error.message }
            }
            throw error
        }
    }
    const row = { id: item.ref, v: 1, required: false, prefix: '', entries: 0, bytes: stage.plainLenOf(item.targetOid) ?? 0, meta: null }
    const result: SideRestoreResult = await applySideAction({ kind: 'restore', id: item.ref, row }, reader, deps.sideBackends ?? defaultSideBackends)
    return result.status === 'ok' && result.skipped.length === 0
}

/**
 * The entries of `replacing` that are not durable: a file key N24 did not answer `flushed`, or a browser store that could
 * not be settled. Every browser side of the record counts, written by this run or not.
 */
async function flushFailures(ctx: LandedContext<PullDone | PullDoneUnlisted>, replacing: readonly PullReplacing[]): Promise<PullReplacing[]> {
    const { session, deps } = ctx
    const perEntry: string[][] = []
    for (const entry of replacing) {
        perEntry.push([...(await pullWriteSet({ items: [], replacing: [entry], flushOwed: false, readInlayBody: deps.readInlayBody })).post])
    }
    const bad = new Set(await unflushedOf(session.native, session.token, [...new Set(perEntry.flat())]))
    const failed = new Set(replacing.filter((_, index) => perEntry[index].some(key => bad.has(key))))
    const backends = deps.sideBackends ?? defaultSideBackends
    for (const entry of browserSidesOf(replacing)) {
        if (!await settleBrowserSide(backends, entry.ref)) {
            failed.add(entry)
        }
    }
    return replacing.filter(entry => failed.has(entry))
}

/**
 * b7 to b9 after the commit is known durable and recorded `landed`: the replacing items from the stage (assets, inlays, then each
 * synced side, stopping at the first side that fails), W2, the base advance and the finish. An item that failed, was skipped or
 * never started ends the run with `replace-failed` (or `io` when a stage read failed), the hold kept and the base unmoved.
 */
export async function landedPhase<D extends PullDone | PullDoneUnlisted>(ctx: LandedContext<D>): Promise<PullResult | D> {
    const { session, deps } = ctx
    const native = session.native
    const token = session.token
    const readCap = deps.readObjectCap ?? READ_OBJECT_CAP
    const stage: StageRun = { native, token, snapId: ctx.snapId, plainLenOf: ctx.plainLenOf }
    const states: PullItemState[] = []
    let stageFailed = false

    const noteFailure = (item: PullReplacing, error: unknown): void => {
        if (error instanceof StageReadFailure) {
            stageFailed = true
        }
        states.push(failure(item, error instanceof StageReadFailure ? 'io' : 'write'))
    }
    for (const item of ctx.items.filter(entry => entry.kind === 'asset').sort((a, b) => compareText(a.ref, b.ref))) {
        try {
            await writeAsset(ctx, stage, item)
        } catch (error) {
            noteFailure(item, error)
        }
    }
    for (const item of ctx.items.filter(entry => entry.kind === 'inlay').sort((a, b) => compareText(a.ref, b.ref))) {
        try {
            if (await writeInlay(ctx, stage, item, readCap) === 'skipped') {
                states.push({ kind: item.kind, ref: item.ref, state: 'skipped' })
            }
        } catch (error) {
            noteFailure(item, error)
        }
    }
    const sides = SYNCED_SIDE_IDS.flatMap(id => ctx.items.filter(entry => entry.kind === 'side' && entry.ref === id))
    let sideFailed = false
    for (const item of sides) {
        if (sideFailed) {
            states.push({ kind: item.kind, ref: item.ref, state: 'not-started' })
            continue
        }
        const failedRead: { oid: string | null } = { oid: null }
        try {
            if (!await writeSide(ctx, stage, item, failedRead)) {
                sideFailed = true
                stageFailed = stageFailed || failedRead.oid !== null
                states.push(failure(item, failedRead.oid !== null ? 'io' : 'write'))
            }
        } catch (error) {
            sideFailed = true
            noteFailure(item, error)
        }
    }

    if (states.length > 0) {
        if (ctx.countFailures) {
            for (const state of states.filter(entry => entry.state === 'failed')) {
                await native.pullItemFailed(token, { kind: state.kind, ref: state.ref })
            }
        }
        return stopped(stageFailed ? 'io' : 'replace-failed', 'Some items could not be replaced after the commit.', { items: states, count: states.length })
    }

    // W2: every replacing item of the record is durable, or its loss will be seen, before the base moves.
    const record = await readRecord(native, token)
    const failedFlush = await flushFailures(ctx, record.record.pending?.replacing ?? [])
    if (failedFlush.length > 0) {
        const flushStates = failedFlush.map((entry): PullItemState => ({ kind: entry.kind, ref: entry.ref, state: 'failed', cause: 'flush' }))
        if (ctx.countFailures) {
            for (const entry of failedFlush) {
                await native.pullItemFailed(token, { kind: entry.kind, ref: entry.ref })
            }
        }
        return stopped('replace-failed', 'A replaced item could not be made durable.', { items: flushStates, count: flushStates.length })
    }

    // b8: the base advances over the table of the committed store.
    let table: SyncTable | null = null
    if (record.table === 'ok') {
        const decoded = decodeSyncTable(record.tableBytes)
        if (decoded.status === 'newer') {
            throw abort('newer', 'The base table was written by a newer version.')
        }
        table = decoded.status === 'ok' ? decoded.table : null
    }
    const portable = await buildPortable({ backend: deps.backend, kId: session.kId, table })
    const bytes = encodeSyncTable(portable.table)
    await native.pullAdvance(token, bytes)

    // b9
    try {
        await ctx.afterAdvance?.(bytes)
    } finally {
        await deps.finishLanded(ctx.hold)
    }
    return ctx.done
}
