// @vitest-environment jsdom
/**
 * The plugin getters that return one character or one chat are served through the REAL `SandboxHost`, and a large result
 * goes out in pieces: `getCharacterFromIndex` (live), `getChatFromIndex` (live and archived), `getChar` and `getCharacter`.
 * Each is marked a private copy only because its source returns one fresh copy that nobody else holds. The archived
 * `getCharacterFromIndex` stays one message, and a character that holds a buffer keeps its transfer path.
 *
 * Over the REAL `v3.svelte.ts`, `factory.ts` and `pluginCopy.svelte.ts` (the module-mock set of `v3ChatAlt.svelte.test.ts`,
 * without the `factory` mock). The iframe window is a cloning spy, as in `factory.result.test.ts`. Labels: R = regression
 * reproducer: on the base the getter is unmarked, so one RESPONSE carries the result and the BEGIN assertion fails; G =
 * compatibility guard that passes before and after.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database, character } from '../../../storage/database.svelte'
import type { RisuPlugin } from '../../plugins.svelte'

//#region module mocks

const alertConfirmMock = vi.hoisted(() => vi.fn(async () => true))
const hasherMock = vi.hoisted(() => vi.fn(async (data: Uint8Array) => `hash:${new TextDecoder().decode(data)}`))
const readColdStorageItemMock = vi.hoisted(() => vi.fn())

vi.mock('localforage', () => ({
    default: {
        createInstance: (options?: { name?: string }) => ({
            getItem: vi.fn(async (key: string) => {
                // A stored recent 'db' grant keeps the character and database APIs from prompting.
                if (options?.name === 'plugin_permissions') {
                    if (key.endsWith('_db_lastGrantTime')) return Date.now()
                    if (key.endsWith('_db')) return true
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

vi.mock('dompurify', () => ({
    default: { sanitize: (v: string) => v },
}))

vi.mock('src/ts/process/memory/busyActions', () => ({
    beginChokePoint: vi.fn(() => () => {}),
}))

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
    alertPluginConfirm: alertConfirmMock,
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
    readColdStorageItem: readColdStorageItemMock,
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
import { SandboxHost } from '../factory'
import { estimatePayloadBytes } from '../pluginWatchdog'
import { resetPluginWriteTurnsForTest, setPluginWriteYieldForTest } from '../../pluginWriteTurns'
import { DBState, selectedCharID } from '../../../stores.svelte'
import { buildColdStub } from '../../../process/tests/coldStubFixture'
import { getCurrentCharacter } from '../../../storage/database.svelte'

//#region fixtures

type CharacterFixture = Database['characters'][number]
type Msg = Record<string, unknown>

const PLUGIN_NAME = 'split-test-plugin'
const RESULT_PIECE = 1024 * 1024
const realStructuredClone = structuredClone

function makePlugin(): RisuPlugin {
    return {
        name: PLUGIN_NAME,
        script: 'split-script',
        arguments: {},
        realArg: {},
        customLink: [],
        argMeta: {},
    }
}

/** One chat of 6,000 messages of 600 characters: about 3.6 MiB. */
function bigChat(id: string) {
    return {
        id,
        name: id,
        note: '',
        localLore: [],
        message: Array.from({ length: 6000 }, (_, i) => ({ role: i % 2 === 0 ? 'char' : 'user', data: String(i).padStart(5, '0') + ' ' + 'x'.repeat(594), time: i })),
    }
}

function fullCharacter(chaId: string, chats: unknown[], extra: Record<string, unknown> = {}): character {
    return {
        type: 'character',
        name: `${chaId} name`,
        chaId,
        chatPage: 0,
        firstMsgIndex: 0,
        creatorNotes: '',
        lastInteraction: 5000,
        desc: `${chaId} description`,
        globalLore: [],
        chats,
        ...extra,
    } as unknown as character
}

