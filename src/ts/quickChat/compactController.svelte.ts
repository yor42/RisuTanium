/**
 * The Quick Chat compact view of this page: a chord press (the native unit event) shrinks the window, shows the compact
 * layer over the screens and gives it the keys; dismissing restores the window and minimizes it. The conversation, its
 * run and its draft belong to the Utility engine and `utilityDraft`; this module only owns the window and the layer, so
 * dismissing never stops or changes a run. While the layer is shown it is the topmost pattern shell, so a sheet, drawer
 * or dialog left open underneath takes no key and no focus, and its Escape is handled by a window capture listener that
 * lives exactly as long as the layer.
 */
import { tick } from 'svelte'
import { get } from 'svelte/store'
import { listen as tauriListen } from '@tauri-apps/api/event'
import { enterQuickChatConversation, openFullChat, quickChatCompactAvailable } from '../../lib/Utility/hybridEntry'
import { registerShell } from '../../lib/Nexus/pattern/patternFocus'
import { coversPage } from '../alertEscape'
import { taskShown } from '../alertTask.svelte'
import { alertStore } from '../stores.svelte'
import { isTauriDesktop } from '../tauriDesktop'
import { setCompactLayerShown } from './compactLayer'
import { compactEnter, compactLeave, QUICK_CHAT_EVENT } from './compactNative'
import { defaultCall, type NativeCall } from './shortcutNative'

export type CompactListen = (event: string, handler: () => void) => Promise<() => void>

export interface CompactDeps {
    call: NativeCall
    listen: CompactListen
    isDesktop: boolean
    /** Makes the open conversation a Hybrid one; false when the ask was declined or entry is refused. */
    enterHybrid: () => Promise<boolean>
    /** Shows the full Hybrid screen over whatever was underneath. */
    openFull: () => Promise<void>
    /** Whether a covering alert or task is shown. */
    coveringShown: () => boolean
    /** Whether the compact view may open at all (Hybrid visible, Utility available, no whole-screen flow). */
    canCompact: () => Promise<boolean>
}

export interface CompactView {
    shown: boolean
    busy: boolean
}

export interface CompactController {
    readonly view: CompactView
    start(): Promise<void>
    onPress(): Promise<void>
    /** Restores the window, minimizes it and removes the layer. */
    dismiss(): Promise<void>
    /** Restores the window without minimizing it and removes the layer, so what the page shows next stays visible. */
    restore(): Promise<void>
    /** Restores the window without minimizing and shows the full Hybrid screen. */
    openFull(): Promise<void>
    /** The one exit the hand-off of a later stage calls: 'full' opens the full chat, 'minimize' dismisses. */
    leaveCompact(kind: 'full' | 'minimize'): Promise<void>
    focusComposer(): void
}

const COMPOSER_SELECTOR = '[data-part="quick-chat-compact-input"]'

function logFailure(error: unknown): void {
    console.error(error)
}

export function createCompactController(deps: CompactDeps): CompactController {
    const view: CompactView = $state({ shown: false, busy: false })
    const shellToken = {}
    let releaseShell: (() => void) | null = null
    let started = false

    function focusComposer(): void {
        document.querySelector<HTMLElement>(COMPOSER_SELECTOR)?.focus()
    }

    function onCompactKey(event: KeyboardEvent): void {
        if (event.key !== 'Escape') {
            return
        }
        // An alert or task over the layer answers the key itself (hotkey.ts); the layer must not take it.
        if (deps.coveringShown()) {
            return
        }
        // A composing Escape belongs to the IME.
        if (event.isComposing || event.keyCode === 229) {
            return
        }
        event.preventDefault()
        event.stopPropagation()
        event.stopImmediatePropagation()
        if (!event.repeat) {
            void dismiss()
        }
    }

    function show(): void {
        // A chain field with held text commits on its own blur, which must run before the chain goes inert.
        const active = document.activeElement
        if (active instanceof HTMLElement && active !== document.body) {
            active.blur()
        }
        view.shown = true
        setCompactLayerShown(true)
        // The compact layer is opaque and full-screen at the layer level, so toasts stay unpaused above it.
        releaseShell = registerShell(shellToken, undefined, { pausesToasts: false })
        window.addEventListener('keydown', onCompactKey, true)
        void tick().then(focusComposer)
    }

    function hide(): void {
        window.removeEventListener('keydown', onCompactKey, true)
        releaseShell?.()
        releaseShell = null
        setCompactLayerShown(false)
        view.shown = false
    }

    async function leaveNative(minimize: boolean): Promise<void> {
        try {
            await compactLeave(deps.call, minimize)
        } catch (error) {
            logFailure(error)
        }
    }

    async function dismiss(): Promise<void> {
        if (!view.shown) {
            return
        }
        hide()
        await leaveNative(true)
    }

    async function restore(): Promise<void> {
        if (!view.shown) {
            return
        }
        hide()
        await leaveNative(false)
    }

    async function openFull(): Promise<void> {
        if (!view.shown) {
            return
        }
        hide()
        await leaveNative(false)
        await deps.openFull()
    }

    async function onPress(): Promise<void> {
        if (view.busy) {
            return
        }
        if (view.shown) {
            focusComposer()
            return
        }
        view.busy = true
        try {
            if (!(await deps.canCompact()) || deps.coveringShown()) {
                return
            }
            if (!(await deps.enterHybrid())) {
                return
            }
            try {
                await compactEnter(deps.call)
            } catch (error) {
                logFailure(error)
                return
            }
            // The press awaited a confirm and the window change: an alert or task may have opened since.
            if (deps.coveringShown()) {
                await leaveNative(false)
                return
            }
            show()
        } finally {
            view.busy = false
        }
    }

    async function start(): Promise<void> {
        if (!deps.isDesktop || started) {
            return
        }
        started = true
        await deps.listen(QUICK_CHAT_EVENT, () => { void onPress() })
    }

    function leaveCompact(kind: 'full' | 'minimize'): Promise<void> {
        return kind === 'full' ? openFull() : dismiss()
    }

    return { view, start, onPress, dismiss, restore, openFull, leaveCompact, focusComposer }
}

export const quickChatCompact = createCompactController({
    call: defaultCall,
    listen: (event, handler) => tauriListen(event, () => handler()),
    isDesktop: isTauriDesktop,
    enterHybrid: enterQuickChatConversation,
    openFull: openFullChat,
    coveringShown: () => coversPage(get(alertStore).type) || taskShown(),
    canCompact: quickChatCompactAvailable,
})

/** Listens for the chord press once the page has loaded. A no-op off the desktop app. */
export function startQuickChatCompact(): Promise<void> {
    return quickChatCompact.start()
}
