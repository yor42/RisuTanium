/**
 * The V3 `patchDatabase` over the REAL `v3.svelte.ts`, the real `plugins.svelte.ts`, the real write queue
 * (`pluginWriteTurns.ts`), the real `characterSaveMarks.ts` and the real `RisuSaveEncoder` (the module-mock set of
 * `v3DatabaseFilters.svelte.test.ts`).
 *
 * Labels: "guard" rows pass before and after the change (compatibility guards); "reproducer" rows fail on a
 * `patchDatabase` that is a bare port of upstream (no pre-prompt shape check, `db` asked only for a test, no write
 * turn, no explicit marks, no fork guard); "diagnostic" rows establish a mechanism and accept nothing.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { language } from 'src/lang'
import type { Database } from '../../../storage/database.svelte'
import type { RisuPlugin } from '../../plugins.svelte'
import type { toSaveType } from '../../../storage/risuSave'

//#region module mocks

const alertConfirmMock = vi.hoisted(() => vi.fn(async (_text: string) => true))
const hasherMock = vi.hoisted(() => vi.fn(async (data: Uint8Array) => `hash:${new TextDecoder().decode(data)}`))

const memStore = new Map<string, unknown>()

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async (key: string) => memStore.get(key) ?? null),
            setItem: vi.fn(async (key: string, value: unknown) => {
                memStore.set(key, value)
            }),
            removeItem: vi.fn(async (key: string) => {
                memStore.delete(key)
            }),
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

vi.mock('dompurify', () => ({
    default: { sanitize: (v: string) => v },
}))

vi.mock(import('../factory'), () => ({
    SandboxHost: class {},
}) as unknown as typeof import('../factory'))

vi.mock(import('../../../storage/database.svelte'), async () => {
    const { DBState: liveDBState } = await import('../../../stores.svelte')
    return {
        getCurrentCharacter: vi.fn(),
        getDatabase: vi.fn(() => liveDBState.db),
        setDatabase: vi.fn((db: Database) => { liveDBState.db = db }),
        setDatabaseLite: vi.fn(),
        presetTemplate: { name: 'test-preset' },
    } as unknown as typeof import('../../../storage/database.svelte')
})

vi.mock(import('../../pluginSafeClass'), () => ({
    SafeDocument: class {},
    SafeIdbFactory: class {},
    SafeLocalStorage: class {
        getItem = vi.fn()
        setItem = vi.fn()
        removeItem = vi.fn()
        clear = vi.fn()
        key = vi.fn()
        keys = vi.fn()
    },
    SafeLocalPluginStorage: class {},
    tagWhitelist: [],
}) as unknown as typeof import('../../pluginSafeClass'))

vi.mock(import('../transpiler'), () => ({
    pluginCodeTranspiler: vi.fn((code: string) => code),
}) as unknown as typeof import('../transpiler'))

vi.mock(import('../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        alertStore: writable({ type: 'none', msg: '' }),
        hotReloading: writable(false),
        additionalChatMenu: [],
        additionalFloatingActionButtons: [],
        additionalHamburgerMenu: [],
        additionalSettingsMenu: [],
        bodyIntercepterStore: [],
        chatPanelStore: [],
    } as unknown as typeof import('../../../stores.svelte')
})

vi.mock(import('../../../util'), () => ({
    selectSingleFile: vi.fn(),
    sleep: vi.fn(async () => {}),
}) as unknown as typeof import('../../../util'))

vi.mock(import('../../../alert'), () => ({
    alertConfirm: alertConfirmMock,
    alertPluginConfirm: vi.fn(async () => true),
    alertError: vi.fn(),
    alertErrorWait: vi.fn(async () => {}),
    alertNormal: vi.fn(),
    alertNormalWait: vi.fn(async () => {}),
    alertMd: vi.fn(),
    doingAlert: vi.fn(() => false),
    alertToast: vi.fn(),
    alertWait: vi.fn(() => ({})),
    alertClear: vi.fn(),
    waitAlert: vi.fn(async () => {}),
}) as unknown as typeof import('../../../alert'))

vi.mock(import('../../../globalApi.svelte'), () => ({
    checkCharOrder: vi.fn(),
    fetchNative: vi.fn(),
    globalFetch: vi.fn(),
    getFetchLogs: vi.fn(),
    readImage: vi.fn(),
    saveAsset: vi.fn(),
    toGetter: vi.fn((obj: unknown) => obj),
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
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
    readColdStorageItem: vi.fn(async () => ({ status: 'missing' })),
}) as unknown as typeof import('../../../process/coldstorage.svelte'))

vi.mock(import('../../../process/files/inlays'), () => ({
    getInlayAsset: vi.fn(),
}) as unknown as typeof import('../../../process/files/inlays'))

vi.mock(import('../../../translator/translator'), () => ({
    getLLMCache: vi.fn(),
    searchLLMCache: vi.fn(),
}) as unknown as typeof import('../../../translator/translator'))

vi.mock(import('../../../parser/parser.svelte'), () => ({
    hasher: hasherMock,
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
import { decodeRisuSave } from '../../../storage/risuSave'
import { RisuSaveEncoder } from '../../../storage/tests/risuSaveEncoder'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest, WHOLE } from '../../../storage/characterSaveMarks'
import { installDbWriteHook, uninstallDbWriteHook } from '../../../storage/dbWriteHook'
import { MODULE_STUB_KEY, MODULE_STUB_VALUE } from '../../../storage/moduleStub'
import { PLUGIN_STORAGE_INDEX_KEY, PLUGIN_STORAGE_LEGACY_MAP_KEY } from '../../../process/pluginStorageIndex'
import { buildColdStub } from '../../../process/tests/coldStubFixture'
import { pluginCallGate, resetPluginWriteTurnsForTest, setPluginWriteYieldForTest, withWriteTurn } from '../../pluginWriteTurns'

//#region fixtures

type Entry = Record<string, unknown>
type CharacterFixture = Database['characters'][number]
type ModuleFixture = Database['modules'][number]
type PatchOp = { op: 'replace' | 'test', path: (string | number)[], value?: unknown }

let scriptCounter = 0

/** A plugin whose script no other scenario uses: the session permission cache is keyed by the script hash. */
function makePlugin(name = 'patch-plugin'): RisuPlugin {
    scriptCounter += 1
    return { name, script: `patch-script-${scriptCounter}`, arguments: {}, realArg: {}, customLink: [], argMeta: {} }
}

