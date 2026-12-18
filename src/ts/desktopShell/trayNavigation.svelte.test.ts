// @vitest-environment jsdom
/**
 * T-V3 and T-V4: what a tray item does on the page, against the real stores and the real Home functions. Only the
 * Home and Settings writes are observed through the stores they land in.
 */
import { get } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { availableHomeModes, BUILT_HOME_MODES } from 'src/lib/UI/Home/homeSwitcher'
import { switcherEntries } from 'src/lib/UI/Home/homeSwitcher'
import { homeMode } from 'src/lib/UI/Home/homeMode.svelte'
import { utilityOpen } from 'src/lib/Utility/utilityGate'
import { charGridOpen } from 'src/ts/charGridOpen'
import { studioOpen } from 'src/ts/studio/studioOpen'
import { HOME_MODES, type HomeMode } from 'src/ts/storage/homeModes'
import {
    CustomGUISettingMenuStore,
    DBState,
    OpenRealmStore,
    PlaygroundStore,
    alertStore,
    selectedCharID,
    settingsOpen,
} from 'src/ts/stores.svelte'
import {
    navigateFromTray,
    pageTrayNavigationDeps,
    parseTrayTarget,
    trayHomeModes,
    type TrayNavigationDeps,
} from './trayNavigation'

// The real stores module pulls in the whole app; the surfaces navigation reads and writes are plain stores here.
vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: {} })
    return {
        DBState: state,
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        CharEmotion: writable({}),
        CustomGUISettingMenuStore: writable(false),
        hypaV3ModalOpen: writable(false),
        OpenRealmStore: writable(false),
        PlaygroundStore: writable(0),
        selectedCharID: writable(-1),
        settingsOpen: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock('src/ts/chatShell/switchTarget.svelte', () => ({ abandonPendingSwitch: vi.fn() }))

function recorded(overrides: Partial<TrayNavigationDeps> = {}): { deps: TrayNavigationDeps, log: string[] } {
    const log: string[] = []
    const deps: TrayNavigationDeps = {
        blocked: () => false,
        homeModes: () => ['rp', 'hybrid'],
        openSettings: () => { log.push('settings') },
        goHome: (mode) => { log.push(`home ${mode}`) },
        ...overrides,
    }
    return { deps, log }
}

describe('parseTrayTarget', () => {
    test('accepts only settings and the known home modes', () => {
        expect(parseTrayTarget('settings')).toEqual({ kind: 'settings' })
        for (const mode of HOME_MODES) {
            expect(parseTrayTarget(`home:${mode}`)).toEqual({ kind: 'home', mode })
        }
        for (const bad of ['home', 'home:', 'home:other', 'Settings', 'quit', '', null, undefined, 3, { kind: 'settings' }]) {
            expect(parseTrayTarget(bad)).toBeNull()
        }
    })
})

describe('navigateFromTray', () => {
    test('runs the matching action', () => {
        const { deps, log } = recorded()
        expect(navigateFromTray('settings', deps)).toBe('navigated')
        expect(navigateFromTray('home:hybrid', deps)).toBe('navigated')
        expect(log).toEqual(['settings', 'home hybrid'])
    })

    test('an invalid target, or a mode not offered now, does nothing', () => {
        const { deps, log } = recorded()
        expect(navigateFromTray('nonsense', deps)).toBe('ignored')
        expect(navigateFromTray('home:utility', deps)).toBe('ignored')
        expect(log).toEqual([])
    })

    test('a blocking surface keeps the reveal and nothing else', () => {
        const { deps, log } = recorded({ blocked: () => true })
        expect(navigateFromTray('settings', deps)).toBe('revealed')
        expect(navigateFromTray('home:rp', deps)).toBe('revealed')
        expect(log).toEqual([])
    })
})

describe('trayHomeModes (T-V4)', () => {
    test('is the set Home offers, for every combination of shown modes and availability', () => {
        const subsets: HomeMode[][] = [['rp'], ['hybrid'], ['utility'], ['rp', 'hybrid'], ['rp', 'utility'], ['hybrid', 'utility'], [...HOME_MODES]]
        for (const hideUnusedModes of [false, true]) {
            for (const visibleModes of subsets) {
                for (const utilityAvailable of [false, true]) {
                    const state = { visibleModes, hideUnusedModes }
                    const offered = trayHomeModes(state, utilityAvailable)
                    const built = availableHomeModes(BUILT_HOME_MODES, utilityAvailable)
                    const entries = switcherEntries(state, built, [], undefined).map((entry) => entry.mode)
                    if (entries.length > 0) {
                        expect(offered, JSON.stringify({ state, utilityAvailable })).toEqual(entries.filter((mode) => built.includes(mode)).length > 0 ? entries.filter((mode) => built.includes(mode)) : ['rp'])
                    }
                    expect(offered.length).toBeGreaterThan(0)
                    for (const mode of offered) {
                        expect(mode === 'rp' || utilityAvailable).toBe(true)
                    }
                }
            }
        }
    })

    test('Roleplay is the fallback when nothing else can run', () => {
        expect(trayHomeModes({ visibleModes: ['hybrid', 'utility'], hideUnusedModes: true }, false)).toEqual(['rp'])
    })
})

describe('the page deps over the real stores', () => {
    beforeEach(() => {
        DBState.db = { visibleModes: [...HOME_MODES], hideUnusedModes: false, didFirstSetup: true, lastHomeMode: 'rp' } as typeof DBState.db
        settingsOpen.set(false)
        studioOpen.set(false)
        alertStore.set({ type: 'none', msg: '' })
        CustomGUISettingMenuStore.set(false)
    })

    afterEach(() => {
        settingsOpen.set(false)
        utilityOpen.set(false)
        charGridOpen.set(false)
        selectedCharID.set(-1)
        PlaygroundStore.set(0)
    })

    test('Settings opens the settings surface', () => {
        expect(navigateFromTray('settings', pageTrayNavigationDeps())).toBe('navigated')
        expect(get(settingsOpen)).toBe(true)
    })

    test('Home closes what lies over it, leaves the open character and remembers the mode', () => {
        settingsOpen.set(true)
        utilityOpen.set(true)
        charGridOpen.set(true)
        selectedCharID.set(3)
        PlaygroundStore.set(1)
        OpenRealmStore.set(true)
        const modes = pageTrayNavigationDeps().homeModes()
        const target = modes.find((mode) => mode !== 'rp') ?? 'rp'
        expect(navigateFromTray(`home:${target}`, pageTrayNavigationDeps())).toBe('navigated')
        expect(get(settingsOpen)).toBe(false)
        expect(get(utilityOpen)).toBe(false)
        expect(get(charGridOpen)).toBe(false)
        expect(get(selectedCharID)).toBe(-1)
        expect(get(PlaygroundStore)).toBe(0)
        expect(get(OpenRealmStore)).toBe(false)
        expect(homeMode.selected).toBe(target)
        expect(DBState.db.lastHomeMode).toBe(target)
    })

    test('an alert, Studio, the Custom GUI menu or an unfinished setup blocks navigation and changes nothing', () => {
        const blockers: Array<[string, () => void, () => void]> = [
            ['alert', () => alertStore.set({ type: 'error', msg: 'x' }), () => alertStore.set({ type: 'none', msg: '' })],
            ['studio', () => studioOpen.set(true), () => studioOpen.set(false)],
            ['custom gui', () => CustomGUISettingMenuStore.set(true), () => CustomGUISettingMenuStore.set(false)],
            ['setup', () => { DBState.db.didFirstSetup = false }, () => { DBState.db.didFirstSetup = true }],
        ]
        for (const [name, on, off] of blockers) {
            on()
            selectedCharID.set(3)
            expect(navigateFromTray('settings', pageTrayNavigationDeps()), name).toBe('revealed')
            expect(navigateFromTray('home:rp', pageTrayNavigationDeps()), name).toBe('revealed')
            expect(get(settingsOpen), name).toBe(false)
            expect(get(selectedCharID), name).toBe(3)
            off()
        }
    })
})
