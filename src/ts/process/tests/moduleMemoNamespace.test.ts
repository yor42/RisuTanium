// @vitest-environment node

/**
 * `getModules` selects database rows by id and by namespace. Its memo must follow an in-place edit of a row's id or
 * namespace, a row replaced at its position, and a list that grew or shrank, while an untouched list keeps returning the
 * same array. Drives the REAL `modules.ts`, mocked like `moduleAssetsMemo.test.ts`.
 *
 * Labels: R = regression reproducer (fails on the pre-change base), G = guard (passes before and after).
 */
import { describe, test, expect, vi, beforeAll, beforeEach } from 'vitest'
import { writable, get } from 'svelte/store'
import { MODULE_STUB_KEY } from '../../storage/moduleStub'

//#region module mocks

vi.mock(import('../../parser/parser.svelte'), () => ({
    hasher: vi.fn((s: string) => s),
    risuChatParser: vi.fn((text: string) => text ?? ''),
}) as unknown as typeof import('../../parser/parser.svelte'))

vi.mock(import('../../stores.svelte'), () => {
    const state = { db: {} as any }
    return {
        DBState: state,
        selectedCharID: writable(-1),
        ReloadChatPointer: writable({} as Record<number, number>),
        ReloadGUIPointer: writable(0),
        CurrentTriggerIdStore: writable(null),
        HideIconStore: writable(false),
        moduleBackgroundEmbedding: writable(''),
    } as unknown as typeof import('../../stores.svelte')
})

vi.mock(import('../../alert'), () => ({
    alertError: vi.fn(),
    alertInput: vi.fn(async () => ''),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(async () => ''),
    alertConfirm: vi.fn(async () => true),
    alertClear: vi.fn(),
    alertModuleSelect: vi.fn(async () => -1),
    alertStore: writable({ type: '', msg: '' }),
    alertWait: vi.fn(),
}) as unknown as typeof import('../../alert'))

vi.mock(import('../../globalApi.svelte'), () => ({
    fetchNative: vi.fn(),
    readImage: vi.fn(),
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
    AppendableBuffer: class {},
    LocalWriter: class {},
    VirtualWriter: class {},
    downloadFile: vi.fn(),
    saveAsset: vi.fn(async () => ''),
}) as unknown as typeof import('../../globalApi.svelte'))

vi.mock(import('../../tokenizer'), () => ({
    tokenize: vi.fn(async () => 1),
}) as unknown as typeof import('../../tokenizer'))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(),
    readFile: vi.fn(),
    BaseDirectory: { AppData: 0 },
}))

vi.mock(import('../../util'), () => ({
    asBuffer: vi.fn(),
    getPersonaPrompt: vi.fn(() => ''),
    getUserIcon: vi.fn(() => ''),
    getUserName: vi.fn(() => 'User'),
    checkPersonaBinded: vi.fn(() => false),
    selectSingleFile: vi.fn(),
    parseKeyValue: () => [],
    sleep: (ms: number) => new Promise((res) => setTimeout(res, ms)),
}) as unknown as typeof import('../../util'))

vi.mock(import('../lorebook.svelte'), () => ({
    loadLoreBookV3Prompt: vi.fn(async () => ({ actives: [] })),
    convertExternalLorebook: vi.fn((v: unknown) => v),
}) as unknown as typeof import('../lorebook.svelte'))

vi.mock(import('../../media'), () => ({
    compressImage: vi.fn(async (v: unknown) => v),
}) as unknown as typeof import('../../media'))

vi.mock(import('../../rpack/rpack_js'), () => ({
    decodeRPack: vi.fn(async () => new Uint8Array()),
    encodeRPack: vi.fn(async () => new Uint8Array()),
}) as unknown as typeof import('../../rpack/rpack_js'))

vi.mock(import('../../interchangeability'), () => ({
    convertCharacterToModule: vi.fn(),
    convertModuleToCharacter: vi.fn(),
}) as unknown as typeof import('../../interchangeability'))

vi.mock(import('../../characterCards'), () => ({
    exportCharacterCard: vi.fn(),
    importCharacterProcess: vi.fn(),
}) as unknown as typeof import('../../characterCards'))

