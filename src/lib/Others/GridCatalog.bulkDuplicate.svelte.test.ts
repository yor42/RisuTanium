// @vitest-environment happy-dom

/**
 * `GridCatalog.svelte`, Grid tab, #1672 T4: the bulk menu's Duplicate, through the UI (T4-N14). The menu runs the
 * real `runBulkDuplicate` and `duplicateCharacter`; `alertSelect` and `alertNormal` are spies, `checkCharOrder` is a spy.
 *
 * Fixture: characters A to E and K; the order is `A, B, folder F1 (C, K), folder F2 (D), E`.
 *
 * Test labels: `(N)` is a new-behaviour guard whose evidence is the mutant that makes it fail (a clone that reuses
 * the source's `chaId`), `(G)` passes before and after.
 *
 * MOCKED: the module set of `GridCatalog.moveToFolder.svelte.test.ts` (same directory). Geometry is faked and
 * pointer events are synthetic; a device behaves differently in ways no jsdom-like run shows.
 */
import { flushSync, mount, unmount } from 'svelte'
import { tickFake } from '../../ts/tests/svelteTick.test-helpers'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database, folder } from '../../ts/storage/database.svelte'
import type { RisuEnvironmentLabel } from '../../ts/platform'

//#region module mocks

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

const { checkCharOrderSpy, alertSelectSpy, alertNormalSpy } = vi.hoisted(() => ({
    checkCharOrderSpy: vi.fn(),
    alertSelectSpy: vi.fn(),
    alertNormalSpy: vi.fn(),
}))

vi.mock(
    import('src/ts/globalApi.svelte'),
    () =>
        ({
            forageStorage: {
                keys: vi.fn(async () => []),
                getItem: vi.fn(async () => null),
                setItem: vi.fn(async () => {}),
            },
            getFileSrc: vi.fn(async (loc: string) => `data:mock-image;loc=${loc}`),
            checkCharOrder: checkCharOrderSpy,
            requiresFullEncoderReload: { state: false },
            AppendableBuffer: class {},
            VirtualWriter: class {},
            LocalWriter: class {},
            BlankWriter: class {},
            downloadFile: vi.fn(),
            openURL: vi.fn(),
            loadAsset: vi.fn(),
            saveAsset: vi.fn(),
            readImage: vi.fn(),
            globalFetch: vi.fn(),
            aiWatermarkingLawApplies: vi.fn(() => false),
            changeChatTo: vi.fn(),
            hubURL: '',
            getFetchLogs: vi.fn(() => []),
            getFetchData: vi.fn(() => ({})),
            aiLawApplies: vi.fn(() => false),
        }) as unknown as typeof import('src/ts/globalApi.svelte'),
)

vi.mock(import('src/ts/storage/database.svelte'), async () => {
    const { DBState } = await import('../../ts/stores.svelte')
    return {
        getDatabase: vi.fn((_options?: { snapshot?: boolean }) => DBState.db),
        getCurrentCharacter: vi.fn(() => DBState.db.characters?.[0]),
        presetTemplate: { name: 'test-preset' },
    } as unknown as typeof import('src/ts/storage/database.svelte')
})

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
    getDetailedOSLabel: vi.fn(async () => 'test-os'),
    getFallbackOSLabel: vi.fn(() => 'test-os'),
    getRisuEnvironmentLabel: vi.fn((): RisuEnvironmentLabel => 'web'),
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(),
    readFile: vi.fn(),
    remove: vi.fn(),
    readDir: vi.fn(async () => []),
    BaseDirectory: { AppData: 0 },
}))

vi.mock(import('../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        MobileGUIStack: writable([]),
        CharEmotion: writable(new Map()),
        OpenRealmStore: writable({ isOpen: false }),
        MobileSearch: writable(''),
        alertStore: writable({ type: 'none', msg: '' }),
        selIdState: { state: -1 },
        SettingsMenuIndex: writable(0),
        ShowRealmFrameStore: writable(false),
        settingsOpen: writable(false),
        botMakerMode: writable(false),
        DynamicGUI: writable(false),
        sideBarClosing: writable(false),
        sideBarStore: writable({ tab: 0 }),
        PlaygroundStore: writable({ open: false }),
        QuickSettings: writable([]),
        additionalHamburgerMenu: writable([]),
        CharConfigSubMenu: writable(0),
        MobileGUI: writable(false),
        hypaV3ModalOpen: writable(false),
        ReloadGUIPointer: writable(0),
        bookmarkListOpen: writable(false),
        alertGenerationInfoStore: writable(null),
    } as unknown as typeof import('../../ts/stores.svelte')
})

vi.mock(import('../../ts/alert'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        alertSelect: alertSelectSpy,
        alertNormal: alertNormalSpy,
    }
})

vi.mock(import('../../ts/media/avatarThumb'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        getAvatarThumbSrc: vi.fn(async () => null),
    }
})

//#endregion

