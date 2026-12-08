import { language } from '../../lang'
import { shownModes, type ModeState } from '../../ts/storage/homeModes'
import type { PageStorageMode } from '../../ts/storage/pageStorageMode'
import { utilityOpen, utilityVisible } from './utilityGate'

/** Whether the Hybrid entries (Home row, tile, plus-sheet item) show: the Hybrid toggle is on and Utility is available. */
export function hybridEntryVisible(state: ModeState, pageMode: PageStorageMode): boolean {
    return shownModes(state).includes('hybrid') && utilityVisible(pageMode)
}

/**
 * Opens the Utility screen in `mode` (Hybrid or Utility). A live run or unsaved non-empty conversation asks first; declined,
 * or a send being prepared, changes nothing and the screen stays as it was.
 */
export async function openUtilityEntry(mode: 'hybrid' | 'utility'): Promise<boolean> {
    // Loaded on the tap: a static import makes every suite that mounts the Home menu or the plus sheet load the
    // conversation engine, which their partial store and globalApi mocks cannot satisfy. No chunk is split by it.
    const { enterUtilityMode } = await import('../../ts/process/utility/utilityConversation.svelte')
    const { alertConfirm } = await import('../../ts/alert')
    const entered = await enterUtilityMode(mode, () => alertConfirm(language.utility.newConversationConfirm))
    if (entered) {
        utilityOpen.set(true)
    }
    return entered
}

/** Opens the Utility screen in Hybrid, with the same ask as `openUtilityEntry`. */
export function openHybridEntry(): Promise<boolean> {
    return openUtilityEntry('hybrid')
}
