import { blockLock, type HooksRead } from './hookRules'

/**
 * What the Hooks section offers. `edit` is the full set of controls; `repair-block` offers only the confirmed removal of a
 * corrupt block; `readonly` lists the rules and offers nothing.
 */
export type HooksUiMode = 'edit' | 'repair-block' | 'readonly'

/** Which explanation the section shows above the rules. */
export type HooksUiNote = 'none' | 'newer' | 'corrupt' | 'config' | 'settings'

export interface HooksUiState {
    mode: HooksUiMode
    note: HooksUiNote
    /** At least one corrupt rule, blocking or skipped, can be removed together ("Remove unreadable rules"). */
    canRepairRules: boolean
}

/**
 * The controls follow the lock of the block as a whole (`blockLock`) and the readability of the workspace config, never
 * `view.lock` alone: a lock that comes from single rules leaves every other rule editable.
 */
export function hooksUiState(view: HooksRead, configOk: boolean): HooksUiState {
    if (!configOk) {
        return { mode: 'readonly', note: view.lock === 'newer' ? 'newer' : 'settings', canRepairRules: false }
    }
    const block = blockLock(view)
    if (block === 'newer') {
        return { mode: 'readonly', note: 'newer', canRepairRules: false }
    }
    if (block === 'config') {
        return { mode: 'readonly', note: 'config', canRepairRules: false }
    }
    if (block === 'corrupt') {
        return { mode: 'repair-block', note: 'corrupt', canRepairRules: false }
    }
    const note: HooksUiNote = view.state !== 'locked' ? 'none' : view.lock === 'newer' ? 'newer' : view.lock === 'config' ? 'config' : 'corrupt'
    const canRepairRules = [...view.blocking, ...view.skipped].some(issue => issue.kind === 'corrupt')
    return { mode: 'edit', note, canRepairRules }
}
