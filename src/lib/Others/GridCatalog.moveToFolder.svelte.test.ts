// @vitest-environment happy-dom

/**
 * `GridCatalog.svelte`, Grid tab, #1661 T1: the bulk "Move to folder", the folder-aware search of edit mode
 * and the manual Check order with its Repair. The order writes are one assignment of `characterOrder` plus
 * one `checkCharOrder` (a spy here); `alertSelect`, `alertConfirm`, `alertNormal` and `alertToast` are spies.
 *
 * Fixture: characters A to E and K; the order is `A, B, folder F1 (C, K), folder F2 (D), E`; the closed Grid
 * shows `Alpha`, `Bravo`, `F1`, `F2`, `Elena`. Folders are made by the real group operation.
 *
 * Test labels: `(N)` is a new-behaviour guard (no regression reproducer applies: the affordances are new, so
 * the evidence is the mutant that makes the named test fail), `(G)` is a guard that passes before and after.
 *
 * MOCKED: the module set of `GridCatalog.group.svelte.test.ts` (same directory). Geometry is faked and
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

const { changeCharSpy, removeCharSpy, trashCharactersSpy, checkCharOrderSpy, alertSelectSpy, alertNormalSpy, alertConfirmSpy, alertToastSpy } = vi.hoisted(() => ({
    changeCharSpy: vi.fn(),
    removeCharSpy: vi.fn(),
    trashCharactersSpy: vi.fn(),
    checkCharOrderSpy: vi.fn(),
    alertSelectSpy: vi.fn(),
    alertNormalSpy: vi.fn(),
    alertConfirmSpy: vi.fn(),
    alertToastSpy: vi.fn(),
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

vi.mock(import('../../ts/characters'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        changeChar: changeCharSpy,
        removeChar: removeCharSpy,
        trashCharacters: trashCharactersSpy,
    }
})

vi.mock(import('../../ts/alert'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        alertSelect: alertSelectSpy,
        alertNormal: alertNormalSpy,
        alertConfirm: alertConfirmSpy,
        alertToast: alertToastSpy,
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
import { resetToastHostForTests, toastHost } from '../../ts/toast/toastHost.svelte'
import { setLiveKeysBlockedReader } from '../../ts/keyEventBlocked'
import { OPEN_FOLDERS_KEY } from '../SideBars/railMemory'
import { editFolder, groupIntoFolder } from '../SideBars/sidebarOrder'
import { heldSaveStore } from '../../ts/storage/saveHold'
import GridCatalog from './GridCatalog.svelte'

// The strings of this ticket arrive with the translator's keys. A stand-in keeps the component defined until
// then and never replaces a real string; `orderCheckReport` is replaced by a recorder so the tests read the
// facts handed to the text, not its wording.
const ui = language.othersUi as unknown as Record<string, unknown>
ui.editMoveToFolder ??= 'Move to folder'
ui.editMoveSkipped ??= (count: number) => `Skipped ${count}`
ui.orderCheckButton ??= 'Check order'
ui.orderCheckClean ??= 'The order is fine'
ui.orderCheckSaving ??= 'Saving is waiting'
ui.libraryUndoOrderRepaired ??= 'Repaired the library order'
interface ReportFacts { ghosts: number, duplicates: { name: string, places: (string | null)[] }[], sameName: { name: string, count: number }[] }
const reports: { facts: ReportFacts, repairable: boolean }[] = []
ui.orderCheckReport = (facts: ReportFacts, repairable: boolean) => {
    reports.push({ facts, repairable })
    return 'REPORT'
}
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

function makeFolder(id: string, name: string, data: string[]): folder {
    return { id, name, data, color: '' }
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

const NEW_FOLDER = language.sidebarUi.defaultFolderName

/**
 * A, B, F1 (C, K), F2 (D), E, made by the real group operation: the closed Grid shows `Alpha`, `Bravo`, `F1`,
 * `F2`, `Elena`. F1 is given a colour and a picture the way the folder menu does.
 */
function fixture(): void {
    const characters = [makeCharacter('A', 'Alpha'), makeCharacter('B', 'Bravo'), makeCharacter('C', 'Charlie'), makeCharacter('K', 'Chuck'), makeCharacter('D', 'Delta'), makeCharacter('E', 'Elena')]
    const ref = (id: string) => ({ kind: 'char' as const, id, occurrence: 0 })
    let order: OrderFixture = ['A', 'B', 'C', 'K', 'D', 'E'] as unknown as OrderFixture
    order = groupIntoFolder(order, [ref('C'), ref('K')], { id: 'f1', name: 'F1' }) as unknown as OrderFixture
    order = groupIntoFolder(order, [ref('D')], { id: 'f2', name: 'F2' }) as unknown as OrderFixture
    order = (editFolder(order, 'f1', (copy) => {
        copy.color = 'red'
        copy.imgFile = 'asset:pic'
    }) ?? order) as unknown as OrderFixture
    install(characters, order)
}
/** The saved order as text: a character as its id, a folder as `name[members]`. */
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

