// @vitest-environment jsdom

/**
 * The mode frame of the real `HomeShell`: Home shows the remembered mode clamped to the modes that are shown and built,
 * reads the stored value once per creation and never writes it back; only a pill tap writes. While Roleplay is the only
 * built mode every stored value shows Roleplay. A second built mode is faked through `BUILT_HOME_MODES` so the frame can
 * be driven before any such mode exists.
 *
 * Classes: G = compatibility guard that holds with and without the change; R = regression reproducer (the base ignores
 * the stored field and always renders Roleplay); S = specification of the new frame that needs a second built mode to set up; D = diagnostic that pins the per-Roleplay-Home state choice.
 *
 * REAL: `HomeShell`, `HomeRoleplay`, `HomeTopBar`, `HomeModeSwitcher`, `MainMenu`, `homeView`, `homeMode`.
 * MOCKED: the module set of `HomeShell.deferredLibrary.svelte.test.ts`, plus `BUILT_HOME_MODES` read through a getter
 * over a hoisted box. A watcher effect records every value the stored field takes, so a write is visible.
 */

import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { HomeMode } from 'src/ts/storage/homeModes'
import { language } from 'src/lang'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'

// The hero opens the chooser through selectFileByDom; the real module pulls in the parser, which these stores mocks do not cover.
vi.mock('src/ts/util', () => ({ selectFileByDom: vi.fn(async () => null) }))
import { UPSTREAM_AGREEMENT_KEY, resetUpstreamAgreementForTests } from 'src/ts/upstreamAgreement'
import { resetBackHandlersForTests } from 'src/ts/backHandlers'

//#region module mocks

const box = vi.hoisted(() => ({ built: ['rp'] as string[], desktop: true }))

// Hybrid counts as built only while Utility is available: a desktop transport on a store2 page.
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => box.desktop,
}))

vi.mock('./homeSwitcher', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./homeSwitcher')>()),
    get BUILT_HOME_MODES() {
        return box.built as HomeMode[]
    },
}))

vi.mock(import('src/ts/characterCards'), () => ({
    hubURL: 'https://hub.test',
    getRisuHub: vi.fn(() => new Promise(() => {})),
    importCharacter: vi.fn(),
}) as unknown as typeof import('src/ts/characterCards'))

vi.mock('src/ts/characters', () => ({
    createNewCharacter: vi.fn(),
    changeChar: vi.fn(),
    getCharImage: vi.fn(async () => ''),
    archivedMemberIds: () => [],
    changeCharGeneration: () => 0,
    supersedeChangeChar: vi.fn(),
}))

vi.mock('src/ts/characterPick', () => ({
    changeCharOrAlert: vi.fn(async () => 'selected'),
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
        } as unknown as Record<string, unknown>,
    })
    return {
        DBState: state,
        OpenRealmStore: writable(false),
        RealmInitialOpenChar: writable(null),
        alertStore: writable({ type: 'none', msg: '' }),
        SettingsMenuIndex: writable(-1),
        settingsOpen: writable(false),
        sideBarStore: writable(false),
        selectedCharID: writable(-1),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock('../Realm/RealmMain.svelte', () => ({
    default: (_target: unknown) => ({ destroy: () => {} }),
}))

vi.mock('src/ts/alert', () => ({ alertError: vi.fn() }))

vi.mock('./HomeLibrary.svelte', () => ({
    default: (anchor: Comment) => {
        const root = document.createElement('div')
        root.setAttribute('data-testid', 'library-stub')
        anchor.parentNode!.insertBefore(root, anchor)
    },
}))

//#endregion

import HomeShell from './HomeShell.svelte'
import { requestHomeLibrary, showHomeLanding, startHomeView } from './homeView.svelte'
import { homeMode, switchHomeMode } from './homeMode.svelte'
import { DBState, OpenRealmStore } from 'src/ts/stores.svelte'

type Slot = Record<string, unknown>

function warm(name: string): Slot {
    return {
        type: 'character', chaId: name, name, image: '', chatPage: 0, lastInteraction: 0,
        chats: [{ id: `c-${name}`, name: `Chat-${name}`, message: [], note: '', localLore: [] }],
    }
}

/** Installs a database; the mode fields are written only when given, so an absent stored mode is truly absent. */
function setDb(fields: { lastHomeMode?: unknown; visibleModes?: string[]; hideUnusedModes?: boolean } = {}): void {
    DBState.db = {
        hideRealm: false,
        realmDirectOpen: false,
        hideAllImages: false,
        characters: [warm('a'), warm('b'), warm('c')],
        username: 'Juno',
        personas: [{ name: 'Juno' }],
        selectedPersona: 0,
        ...fields,
    } as unknown as typeof DBState.db
}

const hasStored = () => Object.hasOwn(DBState.db, 'lastHomeMode') && 'lastHomeMode' in DBState.db
const stored = () => (DBState.db as unknown as { lastHomeMode?: unknown }).lastHomeMode

//#region fake schedulers

let frames = new Map<number, () => void>()
let nextFrame = 1
let idleCallback: (() => void) | null = null
const scrollSpy = vi.fn()

function installSchedulers(): void {
    frames = new Map()
    nextFrame = 1
    idleCallback = null
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => {
        const id = nextFrame++
        frames.set(id, callback)
        return id
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
        frames.delete(id)
    })
    vi.stubGlobal('requestIdleCallback', vi.fn((callback: () => void) => {
        idleCallback = callback
        return 7
    }))
    vi.stubGlobal('cancelIdleCallback', vi.fn())
}

