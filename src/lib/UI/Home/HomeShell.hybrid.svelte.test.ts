// @vitest-environment jsdom

/**
 * The Hybrid Home inside the real `HomeShell`, with the real `BUILT_HOME_MODES`: Hybrid shows while Utility is available
 * (a desktop transport on a store2 page) and a Hybrid Home request for the library switches Home to Roleplay.
 *
 * Classes: R = regression reproducer (the base has no Hybrid branch, so a stored Hybrid shows Roleplay and a library request
 * on Hybrid reveals nothing); G = compatibility guard that also passes on the base (a clamp writes
 * nothing); N = specification of the new frame whose value is the scratch mutants it kills (T38 is not a base reproducer: its
 * no-write half passes on the base); D = diagnostic of the reactive path.
 *
 * The contract pinned here is the one writer of `lastHomeMode`: only `switchHomeMode`, on a deliberate act (the pill, or a
 * library request after creation while Hybrid is resolved and Roleplay is shown). Boot, a clamp, an unavailable Utility, a
 * hidden Roleplay and a shell created after the request counter was raised write nothing.
 *
 * REAL: `HomeShell`, `HomeRoleplay`, `HomeHybrid`, `HomeTopBar`, `HomeModeSwitcher`, `MainMenu`, `homeView`, `homeMode`,
 * `homeSwitcher`. MOCKED: the stores module (reduced), the library and Realm components, the desktop transport flag, and the
 * Utility entry actions (spies). A watcher effect records every value of the stored field, so a write is visible.
 * jsdom has no layout: nothing here proves scroll geometry; the device rows own that.
 */

import { flushSync, mount, unmount } from 'svelte'
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import { closeManager, managerOpen, takeManagerRequest } from 'src/ts/manager/managerOpen'

// The hero opens the chooser through selectFileByDom; the real module pulls in the parser, which these stores mocks do not cover.
vi.mock('src/ts/util', () => ({ selectFileByDom: vi.fn(async () => null) }))
import { UPSTREAM_AGREEMENT_KEY, resetUpstreamAgreementForTests } from 'src/ts/upstreamAgreement'
import { resetBackHandlersForTests } from 'src/ts/backHandlers'

//#region module mocks

const h = vi.hoisted(() => ({
    desktop: true,
    start: vi.fn(async (_target: { workspaceId?: string, presetId?: string, assistantId?: string }) => true),
    open: vi.fn(async (_id: string) => true),
    history: vi.fn(),
    editor: vi.fn(async () => true),
    confirm: vi.fn(async (_message: string, _options?: { signal?: AbortSignal | null }) => true),
}))

vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => h.desktop,
}))

// The real module stays for everything but the four Home actions, which are spies.
vi.mock('src/lib/Utility/hybridEntry', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/lib/Utility/hybridEntry')>()),
    startHybridConversation: h.start,
    openHybridConversation: h.open,
    openUtilityHistory: h.history,
    openPersonaPresetEditor: h.editor,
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
        PlaygroundStore: writable(0),
        additionalHamburgerMenu: [],
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock('../Realm/RealmMain.svelte', () => ({
    default: (_target: unknown) => ({ destroy: () => {} }),
}))

vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertConfirm: h.confirm }))

vi.mock('./HomeLibrary.svelte', () => ({
    default: (anchor: Comment) => {
        const root = document.createElement('div')
        root.setAttribute('data-testid', 'library-stub')
        anchor.parentNode!.insertBefore(root, anchor)
    },
}))

//#endregion

import { afterFlush } from 'src/ts/afterFlush'
import { formatWhen } from 'src/lib/Utility/formatWhen'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import HomeShell from './HomeShell.svelte'
import { openHomeLibrary, requestHomeLibrary, requestHomeReturnFocus, showHomeLanding, startHomeView, homeView, takeHomeReturnFocus } from './homeView.svelte'
import { homeMode } from './homeMode.svelte'
import { heldUtilityPrompts } from 'src/ts/process/utility/utilityPromptHost'
import { DBState, OpenRealmStore, PlaygroundStore } from 'src/ts/stores.svelte'