/** The stub as it sits in the list after load. */
function stubOf(full: character, key: string): CharacterFixture {
    const stub = buildColdStub(full, key, []) as unknown as Record<string, unknown>
    Object.assign(stub, { customscript: [], firstMessage: '', globalLore: [], desc: '', viewScreen: 'none', emotionImages: [] })
    return stub as unknown as CharacterFixture
}

function installDb(characters: CharacterFixture[]): void {
    DBState.db = {
        formatversion: 5,
        botPresetsId: 0,
        botPresets: [],
        modules: [],
        loadouts: [],
        plugins: [{ name: PLUGIN_NAME, script: '' }],
        pluginCustomStorage: {},
        characterOrder: characters.map((c) => c.chaId),
        characters,
    } as unknown as Database
}

const api3 = () => makeRisuaiAPIV3({} as HTMLIFrameElement, makePlugin())

type Rig = { host: SandboxHost, posted: Msg[], transfers: Transferable[][], dispatch: (data: Msg) => void }
const rigs: Rig[] = []
let counter = 0

/** A real host serving the real V3 API; every post is cloned for real, as the iframe would receive it. */
function makeRig(): Rig {
    const host = new SandboxHost(api3() as unknown as Record<string, unknown>)
    const container = document.createElement('div')
    document.body.appendChild(container)
    host.run(container, '')
    const iframe = container.querySelector('iframe') as HTMLIFrameElement
    const win = iframe.contentWindow as Window
    const rig: Rig = {
        host,
        posted: [],
        transfers: [],
        dispatch: (data) => {
            const event = new MessageEvent('message', { data })
            Object.defineProperty(event, 'source', { value: win })
            window.dispatchEvent(event)
        },
    }
    vi.spyOn(win, 'postMessage').mockImplementation(((message: Msg, _target: string, transfer?: Transferable[]) => {
        rig.posted.push((transfer && transfer.length > 0 ? realStructuredClone(message, { transfer }) : realStructuredClone(message)) as Msg)
        rig.transfers.push(transfer ?? [])
    }) as unknown as typeof win.postMessage)
    rigs.push(rig)
    return rig
}

if (!('sandbox' in HTMLIFrameElement.prototype)) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'sandbox', {
        configurable: true,
        get() { return { add() {} } },
    })
}