const api = (name?: string) => makeRisuaiAPIV3({} as HTMLIFrameElement, makePlugin(name))

function makeCharacter(chaId: string | number, name: string, extra: Entry = {}): Entry {
    return {
        type: 'character',
        name,
        chaId,
        chatPage: 0,
        firstMsgIndex: 0,
        creatorNotes: '',
        lastInteraction: 5000,
        desc: `${name} description`,
        globalLore: [],
        modules: ['mod-a'],
        chats: [{
            id: `${chaId}-chat-0`,
            message: [{ role: 'user', data: 'original', chatId: `${chaId}-m0`, time: 1 }],
            note: '',
            name: '',
            localLore: [],
        }],
        ...extra,
    }
}

function makeModule(id: string): ModuleFixture {
    return { id, name: `${id} name`, description: '', lorebook: [], regex: [], trigger: [] } as unknown as ModuleFixture
}

function stubModule(id: string): ModuleFixture {
    return {
        id, name: `${id} name`, description: '', hasToggle: false, dsp: false, unit: [`unit-${id}`], al: [], il: [],
        [MODULE_STUB_KEY]: MODULE_STUB_VALUE,
    } as unknown as ModuleFixture
}

function installDb(characters: Entry[] = [makeCharacter('a', 'Alpha'), makeCharacter('b', 'Beta')], modules: ModuleFixture[] = [makeModule('m1')], pluginCustomStorage: Entry = {}): void {
    DBState.db = {
        formatversion: 5,
        botPresetsId: 0,
        botPresets: [],
        modules,
        loadouts: [],
        plugins: [{ name: 'patch-plugin', script: '' }],
        pluginCustomStorage,
        temperature: 50,
        characterOrder: characters.map((c) => String(c.chaId)),
        characters: characters as unknown as CharacterFixture[],
    } as unknown as Database
}

