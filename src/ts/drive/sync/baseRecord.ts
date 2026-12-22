import { isId26 } from './objectIds'
import type { BaseTableState, JsonValue, SyncSessionNative } from './syncNative'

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
    return {
        kind: value.kind,
        snapId: (value.snapId as string | undefined) ?? null,
        packs,
        startedAt: count(value.startedAt) ? value.startedAt : 0,
        choice: (value.choice as JsonValue | undefined) ?? null,
        tableGen: (value.tableGen as number | undefined) ?? null,
        tableCheck: (value.tableCheck as string | undefined) ?? null,
        baseState: (value.baseState as string | undefined) ?? null,
    }
}

const TABLE_STATES: ReadonlySet<string> = new Set(['none', 'ok', 'missing', 'damaged'])

/** Reads the record summary and the table of the base. A summary that is not the shape Rust writes is `damaged`. */
export async function readBase(native: SyncSessionNative, token: number): Promise<BaseRead> {
    const reply = await native.baseRead(token)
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
