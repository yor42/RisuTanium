// @vitest-environment node
import { beforeEach, describe, expect, test, vi } from 'vitest'

/**
 * The remembered Home mode state: `beginHomeMode` reads the stored field once and never writes, and only
 * `switchHomeMode` writes, and only when the value changes. The stored field is an accessor that counts writes, so a
 * write of an identical value is still seen.
 */

//#region module mocks

const box = vi.hoisted(() => ({ stored: undefined as unknown, writes: [] as unknown[], reads: 0 }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const db = {}
    Object.defineProperty(db, 'lastHomeMode', {
        enumerable: true,
        get: () => {
            box.reads++
            return box.stored
        },
        set: (value: unknown) => {
            box.writes.push(value)
            box.stored = value
        },
    })
    return { DBState: { db } } as unknown as typeof import('src/ts/stores.svelte')
})

//#endregion

import { beginHomeMode, homeMode, switchHomeMode } from './homeMode.svelte'

beforeEach(() => {
    box.stored = undefined
    box.writes = []
    box.reads = 0
    homeMode.selected = undefined
})

describe('beginHomeMode', () => {
    test.each(['rp', 'hybrid', 'utility'] as const)('a stored %s becomes the selected mode and nothing is written', (token) => {
        box.stored = token
        beginHomeMode()
        expect(homeMode.selected).toBe(token)
        expect(box.writes).toEqual([])
        expect(box.stored).toBe(token)
    })

    test.each([
        ['absent', undefined],
        ['a token a newer build wrote', 'future-mode'],
        ['a number', 42],
        ['null', null],
        ['an empty string', ''],
    ])('%s selects nothing, writes nothing and leaves the stored value as it was', (_label, stored) => {
        box.stored = stored
        beginHomeMode()
        expect(homeMode.selected).toBeUndefined()
        expect(box.writes).toEqual([])
        expect(box.stored).toBe(stored)
    })

    test('it reads the stored field once per call', () => {
        box.stored = 'hybrid'
        beginHomeMode()
        expect(box.reads).toBe(1)
    })

    test('a second call reads afresh, so a newer stored value replaces the selection', () => {
        box.stored = 'hybrid'
        beginHomeMode()
        box.stored = 'rp'
        beginHomeMode()
        expect(homeMode.selected).toBe('rp')
        box.stored = 'future-mode'
        beginHomeMode()
        expect(homeMode.selected).toBeUndefined()
        expect(box.writes).toEqual([])
    })
})

describe('switchHomeMode', () => {
    test('a change selects the mode and writes it once', () => {
        box.stored = 'rp'
        switchHomeMode('hybrid')
        expect(homeMode.selected).toBe('hybrid')
        expect(box.writes).toEqual(['hybrid'])
        expect(box.stored).toBe('hybrid')
    })

    test('the same mode again writes nothing more', () => {
        switchHomeMode('hybrid')
        switchHomeMode('hybrid')
        expect(box.writes).toEqual(['hybrid'])
        expect(homeMode.selected).toBe('hybrid')
    })

    test('a value equal to the stored one is selected without a write', () => {
        box.stored = 'utility'
        switchHomeMode('utility')
        expect(homeMode.selected).toBe('utility')
        expect(box.writes).toEqual([])
    })

    test('a deliberate switch replaces an unknown stored token', () => {
        box.stored = 'future-mode'
        switchHomeMode('rp')
        expect(box.writes).toEqual(['rp'])
        expect(box.stored).toBe('rp')
    })

    test('switching to another mode and back writes each change', () => {
        switchHomeMode('rp')
        switchHomeMode('hybrid')
        switchHomeMode('rp')
        expect(box.writes).toEqual(['rp', 'hybrid', 'rp'])
    })
})
