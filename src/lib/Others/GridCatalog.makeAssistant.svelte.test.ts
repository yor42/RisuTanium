// @vitest-environment happy-dom

/**
 * GridCatalog.svelte, "Make an assistant" in the Grid tab's tile menu (#2366 UI stage): offered right after Update from file when
 * exactly one non-group character is picked (live or archived) on a page that offers Utility, never for a group, a folder, a
 * multi-selection or a page without Utility, and choosing it opens the manager on that character's preview with no alert.
 *
 * Fixture: characters A, B, C, U (plus an archived stub S built by the real stub producer); the order is A, folder F1 (B, C), U.
 * Test labels: (RR) a regression reproducer (the item is new, so on the base before the stage every "offered" assertion fails at
 * the missing label; the "absent" rows were broken by scratch mutants, see the stage report); (CG) a compatibility guard.
 *
 * MOCKED: the module set of GridCatalog.cardUpdate.svelte.test.ts (same directory), with openManager a recorder, the desktop
 * transport probe true and the page mode store2. Geometry is faked and events are synthetic.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database, folder } from '../../ts/storage/database.svelte'
import type { RisuEnvironmentLabel } from '../../ts/platform'

//#region module mocks

vi.mock(import('../../ts/manager/managerOpen'), async (importOriginal) => ({
    ...(await importOriginal()),
    openManager: (...args: unknown[]) => (h.openManagerSpy as (...a: unknown[]) => boolean)(...args),
}))

vi.mock(import('../../ts/storage/tauriByteTransport'), async (importOriginal) => ({
    ...(await importOriginal()),
    isDesktopTransport: () => true,
}))
vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

const h = vi.hoisted(() => ({
    changeCharSpy: vi.fn(),
    removeCharSpy: vi.fn(),
    trashCharactersSpy: vi.fn(),
    alertSelectSpy: vi.fn(),
    alertNormalSpy: vi.fn(),
    selectFileSpy: vi.fn(),
    runUpdateSpy: vi.fn(),
    openManagerSpy: vi.fn(() => true),
    work: new Set<string>(),
    restoreOpen: false,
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
            checkCharOrder: vi.fn(),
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
        changeChar: h.changeCharSpy,
        removeChar: h.removeCharSpy,
        trashCharacters: h.trashCharactersSpy,
    }
})

vi.mock(import('../../ts/alert'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        alertSelect: h.alertSelectSpy,
        alertNormal: h.alertNormalSpy,
    }
})

vi.mock(import('../../ts/util'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        selectFileByDom: h.selectFileSpy,
    }
})

vi.mock(import('../../ts/cardUpdateFlow'), async () => {
    const { language } = await import('../../lang')
    return {
        runCardUpdate: h.runUpdateSpy,
        cardUpdateRefusalText: (reason: keyof typeof language.cardUpdate.refusal) => language.cardUpdate.refusal[reason],
    } as unknown as typeof import('../../ts/cardUpdateFlow')
})

vi.mock(import('../../ts/process/chatOrigin'), async (importOriginal) => ({
    ...(await importOriginal()),
    hasWorkIn: vi.fn((target: { chaId: string }) => h.work.has(target.chaId)),
}))

vi.mock(import('../../ts/drive/restoreInProgress'), async (importOriginal) => ({
    ...(await importOriginal()),
    restoreInProgress: vi.fn(() => h.restoreOpen),
}))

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
import { resetPageStorageModeForTests, setPageStorageMode } from '../../ts/storage/pageStorageMode'
import { stubFromEntry } from '../../ts/storage/store2/codec/stub'
import type { ShardEntry } from '../../ts/storage/store2/format'
import GridCatalog from './GridCatalog.svelte'
//#region fixtures and helpers

type CharacterFixture = Database['characters'][number]
type OrderFixture = Database['characterOrder']

function makeCharacter(chaId: string, name: string, extra: Record<string, unknown> = {}): CharacterFixture {
    return {
        chaId,
        name,
        type: 'character',
        image: '',
        creatorNotes: '',
        chatPage: 0,
        lastInteraction: 0,
        chats: [{ id: `${chaId}-chat`, message: [], note: '', name: '', localLore: [] }],
        ...extra,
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

/** A, folder F1 (B, C), U, plus whatever extra top-level characters `extra` lists, with the order naming each. */
function fixture(extra: CharacterFixture[] = []): void {
    install(
        [makeCharacter('A', 'Char A'), makeCharacter('B', 'Char B'), makeCharacter('C', 'Char C'), makeCharacter('U', 'Char U'), ...extra],
        ['A', makeFolder('f1', 'F1', ['B', 'C']), 'U', ...extra.map((c) => c.chaId)] as unknown as OrderFixture,
    )
}

