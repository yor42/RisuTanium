import { isId26 } from './objectIds'
import type {
    BaseReadReply, BaseTableState, JsonValue, PullOmitted, PullPre, PullRefKind, PullReplacing, PullTarget, SyncSessionNative,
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
    /** The members of a pending pull (N14); a push pending holds none of them: `null`, an empty list and `false`. */
    readonly target: PullTarget | null
    readonly pre: PullPre | null
    readonly replacing: readonly PullReplacing[]
    readonly committing: boolean
    readonly landed: boolean
    readonly sideStarted: boolean
}

export interface BaseSummary {
    readonly folderId: string
    readonly base: BaseInfoSummary | null
    readonly pending: PendingSummary | null
    readonly verifyFailed: readonly string[]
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
    return { snapId: value.snapId, state: value.state, manifestOid: value.manifestOid, lineage, tableGen: value.tableGen, tableCheck: value.tableCheck }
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

function parseReplacing(value: unknown): readonly PullReplacing[] | undefined {
    if (value === undefined || value === null) {
        return []
    }
    if (!Array.isArray(value)) {
        return undefined
    }
    const out: PullReplacing[] = []
    for (const item of value) {
        if (!isRecord(item) || typeof item.ref !== 'string' || typeof item.kind !== 'string' || !REF_KINDS.has(item.kind)
            || typeof item.targetOid !== 'string' || !oidOrNull(item.preOid)) {
            return undefined
        }
        out.push({ ref: item.ref, kind: item.kind as PullRefKind, preOid: item.preOid ?? null, targetOid: item.targetOid })
    }
    return out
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
    const sideStarted = flag(value.sideStarted)
    if (target === undefined || pre === undefined || replacing === undefined || committing === undefined || landed === undefined || sideStarted === undefined) {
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
    if (base === undefined || pending === undefined || verifyFailed === null) {
        return { kind: 'damaged' }
    }
    const table = summary.table as BaseTableState
    return {
        kind: 'ok',
        record: { folderId: summary.folderId, base, pending, verifyFailed },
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

/**
 * The page's classifier of `pull_begin`'s refusals, run before the target is walked and driven by the same cases as Rust's
 * (`rust.s4a.decisions`): an unparsable record, then a newer view, then a pull pending, a push pending with a `choice`, and a
 * push pending whose root is in the view and has not failed verification. A push pending whose root is absent or failed
 * verification, and no record or no pending, go on. A record Rust cannot read (`newer`, `io`) stops its caller before this.
 */
export function pullBeginRefusal(read: BaseRead, view: PullViewState): PullRefusalCode | null {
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
