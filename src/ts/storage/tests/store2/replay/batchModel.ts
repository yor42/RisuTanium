/**
 * The disk model of the native batched unit write (`put_store2_units_b64`), for the store2 replay.
 *
 * The model is an interpreter of the shared step vocabulary of `store2PutBatchCases.json` (`stepTraces`): every durability
 * effect is the effect of a step, applied by the step's `op` and `path` alone.
 *  - `is_file` reads; `create_synced` makes a temp whose data a file fsync covered; `rename` gives the temp its final name
 *    in the page cache only; `sync_dir` makes durable the entries of that directory (renames into it and the creation of
 *    its child directories); `remove` deletes a temp.
 *  - a rename never covers data and a `sync_dir` never covers data (the fixture's coverage semantics).
 * Which steps a call issues, in which order, is decided by `mode` (`perFile`: one directory sync per unit, today's
 * routine; `step2`: one directory sync per distinct directory after the loop). `batchModel.test.ts` asserts that the
 * recorded steps and outcomes of every fixture entry equal the fixture's, and the Rust tests assert the same entries
 * against the shipped routines, so the modelled sync points are the shipped ones for every fixture entry (a branch
 * without an entry is not pinned).
 *
 * `restart(drop)` is a power loss: every name no sync_dir covered and every data no fsync covered is dropped, as a seeded
 * subset (or all of them without a seed). A dropped name leaves the temp; dropped data leaves a zero-length or half-length
 * file. A directory created by the batch whose entry in its parent was never synced takes its whole content with it.
 * Boot then sweeps `risu-write-*.tmp`, as the native `app_fs` does.
 *
 * Deliberately broken variants for the harness-sensitivity diagnostic live on `config`: `replyEarly` answers before the
 * directory syncs (they stay queued until `flushDeferred`), `fsyncData: false` renames temps whose data no fsync covered,
 * `sweep: false` skips the boot sweep.
 */
import type { UnitBatchEntry, UnitBatchOutcome } from 'src/ts/storage/store/contract'

export type BatchMode = 'perFile' | 'step2'
export type BatchOp = 'is_file' | 'create_synced' | 'rename' | 'sync_dir' | 'remove'

export interface BatchStep {
    op: BatchOp
    path: string
}

/** One entry of `stepTraces` in `store2PutBatchCases.json`. */
export interface TraceEntry {
    name: string
    mode: BatchMode
    units: string[]
    existing?: string[]
    freshStore2?: boolean
    fault?: BatchFault
    outcomes: Array<{ k: string, flushed?: boolean }>
    steps: BatchStep[]
}

const BATCH_OPS: readonly string[] = ['is_file', 'create_synced', 'rename', 'sync_dir', 'remove']

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isStringArray(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((each) => typeof each === 'string')
}

export function isTraceEntry(value: unknown): value is TraceEntry {
    if (!isRecord(value)) {
        return false
    }
    if (typeof value.name !== 'string' || (value.mode !== 'perFile' && value.mode !== 'step2') || !isStringArray(value.units)) {
        return false
    }
    if (value.existing !== undefined && !isStringArray(value.existing)) {
        return false
    }
    if (value.freshStore2 !== undefined && typeof value.freshStore2 !== 'boolean') {
        return false
    }
    if (value.fault !== undefined) {
        const fault = value.fault
        if (!isRecord(fault) || typeof fault.nth !== 'number'
            || (fault.step !== 'create_synced' && fault.step !== 'rename' && fault.step !== 'sync_dir')) {
            return false
        }
    }
    if (!Array.isArray(value.outcomes) || !value.outcomes.every((each) => isRecord(each) && typeof each.k === 'string')) {
        return false
    }
    return Array.isArray(value.steps)
        && value.steps.every((each) => isRecord(each) && typeof each.op === 'string' && BATCH_OPS.includes(each.op) && typeof each.path === 'string')
}

/** The fixture's `stepTraces.entries`, checked at the JSON boundary: a malformed entry throws by name. */
export function traceEntriesOf(raw: readonly unknown[]): TraceEntry[] {
    return raw.map((entry, index) => {
        if (!isTraceEntry(entry)) {
            throw new Error(`stepTraces entry ${index} (${isRecord(entry) ? String(entry.name) : 'not an object'}) does not have the entry shape.`)
        }
        return entry
    })
}

/** The nth occurrence of `step` fails. */
export interface BatchFault {
    step: 'create_synced' | 'rename' | 'sync_dir'
    nth: number
}

/** A boundary of a batch: just before step `index` applies, or (`step` null) just before the reply. A throw from the hook is the page's death. */
export interface BatchBoundary {
    index: number
    step: BatchStep | null
}

export interface BatchConfig {
    mode: BatchMode
    fault: BatchFault | null
    onBoundary: ((boundary: BatchBoundary) => Promise<void> | void) | null
    /** Reply before the directory syncs; they run at `flushDeferred`. A broken model, never the native routine. */
    replyEarly: boolean
    /** False: a temp's data is not covered by a file fsync. A broken model. */
    fsyncData: boolean
    /** False: boot does not sweep temps. A broken model. */
    sweep: boolean
    /** True: a directory sync makes durable the entries of every directory, not only its own. A broken model. */
    syncDirCoversAll: boolean
}

