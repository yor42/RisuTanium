/**
 * The Quick Chat shortcut state of this page and the only writer of its prefs. Every operation runs on one FIFO
 * chain. An operation lets a failure propagate; the chain's single sink records it, so a rejection never stops the
 * chain and never leaves the controls disabled. A prefs value changes only after the native side accepted it, except
 * that a failure at boot keeps the stored on-state: the setting stays on and reads "not active" (MC-12854).
 */
import { isTauriDesktop } from '../tauriDesktop'
import {
    defaultCall, shortcutCheck, shortcutClear, shortcutSet, shortcutStatus, toFailure,
    type NativeCall, type ShortcutFailure,
} from './shortcutNative'
import { DEFAULT_QUICK_CHAT_ACCELERATOR, readShortcutPrefs, writeShortcutPrefs } from './shortcutPrefs'

export type ErrorOrigin = 'boot' | 'user'

export interface QuickChatView {
    enabled: boolean
    accelerator: string
    /** The chord the native side holds, or null. */
    active: string | null
    /** `chord` is the accelerator the failed operation sent, which a refused rebind does not keep. */
    error: { failure: ShortcutFailure, origin: ErrorOrigin, chord: string } | null
    busy: boolean
}

export interface QuickChatDeps {
    call: NativeCall
    isDesktop: boolean
}

export interface QuickChatController {
    readonly view: QuickChatView
    start(): Promise<void>
    setEnabled(on: boolean): Promise<void>
    setChord(accelerator: string): Promise<void>
}

export function createQuickChatController(deps: QuickChatDeps): QuickChatController {
    const view: QuickChatView = $state({
        enabled: false,
        accelerator: DEFAULT_QUICK_CHAT_ACCELERATOR,
        active: null,
        error: null,
        busy: false,
    })
    let chain: Promise<void> = Promise.resolve()
    let pending = 0
    let started = false

    function enqueue(origin: ErrorOrigin, op: (attempt: (chord: string) => void) => Promise<void>): Promise<void> {
        pending++
        view.busy = true
        let attempted: string | null = null
        const record = (error: unknown) => {
            view.error = { failure: toFailure(error), origin, chord: attempted ?? view.accelerator }
        }
        chain = chain.then(() => op((chord) => { attempted = chord })).catch(record).finally(() => {
            pending--
            view.busy = pending > 0
        })
        return chain
    }

    function start(): Promise<void> {
        if (!deps.isDesktop || started) {
            return Promise.resolve()
        }
        started = true
        return enqueue('boot', async (attempt) => {
            const prefs = readShortcutPrefs()
            attempt(prefs.accelerator)
            view.enabled = prefs.enabled
            view.accelerator = prefs.accelerator
            const held = await shortcutStatus(deps.call)
            view.active = held
            if (prefs.enabled) {
                view.active = await shortcutSet(deps.call, prefs.accelerator)
            } else if (held !== null) {
                await shortcutClear(deps.call)
                view.active = null
            }
            view.error = null
        })
    }

    function setEnabled(on: boolean): Promise<void> {
        return enqueue('user', async (attempt) => {
            const previous = view.enabled
            attempt(view.accelerator)
            try {
                if (on) {
                    const canonical = await shortcutSet(deps.call, view.accelerator)
                    writeShortcutPrefs({ enabled: true, accelerator: canonical })
                    view.accelerator = canonical
                    view.active = canonical
                } else {
                    await shortcutClear(deps.call)
                    writeShortcutPrefs({ enabled: false, accelerator: view.accelerator })
                    view.active = null
                }
                view.enabled = on
                view.error = null
            } catch (error) {
                view.enabled = previous
                throw error
            }
        })
    }

    function setChord(accelerator: string): Promise<void> {
        return enqueue('user', async (attempt) => {
            attempt(accelerator)
            if (view.enabled) {
                const canonical = await shortcutSet(deps.call, accelerator)
                writeShortcutPrefs({ enabled: true, accelerator: canonical })
                view.accelerator = canonical
                view.active = canonical
            } else {
                const canonical = await shortcutCheck(deps.call, accelerator)
                writeShortcutPrefs({ enabled: false, accelerator: canonical })
                view.accelerator = canonical
            }
            view.error = null
        })
    }

    return { view, start, setEnabled, setChord }
}

export const quickChatShortcut = createQuickChatController({ call: defaultCall, isDesktop: isTauriDesktop })

/** Applies the stored choice once the page has loaded. A no-op off the desktop app. */
export function startQuickChatShortcut(): Promise<void> {
    return quickChatShortcut.start()
}
