import type { botPreset } from 'src/ts/storage/database.svelte'
import { sameJsonValue } from 'src/ts/storage/store2/codec/normalize'
import { snapshotPreset } from './fieldClass'
import {
    DAY_MS,
    HEADER_KEY,
    INDEX_KEY,
    PER_PRESET_CAP,
    POINT_BYTE_CAP,
    TOTAL_CAP,
    TRASH_RETENTION_MS,
    isMarkerRow,
    isPointRow,
    markerKey,
    parseHeader,
    parseIndex,
    parseMarkerValue,
    parsePointValue,
    pointKey,
    serializeMarkerValue,
    serializePointValue,
    utf8Bytes,
    type IndexRow,
    type KeepHeader,
    type KeepIndex,
    type MarkerRow,
    type PointRow,
} from './layout'

/**
 * Pure planners over the header and index plus the values named in the same
 * transaction. No I/O and no clock: the caller passes `now`. A planner never
 * touches a caller object; snapshots arrive as finished value strings.
 */

export interface KeepState {
    hdr: KeepHeader
    idx: KeepIndex
}

export interface Plan<T> {
    hdr?: KeepHeader
    idx?: KeepIndex
    puts: [string, string][]
    deletes: string[]
    result: T
}

export interface Unreadable {
    ok: false
    reason: 'unreadable'
}

export const UNREADABLE: Unreadable = { ok: false, reason: 'unreadable' }

/** The header and index as read; null when either is not a version 1 value this build can read. */
export function loadState(values: ReadonlyMap<string, string | undefined>): KeepState | null {
    const hdr = parseHeader(values.get(HEADER_KEY))
    const idx = parseIndex(values.get(INDEX_KEY))
    return hdr && idx ? { hdr, idx } : null
}

export interface CaptureEntry {
    pid: string
    kind: string
    name: string
    slot: botPreset
    /** In memory only: the entry is dropped when the newest point of its preset already holds the same name and slot. */
    skipIfSame?: true
}

export interface PreparedPoint {
    pid: string
    kind: string
    value: string
    bytes: number
    skipIfSame?: true
}

export interface PreparedMarker {
    value: string
    bytes: number
}

/**
 * Clones, blanks and serializes entries. Runs synchronously at store-op entry,
 * so later mutation of a caller object cannot reach a stored value. Only the
 * first TOTAL_CAP entries are kept.
 */
export function preparePoints(entries: readonly CaptureEntry[]): PreparedPoint[] {
    return entries.slice(0, TOTAL_CAP).map((entry) => {
        const value = serializePointValue(entry.name, snapshotPreset(entry.slot))
        const point: PreparedPoint = { pid: entry.pid, kind: entry.kind, value, bytes: utf8Bytes(value) }
        if (entry.skipIfSame) {
            point.skipIfSame = true
        }
        return point
    })
}

/** The newest point row of a preset: the highest `n`. */
function newestRowOf(rows: readonly IndexRow[], pid: string): PointRow | null {
    let newest: PointRow | null = null
    for (const row of rows) {
        if (isPointRow(row) && row.pid === pid && (newest === null || row.n > newest.n)) {
            newest = row
        }
    }
    return newest
}

/**
 * The keys of the stored newest points a `skipIfSame` capture must compare against: one per such entry whose newest
 * stored row has the same byte length as the prepared value (a different length can never be the same content).
 */
export function followKeys(state: KeepState, prepared: readonly PreparedPoint[]): string[] {
    const keys = new Set<string>()
    for (const point of prepared) {
        if (!point.skipIfSame) {
            continue
        }
        const newest = newestRowOf(state.idx.rows, point.pid)
        if (newest !== null && newest.bytes === point.bytes) {
            keys.add(pointKey(point.pid, newest.n))
        }
    }
    return [...keys]
}

/** Whether a stored point value holds the same name and slot as a prepared one; any doubt is false. */
function sameStoredPoint(stored: string | undefined, point: PreparedPoint): boolean {
    if (stored === undefined) {
        return false
    }
    if (stored === point.value) {
        return true
    }
    const left = parsePointValue(stored)
    const right = parsePointValue(point.value)
    return left !== null && right !== null && sameJsonValue({ name: left.name, slot: left.slot }, { name: right.name, slot: right.slot })
}

export function prepareMarker(preset: botPreset): PreparedMarker {
    const value = serializeMarkerValue(snapshotPreset(preset))
    return { value, bytes: utf8Bytes(value) }
}

function pairKey(pid: string, n: number): string {
    return `${n}\u0000${pid}`
}

export interface CaptureOpts {
    now: number
    liveIds: ReadonlySet<string>
    /** Points that no eviction may remove, such as the ones a restore is about to read. */
    protect: readonly { pid: string; n: number }[]
}

