import { nodeRunnerGateOpen } from './nodeRunnerGate'
import type { RunnerStatus } from './nodeRunnerTransport'

/**
 * What a Node page knows about the server's schedule runner, from one read of `GET /api/schedule/runner`. Settings reads it for
 * its reason lines and for what it offers, the commands read it before a write that arms something, and every Node consumer of
 * the server's time zone reads the cached zone this module keeps.
 *
 * The transport and the app store are reached only through dynamic imports, so a page that never asks loads neither. A read
 * whose answer is unusable is `unknown` and never replaces what an earlier read answered.
 */

/** A runner that has not checked in for longer than this is shown as offline: four 30 s heartbeats. */
export const RUNNER_OFFLINE_MS = 120_000

export type NodeRunnerNote =
    /** The page's store is not a Node server's: nothing to say, and nothing cached. */
    | { kind: 'not-node' }
    /** The server had no paired runner when this page loaded (the gate is closed); no request was made. */
    | { kind: 'no-runner' }
    /** The status read failed or was unreadable. */
    | { kind: 'unknown' }
    /** The gate is open but the server no longer reports a paired runner: the page needs a reload. */
    | { kind: 'unpaired' }
    /** Another process holds the schedule lock of this save folder; every schedule write is refused. */
    | { kind: 'not-holder' }
    /** A paired runner. `zone` is the runner's zone when this page's Intl knows it; `zoneRejected` holds one it does not. */
    | { kind: 'paired', offline: boolean, zone: string | null, zoneRejected: string | null }

let lastNote: NodeRunnerNote | null = null
let lastZone: string | null = null
let startedReads = 0
let appliedRead = 0

/** The last answered note of this page life, or null before any read answered. An `unknown` answer never replaces it. */
export function lastNodeRunnerNote(): NodeRunnerNote | null {
    return lastNote
}

/** The runner's zone from the last answered note: the `paired` zone, else null. */
export function lastNodeRunnerZone(): string | null {
    return lastZone
}

/** Test seam: forgets the cached note, the zone and the read counters. */
export function resetNodeRunnerNoteForTests(): void {
    lastNote = null
    lastZone = null
    startedReads = 0
    appliedRead = 0
}

function intlKnowsZone(zone: string): boolean {
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: zone })
        return true
    } catch {
        return false
    }
}

async function classify(): Promise<NodeRunnerNote> {
    let isNode = false
    try {
        const { getAppStoreKind } = await import('src/ts/storage/store/appStore')
        isNode = (await getAppStoreKind()) === 'node'
    } catch {
        isNode = false
    }
    if (!isNode) {
        return { kind: 'not-node' }
    }
    if (!nodeRunnerGateOpen()) {
        return { kind: 'no-runner' }
    }
    let status: RunnerStatus | null
    try {
        status = await (await import('./nodeRunnerTransport')).runnerGet()
    } catch {
        return { kind: 'unknown' }
    }
    if (status === null) {
        return { kind: 'unknown' }
    }
    if (!status.paired) {
        return { kind: 'unpaired' }
    }
    if (!status.holder) {
        return { kind: 'not-holder' }
    }
    const offline = status.heartbeatAgeMs === null || status.heartbeatAgeMs > RUNNER_OFFLINE_MS
    if (status.zone === null) {
        return { kind: 'paired', offline, zone: null, zoneRejected: null }
    }
    return intlKnowsZone(status.zone)
        ? { kind: 'paired', offline, zone: status.zone, zoneRejected: null }
        : { kind: 'paired', offline, zone: null, zoneRejected: status.zone }
}

/**
 * Reads the note. Each read takes a number when it starts; its answer updates the caches only when no read that started later
 * has already updated them, so overlapping reads leave the newest answer in place whatever order they return in.
 */
export async function readNodeRunnerNote(): Promise<NodeRunnerNote> {
    const mine = ++startedReads
    const note = await classify()
    if (note.kind !== 'not-node' && note.kind !== 'unknown' && mine > appliedRead) {
        appliedRead = mine
        lastNote = note
        lastZone = note.kind === 'paired' ? note.zone : null
    }
    return note
}