const answers = { db: true, dbWrite: true }
const promptTexts = () => alertConfirmMock.mock.calls.map((call) => call[0])
const live = () => $state.snapshot(DBState.db)

function makeTracker(): toSaveType {
    return {
        character: [],
        chat: [],
        botPreset: false,
        modules: false,
        loadouts: false,
        plugins: false,
        pluginCustomStorage: false,
    }
}

const someChatKey = {}

/** Installs the explicit save marks only: nothing but an explicit mark of the API can name a character. */
function installMarks(): toSaveType {
    const tracker = makeTracker()
    installCharacterSaveMarks({ tracker, schedule: () => {}, chatKeyOf: () => someChatKey })
    return tracker
}

let warnSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
    memStore.clear()
    answers.db = true
    answers.dbWrite = true
    alertConfirmMock.mockReset()
    alertConfirmMock.mockImplementation(async (text) => {
        const [dbPrefix, dbSuffix] = language.getFullDatabaseConsent.split('{}')
        if (text.startsWith(dbPrefix) && text.endsWith(dbSuffix)) {
            return answers.db
        }
        return answers.dbWrite
    })
    selectedCharID.set(-1)
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    installDb()
})

afterEach(() => {
    resetCharacterSaveMarksForTest()
    resetPluginWriteTurnsForTest()
    setPluginWriteYieldForTest(null)
    vi.restoreAllMocks()
})

/** `settingsMarked` stands in for the write hook, which is not installed here and marks a setter's settings write. */
async function savedAfter(patch: (plugin: ReturnType<typeof api>) => Promise<unknown>, settingsMarked = false) {
    const tracker = installMarks()
    const encoder = new RisuSaveEncoder()
    await encoder.init($state.snapshot(DBState.db) as Database, { compression: false })
    // Mirrors saveDb()'s post-init trim.
    tracker.character = tracker.character.length === 0 ? [] : [tracker.character[0]]
    await patch(api())
    flushSync()
    tracker.pluginCustomStorage = tracker.pluginCustomStorage || settingsMarked
    await encoder.set($state.snapshot(DBState.db) as Database, structuredClone(tracker) as toSaveType)
    return await decodeRisuSave(new Uint8Array(encoder.encode()!))
}
async function expectRefused(operations: PatchOp[], message: RegExp): Promise<void> {
    const before = live()
    await expect(api().patchDatabase(operations)).rejects.toThrow(message)
    expect(live()).toEqual(before)
}

//#endregion

describe('what a patch may do', () => {
    test('guard C1: the documented example (tests on chaId, coldstorage, modules, name, then a replace of modules) succeeds and persists', async () => {
        const operations: PatchOp[] = [
            { op: 'test', path: ['characters', 0, 'chaId'], value: 'a' },
            { op: 'test', path: ['characters', 0, 'coldstorage'], value: undefined },
            { op: 'test', path: ['characters', 0, 'modules'], value: ['mod-a'] },
            { op: 'test', path: ['characters', 0, 'name'], value: 'Alpha' },
            { op: 'replace', path: ['characters', 0, 'modules'], value: ['mod-b'] },
        ]

        await expect(api().patchDatabase(operations)).resolves.toBe(true)

        expect(live().characters[0].modules).toEqual(['mod-b'])
        expect(live().characters[1].modules).toEqual(['mod-a'])
    })

    test('guard: a leaf patch on a character, a module setting and a plugin storage field all land', async () => {
        await api().patchDatabase([
            { op: 'replace', path: ['characters', 1, 'name'], value: 'Beta patched' },
            { op: 'replace', path: ['modules', 0, 'name'], value: 'Module patched' },
            { op: 'replace', path: ['pluginCustomStorage', 'mine'], value: { n: 1 } },
            { op: 'replace', path: ['temperature'], value: 77 },
        ])

        expect(live().characters[1].name).toBe('Beta patched')
        expect(live().modules[0].name).toBe('Module patched')
        expect(live().pluginCustomStorage).toEqual({ mine: { n: 1 } })
        expect(live().temperature).toBe(77)
    })
})

