// @vitest-environment jsdom

/**
 * The Utility Home inside the real `HomeShell`, with the real `BUILT_HOME_MODES`: Utility shows while Utility is available
 * (a desktop transport on a store2 page), a library request switches Home to Roleplay, and nothing but a deliberate act
 * writes `lastHomeMode`.
 *
 * Classes: RR = regression reproducer (the base has no Utility Home, so a stored 'utility' resolves to Roleplay); CG =
 * compatibility guard that also passes on the base.
 *
 * REAL: `HomeShell`, `HomeRoleplay`, `HomeUtility`, `HomeTopBar`, `HomeModeSwitcher`, `MainMenu`, `homeView`, `homeMode`,
 * `homeSwitcher`. MOCKED: the stores module (reduced), the library and Realm components, the desktop transport flag, the
 * conversation engine (so the run card loads nothing real) and the Home entry actions (spies). A watcher effect records
 * every value of the stored field, so a write is visible. jsdom has no layout.
 */

import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import { get } from 'svelte/store'
import { closeManager, managerOpen, takeManagerRequest } from 'src/ts/manager/managerOpen'

vi.mock('src/ts/util', () => ({ selectFileByDom: vi.fn(async () => null) }))
import { UPSTREAM_AGREEMENT_KEY, resetUpstreamAgreementForTests } from 'src/ts/upstreamAgreement'
import { resetBackHandlersForTests } from 'src/ts/backHandlers'

const h = vi.hoisted(() => ({
    desktop: true,
    start: vi.fn(async (_target: { workspaceId?: string, presetId?: string, assistantId?: string }) => true),
    open: vi.fn(async (_id: string) => true),
    history: vi.fn(),
    editor: vi.fn(async () => true),
}))

vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => h.desktop,
}))

// The real module stays for everything but the Home actions, which are spies.
vi.mock('src/lib/Utility/hybridEntry', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/lib/Utility/hybridEntry')>()),
    startUtilityConversation: h.start,
    openHomeConversation: h.open,
    openUtilityHistory: h.history,
    openTaskPresetEditor: h.editor,
}))

// The run card reads the engine lazily; an idle engine shows no card. The fake is reactive so a test can start a run.
vi.mock('src/ts/process/utility/utilityConversation.svelte', () => {
    const state = $state({
        mode: 'utility' as string,
        runId: null as string | null,
        preparing: false,
        compacting: false,
        steps: [] as { name: string }[],
        conversationId: 'none',
    })
    return { utilityConversation: state, stopUtility: vi.fn() }
})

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
        PlaygroundStore: writable(0),
        additionalHamburgerMenu: [],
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

import { afterFlush } from 'src/ts/afterFlush'
import { utilityConversation } from 'src/ts/process/utility/utilityConversation.svelte'
import { heldUtilityPrompts } from 'src/ts/process/utility/utilityPromptHost'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import HomeShell from './HomeShell.svelte'
import { openHomeLibrary, requestHomeLibrary, showHomeLanding, startHomeView } from './homeView.svelte'
import { homeMode } from './homeMode.svelte'
import { DBState, PlaygroundStore } from 'src/ts/stores.svelte'

type Slot = Record<string, unknown>

function warm(name: string): Slot {
    return {
        type: 'character', chaId: name, name, image: '', chatPage: 0, lastInteraction: 0,
        chats: [{ id: `c-${name}`, name: `Chat-${name}`, message: [], note: '', localLore: [] }],
    }
}

type DbFields = { lastHomeMode?: unknown, visibleModes?: string[], hideUnusedModes?: boolean, characters?: Slot[] } & Record<string, unknown>

