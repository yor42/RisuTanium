import type { ImportConsentOutcome } from '../../../drive/deviceConsentClear'
import type { ToolGrantsClear } from '../../mcp/toolGrants'
import type { NodeRemindClear } from './remindArmsLocal'
import { abortScheduledRunsForRestore, convertStrandedClaims } from './scheduleClaimRegistry'
import { clearScheduleArmsForRestore } from './scheduleState'

/**
 * The one step every profile-replacing path calls before its first clear and its commit: it disarms the reminders and
 * scheduled runs, so an arm made for the profile a restore replaces is never honoured against the restored one. A step that
 * answers `ok:false` stops the restore with nothing replaced; `ok:true` keeps the arms sealed until `release()`.
 *
 * The two type imports are erased, so the recovery screen's static module graph is this file, `scheduleState.ts` and the claim
 * registry (which imports only `scheduleState.ts` and the pure ledger rules); the Node arm store is loaded on demand, its load
 * started before the clear and awaited after it, so the seal stays synchronous with the call. A failed load answers `ok:false`
 * like a failed Node clear and leaves the Node arms as they were. The native clears run last, loaded on demand too: the
 * scheduled runs (`clearNativeRuns`) and the reminders (`clearNativeReminders`), both of them even when one fails, and either
 * failure answers `ok:false`. The reminder module is loaded at the start and marks a sync round owed, so the page sends its
 * reminders again after a restore that stops. Whatever a later feature must also clear on a restore joins here under the same
 * result and one composed `release`, so no caller changes.
 *
 * The plugins allowed on the server are emptied after the Node arms, their module loaded on demand like the others.
 *
 * The reminders the Node server sends by push are cleared after the plugins, under the same seal, so a plugin list that cannot
 * be emptied stops the restore with them still there. A server that cannot clear them answers `ok:false`, so nothing of the
 * replaced data is sent afterwards.
 *
 * The waiting calls of paused runs are dropped right after the state clear, under the same seal; their module is loaded on
 * demand, and a failed load or a failed clear answers `ok:false` before the later clears.
 *
 * The state clear seals and queues its step synchronously; the runs in flight are aborted right after, so a settle an abort
 * starts queues behind the clear and meets the seal. The Node clear runs after it and relies on that seal: it holds no seal of
 * its own. `release` lifts the seal at once and then queues the conversion of the claims whose run could not finish
 * (`failed: interrupted`): the conversion re-checks the seal in its own step, and any claim started between the lift and the
 * conversion finds the arms cleared. A clear that fails (the state clear or the Node clear) has already lifted the seal and
 * queues the conversion too, answering `ok:false`; the state file stays cleared, which a later restore attempt tolerates.
 */
export async function disarmSchedulesForRestore(): Promise<ToolGrantsClear> {
    const loading = import('./remindArmsLocal').then(
        (module) => ({ ok: true as const, nodeClear: module.clearRemindArmsForRestore }),
        (error: unknown) => ({ ok: false as const, error }),
    )
    const reminders = import('src/ts/android/remindHost').then(
        (module) => {
            module.markRemindOwed()
            return { ok: true as const, host: module }
        },
        (error: unknown) => ({ ok: false as const, error }),
    )
    const pausing = import('./toolPausesFile').then(
        (module) => ({ ok: true as const, clear: module.clearToolPausesForRestore }),
        (error: unknown) => ({ ok: false as const, error }),
    )
    const allowing = import('../../../plugins/apiV3/runnerPluginConsent.svelte').then(
        (module) => ({ ok: true as const, clear: module.clearRunnerPluginsForRestore }),
        (error: unknown) => ({ ok: false as const, error }),
    )
    const serving = import('./remindServer').then(
        (module) => ({ ok: true as const, clear: module.clearServerReminders }),
        (error: unknown) => ({ ok: false as const, error }),
    )
    const pending = clearScheduleArmsForRestore()
    abortScheduledRunsForRestore()
    const state = await pending
    if (!state.ok) {
        void convertStrandedClaims()
        return state
    }
    const lift = state.release
    const release = () => {
        lift()
        void convertStrandedClaims()
    }
    const paused = await clearPausedCalls(await pausing)
    if (paused.ok === false) {
        release()
        return { ok: false, detail: paused.detail }
    }
    let node: NodeRemindClear
    const loaded = await loading
    if ('error' in loaded) {
        console.error('Schedules: Failed to load the Node arm store:', loaded.error)
        node = { ok: false, detail: loaded.error instanceof Error ? loaded.error.message : String(loaded.error) }
    } else {
        try {
            node = await loaded.nodeClear()
        } catch (error) {
            node = { ok: false, detail: error instanceof Error ? error.message : String(error) }
        }
    }
    if (node.ok === false) {
        release()
        return { ok: false, detail: node.detail }
    }
    const allowed = await clearAllowedPlugins(await allowing)
    if (allowed.ok === false) {
        release()
        return { ok: false, detail: allowed.detail }
    }
    const releaseAll = () => {
        allowed.release()
        release()
    }
    const served = await clearSentReminders(await serving)
    if (served.ok === false) {
        releaseAll()
        return { ok: false, detail: served.detail }
    }
    const native = await clearNativeRuns()
    const reminded = await clearNativeReminders(await reminders)
    if (native.ok === false) {
        releaseAll()
        return { ok: false, detail: native.detail }
    }
    if (reminded.ok === false) {
        releaseAll()
        return { ok: false, detail: reminded.detail }
    }
    return { ok: true, release: releaseAll }
}

