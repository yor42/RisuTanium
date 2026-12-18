/**
 * Typed wrappers over the four native Quick Chat shortcut commands. The call is injectable (the
 * `desktopRestart.ts` seam). A rejection is whatever the native side serialized (`ShortcutError`) or anything the
 * bridge throws; `toFailure` narrows it.
 */
import { invoke } from '@tauri-apps/api/core'

export type NativeCall = (command: string, args?: Record<string, unknown>) => Promise<unknown>

export const REFUSED_REASONS = ['superKey', 'key', 'needsCtrlOrAlt', 'altGr', 'needsSecondModifier', 'reserved'] as const
export type RefusedReason = typeof REFUSED_REASONS[number]

export type ShortcutFailure =
    | { kind: 'invalid', detail: string }
    | { kind: 'refused', reason: RefusedReason }
    | { kind: 'register', detail: string }
    | { kind: 'unregister', detail: string }
    | { kind: 'unavailable' }
    | { kind: 'ipc', detail: string }

function isRefusedReason(value: unknown): value is RefusedReason {
    return typeof value === 'string' && (REFUSED_REASONS as readonly string[]).includes(value)
}

function detailOf(value: unknown): string {
    return typeof value === 'string' ? value : ''
}

/** Narrows any rejection. A non-object, or an object the native side did not produce, becomes `ipc`. */
export function toFailure(error: unknown): ShortcutFailure {
    if (typeof error === 'object' && error !== null) {
        const { kind, reason, detail } = error as { kind?: unknown, reason?: unknown, detail?: unknown }
        switch (kind) {
            case 'invalid':
            case 'register':
            case 'unregister':
                return { kind, detail: detailOf(detail) }
            case 'refused':
                if (isRefusedReason(reason)) {
                    return { kind: 'refused', reason }
                }
                break
            case 'unavailable':
                return { kind: 'unavailable' }
        }
        if (error instanceof Error) {
            return { kind: 'ipc', detail: error.message }
        }
        return { kind: 'ipc', detail: JSON.stringify(error) ?? '' }
    }
    return { kind: 'ipc', detail: String(error) }
}

function canonicalOf(value: unknown): string {
    if (typeof value !== 'string') {
        throw new Error('the native side returned a non-text accelerator')
    }
    return value
}

export const defaultCall: NativeCall = (command, args) => invoke(command, args)

/** Registers the chord and releases the previous one. Resolves to the canonical text. */
export async function shortcutSet(call: NativeCall, accelerator: string): Promise<string> {
    return canonicalOf(await call('quick_chat_shortcut_set', { accelerator }))
}

export async function shortcutClear(call: NativeCall): Promise<void> {
    await call('quick_chat_shortcut_clear')
}

/** The registered chord, or null. */
export async function shortcutStatus(call: NativeCall): Promise<string | null> {
    const value = await call('quick_chat_shortcut_status')
    if (value === null || value === undefined) {
        return null
    }
    return canonicalOf(value)
}

/** Validates without registering. Resolves to the canonical text. */
export async function shortcutCheck(call: NativeCall, accelerator: string): Promise<string> {
    return canonicalOf(await call('quick_chat_shortcut_check', { accelerator }))
}
