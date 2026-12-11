// @vitest-environment happy-dom

/**
 * `GridCatalog.svelte` and `CharacterSimpleList.svelte` with the per-character meta (#1703): the library thumbnail reaches the
 * Grid tile, the List row and the Simple row (U-9), and the Grid bulk menu offers Memo, Set and Remove for one pick (U-11,
 * U-11b). The rule of which entries a selection gets is `charMetaMenu.test.ts`; here the screen is driven.
 *
 * Test labels: `(N)` is a new-behaviour guard whose evidence is the mutant that makes it fail (named in the row), `(G)` passes
 * before and after.
 *
 * MOCKED: the module set of `GridCatalog.cardUpdate.svelte.test.ts` (same directory), plus `getCharImage` (a spy that answers
 * a style per location and records what was asked) and `pickLibraryThumbnail` (a spy: the render pipeline is
 * `characterMetaThumb.test.ts`). The meta writers, the memo dialog and its controller are real. Geometry is faked and pointer
 * events are synthetic; a device behaves differently in ways no jsdom-like run shows.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../ts/storage/database.svelte'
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

const h = vi.hoisted(() => ({
    alertSelectSpy: vi.fn(),
    alertNormalSpy: vi.fn(),
    selectFileSpy: vi.fn(),
    pickSpy: vi.fn(),
    imageSpy: vi.fn(),
    requestSaveSpy: vi.fn(),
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
            requestSaveNow: h.requestSaveSpy,
            hasUnsavedSaveMarks: vi.fn(() => false),
            requestNetSweep: vi.fn(),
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
        getCharImage: h.imageSpy as unknown as typeof actual.getCharImage,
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

vi.mock(import('../../ts/characterMetaThumb'), async (importOriginal) => ({
    ...(await importOriginal()),
    pickLibraryThumbnail: h.pickSpy,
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
import { readCharMeta } from '../../ts/characterMeta'
import GridCatalog from './GridCatalog.svelte'
import { resetCharListAvatarCacheForTest } from './CharListAvatar.svelte'

//#region fixtures and helpers

type CharacterFixture = Database['characters'][number]
type OrderFixture = Database['characterOrder']

const THUMB_A = 'assets/thumbA1.jpg'
const AVATAR_A = 'assets/avatarA1.png'
const AVATAR_B = 'assets/avatarB1.png'

function makeCharacter(chaId: string, name: string, image: string): CharacterFixture {
    return {
        chaId,
        name,
        type: 'character',
        image,
        creatorNotes: '',
        chatPage: 0,
        lastInteraction: 0,
        chats: [{ id: `${chaId}-chat`, message: [], note: '', name: '', localLore: [] }],
    } as unknown as CharacterFixture
}

/** A (with an avatar and, by default, a library thumbnail), B (an avatar, no entry) and C (a second character for multi-picks). */
function fixture(meta: unknown = { v: 1, entries: [{ chaId: 'A', thumb: THUMB_A, memo: 'old memo' }] }): void {
    DBState.db = {
        formatversion: 5,
        botPresetsId: 0,
        botPresets: [],
        modules: [],
        loadouts: [],
        plugins: [],
        pluginCustomStorage: {},
        characters: [makeCharacter('A', 'Alpha', AVATAR_A), makeCharacter('B', 'Bravo', AVATAR_B), makeCharacter('C', 'Charlie', '')],
        characterOrder: ['A', 'B', 'C'] as unknown as OrderFixture,
        hideAllImages: false,
        ...(meta === undefined ? {} : { risutaniumCharMeta: meta }),
    } as unknown as Database
}