async function settleFrame(): Promise<void> {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    await settle()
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
const countText = (root: ParentNode): string => root.querySelector('[aria-live="polite"]')?.textContent?.trim() ?? ''
const picked = (root: ParentNode): number => root.querySelectorAll('[data-charlist-picked]').length
const groupButton = (root: ParentNode): HTMLButtonElement | null =>
    root.querySelector<HTMLButtonElement>(`button[aria-label="${language.othersUi.editGroup}"]`)
const trashButton = (root: ParentNode): HTMLButtonElement | undefined => buttonByText(root, language.othersUi.editMoveToTrash)

const charTile = (root: ParentNode, name: string): HTMLButtonElement | null =>
    root.querySelector<HTMLButtonElement>(`[data-charlist-key] button[aria-label="${name}"]`)
const folderTile = (root: ParentNode, name: string): HTMLButtonElement | null =>
    root.querySelector<HTMLButtonElement>(`button[aria-expanded][aria-label="${name}"]`)
const chevron = (root: ParentNode): HTMLButtonElement | null =>
    root.querySelector<HTMLButtonElement>(`button[aria-label="${language.othersUi.editFolderToggle}"]`)
const tileNames = (root: ParentNode): string[] =>
    Array.from(root.querySelectorAll('[data-charlist-key]')).map((card) => card.querySelector('button')?.getAttribute('aria-label') ?? '')
const scrollerOf = (root: ParentNode): HTMLElement => root.querySelector<HTMLElement>('[role="list"][data-charlist-total]')!
const pressed = (root: ParentNode, name: string): string | null => charTile(root, name)?.getAttribute('aria-pressed') ?? null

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

function firePointer(type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel', target: EventTarget, x: number, y: number, pointerType = 'touch'): void {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 })
    Object.defineProperties(event, {
        pointerId: { value: 7 },
        pointerType: { value: pointerType },
        isPrimary: { value: true },
    })
    target.dispatchEvent(event)
}

/** The centre of tile `n` of a row of `count` tiles in the first row of a 312 px container. */
const tileAt = (count: number, n: number): { x: number, y: number } => ({
    x: (312 - (count * 56 + (count - 1) * 8)) / 2 + n * 64 + 28,
    y: 28,
})

/** Holds the finger down on `name` for the long-press time and releases it in place. */
async function hold(root: ParentNode, name: string, count: number, n: number): Promise<void> {
    const { x, y } = tileAt(count, n)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
        firePointer('pointerdown', charTile(root, name)!, x, y)
        vi.advanceTimersByTime(600)
        flushSync()
    } finally {
        vi.useRealTimers()
    }
    firePointer('pointerup', window, x, y)
    await settle()
}

function contextMenu(target: Element): MouseEvent {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    target.dispatchEvent(event)
    return event
}

const dbJson = (): string => JSON.stringify(DBState.db)

/** Every menu that was put up, in order, and the resolver of the one still open. */
let menus: string[][] = []
let answerOpenMenu: ((value: string) => void) | null = null

async function answer(choice: string): Promise<void> {
    answerOpenMenu!(choice)
    answerOpenMenu = null
    await settle()
}

const UPDATE = language.cardUpdate.menuUpdate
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
    changeCharSpy.mockClear()
    removeCharSpy.mockClear()
    checkCharOrderSpy.mockClear()
    endGridSpy.mockClear()
    resetToastHostForTests()
    trashCharactersSpy.mockReset()
    trashCharactersSpy.mockImplementation(async () => 0)
    menus = []
    answerOpenMenu = null
    alertSelectSpy.mockReset()
    alertNormalSpy.mockReset()
    alertConfirmSpy.mockReset()
    alertToastSpy.mockReset()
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

const MOVE_BUTTON = (root: ParentNode): HTMLButtonElement | null => root.querySelector<HTMLButtonElement>(`button[aria-label="${MOVE}"]`)
const checkOrderButton = (root: ParentNode): HTMLButtonElement | undefined => buttonByText(root, language.othersUi.orderCheckButton)
const undoToasts = () => toastHost.visible.filter((toast) => toast.kind === 'undo')

