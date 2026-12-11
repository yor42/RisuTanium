// @vitest-environment happy-dom

/**
 * `GridCatalog.svelte`, Grid tab, #1672 T4: the bulk menu's Export, through the UI (T4-N15). The menu runs the
 * real `runBulkExport` and ZIP writer; the destination, the card writer and the card module are fakes, `alertSelect` is a spy (the menu and the format dialog).
 *
 * Fixture: characters A to E and K; the order is `A, B, folder F1 (C, K), folder F2 (D), E`.
 *
 * Test labels: `(N)` is a new-behaviour guard whose evidence is the mutant that makes it fail (entries of the same
 * name overwrite one another), `(G)` passes before and after.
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
import type { LocalWriter } from '../../ts/globalApi.svelte'
import { unzipSync } from 'fflate'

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

const exportState = vi.hoisted(() => ({ chunks: [] as Uint8Array[], closed: false }))

// The card module is replaced by fakes: the card bytes are not under test, the ZIP's entries are.
vi.mock(import('../../ts/characterCards'), () => ({
    cardExportCopy: (source: unknown) => ({ ...(source as object) }),
    readCardExportImage: async () => new Uint8Array(0),
    preflightCardExport: async () => ({ kind: 'ok' }),
    cardExportFileName: (name: string, type: string) => `${name}_export.${type}`,
}) as unknown as typeof import('../../ts/characterCards'))

// The runner is the real one; only its destination and its card writer are supplied.
vi.mock(import('../../ts/characterBulk'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        runBulkExport: (picks: Parameters<typeof actual.runBulkExport>[0]) => actual.runBulkExport(picks, {
            openSink: async () => ({
                write: async (data: Uint8Array) => { exportState.chunks.push(data.slice()) },
                close: async () => { exportState.closed = true },
                abort: () => {},
            }) as unknown as LocalWriter,
            exportCard: async (copy, _type, arg) => {
                const sink = arg.writer.writer!
                await sink.write(new TextEncoder().encode(JSON.stringify({ chaId: copy.chaId })))
                await sink.close()
                return true
            },
        }),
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
import { ALERT_SELECT_CANCEL } from '../../ts/alertCancel'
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

const zipBytes = (): Uint8Array => {
    const out = new Uint8Array(exportState.chunks.reduce((sum, chunk) => sum + chunk.length, 0))
    let at = 0
    for (const chunk of exportState.chunks) {
        out.set(chunk, at)
        at += chunk.length
    }
    return out
}

describe('Grid bulk Export', () => {
    beforeEach(() => {
        exportState.chunks = []
        exportState.closed = false
    })

    test('(N) T4-N15 the menu offers Export for any pick; two characters of the same name become two unique entries and the picks are cleared, edit mode kept', async () => {
        fixture()
        DBState.db.characters.push(makeCharacter('X', 'Alpha'))
        ;(DBState.db.characterOrder as unknown as string[]).push('X')
        await withMounted(async (target) => {
            await enter(target)
            const twins = Array.from(target.querySelectorAll<HTMLButtonElement>('[data-charlist-key] button[aria-label="Alpha"]'))
            expect(twins).toHaveLength(2)
            for (const tile of twins) {
                tile.click()
                await settle()
            }
            contextMenu(twins[0])
            await settle()
            expect(menus[0]).toContain(EXPORT)
            await answer(String(menus[0].indexOf(EXPORT)))
            // The format dialog: CharX, CharX without assets, PNG, JSON, chats; dismissed through the cancel answer.
            expect(menus[1].slice(0, 5)).toEqual([
                language.charBulkExportFormatCharx,
                language.charBulkExportFormatCharxBare,
                language.charBulkExportFormatPng,
                language.charBulkExportFormatJson,
                language.charBulkExportFormatChats,
            ])
            await answer('3')
            await vi.waitFor(() => expect(exportState.closed).toBe(true))
            const files = unzipSync(zipBytes())
            const names = Object.keys(files)
            expect(names).toHaveLength(2)
            expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(2)
            const ids = names.map((name) => (JSON.parse(new TextDecoder().decode(files[name])) as { chaId: string }).chaId).sort()
            expect(ids).toEqual(['A', 'X'])
            await settle()
            expect(picked(target)).toBe(0)
            expect(isEditing(target)).toBe(true)
        })
    })

    test('(N) #1710 a lone folder opens the folder menu with Export between Change picture and Ungroup; its members become the entries and the pick is cleared', async () => {
        fixture()
        await withMounted(async (target) => {
            await enter(target)
            await tap(target, 'F1')
            contextMenu(folderTile(target, 'F1')!)
            await settle()
            expect(menus[0]).toEqual([
                language.renameFolder,
                language.changeFolderColor,
                language.changeFolderImage,
                EXPORT,
                language.ungroupFolder,
                language.deleteFolder,
                CANCEL,
            ])
            await answer('3')
            await answer('3')
            await vi.waitFor(() => expect(exportState.closed).toBe(true))
            const files = unzipSync(zipBytes())
            const ids = Object.keys(files).map((name) => (JSON.parse(new TextDecoder().decode(files[name])) as { chaId: string }).chaId).sort()
            expect(ids).toEqual(['C', 'K'])
            await settle()
            expect(picked(target)).toBe(0)
            expect(isEditing(target)).toBe(true)
        })
    })

    test('(G) a dismissed format dialog from the folder menu writes nothing and keeps the folder picked', async () => {
        fixture()
        await withMounted(async (target) => {
            await enter(target)
            await tap(target, 'F1')
            contextMenu(folderTile(target, 'F1')!)
            await settle()
            await answer('3')
            await answer(ALERT_SELECT_CANCEL)
            await settle()
            expect(exportState.chunks).toHaveLength(0)
            expect(picked(target)).toBe(1)
        })
    })

    test('(G) a dismissed format dialog writes nothing and keeps the picks', async () => {
        fixture()
        await withMounted(async (target) => {
            await enter(target)
            await tap(target, 'Alpha')
            contextMenu(charTile(target, 'Alpha')!)
            await settle()
            await answer(String(menus[0].indexOf(EXPORT)))
            await answer(ALERT_SELECT_CANCEL)
            await settle()
            expect(exportState.chunks).toHaveLength(0)
            expect(exportState.closed).toBe(false)
            expect(picked(target)).toBe(1)
        })
    })
})