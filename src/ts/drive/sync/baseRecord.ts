import { isId26 } from './objectIds'
import type {
    BaseReadReply, BaseTableState, BeginOver, HeldSide, HeldSides, JsonValue, PullOmitted, PullPre, PullRefKind, PullReplacing, PullTarget, PushOver, SyncSessionNative,
} from './syncNative'

/**
 * The device's base record as the page reads it (#410 S3b, D2.5): the summary of the parsed v1 record and the bytes of the
 * base's table file, from Rust's `base_read`. The record and the table are device state in app data; the page never writes
 * them (Rust writes the table with `push_prepare` and the record with the push calls). Rust never parses the table.
 *
 * A record that does not exist is `missing` (a first run); one Rust could not parse is `damaged` and stays on disk
 * (MC-14972); a newer one stops the call with the `newer` code. A table file that is gone or fails its recorded check is
 * `missing` or `damaged` with no bytes: while a base exists, the push stops with `needs-choice` rather than guess (S5).
 */

export interface BaseInfoSummary {
    readonly snapId: string
    readonly state: string
    readonly manifestOid: string
    readonly lineage: readonly string[]
    readonly tableGen: number
    readonly tableCheck: string
    /** What the adopted root superseded; empty when the record holds none. */
    readonly supersedes: readonly string[]
}

/** An item the pull replaces, with the failed writes the recovery counted for it (N20). */
export interface PullReplacingState extends PullReplacing {
    readonly failed: number
}

export interface PendingSummary {
    readonly kind: string
    readonly snapId: string | null
    readonly packs: readonly string[]
    readonly startedAt: number
    /** Opaque to this stage: S5 writes and validates it. */
    readonly choice: JsonValue | null
    readonly tableGen: number | null
    readonly tableCheck: string | null
    readonly baseState: string | null
    /** The members of a pending pull (N14); a push pending holds none of them: `null`, an empty list, `false` and no side, lineage or list. */
    readonly target: PullTarget | null
    readonly pre: PullPre | null
    readonly replacing: readonly PullReplacingState[]
    readonly committing: boolean
    readonly landed: boolean
    /** The side whose write began (N19), `null` while none did; `sideStarted: true` is no reading, the record is damaged. */
    readonly sideStarted: string | null
    /** What `pull_committing` (N16) recorded for the base advance: the lineage and the staged omitted-units list; `null` while none. */
    readonly lineage: readonly string[] | null
    readonly omittedList: string | null
    /** A push pending only: the store stamp `push_advance` copies into the record. */
    readonly mark: string | null
    /** A pull pending only: what the target root superseded; empty while none. */
    readonly supersedes: readonly string[]
}

export interface BaseSummary {
    readonly folderId: string
    readonly base: BaseInfoSummary | null
    readonly pending: PendingSummary | null
    readonly verifyFailed: readonly string[]
    /** A dropped pull run left writes unflushed: the next pull's W1 flushes the `equal` items too (N22); absent in the record is false. */
    readonly flushOwed: boolean
    /** The half-written side stores by id; empty when the record holds none. */
    readonly heldSides: HeldSides
    /** The store stamp the page last accounted for. */
    readonly mark: string | null
}

export type BaseRead =
    | { readonly kind: 'missing' }
    | { readonly kind: 'damaged' }
    | {
        readonly kind: 'ok'
        readonly record: BaseSummary
        readonly table: BaseTableState
        /** The table file's bytes; empty unless `table` is `ok`. */
        readonly tableBytes: Uint8Array
    }

const UTF8 = new TextEncoder()

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function strings(value: unknown): string[] | null {
    return Array.isArray(value) && value.every(item => typeof item === 'string') ? value as string[] : null
}

