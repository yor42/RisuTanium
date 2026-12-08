import { describe, expect, test } from 'vitest'
import type { HomeMode, ModeState } from 'src/ts/storage/homeModes'
import { BUILT_HOME_MODES, switcherEntries } from './homeSwitcher'

/**
 * `switcherEntries`: the switcher's entries come from `shownModes` only. Fixtures are stored-value
 * literals, as `homeModes.test.ts` builds them.
 */

const modes = (entries: ReturnType<typeof switcherEntries>): HomeMode[] => entries.map((entry) => entry.mode)

describe('switcherEntries', () => {
    test('hiding off lists all three modes whatever the remembered set holds', () => {
        const entries = switcherEntries({ visibleModes: ['rp'], hideUnusedModes: false })
        expect(modes(entries)).toEqual(['rp', 'hybrid', 'utility'])
    })

    test('hiding on lists the remembered set', () => {
        const entries = switcherEntries({ visibleModes: ['rp', 'utility'], hideUnusedModes: true })
        expect(modes(entries)).toEqual(['rp', 'utility'])
    })

    test('stored values that are malformed fall back to all three modes', () => {
        for (const visibleModes of [undefined, null, 'rp', [], ['nope'], 5]) {
            const state = { visibleModes, hideUnusedModes: true } as unknown as ModeState
            expect(modes(switcherEntries(state))).toEqual(['rp', 'hybrid', 'utility'])
        }
        const hidingOff = { visibleModes: ['rp'], hideUnusedModes: undefined } as unknown as ModeState
        expect(modes(switcherEntries(hidingOff))).toEqual(['rp', 'hybrid', 'utility'])
    })

    test('Roleplay is current and built; Hybrid and Utility are held', () => {
        const entries = switcherEntries({ visibleModes: ['rp', 'hybrid', 'utility'], hideUnusedModes: false })
        expect(entries).toEqual([
            { mode: 'rp', held: false, current: true },
            { mode: 'hybrid', held: true, current: false },
            { mode: 'utility', held: true, current: false },
        ])
        expect(BUILT_HOME_MODES).toEqual(['rp'])
    })

    test('one shown mode gives no switcher', () => {
        for (const only of ['rp', 'hybrid', 'utility'] as const) {
            expect(switcherEntries({ visibleModes: [only], hideUnusedModes: true })).toEqual([])
        }
    })

    test('while Roleplay is the only built mode it stays listed even when shownModes omits it', () => {
        const entries = switcherEntries({ visibleModes: ['hybrid', 'utility'], hideUnusedModes: true })
        expect(entries).toEqual([
            { mode: 'rp', held: false, current: true },
            { mode: 'hybrid', held: true, current: false },
            { mode: 'utility', held: true, current: false },
        ])
    })

    test('once another mode is built, Roleplay follows shownModes', () => {
        const state: ModeState = { visibleModes: ['hybrid', 'utility'], hideUnusedModes: true }
        const entries = switcherEntries(state, ['rp', 'hybrid'])
        expect(entries).toEqual([
            { mode: 'hybrid', held: false, current: true },
            { mode: 'utility', held: true, current: false },
        ])
    })

    test('the state passed in is not modified', () => {
        const state: ModeState = { visibleModes: ['hybrid', 'utility'], hideUnusedModes: true }
        const before = JSON.stringify(state)
        switcherEntries(state)
        expect(JSON.stringify(state)).toBe(before)
    })
})

describe('a navigable mode (U12)', () => {
    const all: ModeState = { visibleModes: ['rp', 'hybrid', 'utility'], hideUnusedModes: false }

    test('CG: U12: BUILT_HOME_MODES stays Roleplay only', () => {
        expect(BUILT_HOME_MODES).toEqual(['rp'])
    })

    test('NEW-API: U12: an unbuilt navigable mode is a navigate entry: not held, not current, flagged', () => {
        expect(switcherEntries(all, undefined, ['hybrid'])).toEqual([
            { mode: 'rp', held: false, current: true },
            { mode: 'hybrid', held: false, current: false, navigable: true },
            { mode: 'utility', held: true, current: false },
        ])
    })

    test('NEW-API: #1579: Hybrid and Utility are both navigate entries when named navigable', () => {
        expect(switcherEntries(all, undefined, ['hybrid', 'utility'])).toEqual([
            { mode: 'rp', held: false, current: true },
            { mode: 'hybrid', held: false, current: false, navigable: true },
            { mode: 'utility', held: false, current: false, navigable: true },
        ])
        const hidden: ModeState = { visibleModes: ['rp', 'hybrid'], hideUnusedModes: true }
        expect(modes(switcherEntries(hidden, undefined, ['hybrid', 'utility']))).toEqual(['rp', 'hybrid'])
    })

    test('CG: U12: no navigable list, or one that does not name the mode, leaves the entries as before', () => {
        const held = [
            { mode: 'rp', held: false, current: true },
            { mode: 'hybrid', held: true, current: false },
            { mode: 'utility', held: true, current: false },
        ]
        expect(switcherEntries(all)).toEqual(held)
        expect(switcherEntries(all, undefined, [])).toEqual(held)
    })

    test('CG: U12: a built mode named as navigable is an ordinary entry, and a hidden one is not listed', () => {
        expect(switcherEntries(all, ['rp', 'hybrid'], ['hybrid'])[1]).toEqual({ mode: 'hybrid', held: false, current: false })
        const hidden: ModeState = { visibleModes: ['rp', 'utility'], hideUnusedModes: true }
        expect(modes(switcherEntries(hidden, undefined, ['hybrid']))).toEqual(['rp', 'utility'])
    })
})
