import { describe, expect, test } from 'vitest'
import { accelCaps, readAccelerator, type CaptureInput } from './chordCapture'

function input(over: Partial<CaptureInput>): CaptureInput {
    return {
        code: 'KeyA', key: 'a', keyCode: 65, ctrl: false, alt: false, shift: false, meta: false, altGraph: false,
        composing: false, ...over,
    }
}

describe('V3 chord capture', () => {
    test('the code and the flags give the accelerator in the fixed modifier order', () => {
        expect(readAccelerator(input({ code: 'Space', key: ' ', ctrl: true, shift: true })))
            .toEqual({ kind: 'accelerator', text: 'Ctrl+Shift+Space' })
        expect(readAccelerator(input({ code: 'F9', key: 'F9', shift: true, alt: true, ctrl: true })))
            .toEqual({ kind: 'accelerator', text: 'Ctrl+Alt+Shift+F9' })
        expect(readAccelerator(input({ code: 'Digit1', key: '!', alt: true, shift: true })))
            .toEqual({ kind: 'accelerator', text: 'Alt+Shift+Digit1' })
    })

    test('AltGraph is refused at once, through the state flag or the key', () => {
        expect(readAccelerator(input({ altGraph: true, ctrl: true, alt: true }))).toEqual({ kind: 'refused', reason: 'altGr' })
        expect(readAccelerator(input({ code: 'AltRight', key: 'AltGraph' }))).toEqual({ kind: 'refused', reason: 'altGr' })
    })

    test('the Windows key is refused, held alone or with a key', () => {
        expect(readAccelerator(input({ code: 'MetaLeft', key: 'Meta', meta: true }))).toEqual({ kind: 'refused', reason: 'superKey' })
        expect(readAccelerator(input({ meta: true, ctrl: true }))).toEqual({ kind: 'refused', reason: 'superKey' })
    })

    test('a code outside the allowlist is refused as key', () => {
        for (const code of ['F12', 'Enter', 'ArrowUp', 'Numpad1', 'CapsLock', 'F25']) {
            expect(readAccelerator(input({ code, ctrl: true })), code).toEqual({ kind: 'refused', reason: 'key' })
        }
    })

    test('composing input and keyCode 229 are ignored', () => {
        expect(readAccelerator(input({ composing: true }))).toEqual({ kind: 'ignore' })
        expect(readAccelerator(input({ keyCode: 229 }))).toEqual({ kind: 'ignore' })
    })

    test('Escape cancels, Tab leaves and a modifier alone shows what is held', () => {
        expect(readAccelerator(input({ code: 'Escape', key: 'Escape' }))).toEqual({ kind: 'cancel' })
        expect(readAccelerator(input({ code: 'Tab', key: 'Tab' }))).toEqual({ kind: 'leave' })
        expect(readAccelerator(input({ code: 'ControlLeft', key: 'Control', ctrl: true })))
            .toEqual({ kind: 'modifiers', ctrl: true, alt: false, shift: false })
        expect(readAccelerator(input({ code: 'ShiftRight', key: 'Shift', ctrl: true, shift: true })))
            .toEqual({ kind: 'modifiers', ctrl: true, alt: false, shift: true })
    })

    test('display caps', () => {
        expect(accelCaps('Ctrl+Shift+Space')).toEqual(['Ctrl', 'Shift', 'Space'])
        expect(accelCaps('Ctrl+Alt+Shift+KeyJ')).toEqual(['Ctrl', 'Alt', 'Shift', 'J'])
        expect(accelCaps('Alt+Shift+Digit1')).toEqual(['Alt', 'Shift', '1'])
        expect(accelCaps('Ctrl+Shift+BracketLeft')).toEqual(['Ctrl', 'Shift', '['])
    })
})
