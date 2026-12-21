// @vitest-environment jsdom

/**
 * Mounts the real `ChatBody.svelte` with the real `trimMarkdown` (DOMPurify under jsdom) on fake timers. Only
 * `ParseMarkdown` is a held double: every call returns a fresh deferred the row answers with ParseMarkdown-shaped html.
 * A streaming tail sanitizes at most once per cadence interval, with the first html and the trailing refresh landing on
 * time, and what the DOM shows is always the sanitized string.
 *
 * Labels: R = regression reproducer (fails on the pre-change ChatBody), G = compatibility guard (passes before and
 * after). Rows that assert sanitized markup (`expectSanitized`, G-F1) also fail with an identity `trimMarkdown`.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { clearChatBodyRenderCache } from './chatBodyRenderCache'

//#region module mocks

interface Held {
    resolve: (value: string) => void
}

const h = vi.hoisted(() => ({
    parses: [] as Held[],
}))

vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: {} as Record<string, unknown> })
    return {
        DBState: state,
        selIdState: { selId: 0 },
        selectedCharID: writable(0),
        ReloadGUIPointer: writable(0),
        ReloadChatPointer: writable({} as Record<number, number>),
    }
})

vi.mock('src/ts/parser/parser.svelte', async (importOriginal) => {
    const actual = await importOriginal<typeof import('src/ts/parser/parser.svelte')>()
    return {
        ...actual,
        trimMarkdown: vi.fn(actual.trimMarkdown),
        ParseMarkdown: vi.fn(() => new Promise<string>((resolve) => { h.parses.push({ resolve }) })),
    }
})

vi.mock('src/ts/translator/translator', () => ({
    getLLMCache: async () => null,
    waitForTranslatorModules: async () => {},
    translateHTML: vi.fn(() => new Promise<string>(() => {})),
}))

vi.mock('src/ts/alert', () => ({
    alertError: vi.fn(),
    alertWait: vi.fn(),
}))

vi.mock('src/ts/storage/database.svelte', async () => {
    const stores = await import('src/ts/stores.svelte')
    type CharShape = { chats?: unknown[], chatPage?: number }
    const db = () => (stores.DBState as unknown as { db: Record<string, unknown> }).db
    const getCurrentCharacter = () => (db().characters as CharShape[] | undefined)?.[0]
    const getCurrentChat = () => {
        const char = getCurrentCharacter()
        return char?.chats?.[char.chatPage ?? 0]
    }
    return { appVer: '1234.5.67', getDatabase: db, getCurrentCharacter, getCurrentChat }
})

vi.mock('src/ts/process/modules', () => ({
    getModuleAssets: () => [],
    getModuleRegexScripts: () => [],
    moduleUpdate: () => {},
}))

vi.mock('src/ts/globalApi.svelte', () => ({
    aiWatermarkingLawApplies: () => false,
    getFileSrc: async () => '',
    readImage: vi.fn(),
}))

vi.mock('src/ts/process/files/inlays', () => ({ getInlayRender: vi.fn(async () => null) }))

//#endregion

import { DBState } from 'src/ts/stores.svelte'
import { trimMarkdown } from 'src/ts/parser/parser.svelte'
import { MODULE_STUB_KEY } from 'src/ts/storage/moduleStub'
import ChatBody from './ChatBody.svelte'

interface ChatShape {
    isStreaming: boolean
    message: Array<{ role: string, data: string }>
}
interface DbShape {
    hideAllImages: boolean
    modules: unknown[]
    enabledModules: string[]
    characters: Array<{ chats: ChatShape[] }>
}

const ui = $state({ source: null as string | null })
const mounted: Array<{ target: HTMLElement, instance: Record<string, unknown> }> = []

const dbOf = () => DBState.db as unknown as DbShape
const chatOf = () => dbOf().characters[0].chats[0]

/** The current chat holds `messages` replies, so a body at idx 0 is the tail only when there is one. */
function setDb(streaming: boolean, messages = 1) {
    DBState.db = {
        translatorType: 'google',
        translator: 'ko',
        translatorInputLanguage: 'en',
        aiModel: 'gpt',
        autoTranslate: false,
        autoTranslateCachedOnly: false,
        translateBeforeHTMLFormatting: false,
        legacyTranslation: false,
        showTranslationLoading: false,
        newImageHandlingBeta: false,
        hideAllImages: false,
        characters: [{
            chaId: 'a', type: 'character', chatPage: 0, modules: [], customscript: [],
            chats: [{
                id: 'cA', modules: [],
                message: Array.from({ length: messages }, () => ({ role: 'char', data: 'x' })),
                isStreaming: streaming,
            }],
        }],
        modules: [],
        enabledModules: [],
        moduleIntergration: '',
        personas: [],
    } as never
}