/** The plugins allowed on the server; a module that did not load is a failure, so no allowance outlives a restore unseen. */
async function clearAllowedPlugins(
    loaded: { ok: true, clear: () => Promise<ToolGrantsClear> } | { ok: false, error: unknown },
): Promise<ToolGrantsClear> {
    if (loaded.ok === false) {
        console.error('Schedules: Failed to load the server plugin list:', loaded.error)
        return { ok: false, detail: loaded.error instanceof Error ? loaded.error.message : String(loaded.error) }
    }
    return await loaded.clear()
}

/** The reminders the server sends; a module that did not load is a failure, so none is sent for replaced data unseen. */
async function clearSentReminders(
    loaded: { ok: true, clear: () => Promise<{ ok: true } | { ok: false, detail: string }> } | { ok: false, error: unknown },
): Promise<{ ok: true } | { ok: false, detail: string }> {
    if (loaded.ok === false) {
        console.error('Schedules: Failed to load the server reminder module:', loaded.error)
        return { ok: false, detail: loaded.error instanceof Error ? loaded.error.message : String(loaded.error) }
    }
    return await loaded.clear()
}

/** The waiting calls of paused runs; a module that did not load is a failure, so no waiting call outlives a restore unseen. */
async function clearPausedCalls(
    loaded: { ok: true, clear: () => Promise<{ ok: true } | { ok: false, detail: string }> } | { ok: false, error: unknown },
): Promise<{ ok: true } | { ok: false, detail: string }> {
    if (loaded.ok === false) {
        console.error('Schedules: Failed to load the waiting-call store:', loaded.error)
        return { ok: false, detail: loaded.error instanceof Error ? loaded.error.message : String(loaded.error) }
    }
    return await loaded.clear()
}

/** The host's reminders, cleared after the page arms; a host module that did not load is a failure, not an absent channel. */
async function clearNativeReminders(
    loaded: { ok: true, host: typeof import('src/ts/android/remindHost') } | { ok: false, error: unknown },
): Promise<{ ok: true } | { ok: false, detail: string }> {
    if (loaded.ok === false) {
        console.error('Schedules: Failed to load the reminder host:', loaded.error)
        return { ok: false, detail: 'device-reminders-load' }
    }
    try {
        return await loaded.host.clearRemindNative()
    } catch (error) {
        console.error('Schedules: Failed to clear the native reminders:', error)
        return { ok: false, detail: error instanceof Error ? error.message : String(error) }
    }
}

/**
 * The host's native due copy and live runs, cleared after the page arms. The host module loads on demand (the recovery
 * screen's static graph stays free of the channel); a host without the schedule channel answers ok. A failed load or a
 * failed clear stops the restore. The page arms are already cleared by then and the native due copy may remain until the
 * next sync, which a later restore attempt tolerates; the native copy is written only once a sender exists.
 */
async function clearNativeRuns(): Promise<{ ok: true } | { ok: false, detail: string }> {
    try {
        const host = await import('src/ts/android/schedHost')
        return await host.clearScheduledRunsNative()
    } catch (error) {
        console.error('Schedules: Failed to clear the native scheduled runs:', error)
        return { ok: false, detail: error instanceof Error ? error.message : String(error) }
    }
}

/**
 * Whether the schedule seal lifts for the end of a `.bin` import: exactly the ends where `settleDeviceConsent` lifts the seal of
 * a store that was cleared. The profile was not replaced (a refused page import, a cancelled boot import) or the boot install
 * landed and the page goes on; every other end keeps the seal, because the profile may have been replaced or the page reloads.
 */
export function scheduleSealReleased(outcome: ImportConsentOutcome): boolean {
    return outcome === 'page-refused' || outcome === 'boot-cancelled' || outcome === 'boot-installed'
}