function setDb(fields: DbFields = {}): void {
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

const stored = () => (DBState.db as unknown as { lastHomeMode?: unknown }).lastHomeMode

function makeUtilityAvailable(): void {
    h.desktop = true
    setPageStorageMode({ kind: 'store2' })
}

// Saved conversations the way the engine saves them.
function conversation(id: string, updatedAt: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id,
        record: { mode: 'utility', workspaceId: null, preset: null, title: `title ${id}`, createdAt: 1, updatedAt, ...overrides },
        turns: [
            { id: `${id}u`, role: 'user', content: 'q', at: 1 },
            { id: `${id}a`, role: 'assistant', content: 'a', at: 2, state: 'done' },
        ],
    }
}

const workspaceRecord = (id: string, createdAt: number) => ({ id, name: `ws ${id}`, createdAt, files: [] })
const presetRecord = (id: string, persona?: string) => ({ id, name: `preset ${id}`, instructions: 'x', model: 'm', ...(persona === undefined ? {} : { persona }) })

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

function settle(): void {
    runFrame()
    runFrame()
    idleCallback?.()
    flushSync()
}

let watched: unknown[] = []
let stopWatching: (() => void) | undefined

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
const roleplayShown = (root: ParentNode) => library(root) !== null
const utilityShown = (root: ParentNode) => root.querySelector('[data-part="home-greeting-title"]')?.textContent === language.homeUtilityHeading
const byTestId = (root: ParentNode, id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const partsOf = (root: ParentNode, part: string) => Array.from(root.querySelectorAll<HTMLElement>(`[data-part="${part}"]`))
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
const click = (el: HTMLElement) => { el.click(); flushSync() }
const revealed = () => vi.waitFor(() => expect(scrollSpy).toHaveBeenCalledTimes(1), { timeout: 2000 })

beforeEach(() => {
    h.desktop = true
    h.start.mockReset().mockResolvedValue(true)
    h.open.mockReset().mockResolvedValue(true)
    h.history.mockReset()
    h.editor.mockReset().mockResolvedValue(true)
    homeMode.selected = undefined
    localStorage.setItem(UPSTREAM_AGREEMENT_KEY, 'accepted')
    resetUpstreamAgreementForTests()
    resetBackHandlersForTests()
    showHomeLanding()
    installSchedulers()
    scrollSpy.mockReset()
    Object.defineProperty(Element.prototype, 'scrollTo', { configurable: true, writable: true, value: scrollSpy })
    PlaygroundStore.set(0)
    setDb()
})

afterEach(async () => {
    closeManager()
    stopWatching?.()
    stopWatching = undefined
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

describe('the Utility Home parts', () => {
    test('U1 RR: a stored Utility with Utility available shows the Utility Home, with no Roleplay body and no persona chip, writing nothing', () => {
        makeUtilityAvailable()
        // The stored mode is an accessor that counts every assignment, so a same-value write is visible too.
        let assignments = 0
        let storedMode: unknown = 'utility'
        setDb()
        DBState.db = Object.defineProperties({ ...DBState.db }, {
            lastHomeMode: { enumerable: true, get: () => storedMode, set: (value: unknown) => { assignments++; storedMode = value } },
        }) as typeof DBState.db
        watchStored()
        const root = mountShell()
        settle()

        expect(assignments).toBe(0)
        expect(utilityShown(root)).toBe(true)
        expect(text(root.querySelector('[data-part="home-eyebrow"]'))).toBe(language.settingsShellModesNameUtility)
        expect(byTestId(root, 'utility-home-new')).not.toBeNull()
        expect(text(byTestId(root, 'utility-home-new'))).toBe(language.homeUtilityNew)
        expect(text(partsOf(root, 'home-tasks-panel')[0])).toContain(language.homeUtilityRecentEmpty)
        expect(byTestId(root, 'utility-home-create-preset')).not.toBeNull()
        expect(byTestId(root, 'hybrid-home-new')).toBeNull()
        expect(partsOf(root, 'home-persona-chip')).toHaveLength(0)
        expect(roleplayShown(root)).toBe(false)
        expect(watched).toEqual(['utility'])
    })

    test('U2 RR: the Playground button shows on the mid and wide bands only', () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'utility' })
        const playground = (root: ParentNode) => Array.from(root.querySelectorAll('button')).some((b) => text(b) === language.playground.playground)

        vi.stubGlobal('innerWidth', 390)
        window.dispatchEvent(new Event('resize'))
        const phone = mountShell()
        expect(utilityShown(phone)).toBe(true)
        expect(playground(phone.querySelector('[data-part="home-head"]')!)).toBe(false)
        phone.remove()

        vi.stubGlobal('innerWidth', 1200)
        const wide = mountShell()
        expect(utilityShown(wide)).toBe(true)
        expect(playground(wide.querySelector('[data-part="home-head"]')!)).toBe(true)
    })

    test('U3 RR: the five newest Utility conversations list newest first; Hybrid ones and placeholders are skipped; notes stay', () => {
        makeUtilityAvailable()
        const list: Record<string, unknown>[] = []
        for (let i = 1; i <= 7; i++) list.push(conversation(`u${i}`, i * 10))
        list.push(conversation('h1', 1000, { mode: 'hybrid' }), conversation('h2', 1100, { mode: 'hybrid' }))
        list.push(conversation('gone', 5, { workspaceId: 'missing' }))
        list.push(conversation('blank', 80, { title: 42 }))
        setDb({ lastHomeMode: 'utility', utilityConversations: list, utilityWorkspaces: [], taskPresets: [] })
        const root = mountShell()
        settle()

        const rows = partsOf(root, 'home-thread-row')
        expect(rows).toHaveLength(5)
        expect(rows.map((r) => text(r.querySelector('[data-part="home-thread-title"]')))).toEqual([
            language.utility.history.untitled, 'title u7', 'title u6', 'title u5', 'title u4',
        ])
        expect(byTestId(root, 'utility-home-all')).not.toBeNull()
    })

    test('U3 RR: a conversation whose workspace is gone keeps its note', () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'utility', utilityConversations: [conversation('gone', 5, { workspaceId: 'missing' })], utilityWorkspaces: [], taskPresets: [] })
        const root = mountShell()
        settle()
        expect(text(partsOf(root, 'home-thread-row')[0])).toContain(language.utility.history.workspaceGone)
    })

    test('U4 RR: a row tap opens that conversation, and All saved conversations opens the history', () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'utility', utilityConversations: [conversation('u1', 10)], utilityWorkspaces: [], taskPresets: [] })
        const root = mountShell()
        settle()

        click(partsOf(root, 'home-thread-row')[0])
        expect(h.open).toHaveBeenCalledExactlyOnceWith('u1')
        click(byTestId(root, 'utility-home-all')!)
        expect(h.history).toHaveBeenCalledTimes(1)
    })

    test('U5 RR: four workspace chips of five, and the first four task presets of six, persona ones included', async () => {
        makeUtilityAvailable()
        setDb({
            lastHomeMode: 'utility',
            utilityConversations: [],
            utilityWorkspaces: [1, 2, 3, 4, 5].map((n) => workspaceRecord(`w${n}`, n)),
            taskPresets: [presetRecord('p1', 'persona text'), presetRecord('p2'), presetRecord('p3'), presetRecord('p4'), presetRecord('p5'), presetRecord('p6')],
        })
        const root = mountShell()
        settle()

        const lists = partsOf(root, 'home-quick-list')
        expect(lists).toHaveLength(2)
        const workspaceChips = Array.from(lists[0].querySelectorAll('button'))
        expect(workspaceChips.map(text)).toEqual(['ws w5', 'ws w4', 'ws w3', 'ws w2'])
        const presetChips = Array.from(lists[1].querySelectorAll('button'))
        expect(presetChips.map(text)).toEqual(['preset p1', 'preset p2', 'preset p3', 'preset p4'])

        click(workspaceChips[0])
        expect(h.start).toHaveBeenLastCalledWith({ workspaceId: 'w5' })
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        click(presetChips[1])
        expect(h.start).toHaveBeenLastCalledWith({ presetId: 'p2' })
        expect(byTestId(root, 'utility-home-create-preset')).toBeNull()
    })

    test('M4 R: assistant chips start the assistant in Utility whatever its persona; a row of a gone assistant carries its note', async () => {
        makeUtilityAvailable()
        setDb({
            lastHomeMode: 'utility',
            utilityAssistants: [{ v: 1, id: 'a1', presetId: 'p1', name: 'Ann' }, { v: 1, id: 'a2', presetId: 'p2' }],
            utilityConversations: [conversation('orphan', 20, { mode: 'utility', assistantId: 'a-deleted' }), conversation('live', 10, { mode: 'utility', assistantId: 'a1' })],
            utilityWorkspaces: [],
            taskPresets: [presetRecord('p1', 'voice'), presetRecord('p2')],
        })
        const root = mountShell()
        settle()

        const chips = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-testid="home-assistant-chip"]'))
        expect(chips.map((el) => el.getAttribute('data-part'))).toEqual(['home-quick-start', 'home-quick-start'])
        expect(chips.map((el) => el.disabled)).toEqual([false, false])
        expect(chips.map(text)).toEqual(['Ann', 'preset p2'])
        click(chips[1])
        expect(h.start).toHaveBeenLastCalledWith({ assistantId: 'a2' })
        const rows = partsOf(root, 'home-thread-row')
        expect(text(rows[0])).toContain(language.utility.history.assistantGone)
        expect(text(rows[1])).not.toContain(language.utility.history.assistantGone)
    })

    test('M4 R: an assistant chip whose preset is gone is disabled with the choose-preset reason', () => {
        makeUtilityAvailable()
        setDb({
            lastHomeMode: 'utility',
            utilityAssistants: [{ v: 1, id: 'a1', presetId: 'gone', name: 'Ann' }],
            utilityConversations: [],
            utilityWorkspaces: [],
            taskPresets: [presetRecord('p1', 'voice')],
        })
        const root = mountShell()
        settle()

        const chips = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-testid="home-assistant-chip"]'))
        expect(chips.map((el) => el.disabled)).toEqual([true])
        expect(text(chips[0])).toBe(`Ann ${language.utility.manager.startAssistantChoosePreset}`)
        click(chips[0])
        expect(h.start).not.toHaveBeenCalled()
    })

    test('U6 RR: with no chips the empty note shows and Create a task preset opens the editor', () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'utility', utilityConversations: [], utilityWorkspaces: [], taskPresets: [] })
        const root = mountShell()
        settle()

        expect(root.textContent).toContain(language.homeUtilityStartEmpty)
        const create = byTestId(root, 'utility-home-create-preset')!
        expect(text(create)).toBe(language.homeUtilityCreateTaskPreset)
        click(create)
        expect(h.editor).toHaveBeenCalledTimes(1)
    })

    test('U8: Manage presets opens the manager on the presets tab in Utility mode', () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'utility' })
        const root = mountShell()
        settle()

        click(byTestId(root, 'utility-home-manage')!)

        expect(get(managerOpen)).toBe(true)
        expect(takeManagerRequest()).toEqual({ tab: 'presets', mode: 'utility' })
    })
})