function mountBody(initial = 'INIT', idx = 0) {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const props = {
        character: 'char',
        idx,
        get msgDisplay() { return ui.source ?? initial },
        role: 'char',
        translated: false,
        translating: false,
        retranslate: false,
        renderRevision: 0,
        modelShortName: '',
    }
    const instance = mount(ChatBody, { target, props: props as never }) as Record<string, unknown>
    flushSync()
    const row = { target, instance }
    mounted.push(row)
    return { target, unmountBody: () => unmount(instance) }
}

/** Moves the fake clock, then lets the microtasks and Svelte's queues run. Svelte's `tick()` is not used: with async mode it leaves a pending 0 ms timer. */
async function advance(ms: number) {
    await vi.advanceTimersByTimeAsync(ms)
    flushSync()
    for (let turn = 0; turn < 3; turn++) {
        await Promise.resolve()
    }
    flushSync()
}

const settle = () => advance(0)

/** Answers the latest parse and lets only microtasks and Svelte's queue run: a timer, even a 0 ms one, does not fire. */
async function answerWithoutTimers(text: string) {
    h.parses[h.parses.length - 1].resolve(text)
    for (let turn = 0; turn < 6; turn++) {
        await Promise.resolve()
        flushSync()
    }
}

const chunkHtml = (n: number | string) => `<p>CHUNK-${n}</p><img src=y onerror=alert(${typeof n === 'number' ? n : 0})><script>${n}</script>`

async function answerLatest(text: string) {
    h.parses[h.parses.length - 1].resolve(text)
    await settle()
}

/** A new source whose parse the row answers with `chunkHtml(n)`. */
async function chunk(n: number) {
    ui.source = `src-${n}`
    await settle()
    await answerLatest(chunkHtml(n))
}

/** Marker sanitizes only: calls of the real `trimMarkdown` whose input carries a chunk. */
function markerCount() {
    return vi.mocked(trimMarkdown).mock.calls.filter((call) => typeof call[0] === 'string' && call[0].includes('CHUNK-')).length
}

function expectSanitized(target: HTMLElement, text: string) {
    expect(target.textContent).toContain(text)
    expect(target.querySelector('script')).toBeNull()
    expect(target.querySelector('[onerror]')).toBeNull()
    expect(target.innerHTML).not.toContain('onerror')
}

let t0 = 0
const elapsed = () => performance.now() - t0
/** Moves the fake clock to `offset` ms after t0. */
const to = (offset: number) => advance(Math.max(0, offset - elapsed()))

