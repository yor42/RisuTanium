/**
 * The Undo of an Iris create card (`createdUndoAction` in `src/ts/libraryUndo.ts`): it finds the created character by chaId when
 * it runs and moves it to the trash through the library's own `trashCharacterBySlot`, so the trash writes, the stop of running
 * work and the deselect are `trashSlotsNow`'s. It refuses nothing for an open or busy character (MC-15572).
 *
 * REAL and unmocked here: `characters.ts`, `chatOrigin.ts`, `globalApi.svelte.ts` (`checkCharOrder`), `trashOrigin.ts`, the save
 * marks with a real tracker, the toast host and a real `$state` database. The module-mock set is the one of
 * `libraryUndo.trash.svelte.test.ts`.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { get, writable } from 'svelte/store'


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

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => (globalThis as unknown as { __testDBState: unknown }).__testDBState),
    setDatabase: vi.fn(),
    presetTemplate: { name: 'test-preset' },
    defaultSdDataFunc: vi.fn(() => ({})),
    saveImage: vi.fn(),
    getCharacterByIndex: vi.fn(),
    setCharacterByIndex: vi.fn(),
    appVer: 'test',
    appSubVer: 'test',
    getCurrentCharacter: vi.fn(),
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Record<string, unknown> })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        botMakerMode: writable(false),
        loadedStore: writable(false),
        LoadingStatusState: { text: '' },
        ReloadGUIPointer: writable(0),
        bodyIntercepterStore: writable(null),
        savingStoppedReason: writable(null),
        CharEmotion: writable({}),
        MobileGUIStack: writable([]),
        OpenRealmStore: writable(null),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/alert'), () => ({
    alertClear: vi.fn(),
    alertConfirm: vi.fn(async () => true),
    alertError: vi.fn(),
    alertWait: vi.fn(),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
    alertToast: vi.fn(),
    alertInput: vi.fn(),
    alertNormalWait: vi.fn(),
    alertAddCharacter: vi.fn(),
    alertStore: writable({ type: 'none', msg: '' }),
    waitAlert: vi.fn(async () => {}),
}))

vi.mock(import('src/ts/util'), () => ({
    changeFullscreen: vi.fn(),
    checkNullish: vi.fn((v: unknown) => v === null || v === undefined),
    sleep: vi.fn(async () => {}),
    sleepForever: vi.fn(async () => {}),
    findCharacterbyId: vi.fn(),
    findCharacterIndexbyId: vi.fn(() => -1),
    getUserName: vi.fn(() => 'User'),
    selectMultipleFile: vi.fn(),
    selectSingleFile: vi.fn(),
}) as unknown as typeof import('src/ts/util'))

vi.mock('@tauri-apps/api/core', () => ({
    convertFileSrc: vi.fn((p: string) => p),
    invoke: vi.fn(async () => undefined),
}))

vi.mock('@tauri-apps/api/path', () => ({
    appDataDir: vi.fn(async () => '/appdata'),
    join: vi.fn(async (...p: string[]) => p.join('/')),
    basename: vi.fn(async (p: string) => p.split('/').pop()),
}))

vi.mock('@tauri-apps/plugin-shell', () => ({
    open: vi.fn(async () => {}),
}))

vi.mock('streamsaver', () => ({
    default: {},
}))

vi.mock('@tauri-apps/api/webviewWindow', () => ({
    getCurrentWebviewWindow: vi.fn(() => ({
        listen: vi.fn(),
        setTitle: vi.fn(),
    })),
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    BaseDirectory: { AppData: 0, Download: 1 },
    writeFile: vi.fn(async () => {}),
    readFile: vi.fn(async () => new Uint8Array()),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(async () => {}),
    readDir: vi.fn(async () => []),
    remove: vi.fn(async () => {}),
}))

vi.mock('@tauri-apps/plugin-http', () => ({
    fetch: vi.fn(async () => new Response(null, { status: 404 })),
}))

vi.mock('@tauri-apps/plugin-dialog', () => ({
    save: vi.fn(async () => null),
}))

vi.mock('@tauri-apps/api/event', () => ({
    listen: vi.fn(async () => vi.fn()),
}))

vi.mock(import('src/ts/update'), () => ({
    checkRisuUpdate: vi.fn(async () => {}),
}))

vi.mock(import('src/ts/plugins/plugins.svelte'), () => ({
    loadPlugins: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/plugins/plugins.svelte'))

vi.mock(import('src/ts/parser/parser.svelte'), () => ({
    hasher: vi.fn((s: string) => s),
    parseMarkdownSafe: vi.fn(),
}) as unknown as typeof import('src/ts/parser/parser.svelte'))

vi.mock(import('src/ts/characterCards'), () => ({
    characterURLImport: vi.fn(),
    importCharacter: vi.fn(),
    hubURL: 'https://example.invalid',
}) as unknown as typeof import('src/ts/characterCards'))

vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), () => ({
    registerDbChangeEffects: vi.fn(),
}) as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte'))

vi.mock(import('src/ts/storage/autoStorage'), () => ({
    AutoStorage: class {
        getItem = vi.fn(async (_key: string) => null as unknown)
        setItem = vi.fn(async () => null)
        keys = vi.fn(async () => [] as string[])
        removeItem = vi.fn(async () => {})
    },
}) as unknown as typeof import('src/ts/storage/autoStorage'))

vi.mock(import('src/ts/gui/animation'), () => ({
    updateAnimationSpeed: vi.fn(),
}) as unknown as typeof import('src/ts/gui/animation'))

vi.mock(import('src/ts/gui/colorscheme'), () => ({
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('src/ts/gui/colorscheme'))

vi.mock(import('src/ts/observer.svelte'), () => ({
    startObserveDom: vi.fn(),
}) as unknown as typeof import('src/ts/observer.svelte'))

vi.mock(import('src/ts/gui/guisize'), () => ({
    updateGuisize: vi.fn(),
}) as unknown as typeof import('src/ts/gui/guisize'))

vi.mock(import('src/ts/hotkey'), () => ({
    initMobileGesture: vi.fn(),
}) as unknown as typeof import('src/ts/hotkey'))

vi.mock(import('src/ts/process/modules'), () => ({
    moduleUpdate: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/process/modules'))

vi.mock(import('src/ts/process/coldstorage.svelte'), () => ({
    getColdStorageItem: vi.fn(),
}) as unknown as typeof import('src/ts/process/coldstorage.svelte'))

vi.mock(import('src/ts/media'), () => ({
    getImageType: vi.fn(),
}) as unknown as typeof import('src/ts/media'))

vi.mock(import('src/ts/process/inlayScreen'), () => ({
    updateInlayScreen: vi.fn(),
}) as unknown as typeof import('src/ts/process/inlayScreen'))

vi.mock(import('src/ts/translator/translator'), () => ({
    translateHTML: vi.fn(),
}) as unknown as typeof import('src/ts/translator/translator'))

vi.mock(import('src/ts/process/index.svelte'), () => ({
    doingChat: writable(false),
}) as unknown as typeof import('src/ts/process/index.svelte'))

vi.mock(import('src/ts/pngChunk'), () => ({
    PngChunk: class {},
}) as unknown as typeof import('src/ts/pngChunk'))

vi.mock(import('src/ts/media/avatarThumb'), () => ({
    getAvatarThumbSrc: vi.fn(),
    isThumbEligible: vi.fn(() => false),
}) as unknown as typeof import('src/ts/media/avatarThumb'))

//#endregion

import { DBState, selectedCharID, selIdState } from 'src/ts/stores.svelte'
import { liveCharacterCheck, requiresFullEncoderReload } from 'src/ts/globalApi.svelte'
import { restoreCharacterFromTrash } from 'src/ts/characters'
import { registerWork, hasWorkIn, type WorkHandle } from 'src/ts/process/chatOrigin'
import { createdUndoAction, postCreatedUndo } from 'src/ts/libraryUndo'
import { resetToastHostForTests, toastHost } from 'src/ts/toast/toastHost.svelte'
import { language } from 'src/lang'
import type { Database, folder } from 'src/ts/storage/database.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'

//#region fixtures

type Ch = Database['characters'][number]
type OrderEntry = string | folder

const mk = (chaId: string, trashTime?: number): Ch => ({
    chaId, name: chaId, type: 'character', chatPage: 0,
    chats: [{ id: `${chaId}-chat`, message: [], note: '', name: '', localLore: [] }],
    trashTime,
}) as unknown as Ch

function install(order: OrderEntry[], chars: Ch[]): void {
    DBState.db = {
        formatversion: 5, botPresetsId: 0, botPresets: [], modules: [], enabledModules: [], loadouts: [], plugins: [],
        pluginCustomStorage: {}, characterOrder: order, characters: chars,
    } as unknown as Database
    ;(globalThis as unknown as { __testDBState: unknown }).__testDBState = DBState.db
    selectedCharID.set(-1)
    selIdState.selId = -1
    liveCharacterCheck()
}

const listed = (chaId: string): Ch => DBState.db.characters.find((c) => c.chaId === chaId)!
const dbNow = (): unknown => $state.snapshot(DBState.db)
const orderNow = (): OrderEntry[] => $state.snapshot(DBState.db.characterOrder) as OrderEntry[]
const originsNow = (): unknown => $state.snapshot(DBState.db.trashOrigins ?? [])

const openHandles: WorkHandle[] = []

let tracker: toSaveType

beforeEach(() => {
    requiresFullEncoderReload.state = false
    tracker = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
    installCharacterSaveMarks({ tracker, schedule: vi.fn<() => void>() })
    resetToastHostForTests()
})

afterEach(() => {
    for (const handle of openHandles.splice(0)) {
        handle.end()
    }
    resetCharacterSaveMarksForTest()
})

//#endregion

describe('UI2-T3 the Undo of a created character finds it when it runs', () => {
    test('rule C1: it moves the slot to the trash with the library\'s own writes and says so', () => {
        install(['P', 'C'], [mk('P'), mk('C')])

        const outcome = createdUndoAction('C').run()

        expect(outcome).toEqual({ ok: true, text: language.iris.createUndone })
        expect(listed('C').trashTime).toBeTypeOf('number')
        expect(DBState.db.characters).toHaveLength(2)
        expect(orderNow()).toEqual(['P'])
        expect(JSON.stringify(originsNow())).toContain('"C"')
        expect(tracker.character).toContain('C')
        restoreCharacterFromTrash(listed('C'))
        expect(listed('C').trashTime).toBeUndefined()
        expect(orderNow()).toEqual(['P', 'C'])
    })

    test('rule C2 (a): a character already in the trash is refused with nothing written', () => {
        install(['P'], [mk('P'), mk('C', 5)])
        const before = dbNow()

        expect(createdUndoAction('C').run()).toEqual({ ok: false, text: language.iris.createUndoGone })

        expect(listed('C').trashTime).toBe(5)
        expect(dbNow()).toEqual(before)
    })

    test('rule C2 (b): no slot with that id is refused with nothing written', () => {
        install(['P'], [mk('P')])
        const before = dbNow()

        expect(createdUndoAction('C').run()).toEqual({ ok: false, text: language.iris.createUndoGone })

        expect(dbNow()).toEqual(before)
    })

    test('rule C2 (c): a slot swapped in with the same id after the toast was posted is the one trashed', () => {
        install(['P', 'C'], [mk('P'), mk('C')])
        const action = createdUndoAction('C')
        const at = DBState.db.characters.findIndex((c) => c.chaId === 'C')
        DBState.db.characters.splice(at, 1, mk('C'))

        expect(action.run()).toEqual({ ok: true, text: language.iris.createUndone })

        expect(listed('C').trashTime).toBeTypeOf('number')
    })

    test('rule C2 (d): an edited character is trashed as it is now', () => {
        install(['C'], [mk('C')])
        listed('C').name = 'Edited'

        expect(createdUndoAction('C').run()).toEqual({ ok: true, text: language.iris.createUndone })

        expect(listed('C').trashTime).toBeTypeOf('number')
        expect(listed('C').name).toBe('Edited')
    })

    test('rule C2 (e): a twin of the id is not trashable: failed text and nothing is trashed', () => {
        install(['C'], [mk('C'), mk('C')])
        const before = dbNow()

        expect(createdUndoAction('C').run()).toEqual({ ok: false, text: language.iris.createUndoFailed })

        expect(DBState.db.characters.some((c) => c.trashTime)).toBe(false)
        expect(dbNow()).toEqual(before)
    })

    test('rule C2 (f): a second run is refused as gone', async () => {
        install(['C'], [mk('C')])
        const action = createdUndoAction('C')

        expect((await action.run()).ok).toBe(true)
        expect(await action.run()).toEqual({ ok: false, text: language.iris.createUndoGone })
    })

    test('rule C3: the action id is distinct from a library trash Undo and the failed text is the create one', () => {
        const action = createdUndoAction('C')
        expect(action.id).toBe('iris-create:C')
        expect(action.failedText).toBe(language.iris.createUndoFailed)
    })

    test('rule C4: posting shows one toast with the created text', () => {
        postCreatedUndo('C')
        expect(toastHost.visible).toHaveLength(1)
        expect(toastHost.visible[0].text).toBe(language.iris.createUndoToast)
    })
})

describe('UI2-T3g and UI2-T3h MC-15572: the Undo refuses nothing for an open or busy character', () => {
    test('rule C5 (T3g): the open character is trashed and deselected', () => {
        install(['P', 'C'], [mk('P'), mk('C')])
        const at = DBState.db.characters.findIndex((c) => c.chaId === 'C')
        selectedCharID.set(at)
        selIdState.selId = at

        expect(createdUndoAction('C').run()).toEqual({ ok: true, text: language.iris.createUndone })

        expect(listed('C').trashTime).toBeTypeOf('number')
        expect(get(selectedCharID)).toBe(-1)
    })

    test('rule C6 (T3h): a character with running work is trashed and its work is stopped once', () => {
        install(['P', 'C'], [mk('P'), mk('C')])
        const stop = vi.fn()
        openHandles.push(registerWork({ chaId: 'C', chatId: 'chat-x' }, stop))
        expect(hasWorkIn({ chaId: 'C' })).toBe(true)

        expect(createdUndoAction('C').run()).toEqual({ ok: true, text: language.iris.createUndone })

        expect(stop).toHaveBeenCalledTimes(1)
        expect(listed('C').trashTime).toBeTypeOf('number')
    })
})