describe('a library request while Utility shows', () => {
    test('U7 RR: the request switches Home to Roleplay, mounts the library, reveals it once and stores rp once', async () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'utility' })
        watchStored()
        const root = mountShell()
        expect(utilityShown(root)).toBe(true)

        openHomeLibrary()
        flushSync()
        await revealed()

        expect(roleplayShown(root)).toBe(true)
        expect(utilityShown(root)).toBe(false)
        expect(stored()).toBe('rp')
        expect(watched).toEqual(['utility', 'rp'])
    })

    test('U8 RR: with Roleplay hidden and Utility shown a library request does nothing and writes nothing', async () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'utility', visibleModes: ['hybrid', 'utility'], hideUnusedModes: true })
        watchStored()
        const root = mountShell()
        expect(utilityShown(root)).toBe(true)

        openHomeLibrary()
        flushSync()
        await afterFlush()

        expect(utilityShown(root)).toBe(true)
        expect(roleplayShown(root)).toBe(false)
        expect(scrollSpy).not.toHaveBeenCalled()
        expect(watched).toEqual(['utility'])
    })

    test('U9 RR: a shell created by a pending Studio return while Utility is remembered shows Roleplay, reveals once and stores rp', async () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'utility' })
        watchStored()
        requestHomeLibrary()
        const root = mountShell()
        await revealed()

        expect(roleplayShown(root)).toBe(true)
        expect(utilityShown(root)).toBe(false)
        expect(watched).toEqual(['utility', 'rp'])
    })
})