describe('an absent plugin storage', () => {
    test('guard: a patch of a plugin storage key creates the storage when the database has none', async () => {
        delete (DBState.db as { pluginCustomStorage?: unknown }).pluginCustomStorage

        await expect(api().patchDatabase([{ op: 'replace', path: ['pluginCustomStorage', 'mine'], value: 1 }])).resolves.toBe(true)

        expect(live().pluginCustomStorage).toEqual({ mine: 1 })
    })
})

describe('atomicity', () => {
    test.each<[string, PatchOp]>([
        ['a failing test', { op: 'test', path: ['characters', 0, 'name'], value: 'wrong' }],
        ['a path through a missing index', { op: 'replace', path: ['characters', 9, 'name'], value: 'x' }],
    ])('guard P2a: %s as the last operation writes nothing', async (_label, last) => {
        await expectRefused([{ op: 'replace', path: ['characters', 0, 'name'], value: 'changed' }, last], /./)
    })

    test.each<[string, PatchOp, RegExp]>([
        ['an identity field', { op: 'replace', path: ['characters', 1, 'chaId'], value: 'z' }, /chaId/],
        ['a whole chat', { op: 'replace', path: ['characters', 1, 'chats', 0], value: {} }, /setChatToIndex/],
    ])('reproducer P2b: %s refused by the fork guard as the last operation writes nothing', async (_label, last, message) => {
        await expectRefused([{ op: 'replace', path: ['characters', 0, 'name'], value: 'changed' }, last], message)
    })

    test('reproducer: a test is evaluated on the state before the patch, whatever the order of the operations', async () => {
        await expect(api().patchDatabase([
            { op: 'replace', path: ['characters', 0, 'name'], value: 'changed' },
            { op: 'test', path: ['characters', 0, 'name'], value: 'changed' },
        ])).rejects.toThrow(/test failed/)

        expect(live().characters[0].name).toBe('Alpha')
    })
})

describe('permissions', () => {
    test('reproducer P3: a replace-only patch asks db, then dbWrite, and resolves true', async () => {
        const result = await api().patchDatabase([{ op: 'replace', path: ['temperature'], value: 1 }])

        expect(result).toBe(true)
        expect(promptTexts()).toHaveLength(2)
        expect(promptTexts()[0]).toContain(language.getFullDatabaseConsent.split('{}')[0])
        expect(promptTexts()[1]).toContain(language.dbWriteConsent.split('{}')[0])
    })

    test('reproducer P3: a denied dbWrite rejects naming it and writes nothing', async () => {
        answers.dbWrite = false
        const before = live()

        await expect(api().patchDatabase([{ op: 'replace', path: ['temperature'], value: 1 }])).rejects.toThrow(/'dbWrite'/)

        expect(promptTexts()).toHaveLength(2)
        expect(live()).toEqual(before)
    })

    test('reproducer P3: a denied db rejects naming it, never asks dbWrite and writes nothing', async () => {
        answers.db = false
        answers.dbWrite = false
        const before = live()

        const outcome = api().patchDatabase([{ op: 'replace', path: ['temperature'], value: 1 }])

        await expect(outcome).rejects.toThrow(/'db'/)
        await expect(outcome).rejects.not.toThrow(/'dbWrite'/)
        expect(promptTexts()).toHaveLength(1)
        expect(live()).toEqual(before)
    })

    test.each<[string, unknown]>([
        ['operations that are not a list', { op: 'replace' }],
        ['an operation that is not an object', [1]],
        ['an unknown op', [{ op: 'remove', path: ['temperature'] }]],
        ['a path with an inherited name', [{ op: 'replace', path: ['characters', 0, '__proto__'], value: 1 }]],
        ['an empty path', [{ op: 'replace', path: [], value: 1 }]],
        ['a database key that is not allowed', [{ op: 'replace', path: ['notAKey'], value: 1 }]],
        ['a value that cannot be encoded as JSON', [{ op: 'replace', path: ['temperature'], value: 10n }]],
        ['a read-only path', [{ op: 'replace', path: ['plugins', 0, 'name'], value: 'x' }]],
        ['two writes of one place', [
            { op: 'replace', path: ['temperature'], value: 1 },
            { op: 'replace', path: ['temperature'], value: 2 },
        ]],
    ])('reproducer P3: %s rejects without any prompt', async (_label, operations) => {
        await expect(api().patchDatabase(operations as never)).rejects.toThrow()

        expect(alertConfirmMock).not.toHaveBeenCalled()
    })
})