async function settle(): Promise<void> {
    for (let i = 0; i < 6; i++) {
        flushSync()
        await Promise.resolve()
    }
    flushSync()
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

async function withMounted(body: (target: HTMLElement) => void | Promise<void>): Promise<void> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(GridCatalog, { target, props: { endGrid: () => {} } }) as Record<string, unknown>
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

const editButton = (root: ParentNode): HTMLButtonElement | undefined =>
    buttonByText(root, language.othersUi.editMode) ?? buttonByText(root, language.othersUi.editDone)
const charTile = (root: ParentNode, name: string): HTMLButtonElement | null =>
    root.querySelector<HTMLButtonElement>(`[data-charlist-key] button[aria-label="${name}"]`)
const folderTile = (root: ParentNode, name: string): HTMLButtonElement | null =>
    root.querySelector<HTMLButtonElement>(`button[aria-expanded][aria-label="${name}"]`)

async function enter(root: ParentNode): Promise<void> {
    editButton(root)!.click()
    await settle()
}

async function tap(root: ParentNode, name: string): Promise<void> {
    const tile = charTile(root, name) ?? folderTile(root, name)
    if (!tile) {
        throw new Error(`no tile "${name}"`)
    }
    tile.click()
    await settle()
}

function contextMenu(target: Element): MouseEvent {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    target.dispatchEvent(event)
    return event
}

/** Every menu that was put up, in order, and the resolver of the one still open. */
let menus: string[][] = []
let answerOpenMenu: ((value: string) => void) | null = null

async function answer(choice: string): Promise<void> {
    answerOpenMenu!(choice)
    answerOpenMenu = null
    await settle()
}

/** Opens the menu of one tile in edit mode and returns the labels it offered. */
async function menuOn(target: HTMLElement, name: string): Promise<string[]> {
    contextMenu(charTile(target, name)!)
    await settle()
    return menus[menus.length - 1]
}

const UPDATE = language.cardUpdate.menuUpdate
const MAKE = language.utility.manager.fromCharacter.gridMenu
const MEMO = language.charMemoMenu
const LOG = language.charLogMenu
const THUMB_SET = language.charThumbSetMenu
const GROUP = language.othersUi.editGroup
const MOVE = language.othersUi.editMoveToFolder
const DUPLICATE = language.charDuplicateMenu
const EXPORT = language.charBulkExportMenu
const TRASH = language.othersUi.editMoveToTrash
const CANCEL = language.cancel

/** An archived character as the real producer makes it, from a shard entry. */
function archived(chaId: string, name: string): CharacterFixture {
    const entry = { u: `unit-${chaId}`, type: 'character', name, image: '', chaId, creatorNotes: '', chatPage: 0, firstMsgIndex: 0, tags: [], creator: '', chats: [{}] } as unknown as ShardEntry
    return stubFromEntry(entry) as unknown as CharacterFixture
}
const FOUR_COLUMNS = 312
let clientWidthDescriptor: PropertyDescriptor | undefined

beforeEach(() => {
    localStorage.clear()
    resetPageStorageModeForTests()
    setPageStorageMode({ kind: 'store2' })
    h.openManagerSpy.mockClear()
    for (const spy of [h.changeCharSpy, h.removeCharSpy, h.alertNormalSpy, h.selectFileSpy, h.runUpdateSpy, h.trashCharactersSpy]) {
        spy.mockReset()
    }
    h.trashCharactersSpy.mockImplementation(async () => 0)
    h.runUpdateSpy.mockImplementation(async () => {})
    h.selectFileSpy.mockImplementation(async () => [new File([new Uint8Array([1])], 'ann.png')])
    h.work.clear()
    h.restoreOpen = false
    menus = []
    answerOpenMenu = null
    h.alertSelectSpy.mockReset()
    h.alertSelectSpy.mockImplementation((labels: string[]) => {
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
    resetPageStorageModeForTests()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    if (clientWidthDescriptor) {
        Object.defineProperty(HTMLElement.prototype, 'clientWidth', clientWidthDescriptor)
    } else {
        delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth
    }
})

//#endregion

describe('when the menu offers Make an assistant', () => {
    test('(RR) one live character picked: Make an assistant follows Update from file', async () => {
        fixture()
        await withMounted(async (target) => {
            await enter(target)
            expect(await menuOn(target, 'Char U')).toEqual([UPDATE, MAKE, MEMO, LOG, THUMB_SET, GROUP, MOVE, DUPLICATE, EXPORT, TRASH, CANCEL])
        })
    })

    test('(RR) one archived character picked: it is offered the same way', async () => {
        fixture([archived('S', 'Archived S')])
        await withMounted(async (target) => {
            await enter(target)
            const labels = await menuOn(target, 'Archived S')
            expect(labels.slice(0, 2)).toEqual([UPDATE, MAKE])
            expect(labels.filter((label) => label === MAKE)).toHaveLength(1)
        })
    })

    test('(RR) a group picked: the item is absent', async () => {
        fixture([makeCharacter('G', 'Group G', { type: 'group', characters: ['A'] })])
        await withMounted(async (target) => {
            await enter(target)
            const labels = await menuOn(target, 'Group G')
            expect(labels).not.toContain(MAKE)
            expect(labels).toContain(TRASH)
        })
    })

    test('(RR) two characters picked: the item is absent', async () => {
        fixture()
        await withMounted(async (target) => {
            await enter(target)
            await tap(target, 'Char A')
            expect(await menuOn(target, 'Char U')).not.toContain(MAKE)
        })
    })

    test('(RR) a character and a folder picked: the item is absent', async () => {
        fixture()
        await withMounted(async (target) => {
            await enter(target)
            await tap(target, 'F1')
            expect(await menuOn(target, 'Char U')).not.toContain(MAKE)
        })
    })

    test('(RR) a page without Utility: the item is absent', async () => {
        fixture()
        resetPageStorageModeForTests()
        await withMounted(async (target) => {
            await enter(target)
            const labels = await menuOn(target, 'Char U')
            expect(labels).not.toContain(MAKE)
            expect(labels).toContain(UPDATE)
        })
    })

    test('(CG) a folder alone has no such item', async () => {
        fixture()
        await withMounted(async (target) => {
            await enter(target)
            contextMenu(folderTile(target, 'F1')!)
            await settle()
            expect(menus[0]).not.toContain(MAKE)
        })
    })
})

describe('choosing Make an assistant', () => {
    test('(RR) the manager opens on the assistants tab for the picked character, and nothing else happens', async () => {
        fixture()
        await withMounted(async (target) => {
            await enter(target)
            await menuOn(target, 'Char U')
            await answer('1')
            expect(h.openManagerSpy).toHaveBeenCalledTimes(1)
            expect(h.openManagerSpy.mock.calls[0]).toEqual([{ tab: 'assistants', fromCharacterId: 'U' }])
            expect(h.alertNormalSpy).not.toHaveBeenCalled()
            expect(h.selectFileSpy).not.toHaveBeenCalled()
            expect(h.runUpdateSpy).not.toHaveBeenCalled()
            expect(h.changeCharSpy).not.toHaveBeenCalled()
            expect(h.trashCharactersSpy).not.toHaveBeenCalled()
        })
    })

    test('(RR) an archived character is passed on by its id with no alert, and stays archived', async () => {
        fixture([archived('S', 'Archived S')])
        await withMounted(async (target) => {
            await enter(target)
            const slot = DBState.db.characters[4]
            await menuOn(target, 'Archived S')
            await answer('1')
            expect(h.openManagerSpy.mock.calls[0]).toEqual([{ tab: 'assistants', fromCharacterId: 'S' }])
            expect(h.alertNormalSpy).not.toHaveBeenCalled()
            expect(h.changeCharSpy).not.toHaveBeenCalled()
            expect(DBState.db.characters[4]).toBe(slot)
            expect(slot.coldstorage).toBe('unit-S')
        })
    })

    test('(RR) another choice of the same menu does not open the manager', async () => {
        fixture()
        await withMounted(async (target) => {
            await enter(target)
            await menuOn(target, 'Char U')
            await answer('0')
            expect(h.openManagerSpy).not.toHaveBeenCalled()
            expect(h.runUpdateSpy).toHaveBeenCalledTimes(1)
        })
    })
})