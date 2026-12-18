/**
 * Typed wrappers over the two native Quick Chat window commands. The page passes no geometry: the native side
 * computes every size and position, so a page cannot place or resize the window. The call is the injectable
 * `NativeCall` seam of the shortcut commands.
 */
import type { NativeCall } from './shortcutNative'

/** The part of the window the boot needs. */
export interface Maximizable {
    maximize(): Promise<void>
}

/** The unit event the native shortcut handler emits after it reveals the window. Spelled the same in Rust. */
export const QUICK_CHAT_EVENT = 'risu-quick-chat'

/** Shrinks the main window to the compact size. A repeat call only focuses the window. */
export async function compactEnter(call: NativeCall): Promise<void> {
    await call('quick_chat_compact_enter')
}

/** Restores the window the compact view replaced, and minimizes it when `minimize` is set. A no-op without a prior enter. */
export async function compactLeave(call: NativeCall, minimize: boolean): Promise<void> {
    await call('quick_chat_compact_leave', { minimize })
}

/**
 * The boot's window step: leaves a compact state a page reload left in the native side (a no-op when there is none),
 * then maximizes, then resolves. It never rejects, so the boot can await it before it applies the saved fullscreen
 * setting; with no window it resolves at once and makes no native call.
 */
export async function maximizeAtBoot(window: Maximizable | null, call: NativeCall): Promise<void> {
    if (window === null) {
        return
    }
    try {
        await compactLeave(call, false)
    } catch (error) {
        console.error(error)
    }
    try {
        await window.maximize()
    } catch (error) {
        console.error(error)
    }
}