async function settle(): Promise<void> {
    for (let i = 0; i < 8; i++) {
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

async function withMounted(tab: string, body: (target: HTMLElement) => void | Promise<void>): Promise<void> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const app = mount(GridCatalog, { target, props: { endGrid: () => {} } }) as Record<string, unknown>
    try {
        await settle()
        clickButton(target, tab)
        await settle()
        await body(target)
    } finally {
        await unmount(app as never)
        target.remove()
    }
}

const withGrid = (body: (target: HTMLElement) => void | Promise<void>) => withMounted(language.grid, body)

const editButton = (root: ParentNode): HTMLButtonElement | undefined =>
    buttonByText(root, language.othersUi.editMode) ?? buttonByText(root, language.othersUi.editDone)
const charTile = (root: ParentNode, name: string): HTMLButtonElement | null =>
    root.querySelector<HTMLButtonElement>(`[data-charlist-key] button[aria-label="${name}"]`)

async function enter(root: ParentNode): Promise<void> {
    editButton(root)!.click()
    await settle()
}

async function tap(root: ParentNode, name: string): Promise<void> {
    charTile(root, name)!.click()
    await settle()
}

function contextMenu(target: Element): void {
    target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
}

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

const MEMO = language.charMemoMenu
const LOG = language.charLogMenu
const THUMB_SET = language.charThumbSetMenu
const THUMB_CLEAR = language.charThumbClearMenu

const askedLocations = (): string[] => h.imageSpy.mock.calls.map((call) => call[0] as string)
const entryOf = (chaId: string) => {
    const read = readCharMeta(DBState.db.risutaniumCharMeta)
    return read.kind === 'readable' ? read.value.entries.find((entry) => entry.chaId === chaId) : undefined
}

const FOUR_COLUMNS = 312
let clientWidthDescriptor: PropertyDescriptor | undefined

beforeEach(() => {
    localStorage.clear()
    resetCharListAvatarCacheForTest()
    for (const spy of [h.alertNormalSpy, h.selectFileSpy, h.pickSpy, h.imageSpy, h.requestSaveSpy, h.alertSelectSpy]) {
        spy.mockReset()
    }
    h.imageSpy.mockImplementation(async (loc: string) => `background: url("blob:${loc}");`)
    h.selectFileSpy.mockImplementation(async () => [new File([new Uint8Array([1])], 'pic.png')])
    h.pickSpy.mockImplementation(async () => 'written')
    menus = []
    answerOpenMenu = null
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
    vi.useRealTimers()
    vi.unstubAllGlobals()
    document.body.replaceChildren()
    if (clientWidthDescriptor) {
        Object.defineProperty(HTMLElement.prototype, 'clientWidth', clientWidthDescriptor)
    } else {
        delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth
    }
})

//#endregion

describe('library thumbnails reach the avatars (U-9)', () => {
    test('(N) the Grid tile asks the thumbnail for a character with an entry and the avatar for one without', async () => {
        fixture()
        await withGrid(async () => {
            expect(askedLocations()).toContain(THUMB_A)
            expect(askedLocations()).toContain(AVATAR_B)
            expect(askedLocations()).not.toContain(AVATAR_A)
        })
    })

    test('(N) the List row does the same', async () => {
        fixture()
        await withMounted(language.list, async () => {
            expect(askedLocations()).toContain(THUMB_A)
            expect(askedLocations()).toContain(AVATAR_B)
            expect(askedLocations()).not.toContain(AVATAR_A)
        })
    })

    test('(N) the Simple row does the same', async () => {
        fixture()
        await withMounted(language.simple, async () => {
            expect(askedLocations()).toContain(THUMB_A)
            expect(askedLocations()).toContain(AVATAR_B)
            expect(askedLocations()).not.toContain(AVATAR_A)
        })
    })

    test('(N) an unreadable meta passes no thumbnail: every avatar shows', async () => {
        fixture({ v: 9, entries: 'future' })
        await withGrid(async () => {
            expect(askedLocations()).toContain(AVATAR_A)
            expect(askedLocations()).not.toContain(THUMB_A)
        })
    })

    test('(N) an entry whose thumbnail is not an asset path is treated as absent at display', async () => {
        fixture({ v: 1, entries: [{ chaId: 'A', thumb: 'data:image/jpeg;base64,AAAA' }] })
        await withGrid(async () => {
            expect(askedLocations()).toContain(AVATAR_A)
            expect(askedLocations()).not.toContain('data:image/jpeg;base64,AAAA')
        })
    })
})

describe('the Grid bulk menu entries (U-11, U-11b)', () => {
    test('(N) U-11 one pick with a thumbnail offers Memo, Set and Remove; one without offers Memo and Set', async () => {
        fixture()
        await withGrid(async (target) => {
            await enter(target)
            const withThumb = await menuOn(target, 'Alpha')
            expect(withThumb).toEqual(expect.arrayContaining([MEMO, THUMB_SET, THUMB_CLEAR]))
            await answer(String(withThumb.length - 1))
            await tap(target, 'Alpha')
            const without = await menuOn(target, 'Bravo')
            expect(without).toEqual(expect.arrayContaining([MEMO, THUMB_SET]))
            expect(without).not.toContain(THUMB_CLEAR)
        })
    })

    test('(N) U-11 two picks offer none of them', async () => {
        fixture()
        await withGrid(async (target) => {
            await enter(target)
            await tap(target, 'Alpha')
            const labels = await menuOn(target, 'Bravo')
            for (const label of [MEMO, THUMB_SET, THUMB_CLEAR]) {
                expect(labels).not.toContain(label)
            }
        })
    })

    test('(N) U-11b Set releases the menu guard before the chooser and re-resolves the character by identity after it', async () => {
        fixture()
        let finish: (files: File[]) => void = () => {}
        h.selectFileSpy.mockImplementation(() => new Promise<File[]>((resolve) => { finish = resolve }))
        await withGrid(async (target) => {
            await enter(target)
            const labels = await menuOn(target, 'Bravo')
            await answer(String(labels.indexOf(THUMB_SET)))
            expect(h.selectFileSpy).toHaveBeenCalledTimes(1)
            // The chooser is still open: a second menu can open, which it could not if the guard were held.
            const second = await menuOn(target, 'Bravo')
            expect(menus).toHaveLength(2)
            expect(second).toContain(THUMB_SET)
            await answer(String(second.length - 1))
            // The character leaves while the chooser is open: nothing is rendered or stored for it.
            DBState.db.characters.splice(1, 1)
            await settle()
            finish([new File([new Uint8Array([1])], 'pic.png')])
            await settle()
            expect(h.pickSpy).not.toHaveBeenCalled()
        })
    })

    test('(N) U-11b Set passes the chosen file and the character id to the pipeline', async () => {
        fixture()
        const file = new File([new Uint8Array([1, 2])], 'chosen.png')
        h.selectFileSpy.mockImplementation(async () => [file])
        await withGrid(async (target) => {
            await enter(target)
            const labels = await menuOn(target, 'Bravo')
            await answer(String(labels.indexOf(THUMB_SET)))
            expect(h.pickSpy).toHaveBeenCalledTimes(1)
            expect(h.pickSpy.mock.calls[0][0]).toBe('B')
            expect(h.pickSpy.mock.calls[0][1]).toBe(file)
        })
    })

    test('(N) F5 Set on an unreadable meta announces once and opens no chooser', async () => {
        fixture({ v: 9, entries: 'future' })
        await withGrid(async (target) => {
            await enter(target)
            const labels = await menuOn(target, 'Bravo')
            await answer(String(labels.indexOf(THUMB_SET)))
            expect(h.alertNormalSpy).toHaveBeenCalledTimes(1)
            expect(h.alertNormalSpy).toHaveBeenCalledWith(language.charMetaUnreadable)
            expect(h.selectFileSpy).not.toHaveBeenCalled()
            expect(h.pickSpy).not.toHaveBeenCalled()
            expect(DBState.db.risutaniumCharMeta).toEqual({ v: 9, entries: 'future' })
        })
    })

    test('(N) Remove clears the thumbnail and keeps the memo', async () => {
        fixture()
        await withGrid(async (target) => {
            await enter(target)
            const labels = await menuOn(target, 'Alpha')
            await answer(String(labels.indexOf(THUMB_CLEAR)))
            expect(entryOf('A')).toEqual({ chaId: 'A', memo: 'old memo' })
        })
    })

    test('(N) Memo opens the dialog with the stored memo; Back commits an edit into DBState.db and closes it', async () => {
        fixture()
        await withGrid(async (target) => {
            await enter(target)
            const labels = await menuOn(target, 'Alpha')
            await answer(String(labels.indexOf(MEMO)))
            const dialog = target.querySelector('[role="dialog"]')
            expect(dialog).not.toBeNull()
            const field = dialog!.querySelector('textarea')!
            expect(field.value).toBe('old memo')
            field.value = 'new memo'
            field.dispatchEvent(new Event('input', { bubbles: true }))
            flushSync()
            expect(window.__risuTaniumBack?.()).toBe(true)
            await settle()
            expect(entryOf('A')?.memo).toBe('new memo')
            expect(target.querySelector('[role="dialog"]')).toBeNull()
        })
    })
})

describe('the Grid change log entry (T3-U2)', () => {
    const LOGGED = { v: 1, entries: [{ chaId: 'A', log: [[1_000_000, 'new'], [2_000_000, 'trash']] }, { chaId: 'B', log: [[3_000_000, 'update']] }] }

    test('(N) T3-U2 one pick lists Change log right after Memo; two picks do not list it', async () => {
        fixture(LOGGED)
        await withGrid(async (target) => {
            await enter(target)
            const one = await menuOn(target, 'Alpha')
            expect(one.indexOf(LOG)).toBe(one.indexOf(MEMO) + 1)
            await answer(String(one.length - 1))
            // Alpha stays picked after Cancel, so a menu on Bravo holds two picks.
            const two = await menuOn(target, 'Bravo')
            expect(two).not.toContain(LOG)
        })
    })

    test('(N) T3-U2 the dialog opens with that character\'s rows, newest first, and Escape closes it', async () => {
        fixture(LOGGED)
        await withGrid(async (target) => {
            await enter(target)
            const labels = await menuOn(target, 'Bravo')
            await answer(String(labels.indexOf(LOG)))
            const dialog = target.querySelector('[role="dialog"]')
            expect(dialog).not.toBeNull()
            expect(dialog!.querySelector('h2')?.textContent).toBe(language.charLogTitle('Bravo'))
            const rows = Array.from(dialog!.querySelectorAll('li'))
            expect(rows).toHaveLength(1)
            expect(rows[0].textContent).toContain(language.charLogUpdate)
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
            await settle()
            expect(target.querySelector('[role="dialog"]')).toBeNull()
        })
    })

    test('(N) T3-U2 a character with no entry shows the empty text; Back closes the dialog', async () => {
        fixture(LOGGED)
        await withGrid(async (target) => {
            await enter(target)
            const labels = await menuOn(target, 'Charlie')
            await answer(String(labels.indexOf(LOG)))
            expect(target.querySelector('[role="dialog"]')?.textContent).toContain(language.charLogEmpty)
            expect(window.__risuTaniumBack?.()).toBe(true)
            await settle()
            expect(target.querySelector('[role="dialog"]')).toBeNull()
        })
    })

    test('(N) T3-U2 the dialog follows the character by id: it closes when the character leaves the live list', async () => {
        fixture(LOGGED)
        await withGrid(async (target) => {
            await enter(target)
            const labels = await menuOn(target, 'Bravo')
            await answer(String(labels.indexOf(LOG)))
            expect(target.querySelector('[role="dialog"]')).not.toBeNull()
            DBState.db.characters.splice(0, 1)
            await settle()
            expect(target.querySelector('[role="dialog"]')?.querySelector('h2')?.textContent).toBe(language.charLogTitle('Bravo'))
            DBState.db.characters.splice(0, 1)
            await settle()
            expect(target.querySelector('[role="dialog"]')).toBeNull()
        })
    })
})
