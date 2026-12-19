import type { ImportConsentOutcome } from '../../../drive/deviceConsentClear'
import type { ToolGrantsClear } from '../../mcp/toolGrants'
import type { NodeRemindClear } from './remindArmsLocal'
import { clearScheduleArmsForRestore } from './scheduleState'

/**
 * The one step every profile-replacing path calls before its first clear and its commit: it disarms the reminders and
 * scheduled runs, so an arm made for the profile a restore replaces is never honoured against the restored one. A step that
 * answers `ok:false` stops the restore with nothing replaced; `ok:true` keeps the arms sealed until `release()`.
 *
 * The imports above other than `scheduleState` are type-only, so the recovery screen's static module graph gains this file and
 * `scheduleState.ts` only; the Node arm store is loaded on demand, before anything is cleared, so a failed load leaves the state file untouched. The
 * state clear runs first and sets the seal, which the Node clear relies on: it holds no seal of its own. A Node clear that
 * fails lifts the seal and answers `ok:false`; the state file stays cleared, which a later restore attempt tolerates. Whatever
 * a later feature must also clear on a restore (a due-copy store, the pending reminders) joins here under the same result and
 * one composed `release`, so no caller changes.
 */
export async function disarmSchedulesForRestore(): Promise<ToolGrantsClear> {
    let nodeClear: () => Promise<NodeRemindClear>
    try {
        nodeClear = (await import('./remindArmsLocal')).clearRemindArmsForRestore
    } catch (error) {
        console.error('Schedules: Failed to load the Node arm store:', error)
        return { ok: false, detail: error instanceof Error ? error.message : String(error) }
    }
    const state = await clearScheduleArmsForRestore()
    if (!state.ok) {
        return state
    }
    let node: NodeRemindClear
    try {
        node = await nodeClear()
    } catch (error) {
        node = { ok: false, detail: error instanceof Error ? error.message : String(error) }
    }
    if (node.ok === false) {
        state.release()
        return { ok: false, detail: node.detail }
    }
    return { ok: true, release: state.release }
}

/**
 * Whether the schedule seal lifts for the end of a `.bin` import: exactly the ends where `settleDeviceConsent` lifts the seal of
 * a store that was cleared. The profile was not replaced (a refused page import, a cancelled boot import) or the boot install
 * landed and the page goes on; every other end keeps the seal, because the profile may have been replaced or the page reloads.
 */
export function scheduleSealReleased(outcome: ImportConsentOutcome): boolean {
    return outcome === 'page-refused' || outcome === 'boot-cancelled' || outcome === 'boot-installed'
}
