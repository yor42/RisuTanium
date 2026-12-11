import { describe, expect, test } from 'vitest'
import type { HomeMode, ModeState } from 'src/ts/storage/homeModes'
import { BUILT_HOME_MODES, availableHomeModes, resolveHomeMode, switcherEntries } from './homeSwitcher'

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

    test('the default (Roleplay-only) built list: Roleplay is current and built; Hybrid and Utility are held', () => {
        const entries = switcherEntries({ visibleModes: ['rp', 'hybrid', 'utility'], hideUnusedModes: false })
        expect(entries).toEqual([
            { mode: 'rp', held: false, current: true },
            { mode: 'hybrid', held: true, current: false },
            { mode: 'utility', held: true, current: false },
        ])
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

    test('RR: U12: BUILT_HOME_MODES lists Roleplay, Hybrid and Utility (the last two usable only while Utility is available)', () => {
        expect(BUILT_HOME_MODES).toEqual(['rp', 'hybrid', 'utility'])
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

const RP_HYBRID: readonly HomeMode[] = ['rp', 'hybrid']
const SHOW_ALL: ModeState = { visibleModes: ['rp', 'hybrid', 'utility'], hideUnusedModes: false }

describe('resolveHomeMode', () => {
    test('a selected mode that is shown and built wins', () => {
        expect(resolveHomeMode('hybrid', SHOW_ALL, RP_HYBRID)).toBe('hybrid')
        expect(resolveHomeMode('rp', SHOW_ALL, RP_HYBRID)).toBe('rp')
    })

    test('a selected mode that is not built falls back to the first built one', () => {
        expect(resolveHomeMode('hybrid', SHOW_ALL, ['rp'])).toBe('rp')
        expect(resolveHomeMode('utility', SHOW_ALL, RP_HYBRID)).toBe('rp')
    })

    test('a selected mode that is hidden falls back to the first shown built one', () => {
        const hidden: ModeState = { visibleModes: ['rp', 'utility'], hideUnusedModes: true }
        expect(resolveHomeMode('hybrid', hidden, RP_HYBRID)).toBe('rp')
        const rpHidden: ModeState = { visibleModes: ['hybrid', 'utility'], hideUnusedModes: true }
        expect(resolveHomeMode('rp', rpHidden, RP_HYBRID)).toBe('hybrid')
    })

    test('no selection gives the first shown built mode', () => {
        expect(resolveHomeMode(undefined, SHOW_ALL, RP_HYBRID)).toBe('rp')
        const rpHidden: ModeState = { visibleModes: ['hybrid', 'utility'], hideUnusedModes: true }
        expect(resolveHomeMode(undefined, rpHidden, RP_HYBRID)).toBe('hybrid')
    })

    test('no shown built mode gives Roleplay', () => {
        const onlyUtility: ModeState = { visibleModes: ['utility'], hideUnusedModes: true }
        expect(resolveHomeMode(undefined, onlyUtility, RP_HYBRID)).toBe('rp')
        expect(resolveHomeMode('hybrid', onlyUtility, RP_HYBRID)).toBe('rp')
    })

    test('while Roleplay is the only built mode it is kept even when hidden', () => {
        const rpHidden: ModeState = { visibleModes: ['hybrid', 'utility'], hideUnusedModes: true }
        expect(resolveHomeMode('hybrid', rpHidden, ['rp'])).toBe('rp')
        expect(resolveHomeMode(undefined, rpHidden)).toBe('rp')
    })

    test('the default built list is Roleplay only', () => {
        expect(resolveHomeMode('hybrid', SHOW_ALL)).toBe('rp')
    })
})

describe('availableHomeModes (NEW-API)', () => {
    test('Roleplay is always available; every other built mode only while Utility is', () => {
        expect(availableHomeModes(['rp', 'hybrid'], true)).toEqual(['rp', 'hybrid'])
        expect(availableHomeModes(['rp', 'hybrid'], false)).toEqual(['rp'])
        expect(availableHomeModes(['rp'], true)).toEqual(['rp'])
        expect(availableHomeModes(['hybrid'], false)).toEqual([])
        expect(availableHomeModes([], true)).toEqual([])
    })

    test('the input list is not modified', () => {
        const built: readonly HomeMode[] = ['rp', 'hybrid']
        const result = availableHomeModes(built, false)
        expect(built).toEqual(['rp', 'hybrid'])
        expect(result).not.toBe(built)
    })

    test('the real built list with Utility unavailable is Roleplay only', () => {
        expect(availableHomeModes(BUILT_HOME_MODES, false)).toEqual(['rp'])
        expect(availableHomeModes(BUILT_HOME_MODES, true)).toEqual(['rp', 'hybrid', 'utility'])
    })
})

describe('switcherEntries with a selected mode', () => {
    test('the current entry follows the selection when it is built and shown', () => {
        const entries = switcherEntries(SHOW_ALL, RP_HYBRID, [], 'hybrid')
        expect(entries.map((entry) => [entry.mode, entry.current])).toEqual([
            ['rp', false],
            ['hybrid', true],
            ['utility', false],
        ])
    })

    test('a selection that is not built leaves the first built mode current', () => {
        const entries = switcherEntries(SHOW_ALL, ['rp'], [], 'hybrid')
        expect(entries.find((entry) => entry.current)?.mode).toBe('rp')
    })

    test('a selection that is hidden leaves the first shown built mode current', () => {
        const hidden: ModeState = { visibleModes: ['rp', 'utility'], hideUnusedModes: true }
        const entries = switcherEntries(hidden, RP_HYBRID, [], 'hybrid')
        expect(entries.map((entry) => entry.mode)).toEqual(['rp', 'utility'])
        expect(entries.find((entry) => entry.current)?.mode).toBe('rp')
    })

    test('CG: an undefined selection equals the three-argument call over every state and built list', () => {
        const visibleSets: HomeMode[][] = [['rp'], ['hybrid'], ['rp', 'utility'], ['hybrid', 'utility'], ['rp', 'hybrid', 'utility']]
        for (const visibleModes of visibleSets) {
            for (const hideUnusedModes of [false, true]) {
                for (const built of [['rp'], ['rp', 'hybrid']] as HomeMode[][]) {
                    for (const navigable of [[], ['hybrid', 'utility']] as HomeMode[][]) {
                        const state: ModeState = { visibleModes, hideUnusedModes }
                        expect(switcherEntries(state, built, navigable, undefined)).toEqual(switcherEntries(state, built, navigable))
                    }
                }
            }
        }
    })

    test('a navigable mode is never current, even when selected', () => {
        const entries = switcherEntries(SHOW_ALL, ['rp'], ['hybrid', 'utility'], 'utility')
        expect(entries.find((entry) => entry.current)?.mode).toBe('rp')
    })
})
