import { language } from '../../lang'
import { shownModes, type ModeState } from '../../ts/storage/homeModes'
import type { PageStorageMode } from '../../ts/storage/pageStorageMode'
import { utilityOpen, utilityVisible } from './utilityGate'

/** Where the Utility screen lands once when it mounts: its history panel or the new-persona-preset editor. */
export type UtilityLanding = 'history' | 'newPreset'

let pendingLanding: UtilityLanding | null = null

/** Takes the landing the last entry asked for; one-shot, so a later plain open lands nowhere in particular. */
export function takeUtilityLanding(): UtilityLanding | null {
    const landing = pendingLanding
    pendingLanding = null
    return landing
}

// The landing is set before the screen opens, so the screen reads it on mount; a plain open replaces a stale one with null.
function openScreen(landing: UtilityLanding | null): void {
    pendingLanding = landing
    utilityOpen.set(true)
}

/** Whether the Hybrid entries (plus-sheet item, the screen's Hybrid choice) show: the Hybrid toggle is on and Utility is available. */
export function hybridEntryVisible(state: ModeState, pageMode: PageStorageMode): boolean {
    return shownModes(state).includes('hybrid') && utilityVisible(pageMode)
}

/**
 * Opens the Utility screen in `mode` (Hybrid or Utility). A live run or unsaved non-empty conversation asks first; declined,
 * or a send being prepared, changes nothing and the screen stays as it was. `landing` asks the screen to open a panel once.
 */
export async function openUtilityEntry(mode: 'hybrid' | 'utility', landing: UtilityLanding | null = null): Promise<boolean> {
    // Loaded on the tap: a static import makes every suite that mounts the Home menu or the plus sheet load the
    // conversation engine, which their partial store and globalApi mocks cannot satisfy. No chunk is split by it.
    const { enterUtilityMode } = await import('../../ts/process/utility/utilityConversation.svelte')
    const { alertConfirm } = await import('../../ts/alert')
    const entered = await enterUtilityMode(mode, () => alertConfirm(language.utility.newConversationConfirm))
    if (entered) {
        openScreen(landing)
    }
    return entered
}

/** Opens the Utility screen in Hybrid, with the same ask as `openUtilityEntry`. */
export function openHybridEntry(): Promise<boolean> {
    return openUtilityEntry('hybrid')
}

/** Opens the Utility screen as it was, with no landing; a landing left untaken by an earlier entry is dropped. */
export function openUtilityScreen(): void {
    openScreen(null)
}

/**
 * Starts a fresh Hybrid conversation from Home and opens the screen. `workspaceId` binds that workspace (applying its
 * remembered preset the way the picker does); `presetId` selects that persona preset with no workspace. A target that
 * no longer exists, a send being prepared or a declined ask changes nothing and resolves false. The ask is the engine's:
 * only a live run or an unsaved non-empty conversation is asked about.
 */
export async function startHybridConversation(target: { workspaceId?: string, presetId?: string } = {}): Promise<boolean> {
    const engine = await import('../../ts/process/utility/utilityConversation.svelte')
    const { alertConfirm } = await import('../../ts/alert')
    const { hybridStartTargetExists, pickUtilityWorkspace } = await import('./workspacePick')
    if (engine.utilityConversation.preparing) {
        return false
    }
    // Before New: a vanished target must neither ask nor clear anything.
    if (!hybridStartTargetExists(target)) {
        return false
    }
    if (!(await engine.newUtilityConversation(() => alertConfirm(language.utility.newConversationConfirm)))) {
        return false
    }
    if (!engine.setUtilityMode('hybrid')) {
        return false
    }
    if (target.presetId !== undefined) {
        engine.utilitySelection.presetId = target.presetId
    }
    if (target.workspaceId !== undefined && pickUtilityWorkspace(target.workspaceId) === 'refused') {
        return false
    }
    openScreen(null)
    return true
}

/** Opens saved conversation `id` on the screen. The engine's ask applies; declined or unavailable leaves the screen closed. */
export async function openHybridConversation(id: string): Promise<boolean> {
    const engine = await import('../../ts/process/utility/utilityConversation.svelte')
    const { alertConfirm } = await import('../../ts/alert')
    if (engine.utilityConversation.preparing) {
        return false
    }
    const result = await engine.openUtilityConversation(id, () => alertConfirm(language.utility.history.leaveConfirm))
    if (result !== 'opened') {
        return false
    }
    openScreen(null)
    return true
}

/** Opens the Utility screen with its history panel open, changing no mode. */
export function openUtilityHistory(): void {
    openScreen('history')
}

/** Opens the Utility screen in Hybrid with the new-persona-preset editor open. */
export function openPersonaPresetEditor(): Promise<boolean> {
    return openUtilityEntry('hybrid', 'newPreset')
}