export interface CaptureResult {
    ok: true
    written: { pid: string; n: number }[]
}

/**
 * `newestValue` serves the stored value of a point key for a `skipIfSame` entry (the keys `followKeys` named); without it
 * such an entry has nothing to compare against stored points and is written.
 */
export function planCapture(
    state: KeepState,
    prepared: readonly PreparedPoint[],
    opts: CaptureOpts,
    newestValue?: (key: string) => string | undefined,
): Plan<CaptureResult> {
    if (prepared.length === 0) {
        return { puts: [], deletes: [], result: { ok: true, written: [] } }
    }
    let counter = state.hdr.counter
    let rows: IndexRow[] = [...state.idx.rows]
    const puts: [string, string][] = []
    const deletes: string[] = []
    const written: { pid: string; n: number }[] = []
    const immune = new Set<string>(opts.protect.map((p) => pairKey(p.pid, p.n)))
    const batchValues = new Map<string, string>()
    for (const point of prepared) {
        if (point.skipIfSame) {
            const newest = newestRowOf(rows, point.pid)
            if (newest !== null) {
                const key = pointKey(newest.pid, newest.n)
                const stored = batchValues.get(key) ?? (newest.bytes === point.bytes ? newestValue?.(key) : undefined)
                if (sameStoredPoint(stored, point)) {
                    continue
                }
            }
        }
        const n = ++counter
        batchValues.set(pointKey(point.pid, n), point.value)
        rows.push({ k: 'pt', pid: point.pid, n, kind: point.kind, at: opts.now, bytes: point.bytes })
        puts.push([pointKey(point.pid, n), point.value])
        written.push({ pid: point.pid, n })
        immune.add(pairKey(point.pid, n))
    }
    if (written.length === 0) {
        return { puts: [], deletes: [], result: { ok: true, written } }
    }

    const evicted = new Set<string>()
    const evict = (row: PointRow): void => {
        evicted.add(pairKey(row.pid, row.n))
        deletes.push(pointKey(row.pid, row.n))
    }
    const livePoints = (): PointRow[] =>
        rows.filter(isPointRow).filter((row) => !evicted.has(pairKey(row.pid, row.n)))
    const oldestFirst = (a: PointRow, b: PointRow): number => a.n - b.n

    for (const pid of new Set(prepared.map((p) => p.pid))) {
        const own = livePoints().filter((row) => row.pid === pid).sort(oldestFirst)
        let excess = own.length - PER_PRESET_CAP
        for (const row of own) {
            if (excess <= 0) {
                break
            }
            if (!immune.has(pairKey(row.pid, row.n))) {
                evict(row)
                excess--
            }
        }
    }

    const current = livePoints()
    let total = current.length
    let bytes = current.reduce((sum, row) => sum + row.bytes, 0)
    const candidates = current.filter((row) => !immune.has(pairKey(row.pid, row.n))).sort(oldestFirst)
    const ordered = [
        ...candidates.filter((row) => !opts.liveIds.has(row.pid)),
        ...candidates.filter((row) => opts.liveIds.has(row.pid)),
    ]
    for (const row of ordered) {
        if (total <= TOTAL_CAP && bytes <= POINT_BYTE_CAP) {
            break
        }
        evict(row)
        total--
        bytes -= row.bytes
    }

    rows = rows.filter((row) => !(isPointRow(row) && evicted.has(pairKey(row.pid, row.n))))
    return {
        hdr: { v: 1, counter },
        idx: { v: 1, rows },
        puts,
        deletes,
        result: { ok: true, written },
    }
}

export interface TrashOpts {
    pid: string
    prepared: PreparedMarker
    now: number
}

export function planTrash(
    state: KeepState,
    existingValueRaw: string | undefined,
    opts: TrashOpts,
): Plan<{ ok: true } | { ok: false; reason: 'noId' | 'unreadable' }> {
    if (typeof opts.pid !== 'string' || opts.pid === '') {
        return { puts: [], deletes: [], result: { ok: false, reason: 'noId' } }
    }
    if (existingValueRaw !== undefined && parseMarkerValue(existingValueRaw) === null) {
        return { puts: [], deletes: [], result: UNREADABLE }
    }
    const rows = state.idx.rows.filter((row) => !(isMarkerRow(row) && row.pid === opts.pid))
    rows.push({ k: 'del', pid: opts.pid, deletedAt: opts.now, bytes: opts.prepared.bytes })
    return {
        idx: { v: 1, rows },
        puts: [[markerKey(opts.pid), opts.prepared.value]],
        deletes: [],
        result: { ok: true },
    }
}