vi.mock(import('../../storage/database.svelte'), async () => {
    const stores = await import('../../stores.svelte')
    const DBState = stores.DBState as unknown as { db: any }
    const selectedCharID = stores.selectedCharID
    const getCurrentCharacter = () => {
        DBState.db.characters ??= []
        return DBState.db.characters[get(selectedCharID)]
    }
    const getCurrentChat = () => {
        const char = getCurrentCharacter()
        return char?.chats?.[char.chatPage]
    }
    return {
        presetTemplate: {},
        getDatabase: vi.fn(() => DBState.db),
        setDatabase: vi.fn((d: unknown) => { DBState.db = d }),
        getCurrentCharacter: vi.fn(getCurrentCharacter),
        getCurrentChat: vi.fn(getCurrentChat),
    } as unknown as typeof import('../../storage/database.svelte')
})

//#endregion


type Row = { id: string, name: string, description: string, namespace?: string, [MODULE_STUB_KEY]?: number }

let modulesApi: typeof import('../modules')
let DBState: { db: any }

beforeAll(async () => {
    modulesApi = await import('../modules')
    DBState = (await import('../../stores.svelte')).DBState as unknown as { db: any }
})

function installDb(modules: Row[], enabled: string[] = modules.map((m) => m.id)) {
    DBState.db = { characters: [], modules, enabledModules: enabled, moduleIntergration: '', personas: [] }
    modulesApi.refreshModules()
}


const row = (id: string, namespace?: string): Row => ({ id, name: id, description: '', ...(namespace ? { namespace } : {}) })
const ids = () => modulesApi.getModules().map((m: { id: string }) => m.id)

beforeEach(() => {
    installDb([])
})

describe('getModules memo', () => {
    test('G an-untouched-list-returns-the-same-array', () => {
        installDb([row('A'), row('B', 'NS')], ['NS'])
        const first = modulesApi.getModules()
        expect(first.map((m: { id: string }) => m.id)).toEqual(['B'])
        expect(modulesApi.getModules()).toBe(first)
    })

    test('R an-in-place-namespace-edit-is-selected', () => {
        installDb([row('A'), row('B', 'NS')], ['NS'])
        expect(ids()).toEqual(['B'])
        DBState.db.modules[0].namespace = 'NS'
        expect(ids()).toEqual(['A', 'B'])
        DBState.db.modules[1].namespace = 'other'
        expect(ids()).toEqual(['A'])
    })

    test('R an-in-place-id-edit-is-selected', () => {
        installDb([row('A'), row('B')], ['A'])
        expect(ids()).toEqual(['A'])
        DBState.db.modules[0].id = 'Z'
        DBState.db.modules[1].id = 'A'
        expect(ids()).toEqual(['A'])
        expect(modulesApi.getModules()[0]).toBe(DBState.db.modules[1])
    })

    test('R a-row-replaced-at-its-position-is-returned', () => {
        installDb([row('A'), row('B')], ['A'])
        modulesApi.getModules()
        const replacement = row('A')
        DBState.db.modules[0] = replacement
        expect(modulesApi.getModules()[0]).toBe(replacement)
    })

    test('R a-pushed-row-in-a-selected-namespace-is-selected', () => {
        installDb([row('A')], ['NS'])
        expect(ids()).toEqual([])
        DBState.db.modules.push(row('B', 'NS'))
        expect(ids()).toEqual(['B'])
    })

    test('R a-removed-trailing-row-is-dropped', () => {
        installDb([row('A'), row('B', 'NS')], ['NS'])
        expect(ids()).toEqual(['B'])
        DBState.db.modules.pop()
        expect(ids()).toEqual([])
    })

    test('R a-fresh-memo-over-a-database-without-a-module-list-returns-empty', async () => {
        // A fresh module instance has the memo's initial state, which a database with no list must still match.
        vi.resetModules()
        const fresh = await import('../modules')
        const stores = await import('../../stores.svelte')
        ;(stores.DBState as unknown as { db: unknown }).db = { characters: [], enabledModules: [], moduleIntergration: '', personas: [] }
        expect(fresh.getModules()).toEqual([])
    })
})