/** The first chunk is the leading edge at t0: the mount's own 10 ms timer is spent before it. */
async function startStream(initial = 'INIT') {
    const body = mountBody(initial)
    await settle()
    await advance(20)
    t0 = performance.now()
    await chunk(1)
    return body
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] })
    h.parses.length = 0
    ui.source = null
    clearChatBodyRenderCache()
    vi.mocked(trimMarkdown).mockClear()
    vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(async () => {
    for (const row of mounted.splice(0)) {
        await unmount(row.instance).catch(() => {})
        row.target.remove()
    }
    document.body.replaceChildren()
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('a streaming tail sanitizes at a lower cadence', () => {
    test('R1: five chunks inside one window sanitize once at the leading edge and once at the trailing refresh', async () => {
        setDb(true)
        const body = await startStream()
        expect(markerCount()).toBe(1)
        for (let n = 2; n <= 5; n++) {
            await to(10 * (n - 1))
            await chunk(n)
        }
        expect(markerCount()).toBe(1)
        expectSanitized(body.target, 'CHUNK-1')
        await advance(125)
        expect(markerCount()).toBe(2)
        expectSanitized(body.target, 'CHUNK-5')
    })

    test('R1b: a steady stream keeps one sanitize per interval across windows', async () => {
        setDb(true)
        const body = await startStream()
        for (let n = 2; n <= 27; n++) {
            if (n === 26) {
                await to(250)
                expect(markerCount()).toBe(3)
                expect(body.target.textContent).toContain('CHUNK-25')
                expectSanitized(body.target, 'CHUNK-25')
            } else {
                await to(10 * (n - 1))
            }
            await chunk(n)
            if (n === 13) {
                await to(124)
                expect(markerCount()).toBe(1)
                expectSanitized(body.target, 'CHUNK-1')
            }
            if (n === 14) {
                expect(markerCount()).toBe(2)
            }
            if (n === 25) {
                await to(249)
                expect(markerCount()).toBe(2)
                expectSanitized(body.target, 'CHUNK-13')
            }
        }
        await advance(125)
        expect(markerCount()).toBe(4)
        expectSanitized(body.target, 'CHUNK-27')
        expect(vi.getTimerCount()).toBe(0)
    })

    test('R2: a paused stream shows its held string, sanitized, until the interval ends and then the latest', async () => {
        setDb(true)
        const body = await startStream()
        await to(20)
        await chunk(2)
        await to(124)
        expectSanitized(body.target, 'CHUNK-1')
        expect(body.target.textContent).not.toContain('CHUNK-2')
        await to(125)
        expectSanitized(body.target, 'CHUNK-2')
    })
})

describe('what is not throttled', () => {
    test('G-L1: the first html of a streaming tail shows at once', async () => {
        setDb(true)
        const body = mountBody()
        await settle()
        await answerLatest(chunkHtml(1))
        expectSanitized(body.target, 'CHUNK-1')
    })

    test('G-L2: a commit at least one interval after the last release shows at once', async () => {
        setDb(true)
        const body = await startStream()
        await advance(300)
        ui.source = 'src-2'
        await settle()
        await answerWithoutTimers(chunkHtml(2))
        expectSanitized(body.target, 'CHUNK-2')
        expect(vi.getTimerCount()).toBe(0)
    })

    test('G-L3: the first commit after a pre-stream render shows at once', async () => {
        setDb(false)
        const body = mountBody('P0')
        await settle()
        await answerLatest(chunkHtml(0))
        expectSanitized(body.target, 'CHUNK-0')
        chatOf().isStreaming = true
        ui.source = 'a'
        await settle()
        ui.source = 'b'
        await settle()
        await answerLatest(chunkHtml(3))
        expectSanitized(body.target, 'CHUNK-3')
    })

    test('G-N1: a non-streaming body shows each commit at once and sanitizes once per commit', async () => {
        setDb(false)
        const body = mountBody()
        await settle()
        await advance(20)
        await answerLatest(chunkHtml(1))
        await advance(10)
        await chunk(2)
        expectSanitized(body.target, 'CHUNK-2')
        expect(markerCount()).toBe(2)
    })

    test('G-N2: the non-last body of a streaming chat shows each commit at once', async () => {
        setDb(true, 2)
        const body = mountBody('INIT', 0)
        await settle()
        await advance(20)
        await answerLatest(chunkHtml(1))
        await advance(10)
        await chunk(2)
        expectSanitized(body.target, 'CHUNK-2')
        expect(markerCount()).toBe(2)
    })

    test('G-P1: a cache seed shows at once and a later commit lands within the interval', async () => {
        setDb(true)
        const first = mountBody('SEED')
        await settle()
        await answerLatest(chunkHtml(1))
        await first.unmountBody()

        const second = mountBody('SEED')
        await settle()
        expectSanitized(second.target, 'CHUNK-1')
        await advance(20)
        await chunk(2)
        await advance(125)
        expectSanitized(second.target, 'CHUNK-2')
    })
})

describe('module waits and holds', () => {
    const stub = { id: 'm1', name: 'm1', description: '', [MODULE_STUB_KEY]: 1 }

    test('G-B1: after a gated run the next html shows at once', async () => {
        setDb(true)
        const body = mountBody('X')
        await settle()
        await advance(20)
        t0 = performance.now()
        await answerLatest('<p>P:X</p>')
        expect(body.target.innerHTML).toContain('P:X')

        // One synchronous block, so the first gated run is already the changed source and cannot show the cached P:X.
        dbOf().modules.push(stub)
        dbOf().enabledModules.push('m1')
        ui.source = 'Y'
        await settle()
        expect(body.target.querySelectorAll('[role="status"]').length).toBe(1)
        expect(body.target.innerHTML).not.toContain('P:X')

        dbOf().modules.splice(0)
        dbOf().enabledModules.splice(0)
        await settle()
        await answerLatest('<p>P:Y</p>')
        expect(body.target.innerHTML).toContain('P:Y')
        expect(body.target.innerHTML).not.toContain('P:X')
        expect(body.target.querySelectorAll('[role="status"]').length).toBe(0)
        expect(elapsed()).toBeLessThan(125)
    })

    test('G-B2: a gate that opens over a held source ends with that source shown and no timer pending', async () => {
        setDb(true)
        const body = await startStream()
        await advance(20)
        await chunk(2)
        expect(body.target.textContent).toMatch(/CHUNK-[12]/)

        dbOf().modules.push(stub)
        dbOf().enabledModules.push('m1')
        await settle()
        dbOf().modules.splice(0)
        dbOf().enabledModules.splice(0)
        await settle()
        await answerLatest(chunkHtml(2))
        expect(elapsed()).toBeLessThan(125)
        expectSanitized(body.target, 'CHUNK-2')
        expect(vi.getTimerCount()).toBe(0)
    })

    test('G-H1: a held string that is overtaken by the released one leaves no timer', async () => {
        setDb(true)
        const body = await startStream()
        await advance(20)
        await chunk(2)
        ui.source = 'src-1'
        await settle()
        await answerLatest(chunkHtml(1))
        expect(vi.getTimerCount()).toBe(0)
        expectSanitized(body.target, 'CHUNK-1')
        expect(body.target.textContent).not.toContain('CHUNK-2')
    })
})

describe('the end of a stream', () => {
    test('G-I3a: a held string lands within the interval after the stream ends', async () => {
        setDb(true)
        const body = await startStream()
        await advance(20)
        await chunk(2)
        chatOf().isStreaming = false
        await advance(125)
        expectSanitized(body.target, 'CHUNK-2')
    })

    test('G-I3b: the next run after the stream ends shows at once', async () => {
        setDb(true)
        const body = await startStream()
        await advance(20)
        await chunk(2)
        chatOf().isStreaming = false
        await advance(125)
        await advance(10)
        await chunk(3)
        expectSanitized(body.target, 'CHUNK-3')
    })

    test('G-I3c: a fresh body of the final text renders what the streamed body rendered', async () => {
        setDb(true)
        const streamed = await startStream()
        await advance(20)
        await chunk(2)
        await advance(200)
        const streamedHtml = streamed.target.innerHTML
        await streamed.unmountBody()
        streamed.target.remove()

        clearChatBodyRenderCache()
        ui.source = null
        chatOf().isStreaming = false
        const fresh = mountBody('FINAL')
        await settle()
        await answerLatest(chunkHtml(2))
        expect(fresh.target.innerHTML).toBe(streamedHtml)
    })
})

describe('flags and teardown', () => {
    test('G-F1: hideAllImages re-sanitizes a streaming body within one interval', async () => {
        setDb(true)
        const body = mountBody()
        await settle()
        await advance(20)
        await answerLatest('<p>CHUNK-1</p><img src="x.png">')
        expect(body.target.querySelector('img')?.getAttribute('src')).toBe('x.png')

        dbOf().hideAllImages = true
        await advance(125)
        expect(body.target.querySelector('img')?.getAttribute('src')?.startsWith('data:image/svg+xml,')).toBe(true)
        dbOf().hideAllImages = false
        await advance(125)
        expect(body.target.querySelector('img')?.getAttribute('src')).toBe('x.png')
    })

    test('G-D1: no timer and no sanitize remain after the body is destroyed', async () => {
        setDb(true)
        const body = await startStream()
        await advance(20)
        await chunk(2)
        await body.unmountBody()
        expect(vi.getTimerCount()).toBe(0)
        const before = markerCount()
        await advance(500)
        expect(markerCount()).toBe(before)
    })
})
