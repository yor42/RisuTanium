import { describe, expect, test, vi } from 'vitest'

const os = vi.hoisted(() => ({ family: 'android' as string | null }))
vi.mock('@tauri-apps/plugin-os', () => ({
    type: () => {
        if (os.family === null) {
            throw new Error('no operating-system plugin')
        }
        return os.family
    },
}))

import { isAppStorageFull, isDiskFullFor } from '../appStorageFull'

const text = (n: number) => `some localized message (os error ${n})`

describe('isDiskFullFor', () => {
    // Table of [family, number, expected]; the sets are per family, never merged.
    const table: Array<[string, number, boolean]> = [
        ['android', 28, true], ['android', 122, true], ['android', 39, false], ['android', 69, false], ['android', 112, false], ['android', 1295, false],
        ['linux', 28, true], ['linux', 122, true], ['linux', 39, false], ['linux', 69, false], ['linux', 112, false],
        ['macos', 28, true], ['macos', 69, true], ['macos', 122, false], ['macos', 39, false],
        ['ios', 28, true], ['ios', 69, true], ['ios', 122, false],
        ['windows', 112, true], ['windows', 39, true], ['windows', 1295, true], ['windows', 28, false], ['windows', 122, false], ['windows', 69, false],
        ['freebsd', 28, false], ['', 28, false], ['web', 112, false],
    ]
    test.each(table)('%s os error %i -> %s', (family, number, expected) => {
        expect(isDiskFullFor(family, text(number))).toBe(expected)
        expect(isDiskFullFor(family, new Error(text(number)))).toBe(expected)
    })

    test('reads an Error that wraps the failure one level down, and no deeper', () => {
        expect(isDiskFullFor('linux', new Error('wrapper', { cause: text(28) }))).toBe(true)
        expect(isDiskFullFor('linux', new Error('wrapper', { cause: new Error(text(28)) }))).toBe(true)
        expect(isDiskFullFor('linux', new Error('a', { cause: new Error('b', { cause: text(28) }) }))).toBe(false)
    })

    test('the suffix must be numeric and at the very end', () => {
        expect(isDiskFullFor('linux', '(os error 28) then text')).toBe(false)
        expect(isDiskFullFor('linux', '(os error 280)')).toBe(false)
        expect(isDiskFullFor('linux', '(os error 2)')).toBe(false)
        expect(isDiskFullFor('linux', '(os error )')).toBe(false)
        expect(isDiskFullFor('linux', '(os error 28)  \n')).toBe(true)
        expect(isDiskFullFor('linux', 'No space left on device')).toBe(false)
    })

    test('other values are never a match', () => {
        for (const value of [null, undefined, 28, {}, new DOMException('', 'QuotaExceededError')]) {
            expect(isDiskFullFor('linux', value)).toBe(false)
        }
    })

    test('a family named like an Object property has no numbers', () => {
        expect(isDiskFullFor('constructor', text(28))).toBe(false)
        expect(isDiskFullFor('__proto__', text(28))).toBe(false)
    })
})

describe('isAppStorageFull', () => {
    test('uses the running family', () => {
        os.family = 'windows'
        expect(isAppStorageFull(text(112))).toBe(true)
        expect(isAppStorageFull(text(28))).toBe(false)
        os.family = 'android'
        expect(isAppStorageFull(text(28))).toBe(true)
    })

    test('a page without the operating-system plugin never matches', () => {
        os.family = null
        expect(isAppStorageFull(text(28))).toBe(false)
    })
})
