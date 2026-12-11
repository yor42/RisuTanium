// @vitest-environment jsdom

/**
 * Mounts the real `ChatBody.svelte` with the real `trimMarkdown` (DOMPurify under jsdom) on fake timers. Only
 * `ParseMarkdown` is a held double. A streaming tail releases a new string on every step, so it must never store into
 * the sanitize memo, while a settled row does.
 *
 * Labels: G = guard for a new invariant (it reads the memo counters, which do not exist on the base).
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
import { clearSanitizeMemo, sanitizeMemoStatsForTests } from 'src/ts/parser/sanitizeMemo'
import ChatBody from './ChatBody.svelte'

const ui = $state({ source: null as string | null })
const mounted: Array<{ target: HTMLElement, instance: Record<string, unknown> }> = []

function setDb(streaming: boolean) {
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
            chats: [{ id: 'cA', modules: [], message: [{ role: 'char', data: 'x' }], isStreaming: streaming }],
        }],
        modules: [],
        enabledModules: [],
        moduleIntergration: '',
        personas: [],
    } as never
}

function mountBody(initial = 'INIT') {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const props = {
        character: 'char',
        idx: 0,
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
    mounted.push({ target, instance })
    return { target }
}

/** Moves the fake clock, then lets the microtasks and Svelte's queues run. */
async function advance(ms: number) {
    await vi.advanceTimersByTimeAsync(ms)
    flushSync()
    for (let turn = 0; turn < 3; turn++) {
        await Promise.resolve()
    }
    flushSync()
}

/** A new source whose parse the row answers with `html`, then a long wait so the cadence lets the sanitize run. */
async function release(n: number, html: string) {
    ui.source = `src-${n}`
    await advance(0)
    h.parses[h.parses.length - 1].resolve(html)
    await advance(300)
}

const markerCalls = () => vi.mocked(trimMarkdown).mock.calls.filter((call) => typeof call[0] === 'string' && call[0].includes('MARK-'))

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] })
    h.parses.length = 0
    ui.source = null
    clearChatBodyRenderCache()
    clearSanitizeMemo()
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

describe('the sanitize memo and the streaming tail', () => {
    test('G T11: a streaming tail releasing three distinct strings stores nothing', async () => {
        setDb(true)
        mountBody()
        await advance(20)
        const before = sanitizeMemoStatsForTests().stores
        for (const n of [1, 2, 3]) {
            await release(n, `<p>MARK-${n}</p>`)
        }
        expect(markerCalls().length).toBeGreaterThanOrEqual(3)
        for (const call of markerCalls()) {
            expect(call[1]?.memo).toBe(false)
        }
        expect(sanitizeMemoStatsForTests().stores).toBe(before)
    })

    test('G T11 control: a settled row stores its released strings', async () => {
        setDb(false)
        mountBody()
        await advance(20)
        const before = sanitizeMemoStatsForTests().stores
        for (const n of [1, 2, 3]) {
            await release(n, `<p>MARK-${n}</p>`)
        }
        expect(markerCalls().length).toBeGreaterThanOrEqual(3)
        for (const call of markerCalls()) {
            expect(call[1]?.memo).toBe(true)
        }
        expect(sanitizeMemoStatsForTests().stores).toBeGreaterThanOrEqual(before + 3)
    })
})