function runFrame(): void {
    const due = Array.from(frames.entries())
    frames.clear()
    for (const [, callback] of due) callback()
    flushSync()
}

function fireIdle(): void {
    idleCallback?.()
    flushSync()
}

/** The frames and the idle callback that mount the deferred library. */
function settle(): void {
    runFrame()
    runFrame()
    fireIdle()
}

//#endregion

//#region the stored-value watcher

let watched: unknown[] = []
let stopWatching: (() => void) | undefined

/** Records the value of the stored field now and after every change; a write of a new value shows up as an entry. */
function watchStored(): void {
    stopWatching?.()
    watched = []
    stopWatching = $effect.root(() => {
        $effect(() => {
            watched.push((DBState.db as unknown as { lastHomeMode?: unknown }).lastHomeMode)
        })
    })
    flushSync()
}

//#endregion

const instances: unknown[] = []
const targets: HTMLElement[] = []

function mountShell(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    targets.push(target)
    instances.push(mount(HomeShell, { target }))
    flushSync()
    return target
}

const library = (root: ParentNode) => root.querySelector('[data-part="home-library"]')
// The greeting title part exists on both Homes, so the Roleplay marker is the library section (the fixture has characters)
// and the Hybrid marker is the greeting title carrying the Hybrid heading.
const greeting = library
const hybridShown = (root: ParentNode) => root.querySelector('[data-part="home-greeting-title"]')?.textContent === language.homeHybridHeading
const chip = (root: ParentNode) => root.querySelector('[data-part="home-persona-chip"]')
const topbar = (root: ParentNode) => root.querySelector('[data-part="home-topbar"]')
const stubs = (root: ParentNode) => root.querySelectorAll('[data-testid="library-stub"]')
const placeholderOf = (root: ParentNode) => root.querySelector('[data-part="home-library-placeholder"]')
const radios = (root: ParentNode, mode: string) => Array.from(root.querySelectorAll<HTMLElement>(`[data-part="home-mode-option"][data-mode="${mode}"]`))
const checkedModes = (root: ParentNode) => ['rp', 'hybrid', 'utility'].filter((mode) => {
    const found = radios(root, mode)
    return found.length > 0 && found.every((el) => el.getAttribute('aria-checked') === 'true')
})
const tap = (root: ParentNode, mode: string) => { radios(root, mode)[0].click(); flushSync() }

beforeEach(() => {
    box.built = ['rp']
    box.desktop = true
    homeMode.selected = undefined
    localStorage.setItem(UPSTREAM_AGREEMENT_KEY, 'accepted')
    resetUpstreamAgreementForTests()
    resetBackHandlersForTests()
    showHomeLanding()
    installSchedulers()
    scrollSpy.mockReset()
    Object.defineProperty(Element.prototype, 'scrollTo', { configurable: true, writable: true, value: scrollSpy })
    setDb()
})

afterEach(async () => {
    stopWatching?.()
    stopWatching = undefined
    OpenRealmStore.set(false)
    for (const instance of instances.splice(0)) {
        await unmount(instance as never).catch(() => {})
    }
    targets.splice(0).forEach((t) => t.remove())
    document.body.replaceChildren()
    resetBackHandlersForTests()
    showHomeLanding()
    startHomeView()
    delete (Element.prototype as { scrollTo?: unknown }).scrollTo
    vi.unstubAllGlobals()
    resetPageStorageModeForTests()
    localStorage.removeItem(UPSTREAM_AGREEMENT_KEY)
    resetUpstreamAgreementForTests()
})

