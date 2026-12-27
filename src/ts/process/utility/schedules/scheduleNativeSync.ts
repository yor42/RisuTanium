import { localZone } from './remindRuntime'
import { startOfNextLocalDay } from './scheduleDue'
import { onInterceptorsChanged } from '../../../plugins/apiV3/pluginRequestEdits.svelte'
import { prepareDueEntry } from './schedulePrepare'
import { createReconciler, type ReconcileDeps, type Reconciler } from './scheduleReconcile'
import { markMayHold, registerReconcile, revoke } from './scheduleRevoke'
import { onIntakeSettled, onStaleScheduleIds } from './scheduleIntake'
import { onHostHidden, onHostVisible } from './scheduleHostLifecycle'
import { activeClaimPort, registerNativeSync, startScheduledRunsIfOn } from './scheduledRunBoot'

/**
 * The wiring of the content reconcile, the one module that imports the real preparer, the reconcile, the revocation channel and
 * the runner start. Only the boot's open path loads it (a dynamic import), so a page that never opens the host never loads it.
 *
 * Triggers, all in one list with the reconcile's one `owed` flag:
 * - boot: registered with the boot, which waits for its first answer before the runner's own start;
 * - visible, the intake settling, a command's `end()` and a change of the plugin interceptors that run, which moves no save
 *   mark: always;
 * - the local-day rollover: a timer at the next local midnight, set only while visible;
 * - the save-mark timer: a 5 s tick, visible only; a round runs when the counter moved since the last round started and held
 *   still for one tick, or when it moved and 30 s have passed since the first move;
 * - hide: a round only when something is owed or the counter moved;
 * - the backoff of the reconcile itself.
 * The counter is the only change signal; no trigger observes the vault or its readability.
 */

export const MARK_TICK_MS = 5_000
export const MARK_MAX_WAIT_MS = 30_000
const DAY_ROLLOVER_SLACK_MS = 1_000

export type NativeSyncSeams = Partial<Omit<ReconcileDeps, 'gate'>> & { gate?: () => boolean, visible?: () => boolean }

export interface NativeSyncHandle {
    reconciler: Reconciler
    stop(): void
}

let active: NativeSyncHandle | null = null

function pageVisible(): boolean {
    return typeof document === 'undefined' || document.visibilityState !== 'hidden'
}

/**
 * Installs the triggers and registers the boot reconcile. Returns a handle that removes everything again. Calling it twice stops
 * the first installation.
 */
export async function startNativeSync(seams: NativeSyncSeams = {}): Promise<NativeSyncHandle> {
    active?.stop()
    const marks = seams.marks ?? (await import('src/ts/globalApi.svelte')).getSaveMarkCount
    const timers = seams.timers ?? { set: (fn, ms) => setTimeout(fn, ms), clear: (handle) => clearTimeout(handle) }
    const now = seams.now ?? Date.now
    const zone = seams.zone ?? localZone
    const isVisible = seams.visible ?? pageVisible
    const deps: ReconcileDeps = {
        prepare: seams.prepare ?? prepareDueEntry,
        marks,
        startRunner: seams.startRunner ?? startScheduledRunsIfOn,
        now,
        timers,
        zone,
        port: seams.port ?? (() => activeClaimPort()?.port ?? null),
    }
    if (seams.gate !== undefined) {
        deps.gate = seams.gate
    }
    const reconciler = createReconciler(deps)

    let tickTimer: ReturnType<typeof setTimeout> | null = null
    let dayTimer: ReturnType<typeof setTimeout> | null = null
    let firstMovedAt: number | null = null
    let lastTickMarks = marks()
    const staleDone = new Set<string>()

    function tick(): void {
        const seen = marks()
        if (seen === reconciler.lastRoundMarks()) {
            firstMovedAt = null
        } else {
            firstMovedAt ??= now()
            if (seen === lastTickMarks || now() - firstMovedAt >= MARK_MAX_WAIT_MS) {
                firstMovedAt = null
                void reconciler.reconcileContent('marks')
            }
        }
        lastTickMarks = seen
        tickTimer = timers.set(tick, MARK_TICK_MS)
    }

    function armDay(): void {
        const at = now()
        dayTimer = timers.set(() => {
            dayTimer = null
            void reconciler.reconcileContent('day')
            armDay()
        }, Math.max(1, startOfNextLocalDay(at, zone()) - at + DAY_ROLLOVER_SLACK_MS))
    }

    function startVisibleTimers(): void {
        stopVisibleTimers()
        lastTickMarks = marks()
        firstMovedAt = null
        tickTimer = timers.set(tick, MARK_TICK_MS)
        armDay()
    }

    function stopVisibleTimers(): void {
        if (tickTimer !== null) {
            timers.clear(tickTimer)
            tickTimer = null
        }
        if (dayTimer !== null) {
            timers.clear(dayTimer)
            dayTimer = null
        }
    }

    registerNativeSync(async () => {
        await reconciler.reconcileContent('boot')
    })
    registerReconcile((trigger) => {
        void reconciler.reconcileContent(trigger)
    })
    const stops = [
        onHostVisible(() => {
            startVisibleTimers()
            void reconciler.reconcileContent('visible')
        }),
        onHostHidden(() => {
            stopVisibleTimers()
            void reconciler.onHide()
        }),
        onInterceptorsChanged(() => {
            void reconciler.reconcileContent('interceptors')
        }),
        onIntakeSettled(() => {
            void reconciler.reconcileContent('intake-settled')
        }),
        onStaleScheduleIds((ids) => {
            const fresh = ids.filter((id) => !staleDone.has(id))
            if (fresh.length === 0) {
                return
            }
            for (const id of fresh) {
                markMayHold(id)
            }
            void revoke({ nulls: fresh }, 'stale').then((answer) => {
                if (answer.ok) {
                    for (const id of fresh) {
                        staleDone.add(id)
                    }
                }
            })
        }),
    ]
    if (isVisible()) {
        startVisibleTimers()
    }

    const handle: NativeSyncHandle = {
        reconciler,
        stop() {
            for (const stop of stops) {
                stop()
            }
            stopVisibleTimers()
            reconciler.dispose()
            registerNativeSync(null)
            registerReconcile(null)
            if (active === handle) {
                active = null
            }
        },
    }
    active = handle
    return handle
}

/** Removes the installation between tests. */
export function resetNativeSyncForTests(): void {
    active?.stop()
    active = null
}