describe('write order', () => {
    test('reproducer P4 (A8): the patch keeps its place behind an earlier setDatabase of another plugin', async () => {
        setPluginWriteYieldForTest({ yieldFn: async () => {}, skip: () => false })
        const first = api('first-plugin')
        const second = api('second-plugin')
        await first.getDatabase(['temperature'])
        await second.getDatabase(['temperature'])
        await first.setDatabase({ temperature: 51 } as never)
        await second.setDatabase({ temperature: 52 } as never)

        const earlier = first.setDatabase({ temperature: 1 } as never)
        const later = second.patchDatabase([{ op: 'replace', path: ['temperature'], value: 2 }])
        await Promise.all([earlier, later])

        expect(DBState.db.temperature).toBe(2)
    })
})

describe('the call gate of a plugin write', () => {
    test('reproducer: patchDatabase is a database write, so it is never gated behind the plugin\'s own open write', async () => {
        let release: () => void = () => {}
        const open = withWriteTurn('gate-plugin', () => new Promise<void>((resolve) => { release = resolve }))
        const gate = pluginCallGate('gate-plugin')

        expect(gate('CALL_ROOT', 'patchDatabase')).toBeNull()
        expect(gate('CALL_ROOT', 'setDatabase')).toBeNull()
        expect(gate('CALL_ROOT', 'getDatabase')).not.toBeNull()

        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        release()
        await open
    })
})

describe('what is marked for save', () => {
    test('reproducer P5a: a character with a numeric chaId is marked whole, with no chat named', async () => {
        installDb([makeCharacter('a', 'Alpha'), makeCharacter(42, 'Numeric')])
        const tracker = installMarks()

        await api().patchDatabase([{ op: 'replace', path: ['characters', 1, 'chats', 0, 'message', 0, 'data'], value: 'patched' }])

        expect(tracker.character).toEqual([42])
        expect(tracker.chats?.get('42')).toBe(WHOLE)
    })

    test('guard P5b: a character with a string chaId is marked whole, with no chat named', async () => {
        const tracker = installMarks()

        await api().patchDatabase([{ op: 'replace', path: ['characters', 0, 'chats', 0, 'message', 0, 'data'], value: 'patched' }])

        expect(tracker.character).toEqual(['a'])
        expect(tracker.chats?.get('a')).toBe(WHOLE)
    })

    test('reproducer P5c: a patch of modules and plugin storage marks both settings blocks', async () => {
        const tracker = installMarks()

        await api().patchDatabase([
            { op: 'replace', path: ['modules', 0, 'name'], value: 'Module patched' },
            { op: 'replace', path: ['pluginCustomStorage', 'mine'], value: 1 },
        ])

        expect(tracker.modules).toBe(true)
        expect(tracker.pluginCustomStorage).toBe(true)
        expect(tracker.character).toEqual([])
    })

    test('guard: a patch of tests only marks nothing', async () => {
        const tracker = installMarks()

        await api().patchDatabase([
            { op: 'test', path: ['characters', 0, 'chaId'], value: 'a' },
            { op: 'test', path: ['modules', 0, 'id'], value: 'm1' },
            { op: 'test', path: ['temperature'], value: 50 },
        ])

        expect(tracker.character).toEqual([])
        expect(tracker.modules).toBe(false)
    })
})

