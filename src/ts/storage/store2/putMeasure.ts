/**
 * The measurement of one durable put of the Tauri backend, split into the page's two calls (the `has` and the
 * `write`) and, in a measurement build of the app, the native stages of the write. Every function is inert in a normal
 * build: `MEASURE` is a build-time constant, so the callers' `MEASURE` branches and this module fold away with it.
 * Nothing here changes what a put does; the native read is best effort and never throws.
 */

import { invoke } from '@tauri-apps/api/core'
import { MEASURE } from '../../process/memory/measureFlag'
import { peekStore2PutBatchStats, takeStore2PutBatchStats } from '../tauriStore2Batch'

interface PutTally {
    puts: number
    hasMs: number
    hasMaxMs: number
    writeMs: number
    writeMaxMs: number
}

const tally: PutTally = { puts: 0, hasMs: 0, hasMaxMs: 0, writeMs: 0, writeMaxMs: 0 }

/** Count, total and maximum of one native stage, in microseconds. */
interface NativeStage {
    n: number
    us: number
    maxUs: number
}

/** The part of the native `measure_put_status` reply that the note reads. */
export interface NativePutStatus {
    files: number
    totals: Record<'decode' | 'create' | 'write' | 'sync' | 'rename' | 'dirSync' | 'other' | 'wall', NativeStage>
    command: NativeStage
}

export function resetPutTally(): void {
    if (!MEASURE) {
        return
    }
    tally.puts = 0
    tally.hasMs = 0
    tally.hasMaxMs = 0
    tally.writeMs = 0
    tally.writeMaxMs = 0
}

/** One put whose `has` and `write` both resolved. A put that rejected records nothing. */
export function notePutTiming(hasMs: number, writeMs: number): void {
    if (!MEASURE) {
        return
    }
    tally.puts++
    tally.hasMs += hasMs
    tally.hasMaxMs = Math.max(tally.hasMaxMs, hasMs)
    tally.writeMs += writeMs
    tally.writeMaxMs = Math.max(tally.writeMaxMs, writeMs)
}

export function putTallySnapshot(): Readonly<PutTally> {
    return { ...tally }
}

function isStage(value: unknown): value is NativeStage {
    if (typeof value !== 'object' || value === null) {
        return false
    }
    const stage = value as Record<string, unknown>
    return typeof stage.n === 'number' && typeof stage.us === 'number' && typeof stage.maxUs === 'number'
}

function isNativePutStatus(value: unknown): value is NativePutStatus {
    if (typeof value !== 'object' || value === null) {
        return false
    }
    const status = value as { files?: unknown, totals?: unknown, command?: unknown }
    if (typeof status.files !== 'number' || !isStage(status.command) || typeof status.totals !== 'object' || status.totals === null) {
        return false
    }
    const totals = status.totals as Record<string, unknown>
    return ['decode', 'create', 'write', 'sync', 'rename', 'dirSync', 'other', 'wall'].every(name => isStage(totals[name]))
}

/** The native put timing since its last reset, or null when the build has none or the call fails. */
export async function readNativePutStatus(): Promise<NativePutStatus | null> {
    if (!MEASURE) {
        return null
    }
    try {
        const reply: unknown = await invoke('measure_put_status')
        return isNativePutStatus(reply) ? reply : null
    } catch {
        return null
    }
}

/** Clears the native put timing; a build without it, or a failing call, is ignored. */
export async function resetNativePutStatus(): Promise<void> {
    if (!MEASURE) {
        return
    }
    try {
        await invoke('measure_put_reset')
    } catch {
        // No native timing in this build.
    }
}

/** Clears the page tally and the native timing together. */
export async function resetPutMeasure(): Promise<void> {
    if (!MEASURE) {
        return
    }
    resetPutTally()
    takeStore2PutBatchStats()
    await resetNativePutStatus()
}

function ms(value: number): string {
    return value.toFixed(1)
}

function nativeMs(stage: NativeStage): string {
    return ms(stage.us / 1000)
}

/**
 * The `put split` note: the page's has and write times and, when available, the native stages. `cumulative` marks a
 * note whose tally also holds the puts an earlier note of the same commit covered. The native `puts` count beside the
 * page count shows other writers or multi-chunk bodies when the two differ.
 */
export async function putSplitNote(cumulative = false): Promise<string> {
    if (!MEASURE) {
        return ''
    }
    const page = putTallySnapshot()
    const batch = peekStore2PutBatchStats()
    const batchNote = batch === null || batch.calls === 0 ? '' : `, batch ${batch.calls} calls${batch.staged > 0 ? ` (${batch.staged} staged)` : ''} ${batch.units} units, encode ${ms(batch.encodeMs)} ms, invoke ${ms(batch.invokeMs)} ms`
    const head = `commit: put split${cumulative ? ' (cumulative)' : ''}, ${page.puts} puts, has ${ms(page.hasMs)} ms (max ${ms(page.hasMaxMs)}), write ${ms(page.writeMs)} ms (max ${ms(page.writeMaxMs)})${batchNote}`
    const native = await readNativePutStatus()
    if (native === null) {
        return `${head}, native n/a`
    }
    const t = native.totals
    return `${head}, native ${native.files} puts, cmd ${nativeMs(native.command)} ms, wall ${nativeMs(t.wall)}, decode/create/write/sync/rename/dirSync/other ${[t.decode, t.create, t.write, t.sync, t.rename, t.dirSync, t.other].map(nativeMs).join('/')} ms`
}