function count(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function parseBase(value: unknown): BaseInfoSummary | null | undefined {
    if (value === null) {
        return null
    }
    if (!isRecord(value)) {
        return undefined
    }
    const lineage = strings(value.lineage)
    if (typeof value.snapId !== 'string' || !isId26(value.snapId) || typeof value.state !== 'string' || typeof value.manifestOid !== 'string'
        || lineage === null || !count(value.tableGen) || typeof value.tableCheck !== 'string') {
        return undefined
    }
    const supersedes = parseSupersedes(value.supersedes)
    if (supersedes === undefined) {
        return undefined
    }
    return { snapId: value.snapId, state: value.state, manifestOid: value.manifestOid, lineage, tableGen: value.tableGen, tableCheck: value.tableCheck, supersedes }
}

function parseSupersedes(value: unknown): readonly string[] | undefined {
    if (value === undefined || value === null) {
        return []
    }
    const ids = strings(value)
    return ids !== null && ids.length <= SUPERSEDES_CAP && ids.every(isId26) ? ids : undefined
}

/** A stamp the record holds as a token; absent is none. */
function parseMark(value: unknown): string | null | undefined {
    if (value === undefined || value === null) {
        return null
    }
    return typeof value === 'string' && TOKEN.test(value) ? value : undefined
}

function parseHeldEntry(value: unknown): HeldSide | undefined {
    if (!isRecord(value) || Object.keys(value).some(key => key !== 'target' && key !== 'at') || typeof value.target !== 'string' || !TOKEN.test(value.target)) {
        return undefined
    }
    const at = parseMark(value.at)
    return at === undefined ? undefined : { target: value.target, at }
}

function parseHeld(value: unknown): HeldSides | undefined {
    if (value === undefined || value === null) {
        return {}
    }
    if (!isRecord(value) || Object.keys(value).length > HELD_CAP) {
        return undefined
    }
    const out: [string, HeldSide][] = []
    for (const [id, raw] of Object.entries(value)) {
        const entry = parseHeldEntry(raw)
        if (entry === undefined || id.length === 0 || UTF8.encode(id).length > REF_CAP) {
            return undefined
        }
        out.push([id, entry])
    }
    return Object.fromEntries(out)
}

const REF_KINDS: ReadonlySet<string> = new Set<PullRefKind>(['asset', 'inlay', 'side'])

function oidOrNull(value: unknown): value is string | null | undefined {
    return value === undefined || value === null || typeof value === 'string'
}

function parseTarget(value: unknown): PullTarget | null | undefined {
    if (value === undefined || value === null) {
        return null
    }
    return isRecord(value) && typeof value.state === 'string' && typeof value.manifestOid === 'string'
        ? { state: value.state, manifestOid: value.manifestOid }
        : undefined
}

function parseOmitted(value: unknown): PullOmitted | undefined {
    if (!isRecord(value) || typeof value.kind !== 'string' || !REF_KINDS.has(value.kind) || typeof value.ref !== 'string' || !oidOrNull(value.oid)) {
        return undefined
    }
    return { kind: value.kind as PullRefKind, ref: value.ref, oid: value.oid ?? null }
}

function parsePre(value: unknown): PullPre | null | undefined {
    if (value === undefined || value === null) {
        return null
    }
    if (!isRecord(value) || typeof value.state !== 'string' || typeof value.manifestOid !== 'string' || !count(value.baseSeq)
        || !isRecord(value.sides) || !Array.isArray(value.omitted)) {
        return undefined
    }
    const sides: Record<string, string> = {}
    for (const [id, oid] of Object.entries(value.sides)) {
        if (typeof oid !== 'string') {
            return undefined
        }
        sides[id] = oid
    }
    const omitted = value.omitted.map(parseOmitted)
    if (omitted.some(item => item === undefined)) {
        return undefined
    }
    return { state: value.state, manifestOid: value.manifestOid, baseSeq: value.baseSeq, sides, omitted: omitted as PullOmitted[] }
}

const U32_MAX = 0xffffffff
const REF_CAP = 1024
const LINEAGE_CAP = 256
const SUPERSEDES_CAP = 256
const HELD_CAP = 64
const TOKEN = /^[A-Za-z0-9_-]{1,128}$/

function parseReplacing(value: unknown): readonly PullReplacingState[] | undefined {
    if (value === undefined || value === null) {
        return []
    }
    if (!Array.isArray(value)) {
        return undefined
    }
    const out: PullReplacingState[] = []
    for (const item of value) {
        if (!isRecord(item) || typeof item.ref !== 'string' || typeof item.kind !== 'string' || !REF_KINDS.has(item.kind)
            || typeof item.targetOid !== 'string' || !oidOrNull(item.preOid)) {
            return undefined
        }
        // `failed` is absent at zero; a count is a u32, as Rust holds it.
        const failed = item.failed === undefined ? 0 : count(item.failed) && item.failed <= U32_MAX ? item.failed : undefined
        if (failed === undefined) {
            return undefined
        }
        out.push({ ref: item.ref, kind: item.kind as PullRefKind, preOid: item.preOid ?? null, targetOid: item.targetOid, failed })
    }
    return out
}

/** `sideStarted`: absent, `null` and `false` (S4a's form) are no side, a string of 1 to 1,024 bytes is the side id; `true` and any other value do not read. */
function parseSide(value: unknown): string | null | undefined {
    if (value === undefined || value === null || value === false) {
        return null
    }
    return typeof value === 'string' && value.length > 0 && UTF8.encode(value).length <= REF_CAP ? value : undefined
}

function parseLineage(value: unknown): readonly string[] | null | undefined {
    if (value === undefined || value === null) {
        return null
    }
    const ids = strings(value)
    return ids !== null && ids.length <= LINEAGE_CAP && ids.every(isId26) ? ids : undefined
}

function parseOmittedList(value: unknown): string | null | undefined {
    if (value === undefined || value === null) {
        return null
    }
    return typeof value === 'string' && TOKEN.test(value) ? value : undefined
}

function flag(value: unknown): boolean | undefined {
    return value === undefined ? false : typeof value === 'boolean' ? value : undefined
}

function parsePending(value: unknown): PendingSummary | null | undefined {
    if (value === null) {
        return null
    }
    if (!isRecord(value) || typeof value.kind !== 'string') {
        return undefined
    }
    const packs = strings(value.packs)
    const optional = (field: unknown, test: (v: unknown) => boolean): boolean => field === undefined || field === null || test(field)
    if (packs === null || !optional(value.snapId, v => typeof v === 'string') || !optional(value.tableGen, count)
        || !optional(value.tableCheck, v => typeof v === 'string') || !optional(value.baseState, v => typeof v === 'string')) {
        return undefined
    }
    const target = parseTarget(value.target)
    const pre = parsePre(value.pre)
    const replacing = parseReplacing(value.replacing)
    const committing = flag(value.committing)
    const landed = flag(value.landed)
    const sideStarted = parseSide(value.sideStarted)
    const lineage = parseLineage(value.lineage)
    const omittedList = parseOmittedList(value.omittedList)
    const mark = parseMark(value.mark)
    const supersedes = parseSupersedes(value.supersedes)
    if (target === undefined || pre === undefined || replacing === undefined || committing === undefined || landed === undefined
        || sideStarted === undefined || lineage === undefined || omittedList === undefined || mark === undefined || supersedes === undefined) {
        return undefined
    }
    // A pull pending holds no push stamp, and a push pending no pull member.
    if (value.kind === 'pull' ? mark !== null : value.supersedes !== undefined && value.supersedes !== null) {
        return undefined
    }
    return {
        kind: value.kind,
        snapId: (value.snapId as string | undefined) ?? null,
        packs,
        startedAt: count(value.startedAt) ? value.startedAt : 0,
        choice: (value.choice as JsonValue | undefined) ?? null,
        tableGen: (value.tableGen as number | undefined) ?? null,
        tableCheck: (value.tableCheck as string | undefined) ?? null,
        baseState: (value.baseState as string | undefined) ?? null,
        target,
        pre,
        replacing,
        committing,
        landed,
        sideStarted,
        lineage,
        omittedList,
        mark,
        supersedes,
    }
}

const TABLE_STATES: ReadonlySet<string> = new Set(['none', 'ok', 'missing', 'damaged'])

/** Reads the record summary and the table of the base. A summary that is not the shape Rust writes is `damaged`. */
export async function readBase(native: SyncSessionNative, token: number): Promise<BaseRead> {
    return baseReadOf(await native.baseRead(token))
}

/** The page's reading of one `base_read` answer. */
export function baseReadOf(reply: BaseReadReply): BaseRead {
    if (reply.status !== 'ok') {
        return { kind: reply.status }
    }
    const summary = reply.summary
    if (!isRecord(summary) || summary.v !== 1 || typeof summary.folderId !== 'string' || !TABLE_STATES.has(summary.table as string)) {
        return { kind: 'damaged' }
    }
    const base = parseBase(summary.base)
    const pending = parsePending(summary.pending)
    const verifyFailed = strings(summary.verifyFailed)
    const flushOwed = flag(summary.flushOwed)
    const heldSides = parseHeld(summary.heldSides)
    const mark = parseMark(summary.mark)
    if (base === undefined || pending === undefined || verifyFailed === null || flushOwed === undefined || heldSides === undefined || mark === undefined) {
        return { kind: 'damaged' }
    }
    const table = summary.table as BaseTableState
    return {
        kind: 'ok',
        record: { folderId: summary.folderId, base, pending, verifyFailed, flushOwed, heldSides, mark },
        table,
        tableBytes: table === 'ok' ? reply.table : new Uint8Array(0),
    }
}

/** Whether the table of a base the push needs is usable; a base with no usable table needs a choice (S5). */
export function tableUsable(read: Extract<BaseRead, { kind: 'ok' }>): boolean {
    return read.record.base === null || read.table === 'ok'
}

/** The refusals of a pull that has not begun (N1; T1), in Rust's order. */
export type PullRefusalCode = 'newer' | 'base-damaged' | 'pull-pending' | 'needs-choice' | 'order'

/** What the view holds that the refusals read: whether anything in it is newer, and the snapId of every root file in any state. */
export interface PullViewState {
    readonly newer: boolean
    readonly rootIds: ReadonlySet<string>
}

/** Whether the record's pending is the one `over` names: its kind, snapId and, for a pull, phase. */
function pendingMatches(pending: PendingSummary | null, over: Exclude<BeginOver, 'damaged'>): boolean {
    if (pending === null || pending.kind !== over.kind || pending.snapId !== over.snapId) {
        return false
    }
    return over.kind === 'push' || (pending.landed ? 'landed' : pending.committing ? 'committing' : 'pending') === over.phase
}

/** The refusals a begin that names `over` shares: a newer view, then `damaged` for a damaged record only, then the pending named. */
function overRefusal(read: BaseRead, newer: boolean, over: BeginOver): 'newer' | 'base-damaged' | 'order' | null {
    if (newer) {
        return 'newer'
    }
    if (read.kind === 'damaged') {
        return over === 'damaged' ? null : 'base-damaged'
    }
    return over !== 'damaged' && read.kind === 'ok' && pendingMatches(read.record.pending, over) ? null : 'order'
}

/**
 * The page's classifier of `pull_begin`'s refusals, run before the target is walked and driven by the same cases as Rust's
 * (`rust.s4a.decisions`, `rust.s5.decisions`): an unparsable record, then a newer view, then a pull pending, a push pending
 * with a `choice`, and a push pending whose root is in the view and has not failed verification. A push pending whose root is
 * absent or failed verification, and no record or no pending, go on. With `over`, see `overRefusal`; a push `over` whose root
 * is in the view and has not failed verification is `order`. A record Rust cannot read (`newer`, `io`) stops its caller
 * before this.
 */
export function pullBeginRefusal(read: BaseRead, view: PullViewState, over?: BeginOver): PullRefusalCode | null {
    if (over !== undefined) {
        const refusal = overRefusal(read, view.newer, over)
        if (refusal !== null || over === 'damaged' || over.kind !== 'push') {
            return refusal
        }
        const failed = read.kind === 'ok' && read.record.verifyFailed.includes(over.snapId)
        return view.rootIds.has(over.snapId) && !failed ? 'order' : null
    }
    if (read.kind === 'damaged') {
        return 'base-damaged'
    }
    if (view.newer) {
        return 'newer'
    }
    const pending = read.kind === 'ok' ? read.record.pending : null
    if (pending === null) {
        return null
    }
    if (pending.kind === 'pull') {
        return 'pull-pending'
    }
    if (pending.kind !== 'push') {
        return null
    }
    if (pending.choice !== null) {
        return 'needs-choice'
    }
    const root = pending.snapId
    return root !== null && view.rootIds.has(root) && read.kind === 'ok' && !read.record.verifyFailed.includes(root) ? 'order' : null
}

/** The refusals of `push_begin`. */
export type PushRefusalCode = 'bad-request' | 'newer' | 'base-damaged' | 'pull-pending' | 'not-fast-forward' | 'needs-choice' | 'order'

/** A root file of the view; `links` is null for one that is damaged, unreadable or naming another folder or snapId. */
export interface PushViewRoot {
    readonly snapId: string
    readonly links: { readonly lineage: readonly string[], readonly supersedes: readonly string[] } | null
}

export interface PushViewState {
    readonly newer: boolean
    readonly roots: readonly PushViewRoot[]
}

/**
 * The page's classifier of `push_begin`'s refusals, in Rust's order. A body with an `over` needs a `choice` and names a pull
 * or a damaged record, and then only `overRefusal` applies. Without `over`: an unparsable record, a newer view, a pull
 * pending, and, without a `choice`, a base that is not the single tip (no base: any root at all), then a push pending that
 * holds a choice. This PC's verify-failed roots are not part of the root set.
 */
export function pushBeginRefusal(
    read: BaseRead, view: PushViewState, request: { readonly choice?: JsonValue, readonly over?: PushOver },
): PushRefusalCode | null {
    const choice = request.choice ?? null
    const over = request.over
    if (over !== undefined) {
        return choice === null || (over !== 'damaged' && over.kind !== 'pull') ? 'bad-request' : overRefusal(read, view.newer, over)
    }
    if (read.kind === 'damaged') {
        return 'base-damaged'
    }
    if (view.newer) {
        return 'newer'
    }
    const record = read.kind === 'ok' ? read.record : null
    if (record?.pending?.kind === 'pull') {
        return 'pull-pending'
    }
    if (choice !== null) {
        return null
    }
    const roots = view.roots.filter(root => record === null || !record.verifyFailed.includes(root.snapId))
    const base = record?.base ?? null
    if (base === null) {
        if (roots.length > 0) {
            return 'not-fast-forward'
        }
    } else {
        const named = new Set(roots.flatMap(root => root.links === null ? [] : [...root.links.lineage, ...root.links.supersedes]))
        const tips = roots.filter(root => root.links !== null && !named.has(root.snapId))
        if (tips.length !== 1 || tips[0].snapId !== base.snapId) {
            return 'not-fast-forward'
        }
    }
    return record?.pending?.kind === 'push' && record.pending.choice !== null ? 'needs-choice' : null
}