/** The visible files of the store the disk model writes into. */
export interface BatchVolume {
    has(path: string): boolean
    set(path: string, bytes: Uint8Array): void
    get(path: string): Uint8Array | undefined
    delete(path: string): void
    /** Whether any file lives under the directory. */
    anyUnder(dir: string): boolean
    /** Removes every file under the directory. */
    removeUnder(dir: string): string[]
}

export interface BatchDisk {
    readonly config: BatchConfig
    write(units: readonly UnitBatchEntry[]): Promise<UnitBatchOutcome[]>
    /** The steps of the most recent call, temps as `<dir>/<tmp>`. */
    lastTrace(): BatchStep[]
    /** Every call's steps, in order. */
    traces(): BatchStep[][]
    /** Temp files on disk, sorted. */
    temps(): string[]
    /** Final names whose name or data is not yet durable, sorted. */
    pending(): string[]
    /** Runs the directory syncs a `replyEarly` call left queued. */
    flushDeferred(): void
    /** A removal of the file by the store (GC) ends its volatile state. */
    forget(path: string): void
    /** Power loss (`drop`) or a kill, then boot. Returns the final names dropped, sorted. */
    restart(drop: boolean, seed?: number): string[]
    /** Boot's sweep of temps. */
    sweepTemps(): void
}

interface Entry {
    temp: string
    dir: string
    nameDurable: boolean
    dataDurable: boolean
}

interface TempFile {
    data: Uint8Array
    dataDurable: boolean
}

export function dirOf(path: string): string {
    return path.slice(0, path.lastIndexOf('/'))
}

/** The directory holding `dir`; the data root is ".". */
export function parentOf(dir: string): string {
    return dir.includes('/') ? dirOf(dir) : '.'
}

function ancestorsOf(dir: string): string[] {
    const parts = dir.split('/')
    return parts.map((_, i) => parts.slice(0, i + 1).join('/'))
}

function seededCoin(seed: number | undefined): () => boolean {
    if (seed === undefined) {
        return () => true
    }
    let state = seed >>> 0
    return () => {
        state = (state + 0x6D2B79F5) >>> 0
        let t = state
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return (((t ^ (t >>> 14)) >>> 0) & 1) === 1
    }
}

