import {
    nativeSyncState, onNativeSyncState, registerPageInstance, schedIncarnation, setSchedProbeEventSink, type NativeSyncAnswer,
} from 'src/ts/android/schedHost'
import { createNativeClaimPort } from './nativeClaimPort'
import { createStateFileClaimPort, type ScheduleClaimPort } from './scheduleClaimPort'
import { pageScheduleOwner, setStrandedClaimConverter, setStrandedClaimListener } from './scheduleClaimRegistry'
import { registerIntake, runIntake, startHostLifecycle } from './scheduleHostLifecycle'
import type { ScheduleOwner } from './scheduleLedger'
import { runIdsOf } from './scheduleList'
import { createStateFileReportStore, drainStoredReports } from './scheduleReportStore'
import { emitScheduleRunEvent, requestReportDrain, setReportDrain, showReport, type ScheduleRunnerStatus } from './scheduleRunEvents'
import { currentRunnerStatus, resetRunnerStatusForTests, setRunnerStatus } from './scheduleRunnerStatus'
import type { ScheduledRunner } from './scheduledRun'

/**
 * The page's scheduled-run start. It reads the state file, never creates it, and loads the runner only when the device switch
 * is on, so a page with no schedules never imports the runner or the Utility conversation engine. Called once per page life
 * from `bootstrap.ts` on a writable page, never awaited.
 *
 * Order on the state-file path (Tauri store; Android with a dormant or unavailable host): the page's owner; the claim port; the
 * stranded-claim listener (a conversion of a stranded claim is durable and asks for a report drain); the boot pass that turns this
 * page's earlier claims into `failed: interrupted`; the report drain; then the switch read. A boot pass the state file refused
 * for a seal or a failure is repeated by the runner before its first claim.
 *
 * Reports are pulled, not pushed: the drain lists the stored `failed`, `skipped` and `missed` outcomes of the current run items
 * that no listener has been shown, shows them and marks them. It is registered before the runner starts and runs only when a
 * request is pending (a listener attached, an outcome written), so a slow runner start never holds a report back.
 *
 * Android first asks the host (`nativeSyncState`). `open`: the host owns the claims, so the page registers as an instance of the
 * host, uses the native port and starts the lifecycle hub; the boot sync and the intake's first pass settle, whatever they
 * answer, before the runner's first start. `dormant` and `unavailable`: the path above, with no other call to the host.
 * `unknown`: no port and no runner; a later re-probe that reaches a final answer continues the boot on its path.
 *
 * On the native path the drain also asks the intake for a `report` pass, since a runner outcome of the host reaches the page only
 * through the intake; the state-file part of the drain covers the ledger the page wrote before the host took over.
 *
 * A Node page takes the viewer boot (`bootNodeViewer`) instead: it never loads the runner or a claim port.
 *
 * `runnerStatus()` is `waiting-for-host` until the boot ends or the probe answers; `no-host` without the Tauri store; `running`
 * once the boot ended with a port (a runner start that rejects afterwards leaves it, and is retried by the next start);
 * `gave-up` when the probe gave up, the host refused the page, or the boot rejected before it ended. Each change is an event.
 */

let started: Promise<ScheduledRunner | null> | null = null
let port: ScheduleClaimPort | null = null
let portKind: 'native' | 'state-file' | null = null
let bootReady = false
let continued = false
let nativeSyncStart: (trigger: 'boot') => Promise<void> = async () => { }
let stopViewer: (() => void) | null = null

/** What the runner is doing now; see the header for the values. The state itself lives in `scheduleRunnerStatus`. */
export function runnerStatus(): ScheduleRunnerStatus {
    return currentRunnerStatus()
}

function setStatus(next: ScheduleRunnerStatus): void {
    setRunnerStatus(next)
}

/** A boot that rejects before it ended is a boot that gave up; the error is the caller's to log or rethrow. */
function bootFailed(): void {
    if (!bootReady) {
        setStatus('gave-up')
    }
}

/** The boot reached its end with a port: the status, then the drain, both before the runner's first start. */
function finishBoot(drain: (ids: readonly string[] | null) => Promise<void>): void {
    bootReady = true
    setStatus('running')
    setReportDrain(drain)
}

/** Registers the boot-time native sync (the content reconcile); the default is a resolved no-op. */
export function registerNativeSync(start: ((trigger: 'boot') => Promise<void>) | null): void {
    nativeSyncStart = start ?? (async () => { })
}

/** The claim port the page runs on this page life, or null before the boot chose one (or while the host's answer is unknown). */
export function activeClaimPort(): { kind: 'native' | 'state-file', port: ScheduleClaimPort } | null {
    return port === null || portKind === null ? null : { kind: portKind, port }
}

async function resolveAbandoned(claimPort: ScheduleClaimPort): Promise<void> {
    // The conversions are durable; the drain finds them in the store, so nothing is delivered from here.
    await claimPort.resolveAbandonedClaims()
}

/** The state file's report drain: the stored outcomes of the requested run items (all of them for `null`) that still exist. */
function stateFileDrain(): (ids: readonly string[] | null) => Promise<void> {
    const store = createStateFileReportStore()
    return async (ids) => {
        // Loaded when a drain runs, so a page with no schedules and no listener never pulls the database store into the boot.
        const { DBState } = await import('../../../stores.svelte')
        const current = runIdsOf(DBState.db)
        const wanted = ids === null ? [...current] : ids.filter((id) => current.has(id))
        await drainStoredReports(store, wanted, (report) => showReport(report))
    }
}