async function search(root: ParentNode, query: string): Promise<void> {
    const input = root.querySelector('input')!
    input.value = query
    input.dispatchEvent(new Event('input'))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
        flushSync()
        vi.advanceTimersByTime(150)
    } finally {
        vi.useRealTimers()
    }
    await settleFrame()
}

beforeEach(() => {
    reports.length = 0
})

describe('Grid move to folder: the menu and the edit row', () => {
    test('(N) T1-N6 the bulk menu offers Move to folder after Group; a folder pick is skipped and counted once, the characters land in pick order, nothing is nested', async () => {
        fixture()
        await withMounted(async (target) => {
            await enter(target)
            await tap(target, 'Elena')
            await tap(target, 'Alpha')
            await tap(target, 'F1')
            await tap(target, 'Bravo')
            contextMenu(charTile(target, 'Bravo')!)
            await settle()
            expect(menus[0]).toEqual([GROUP, MOVE, DUPLICATE, EXPORT, TRASH, CANCEL])
            await answer('1')
            // The picker lists the folder tiles on screen, then Cancel.
            expect(menus[1]).toEqual(['F1', 'F2', CANCEL])
            await answer('1')
            expect(shape()).toEqual(['F1[C,K]', 'F2[D,E,A,B]'])
            expect(checkCharOrderSpy).toHaveBeenCalledTimes(1)
            expect(alertToastSpy).toHaveBeenCalledTimes(1)
            expect(alertToastSpy).toHaveBeenCalledWith(language.othersUi.editMoveSkipped(1))
            expect(picked(target)).toBe(0)
            expect(isEditing(target)).toBe(true)
            const order = DBState.db.characterOrder
            expect(order.every((entry) => typeof entry === 'string' || entry.data.every((member) => typeof member === 'string'))).toBe(true)
        })
    })

    test('(N) T1-N6 the edit row has the same Move to folder: disabled with nothing or only a folder picked, enabled for a character', async () => {
        fixture()
        await withMounted(async (target) => {
            await enter(target)
            const button = MOVE_BUTTON(target)!
            expect(button.getAttribute('title')).toBe(MOVE)
            expect(button.className).toContain('h-8')
            expect(button.className).toContain('shrink-0')
            expect(button.disabled).toBe(true)
            await tap(target, 'F1')
            expect(button.disabled).toBe(true)
            await tap(target, 'Alpha')
            expect(button.disabled).toBe(false)
            button.click()
            await settle()
            expect(menus).toEqual([['F1', 'F2', CANCEL]])
            await answer('0')
            expect(shape()).toEqual(['B', 'F1[C,K,A]', 'F2[D]', 'E'])
        })
    })

    test('(N) T1-N4 only folders picked: the menu has no Move to folder and nothing is written', async () => {
        fixture()
        const snapshot = dbJson()
        await withMounted(async (target) => {
            await enter(target)
            await tap(target, 'F1')
            await tap(target, 'F2')
            contextMenu(folderTile(target, 'F1')!)
            await settle()
            expect(menus[0]).not.toContain(MOVE)
            await answer('3')
        })
        expect(dbJson()).toBe(snapshot)
        expect(checkCharOrderSpy).not.toHaveBeenCalled()
        expect(alertToastSpy).not.toHaveBeenCalled()
    })

    test('(G) with no folder in the library neither the menu nor the row offers a place to move to', async () => {
        install([makeCharacter('A', 'Alpha'), makeCharacter('B', 'Bravo')], ['A', 'B'] as unknown as OrderFixture)
        await withMounted(async (target) => {
            await enter(target)
            await tap(target, 'Alpha')
            expect(MOVE_BUTTON(target)!.disabled).toBe(true)
            contextMenu(charTile(target, 'Alpha')!)
            await settle()
            expect(menus[0]).not.toContain(MOVE)
            await answer('9')
        })
    })

    test('(G) Cancel in the picker, a dismissed picker and Done before the answer write nothing', async () => {
        fixture()
        const snapshot = dbJson()
        await withMounted(async (target) => {
            await enter(target)
            await tap(target, 'Alpha')
            MOVE_BUTTON(target)!.click()
            await settle()
            await answer('2')
            MOVE_BUTTON(target)!.click()
            await settle()
            await answer('')
            MOVE_BUTTON(target)!.click()
            await settle()
            clickButton(target, language.othersUi.editDone)
            await settle()
            await answer('0')
        })
        expect(dbJson()).toBe(snapshot)
        expect(checkCharOrderSpy).not.toHaveBeenCalled()
        expect(undoToasts()).toHaveLength(0)
    })

    test('(N) the folder is found again after the answer: one that vanished while the picker was open moves nothing', async () => {
        fixture()
        await withMounted(async (target) => {
            await enter(target)
            await tap(target, 'Alpha')
            MOVE_BUTTON(target)!.click()
            await settle()
            const gone = (DBState.db.characterOrder as unknown as (string | { id: string })[]).filter((entry) => typeof entry === 'string' || entry.id !== 'f2')
            DBState.db.characterOrder = [...gone, 'D'] as unknown as OrderFixture
            await settle()
            const before = DBState.db.characterOrder
            await answer('1')
            expect(DBState.db.characterOrder).toBe(before)
            expect(checkCharOrderSpy).not.toHaveBeenCalled()
        })
    })
})