export function createBatchDisk(volume: BatchVolume, initial: Partial<BatchConfig> = {}): BatchDisk {
    const config: BatchConfig = {
        mode: 'perFile', fault: null, onBoundary: null, replyEarly: false, fsyncData: true, sweep: true, syncDirCoversAll: false, ...initial,
    }
    const entries = new Map<string, Entry>()
    const temps = new Map<string, TempFile>()
    // Directories this model created, with whether their entry in the parent is durable.
    const madeDirs = new Map<string, { nameDurable: boolean }>()
    const deferred: string[] = []
    const all: BatchStep[][] = []
    let tempSeq = 0

    function dirExists(dir: string): boolean {
        return madeDirs.has(dir) || volume.anyUnder(dir)
    }

    function applySyncDir(dir: string): void {
        for (const entry of entries.values()) {
            if (entry.dir === dir || config.syncDirCoversAll) {
                entry.nameDurable = true
            }
        }
        for (const [made, state] of madeDirs) {
            if (parentOf(made) === dir) {
                state.nameDurable = true
            }
        }
    }

    function torn(data: Uint8Array, coin: () => boolean): Uint8Array {
        return coin() ? new Uint8Array(0) : data.slice(0, data.length >> 1)
    }

    async function write(units: readonly UnitBatchEntry[]): Promise<UnitBatchOutcome[]> {
        const trace: BatchStep[] = []
        all.push(trace)
        const counts: Record<BatchOp, number> = { is_file: 0, create_synced: 0, rename: 0, sync_dir: 0, remove: 0 }
        const outcomes: UnitBatchOutcome[] = units.map(() => ({ k: 'skipped' }))
        const flushed: boolean[] = units.map(() => true)

        /** Records the step after its boundary; false when the step is the configured fault. */
        async function step(op: BatchOp, path: string): Promise<boolean> {
            const next: BatchStep = { op, path }
            await config.onBoundary?.({ index: trace.length, step: next })
            trace.push(next)
            counts[op]++
            const fault = config.fault
            return !(fault !== null && fault.step === op && fault.nth === counts[op])
        }

        async function syncDir(dir: string): Promise<boolean> {
            if (config.replyEarly) {
                deferred.push(dir)
                return true
            }
            if (!await step('sync_dir', dir)) {
                return false
            }
            applySyncDir(dir)
            return true
        }

        async function dropTemp(temp: string): Promise<void> {
            await step('remove', `${dirOf(temp)}/<tmp>`)
            temps.delete(temp)
        }

        const created: string[] = []
        const renamedDirs: string[] = []
        const renamedIn = new Map<string, number[]>()
        for (let i = 0; i < units.length; i++) {
            const key = units[i].key
            const dir = dirOf(key)
            await step('is_file', key)
            if (volume.has(key)) {
                outcomes[i] = { k: 'exists' }
                break
            }
            const createdHere: string[] = []
            for (const each of ancestorsOf(dir)) {
                if (!dirExists(each)) {
                    madeDirs.set(each, { nameDurable: false })
                    createdHere.push(each)
                }
            }
            const temp = `${dir}/risu-write-${(tempSeq++).toString(16).padStart(16, '0')}.tmp`
            const tempOk = await step('create_synced', `${dir}/<tmp>`)
            if (!tempOk) {
                temps.set(temp, { data: new Uint8Array(0), dataDurable: false })
                await dropTemp(temp)
                outcomes[i] = { k: 'error', message: 'injected create_synced failure' }
                created.push(...createdHere)
                break
            }
            temps.set(temp, { data: units[i].bytes.slice(), dataDurable: config.fsyncData })
            const renameOk = await step('rename', key)
            if (!renameOk) {
                await dropTemp(temp)
                outcomes[i] = { k: 'error', message: 'injected rename failure' }
                created.push(...createdHere)
                break
            }
            const file = temps.get(temp) as TempFile
            temps.delete(temp)
            volume.set(key, file.data)
            entries.set(key, { temp, dir, nameDurable: false, dataDurable: file.dataDurable })
            outcomes[i] = { k: 'ok', flushed: true }
            if (config.mode === 'perFile') {
                // Every owed sync is attempted, as the native routine does: a failed directory sync does not skip the parents.
                let ok = await syncDir(dir)
                for (const made of createdHere) {
                    if (!await syncDir(parentOf(made))) {
                        ok = false
                    }
                }
                if (!ok) {
                    flushed[i] = false
                    break
                }
            } else {
                created.push(...createdHere)
                if (!renamedIn.has(dir)) {
                    renamedDirs.push(dir)
                    renamedIn.set(dir, [])
                }
                renamedIn.get(dir)?.push(i)
            }
        }

        // Nothing renamed means no name to make durable: the native routine runs no sync then.
        if (config.mode === 'step2' && renamedDirs.length > 0) {
            for (const dir of renamedDirs) {
                if (!await syncDir(dir)) {
                    for (const index of renamedIn.get(dir) ?? []) {
                        flushed[index] = false
                    }
                }
            }
            for (const made of created) {
                if (!await syncDir(parentOf(made))) {
                    for (let i = 0; i < units.length; i++) {
                        if (outcomes[i].k === 'ok' && units[i].key.startsWith(`${made}/`)) {
                            flushed[i] = false
                        }
                    }
                }
            }
        }

        await config.onBoundary?.({ index: trace.length, step: null })
        return outcomes.map((outcome, i) => (outcome.k === 'ok' ? { k: 'ok', flushed: flushed[i] } : outcome))
    }

    function sweepTemps(): void {
        temps.clear()
    }

    return {
        config,
        write,
        lastTrace: () => (all.at(-1) ?? []).map((each) => ({ ...each })),
        traces: () => all.map((trace) => trace.map((each) => ({ ...each }))),
        temps: () => [...temps.keys()].sort(),
        pending: () => [...entries].filter(([, entry]) => !entry.nameDurable || !entry.dataDurable).map(([key]) => key).sort(),
        flushDeferred() {
            const queue = deferred.splice(0)
            for (const dir of queue) {
                applySyncDir(dir)
            }
        },
        forget(path) {
            entries.delete(path)
        },
        sweepTemps,
        restart(drop, seed) {
            const dropped: string[] = []
            deferred.length = 0
            if (drop) {
                const coin = seededCoin(seed)
                // A directory whose entry in its parent was never synced takes its content with it.
                for (const [dir, state] of [...madeDirs]) {
                    if (!state.nameDurable && coin()) {
                        for (const key of volume.removeUnder(dir)) {
                            if (entries.delete(key)) {
                                dropped.push(key)
                            }
                        }
                        for (const temp of [...temps.keys()]) {
                            if (temp.startsWith(`${dir}/`)) {
                                temps.delete(temp)
                            }
                        }
                        madeDirs.delete(dir)
                    }
                }
                for (const [key, entry] of [...entries]) {
                    const data = volume.get(key)
                    if (data === undefined) {
                        continue
                    }
                    const keepName = entry.nameDurable || !coin()
                    if (!keepName) {
                        volume.delete(key)
                        temps.set(entry.temp, { data: entry.dataDurable ? data : torn(data, coin), dataDurable: true })
                        dropped.push(key)
                    } else if (!entry.dataDurable) {
                        volume.set(key, torn(data, coin))
                    }
                }
                for (const file of temps.values()) {
                    if (!file.dataDurable) {
                        file.data = torn(file.data, coin)
                        file.dataDurable = true
                    }
                }
            }
            entries.clear()
            madeDirs.clear()
            if (config.sweep) {
                sweepTemps()
            }
            return dropped.sort()
        },
    }
}
