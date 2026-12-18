import { describe, expect, test, vi } from 'vitest'
import { shortcutCheck, shortcutClear, shortcutSet, shortcutStatus, toFailure } from './shortcutNative'

describe('toFailure narrows what the native side serializes', () => {
    test.each([
        [{ kind: 'refused', reason: 'altGr' }, { kind: 'refused', reason: 'altGr' }],
        [{ kind: 'invalid', detail: 'bad' }, { kind: 'invalid', detail: 'bad' }],
        [{ kind: 'register', detail: 'held' }, { kind: 'register', detail: 'held' }],
        [{ kind: 'unregister', detail: 'stuck' }, { kind: 'unregister', detail: 'stuck' }],
        [{ kind: 'unavailable' }, { kind: 'unavailable' }],
    ])('%j', (raw, expected) => {
        expect(toFailure(raw)).toEqual(expected)
    })

    test('a non-object, an unknown kind and an unknown refusal become ipc', () => {
        expect(toFailure('boom')).toEqual({ kind: 'ipc', detail: 'boom' })
        expect(toFailure(undefined)).toEqual({ kind: 'ipc', detail: 'undefined' })
        expect(toFailure({ kind: 'mystery' })).toEqual({ kind: 'ipc', detail: '{"kind":"mystery"}' })
        expect(toFailure({ kind: 'refused', reason: 'newRule' })).toMatchObject({ kind: 'ipc' })
        expect(toFailure(new Error('bridge down'))).toEqual({ kind: 'ipc', detail: 'bridge down' })
    })
})

describe('the wrappers use the native command names and argument names', () => {
    test('set, clear, status and check', async () => {
        const call = vi.fn(async (command: string) => (command === 'quick_chat_shortcut_status' ? null : 'Ctrl+Shift+Space'))
        expect(await shortcutSet(call, 'x')).toBe('Ctrl+Shift+Space')
        expect(await shortcutCheck(call, 'y')).toBe('Ctrl+Shift+Space')
        await shortcutClear(call)
        expect(await shortcutStatus(call)).toBeNull()
        expect(call.mock.calls).toEqual([
            ['quick_chat_shortcut_set', { accelerator: 'x' }],
            ['quick_chat_shortcut_check', { accelerator: 'y' }],
            ['quick_chat_shortcut_clear'],
            ['quick_chat_shortcut_status'],
        ])
    })

    test('a non-text answer is an error, not a chord', async () => {
        await expect(shortcutSet(async () => 5, 'x')).rejects.toThrow()
        await expect(shortcutStatus(async () => 5)).rejects.toThrow()
    })
})