describe('Grid move to folder: Undo', () => {
    test('(N) T1-N1 Undo puts back the order and the folder fields from before the move, not from after it', async () => {
        fixture()
        const start = JSON.parse(dbJson()).characterOrder
        await withMounted(async (target) => {
            await enter(target)
            await tap(target, 'Alpha')
            await tap(target, 'Elena')
            await tap(target, 'F2')
            MOVE_BUTTON(target)!.click()
            await settle()
            await answer('0')
            expect(shape()).toEqual(['B', 'F1[C,K,A,E]', 'F2[D]'])
            expect(undoToasts()).toHaveLength(1)
            expect(undoToasts()[0].text).toBe(language.othersUi.libraryUndoMovedIntoFolder(2))
            await toastHost.activate(undoToasts()[0].id)
            expect(JSON.parse(dbJson()).characterOrder).toEqual(start)
        })
    })

    test('(G) a move that changes nothing posts no Undo', async () => {
        fixture()
        await withMounted(async (target) => {
            await enter(target)
            chevron(target)!.click()
            await settle()
            await tap(target, 'Chuck')
            MOVE_BUTTON(target)!.click()
            await settle()
            await answer('0')
            expect(undoToasts()).toHaveLength(0)
            expect(checkCharOrderSpy).not.toHaveBeenCalled()
        })
    })
})

describe('Grid search in edit mode', () => {
    test('(N) T1-N7 in edit mode a query shows each folder with a matching member as an open tile with only those members', async () => {
        fixture()
        await withMounted(async (target) => {
            await enter(target)
            await search(target, 'Ch')
            expect(tileNames(target)).toEqual(['F1', 'Charlie', 'Chuck'])
            expect(folderTile(target, 'F1')!.getAttribute('aria-expanded')).toBe('true')
            expect(charTile(target, 'Bravo')).toBeNull()
        })
    })

    test('(G) T1-G2 outside edit mode the same query stays flat: no folder tile, only the matches', async () => {
        fixture()
        await withMounted(async (target) => {
            await search(target, 'Ch')
            expect(tileNames(target)).toEqual(['Charlie', 'Chuck'])
            expect(folderTile(target, 'F1')).toBeNull()
        })
    })

    test('(G) leaving edit mode under a query returns to the flat result', async () => {
        fixture()
        await withMounted(async (target) => {
            await enter(target)
            await search(target, 'Ch')
            clickButton(target, language.othersUi.editDone)
            await settle()
            expect(tileNames(target)).toEqual(['Charlie', 'Chuck'])
        })
    })
})

