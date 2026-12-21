// @vitest-environment jsdom

/**
 * The field filter of the V3 `getDatabase(includeOnly, options)` and the `__partialKeys` tag it sets, over the REAL
 * `v3.svelte.ts` and the real `plugins.svelte.ts` setters (the module-mock set of `v3DatabaseCopy.svelte.test.ts`, with
 * a stored-permission store and a counted prompt so "no prompt" is observable).
 *
 * Labels: "guard" rows pass before and after the change (compatibility guards); "reproducer" rows fail on the code
 * that snapshots the live value and drops the fields afterwards, that skips the `modulesCopyAt` output, or that does
 * not strip the tag.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { language } from 'src/lang'
import type { Database } from '../../../storage/database.svelte'
import type { RisuPlugin } from '../../plugins.svelte'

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
import { isModuleStub, MODULE_STUB_KEY } from '../../../storage/moduleStub'
import { moduleStubOf } from '../../../storage/store2/moduleStubMatch'
import { registerResidency, resetResidencyForTest } from '../../../storage/store2/residencyActive'

//#region fixtures

type Entry = Record<string, unknown>
type ModuleFixture = Database['modules'][number]

let scriptCounter = 0

/** A plugin whose script no other scenario uses: the session permission cache is keyed by the script hash. */
function makePlugin(): RisuPlugin {
    scriptCounter += 1
    return { name: 'filter-plugin', script: `filter-script-${scriptCounter}`, arguments: {}, realArg: {}, customLink: [], argMeta: {} }
}

const api = () => makeRisuaiAPIV3({} as HTMLIFrameElement, makePlugin())

function chat(id: string, alt?: Entry[]): Entry {
    return {
        id,
        message: [{ role: 'user', data: `${id} first`, chatId: `${id}-m0`, time: 1 }],
        note: '',
        name: id,
        localLore: [],
        ...(alt ? { alt } : {}),
    }
}

function fullCharacter(chaId: string, extra: Entry = {}): Entry {
    return {
        type: 'character',
        name: `${chaId} name`,
        chaId,
        chatPage: 0,
        firstMsgIndex: 0,
        creatorNotes: `${chaId} notes`,
        lastInteraction: 5000,
        desc: `${chaId} description`,
        globalLore: [],
        chats: [chat(`${chaId}-0`, [{ m: { role: 'char', data: 'x', chatId: 'x', time: 1 }, p: null, a: 1 }])],
        ...extra,
    }
}

function fullModule(id: string): ModuleFixture {
    return {
        id,
        name: `${id} name`,
        description: `${id} description`,
        lorebook: [{ comment: `${id} lore`, content: `${id} content`, key: 'k', alwaysActive: false, secondkey: '', selective: false, insertorder: 100, mode: 'normal' }],
        regex: [],
        trigger: [],
    } as unknown as ModuleFixture
}

function installDb(characters: Entry[], modules: ModuleFixture[] = []): void {
    DBState.db = {
        formatversion: 5,
        botPresetsId: 0,
        botPresets: [],
        modules,
        loadouts: [],
        plugins: [{ name: 'filter-plugin', script: '' }],
        pluginCustomStorage: {},
        temperature: 50,
        lineHeight: 1.5,
        characterOrder: characters.map((c) => c.chaId as string),
        characters: characters as unknown as Database['characters'],
    } as unknown as Database
}

const characterOf = (result: unknown, index = 0) => (result as { characters: Entry[] }).characters[index]

let warnSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
    memStore.clear()
    alertConfirmMock.mockReset()
    alertConfirmMock.mockImplementation(async () => true)
    selectedCharID.set(-1)
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
    resetResidencyForTest()
    vi.restoreAllMocks()
})

//#endregion

describe('getDatabase field filter validation', () => {
    class Options {}
    const bad: [string, unknown][] = [
        ['a string include', { include: 'characters' }],
        ['an unknown database key', { include: { notAKey: ['a'] } }],
        ['a non-array field list', { include: { characters: 'name' } }],
        ['a non-string field name', { exclude: { characters: [1] } }],
        ['an unknown option', { only: { characters: ['name'] } }],
        ['an array as options', []],
        ['a Map as options', new Map()],
        ['a Date as options', new Date()],
        ['a class instance as options', new Options()],
        ['a Map as the include lists', { include: new Map() }],
    ]

    test.each(bad)('F2/F3: %s throws before any permission prompt', async (_label, options) => {
        installDb([fullCharacter('a')])

        await expect(api().getDatabase('all', options as never)).rejects.toThrow()

        expect(alertConfirmMock).not.toHaveBeenCalled()
    })

    test('guard: a null or undefined options value reads the whole key and sets no tag', async () => {
        installDb([fullCharacter('a')])

        const result = await api().getDatabase(['characters'], undefined) as Entry

        expect(result).not.toHaveProperty('__partialKeys')
        expect(characterOf(result).desc).toBe('a description')
    })
})

