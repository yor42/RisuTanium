import type { botPreset } from 'src/ts/storage/database.svelte'

/**
 * Frozen layout of the device-local preset keep database. It is separate from
 * every persisted kind: the byte store selected by appStore.ts is not used.
 * Every key and every value is a string; every value carries `v`, and a reader
 * that meets a `v` other than 1 treats the data as unreadable and never
 * overwrites it.
 */

export const PRESET_KEEP_DB_NAME = 'risuPresetKeep'
export const PRESET_KEEP_DB_VERSION = 1
export const PRESET_KEEP_STORE = 'records'

/** Restore points kept per preset. */
export const PER_PRESET_CAP = 10
/** Restore points kept in total. */
export const TOTAL_CAP = 100
/** Bytes of restore-point values kept in total; markers are not counted. */
export const POINT_BYTE_CAP = 32 * 1024 * 1024
/** How long a Recently Deleted marker is kept. */
export const TRASH_RETENTION_MS = 30 * 86400000
export const DAY_MS = 86400000

export const HEADER_KEY = 'v1/hdr'
export const INDEX_KEY = 'v1/idx'

/** Stands in for a stored value that is not a string, so it never parses. */
export const UNREADABLE_VALUE = '\u0000'

export function pointKey(pid: string, n: number): string {
    return `v1/pt/${encodeURIComponent(pid)}/${n}`
}

export function markerKey(pid: string): string {
    return `v1/del/${encodeURIComponent(pid)}`
}

export function utf8Bytes(text: string): number {
    return new TextEncoder().encode(text).length
}

export interface KeepHeader {
    v: 1
    counter: number
}

/** Why a point was taken. An unknown kind later reads as a generic label. */
export type PointKind = 'firstChange' | 'quiet' | 'manual' | 'beforeRestore' | 'beforeImport'

export type PointRow = {
    k: 'pt'
    pid: string
    n: number
    kind: string
    at: number
    bytes: number
}

export type MarkerRow = {
    k: 'del'
    pid: string
    deletedAt: number
    bytes: number
    restoredAt?: number
}

/** A row this build does not know: carried through every write verbatim. */
export interface ForeignRow {
    [key: string]: unknown
}

export type IndexRow = PointRow | MarkerRow | ForeignRow

export interface KeepIndex {
    v: 1
    rows: IndexRow[]
}

export interface PointValue {
    v: 1
    name: string
    slot: botPreset
}

export interface MarkerValue {
    v: 1
    preset: botPreset
}

function isRecord(value: unknown): boolean {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseJson(raw: string): unknown {
    try {
        return JSON.parse(raw)
    } catch {
        return undefined
    }
}

export function isPointRow(row: IndexRow): row is PointRow {
    const r: ForeignRow = row
    return (
        r.k === 'pt' &&
        typeof r.pid === 'string' &&
        r.pid !== '' &&
        Number.isInteger(r.n) &&
        typeof r.kind === 'string' &&
        typeof r.at === 'number' &&
        typeof r.bytes === 'number'
    )
}

export function isMarkerRow(row: IndexRow): row is MarkerRow {
    const r: ForeignRow = row
    return (
        r.k === 'del' &&
        typeof r.pid === 'string' &&
        r.pid !== '' &&
        typeof r.deletedAt === 'number' &&
        typeof r.bytes === 'number' &&
        (r.restoredAt === undefined || typeof r.restoredAt === 'number')
    )
}

/** An absent header is an empty store; anything this build cannot read is null. */
export function parseHeader(raw: string | undefined): KeepHeader | null {
    if (raw === undefined) {
        return { v: 1, counter: 0 }
    }
    const parsed = parseJson(raw)
    if (!isRecord(parsed)) {
        return null
    }
    const record = parsed as { v?: unknown; counter?: unknown }
    if (record.v !== 1 || typeof record.counter !== 'number' || !Number.isInteger(record.counter) || record.counter < 0) {
        return null
    }
    return { v: 1, counter: record.counter }
}

/** Known and unknown rows alike are kept as their original parsed objects. */
export function parseIndex(raw: string | undefined): KeepIndex | null {
    if (raw === undefined) {
        return { v: 1, rows: [] }
    }
    const parsed = parseJson(raw)
    if (!isRecord(parsed)) {
        return null
    }
    const record = parsed as { v?: unknown; rows?: unknown }
    if (record.v !== 1 || !Array.isArray(record.rows)) {
        return null
    }
    const rows: IndexRow[] = []
    for (const row of record.rows as unknown[]) {
        if (!isRecord(row)) {
            return null
        }
        rows.push(row as ForeignRow)
    }
    return { v: 1, rows }
}

export function parsePointValue(raw: string | undefined): { name: string; slot: botPreset } | null {
    if (raw === undefined) {
        return null
    }
    const parsed = parseJson(raw)
    if (!isRecord(parsed)) {
        return null
    }
    const record = parsed as { v?: unknown; name?: unknown; slot?: unknown }
    if (record.v !== 1 || typeof record.name !== 'string' || !isRecord(record.slot)) {
        return null
    }
    return { name: record.name, slot: record.slot as botPreset }
}

export function parseMarkerValue(raw: string | undefined): { preset: botPreset } | null {
    if (raw === undefined) {
        return null
    }
    const parsed = parseJson(raw)
    if (!isRecord(parsed)) {
        return null
    }
    const record = parsed as { v?: unknown; preset?: unknown }
    if (record.v !== 1 || !isRecord(record.preset)) {
        return null
    }
    return { preset: record.preset as botPreset }
}

export function serializeHeader(hdr: KeepHeader): string {
    return JSON.stringify({ v: 1, counter: hdr.counter })
}

export function serializeIndex(idx: KeepIndex): string {
    return JSON.stringify({ v: 1, rows: idx.rows })
}

export function serializePointValue(name: string, slot: botPreset): string {
    return JSON.stringify({ v: 1, name, slot })
}

export function serializeMarkerValue(preset: botPreset): string {
    return JSON.stringify({ v: 1, preset })
}
