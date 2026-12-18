/**
 * Reads one keydown into a Quick Chat accelerator, from `KeyboardEvent.code` and the ctrl/alt/shift flags. The page
 * refuses only what it can tell at once (AltGraph, the Windows key, a key outside the allowlist); the verdict on the
 * whole chord comes from the native check or set.
 */
export interface CaptureInput {
    code: string
    key: string
    keyCode: number
    ctrl: boolean
    alt: boolean
    shift: boolean
    meta: boolean
    altGraph: boolean
    composing: boolean
}

export type CaptureRefusal = 'altGr' | 'superKey' | 'key'

export type Capture =
    | { kind: 'ignore' }
    | { kind: 'leave' }
    | { kind: 'cancel' }
    | { kind: 'modifiers', ctrl: boolean, alt: boolean, shift: boolean }
    | { kind: 'refused', reason: CaptureRefusal }
    | { kind: 'accelerator', text: string }

export function captureInputOf(e: KeyboardEvent): CaptureInput {
    return {
        code: e.code,
        key: e.key,
        keyCode: e.keyCode,
        ctrl: e.ctrlKey,
        alt: e.altKey,
        shift: e.shiftKey,
        meta: e.metaKey,
        altGraph: e.getModifierState('AltGraph'),
        composing: e.isComposing,
    }
}

const MODIFIER_CODES = ['ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'ShiftLeft', 'ShiftRight']
const META_CODES = ['MetaLeft', 'MetaRight', 'OSLeft', 'OSRight']
const PUNCTUATION_CODES = [
    'Space', 'Backquote', 'Minus', 'Equal', 'BracketLeft', 'BracketRight', 'Backslash', 'Semicolon', 'Quote', 'Comma',
    'Period', 'Slash',
]

/** The key allowlist the native validation enforces (F12 is reserved for debuggers). */
export function isCapturableCode(code: string): boolean {
    if (/^Key[A-Z]$/.test(code) || /^Digit[0-9]$/.test(code)) {
        return true
    }
    const f = /^F([0-9]{1,2})$/.exec(code)
    if (f) {
        const n = Number(f[1])
        return (n >= 1 && n <= 11) || (n >= 13 && n <= 24)
    }
    return PUNCTUATION_CODES.includes(code)
}

export function readAccelerator(input: CaptureInput): Capture {
    if (input.composing || input.keyCode === 229) {
        return { kind: 'ignore' }
    }
    if (input.altGraph || input.key === 'AltGraph') {
        return { kind: 'refused', reason: 'altGr' }
    }
    if (input.meta || META_CODES.includes(input.code)) {
        return { kind: 'refused', reason: 'superKey' }
    }
    if (MODIFIER_CODES.includes(input.code)) {
        return { kind: 'modifiers', ctrl: input.ctrl, alt: input.alt, shift: input.shift }
    }
    if (!input.ctrl && !input.alt) {
        if (input.code === 'Escape' && !input.shift) {
            return { kind: 'cancel' }
        }
        if (input.code === 'Tab') {
            return { kind: 'leave' }
        }
    }
    if (!isCapturableCode(input.code)) {
        return { kind: 'refused', reason: 'key' }
    }
    const parts: string[] = []
    if (input.ctrl) parts.push('Ctrl')
    if (input.alt) parts.push('Alt')
    if (input.shift) parts.push('Shift')
    parts.push(input.code)
    return { kind: 'accelerator', text: parts.join('+') }
}

const CAP_NAMES: Record<string, string> = {
    Backquote: '`',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
}

/** Display caps of a canonical accelerator: `Ctrl+Shift+KeyJ` shows as Ctrl, Shift, J. */
export function accelCaps(accelerator: string): string[] {
    return accelerator.split('+').filter((part) => part !== '').map((part) => {
        const letter = /^Key([A-Z])$/.exec(part)
        if (letter) {
            return letter[1]
        }
        const digit = /^Digit([0-9])$/.exec(part)
        if (digit) {
            return digit[1]
        }
        return CAP_NAMES[part] ?? part
    })
}