describe('getDatabase field filter results', () => {
    test('guard: include keeps the chosen fields plus chaId and coldstorage, and the tag names the key', async () => {
        installDb([fullCharacter('a'), fullCharacter('b')])

        const result = await api().getDatabase(['characters', 'temperature'], { include: { characters: ['name'] } }) as Entry

        expect(Object.keys(characterOf(result)).sort()).toEqual(['chaId', 'name'])
        expect(result.temperature).toBe(50)
        expect(result.__partialKeys).toEqual(['characters'])
    })

    test('guard: include beats exclude, and a filter that drops nothing sets no tag', async () => {
        installDb([{ chaId: 'a', name: 'only' }])

        const included = await api().getDatabase(['characters'], { include: { characters: ['name'] }, exclude: { characters: ['name'] } }) as Entry
        expect(characterOf(included).name).toBe('only')

        const nothingDropped = await api().getDatabase(['characters'], { exclude: { characters: ['desc'] } }) as Entry
        expect(nothingDropped).not.toHaveProperty('__partialKeys')
    })

    test('reproducer F4: the alternatives of a chat are never read from the live chat, filtered or not', async () => {
        for (const options of [{ include: { characters: ['chats'] } }, { exclude: { characters: ['desc'] } }]) {
            let altReads = 0
            const liveChat = chat('a-0')
            Object.defineProperty(liveChat, 'alt', {
                enumerable: true,
                configurable: true,
                get() {
                    altReads += 1
                    return [{ m: { role: 'char', data: 'x', chatId: 'x', time: 1 }, p: null, a: 1 }]
                },
            })
            installDb([fullCharacter('a', { chats: [liveChat] })])
            flushSync()

            altReads = 0
            $state.snapshot(DBState.db.characters)
            expect(altReads).toBeGreaterThan(0)

            altReads = 0
            const result = await api().getDatabase(['characters'], options) as { characters: { chats: Entry[] }[] }

            expect(altReads).toBe(0)
            expect(result.characters[0].chats[0]).not.toHaveProperty('alt')
        }
    })

    test('reproducer F5: a filtered stub module comes back as its stored body, without the stub marker, while the live slot stays the stub', async () => {
        // The stored body is read through the residency without installing it, so only the copy of the stub slot holds it.
        const entry = { id: 'B', name: 'B name', description: 'B description', hasToggle: false, dsp: false, unit: ['unit-B'], al: [], il: [] }
        const body = { ...fullModule('B'), lorebook: [], regex: [{ comment: 'B regex', in: 'a', out: 'b', type: 'editinput' }] }
        registerResidency({
            moduleEntryOf: (handle: string) => handle === 'B#0' ? entry : null,
            readModule: async () => ({ status: 'ok', value: body, entry }),
            hydrateModule: () => {},
        } as unknown as Parameters<typeof registerResidency>[0])
        installDb([], [fullModule('A'), moduleStubOf(entry as unknown as Parameters<typeof moduleStubOf>[0]) as unknown as ModuleFixture])

        const result = await api().getDatabase(['modules'], { include: { modules: ['name', 'regex'] } }) as { modules: Entry[], __partialKeys?: string[] }

        expect(result.modules.map((m) => Object.keys(m).sort())).toEqual([['id', 'name', 'regex'], ['id', 'name', 'regex']])
        expect(result.modules[1].regex).toEqual(body.regex)
        expect(JSON.stringify(result.modules)).not.toContain(MODULE_STUB_KEY)
        expect(result.__partialKeys).toEqual(['modules'])
        expect(isModuleStub(DBState.db.modules[1])).toBe(true)
    })
})

