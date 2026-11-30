import { afterFlush } from '../afterFlush'
import { backCloseHandler, registerBackHandler } from '../backHandlers'
import { SettingsMenuIndex, settingsOpen } from '../stores.svelte'
import { cancelRiskyQuestion, riskyQuestion } from './edit/riskyConfirm.svelte'
import { returnFocusAfterClose } from './layerFocus'
import {
    closeStudio,
    closeStudioTogglePreview,
    setStudioHistoryOpen,
    setStudioPresetSheetOpen,
    setStudioRestoreSheetOpen,
    studioDetailBack,
    studioDetailBackSnapshot,
    studioScreen,
    studioViaList,
    type StudioOpener,
} from './studioScreen.svelte'

// The preview sheet's close lives with the screen state, which the combined view imports without this module's Back
// handler chain; the Back layer and every host reach it from here too.
export { closeStudioTogglePreview }

interface BackLayer {
    isOpen: () => boolean
    close: () => void
    /** What a handled press changes; defaults to `isOpen`, for a layer whose close always closes it. */
    snapshot?: () => string | boolean
}

/**
 * Registers a Back handler for one layer, only while that layer is open, from the calling component's
 * lifetime. A layer registers after the layers it sits on, so the newest open layer closes first; a
 * close that changes nothing is not a handled press and falls through to the layer below.
 */
export function registerStudioBackLayer(layer: BackLayer): void {
    $effect(() => {
        if (!layer.isOpen()) return
        return registerBackHandler(backCloseHandler({ isOpen: layer.isOpen, snapshot: layer.snapshot ?? layer.isOpen, close: layer.close }))
    })
}

function focusTargetOf(opener: StudioOpener | null): HTMLElement | null {
    if (opener?.element?.isConnected) return opener.element
    if (opener?.selector) {
        const found = document.querySelector<HTMLElement>(opener.selector)
        if (found) return found
    }
    return document.querySelector<HTMLElement>('[data-part="chat-transcript"]')
}

/**
 * Leaves Studio for the origin and hands focus back to the control that opened it. A visit a Settings link opened
 * reopens Settings at the page it left instead, and Settings places its own focus.
 */
export function leaveStudio(): void {
    // Closing the visit resets its state synchronously, so both are read first.
    const opener = studioScreen.opener
    const settingsReturn = studioScreen.settingsReturn
    closeStudio()
    if (settingsReturn !== null) {
        SettingsMenuIndex.set(settingsReturn)
        settingsOpen.set(true)
        return
    }
    // The chat surface is laid out again only after the flush that follows the close: its own release waits one
    // flush, so the opener is focused one flush later, and never while the surface is still hidden.
    void afterFlush().then(() => afterFlush()).then(() => focusTargetOf(opener)?.focus())
}

/** The Back layers of the screen, called once while the Studio root is created. */
export function installStudioBack(): void {
    registerStudioBackLayer({ isOpen: () => studioScreen.open, close: leaveStudio })
    registerStudioBackLayer({ isOpen: () => studioScreen.drawerOpen, close: closeStudioDrawer })
    registerStudioBackLayer({ isOpen: () => studioScreen.searchOpen, close: closeStudioSearch })
    registerStudioBackLayer({ isOpen: () => studioScreen.historyOpen, close: closeStudioHistory })
    // The toggle preview sheet is newest once it opens; a layer opened after it registers above it and leaves on close.
    registerStudioBackLayer({ isOpen: () => studioScreen.togglePreviewOpen, close: closeStudioTogglePreview })
    // Detail to list sits below search, the drawer, the History panel and the preview sheet, whichever of them opened
    // last: it registers only while none is open, so it is always the newest handler once they are closed. It also
    // yields to the toggle builder's editor page and to a form's detail page, whose own layers close first: both
    // re-register in one flush when a layer above them closes, and their effect order must not decide which press is
    // handled first. From an entry opened in a merged list it returns to that list, which stays a detail, so the
    // snapshot is the screen, not the layer.
    registerStudioBackLayer({
        isOpen: () => studioViaList() && !studioScreen.searchOpen && !studioScreen.drawerOpen && !studioScreen.historyOpen && !studioScreen.togglePreviewOpen && !studioScreen.toggleEditorPageOpen && !studioScreen.formDetailPageOpen,
        close: studioDetailBack,
        snapshot: studioDetailBackSnapshot,
    })
}

/**
 * The restore sheet's Back layer, called from the sheet's own initialisation. The sheet is mounted only while
 * it is open, so the layer lives exactly as long, and it registers after the History panel it opens over: Back
 * closes the sheet before the panel.
 */
export function registerStudioSheetBack(): void {
    registerStudioBackLayer({ isOpen: () => studioScreen.restoreSheetOpen, close: closeStudioRestoreSheet })
}

/** The "Manage presets" sheet's Back layer, registered from the sheet's own initialisation. */
export function registerStudioPresetSheetBack(): void {
    registerStudioBackLayer({ isOpen: () => studioScreen.presetSheetOpen, close: closeStudioPresetSheet })
}

export function closeStudioPresetSheet(): void {
    setStudioPresetSheetOpen(false)
}

/**
 * The risky confirm sheet's Back layer, called from the sheet's own initialisation. The sheet registers after the restore
 * sheet and the History panel it can open over, so Back closes it first, as Cancel; the question owns Back while pending.
 */
export function registerStudioRiskyBack(): void {
    registerStudioBackLayer({ isOpen: () => riskyQuestion() !== null, close: cancelRiskyQuestion })
}

export function closeStudioSearch(): void {
    studioScreen.searchOpen = false
}

export function closeStudioHistory(): void {
    setStudioHistoryOpen(false)
    void returnFocusAfterClose('history', () => studioScreen.historyOpen)
}

export function closeStudioDrawer(): void {
    studioScreen.drawerOpen = false
    void returnFocusAfterClose('drawer', () => studioScreen.drawerOpen)
}

export function closeStudioRestoreSheet(): void {
    setStudioRestoreSheetOpen(false)
}