export function planStampRestore(
    state: KeepState,
    markerValueRaw: string | undefined,
    opts: { pid: string; now: number },
): Plan<{ ok: true; preset: botPreset } | { ok: false; reason: 'gone' }> {
    const value = parseMarkerValue(markerValueRaw)
    const index = state.idx.rows.findIndex((row) => isMarkerRow(row) && row.pid === opts.pid)
    if (index < 0 || value === null) {
        return { puts: [], deletes: [], result: { ok: false, reason: 'gone' } }
    }
    const rows = [...state.idx.rows]
    rows[index] = { ...(rows[index] as MarkerRow), restoredAt: opts.now }
    return { idx: { v: 1, rows }, puts: [], deletes: [], result: { ok: true, preset: value.preset } }
}

/** Removes a marker row and value, and optionally the points of the same preset. */
function dropPid(rows: IndexRow[], pid: string, withPoints: boolean, deletes: string[]): IndexRow[] {
    deletes.push(markerKey(pid))
    return rows.filter((row) => {
        if (isMarkerRow(row) && row.pid === pid) {
            return false
        }
        if (withPoints && isPointRow(row) && row.pid === pid) {
            deletes.push(pointKey(row.pid, row.n))
            return false
        }
        return true
    })
}

export interface RemovedResult {
    ok: true
    removed: string[]
}

/** A preset whose id is still in `liveIds` is never touched. */
export function planDeleteMarkers(
    state: KeepState,
    opts: { pids: readonly string[]; liveIds: ReadonlySet<string> },
): Plan<RemovedResult> {
    let rows = state.idx.rows
    const deletes: string[] = []
    const removed: string[] = []
    for (const pid of new Set(opts.pids)) {
        if (opts.liveIds.has(pid) || !rows.some((row) => isMarkerRow(row) && row.pid === pid)) {
            continue
        }
        rows = dropPid(rows, pid, true, deletes)
        removed.push(pid)
    }
    if (removed.length === 0) {
        return { puts: [], deletes: [], result: { ok: true, removed } }
    }
    return { idx: { v: 1, rows }, puts: [], deletes, result: { ok: true, removed } }
}

/**
 * Removes markers whose newest of deletion and restore stamp is at least the
 * retention old. A backward clock gives a negative age, which never expires.
 * The points of a preset still in `liveIds` stay.
 */
export function planPurge(state: KeepState, opts: { now: number; liveIds: ReadonlySet<string> }): Plan<RemovedResult> {
    let rows = state.idx.rows
    const deletes: string[] = []
    const removed: string[] = []
    for (const row of state.idx.rows) {
        if (!isMarkerRow(row)) {
            continue
        }
        const age = opts.now - Math.max(row.deletedAt, row.restoredAt ?? -Infinity)
        if (age >= TRASH_RETENTION_MS) {
            rows = dropPid(rows, row.pid, !opts.liveIds.has(row.pid), deletes)
            removed.push(row.pid)
        }
    }
    if (removed.length === 0) {
        return { puts: [], deletes: [], result: { ok: true, removed } }
    }
    return { idx: { v: 1, rows }, puts: [], deletes, result: { ok: true, removed } }
}

export function planDeletePoint(state: KeepState, opts: { pid: string; n: number }): Plan<{ ok: true; removed: boolean }> {
    const index = state.idx.rows.findIndex((row) => isPointRow(row) && row.pid === opts.pid && row.n === opts.n)
    if (index < 0) {
        return { puts: [], deletes: [], result: { ok: true, removed: false } }
    }
    const rows = state.idx.rows.filter((_, at) => at !== index)
    return { idx: { v: 1, rows }, puts: [], deletes: [pointKey(opts.pid, opts.n)], result: { ok: true, removed: true } }
}

/** Marker rows whose preset id is not live, in index order. */
export function listedMarkers(rows: readonly IndexRow[], liveIds: ReadonlySet<string>): MarkerRow[] {
    return rows.filter(isMarkerRow).filter((row) => !liveIds.has(row.pid))
}

/** The points of one preset, newest `n` first. */
export function pointsOf(rows: readonly IndexRow[], pid: string): PointRow[] {
    return rows.filter(isPointRow).filter((row) => row.pid === pid).sort((a, b) => b.n - a.n)
}

export function deletedDaysAgo(now: number, deletedAt: number): number {
    return Math.max(0, Math.floor((now - deletedAt) / DAY_MS))
}

/** The ids of the live presets; null when `botPresets` is not an array (nothing may be judged absent). */
export function liveIdSet(botPresets: unknown): Set<string> | null {
    if (!Array.isArray(botPresets)) {
        return null
    }
    const ids = new Set<string>()
    for (const preset of botPresets as unknown[]) {
        const id = typeof preset === 'object' && preset !== null ? (preset as { id?: unknown }).id : undefined
        if (typeof id === 'string' && id !== '') {
            ids.add(id)
        }
    }
    return ids
}
