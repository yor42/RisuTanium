// @vitest-environment jsdom

/**
 * Mounts the real `ChatBody.svelte` with the real `trimMarkdown` (DOMPurify under jsdom). Only `ParseMarkdown` is a held
 * double. A body that shows an already sanitized string reuses it, and still re-sanitizes when `hideAllImages` flips.
 * This file imports nothing from the memo module, so it runs on a base without the memo.
 *
 * Labels: R = regression reproducer (red on the base), G = guard (passes before and after).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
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
import { trimPurifiersForTests } from 'src/ts/parser/parser.svelte'
import ChatBody from './ChatBody.svelte'

const mounted: Array<{ target: HTMLElement, instance: Record<string, unknown> }> = []

function setDb() {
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
            chats: [{ id: 'cA', modules: [], message: [], isStreaming: false }],
        }],
        modules: [],
        enabledModules: [],
        moduleIntergration: '',
        personas: [],
    } as never
}

function mountBody(msgDisplay: string) {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const props = {
        character: 'char',
        idx: 0,
        msgDisplay,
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
    return { target, unmountBody: () => unmount(instance) }
}

async function sample(target: HTMLElement): Promise<string> {
    flushSync()
    await tick()
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    flushSync()
    await tick()
    return target.innerHTML
}

async function answerParse(index: number, text: string) {
    h.parses[index].resolve(text)
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    flushSync()
}

beforeEach(() => {
    h.parses.length = 0
    clearChatBodyRenderCache()
    vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(async () => {
    for (const row of mounted.splice(0)) {
        await unmount(row.instance).catch(() => {})
        row.target.remove()
    }
    document.body.replaceChildren()
    vi.restoreAllMocks()
})

const setHideAll = (value: boolean) => { (DBState.db as unknown as { hideAllImages: boolean }).hideAllImages = value }

describe('a body shows a string that was already sanitized', () => {
    test('R T5: a remounted body with the same resolved string sanitizes it once in total', async () => {
        setDb()
        const text = '<p>T5-unique</p>'
        const { html } = trimPurifiersForTests()
        const spy = vi.spyOn(html, 'sanitize')
        const first = mountBody('FIRST-T5')
        await answerParse(0, text)
        const shown = await sample(first.target)
        expect(shown).toContain('T5-unique')
        await first.unmountBody()

        const second = mountBody('FIRST-T5')
        expect(await sample(second.target)).toBe(shown)
        expect(spy.mock.calls.filter((call) => call[0] === text)).toHaveLength(1)
    })

    test('G T10: a body whose first sanitize reused a result still re-sanitizes when hideAllImages flips', async () => {
        setDb()
        const text = '<img src="x10.png">'
        const a = mountBody('A-T10')
        await answerParse(0, text)
        await sample(a.target)
        const b = mountBody('B-T10')
        await answerParse(1, text)
        await sample(b.target)
        expect(b.target.querySelector('img')?.getAttribute('src')).toBe('x10.png')

        setHideAll(true)
        await sample(b.target)
        expect(b.target.querySelector('img')?.getAttribute('src')?.startsWith('data:image/svg+xml,')).toBe(true)
        expect(b.target.querySelector('img')?.hasAttribute('data-risu-hidden-image')).toBe(true)

        setHideAll(false)
        await sample(b.target)
        expect(b.target.querySelector('img')?.getAttribute('src')).toBe('x10.png')
    })

    test('G T10b: a body with hidden images re-sanitizes when the color scheme changes', async () => {
        setDb()
        const setScheme = (darkbg: string) => { (DBState.db as unknown as { colorScheme: { darkbg: string } }).colorScheme = { darkbg } }
        setHideAll(true)
        setScheme('#111111')
        const a = mountBody('A-T10b')
        await answerParse(0, '<img src="x10b.png">')
        await sample(a.target)
        expect(decodeURIComponent(a.target.querySelector('img')?.getAttribute('src') ?? '')).toContain('#111111')

        setScheme('#222222')
        await sample(a.target)
        const src = decodeURIComponent(a.target.querySelector('img')?.getAttribute('src') ?? '')
        expect(src).toContain('#222222')
        expect(src).not.toContain('#111111')
    })
})
