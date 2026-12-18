/**
 * The Quick Chat global shortcut choice of this device. It lives only in localStorage, outside the `.rtb` ui-prefs
 * allowlist, because a chord belongs to the machine and to the other apps on it. An absent, unparsable or ill-typed
 * value reads as the defaults and is never rewritten.
 */
export const QUICK_CHAT_SHORTCUT_KEY = 'risutanium.quickChat.shortcut'

export const DEFAULT_QUICK_CHAT_ACCELERATOR = 'Ctrl+Shift+Space'

export interface ShortcutPrefs {
    enabled: boolean
    accelerator: string
}

/** The spelling the native side returns is `Ctrl+Alt+Shift+<Code>`, which this pattern covers. */
const ACCELERATOR_PATTERN = /^[A-Za-z0-9+]{1,64}$/

function defaults(): ShortcutPrefs {
    return { enabled: false, accelerator: DEFAULT_QUICK_CHAT_ACCELERATOR }
}

export function readShortcutPrefs(): ShortcutPrefs {
    try {
        const raw = localStorage.getItem(QUICK_CHAT_SHORTCUT_KEY)
        if (raw === null) {
            return defaults()
        }
        const parsed: unknown = JSON.parse(raw)
        if (typeof parsed !== 'object' || parsed === null) {
            return defaults()
        }
        const { enabled, accelerator } = parsed as { enabled?: unknown, accelerator?: unknown }
        if (typeof enabled !== 'boolean' || typeof accelerator !== 'string' || !ACCELERATOR_PATTERN.test(accelerator)) {
            return defaults()
        }
        return { enabled, accelerator }
    } catch {
        return defaults()
    }
}

export function writeShortcutPrefs(prefs: ShortcutPrefs): void {
    try {
        localStorage.setItem(QUICK_CHAT_SHORTCUT_KEY, JSON.stringify({ enabled: prefs.enabled, accelerator: prefs.accelerator }))
    } catch {
        // The current session can continue when device storage is unavailable.
    }
}