import { DBState } from '../../ts/stores.svelte'
import { resetBackHandlersForTests } from '../../ts/backHandlers'
import { language } from '../../lang'
import { resetToastHostForTests } from '../../ts/toast/toastHost.svelte'
import { setLiveKeysBlockedReader } from '../../ts/keyEventBlocked'
import { editFolder, groupIntoFolder } from '../SideBars/sidebarOrder'
import { heldSaveStore } from '../../ts/storage/saveHold'
import GridCatalog from './GridCatalog.svelte'

//#region fixtures and helpers

type CharacterFixture = Database['characters'][number]
type OrderFixture = Database['characterOrder']

function makeCharacter(chaId: string, name: string): CharacterFixture {
    return {
        chaId,
        name,
        type: 'character',
        image: '',
        creatorNotes: '',
        chatPage: 0,
        lastInteraction: 0,
        chats: [{ id: `${chaId}-chat`, message: [], note: '', name: '', localLore: [] }],
    } as unknown as CharacterFixture
}

function install(characters: CharacterFixture[], order: OrderFixture): void {
    DBState.db = {
        formatversion: 5,
        botPresetsId: 0,
        botPresets: [],
        modules: [],
        loadouts: [],
        plugins: [],
        pluginCustomStorage: {},
        characters,
        characterOrder: order,
        hideAllImages: false,
    } as unknown as Database
}

/** A, B, F1 (C, K), F2 (D), E, made by the real group operation: the closed Grid shows `Alpha`, `Bravo`, `F1`, `F2`, `Elena`. */
function fixture(): void {
    const characters = [makeCharacter('A', 'Alpha'), makeCharacter('B', 'Bravo'), makeCharacter('C', 'Charlie'), makeCharacter('K', 'Chuck'), makeCharacter('D', 'Delta'), makeCharacter('E', 'Elena')]
    const ref = (id: string) => ({ kind: 'char' as const, id, occurrence: 0 })
    let order: OrderFixture = ['A', 'B', 'C', 'K', 'D', 'E'] as unknown as OrderFixture
    order = groupIntoFolder(order, [ref('C'), ref('K')], { id: 'f1', name: 'F1' }) as unknown as OrderFixture
    order = groupIntoFolder(order, [ref('D')], { id: 'f2', name: 'F2' }) as unknown as OrderFixture
    order = (editFolder(order, 'f1', (copy) => {
        copy.color = 'red'
    }) ?? order) as unknown as OrderFixture
    install(characters, order)
}

const shape = (order: OrderFixture = DBState.db.characterOrder): string[] =>
    order.map((entry) => (typeof entry === 'string' ? entry : `${entry.name}[${entry.data.join(',')}]`))

async function settle(): Promise<void> {
    for (let i = 0; i < 6; i++) {
        flushSync()
        await Promise.resolve()
    }
    await tickFake()
    flushSync()
}

const endGridSpy = vi.fn()

async function withMounted(body: (target: HTMLElement) => void | Promise<void>): Promise<void> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(GridCatalog, { target, props: { endGrid: endGridSpy } }) as Record<string, unknown>
    try {
        await settle()
        clickButton(target, language.grid)
        await settle()
        await body(target)
    } finally {
        await unmount(app as never)
        target.remove()
    }
}

const buttonByText = (root: ParentNode, text: string): HTMLButtonElement | undefined =>
    Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.trim() === text.trim())

function clickButton(root: ParentNode, text: string): void {
    const button = buttonByText(root, text)
    if (!button) {
        throw new Error(`no button "${text}"`)
    }
    button.click()
    flushSync()
}

const editButton = (root: ParentNode): HTMLButtonElement | undefined =>
    buttonByText(root, language.othersUi.editMode) ?? buttonByText(root, language.othersUi.editDone)
const isEditing = (root: ParentNode): boolean => buttonByText(root, language.othersUi.editDone) !== undefined
const picked = (root: ParentNode): number => root.querySelectorAll('[data-charlist-picked]').length
const charTile = (root: ParentNode, name: string): HTMLButtonElement | null =>
    root.querySelector<HTMLButtonElement>(`[data-charlist-key] button[aria-label="${name}"]`)
const folderTile = (root: ParentNode, name: string): HTMLButtonElement | null =>
    root.querySelector<HTMLButtonElement>(`button[aria-expanded][aria-label="${name}"]`)

async function tap(root: ParentNode, name: string): Promise<void> {
    const tile = charTile(root, name) ?? folderTile(root, name)
    if (!tile) {
        throw new Error(`no tile "${name}"`)
    }
    tile.click()
    await settle()
}

async function enter(root: ParentNode): Promise<void> {
    editButton(root)!.click()
    await settle()
}

function contextMenu(target: Element): void {
    target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
}

/** Every menu that was put up, in order, and the resolver of the one still open. */
let menus: string[][] = []
let answerOpenMenu: ((value: string) => void) | null = null

async function answer(choice: string): Promise<void> {
    answerOpenMenu!(choice)
    answerOpenMenu = null
    await settle()
}

const GROUP = language.othersUi.editGroup
const MOVE = language.othersUi.editMoveToFolder
const DUPLICATE = language.charDuplicateMenu
const EXPORT = language.charBulkExportMenu
const TRASH = language.othersUi.editMoveToTrash
const CANCEL = language.cancel

