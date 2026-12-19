import { createStateFileClaimPort, type ScheduleClaimPort } from './scheduleClaimPort'
import { pageScheduleOwner, setStrandedClaimListener } from './scheduleClaimRegistry'
import { deliver } from './scheduleRunEvents'
import type { ScheduledRunner } from './scheduledRun'

/**
 * The page's scheduled-run start. It reads the state file, never creates it, and loads the runner only when the device switch
 * is on, so a page with no schedules never imports the runner or the Utility conversation engine. Called once per page life
 * from `bootstrap.ts` on a writable page, never awaited.
 *
 * Order: Tauri store only; the page's owner; the claim port; the stranded-claim listener (every conversion of a stranded claim
 * is delivered through `deliver`); the boot pass that turns this page's earlier claims into `failed: interrupted` and delivers
 * their reports; then the switch read. A boot pass the state file refused for a seal or a failure is repeated by the runner
 * before its first claim.
 */

let started: Promise<ScheduledRunner | null> | null = null
let port: ScheduleClaimPort | null = null

async function resolveAbandoned(claimPort: ScheduleClaimPort): Promise<void> {
    const result = await claimPort.resolveAbandonedClaims()
    if (result.ok) {
        for (const report of result.reports) {
            deliver(report)
        }
    }
}

/** With the switch on, starts the runner (or, when one already runs, asks it for a pass now); false when the switch is off. */
export async function startScheduledRunsIfOn(): Promise<boolean> {
    if (port === null) {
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

export async function scheduledRunsAtBoot(): Promise<void> {
    const { getAppStoreKind } = await import('src/ts/storage/store/appStore')
    if (await getAppStoreKind() !== 'tauri') {
        return
    }
    const owner = await pageScheduleOwner()
    port = createStateFileClaimPort({ now: Date.now, owner })
    setStrandedClaimListener((reports) => {
        for (const report of reports) {
            deliver(report)
        }
    })
    await resolveAbandoned(port)
    await startScheduledRunsIfOn()
}

/** Forgets the page's port and runner between tests. */
export function resetScheduledRunBootForTests(): void {
    started = null
    port = null
}
