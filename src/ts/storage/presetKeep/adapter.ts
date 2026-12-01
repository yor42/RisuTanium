import type { botPreset } from 'src/ts/storage/database.svelte'
import {
    UNREADABLE,
    followKeys,
    loadState,
    planCapture,
    planDeleteMarkers,
    planDeletePoint,
    planPurge,
    planStampRestore,
    planTrash,
    prepareMarker,
    preparePoints,
    type CaptureEntry,
    type CaptureResult,
    type KeepState,
    type Plan,
    type RemovedResult,
    type Unreadable,
} from './core'
import {
    HEADER_KEY,
    INDEX_KEY,
    markerKey,
    parseMarkerValue,
    parsePointValue,
    pointKey,
    serializeHeader,
    serializeIndex,
    type IndexRow,
} from './layout'

/** What a backend applies: puts and deletes land together or not at all. */
export interface BackendPlan<T> {
    puts: [string, string][]
    deletes: string[]
    result: T
}

/** `strict` asks the backend to flush the transaction to disk before it completes. */
export interface RunOpts {
    durability?: 'strict'
}

export interface KeepBackend {
    /**
     * One read-write transaction: `readKeys` are read, then `plan` runs
     * synchronously on them and its writes are applied in the same
     * transaction. A throwing planner aborts and nothing is written.
     * `follow` names more keys to read, from the values of the first reads, in the same transaction and before `plan`;
     * a throw there aborts exactly like a throwing planner.
     */
    run<T>(
        readKeys: readonly string[],
        plan: (values: Map<string, string | undefined>) => BackendPlan<T>,
        opts?: RunOpts,
        follow?: (values: ReadonlyMap<string, string | undefined>) => readonly string[],
    ): Promise<T>
    /** A plain read outside any write transaction. */
    read(keys: readonly string[]): Promise<Map<string, string | undefined>>
}

function toBackendPlan<T>(plan: Plan<T>): BackendPlan<T> {
    const puts = [...plan.puts]
    if (plan.hdr) {
        puts.push([HEADER_KEY, serializeHeader(plan.hdr)])
    }
    if (plan.idx) {
        puts.push([INDEX_KEY, serializeIndex(plan.idx)])
    }
    return { puts, deletes: plan.deletes, result: plan.result }
}

/** A store whose header or index this build cannot read is refused for writes, untouched. */
function withState<T>(
    values: ReadonlyMap<string, string | undefined>,
    planner: (state: KeepState) => Plan<T>,
): BackendPlan<T | Unreadable> {
    const state = loadState(values)
    if (state === null) {
        return { puts: [], deletes: [], result: UNREADABLE }
    }
    return toBackendPlan(planner(state))
}

const STATE_KEYS = [HEADER_KEY, INDEX_KEY] as const

export type IndexReadResult = { ok: true; rows: IndexRow[] } | Unreadable

/** What a marker read found: the stored names, and the ids whose stored value this build cannot read. */
export interface MarkerHeads {
    names: Map<string, string>
    unreadable: Set<string>
}

export interface PresetKeepStore {
    capture(
        entries: readonly CaptureEntry[],
        opts: {
            now: number
            liveIds: ReadonlySet<string>
            protect: readonly { pid: string; n: number }[]
            /** Flush the transaction to disk before it completes; a restore and an import commit before they overwrite. */
            strict?: boolean
        },
    ): Promise<CaptureResult | Unreadable>
    trash(opts: {
        pid: string
        preset: botPreset
        now: number
    }): Promise<{ ok: true } | { ok: false; reason: 'noId' | 'unreadable' }>
    stampRestore(opts: {
        pid: string
        now: number
    }): Promise<{ ok: true; preset: botPreset } | { ok: false; reason: 'gone' | 'unreadable' }>
    deleteMarkers(opts: { pids: readonly string[]; liveIds: ReadonlySet<string> }): Promise<RemovedResult | Unreadable>
    purge(opts: { now: number; liveIds: ReadonlySet<string> }): Promise<RemovedResult | Unreadable>
    deletePoint(opts: { pid: string; n: number }): Promise<{ ok: true; removed: boolean } | Unreadable>
    readPoint(pid: string, n: number): Promise<{ name: string; slot: botPreset } | null>
    readIndex(): Promise<IndexReadResult>
    /**
     * The names of the given deleted presets, in one read. A value that is present but not a version 1 marker is
     * `unreadable`; an absent value or a non-string name is in neither set. Writes nothing.
     */
    readMarkerNames(pids: readonly string[]): Promise<MarkerHeads>
}

/**
 * Every write op is one transaction. Snapshots are cloned, blanked and
 * serialized here, synchronously, before the backend is touched.
 */
export function createPresetKeepStore(backend: KeepBackend): PresetKeepStore {
    return {
        // Async so a clone, blank or stringify failure rejects instead of throwing at the
        // call site; the body still runs synchronously up to the backend call, so the
        // snapshot is taken at entry.
        async capture(entries, opts) {
            const prepared = preparePoints(entries)
            const follow = prepared.some((point) => point.skipIfSame)
                ? (values: ReadonlyMap<string, string | undefined>): string[] => {
                    const state = loadState(values)
                    return state === null ? [] : followKeys(state, prepared)
                }
                : undefined
            return backend.run(
                STATE_KEYS,
                (values) => withState(values, (state) => planCapture(state, prepared, opts, (key) => values.get(key))),
                opts.strict ? { durability: 'strict' } : undefined,
                follow,
            )
        },
        // A delete is acknowledged only after the marker is flushed, so it runs strict.
        async trash(opts) {
            const prepared = prepareMarker(opts.preset)
            return backend.run(
                [...STATE_KEYS, markerKey(opts.pid)],
                (values) =>
                    withState(values, (state) =>
                        planTrash(state, values.get(markerKey(opts.pid)), { pid: opts.pid, prepared, now: opts.now }),
                    ),
                { durability: 'strict' },
            )
        },
        // Async so a pid that cannot be keyed rejects instead of throwing at the call site.
        async stampRestore(opts) {
            return backend.run([...STATE_KEYS, markerKey(opts.pid)], (values) =>
                withState(values, (state) => planStampRestore(state, values.get(markerKey(opts.pid)), opts)),
            )
        },
        deleteMarkers(opts) {
            return backend.run(STATE_KEYS, (values) => withState(values, (state) => planDeleteMarkers(state, opts)))
        },
        purge(opts) {
            return backend.run(STATE_KEYS, (values) => withState(values, (state) => planPurge(state, opts)))
        },
        deletePoint(opts) {
            return backend.run(STATE_KEYS, (values) => withState(values, (state) => planDeletePoint(state, opts)))
        },
        async readPoint(pid, n) {
            const key = pointKey(pid, n)
            const values = await backend.read([key])
            return parsePointValue(values.get(key))
        },
        async readIndex() {
            const state = loadState(await backend.read(STATE_KEYS))
            return state === null ? UNREADABLE : { ok: true, rows: state.idx.rows }
        },
        async readMarkerNames(pids) {
            const heads: MarkerHeads = { names: new Map(), unreadable: new Set() }
            if (pids.length === 0) {
                return heads
            }
            const keys = pids.map(markerKey)
            const values = await backend.read(keys)
            pids.forEach((pid, at) => {
                const raw = values.get(keys[at])
                if (raw === undefined) {
                    return
                }
                const parsed = parseMarkerValue(raw)
                if (parsed === null) {
                    heads.unreadable.add(pid)
                } else if (typeof parsed.preset.name === 'string') {
                    heads.names.set(pid, parsed.preset.name)
                }
            })
            return heads
        },
    }
}