const FOUR_COLUMNS = 312
let clientWidthDescriptor: PropertyDescriptor | undefined

beforeEach(() => {
    localStorage.clear()
    checkCharOrderSpy.mockClear()
    endGridSpy.mockClear()
    resetToastHostForTests()
    menus = []
    answerOpenMenu = null
    alertSelectSpy.mockReset()
    alertNormalSpy.mockReset()
    heldSaveStore.set([])
    alertSelectSpy.mockImplementation((labels: string[]) => {
        menus.push(labels)
        return new Promise<string>((resolve) => {
            answerOpenMenu = resolve
        })
    })
    clientWidthDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => FOUR_COLUMNS })
    vi.stubGlobal('ResizeObserver', undefined)
})

afterEach(() => {
    resetBackHandlersForTests()
    vi.useRealTimers()
    setLiveKeysBlockedReader(() => false)
    vi.unstubAllGlobals()
    if (clientWidthDescriptor) {
        Object.defineProperty(HTMLElement.prototype, 'clientWidth', clientWidthDescriptor)
    } else {
        delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth
    }
})

//#endregion

describe('Grid bulk Duplicate', () => {
    test('(N) T4-N14 the menu offers Duplicate and Export after Move to folder; two picks become two clones with fresh ids, each right after its source, picks cleared and edit mode kept', async () => {
        fixture()
        const idsBefore = DBState.db.characters.map((c) => c.chaId)
        await withMounted(async (target) => {
            await enter(target)
            await tap(target, 'Alpha')
            await tap(target, 'Bravo')
            contextMenu(charTile(target, 'Bravo')!)
            await settle()
            expect(menus[0]).toEqual([GROUP, MOVE, DUPLICATE, EXPORT, TRASH, CANCEL])
            await answer('2')
            const characters = DBState.db.characters
            expect(characters).toHaveLength(8)
            const clones = characters.filter((c) => !idsBefore.includes(c.chaId))
            expect(clones.map((c) => c.name)).toEqual([language.charDuplicateName('Alpha'), language.charDuplicateName('Bravo')])
            const allIds = characters.map((c) => c.chaId)
            expect(new Set(allIds).size).toBe(allIds.length)
            expect(shape()).toEqual(['A', clones[0].chaId, 'B', clones[1].chaId, 'F1[C,K]', 'F2[D]', 'E'])
            expect(characters.find((c) => c.chaId === 'A')!.name).toBe('Alpha')
            expect(alertNormalSpy).toHaveBeenCalledTimes(1)
            expect(alertNormalSpy).toHaveBeenCalledWith(language.charDuplicateDone(2))
            expect(checkCharOrderSpy).toHaveBeenCalled()
            expect(picked(target)).toBe(0)
            expect(isEditing(target)).toBe(true)
        })
    })

    test('(N) T4-N14 a folder pick beside a character is skipped and named in the one notice', async () => {
        fixture()
        await withMounted(async (target) => {
            await enter(target)
            await tap(target, 'Alpha')
            await tap(target, 'F1')
            contextMenu(charTile(target, 'Alpha')!)
            await settle()
            await answer(String(menus[0].indexOf(DUPLICATE)))
            expect(DBState.db.characters).toHaveLength(7)
            expect(alertNormalSpy).toHaveBeenCalledTimes(1)
            const text = alertNormalSpy.mock.calls[0][0] as string
            expect(text).toContain(language.charDuplicateDone(1))
            expect(text).toContain(language.charBulkSkippedLine('F1', language.charBulkSkipFolder))
        })
    })

    test('(G) with only a folder picked the menu has Export but no Duplicate, and Cancel writes nothing', async () => {
        fixture()
        const before = JSON.stringify(DBState.db)
        await withMounted(async (target) => {
            await enter(target)
            await tap(target, 'F1')
            await tap(target, 'F2')
            contextMenu(folderTile(target, 'F1')!)
            await settle()
            expect(menus[0]).not.toContain(DUPLICATE)
            expect(menus[0]).toContain(EXPORT)
            await answer(String(menus[0].length - 1))
        })
        expect(JSON.stringify(DBState.db)).toBe(before)
        expect(alertNormalSpy).not.toHaveBeenCalled()
    })

    test('(N) a pick that vanished while the menu was open is not duplicated, and a second menu does not open meanwhile', async () => {
        fixture()
        await withMounted(async (target) => {
            await enter(target)
            await tap(target, 'Alpha')
            contextMenu(charTile(target, 'Alpha')!)
            await settle()
            contextMenu(charTile(target, 'Alpha')!)
            await settle()
            expect(menus).toHaveLength(1)
            DBState.db.characters.splice(0, 1)
            DBState.db.characterOrder = (DBState.db.characterOrder as unknown as (string | folder)[]).filter((entry) => entry !== 'A') as unknown as OrderFixture
            await settle()
            await answer(String(menus[0].indexOf(DUPLICATE)))
            expect(DBState.db.characters).toHaveLength(5)
            expect(alertNormalSpy).not.toHaveBeenCalled()
        })
    })
})