describe('while Roleplay is the only built mode', () => {
    test('G: an absent stored mode shows Roleplay and the field stays absent after frames and idle', () => {
        const root = mountShell()
        expect(hasStored()).toBe(false)
        settle()

        expect(greeting(root)).not.toBeNull()
        expect(library(root)).not.toBeNull()
        expect(chip(root)).not.toBeNull()
        expect(checkedModes(root)).toEqual(['rp'])
        expect(Object.hasOwn(DBState.db, 'lastHomeMode')).toBe(false)
        expect('lastHomeMode' in DBState.db).toBe(false)
    })

    test.each([
        ['hybrid', 'hybrid'],
        ['utility', 'utility'],
        ['an unknown token', 'future-mode'],
        ['a number', 42],
    ])('G: with %s stored, Home shows Roleplay and the stored value is unchanged after frames and idle', (_label, value) => {
        setDb({ lastHomeMode: value })
        watchStored()
        const root = mountShell()
        settle()

        expect(greeting(root)).not.toBeNull()
        expect(library(root)).not.toBeNull()
        expect(chip(root)).not.toBeNull()
        expect(checkedModes(root)).toEqual(['rp'])
        expect(stored()).toBe(value)
        expect(watched).toEqual([value])
    })

    test('G: Roleplay stays shown when the stored mode is hybrid and Roleplay is hidden', () => {
        setDb({ lastHomeMode: 'hybrid', visibleModes: ['hybrid', 'utility'], hideUnusedModes: true })
        const root = mountShell()
        expect(greeting(root)).not.toBeNull()
        expect(stored()).toBe('hybrid')
    })
})

describe('with a second built mode', () => {
    beforeEach(() => {
        box.built = ['rp', 'hybrid']
        setPageStorageMode({ kind: 'store2' })
    })

    test('R: a stored Hybrid opens a Home with no Roleplay body, the thumb on Hybrid and no persona chip', () => {
        setDb({ lastHomeMode: 'hybrid' })
        const root = mountShell()
        settle()

        expect(topbar(root)).not.toBeNull()
        expect(hybridShown(root)).toBe(true)
        expect(greeting(root)).toBeNull()
        expect(library(root)).toBeNull()
        expect(chip(root)).toBeNull()
        expect(stubs(root)).toHaveLength(0)
        expect(checkedModes(root)).toEqual(['hybrid'])
    })

    test.each([
        ['an unknown token', 'future-mode'],
        ['a number', 42],
        ['null', null],
    ])('G: %s opens Roleplay and is left as stored', (_label, value) => {
        setDb({ lastHomeMode: value })
        watchStored()
        const root = mountShell()
        settle()

        expect(greeting(root)).not.toBeNull()
        expect(chip(root)).not.toBeNull()
        expect(checkedModes(root)).toEqual(['rp'])
        expect(stored()).toBe(value)
        expect(watched).toEqual([value])
    })

    test('G: an absent stored mode opens Roleplay and the field stays absent', () => {
        const root = mountShell()
        settle()

        expect(greeting(root)).not.toBeNull()
        expect(checkedModes(root)).toEqual(['rp'])
        expect(Object.hasOwn(DBState.db, 'lastHomeMode')).toBe(false)
        expect('lastHomeMode' in DBState.db).toBe(false)
    })

    test('R: tapping Roleplay from a Hybrid start renders Roleplay and writes rp once', () => {
        setDb({ lastHomeMode: 'hybrid' })
        watchStored()
        const root = mountShell()
        expect(greeting(root)).toBeNull()

        tap(root, 'rp')

        expect(greeting(root)).not.toBeNull()
        expect(chip(root)).not.toBeNull()
        expect(checkedModes(root)).toEqual(['rp'])
        expect(stored()).toBe('rp')
        expect(watched).toEqual(['hybrid', 'rp'])
    })

    test('R: tapping Hybrid from Roleplay writes hybrid and drops the Roleplay body; tapping it again writes nothing', () => {
        setDb({ lastHomeMode: 'rp' })
        watchStored()
        const root = mountShell()
        expect(greeting(root)).not.toBeNull()

        tap(root, 'hybrid')
        expect(greeting(root)).toBeNull()
        expect(chip(root)).toBeNull()
        expect(stored()).toBe('hybrid')

        tap(root, 'hybrid')
        expect(stored()).toBe('hybrid')
        expect(watched).toEqual(['rp', 'hybrid'])
    })

    test('S: hiding the shown mode falls back to Roleplay without writing, and un-hiding brings the remembered mode back with no write', () => {
        setDb({ lastHomeMode: 'hybrid' })
        watchStored()
        const root = mountShell()
        expect(greeting(root)).toBeNull()

        DBState.db.visibleModes = ['rp', 'utility']
        DBState.db.hideUnusedModes = true
        flushSync()
        expect(greeting(root)).not.toBeNull()
        expect(chip(root)).not.toBeNull()
        expect(stored()).toBe('hybrid')

        DBState.db.hideUnusedModes = false
        flushSync()
        expect(greeting(root)).toBeNull()
        expect(chip(root)).toBeNull()
        expect(checkedModes(root)).toEqual(['hybrid'])
        expect(stored()).toBe('hybrid')
        expect(watched).toEqual(['hybrid'])
    })

    test('S: a write to the stored field from outside after creation does not switch the open Home', () => {
        setDb({ lastHomeMode: 'hybrid' })
        const root = mountShell()
        expect(greeting(root)).toBeNull()

        DBState.db.lastHomeMode = 'rp'
        flushSync()
        expect(greeting(root)).toBeNull()
        expect(checkedModes(root)).toEqual(['hybrid'])
    })

    test('S: every creation reads the stored mode afresh', async () => {
        setDb({ lastHomeMode: 'hybrid' })
        const first = mountShell()
        expect(greeting(first)).toBeNull()
        await unmount(instances.pop() as never)
        targets.pop()?.remove()

        DBState.db.lastHomeMode = 'rp'
        const second = mountShell()
        expect(greeting(second)).not.toBeNull()
    })
})