type Slot = Record<string, unknown>

function warm(name: string): Slot {
    return {
        type: 'character', chaId: name, name, image: '', chatPage: 0, lastInteraction: 0,
        chats: [{ id: `c-${name}`, name: `Chat-${name}`, message: [], note: '', localLore: [] }],
    }
}

type DbFields = { lastHomeMode?: unknown, visibleModes?: string[], hideUnusedModes?: boolean, characters?: Slot[] } & Record<string, unknown>

/** Installs a database with three characters; the Utility lists are written only when given, so a profile that never used Utility is absent of them. */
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

const hasStored = () => Object.hasOwn(DBState.db, 'lastHomeMode') && 'lastHomeMode' in DBState.db
const stored = () => (DBState.db as unknown as { lastHomeMode?: unknown }).lastHomeMode

function makeUtilityAvailable(): void {
    h.desktop = true
    setPageStorageMode({ kind: 'store2' })
}

//#region fixtures shaped as the engine saves them

function conversation(id: string, updatedAt: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        id,
        record: { mode: 'hybrid', workspaceId: null, preset: null, title: `title ${id}`, createdAt: 1, updatedAt, ...overrides },
        turns: [
            { id: `${id}u`, role: 'user', content: 'q', at: 1 },
            { id: `${id}a`, role: 'assistant', content: 'a', at: 2, state: 'done' },
        ],
    }
}

const workspaceRecord = (id: string, createdAt: number) => ({ id, name: `ws ${id}`, createdAt, files: [] })
const presetRecord = (id: string, persona?: string) => ({ id, name: `preset ${id}`, instructions: 'x', model: 'm', ...(persona === undefined ? {} : { persona }) })

//#endregion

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

function settle(): void {
    runFrame()
    runFrame()
    fireIdle()
}

//#endregion

//#region the stored-value watcher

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