async function callAndWait(rig: Rig, method: string, args: unknown[]): Promise<Msg[]> {
    const reqId = `split_req_${++counter}`
    rig.dispatch({ type: 'CALL_ROOT', method, args, reqId })
    for (let i = 0; i < 3000; i++) {
        const mine = rig.posted.filter((m) => m.reqId === reqId)
        if (mine.some((m) => m.type === 'RESULT_END' || m.type === 'RESPONSE')) return mine
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
    throw new Error('no answer for ' + method)
}

const typesOf = (posts: Msg[]) => posts.map((m) => m.type as string)

/** The result went out as BEGIN, PIECEs and END, and every piece is within the cap or one item. */
function expectPieces(posts: Msg[]) {
    const types = typesOf(posts)
    expect(types[0]).toBe('RESULT_BEGIN')
    expect(types[types.length - 1]).toBe('RESULT_END')
    expect(types).not.toContain('RESPONSE')
    const pieces = posts.filter((m) => m.type === 'RESULT_PIECE')
    expect(pieces.length).toBeGreaterThan(1)
    for (const piece of pieces) {
        const items = piece.items as unknown[]
        expect(items.length === 1 || estimatePayloadBytes(items, Infinity) <= RESULT_PIECE + 16).toBe(true)
    }
}

//#endregion

beforeEach(() => {
    readColdStorageItemMock.mockReset()
    readColdStorageItemMock.mockImplementation(async (key: string) => {
        const unit = units.get(key)
        return unit ? { status: 'ok', value: { character: realStructuredClone(unit) } } : { status: 'missing' }
    })
    alertConfirmMock.mockReset()
    alertConfirmMock.mockImplementation(async () => true)
    selectedCharID.set(0)
    vi.stubGlobal('ImageBitmap', class {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'log').mockImplementation(() => {})
    setPluginWriteYieldForTest({ yieldFn: () => new Promise<void>((resolve) => setTimeout(resolve, 0)), skip: () => false })
})

afterEach(() => {
    for (const rig of rigs.splice(0)) rig.host.terminate()
    units.clear()
    resetPluginWriteTurnsForTest()
    setPluginWriteYieldForTest(null)
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

const units = new Map<string, unknown>()

describe('large single-unit getters go out in pieces', () => {
    test('T20 (R): getCharacterFromIndex, live, splits a large character', async () => {
        installDb([fullCharacter('hero', [bigChat('chat-0')]) as unknown as CharacterFixture])
        const rig = makeRig()

        const posts = await callAndWait(rig, 'getCharacterFromIndex', [0])

        expectPieces(posts)
        expect(JSON.stringify((posts[0].slots as { path: unknown[] }[]).map((s) => s.path))).toContain('["chats",0,"message"]')
    })

    test('T21 (R): getChatFromIndex, live, splits a large chat', async () => {
        installDb([fullCharacter('hero', [bigChat('chat-0')]) as unknown as CharacterFixture])
        const rig = makeRig()

        const posts = await callAndWait(rig, 'getChatFromIndex', [0, 0])

        expectPieces(posts)
    })

    test('T22 (R): getChatFromIndex, archived, splits a large chat', async () => {
        const full = fullCharacter('hero', [bigChat('chat-0')])
        units.set('unit-hero', full)
        installDb([stubOf(full, 'unit-hero')])
        const rig = makeRig()

        const posts = await callAndWait(rig, 'getChatFromIndex', [0, 0])

        expectPieces(posts)
    })

    test('T23 (R): getChar and getCharacter split a large current character', async () => {
        installDb([fullCharacter('hero', [bigChat('chat-0')]) as unknown as CharacterFixture])
        vi.mocked(getCurrentCharacter).mockImplementation(() => $state.snapshot(DBState.db.characters[0]) as never)
        const rig = makeRig()

        const viaChar = await callAndWait(rig, 'getChar', [])
        const viaCharacter = await callAndWait(rig, 'getCharacter', [])

        expectPieces(viaChar)
        expectPieces(viaCharacter)
    })

    test('T24 (G): getCharacterFromIndex, archived, stays one RESPONSE', async () => {
        const full = fullCharacter('hero', [bigChat('chat-0')])
        units.set('unit-hero', full)
        installDb([stubOf(full, 'unit-hero')])
        const rig = makeRig()

        const posts = await callAndWait(rig, 'getCharacterFromIndex', [0])

        expect(typesOf(posts)).toEqual(['RESPONSE'])
        expect((posts[0].result as { chats: unknown[] }).chats).toHaveLength(1)
    })

    test('T25 (G): a character that holds a buffer stays one RESPONSE and is still walked for transferables', async () => {
        installDb([fullCharacter('hero', [bigChat('chat-0')], { blob: new Uint8Array(64) }) as unknown as CharacterFixture])
        const walk = vi.spyOn(
            SandboxHost.prototype as unknown as { collectTransferables: (obj: unknown, into?: Transferable[]) => Transferable[] },
            'collectTransferables',
        )
        const rig = makeRig()

        const posts = await callAndWait(rig, 'getCharacterFromIndex', [0])

        expect(typesOf(posts)).toEqual(['RESPONSE'])
        expect((posts[0].result as { blob: Uint8Array }).blob).toHaveLength(64)
        // The walk of a private-only result is today's transfer path; the transfer list is what that walk returned.
        expect(walk).toHaveBeenCalled()
        expect(rig.transfers[rig.posted.indexOf(posts[0])]).toEqual(walk.mock.results[0].value)
    })
})