describe('what is saved', () => {

    test('guard P6: a message, a module name and a plugin storage field survive encode and decode, string and numeric ids alike', async () => {
        installDb([makeCharacter('a', 'Alpha'), makeCharacter(42, 'Numeric')], [makeModule('m1')], {})

        const decoded = await savedAfter((plugin) => plugin.patchDatabase([
            { op: 'replace', path: ['characters', 0, 'chats', 0, 'message', 0, 'data'], value: 'string id patched' },
            { op: 'replace', path: ['characters', 1, 'chats', 0, 'message', 0, 'data'], value: 'numeric id patched' },
            { op: 'replace', path: ['modules', 0, 'name'], value: 'Module patched' },
            { op: 'replace', path: ['pluginCustomStorage', 'mine'], value: { n: 7 } },
        ]))

        const byId = (id: string | number) => decoded.characters?.find((c: CharacterFixture) => c.chaId === id)
        expect(byId('a')?.chats[0].message[0].data).toBe('string id patched')
        expect(byId(42)?.chats[0].message[0].data).toBe('numeric id patched')
        expect(decoded.modules?.[0].name).toBe('Module patched')
        expect(decoded.pluginCustomStorage?.mine).toEqual({ n: 7 })
    })

    test('diagnostic D3: a Date written by a patch and by setDatabase is saved as the same value', async () => {
        installDb()
        const viaPatch = await savedAfter((plugin) => plugin.patchDatabase([
            { op: 'replace', path: ['pluginCustomStorage', 'when'], value: new Date(0) },
        ]))
        resetCharacterSaveMarksForTest()
        installDb()
        const viaSetter = await savedAfter((plugin) => plugin.setDatabase({ pluginCustomStorage: { when: new Date(0) } } as never), true)

        expect(JSON.stringify(viaPatch.pluginCustomStorage?.when)).toBe(JSON.stringify(viaSetter.pluginCustomStorage?.when))
    })

    test('diagnostic D2: a patch of 5000 leaf operations completes', async () => {
        installDb([makeCharacter('a', 'Alpha')], [makeModule('m1')], {})
        const operations: PatchOp[] = []
        for (let index = 0; index < 5000; index++) {
            operations.push({ op: 'replace', path: ['pluginCustomStorage', `key-${index}`], value: index })
        }

        await expect(api().patchDatabase(operations)).resolves.toBe(true)

        expect(Object.keys(DBState.db.pluginCustomStorage ?? {})).toHaveLength(5000)
    })
})

describe('one value written to two places', () => {
    /** Installs the real write hook, so a write through `DBState.db` marks the character that owns the node. */
    function installHookAndMarks(): toSaveType {
        installDbWriteHook(DBState, { selectedChaId: () => undefined })
        return installMarks()
    }

    afterEach(() => {
        uninstallDbWriteHook()
    })

    test.each<[string, () => unknown, (character: Entry) => void]>([
        ['object', () => ({ x: 1 }), (character) => { (character.extensions as { k: { x: number } }).k.x = 99 }],
        ['array', () => [1, 2], (character) => { (character.extensions as { k: number[] }).k.push(3) }],
    ])('guard D1: one %s value replaced into two characters is not shared after the patch', async (_label, makeValue, mutate) => {
        const tracker = installHookAndMarks()
        installDb([makeCharacter('a', 'Alpha', { extensions: { k: 0 } }), makeCharacter('b', 'Beta', { extensions: { k: 0 } })])
        const shared = makeValue()

        await api().patchDatabase([
            { op: 'replace', path: ['characters', 0, 'extensions', 'k'], value: shared },
            { op: 'replace', path: ['characters', 1, 'extensions', 'k'], value: shared },
        ])
        const before = $state.snapshot((DBState.db.characters[1] as unknown as Entry).extensions)
        tracker.character.length = 0
        mutate(DBState.db.characters[0] as unknown as Entry)

        expect($state.snapshot((DBState.db.characters[1] as unknown as Entry).extensions)).toEqual(before)
        expect(tracker.character).toEqual(['a'])
    })
})

