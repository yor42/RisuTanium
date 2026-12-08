// @vitest-environment node

/**
 * `getModuleAssets` returns the same array while the ordered list of included module asset lists is unchanged, and a
 * fresh concat as soon as one of them is replaced, grows or shrinks, a list is not an `AssetList`, or the order of the
 * modules changes. Drives the REAL `modules.ts` over a plain `DBState.db`, with its unrelated import/export
 * dependencies mocked the way `moduleProducerSkip.test.ts` does.
 *
 * Labels: R = regression reproducer (fails on the pre-change base at an assertion), G = guard (passes before and
 * after the change).
 */
import { describe, test, expect, vi, beforeAll, beforeEach } from 'vitest'
import { writable, get } from 'svelte/store'
import { MODULE_STUB_KEY } from '../../storage/moduleStub'
import { toAssetList, type AssetTuple } from '../../storage/assetList'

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

type Row = { id: string, name: string, description: string, assets?: AssetTuple[], [MODULE_STUB_KEY]?: number }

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

function tuples(prefix: string, count: number): AssetTuple[] {
    const list: AssetTuple[] = []
    for (let i = 0; i < count; i++) {
        list.push([`${prefix}${i}`, `assets/${prefix}${i}.png`, 'png'])
    }
    return list
}

function installed(id: string, assets: AssetTuple[]): Row {
    return { id, name: id, description: '', assets: toAssetList(assets) }
}

/** Counts the reads of every element of an installed list, as the concat of a rebuild makes them. */
function countReads(row: Row, counter: { reads: number }) {
    const list = row.assets as AssetTuple[]
    const source = [...list]
    for (let i = 0; i < source.length; i++) {
        Object.defineProperty(list, i, {
            get() {
                counter.reads += 1
                return source[i]
            },
            enumerable: true,
            configurable: true,
        })
    }
}

beforeEach(() => {
    installDb([])
})

describe('getModuleAssets memo', () => {
    test('R U1 an-unchanged-set-of-installed-lists-returns-the-same-array-without-reading-elements', () => {
        const a = installed('A', tuples('a', 30))
        const b = installed('B', tuples('b', 20))
        const counter = { reads: 0 }
        countReads(a, counter)
        countReads(b, counter)
        installDb([a, b])

        const first = modulesApi.getModuleAssets()
        counter.reads = 0
        const second = modulesApi.getModuleAssets()

        expect(first.length).toBe(50)
        expect(second).toBe(first)
        expect(counter.reads).toBe(0)
    })

    test('G U2 stubs-and-modules-without-assets-are-skipped-in-module-order', () => {
        const stub: Row = { id: 'S', name: 'S', description: '', [MODULE_STUB_KEY]: 1, assets: tuples('s', 3) }
        const first = installed('A', tuples('a', 2))
        const bare: Row = { id: 'N', name: 'N', description: '' }
        const last = installed('B', tuples('b', 2))
        installDb([stub, first, bare, last])

        const expected = [...(first.assets as AssetTuple[]), ...(last.assets as AssetTuple[])]
        expect(modulesApi.getModuleAssets()).toEqual(expected)
        expect(modulesApi.getModuleAssets()).toEqual(expected)
    })

    test('G U3 a-same-length-list-replacement-returns-the-new-content', () => {
        const a = installed('A', tuples('a', 5))
        installDb([a])
        expect(modulesApi.getModuleAssets().map((t) => t[0])).toEqual(['a0', 'a1', 'a2', 'a3', 'a4'])

        a.assets = toAssetList(tuples('r', 5))

        expect(modulesApi.getModuleAssets().map((t) => t[0])).toEqual(['r0', 'r1', 'r2', 'r3', 'r4'])
    })

    test('G U4 a-plain-list-is-never-memoized', () => {
        const plain: Row = { id: 'P', name: 'P', description: '', assets: tuples('p', 3) }
        installDb([plain])
        const first = modulesApi.getModuleAssets()
        expect(first.map((t) => t[0])).toEqual(['p0', 'p1', 'p2'])

        const list = plain.assets as AssetTuple[]
        list[0] = ['edited', 'assets/edited.png', 'png']
        const second = modulesApi.getModuleAssets()

        expect(second).not.toBe(first)
        expect(second.map((t) => t[0])).toEqual(['edited', 'p1', 'p2'])
    })

    test('G U5 a-longer-installed-list-returns-the-new-element', () => {
        const a = installed('A', tuples('a', 3))
        installDb([a])
        expect(modulesApi.getModuleAssets().length).toBe(3)

        ;(a.assets as AssetTuple[]).push(['added', 'assets/added.png', 'png'])

        expect(modulesApi.getModuleAssets().map((t) => t[0])).toEqual(['a0', 'a1', 'a2', 'added'])
    })

    test('G U6 a-whole-list-reorder-flips-the-result-order', () => {
        const a = installed('A', tuples('a', 2))
        const b = installed('B', tuples('b', 2))
        installDb([a, b])
        expect(modulesApi.getModuleAssets().map((t) => t[0])).toEqual(['a0', 'a1', 'b0', 'b1'])

        DBState.db.modules = [b, a]

        expect(modulesApi.getModuleAssets().map((t) => t[0])).toEqual(['b0', 'b1', 'a0', 'a1'])
    })
})
