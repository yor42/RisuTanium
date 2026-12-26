/**
 * The page side of the tray menu: which Home modes the menu offers, and what a tray item does once Rust has revealed
 * the window. Every decision is a plain function over injected deps; `pageTrayNavigationDeps` binds the real stores.
 */
import { get } from 'svelte/store'
import { BUILT_HOME_MODES, availableHomeModes } from 'src/lib/UI/Home/homeSwitcher'
import { switchHomeMode } from 'src/lib/UI/Home/homeMode.svelte'
import { showHomeLanding } from 'src/lib/UI/Home/homeView.svelte'
import { closePlainChat } from 'src/ts/plainChat'
import { utilityOpen, utilityVisible } from 'src/lib/Utility/utilityGate'
import { charGridOpen } from 'src/ts/charGridOpen'
import { abandonPendingSwitch } from 'src/ts/chatShell/switchTarget.svelte'
import { compactLayerShown } from 'src/ts/quickChat/compactLayer'
import { pageStorageModeStore } from 'src/ts/storage/pageStorageMode'
import { HOME_MODES, shownModes, type HomeMode, type ModeState } from 'src/ts/storage/homeModes'
import { studioOpen } from 'src/ts/studio/studioOpen'
import {
    CharEmotion,
    CustomGUISettingMenuStore,
    DBState,
    OpenRealmStore,
    PlaygroundStore,
    alertStore,
    hypaV3ModalOpen,
    selectedCharID,
    settingsOpen,
} from 'src/ts/stores.svelte'

export type TrayTarget = { kind: 'settings' } | { kind: 'home', mode: HomeMode }

/** The item ids Rust sends: `settings` or `home:<mode>`. Anything else is not a target. */
export function parseTrayTarget(value: unknown): TrayTarget | null {
    if (value === 'settings') {
        return { kind: 'settings' }
    }
    if (typeof value === 'string' && value.startsWith('home:')) {
        const mode = HOME_MODES.find((known) => known === value.slice('home:'.length))
        if (mode !== undefined) {
            return { kind: 'home', mode }
        }
    }
    return null
}

/**
 * The Home modes the tray lists: the modes Home shows, kept to the ones that can run now. Roleplay stays when
 * nothing else qualifies, the way Home itself falls back to it.
 */
export function trayHomeModes(state: ModeState, utilityAvailable: boolean): HomeMode[] {
    const shown = shownModes(state)
    const runnable = availableHomeModes(BUILT_HOME_MODES, utilityAvailable)
    const modes = HOME_MODES.filter((mode) => shown.includes(mode) && runnable.includes(mode))
    return modes.length > 0 ? modes : ['rp']
}

export interface TrayNavigationDeps {
    /** A surface the person must answer first (an alert, a modal, Studio, setup): navigation then only reveals. */
    blocked: () => boolean
    homeModes: () => HomeMode[]
    openSettings: () => void
    goHome: (mode: HomeMode) => void
}

export type TrayNavigationResult = 'ignored' | 'revealed' | 'navigated'

/**
 * Runs a tray item's navigation. The window is already revealed. A target that is not valid or not offered now
 * (the menu may be a moment stale) does nothing; a blocking surface is never dismissed.
 */
export function navigateFromTray(value: unknown, deps: TrayNavigationDeps): TrayNavigationResult {
    const target = parseTrayTarget(value)
    if (target === null || (target.kind === 'home' && !deps.homeModes().includes(target.mode))) {
        return 'ignored'
    }
    if (deps.blocked()) {
        return 'revealed'
    }
    if (target.kind === 'settings') {
        deps.openSettings()
    } else {
        deps.goHome(target.mode)
    }
    return 'navigated'
}

function modeStateNow(): ModeState {
    return { visibleModes: DBState.db.visibleModes, hideUnusedModes: DBState.db.hideUnusedModes }
}

export function pageTrayNavigationDeps(): TrayNavigationDeps {
    return {
        blocked: () =>
            get(alertStore).type !== 'none'
            || get(studioOpen)
            || get(CustomGUISettingMenuStore)
            || get(hypaV3ModalOpen)
            || compactLayerShown()
            || !DBState.db?.didFirstSetup,
        homeModes: () => trayHomeModes(modeStateNow(), utilityVisible(get(pageStorageModeStore))),
        openSettings: () => settingsOpen.set(true),
        goHome: (mode) => {
            // The writes of the sidebar's Home button, plus leaving the Utility screen and the character grid.
            settingsOpen.set(false)
            CharEmotion.set({})
            charGridOpen.set(false)
            utilityOpen.set(false)
            abandonPendingSwitch()
            selectedCharID.set(-1)
            PlaygroundStore.set(0)
            OpenRealmStore.set(false)
            // With Home's stores already at rest these writes notify nobody, so the plain view of a chat ends here.
            closePlainChat()
            showHomeLanding()
            switchHomeMode(mode)
        },
    }
}
