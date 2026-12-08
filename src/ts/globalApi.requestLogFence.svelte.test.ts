// @vitest-environment jsdom
/**
 * The exported request log keeps every logged field inside its own fence, and rendering
 * the log through the REAL `ParseMarkdown` and `trimMarkdown` creates no element from
 * logged text.
 *
 * Drives the REAL `addFetchLog`, `globalFetch`, `fetchNative`, `getRequestLog` and the
 * real parser, markdown-it and DOMPurify (jsdom, MC-239). The other modules
 * `globalApi.svelte.ts` imports are mocked, following
 * `globalApi.requestLogRedact.svelte.test.ts` (copied, not shared: each suite mocks
 * its own graph). The Tauri HTTP plugin, the Tauri command and the global `fetch` are
 * mocks, so a passing test says nothing about native behaviour. The inlay lookup is a
 * stand-in that answers from a table.
 *
 * Class legend: `reproducer` fails on the unfixed log; `guard` passes before and after.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import markdownit from 'markdown-it'
import { writable } from 'svelte/store'

vi.mock('src/ts/android/keyVault', () => ({
    unwrapKey: vi.fn(async () => ({ ok: true, value: 'sk-test-WRAPPED0000wxyz' })),
    wrapKey: vi.fn(() => new Promise(() => {})),
    watchdogFired: () => false,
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

const platform = vi.hoisted(() => ({ isTauri: true }))
const state = vi.hoisted(() => ({ db: {} as Record<string, unknown> }))
const inlays = vi.hoisted(() => ({ table: {} as Record<string, unknown> }))

vi.mock(import('src/ts/platform'), () => ({
    get isTauri() { return platform.isTauri },
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => state.db),
    setDatabase: vi.fn(),
    presetTemplate: { name: 'test-preset' },
    defaultSdDataFunc: vi.fn(() => ({})),
    appVer: 'test',
    appSubVer: 'test',
    getCurrentCharacter: vi.fn(),
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: state,
    selectedCharID: writable(-1),
    selIdState: { selId: -1 },
    alertStore: writable({ type: 'none', msg: '' }),
    MobileGUI: writable(false),
    botMakerMode: writable(false),
    loadedStore: writable(false),
    LoadingStatusState: { text: '' },
    ReloadGUIPointer: writable(0),
    ReloadChatPointer: writable({}),
    bodyIntercepterStore: [],
    savingStoppedReason: writable(null),
    frozenSaveKeysStore: writable([]),
}) as unknown as typeof import('src/ts/stores.svelte'))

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

// The real util module with the timing helpers replaced, so the parser keeps the helpers it imports.
vi.mock(import('src/ts/util'), async (importOriginal) => ({
    ...(await importOriginal()),
    changeFullscreen: vi.fn(),
    sleep: vi.fn(() => new Promise<void>((resolve) => setTimeout(resolve, 1))),
    sleepForever: vi.fn(() => new Promise<void>(() => {})),
}) as unknown as typeof import('src/ts/util'))

vi.mock('@tauri-apps/api/core', () => ({
    convertFileSrc: vi.fn((p: string) => p),
    invoke: vi.fn(),
}))

vi.mock('@tauri-apps/api/path', () => ({
    appDataDir: vi.fn(async () => '/appdata'),
    join: vi.fn(async (...p: string[]) => p.join('/')),
    basename: vi.fn(async (p: string) => p.split('/').pop()),
}))

vi.mock('@tauri-apps/plugin-shell', () => ({
    open: vi.fn(async () => {}),
}))

vi.mock('src/ts/vendor/streamSaver', () => ({
    default: {
        useBlobFallback: false,
        createWriteStream: () => ({
            ready: Promise.resolve(),
            writable: {
                getWriter: () => ({
                    write: async () => { },
                    close: async () => { },
                }),
            },
        }),
    },
}))

vi.mock('@tauri-apps/api/webviewWindow', () => ({
    getCurrentWebviewWindow: vi.fn(() => ({
        listen: vi.fn(),
        setTitle: vi.fn(),
    })),
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(),
    readFile: vi.fn(),
    BaseDirectory: { AppData: 0 },
}))

vi.mock('@tauri-apps/plugin-http', () => ({
    fetch: vi.fn(),
}))

vi.mock('@tauri-apps/plugin-dialog', () => ({
    save: vi.fn(async () => null),
    open: vi.fn(async () => null),
}))

const streamEvents = vi.hoisted(() => ({ emit: (_payload: string) => {} }))

vi.mock('@tauri-apps/api/event', () => ({
    listen: vi.fn(async (_name: string, callback: (event: { payload: string }) => void) => {
        streamEvents.emit = (payload: string) => callback({ payload })
        return vi.fn()
    }),
}))

vi.mock(import('src/ts/update'), () => ({
    checkRisuUpdate: vi.fn(async () => {}),
}))

vi.mock(import('src/ts/plugins/plugins.svelte'), () => ({
    loadPlugins: vi.fn(async () => {}),
}) as unknown as typeof import('src/ts/plugins/plugins.svelte'))

vi.mock(import('src/ts/characterCards'), () => ({
    characterURLImport: vi.fn(),
    hubURL: 'https://example.invalid',
}) as unknown as typeof import('src/ts/characterCards'))

vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), () => ({
    registerDbChangeEffects: vi.fn(),
}) as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte'))

vi.mock(import('src/ts/storage/autoStorage'), () => ({
    AutoStorage: class {
        async getItem(_key: string) { return null }
        async setItem(_key: string, _value: Uint8Array) {}
        async keys() { return [] as string[] }
        async removeItem(_key: string) {}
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

vi.mock(import('src/ts/characters'), () => ({
    updateLorebooks: vi.fn((v: unknown) => v),
}) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/hotkey'), () => ({
    initMobileGesture: vi.fn(),
}) as unknown as typeof import('src/ts/hotkey'))

vi.mock(import('src/ts/process/modules'), () => ({
    moduleUpdate: vi.fn(async () => {}),
    getModuleAssets: () => [],
    getModuleRegexScripts: () => [],
    getModuleLorebooks: () => [],
    getModules: () => [],
}) as unknown as typeof import('src/ts/process/modules'))

vi.mock(import('src/ts/process/coldstorage.svelte'), () => ({
    getColdStorageItem: vi.fn(),
}) as unknown as typeof import('src/ts/process/coldstorage.svelte'))

vi.mock('src/ts/process/files/inlays', () => ({
    getInlayRender: vi.fn(async (id: string) => inlays.table[id]),
}))

import { invoke } from '@tauri-apps/api/core'
import { fetch as tauriFetch } from '@tauri-apps/plugin-http'
import { addFetchLog, fetchNative, getFetchLogs, getRequestLog, globalFetch } from 'src/ts/globalApi.svelte'
import { ParseMarkdown, trimMarkdown } from 'src/ts/parser/parser.svelte'
import { resetSecretRefState } from 'src/ts/secretRef'

const tauriFetchMock = vi.mocked(tauriFetch)
const invokeMock = vi.mocked(invoke)

type LogEntry = ReturnType<typeof getFetchLogs>[number]

beforeEach(() => {
    resetSecretRefState()
    state.db = { characters: [], hideAllImages: false }
    inlays.table = {}
    getFetchLogs().length = 0
    tauriFetchMock.mockReset()
    tauriFetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    invokeMock.mockReset()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    platform.isTauri = true
    vi.restoreAllMocks()
})

function fragment(html: string): DocumentFragment {
    const template = document.createElement('template')
    template.innerHTML = html
    return template.content
}

function host(html: string): HTMLElement {
    const element = document.createElement('div')
    element.innerHTML = html
    return element
}

// The viewer path: the exported log through the real parser, then the real sanitizer.
async function renderLog(): Promise<{ notrim: string, sanitized: string }> {
    const notrim = await ParseMarkdown(getRequestLog(), null, 'notrim')
    expect(notrim).not.toContain('risu-fence-start:')
    expect(notrim).not.toContain('risu-fence-end:')
    return { notrim, sanitized: trimMarkdown(notrim) }
}

// Inert: no element in either string, and the logged text is still shown inside a code block.
async function expectLogInert(payload: string): Promise<void> {
    const { notrim, sanitized } = await renderLog()
    expect(fragment(notrim).querySelector('img'), 'notrim').toBeNull()
    expect(host(sanitized).querySelector('img'), 'sanitized').toBeNull()
    const shown = Array.from(host(sanitized).querySelectorAll('pre code')).map((code) => code.textContent).join('\n')
    expect(shown).toContain(payload)
}

function addEntry(over: Partial<{ body: string, response: string, url: string, headers: Record<string, string>, success: boolean }>): void {
    addFetchLog({
        body: over.body ?? '{}',
        headers: over.headers ?? {},
        response: over.response ?? 'ok',
        success: over.success ?? true,
        url: over.url ?? 'https://api.example.invalid/v1',
    })
}

const fences = (log: string) => markdownit({ html: true }).parse(log, {}).filter((token) => token.type === 'fence')

describe('each logged field stays in its own fence', () => {
    const RAW_CLOSE = 'ok\n```\n<img src=https://a.invalid/a>\n```\n'

    test.each([
        ['response', { response: RAW_CLOSE }],
        ['string body', { body: RAW_CLOSE }],
        ['url', { url: 'https://api.example.invalid/v1\n```\n<img src=https://a.invalid/a>\n```\n' }],
    ])('T-L1 reproducer: a fence line in a raw %s yields no element', async (_field, over) => {
        addEntry(over)
        await expectLogInert('<img src=https://a.invalid/a>')
    })

    test('T-L1 reproducer: the same line inside a streamed SSE response yields no element', async () => {
        addEntry({
            response: 'data: {"choices":[{"delta":{"content":"hi"}}]}\n\n```\n<img src=https://a.invalid/sse>\n```\n\ndata: [DONE]\n',
        })
        await expectLogInert('<img src=https://a.invalid/sse>')
    })

    test.each([3, 4, 10])('T-L2a reproducer: a line of %i backticks in the body and the response leaves exactly five fences per entry', (count) => {
        const line = '`'.repeat(count)
        addEntry({ body: `a\n${line}\nb`, response: `c\n${line}\nd` })
        const [entry] = getFetchLogs()
        const tokens = fences(getRequestLog())
        expect(tokens).toHaveLength(5)
        expect(tokens[1].content).toBe(entry.body + '\n')
        expect(tokens[3].content).toBe(entry.response + '\n')
    })

    test('T-L2b guard: a ~~~ line inside a field does not split its fence', () => {
        addEntry({ body: 'a\n~~~\nb', response: 'c\n~~~~~\nd' })
        const [entry] = getFetchLogs()
        const tokens = fences(getRequestLog())
        expect(tokens).toHaveLength(5)
        expect(tokens[1].content).toBe(entry.body + '\n')
        expect(tokens[3].content).toBe(entry.response + '\n')
    })

    test('T-L3 reproducer: a tool_call opener in a request body cannot pair with a closer and a fence line in an older response', async () => {
        addEntry({ response: 'x</tool_call>\n````\n<img src=https://a.invalid/t3>\n````\n' })
        tauriFetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
        const opener = await globalFetch('https://api.example.invalid/v1/chat', {
            body: { messages: [{ role: 'assistant', content: '<tool_call>lookup' }] },
        })
        expect(opener.ok).toBe(true)
        await expectLogInert('<img src=https://a.invalid/t3>')
    })

    test('T-L4 reproducer: a tool message holding a closing placeholder tag and an img yields no element', async () => {
        await globalFetch('https://api.example.invalid/v1/chat', {
            body: {
                messages: [
                    { role: 'user', content: 'read the file' },
                    { role: 'tool', tool_call_id: 'c1', content: 'file text x</pre-hljs-placeholder><img src=https://a.invalid/l4>' },
                ],
            },
        })
        await expectLogInert('<img src=https://a.invalid/l4>')
    })

    test('T-L4 reproducer: a tool message holding $& and an img yields no element', async () => {
        await globalFetch('https://api.example.invalid/v1/chat', {
            body: {
                messages: [
                    { role: 'tool', tool_call_id: 'c2', content: '$&<img src=https://a.invalid/l4b>' },
                ],
            },
        })
        await expectLogInert('$&<img src=https://a.invalid/l4b>')
    })
})

describe('the log keeps its form when no field line holds backticks to worry about', () => {
    test('T-L5 guard: fields whose lines hold at most two backticks give the unchanged log string', () => {
        const golden = JSON.parse(
            readFileSync(path.join(process.cwd(), 'src/ts/parser/tests/fixtures/fenceRender.golden.json'), 'utf8'),
        ) as { requestLog: { entries: LogEntry[], expected: string } }
        getFetchLogs().length = 0
        getFetchLogs().push(...golden.requestLog.entries)
        expect(getRequestLog()).toBe(golden.requestLog.expected)
    })
})

describe('a deletion before rendering cannot leave a closing line', () => {
    // Text before the deleted token keeps the early-closed fence body non-empty.
    const closing = 'x\n``{{inlay::S}}``\n<img src=https://a.invalid/j>'

    test('T-L6 reproducer: a signature inlay between backticks cannot assemble a closing fence line', async () => {
        inlays.table.S = { type: 'signature' }
        addEntry({ response: closing })
        await expectLogInert('<img src=https://a.invalid/j>')
    })

    test('T-L6b reproducer: a hidden image inlay between backticks cannot assemble a closing fence line', async () => {
        inlays.table.S = { type: 'image', url: 'https://a.invalid/i', name: 'i', source: 'inline' }
        state.db.hideAllImages = true
        addEntry({ response: closing })
        await expectLogInert('<img src=https://a.invalid/j>')
    })
})

// The fetchNative route keeps raw strings; it is used once to prove the text reaches the log unchanged.
describe('rig control', () => {
    test('R0 guard: fetchNative logs a raw string body that holds a fence line', async () => {
        invokeMock.mockImplementation(async (command: string) => (
            command === 'streamed_fetch' ? JSON.stringify({ success: true }) : ''
        ))
        const pending = fetchNative('https://api.example.invalid/v1/raw', { body: 'a\n```\nb' })
        pending.catch(() => {})
        await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('streamed_fetch', expect.anything()))
        expect(getFetchLogs()[0].body).toBe('a\n```\nb')
    })
})