describe('the persona chip in the phone band', () => {
    const originalInnerWidth = window.innerWidth

    beforeEach(() => {
        box.built = ['rp', 'hybrid']
        setPageStorageMode({ kind: 'store2' })
        Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 400 })
    })

    afterEach(() => {
        Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: originalInnerWidth })
    })

    test('R: a stored Hybrid shows no persona chip anywhere in the phone band', () => {
        setDb({ lastHomeMode: 'hybrid' })
        const root = mountShell()
        settle()

        expect(topbar(root)).not.toBeNull()
        expect(checkedModes(root)).toEqual(['hybrid'])
        expect(chip(root)).toBeNull()
    })

    test('G: a stored Roleplay shows the persona chip in the phone band', () => {
        setDb({ lastHomeMode: 'rp' })
        const root = mountShell()
        settle()

        expect(checkedModes(root)).toEqual(['rp'])
        expect(chip(root)).not.toBeNull()
    })
})

describe('the per-Roleplay-Home state', () => {
    beforeEach(() => {
        box.built = ['rp', 'hybrid']
        setPageStorageMode({ kind: 'store2' })
    })

    test('D: a round trip rp, hybrid, rp re-creates Roleplay: the library placeholder is back and the stub waits for frames and idle', () => {
        setDb({ lastHomeMode: 'rp' })
        const root = mountShell()
        settle()
        expect(stubs(root)).toHaveLength(1)
        expect(placeholderOf(root)).toBeNull()

        switchHomeMode('hybrid')
        flushSync()
        expect(stubs(root)).toHaveLength(0)
        expect(library(root)).toBeNull()

        switchHomeMode('rp')
        flushSync()
        expect(greeting(root)).not.toBeNull()
        expect(placeholderOf(root)).not.toBeNull()
        expect(stubs(root)).toHaveLength(0)

        settle()
        expect(stubs(root)).toHaveLength(1)
        expect(placeholderOf(root)).toBeNull()
    })

    test('D: a Studio-return reveal happens once for the shell and a re-created Roleplay Home does not repeat it', async () => {
        setDb({ lastHomeMode: 'rp' })
        requestHomeLibrary()
        const root = mountShell()
        await vi.waitFor(() => expect(scrollSpy).toHaveBeenCalledTimes(1), { timeout: 5000 })
        expect(stubs(root)).toHaveLength(1)

        switchHomeMode('hybrid')
        flushSync()
        switchHomeMode('rp')
        flushSync()
        await Promise.resolve()
        await Promise.resolve()
        flushSync()

        expect(greeting(root)).not.toBeNull()
        expect(placeholderOf(root)).not.toBeNull()
        expect(stubs(root)).toHaveLength(0)
        expect(scrollSpy).toHaveBeenCalledTimes(1)
    })
})
