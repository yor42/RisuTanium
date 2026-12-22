/**
 * V3 `setCharacterToIndex` refuses an object that is not a character and an id
 * that cannot be saved, and keeps accepting a write that carries back the id
 * the slot already holds (the fork's difference from upstream; see
 * `plugins.md`). The V3 `setChar`, `setCharacter` and `setDatabase` calls pass
 * through the V2 setters, which `pluginCharacterIdSetters.svelte.test.ts`
 * drives.
 *
 * Drives the REAL `src/ts/plugins/apiV3/v3.svelte.ts` over a real reactive
 * `DBState.db`. The module-mock set is the one `v3SaveMarks.svelte.test.ts`
 * uses to load the otherwise very heavy `v3.svelte.ts`.
 *
 * Title labels: (R) marks a reproducer that fails against a setter with no
 * check; (G) marks a guard that passes with or without it.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from '../../../storage/database.svelte'

//#region module mocks, as in v3SaveMarks.svelte.test.ts

vi.mock('localforage', () => ({
    default: {
        createInstance: (options?: { name?: string }) => ({
            getItem: vi.fn(async (key: string) => {
                // A stored recent 'db' grant keeps the character and database APIs
                // from prompting; every other key is absent.
                if (options?.name === 'plugin_permissions') {
                    if (key.endsWith('_db_lastGrantTime')) return Date.now()
                    if (key.endsWith('_db')) return true
                    if (key.endsWith('_dbWrite_lastGrantTime')) return Date.now()
                    if (key.endsWith('_dbWrite')) return true
                }
                return null
            }),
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

const v2SetChar = vi.hoisted(() => vi.fn())

vi.mock(import('../../plugins.svelte'), () => ({
    allowedDbKeys: [],
    customProviderStore: { providers: new Map() },
    getV2PluginAPIs: () => ({
        setChar: v2SetChar,
        safeLocalStorage: {
            getItem: vi.fn(),
            setItem: vi.fn(),
            removeItem: vi.fn(),
            clear: vi.fn(),
            key: vi.fn(),
            keys: vi.fn(),
        },
    }),
    handlePluginInstallViaPlugin: vi.fn(),
    pluginV2: { providers: new Map(), chatOutput: new Set() },
}) as unknown as typeof import('../../plugins.svelte'))

vi.mock(import('../factory'), () => ({
    SandboxHost: class {},
}) as unknown as typeof import('../factory'))

vi.mock(import('../../../storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({}) as unknown),
    presetTemplate: { name: 'test-preset' },
}) as unknown as typeof import('../../../storage/database.svelte'))

vi.mock(import('../../pluginSafeClass'), () => ({
    SafeLocalPluginStorage: class {},
    tagWhitelist: [],
}) as unknown as typeof import('../../pluginSafeClass'))

vi.mock('dompurify', () => ({
    default: { sanitize: (v: string) => v },
}))

vi.mock(import('../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        alertStore: writable({ type: 'none', msg: '' }),
        additionalChatMenu: [],
        additionalFloatingActionButtons: [],
        additionalHamburgerMenu: [],
        additionalSettingsMenu: [],
        bodyIntercepterStore: [],
        chatPanelStore: [],
    } as unknown as typeof import('../../../stores.svelte')
})

vi.mock(import('../../../util'), () => ({
    sleep: vi.fn(async () => {}),
}) as unknown as typeof import('../../../util'))

vi.mock(import('../../../alert'), () => ({
    alertConfirm: vi.fn(async () => true),
    alertError: vi.fn(),
    alertNormal: vi.fn(),
    alertToast: vi.fn(),
    doingAlert: vi.fn(() => false),
}) as unknown as typeof import('../../../alert'))

vi.mock(import('../../../globalApi.svelte'), () => ({
    checkCharOrder: vi.fn(),
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
    getFetchLogs: vi.fn(),
}) as unknown as typeof import('../../../globalApi.svelte'))

vi.mock(import('../../../gui/colorscheme'), () => ({
    changeColorScheme: vi.fn(),
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('../../../gui/colorscheme'))

vi.mock(import('../../../platform'), () => ({
    isNodeServer: false,
    isTauri: false,
}) as unknown as typeof import('../../../platform'))

vi.mock(import('../../../process/mcp/pluginmcp'), () => ({
    registerMCPModule: vi.fn(),
    unregisterMCPModule: vi.fn(),
}) as unknown as typeof import('../../../process/mcp/pluginmcp'))

vi.mock(import('../../../process/coldstorage.svelte'), () => ({
    setColdStorageItem: vi.fn(),
    readColdStorageItem: vi.fn(),
}) as unknown as typeof import('../../../process/coldstorage.svelte'))

vi.mock(import('../../../process/files/inlays'), () => ({
    getInlayAsset: vi.fn(),
}) as unknown as typeof import('../../../process/files/inlays'))

vi.mock(import('../../../translator/translator'), () => ({
    getLLMCache: vi.fn(),
    searchLLMCache: vi.fn(),
}) as unknown as typeof import('../../../translator/translator'))

vi.mock(import('../../../parser/parser.svelte'), () => ({
    hasher: vi.fn(async () => 'hash'),
    risuChatParser: vi.fn(),
}) as unknown as typeof import('../../../parser/parser.svelte'))

vi.mock(import('../../../model/types'), () => ({
    LLMFlags: {},
    LLMFormat: {},
    LLMProvider: {},
    LLMTokenizer: {},
}) as unknown as typeof import('../../../model/types'))

vi.mock(import('../../../process/index.svelte'), () => ({
    sendChat: vi.fn(async () => {}),
    doingChat: writable(false),
}) as unknown as typeof import('../../../process/index.svelte'))

vi.mock(import('../../../process/scripts'), () => ({
    processScriptFull: vi.fn(),
}) as unknown as typeof import('../../../process/scripts'))

vi.mock(import('../../../model/modellist'), () => ({
    getModelInfo: vi.fn(() => ({ id: 'test-model' }) as unknown),
}) as unknown as typeof import('../../../model/modellist'))

vi.mock(import('../../../process/request/request'), () => ({
    requestChatDataMain: vi.fn(),
}) as unknown as typeof import('../../../process/request/request'))

vi.mock(import('../../../process/modules'), () => ({
    getModuleLorebooks: vi.fn(),
}) as unknown as typeof import('../../../process/modules'))

vi.mock(import('../../../process/ttsHooks'), () => ({
    registerTTSPreprocessor: vi.fn(),
    unregisterTTSPreprocessor: vi.fn(),
    registerTTSPostprocessor: vi.fn(),
    unregisterTTSPostprocessor: vi.fn(),
}) as unknown as typeof import('../../../process/ttsHooks'))

//#endregion

import { makeRisuaiAPIV3 } from '../v3.svelte'
import { DBState, selectedCharID } from '../../../stores.svelte'
import { resetIdlessCopyNoticeForTest } from '../../idlessCopyNotice'
import { checkCharOrder } from '../../../globalApi.svelte'

// The id-less write over slot 0 arms the notice's real flush timer; it must not outlive its test.
afterEach(() => {
    resetIdlessCopyNoticeForTest()
})

type Entry = Record<string, unknown>

function installDb(): void {
    DBState.db = {
        formatversion: 5,
        botPresetsId: 0,
        botPresets: [],
        modules: [],
        loadouts: [],
        plugins: [{ name: 'test-plugin', script: '' }],
        pluginCustomStorage: {},
        characterOrder: [],
        characters: [
            { chaId: 'a', name: 'A', type: 'character', chats: [] },
            { chaId: 'b', name: 'B', type: 'character', chats: [] },
        ],
    } as unknown as Database
}

const live = () => DBState.db.characters as unknown as Entry[]

const api = () => makeRisuaiAPIV3({} as HTMLIFrameElement, { name: 'test-plugin' } as never)

beforeEach(() => {
    installDb()
})

describe('V3 setCharacterToIndex (S11, S20)', () => {
    test.each([
        ['a number', 5],
        ['null', null],
        ['a list', []],
        ['an id that is a block name', { chaId: 'preset', name: 'x', type: 'character', chats: [] }],
        ['an id of 300 characters', { chaId: 'x'.repeat(300), name: 'x', type: 'character', chats: [] }],
        ['an id that is a Symbol', { chaId: Symbol('id'), name: 'x', type: 'character', chats: [] }],
    ])('(R) rejects %s and leaves the slot as it was', async (_label, bad) => {
        await expect(api().setCharacterToIndex(1, bad)).rejects.toThrow()
        expect(live()[1].chaId).toBe('b')
        expect(live()[1].name).toBe('B')
    })

    test('(G) accepts a well-formed replacement, a missing id (filled) and a numeric id', async () => {
        await api().setCharacterToIndex(1, { chaId: 'b', name: 'B edited', type: 'character', chats: [] })
        expect(live()[1].name).toBe('B edited')
        await api().setCharacterToIndex(0, { name: 'No id', type: 'character', chats: [] })
        expect(typeof live()[0].chaId).toBe('string')
        expect(live()[0].chaId).not.toBe('')
        await api().setCharacterToIndex(1, { chaId: 7, name: 'Seven', type: 'character', chats: [] })
        expect(live()[1].chaId).toBe(7)
    })

    test('(G) while the slot holds an id that cannot be saved, a write carrying that id back is accepted', async () => {
        live()[1].chaId = 'config'
        await expect(api().setCharacterToIndex(1, { chaId: 'config', name: 'B edited', type: 'character', chats: [] })).resolves.toBeUndefined()
        expect(live()[1].name).toBe('B edited')
    })

    test('(R) that id cannot be moved onto another slot, and another unusable id is refused', async () => {
        live()[1].chaId = 'config'
        await expect(api().setCharacterToIndex(0, { chaId: 'config', name: 'A renamed', type: 'character', chats: [] })).rejects.toThrow()
        await expect(api().setCharacterToIndex(1, { chaId: 'preset', name: 'B renamed', type: 'character', chats: [] })).rejects.toThrow()
        expect(live()[0].chaId).toBe('a')
        expect(live()[1].chaId).toBe('config')
    })
})

describe('V3 setCharacterToIndex refuses chats and messages the save codec refuses (SA1)', () => {
    const goodChat = () => ({ id: 'c1', name: 'c', note: '', localLore: [], message: [{ role: 'user', data: 'x', time: 1 }] })
    const character = (chats: unknown): Entry => ({ chaId: 'b', name: 'B edited', type: 'character', chats })

    test.each<[string, unknown]>([
        ['chats that is an object', {}],
        ['a chat slot that is null', [goodChat(), null]],
        ['message that is an object', [{ ...goodChat(), message: {} }]],
        ['a message slot that is a string', [{ ...goodChat(), message: ['x'] }]],
    ])('(R) rejects %s and leaves the slot as it was', async (_label, chats) => {
        await expect(api().setCharacterToIndex(1, character(chats))).rejects.toThrow(/chats/)
        expect(live()[1].name).toBe('B')
        expect(live()[1].chats).toEqual([])
    })

    test('(G) chats absent, null, empty or with an empty message list are accepted', async () => {
        for (const chats of [undefined, null, [], [{ id: 'c1', name: 'c' }], [{ id: 'c1', message: null }], [{ id: 'c1', message: [] }], [goodChat()]]) {
            await expect(api().setCharacterToIndex(1, character(chats))).resolves.toBeUndefined()
        }
    })
})

describe('V3 setChar, setCharacter and setCharacterToIndex while the page holds a refused chats shape (N4, MC-15264)', () => {
    const brokenCopy = (extra: Entry = {}): Entry => ({ chaId: 'a', name: 'A edited', type: 'character', chats: {}, ...extra })

    beforeEach(() => {
        ;(live()[0] as Entry).chats = {}
        selectedCharID.set(0)
        v2SetChar.mockClear()
    })

    test('(R) N4-R3 setChar and setCharacter of a copy of the broken character pass the check and reach the V2 setter', async () => {
        await expect(api().setChar(brokenCopy())).resolves.toBeUndefined()
        await expect(api().setCharacter(brokenCopy())).resolves.toBeUndefined()
        expect(v2SetChar).toHaveBeenCalledTimes(2)
    })

    test('(R) N4-R3 setCharacterToIndex of a copy of the broken character is written', async () => {
        await expect(api().setCharacterToIndex(0, brokenCopy())).resolves.toBeUndefined()
        expect(live()[0].name).toBe('A edited')
    })

    test('(G) a broken character over another or a well-formed slot is refused and nothing is written', async () => {
        await expect(api().setCharacterToIndex(1, brokenCopy())).rejects.toThrow(/chats/)
        await expect(api().setCharacterToIndex(1, brokenCopy({ chaId: 'b' }))).rejects.toThrow(/chats/)
        selectedCharID.set(1)
        await expect(api().setChar(brokenCopy({ chaId: 'b' }))).rejects.toThrow(/chats/)
        expect(v2SetChar).not.toHaveBeenCalled()
        expect(live()[1].name).toBe('B')
    })
})

// NEW-charorder: a character written into a slot under another id takes the replaced one's place in the order.
// `checkCharOrder` is mocked here, so the order these tests see is the swap's alone.
describe('V3 setCharacterToIndex keeps the place of the replaced character in the order', () => {
    const order = () => $state.snapshot(DBState.db.characterOrder) as unknown[]

    beforeEach(() => {
        vi.mocked(checkCharOrder).mockClear()
    })

    test('(R) a different id at the top level takes the position of the old id', async () => {
        DBState.db.characterOrder = ['a', 'b']
        await api().setCharacterToIndex(1, { chaId: 'c', name: 'C', type: 'character', chats: [] })
        expect(order()).toEqual(['a', 'c'])
        expect(checkCharOrder).toHaveBeenCalledTimes(1)
    })

    test('(R) a different id inside a folder stays in that folder, at the same place', async () => {
        DBState.db.characterOrder = [{ id: 'f', name: 'F', color: '', data: ['x', 'b'] }, 'a']
        await api().setCharacterToIndex(1, { chaId: 'c', name: 'C', type: 'character', chats: [] })
        expect(order()).toEqual([{ id: 'f', name: 'F', color: '', data: ['x', 'c'] }, 'a'])
    })

    test('(R) an id-less character takes the place under the id it was given', async () => {
        DBState.db.characterOrder = ['a', 'b']
        await api().setCharacterToIndex(0, { name: 'No id', type: 'character', chats: [] })
        const given = live()[0].chaId
        expect(typeof given).toBe('string')
        expect(order()).toEqual([given, 'b'])
    })

    test('(G) a write carrying the same id back leaves the order as it was and asks no repair', async () => {
        DBState.db.characterOrder = ['a', { id: 'f', name: 'F', color: '', data: ['b'] }]
        const before = order()
        await api().setCharacterToIndex(1, { chaId: 'b', name: 'B edited', type: 'character', chats: [] })
        expect(order()).toEqual(before)
        expect(checkCharOrder).not.toHaveBeenCalled()
    })
})
