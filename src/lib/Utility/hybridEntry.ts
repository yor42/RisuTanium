import { get } from 'svelte/store'
import { language } from '../../lang'
import { charGridOpen } from '../../ts/charGridOpen'
import { studioOpen } from '../../ts/studio/studioOpen'
import { shownModes, type ModeState } from '../../ts/storage/homeModes'
import type { PageStorageMode } from '../../ts/storage/pageStorageMode'
import { closeManager, openManager } from '../../ts/manager/managerOpen'
import { bindAppDataReading, clearAppDataReading } from '../../ts/process/utility/appDataReading.svelte'
import { utilityOpen, utilityVisible } from './utilityGate'

/** Where the Utility screen lands once when it mounts: its history panel. */
export type UtilityLanding = 'history'

let pendingLanding: UtilityLanding | null = null

/** Takes the landing the last entry asked for; one-shot, so a later plain open lands nowhere in particular. */
export function takeUtilityLanding(): UtilityLanding | null {
    const landing = pendingLanding
    pendingLanding = null
    return landing
}

// The landing is set before the screen opens, so the screen reads it on mount; a plain open replaces a stale one with null.
// An entry other than the plus-sheet bind drops a binding left by an earlier screen, but only while the screen is not open:
// a re-entry onto the mounted screen keeps the binding and the target of a running reply.
function openScreen(landing: UtilityLanding | null): void {
    pendingLanding = landing
    if (!get(utilityOpen)) {
        clearAppDataReading()
    }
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

/**
 * Makes the open conversation a Hybrid one for the Quick Chat compact view, with the same ask as `openUtilityEntry`. An
 * empty, unlocked Hybrid conversation with no assistant (a new one, or one restored at boot) is bound to the default
 * assistant when there is one and it can start Hybrid (`canStartHybrid`); a conversation with turns or an assistant already is left as it is. Never opens a screen.
 */
export async function enterQuickChatConversation(): Promise<boolean> {
    const engine = await import('../../ts/process/utility/utilityConversation.svelte')
    const { alertConfirm } = await import('../../ts/alert')
    const { defaultAssistant } = await import('../../ts/process/utility/assistants/assistantModel')
    const { canStartHybrid } = await import('../../ts/process/utility/assistants/hybridPersona')
    if (!(await engine.enterUtilityMode('hybrid', () => alertConfirm(language.utility.newConversationConfirm)))) {
        return false
    }
    const conversation = engine.utilityConversation
    if (conversation.mode === 'hybrid' && conversation.turns.length === 0 && !engine.isUtilityWorkspaceLocked() && conversation.assistantId === null) {
        const assistantId = defaultAssistant()?.id
        // A default that cannot start Hybrid (no persona on its preset) is not bound: the chat opens unbound, so it reaches
        // neither the default's memory nor its folder access.
        if (assistantId !== undefined && assistantId !== null && canStartHybrid(assistantId)) {
            engine.setUtilityAssistant(assistantId)
        }
    }
    return true
}

/**
 * Whether the shortcut may open the compact view: the Hybrid entry shows (the Hybrid toggle is on and Utility is available),
 * the welcome flow is done and the Custom GUI settings menu is closed. The last two replace the whole screen, so the full
 * Hybrid screen could not be shown over them.
 */
export async function quickChatCompactAvailable(): Promise<boolean> {
    const { DBState, CustomGUISettingMenuStore } = await import('../../ts/stores.svelte')
    const { pageStorageModeStore } = await import('../../ts/storage/pageStorageMode')
    if (!DBState.db?.didFirstSetup || get(CustomGUISettingMenuStore)) {
        return false
    }
    return hybridEntryVisible({ visibleModes: DBState.db.visibleModes, hideUnusedModes: DBState.db.hideUnusedModes }, get(pageStorageModeStore))
}

/**
 * Open full chat from the compact view: closes what lies over the Utility screen, then shows it with the same conversation
 * and draft. Settings closes outright (not by its back step, which only closes a search or a sub-level first); Studio closes
 * through its own close, which writes its held fields; the grid and Playground close; an RP chat is left (it stays saved).
 */
export async function openFullChat(): Promise<void> {
    const stores = await import('../../ts/stores.svelte')
    const { closeStudio } = await import('../../ts/studio/studioScreen.svelte')
    stores.settingsOpen.set(false)
    closeManager()
    if (get(studioOpen)) {
        closeStudio()
    }
    charGridOpen.set(false)
    stores.PlaygroundStore.set(0)
    stores.selectedCharID.set(-1)
    openUtilityScreen()
}

/**
 * Leaves whatever is on screen for the Utility screen, so its holder answers the questions that wait. Resets the
 * selection as the shell's Home entry does (a restore still loading cannot select its character later, and the realm
 * store closes), then opens full chat. The roleplay chat stays saved.
 */
export async function openWaitingQuestions(): Promise<void> {
    const stores = await import('../../ts/stores.svelte')
    const { abandonPendingSwitch } = await import('../../ts/chatShell/switchTarget.svelte')
    abandonPendingSwitch()
    stores.OpenRealmStore.set(false)
    await openFullChat()
}

/**
 * Opens the Utility screen in Hybrid, with the same ask as `openUtilityEntry`. `readingChaId` is the open character the entry
 * was made from; a granted entry keeps it as the screen's app-data target, a declined one changes nothing. It names a target
 * only and grants no read.
 */
export async function openHybridEntry(options?: { readingChaId?: string }): Promise<boolean> {
    const entered = await openUtilityEntry('hybrid')
    if (entered) {
        bindAppDataReading(options?.readingChaId ?? null)
    }
    return entered
}

/** Opens the Utility screen as it was, with no landing; a landing left untaken by an earlier entry is dropped. */
export function openUtilityScreen(): void {
    openScreen(null)
}

/** What a Home start names: a workspace, a preset, or an assistant (Hybrid or Utility), whose own preset is then selected. */
export interface HomeStartTarget {
    workspaceId?: string
    presetId?: string
    assistantId?: string
}

/**
 * Optional launch controls of the Home entries. `ask` replaces the engine's confirm (the startup resume passes one that
 * always declines, so nothing is shown and nothing is replaced). `stillIdle` runs synchronously right before the screen
 * opens; false opens nothing.
 */
export interface HomeEntryOptions {
    ask?: () => Promise<boolean>
    stillIdle?: () => boolean
}

/**
 * Starts a fresh conversation in `mode` from Home and opens the screen. `workspaceId` binds that workspace (applying its
 * remembered preset the way the picker does); `presetId` selects that preset with no workspace (in Hybrid, a persona
 * preset); `assistantId` binds the assistant, in either mode, and selects its preset. A target that no longer exists, a send being prepared or a declined ask changes nothing and resolves false.
 * The ask is the engine's: only a live run or an unsaved non-empty conversation is asked about.
 */
export async function startHomeConversation(mode: 'hybrid' | 'utility', target: HomeStartTarget = {}, options: HomeEntryOptions = {}): Promise<boolean> {
    const engine = await import('../../ts/process/utility/utilityConversation.svelte')
    const { alertConfirm } = await import('../../ts/alert')
    const { homeStartTargetExists, pickUtilityWorkspace } = await import('./workspacePick')
    if (engine.utilityConversation.preparing) {
        return false
    }
    // Before New: a vanished target must neither ask nor clear anything.
    if (!homeStartTargetExists(mode, target)) {
        return false
    }
    const ask = options.ask ?? (() => alertConfirm(language.utility.newConversationConfirm))
    if (!(await engine.newUtilityConversation(ask))) {
        return false
    }
    if (!engine.setUtilityMode(mode)) {
        return false
    }
    if (target.presetId !== undefined) {
        engine.utilitySelection.presetId = target.presetId
    }
    if (target.assistantId !== undefined) {
        // A refused bind (the assistant went away or began deleting) opens nothing.
        if (!engine.setUtilityAssistant(target.assistantId)) {
            return false
        }
        const { findAssistant } = await import('../../ts/process/utility/assistants/assistantModel')
        const assistant = findAssistant(target.assistantId)
        if (assistant === undefined || assistant.presetId === null) {
            return false
        }
        engine.utilitySelection.presetId = assistant.presetId
    }
    if (target.workspaceId !== undefined && pickUtilityWorkspace(target.workspaceId) === 'refused') {
        return false
    }
    if (options.stillIdle !== undefined && !options.stillIdle()) {
        return false
    }
    openScreen(null)
    return true
}

/** Starts a fresh Hybrid conversation from Home (see `startHomeConversation`). */
export function startHybridConversation(target: HomeStartTarget = {}, options: HomeEntryOptions = {}): Promise<boolean> {
    return startHomeConversation('hybrid', target, options)
}

/** Starts a fresh Utility conversation from Home (see `startHomeConversation`). */
export function startUtilityConversation(target: { workspaceId?: string, presetId?: string, assistantId?: string } = {}): Promise<boolean> {
    return startHomeConversation('utility', target)
}

/** Opens saved conversation `id` on the screen. The engine's ask applies; declined or unavailable leaves the screen closed. */
export async function openHomeConversation(id: string, options: HomeEntryOptions = {}): Promise<boolean> {
    const engine = await import('../../ts/process/utility/utilityConversation.svelte')
    const { alertConfirm } = await import('../../ts/alert')
    if (engine.utilityConversation.preparing) {
        return false
    }
    const ask = options.ask ?? (() => alertConfirm(language.utility.history.leaveConfirm))
    const result = await engine.openUtilityConversation(id, ask)
    if (result !== 'opened') {
        return false
    }
    if (options.stillIdle !== undefined && !options.stillIdle()) {
        return false
    }
    openScreen(null)
    return true
}

/** Opens saved conversation `id` on the screen; the engine adopts the record's mode (see `openHomeConversation`). */
export function openHybridConversation(id: string): Promise<boolean> {
    return openHomeConversation(id)
}

/** Opens the Utility screen with its history panel open, changing no mode. */
export function openUtilityHistory(): void {
    openScreen('history')
}

/** Opens the manager on a new preset, led by the Hybrid start. The screen and the open conversation stay as they are. */
export async function openPersonaPresetEditor(): Promise<boolean> {
    return openManager({ tab: 'presets', mode: 'hybrid', newPreset: true })
}

/** Opens the manager on a new preset, led by the Utility start. The screen and the open conversation stay as they are. */
export async function openTaskPresetEditor(): Promise<boolean> {
    return openManager({ tab: 'presets', mode: 'utility', newPreset: true })
}