describe('the shell holds the Utility questions for its whole life', () => {
    test('O1 NA (a): the hold exists right after mount, before any flush', () => {
        expect(heldUtilityPrompts()).toBeNull()
        const target = document.createElement('div')
        document.body.appendChild(target)
        targets.push(target)
        instances.push(mount(HomeShell, { target }))

        expect(heldUtilityPrompts()).not.toBeNull()
    })

    test('O1 NA (b): after a flush, unmount releases the hold', async () => {
        const root = mountShell()
        expect(root).not.toBeNull()
        expect(heldUtilityPrompts()).not.toBeNull()

        await unmount(instances.pop() as never)

        expect(heldUtilityPrompts()).toBeNull()
    })

    test('O1 NA (c): mount then unmount with no flush at all still releases the hold', async () => {
        const target = document.createElement('div')
        document.body.appendChild(target)
        targets.push(target)
        const instance = mount(HomeShell, { target })
        expect(heldUtilityPrompts()).not.toBeNull()

        await unmount(instance as never)

        expect(heldUtilityPrompts()).toBeNull()
    })
})

describe('the run card inside the Utility Home', () => {
    test('U11 NA: a live Utility run of a saved conversation shows the run card in the Utility Home with that record title', async () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'utility', utilityConversations: [conversation('live', 10)], utilityWorkspaces: [], taskPresets: [] })
        const engine = utilityConversation as unknown as { mode: string, runId: string | null, conversationId: string }
        engine.mode = 'utility'
        engine.runId = 'r1'
        engine.conversationId = 'live'
        try {
            const root = mountShell()
            settle()
            // The card loads the engine lazily; let that load settle.
            await new Promise<void>((resolve) => setTimeout(resolve, 0))
            flushSync()

            expect(utilityShown(root)).toBe(true)
            const card = byTestId(root, 'utility-home-run-card')
            expect(card).not.toBeNull()
            expect(text(card!.querySelector('[data-part="home-run-title"]'))).toBe('title live')
        } finally {
            engine.runId = null
            engine.conversationId = 'none'
        }
    })
})

describe('Utility unavailable or hidden', () => {
    test('U10 CG: with Utility unavailable the stored Utility is clamped to Roleplay and nothing is written', () => {
        h.desktop = false
        setPageStorageMode({ kind: 'store2' })
        setDb({ lastHomeMode: 'utility' })
        watchStored()
        const root = mountShell()

        expect(roleplayShown(root)).toBe(true)
        expect(utilityShown(root)).toBe(false)
        expect(watched).toEqual(['utility'])
    })

    test('U10 RR: hiding Utility falls back to Roleplay without a write', () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'utility' })
        watchStored()
        const root = mountShell()
        expect(utilityShown(root)).toBe(true)

        DBState.db.visibleModes = ['rp', 'hybrid']
        DBState.db.hideUnusedModes = true
        flushSync()

        expect(roleplayShown(root)).toBe(true)
        expect(watched).toEqual(['utility'])
    })
})