/** The native path's drain: the state-file part over the ledger from before the flip, and a report pass of the intake for the host's rows. */
function nativeDrain(): (ids: readonly string[] | null) => Promise<void> {
    const stateFile = stateFileDrain()
    return async (ids) => {
        void runIntake('report')
        await stateFile(ids)
    }
}

/** With the switch on, starts the runner (or, when one already runs, asks it for a pass now); false when the switch is off or the boot has not finished. */
export async function startScheduledRunsIfOn(): Promise<boolean> {
    if (port === null || !bootReady) {
        return false
    }
    const snapshot = await port.snapshot([])
    if (!snapshot.ok || !snapshot.switchOn) {
        return false
    }
    if (started !== null) {
        // A runner already started this page life only needs a pass now, since the switch may have been off for a while.
        const running = await started
        void running?.trigger()
        return running !== null
    }
    const attempt = (async (): Promise<ScheduledRunner | null> => {
        const { createPageScheduledRunner } = await import('./scheduledRun')
        const runner = createPageScheduledRunner(port as ScheduleClaimPort)
        await runner.start()
        return runner
    })()
    started = attempt
    try {
        return (await attempt) !== null
    } catch (error) {
        // A rejected start is not a runner: the next ask creates and starts one again.
        if (started === attempt) {
            started = null
        }
        throw error
    }
}

function listenForStranded(): void {
    setStrandedClaimListener(() => {
        void requestReportDrain(null)
    })
}

async function bootStateFile(owner: ScheduleOwner): Promise<void> {
    port = createStateFileClaimPort({ now: Date.now, owner })
    portKind = 'state-file'
    listenForStranded()
    await resolveAbandoned(port)
    finishBoot(stateFileDrain())
    await startScheduledRunsIfOn()
}

async function bootNative(owner: ScheduleOwner): Promise<void> {
    const incarnation = await schedIncarnation()
    if (incarnation === null) {
        setStatus('gave-up')
        return
    }
    const nativeOwner: ScheduleOwner = { host: 'page', incarnation, instance: owner.instance }
    if (!await registerPageInstance(nativeOwner.instance)) {
        setStatus('gave-up')
        return
    }
    const native = createNativeClaimPort({ owner: nativeOwner })
    port = native
    portKind = 'native'
    setStrandedClaimConverter((ticket) => native.convertStranded(ticket))
    listenForStranded()
    await resolveAbandoned(native)
    startHostLifecycle()
    // Intake registration is awaited here, before the boot sync and the intake's first pass; a rejected load fails the boot closed.
    registerIntake((await import('./scheduleIntake')).startScheduleIntake)
    // The watcher only shows a live run and asks for a pass when one ends; it is a view aid, so a failed load never stops the boot.
    try {
        (await import('./scheduleNativeRunWatch.svelte')).startNativeRunWatch()
    } catch (error) {
        console.error('Schedules: The native run watcher did not start:', error)
    }
    await (await import('./scheduleNativeSync')).startNativeSync()
    await nativeSyncStart('boot')
    await runIntake('boot')
    finishBoot(nativeDrain())
    await startScheduledRunsIfOn()
}

/**
 * A Node page is a viewer: the server owns the state and nothing runs on the page, so there is no claim port, no boot pass over
 * claims and no runner. The drain shows the stored outcomes and the server's notices, and the poll asks for it when the doc
 * moved. A server without the schedule state leaves the page as it was.
 */
async function bootNodeViewer(): Promise<void> {
    setStatus('no-host')
    const { openNodeBackend } = await import('./scheduleStateNode')
    if (await openNodeBackend('run') === 'unsupported') {
        return
    }
    const reports = stateFileDrain()
    const viewer = await import('./scheduleNoticeViewer')
    setReportDrain(async (ids) => {
        await reports(ids)
        await viewer.drainNotices()
    })
    stopViewer = viewer.startNoticeViewer()
}

async function continueBoot(state: NativeSyncAnswer, owner: ScheduleOwner): Promise<void> {
    if (state === 'open') {
        await bootNative(owner)
    } else if (state === 'dormant' || state === 'unavailable') {
        await bootStateFile(owner)
    }
}

export async function scheduledRunsAtBoot(): Promise<void> {
    try {
        await bootPage()
    } catch (error) {
        bootFailed()
        throw error
    }
}

async function bootPage(): Promise<void> {
    const { getAppStoreKind } = await import('src/ts/storage/store/appStore')
    const kind = await getAppStoreKind()
    if (kind === 'node') {
        await bootNodeViewer()
        return
    }
    if (kind !== 'tauri') {
        setStatus('no-host')
        return
    }
    const owner = await pageScheduleOwner()
    const { transportKind } = await import('src/ts/storage/tauriByteTransport')
    if (transportKind() !== 'android') {
        await bootStateFile(owner)
        return
    }
    setSchedProbeEventSink((event) => {
        if (event.kind === 'probe-gave-up') {
            setStatus('gave-up')
        }
        emitScheduleRunEvent(event)
    })
    const state = await nativeSyncState()
    if (state === 'unknown') {
        // No port and no runner until the host gives a final answer; a re-probe that does continues here once.
        const stop = onNativeSyncState((final) => {
            stop()
            if (!continued) {
                continued = true
                void continueBoot(final, owner).catch((error: unknown) => {
                    bootFailed()
                    console.error(error)
                })
            }
        })
        return
    }
    continued = true
    await continueBoot(state, owner)
}

/** Forgets the page's port and runner between tests. */
export function resetScheduledRunBootForTests(): void {
    stopViewer?.()
    stopViewer = null
    started = null
    port = null
    portKind = null
    bootReady = false
    continued = false
    resetRunnerStatusForTests()
    nativeSyncStart = async () => { }
}
