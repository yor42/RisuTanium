import {
    nativeSyncState, onNativeSyncState, registerPageInstance, schedIncarnation, setSchedProbeEventSink, type NativeSyncAnswer,
} from 'src/ts/android/schedHost'
import { createNativeClaimPort } from './nativeClaimPort'
import { createStateFileClaimPort, type ScheduleClaimPort } from './scheduleClaimPort'
import { pageScheduleOwner, setStrandedClaimConverter, setStrandedClaimListener } from './scheduleClaimRegistry'
import { registerIntake, runIntake, startHostLifecycle } from './scheduleHostLifecycle'
import type { ScheduleOwner } from './scheduleLedger'
import { deliver, emitScheduleRunEvent } from './scheduleRunEvents'
import type { ScheduledRunner } from './scheduledRun'

/**
 * The page's scheduled-run start. It reads the state file, never creates it, and loads the runner only when the device switch
 * is on, so a page with no schedules never imports the runner or the Utility conversation engine. Called once per page life
 * from `bootstrap.ts` on a writable page, never awaited.
 *
 * Order on the state-file path (Tauri store; Android with a dormant or unavailable host): the page's owner; the claim port; the
 * stranded-claim listener (every conversion of a stranded claim is delivered through `deliver`); the boot pass that turns this
 * page's earlier claims into `failed: interrupted` and delivers their reports; then the switch read. A boot pass the state file
 * refused for a seal or a failure is repeated by the runner before its first claim.
 *
 * Android first asks the host (`nativeSyncState`). `open`: the host owns the claims, so the page registers as an instance of the
 * host, uses the native port and starts the lifecycle hub; the boot sync and the intake's first pass settle, whatever they
 * answer, before the runner's first start. `dormant` and `unavailable`: the path above, with no other call to the host.
 * `unknown`: no port and no runner; a later re-probe that reaches a final answer continues the boot on its path.
 */

let started: Promise<ScheduledRunner | null> | null = null
let port: ScheduleClaimPort | null = null
let portKind: 'native' | 'state-file' | null = null
let bootReady = false
let continued = false
let nativeSyncStart: (trigger: 'boot') => Promise<void> = async () => { }

/** Registers the boot-time native sync (the content reconcile); the default is a resolved no-op. */
export function registerNativeSync(start: ((trigger: 'boot') => Promise<void>) | null): void {
    nativeSyncStart = start ?? (async () => { })
}

/** The claim port the page runs on this page life, or null before the boot chose one (or while the host's answer is unknown). */
export function activeClaimPort(): { kind: 'native' | 'state-file', port: ScheduleClaimPort } | null {
    return port === null || portKind === null ? null : { kind: portKind, port }
}

async function resolveAbandoned(claimPort: ScheduleClaimPort): Promise<void> {
    const result = await claimPort.resolveAbandonedClaims()
    if (result.ok) {
        for (const report of result.reports) {
            deliver(report)
        }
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
    started = (async (): Promise<ScheduledRunner | null> => {
        const { createPageScheduledRunner } = await import('./scheduledRun')
        const runner = createPageScheduledRunner(port as ScheduleClaimPort)
        await runner.start()
        return runner
    })()
    return (await started) !== null
}

function listenForStranded(): void {
    setStrandedClaimListener((reports) => {
        for (const report of reports) {
            deliver(report)
        }
    })
}

async function bootStateFile(owner: ScheduleOwner): Promise<void> {
    port = createStateFileClaimPort({ now: Date.now, owner })
    portKind = 'state-file'
    listenForStranded()
    await resolveAbandoned(port)
    bootReady = true
    await startScheduledRunsIfOn()
}

async function bootNative(owner: ScheduleOwner): Promise<void> {
    const incarnation = await schedIncarnation()
    if (incarnation === null) {
        return
    }
    const nativeOwner: ScheduleOwner = { host: 'page', incarnation, instance: owner.instance }
    if (!await registerPageInstance(nativeOwner.instance)) {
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
    await (await import('./scheduleNativeSync')).startNativeSync()
    await nativeSyncStart('boot')
    await runIntake('boot')
    bootReady = true
    await startScheduledRunsIfOn()
}

async function continueBoot(state: NativeSyncAnswer, owner: ScheduleOwner): Promise<void> {
    if (state === 'open') {
        await bootNative(owner)
    } else if (state === 'dormant' || state === 'unavailable') {
        await bootStateFile(owner)
    }
}

export async function scheduledRunsAtBoot(): Promise<void> {
    const { getAppStoreKind } = await import('src/ts/storage/store/appStore')
    if (await getAppStoreKind() !== 'tauri') {
        return
    }
    const owner = await pageScheduleOwner()
    const { transportKind } = await import('src/ts/storage/tauriByteTransport')
    if (transportKind() !== 'android') {
        await bootStateFile(owner)
        return
    }
    setSchedProbeEventSink((event) => {
        emitScheduleRunEvent(event)
    })
    const state = await nativeSyncState()
    if (state === 'unknown') {
        // No port and no runner until the host gives a final answer; a re-probe that does continues here once.
        const stop = onNativeSyncState((final) => {
            stop()
            if (!continued) {
                continued = true
                void continueBoot(final, owner).catch(console.error)
            }
        })
        return
    }
    continued = true
    await continueBoot(state, owner)
}

/** Forgets the page's port and runner between tests. */
export function resetScheduledRunBootForTests(): void {
    started = null
    port = null
    portKind = null
    bootReady = false
    continued = false
    nativeSyncStart = async () => { }
}