// Hybrid and Roleplay share the greeting title part, so the Roleplay marker is the library section (the default fixture has
// characters) and the Hybrid marker is the greeting title carrying the Hybrid heading.
const library = (root: ParentNode) => root.querySelector('[data-part="home-library"]')
const roleplayShown = (root: ParentNode) => library(root) !== null
const hybridShown = (root: ParentNode) => root.querySelector('[data-part="home-greeting-title"]')?.textContent === language.homeHybridHeading
const chip = (root: ParentNode) => root.querySelector('[data-part="home-persona-chip"]')
const stubs = (root: ParentNode) => root.querySelectorAll('[data-testid="library-stub"]')
const byTestId = (root: ParentNode, id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const partsOf = (root: ParentNode, part: string) => Array.from(root.querySelectorAll<HTMLElement>(`[data-part="${part}"]`))
const byTestIds = (root: ParentNode, id: string) => Array.from(root.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`))
const text = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
const click = (el: HTMLElement) => { el.click(); flushSync() }
// The Home actions are guarded while one is pending, so a test that taps twice lets the first action settle between taps.
async function tap(el: HTMLElement): Promise<void> {
    click(el)
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
}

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

describe('the cap question reaches the dialog while Home shows', () => {
    // The shell holds the Utility questions whatever Home mode shows, so a Hybrid run's cap question is asked while Hybrid
    // or Roleplay is on screen. The visibility test is a compatibility guard that also passes on the base; the label test
    // is a regression reproducer (the base shows no asking-run lines).
    test.each(['hybrid', 'rp'])('T1 CG: with %s shown, the held cap question reaches the dialog and the hold ends with the shell', async (homeShown) => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: homeShown })
        h.confirm.mockClear()
        mountShell()

        const held = heldUtilityPrompts()
        expect(held).not.toBeNull()
        expect(await held!.confirmCap({ phase: 'in-run', used: 3, limit: 2 })).toBe(true)
        expect(h.confirm).toHaveBeenCalledTimes(1)

        await unmount(instances.pop() as never)
        expect(heldUtilityPrompts()).toBeNull()
    })

    test('T1 RR: the question held by the shell starts with the asking-run lines', async () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'hybrid' })
        h.confirm.mockClear()
        mountShell()

        await heldUtilityPrompts()!.confirmCap({ phase: 'in-run', used: 3, limit: 2, run: ['Hybrid conversation "T"'] })

        expect(h.confirm.mock.calls[0][0].startsWith('Hybrid conversation "T"\n\n')).toBe(true)
    })
})

describe('the Hybrid Home parts', () => {
    // T14, class R. N3: the fixture has none of taskPresets, utilityWorkspaces or utilityConversations, as a profile that never used Utility.
    test('T14 R: a stored Hybrid with Utility available shows the Hybrid Home parts, with no Roleplay body, no Hybrid row and no persona chip', () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'hybrid' })
        expect('taskPresets' in DBState.db).toBe(false)
        expect('utilityWorkspaces' in DBState.db).toBe(false)
        expect('utilityConversations' in DBState.db).toBe(false)
        const root = mountShell()
        settle()

        expect(hybridShown(root)).toBe(true)
        expect(text(root.querySelector('[data-part="home-eyebrow"]'))).toBe(language.settingsShellModesNameHybrid)
        expect(byTestId(root, 'hybrid-home-new')).not.toBeNull()
        expect(partsOf(root, 'home-tasks-panel')).toHaveLength(1)
        expect(text(partsOf(root, 'home-tasks-panel')[0])).toContain(language.homeHybridRecentEmpty)
        expect(root.textContent).toContain(language.homeHybridStartHeading)
        expect(root.textContent).toContain(language.homeHybridStartEmpty)
        expect(byTestId(root, 'hybrid-home-create-preset')).not.toBeNull()
        expect(partsOf(root, 'home-quick-list')).toHaveLength(0)
        expect(root.querySelector('[data-part="home-side"]')).not.toBeNull()
        expect(byTestId(root, 'utility-card')).toBeNull()
        expect(byTestId(root, 'hybrid-card')).toBeNull()
        expect(roleplayShown(root)).toBe(false)
        expect(stubs(root)).toHaveLength(0)
        expect(chip(root)).toBeNull()
        expect(stored()).toBe('hybrid')
    })

    // T21, class R: the base shows Roleplay, which has no activity section while the library is empty.
    test.each([
        ['with no characters', [] as Slot[]],
        ['with characters', [warm('a'), warm('b')]],
    ])('T21 R: the activity section and its grid are present on the Hybrid Home %s', (_label, characters) => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'hybrid', characters })
        const root = mountShell()

        expect(hybridShown(root)).toBe(true)
        const section = root.querySelector('[data-part="home-activity"]')
        expect(section).not.toBeNull()
        expect(section!.querySelector('[role="img"]')).not.toBeNull()
        expect(section!.getAttribute('aria-labelledby')).toBe(section!.querySelector('h2')!.id)
    })

    test('#2917 R: an Iris history import is listed under the name of its character', () => {
        makeUtilityAvailable()
        setDb({
            lastHomeMode: 'hybrid',
            characters: [{ chaId: 'here', name: 'Alice', chats: [], type: 'character' }],
            utilityConversations: [conversation('i', 10, { title: language.utility.irisHistoryTitle, importedFrom: 'dialogue:here' })],
        })
        const root = mountShell()

        expect(partsOf(root, 'home-thread-row').map((row) => text(row.querySelector('[data-part="home-thread-title"]')))).toEqual(['Iris history: Alice'])
    })

    // T15, class R: the base shows Roleplay.
    test('T15 R: 7 Hybrid and 2 Utility conversations list the 5 newest Hybrid ones newest first, with the untitled fallback and the updated time', () => {
        makeUtilityAvailable()
        const utility = (id: string, at: number) => conversation(id, at, { mode: 'utility' })
        setDb({
            lastHomeMode: 'hybrid',
            utilityConversations: [
                conversation('h1', 10), conversation('h2', 70), utility('u1', 99), conversation('h3', 30),
                conversation('h4', 60, { title: '' }), conversation('h5', 50), utility('u2', 98), conversation('h6', 20), conversation('h7', 40),
            ],
        })
        const root = mountShell()

        const rows = partsOf(root, 'home-thread-row')
        expect(rows.map((row) => text(row.querySelector('[data-part="home-thread-title"]')))).toEqual([
            'title h2', language.utility.history.untitled, 'title h5', 'title h7', 'title h3',
        ])
        expect(text(rows[0].querySelector('[data-part="home-thread-time"]'))).toBe(language.utility.history.updated(formatWhen(70)))
        expect(root.textContent).not.toContain('title u1')
        expect(root.textContent).not.toContain(language.homeHybridRecentEmpty)
    })

    test('an orphaned assistant row carries its note and stays tappable; a row of a listed assistant has none', async () => {
        makeUtilityAvailable()
        setDb({
            lastHomeMode: 'hybrid',
            utilityAssistants: [{ v: 1, id: 'a1', presetId: 'p1' }],
            utilityConversations: [conversation('orphan', 40, { assistantId: 'a-deleted' }), conversation('live', 30, { assistantId: 'a1' })],
        })
        const root = mountShell()

        const rows = partsOf(root, 'home-thread-row')
        expect(text(rows[0])).toContain(language.utility.history.assistantGone)
        expect(text(rows[1])).not.toContain(language.utility.history.assistantGone)
        await tap(rows[0])
        expect(h.open.mock.calls.map(([id]) => id)).toEqual(['orphan'])
    })

    test('M4 R: an assistant chip whose preset is gone is disabled with the choose-preset reason, not the persona reason', async () => {
        makeUtilityAvailable()
        setDb({
            lastHomeMode: 'hybrid',
            utilityAssistants: [{ v: 1, id: 'a1', presetId: 'gone', name: 'Ann', persona: 'Ann speaks.' }],
            taskPresets: [presetRecord('p1', 'voice')],
        })
        const root = mountShell()

        const chips = byTestIds(root, 'home-assistant-chip')
        expect((chips[0] as HTMLButtonElement).disabled).toBe(true)
        expect(text(chips[0])).toBe(`Ann ${language.utility.manager.startAssistantChoosePreset}`)
        await tap(chips[0])
        expect(h.start).not.toHaveBeenCalled()
    })

    test('M4 R: assistant chips start the assistant; one with no persona on it or its preset is disabled with the reason', async () => {
        makeUtilityAvailable()
        setDb({
            lastHomeMode: 'hybrid',
            utilityAssistants: [{ v: 1, id: 'a1', presetId: 'p1', name: 'Ann' }, { v: 1, id: 'a2', presetId: 'p2', name: 'Bob' }, { v: 1, id: 'a3', presetId: 'p2', name: 'Cy', persona: 'Cy speaks.' }],
            taskPresets: [presetRecord('p1', 'voice'), presetRecord('p2')],
        })
        const root = mountShell()

        const chips = byTestIds(root, 'home-assistant-chip')
        expect(chips.map((el) => el.getAttribute('data-part'))).toEqual(['home-quick-start', 'home-quick-start', 'home-quick-start'])
        expect(chips.map((el) => (el as HTMLButtonElement).disabled)).toEqual([false, true, false])
        expect(text(chips[0])).toBe('Ann')
        expect(text(chips[1])).toBe(`Bob ${language.utility.manager.startHybridNeedsPersona}`)
        await tap(chips[1])
        expect(h.start).not.toHaveBeenCalled()
        await tap(chips[0])
        expect(h.start).toHaveBeenLastCalledWith({ assistantId: 'a1' })
        await tap(chips[2])
        expect(h.start).toHaveBeenLastCalledWith({ assistantId: 'a3' })
        expect(partsOf(root, 'home-quick-list').map((list) => list.getAttribute('aria-label'))).toContain(language.homeAssistantsHeading)
        expect(byTestId(root, 'hybrid-home-create-preset')).toBeNull()
    })

    // T16, class R.
    test('T16 R: a conversation a newer build saved and one whose workspace was deleted carry their notes and stay tappable', async () => {
        makeUtilityAvailable()
        setDb({
            lastHomeMode: 'hybrid',
            utilityWorkspaces: [workspaceRecord('w1', 1)],
            utilityConversations: [
                conversation('newer', 40, { req: ['future-feature'] }),
                conversation('gone', 30, { workspaceId: 'w-deleted' }),
                conversation('live', 20, { workspaceId: 'w1' }),
            ],
        })
        const root = mountShell()

        const rows = partsOf(root, 'home-thread-row')
        expect(rows).toHaveLength(3)
        expect(text(rows[0])).toContain(language.utility.history.needsNewer)
        expect(text(rows[1])).toContain(language.utility.history.workspaceGone)
        expect(text(rows[2])).not.toContain(language.utility.history.needsNewer)
        expect(text(rows[2])).not.toContain(language.utility.history.workspaceGone)
        for (const row of rows.slice(0, 2)) {
            await tap(row)
        }
        expect(h.open.mock.calls.map(([id]) => id)).toEqual(['newer', 'gone'])
    })

    // T17, class R: the base has none of these controls.
    test('T17 R: the controls call their Utility entry action: row, New, both chip kinds and all conversations', async () => {
        makeUtilityAvailable()
        setDb({
            lastHomeMode: 'hybrid',
            utilityConversations: [conversation('h1', 10)],
            utilityWorkspaces: [workspaceRecord('w1', 1)],
            taskPresets: [presetRecord('p1', 'voice')],
        })
        const root = mountShell()

        await tap(partsOf(root, 'home-thread-row')[0])
        expect(h.open).toHaveBeenLastCalledWith('h1')
        await tap(byTestId(root, 'hybrid-home-new')!)
        expect(h.start).toHaveBeenLastCalledWith({})
        const chips = partsOf(root, 'home-quick-start')
        expect(chips.map((el) => text(el))).toEqual(['ws w1', 'preset p1'])
        await tap(chips[0])
        expect(h.start).toHaveBeenLastCalledWith({ workspaceId: 'w1' })
        await tap(chips[1])
        expect(h.start).toHaveBeenLastCalledWith({ presetId: 'p1' })
        expect(h.start).toHaveBeenCalledTimes(3)
        click(byTestId(root, 'hybrid-home-all')!)
        expect(h.history).toHaveBeenCalledTimes(1)
        expect(byTestId(root, 'hybrid-home-create-preset')).toBeNull()
    })

    test('T17 R: with no chips the empty note shows and its action opens the persona-preset editor', async () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'hybrid' })
        const root = mountShell()

        await tap(byTestId(root, 'hybrid-home-create-preset')!)
        expect(h.editor).toHaveBeenCalledTimes(1)
        expect(byTestId(root, 'hybrid-home-all')).toBeNull()
    })

    test('Manage presets opens the manager on the presets tab in Hybrid mode', async () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'hybrid' })
        const root = mountShell()

        await tap(byTestId(root, 'hybrid-home-manage')!)

        expect(get(managerOpen)).toBe(true)
        expect(takeManagerRequest()).toEqual({ tab: 'presets', mode: 'hybrid' })
    })

    // T18, class R.
    test('T18 R: 5 workspaces list the 4 newest by createdAt; 6 persona presets and 2 plain ones list the first 4 persona ones in list order', () => {
        makeUtilityAvailable()
        setDb({
            lastHomeMode: 'hybrid',
            utilityWorkspaces: [1, 5, 3, 2, 4].map((at) => workspaceRecord(`w${at}`, at)),
            taskPresets: [
                presetRecord('plain1'), presetRecord('p1', 'v'), presetRecord('p2', 'v'), presetRecord('plain2'),
                presetRecord('p3', 'v'), presetRecord('p4', 'v'), presetRecord('p5', 'v'), presetRecord('p6', 'v'),
            ],
        })
        const root = mountShell()

        const groups = partsOf(root, 'home-quick-list')
        expect(groups).toHaveLength(2)
        expect(Array.from(groups[0].querySelectorAll('[data-part="home-quick-start"]')).map((el) => text(el))).toEqual(['ws w5', 'ws w4', 'ws w3', 'ws w2'])
        expect(Array.from(groups[1].querySelectorAll('[data-part="home-quick-start"]')).map((el) => text(el))).toEqual(['preset p1', 'preset p2', 'preset p3', 'preset p4'])
    })

    // T19, class R.
    test('T19 R: only non-persona presets give the empty note and its action and no groups; workspaces only give a group and no note; no conversations hide the all-conversations entry', () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'hybrid', taskPresets: [presetRecord('plain')] })
        let root = mountShell()
        expect(root.textContent).toContain(language.homeHybridStartEmpty)
        expect(byTestId(root, 'hybrid-home-create-preset')).not.toBeNull()
        expect(partsOf(root, 'home-quick-list')).toHaveLength(0)
        expect(byTestId(root, 'hybrid-home-all')).toBeNull()
        expect(root.textContent).toContain(language.homeHybridRecentEmpty)

        setDb({ lastHomeMode: 'hybrid', utilityWorkspaces: [workspaceRecord('w1', 1)] })
        flushSync()
        root = targets[0]
        expect(partsOf(root, 'home-quick-list')).toHaveLength(1)
        expect(root.textContent).not.toContain(language.homeHybridStartEmpty)
        expect(byTestId(root, 'hybrid-home-create-preset')).toBeNull()
    })

    test('T19 R: only Utility conversations leave the Hybrid list empty but still offer all saved conversations', () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'hybrid', utilityConversations: [conversation('u1', 5, { mode: 'utility' })] })
        const root = mountShell()

        expect(partsOf(root, 'home-thread-row')).toHaveLength(0)
        expect(root.textContent).toContain(language.homeHybridRecentEmpty)
        expect(byTestId(root, 'hybrid-home-all')).not.toBeNull()
    })

    // T22, class R.
    test('T22 R: a second tap on New while the first is pending is dropped; after it settles a tap runs again', async () => {
        makeUtilityAvailable()
        let release: (value: boolean) => void = () => {}
        h.start.mockImplementation(() => new Promise<boolean>((resolve) => { release = resolve }))
        setDb({ lastHomeMode: 'hybrid' })
        const root = mountShell()

        click(byTestId(root, 'hybrid-home-new')!)
        click(byTestId(root, 'hybrid-home-new')!)
        expect(h.start).toHaveBeenCalledTimes(1)

        release(true)
        await vi.waitFor(() => {
            click(byTestId(root, 'hybrid-home-new')!)
            expect(h.start).toHaveBeenCalledTimes(2)
        })
    })

    // T20, class R: the base shows Roleplay in both bands.
    test('T20 R: on the phone band the header has no Playground button and the drawer Characters entry reaches the Roleplay library', async () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'hybrid' })
        const original = window.innerWidth
        try {
            Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 400 })
            const phone = mountShell()
            expect(hybridShown(phone)).toBe(true)
            const head = phone.querySelector('[data-part="home-head"]')!
            expect(Array.from(head.querySelectorAll('button')).some((button) => text(button).includes(language.playground.playground))).toBe(false)

            click(phone.querySelector<HTMLElement>('[data-part="home-menu-button"]')!)
            const characters = partsOf(phone, 'home-drawer-item').find((item) => text(item).includes(language.character))
            expect(characters).toBeDefined()
            click(characters!)
            await revealed()
            expect(roleplayShown(phone)).toBe(true)
            expect(stored()).toBe('rp')
        } finally {
            Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: original })
        }
    })

    // T20, class CG: the wide-band Playground button is unchanged by the Hybrid Home and may pass on the base.
    test('T20 CG: on the wide band the Hybrid Home shows and the header Playground button opens the Playground', () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'hybrid' })
        const original = window.innerWidth
        try {
            Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1400 })
            const root = mountShell()
            expect(hybridShown(root)).toBe(true)
            const head = root.querySelector('[data-part="home-head"]')!
            const playground = Array.from(head.querySelectorAll<HTMLElement>('button')).find((button) => text(button).includes(language.playground.playground))
            expect(playground).toBeDefined()
            click(playground!)
            expect(get(PlaygroundStore)).toBe(1)
        } finally {
            Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: original })
        }
    })
})

describe('a library request while Hybrid shows', () => {
    // T6, class R: the base keeps the empty Hybrid body (Roleplay), so it never reaches Hybrid and writes nothing.
    test('T6 R: the request switches Home to Roleplay, mounts the library, reveals it once and stores rp', async () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'hybrid' })
        watchStored()
        const root = mountShell()
        expect(hybridShown(root)).toBe(true)
        expect(scrollSpy).not.toHaveBeenCalled()

        openHomeLibrary()
        flushSync()
        await revealed()

        expect(roleplayShown(root)).toBe(true)
        expect(hybridShown(root)).toBe(false)
        expect(stubs(root)).toHaveLength(1)
        expect(stored()).toBe('rp')
        expect(watched).toEqual(['hybrid', 'rp'])
        expect(scrollSpy).toHaveBeenCalledTimes(1)
    })

    // T7, class R.
    test('T7 R: a Studio return request with a focus request reveals once and takes the focus request', async () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'hybrid' })
        const root = mountShell()
        expect(hybridShown(root)).toBe(true)

        requestHomeReturnFocus('b')
        requestHomeLibrary()
        flushSync()
        await revealed()
        await afterFlush()

        expect(roleplayShown(root)).toBe(true)
        expect(stubs(root)).toHaveLength(1)
        expect(takeHomeReturnFocus()).toBeNull()
        expect(scrollSpy).toHaveBeenCalledTimes(1)
        expect(stored()).toBe('rp')
    })

    // T8, class R.
    test('T8 R: a shell created by a pending Studio return while Hybrid is remembered shows Roleplay, reveals once and stores rp', async () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'hybrid' })
        watchStored()
        requestHomeLibrary()
        const root = mountShell()
        await revealed()

        expect(roleplayShown(root)).toBe(true)
        expect(hybridShown(root)).toBe(false)
        expect(stubs(root)).toHaveLength(1)
        expect(stored()).toBe('rp')
        expect(watched).toEqual(['hybrid', 'rp'])
        expect(scrollSpy).toHaveBeenCalledTimes(1)
    })

    // T9, class G: passes on the base (Roleplay shows and reveals through its own effect).
    test('T9 G: with Utility unavailable the stored Hybrid is clamped to Roleplay; the request reveals the library and nothing is written', async () => {
        h.desktop = false
        setPageStorageMode({ kind: 'store2' })
        setDb({ lastHomeMode: 'hybrid' })
        watchStored()
        const root = mountShell()
        expect(roleplayShown(root)).toBe(true)

        openHomeLibrary()
        flushSync()
        await revealed()

        expect(stubs(root)).toHaveLength(1)
        expect(stored()).toBe('hybrid')
        expect(watched).toEqual(['hybrid'])
    })

    // T10, class G.
    test('T10 G: an unknown stored token stays as stored through a request', async () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'future-mode' })
        watchStored()
        const root = mountShell()
        expect(roleplayShown(root)).toBe(true)

        openHomeLibrary()
        flushSync()
        await revealed()

        expect(stored()).toBe('future-mode')
        expect(watched).toEqual(['future-mode'])
    })

    // T11, class N: the base has no Hybrid Home, so it fails there at the Hybrid heading; the no-write half is the contract the guard-removed mutant breaks.
    test('T11 N: with Roleplay hidden and Hybrid shown a library request does nothing and writes nothing', async () => {
        makeUtilityAvailable()
        setDb({ lastHomeMode: 'hybrid', visibleModes: ['hybrid', 'utility'], hideUnusedModes: true })
        watchStored()
        const root = mountShell()
        expect(hybridShown(root)).toBe(true)

        openHomeLibrary()
        flushSync()
        await afterFlush()

        expect(hybridShown(root)).toBe(true)
        expect(roleplayShown(root)).toBe(false)
        expect(scrollSpy).not.toHaveBeenCalled()
        expect(stored()).toBe('hybrid')
        expect(watched).toEqual(['hybrid'])
    })

    // T12, class G.
    test('T12 G: Roleplay shown with no stored mode reveals once on a request and the field stays absent', async () => {
        makeUtilityAvailable()
        const root = mountShell()
        expect(roleplayShown(root)).toBe(true)
        expect(hasStored()).toBe(false)

        openHomeLibrary()
        flushSync()
        await revealed()

        expect(hasStored()).toBe(false)
        expect(scrollSpy).toHaveBeenCalledTimes(1)
    })
})

describe('Hybrid availability follows the page mode', () => {
    // T37, class D: the real store2 boot mounts Home with store2 already decided, so this is the reactive path only.
    test('T37 D: unset shows Roleplay; store2 shows Hybrid; a read-only page shows Roleplay again; nothing is written', () => {
        h.desktop = true
        setDb({ lastHomeMode: 'hybrid' })
        watchStored()
        const root = mountShell()
        expect(roleplayShown(root)).toBe(true)
        expect(hybridShown(root)).toBe(false)

        setPageStorageMode({ kind: 'store2' })
        flushSync()
        expect(hybridShown(root)).toBe(true)
        expect(roleplayShown(root)).toBe(false)

        setPageStorageMode({ kind: 'read-only', reason: 'too-new', source: 'main' } as never)
        flushSync()
        expect(roleplayShown(root)).toBe(true)
        expect(hybridShown(root)).toBe(false)

        expect(stored()).toBe('hybrid')
        expect(watched).toEqual(['hybrid'])
    })
})

describe('a request counter raised before the shell exists', () => {
    // T38, class N: on the base only the Hybrid heading fails; the no-write half passes there. It kills "the route's seen value starts at 0".
    test('T38 N: openHomeLibrary with no shell mounted, then a mount with Hybrid stored, shows Hybrid and writes nothing', () => {
        makeUtilityAvailable()
        openHomeLibrary()
        expect(homeView.libraryRequest).toBeGreaterThan(0)
        setDb({ lastHomeMode: 'hybrid' })
        watchStored()
        const root = mountShell()
        settle()

        expect(hybridShown(root)).toBe(true)
        expect(roleplayShown(root)).toBe(false)
        expect(stubs(root)).toHaveLength(0)
        expect(scrollSpy).not.toHaveBeenCalled()
        expect(stored()).toBe('hybrid')
        expect(watched).toEqual(['hybrid'])
    })

    test('T38 N: the same after requestHomeLibrary once its resume has expired (a library request, Hybrid chosen, Utility opened and Back pressed)', async () => {
        makeUtilityAvailable()
        requestHomeLibrary()
        await afterFlush()
        expect(homeView.libraryRequest).toBeGreaterThan(0)
        setDb({ lastHomeMode: 'hybrid' })
        watchStored()
        const root = mountShell()
        settle()

        expect(hybridShown(root)).toBe(true)
        expect(roleplayShown(root)).toBe(false)
        expect(stubs(root)).toHaveLength(0)
        expect(scrollSpy).not.toHaveBeenCalled()
        expect(watched).toEqual(['hybrid'])
    })

    test('T38 N: with Roleplay remembered the same counter reveals nothing at creation', () => {
        makeUtilityAvailable()
        openHomeLibrary()
        setDb({ lastHomeMode: 'rp' })
        watchStored()
        const root = mountShell()
        settle()

        expect(roleplayShown(root)).toBe(true)
        expect(scrollSpy).not.toHaveBeenCalled()
        expect(watched).toEqual(['rp'])
    })
})