describe('pluginV2 stays a list the save codec accepts', () => {
    /** A plugin whose db and dbWrite grants are already stored, so no prompt can precede a refusal. */
    async function grantedApi() {
        const plugin = makePlugin('v2-plugin')
        for (const permission of ['db', 'dbWrite']) {
            memStore.set(`hash:${plugin.script}_${permission}`, true)
            memStore.set(`${plugin.name}_${permission}_lastGrantTime`, Date.now())
        }
        return makeRisuaiAPIV3({} as HTMLIFrameElement, plugin)
    }

    const lists = () => ({ characters: live().characters, modules: live().modules })

    test.each(['setDatabase', 'setDatabaseLite'] as const)('reproducer F1: %s of a pluginV2 that is not a list is refused before any prompt, and the next encode succeeds', async (setter) => {
        const plugin = await grantedApi()
        const before = live()

        const decoded = await savedAfter(async () => {
            await expect((plugin as unknown as Record<string, (db: unknown) => Promise<unknown>>)[setter]({ pluginV2: {} })).rejects.toThrow(/pluginV2/)
        })

        expect(alertConfirmMock).not.toHaveBeenCalled()
        expect(live()).toEqual(before)
        expect(decoded.formatversion).toBe(5)
    })

    test.each<[string, unknown]>([
        ['a number entry', [1]],
        ['a Date entry', [new Date(0)]],
    ])('reproducer F1: a pluginV2 list with %s is refused and nothing changes', async (_label, pluginV2) => {
        const plugin = await grantedApi()
        const before = live()

        await expect(plugin.setDatabase({ pluginV2 } as never)).rejects.toThrow(/pluginV2/)

        expect(live()).toEqual(before)
        expect(alertConfirmMock).not.toHaveBeenCalled()
    })

    test('reproducer F1c: the producer shape (getDatabase, set pluginV2, setDatabase) is refused with characters and modules riding along', async () => {
        const plugin = await grantedApi()
        const db = await plugin.getDatabase() as Record<string, unknown>
        expect(db.characters).toBeDefined()
        expect(db.modules).toBeDefined()
        db.pluginV2 = {}
        const before = lists()

        const decoded = await savedAfter(async () => {
            await expect(plugin.setDatabase(db as never)).rejects.toThrow(/pluginV2/)
        })

        expect(lists()).toEqual(before)
        expect(DBState.db.pluginV2).not.toEqual({})
        expect(decoded.formatversion).toBe(5)
    })

    test.each<[string, () => unknown]>([
        ['an empty list', () => []],
        ['one valid entry', () => [{ name: 'legacy', script: '' }]],
        ['undefined', () => undefined],
        ['null', () => null],
    ])('guard F1d: a round trip of getDatabase() with pluginV2 as %s resolves and the next encode decodes', async (_label, makeValue) => {
        DBState.db.pluginV2 = [{ name: 'legacy', script: '' }] as never
        const plugin = await grantedApi()
        const db = await plugin.getDatabase() as Record<string, unknown>
        db.pluginV2 = makeValue()

        const decoded = await savedAfter(async () => {
            await expect(plugin.setDatabase(db as never)).resolves.toBeTruthy()
        }, true)

        expect(decoded.formatversion).toBe(5)
    })

    test('reproducer F2: a replace of pluginV2 or anything under it is refused before any prompt; a test of it is allowed', async () => {
        DBState.db.pluginV2 = [{ name: 'legacy', script: '' }] as never
        await expectRefused([{ op: 'replace', path: ['pluginV2'], value: {} }], /read-only/)
        await expectRefused([{ op: 'replace', path: ['pluginV2', 0, 'name'], value: 'x' }], /read-only/)
        expect(alertConfirmMock).not.toHaveBeenCalled()

        await expect(api().patchDatabase([{ op: 'test', path: ['pluginV2'], value: [{ name: 'legacy', script: '' }] }])).resolves.toBe(true)
    })
})

