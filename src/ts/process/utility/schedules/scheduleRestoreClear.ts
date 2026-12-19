import type { ImportConsentOutcome } from '../../../drive/deviceConsentClear'
import type { ToolGrantsClear } from '../../mcp/toolGrants'
import { abortScheduledRunsForRestore, convertStrandedClaims } from './scheduleClaimRegistry'
import { clearScheduleArmsForRestore } from './scheduleState'

/**
 * The one step every profile-replacing path calls before its first clear and its commit: it disarms the reminders and
 * scheduled runs, so an arm made for the profile a restore replaces is never honoured against the restored one. A step that
 * answers `ok:false` stops the restore with nothing replaced; `ok:true` keeps the arms sealed until `release()`.
 *
 * The two type imports are erased, so the recovery screen's module graph gains this file, `scheduleState.ts` and the claim
 * registry (which imports only `scheduleState.ts` and the pure ledger rules). Whatever a later feature must also clear on a
 * restore (a due-copy store, the pending reminders) joins here under the same result and one composed `release`, so no caller
 * changes.
 *
 * The clear seals and queues its step synchronously; the runs in flight are aborted right after, so a settle an abort starts queues
 * behind the clear and meets the seal. `release` lifts the seal at once and then queues the conversion of the claims whose run
 * could not finish (`failed: interrupted`): the conversion re-checks the seal in its own step, and any claim started between the
 * lift and the conversion finds the arms cleared. A clear that fails has already released itself and queues the conversion too.
 */
export async function disarmSchedulesForRestore(): Promise<ToolGrantsClear> {
    const pending = clearScheduleArmsForRestore()
    abortScheduledRunsForRestore()
    const result = await pending
    if (!result.ok) {
        void convertStrandedClaims()
        return result
    }
    const lift = result.release
    return {
        ok: true,
        release: () => {
            lift()
            void convertStrandedClaims()
        },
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