describe('the setters and the partial tag', () => {
    test('reproducer F6: setDatabase drops a tagged key and the tag, writes the rest and warns', async () => {
        installDb([fullCharacter('a')])
        const live = DBState.db.characters[0]
        const plugin = api()

        const partial = await plugin.getDatabase(['characters', 'temperature'], { include: { characters: ['name'] } }) as Entry
        expect(partial.__partialKeys).toEqual(['characters'])
        const counts = await plugin.setDatabase({ ...partial, temperature: 80 } as never)

        expect(counts).toEqual({ lightKept: 0, lightLeftOut: 0 })
        expect(DBState.db.temperature).toBe(80)
        expect(DBState.db.characters[0]).toBe(live)
        expect((DBState.db.characters[0] as unknown as Entry).desc).toBe('a description')
        expect(DBState.db.pluginCustomStorage).not.toHaveProperty('__partialKeys')
        expect(warnSpy.mock.calls.map((call) => String(call[0])).join('\n')).toMatch(/field-filtered "characters" using setDatabase/)
    })

    test('reproducer F6: setDatabaseLite drops a tagged key and the tag, writes the rest and warns', async () => {
        installDb([fullCharacter('a')])
        const live = DBState.db.characters[0]
        const plugin = api()

        const partial = await plugin.getDatabase(['characters', 'temperature'], { include: { characters: ['name'] } }) as Entry
        await plugin.setDatabaseLite({ ...partial, temperature: 81 } as never)

        expect(DBState.db.temperature).toBe(81)
        expect(DBState.db.characters[0]).toBe(live)
        expect(DBState.db.pluginCustomStorage).not.toHaveProperty('__partialKeys')
        expect(warnSpy.mock.calls.map((call) => String(call[0])).join('\n')).toMatch(/field-filtered "characters" using setDatabaseLite/)
    })

    test('guard A3: a filtered read handed back to setDatabase loses nothing', async () => {
        installDb([fullCharacter('a'), fullCharacter('b')])
        const before = $state.snapshot(DBState.db.characters)
        const plugin = api()

        const partial = await plugin.getDatabase('all', { include: { characters: ['name'] }, exclude: { modules: ['lorebook'] } })
        await plugin.setDatabase(partial as never)

        expect($state.snapshot(DBState.db.characters)).toEqual(before)
        expect(DBState.db.pluginCustomStorage).toEqual({})
    })

    test('guard: a result without the tag is written as before', async () => {
        installDb([fullCharacter('a')])

        await api().setDatabase({ temperature: 12 } as never)

        expect(DBState.db.temperature).toBe(12)
        expect(warnSpy).not.toHaveBeenCalled()
    })
})

describe('the chunked transfer of a setDatabase', () => {
    test('guard F7: the host reassembles a chunked write with its __partialKeys tag, so the setter can strip it', async () => {
        const { SandboxHost } = await vi.importActual<typeof import('../factory')>('../factory')
        if (!('sandbox' in HTMLIFrameElement.prototype)) {
            Object.defineProperty(HTMLIFrameElement.prototype, 'sandbox', { configurable: true, get() { return { add() {} } } })
        }
        vi.stubGlobal('ImageBitmap', class {})
        const seen: unknown[] = []
        const host = new SandboxHost({ setDatabase: async (arg: unknown) => { seen.push(arg) } })
        const container = document.createElement('div')
        document.body.appendChild(container)
        host.run(container, '')
        const win = (container.querySelector('iframe') as HTMLIFrameElement).contentWindow as Window
        vi.spyOn(win, 'postMessage').mockImplementation((() => {}) as unknown as typeof win.postMessage)
        const send = async (data: Record<string, unknown>) => {
            const event = new MessageEvent('message', { data })
            Object.defineProperty(event, 'source', { value: win })
            window.dispatchEvent(event)
            for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0))
        }

        await send({ type: 'CHUNK_BEGIN', reqId: 'f7', method: 'setDatabase', pieces: 1, layout: [{ key: '__partialKeys', value: ['characters'] }, { key: 'characters', split: 2 }] })
        await send({ type: 'CHUNK_PIECE', reqId: 'f7', seq: 0, slot: 1, items: [{ chaId: 'a' }, { chaId: 'b' }] })
        await send({ type: 'CHUNK_END', reqId: 'f7' })

        host.terminate()
        document.body.innerHTML = ''
        vi.unstubAllGlobals()
        expect(seen).toEqual([{ __partialKeys: ['characters'], characters: [{ chaId: 'a' }, { chaId: 'b' }] }])
    })
})

describe('permission order', () => {
    test('guard: a valid filter asks the db permission once', async () => {
        installDb([fullCharacter('a')])

        await api().getDatabase(['characters'], { include: { characters: ['name'] } })

        expect(alertConfirmMock).toHaveBeenCalledTimes(1)
        expect(alertConfirmMock.mock.calls[0][0]).toContain(language.getFullDatabaseConsent.split('{}')[0])
    })
})
