import type { ImportConsentOutcome } from '../../../drive/deviceConsentClear'
import type { ToolGrantsClear } from '../../mcp/toolGrants'
import { clearScheduleArmsForRestore } from './scheduleState'

/**
 * The one step every profile-replacing path calls before its first clear and its commit: it disarms the reminders and
 * scheduled runs, so an arm made for the profile a restore replaces is never honoured against the restored one. A step that
 * answers `ok:false` stops the restore with nothing replaced; `ok:true` keeps the arms sealed until `release()`.
 *
 * Both imports above are type-only, so the recovery screen's module graph gains this file and `scheduleState.ts` only. Whatever
 * a later feature must also clear on a restore (a due-copy store, the pending reminders) joins here under the same result and
 * one composed `release`, so no caller changes.
 */
export async function disarmSchedulesForRestore(): Promise<ToolGrantsClear> {
    return await clearScheduleArmsForRestore()
}

/**
 * Whether the schedule seal lifts for the end of a `.bin` import: exactly the ends where `settleDeviceConsent` lifts the seal of
 * a store that was cleared. The profile was not replaced (a refused page import, a cancelled boot import) or the boot install
 * landed and the page goes on; every other end keeps the seal, because the profile may have been replaced or the page reloads.
 */
export function scheduleSealReleased(outcome: ImportConsentOutcome): boolean {
    return outcome === 'page-refused' || outcome === 'boot-cancelled' || outcome === 'boot-installed'
}
