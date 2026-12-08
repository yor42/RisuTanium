// @vitest-environment jsdom

/**
 * The compact activity grid inside the real `HomeShell` landing: present with the library, absent while the Create/Import
 * hero is the only content, and fed from `db.statics`.
 *
 * MOCKED: the module set of `HomeShell.empties.svelte.test.ts`. Elements are found by `data-part`.
 */

import { flushSync, mount, tick, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

// The hero opens the chooser through selectFileByDom; the real module pulls in the parser, which these stores mocks do not cover.
vi.mock('src/ts/util', () => ({ selectFileByDom: vi.fn(async () => [new File(['x'], 'card.png')]) }))
import { language } from 'src/lang'
import { UPSTREAM_AGREEMENT_KEY, resetUpstreamAgreementForTests } from 'src/ts/upstreamAgreement'
import { resetBackHandlersForTests } from 'src/ts/backHandlers'
import { firstIndexOf } from 'src/ts/settingsShell/settingsPages'

//#region module mocks

const createNewCharacterSpy = vi.hoisted(() => vi.fn())
const changeCharSpy = vi.hoisted(() => vi.fn())
const importCharacterSpy = vi.hoisted(() => vi.fn())
const createCharacterFromHomeSpy = vi.hoisted(() => vi.fn())

// Wraps the real action: every call is counted on entry and then runs unchanged.
vi.mock(import('./homeEmptyActions'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        createCharacterFromHome: () => {
            createCharacterFromHomeSpy()
            return actual.createCharacterFromHome()
        },
    }
})

vi.mock(import('src/ts/characterCards'), () => ({
    hubURL: 'https://hub.test',
    getRisuHub: vi.fn(() => new Promise(() => {})),
    importCharacter: importCharacterSpy,
}) as unknown as typeof import('src/ts/characterCards'))

vi.mock('src/ts/characters', () => ({
    createNewCharacter: createNewCharacterSpy,
    changeChar: changeCharSpy,
}))

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    getVersionString: vi.fn(() => 'test-version'),
    openURL: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({
        db: {
            hideRealm: false,
            realmDirectOpen: false,
            hideAllImages: false,
            characters: [],
            username: 'User',
            personas: [],
            selectedPersona: 0,
            statics: {},
        } as unknown as Record<string, unknown>,
    })
    return {
        DBState: state,
        OpenRealmStore: writable(false),
        RealmInitialOpenChar: writable(null),
        alertStore: writable({ type: 'none', msg: '' }),
        SettingsMenuIndex: writable(-1),
        settingsOpen: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock('../Realm/RealmMain.svelte', () => ({
    default: (_target: unknown) => ({ destroy: () => {} }),
}))

vi.mock('src/ts/alert', () => ({ alertError: vi.fn() }))

vi.mock('./HomeLibrary.svelte', () => ({ default: (_anchor: Comment) => {} }))

//#endregion

import HomeShell from './HomeShell.svelte'
import { showHomeLanding } from './homeView.svelte'
import { DBState, OpenRealmStore } from 'src/ts/stores.svelte'

const mounted: unknown[] = []

function mountShell(characters: object[], statics: Record<string, number>): HTMLElement {
    DBState.db = { hideRealm: false, realmDirectOpen: false, hideAllImages: false, characters, username: 'Juno', personas: [{ name: 'Juno' }], selectedPersona: 0, statics } as unknown as typeof DBState.db
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(HomeShell, { target }))
    flushSync()
    return target
}

beforeEach(() => {
    localStorage.setItem(UPSTREAM_AGREEMENT_KEY, 'accepted')
    resetUpstreamAgreementForTests()
    resetBackHandlersForTests()
    showHomeLanding()
})

afterEach(async () => {
    OpenRealmStore.set(false)
    for (const instance of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    document.body.replaceChildren()
    resetBackHandlersForTests()
    localStorage.removeItem(UPSTREAM_AGREEMENT_KEY)
    resetUpstreamAgreementForTests()
})

describe('Home activity grid', () => {
    test('with a live character the compact grid sits in the header under its own part and heading', () => {
        const root = mountShell([{ chaId: 'a', name: 'a', type: 'character' }], {})
        const section = root.querySelector('[data-part="home-activity"]')
        expect(section).not.toBeNull()
        expect(section!.querySelector('[role="img"]')).not.toBeNull()
        expect(section!.getAttribute('aria-labelledby')).toBe(section!.querySelector('h2')!.id)
    })

    test('with only the Create/Import hero there is no grid', () => {
        const root = mountShell([], {})
        expect(root.querySelector('[data-part="home-activity"]')).toBeNull()
    })

    test('the grid shows tokens recorded for today', () => {
        const now = new Date()
        const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
        const root = mountShell([{ chaId: 'a', name: 'a', type: 'character' }], { [`u2|${day}|chat|i`]: 4321 })
        expect(root.querySelector(`[data-part="home-activity"] [data-day="${day}"]`)!.getAttribute('data-level')).toBe('4')
    })
})
