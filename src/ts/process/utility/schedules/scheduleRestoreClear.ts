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
 * like a failed Node clear and leaves the Node arms as they were. Whatever a later feature must
 * also clear on a restore (a due-copy store, the pending reminders) joins here under the same result and one composed
 * `release`, so no caller changes.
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
    return { ok: true, release }
}

/**
 * Whether the schedule seal lifts for the end of a `.bin` import: exactly the ends where `settleDeviceConsent` lifts the seal of
 * a store that was cleared. The profile was not replaced (a refused page import, a cancelled boot import) or the boot install
 * landed and the page goes on; every other end keeps the seal, because the profile may have been replaced or the page reloads.
 */
export function scheduleSealReleased(outcome: ImportConsentOutcome): boolean {
    return outcome === 'page-refused' || outcome === 'boot-cancelled' || outcome === 'boot-installed'
}