describe('what a patch refuses on this fork', () => {
    test('reproducer G4: a whole chat, message list or message is refused and names setChatToIndex', async () => {
        await expectRefused([{ op: 'replace', path: ['characters', 0, 'chats', 0], value: {} }], /setChatToIndex/)
        await expectRefused([{ op: 'replace', path: ['characters', 0, 'chats', 0, 'message'], value: [] }], /setChatToIndex/)
        await expectRefused([{ op: 'replace', path: ['characters', 0, 'chats'], value: [] }], /setChatToIndex/)
    })

    test('reproducer G5: a write under an archived character is refused and names setCharacterToIndex; a test of coldstorage is allowed', async () => {
        const stub = buildColdStub(makeCharacter('s', 'Stubbed') as unknown as CharacterFixture, 'unit-s', []) as unknown as Entry
        installDb([makeCharacter('a', 'Alpha'), stub])

        await expectRefused([{ op: 'replace', path: ['characters', 1, 'name'], value: 'x' }], /setCharacterToIndex/)
        await expectRefused([{ op: 'replace', path: ['characters', 1, 'coldstorage'], value: '' }], /coldstorage/)
        await expect(api().patchDatabase([{ op: 'test', path: ['characters', 1, 'coldstorage'], value: stub.coldstorage }])).resolves.toBe(true)
    })

    test('reproducer G7: a write under a module stub is refused and names setDatabase', async () => {
        installDb([makeCharacter('a', 'Alpha')], [stubModule('s1')])

        await expectRefused([{ op: 'replace', path: ['modules', 0, 'name'], value: 'x' }], /setDatabase/)
        await expectRefused([{ op: 'test', path: ['modules', 0, 'name'], value: 's1 name' }], /id/)
        await expectRefused([{ op: 'test', path: ['modules'], value: [] }], /stub/)
        await expect(api().patchDatabase([{ op: 'test', path: ['modules', 0, 'id'], value: 's1' }])).resolves.toBe(true)
    })

    test('reproducer G8: a write at or under a module assets list is refused and the live list keeps its identity', async () => {
        const assets = [['asset', 'path']]
        installDb([makeCharacter('a', 'Alpha')], [{ ...makeModule('m1'), assets } as unknown as ModuleFixture])

        await expectRefused([{ op: 'replace', path: ['modules', 0, 'assets'], value: [] }], /assets/)
        await expectRefused([{ op: 'replace', path: ['modules', 0, 'assets', 0], value: ['x', 'y'] }], /assets/)

        expect(DBState.db.modules[0].assets).toEqual(assets)
    })

    test('reproducer G10: the plugin list, the storage index and a unit the current map names are refused; a key of the plugin is allowed', async () => {
        installDb([makeCharacter('a', 'Alpha')], [], {
            [PLUGIN_STORAGE_LEGACY_MAP_KEY]: { 'my-key': 'unit-1' },
            'unit-1': { stored: true },
        })

        await expectRefused([{ op: 'replace', path: ['plugins', 0, 'name'], value: 'x' }], /./)
        await expectRefused([{ op: 'replace', path: ['pluginCustomStorage', PLUGIN_STORAGE_INDEX_KEY], value: {} }], /./)
        await expectRefused([{ op: 'replace', path: ['pluginCustomStorage', PLUGIN_STORAGE_LEGACY_MAP_KEY], value: {} }], /./)
        await expectRefused([{ op: 'replace', path: ['pluginCustomStorage', 'unit-1'], value: { stored: false } }], /plugin storage/)
        await expectRefused([{ op: 'replace', path: ['pluginCustomStorage'], value: {} }], /./)

        await expect(api().patchDatabase([{ op: 'replace', path: ['pluginCustomStorage', 'mine'], value: 1 }])).resolves.toBe(true)
        expect(live().pluginCustomStorage?.mine).toBe(1)
    })

    test('reproducer G13 and A9: a lightEntry marker is refused, and the whole-list and single-character round trips still work', async () => {
        const plugin = api()

        await expectRefused([{ op: 'replace', path: ['characters', 0, 'lightEntry'], value: true }], /lightEntry/)

        const whole = await plugin.getDatabase(['characters']) as { characters: Entry[] }
        await expect(plugin.setDatabase(whole as never)).resolves.toBeTruthy()
        const single = await plugin.getCharacterFromIndex(0)
        await expect(plugin.setCharacterToIndex(0, single as never)).resolves.toBeUndefined()
    })

    test('guard: the module-id list of a character is not a module (a character `modules` path never matches a module rule)', async () => {
        await expect(api().patchDatabase([{ op: 'replace', path: ['characters', 0, 'modules', 0], value: 'mod-z' }])).resolves.toBe(true)

        expect(live().characters[0].modules).toEqual(['mod-z'])
    })
})