describe('Grid Check order and Repair', () => {
    /** Twin names (Bravo twice), a repeated A, D listed in F2 and again at the top, and a folder entry with no character. */
    function disordered(): void {
        fixture()
        DBState.db.characters.push(makeCharacter('X', 'Bravo'))
        const order = DBState.db.characterOrder as unknown as (string | folder)[]
        order.splice(2, 0, 'X')
        order.splice(3, 0, 'A')
        const f1 = order.find((entry): entry is folder => typeof entry === 'object' && entry.id === 'f1')!
        f1.data.push('ghost')
        order.splice(order.length - 1, 0, 'D')
    }

    test('(N) the button is in edit mode only', async () => {
        fixture()
        await withMounted(async (target) => {
            expect(checkOrderButton(target)).toBeUndefined()
            await enter(target)
            expect(checkOrderButton(target)).toBeDefined()
        })
    })

    test('(N) T1-N2 the report names the ghosts, the repeated ids with their place and the same-name pair; Repair keeps the first listing, the folder fields and posts an Undo', async () => {
        disordered()
        expect(shape()).toEqual(['A', 'B', 'X', 'A', 'F1[C,K,ghost]', 'F2[D]', 'D', 'E'])
        const start = JSON.parse(dbJson()).characterOrder
        alertConfirmSpy.mockResolvedValue(true)
        await withMounted(async (target) => {
            await enter(target)
            checkOrderButton(target)!.click()
            await settle()
            expect(reports).toHaveLength(1)
            expect(reports[0].repairable).toBe(true)
            expect(reports[0].facts.ghosts).toBe(1)
            expect(reports[0].facts.duplicates).toEqual([
                { name: 'Alpha', places: [null, null] },
                { name: 'Delta', places: ['F2', null] },
            ])
            expect(reports[0].facts.sameName).toEqual([{ name: 'Bravo', count: 2 }])
            expect(alertConfirmSpy).toHaveBeenCalledWith('REPORT')
            expect(shape()).toEqual(['A', 'B', 'X', 'F1[C,K]', 'F2[D]', 'E'])
            const f1 = DBState.db.characterOrder.find((entry) => typeof entry === 'object' && entry.id === 'f1')
            expect(f1).toEqual({ id: 'f1', name: 'F1', color: 'red', imgFile: 'asset:pic', data: ['C', 'K'] })
            // Twins are only reported: both stay listed.
            expect(DBState.db.characters.filter((c) => c.name === 'Bravo')).toHaveLength(2)
            expect(checkCharOrderSpy).toHaveBeenCalledTimes(1)
            expect(undoToasts()).toHaveLength(1)
            expect(undoToasts()[0].text).toBe(language.othersUi.libraryUndoOrderRepaired)
            await toastHost.activate(undoToasts()[0].id)
            expect(JSON.parse(dbJson()).characterOrder).toEqual(start)
        })
    })

    test('(N) declining the repair writes nothing', async () => {
        disordered()
        const snapshot = dbJson()
        alertConfirmSpy.mockResolvedValue(false)
        await withMounted(async (target) => {
            await enter(target)
            checkOrderButton(target)!.click()
            await settle()
            expect(alertConfirmSpy).toHaveBeenCalledTimes(1)
        })
        expect(dbJson()).toBe(snapshot)
        expect(checkCharOrderSpy).not.toHaveBeenCalled()
        expect(undoToasts()).toHaveLength(0)
    })

    test('(N) T1-N5 a same-name pair alone is reported, not repaired, and the order is unchanged', async () => {
        fixture()
        DBState.db.characters.push(makeCharacter('X', 'Bravo'))
        ;(DBState.db.characterOrder as unknown as string[]).push('X')
        const snapshot = dbJson()
        await withMounted(async (target) => {
            await enter(target)
            checkOrderButton(target)!.click()
            await settle()
            expect(reports).toHaveLength(1)
            expect(reports[0].repairable).toBe(false)
            expect(reports[0].facts.sameName).toEqual([{ name: 'Bravo', count: 2 }])
            expect(alertNormalSpy).toHaveBeenCalledWith('REPORT')
            expect(alertConfirmSpy).not.toHaveBeenCalled()
        })
        expect(dbJson()).toBe(snapshot)
        expect(checkCharOrderSpy).not.toHaveBeenCalled()
    })

    test('(G) a clean library says so and writes nothing', async () => {
        fixture()
        const snapshot = dbJson()
        await withMounted(async (target) => {
            await enter(target)
            checkOrderButton(target)!.click()
            await settle()
            expect(alertNormalSpy).toHaveBeenCalledWith(language.othersUi.orderCheckClean)
            expect(reports).toHaveLength(0)
        })
        expect(dbJson()).toBe(snapshot)
    })

    test('(N) T1-N3 nothing runs while saving holds: no report, no confirm, no write', async () => {
        disordered()
        const snapshot = dbJson()
        heldSaveStore.set([{ name: 'Held', kind: 'unusable-id', archived: false }])
        await withMounted(async (target) => {
            await enter(target)
            checkOrderButton(target)!.click()
            await settle()
            expect(alertNormalSpy).toHaveBeenCalledWith(language.othersUi.orderCheckSaving)
            expect(reports).toHaveLength(0)
            expect(alertConfirmSpy).not.toHaveBeenCalled()
        })
        expect(dbJson()).toBe(snapshot)
        expect(checkCharOrderSpy).not.toHaveBeenCalled()
    })

    test('(N) T1-N3 a hold that begins while the repair question is open stops the repair', async () => {
        disordered()
        const snapshot = dbJson()
        alertConfirmSpy.mockImplementation(async () => {
            heldSaveStore.set([{ name: 'Held', kind: 'waiting', archived: false }])
            return true
        })
        await withMounted(async (target) => {
            await enter(target)
            checkOrderButton(target)!.click()
            await settle()
            expect(alertNormalSpy).toHaveBeenCalledWith(language.othersUi.orderCheckSaving)
        })
        expect(dbJson()).toBe(snapshot)
        expect(checkCharOrderSpy).not.toHaveBeenCalled()
        expect(undoToasts()).toHaveLength(0)
    })
})