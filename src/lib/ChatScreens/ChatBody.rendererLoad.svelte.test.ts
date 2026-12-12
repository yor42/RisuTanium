// @vitest-environment jsdom

/**
 * Mounts the real `ChatBody.svelte` with the real `ParseMarkdown` and the real `trimMarkdown` (DOMPurify under jsdom)
 * against a renderer chunk that is held or that fails. Only the script pass (counted), the alert module and the stores
 * around the parser are doubles.
 *
 * Labels: G = guard for the load contract (mutants are the evidence).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { clearChatBodyRenderCache, record } from './chatBodyRenderCache'

//#region module mocks

const h = vi.hoisted(() => ({
    passes: [] as string[],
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

vi.mock('./chatBodyRenderCache', async (importOriginal) => {
    const actual = await importOriginal<typeof import('./chatBodyRenderCache')>()
    return { ...actual, record: vi.fn(actual.record) }
})

vi.mock('src/ts/process/scripts', () => ({
    processScriptFull: vi.fn(async (_char: unknown, data: string, mode: string) => {
        h.passes.push(mode)
        return { data, emoChanged: false }
    }),
    resetScriptCache: vi.fn(),
}))

vi.mock('src/ts/translator/translator', () => ({
    getLLMCache: async () => null,
    waitForTranslatorModules: async () => {},
    translateHTML: vi.fn(() => new Promise<string>(() => {})),
}))

vi.mock('src/ts/alert', () => ({
    alertError: vi.fn(),
    alertWait: vi.fn(),
    alertConfirm: vi.fn(async () => false),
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

vi.mock('src/ts/process/modules', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/modules')>()),
    getModuleAssets: () => [],
    getModuleRegexScripts: () => [],
    getModuleLorebooks: () => [],
    getModules: () => [],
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
import { alertConfirm, alertError } from 'src/ts/alert'
import { setRendererLoaderForTests, type RendererModule } from 'src/ts/parser/rendererChunk.svelte'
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

const character = { type: 'character', chaId: 'a', additionalAssets: [], emotionImages: [] }

function mountBody(msgDisplay: string) {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const props = {
        character,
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
    return target
}

async function sample(target: HTMLElement): Promise<string> {
    for (let round = 0; round < 3; round++) {
        flushSync()
        await tick()
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
    flushSync()
    return target.innerHTML
}

function heldLoader() {
    let release!: () => void
    const opened = new Promise<void>((resolve) => { release = resolve })
    const loader = vi.fn(async (): Promise<RendererModule> => {
        await opened
        return await import('src/ts/parser/parserRender')
    })
    return { loader, release }
}

const editdisplayPasses = () => h.passes.filter((mode) => mode === 'editdisplay').length

beforeEach(() => {
    h.passes.length = 0
    clearChatBodyRenderCache()
    vi.mocked(alertConfirm).mockClear()
    vi.mocked(alertError).mockClear()
    vi.mocked(record).mockClear()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    setDb()
})

afterEach(async () => {
    for (const row of mounted.splice(0)) {
        await unmount(row.instance).catch(() => {})
        row.target.remove()
    }
    document.body.replaceChildren()
    setRendererLoaderForTests(null)
    vi.restoreAllMocks()
})

const TEXT = '**bold** <style>.a{color:red}</style>'

describe('a chat row while the renderer chunk loads', () => {
    test('G T7a: a cold row shows no raw or partial markup until the chunk is there, then the full render, with one script pass', async () => {
        const held = heldLoader()
        setRendererLoaderForTests(held.loader)
        const target = mountBody(TEXT)
        const before = await sample(target)
        for (const leak of ['**bold**', '<risu-style', '<strong>', '<style']) {
            expect(before).not.toContain(leak)
        }
        expect(editdisplayPasses()).toBe(1)

        held.release()
        await vi.waitFor(async () => {
            expect(await sample(target)).toContain('<strong>bold</strong>')
        })
        expect(target.innerHTML).toContain('.chattext .x-risu-a')
        expect(editdisplayPasses()).toBe(1)
    })

    test('G T7b: a failed chunk reports once, leaves the row empty without a cached result, and a later row runs no script pass or import', async () => {
        const loader = vi.fn(async (): Promise<RendererModule> => { throw new Error('chunk 404') })
        setRendererLoaderForTests(loader)
        const first = mountBody(TEXT)
        await vi.waitFor(() => expect(alertConfirm).toHaveBeenCalledTimes(1))
        const html = await sample(first)
        expect(html).not.toContain('bold')
        expect(html).not.toContain('<style')
        expect(first.textContent?.trim()).toBe('')
        expect(alertError).not.toHaveBeenCalled()
        expect(vi.mocked(record).mock.calls.some(([, value]) => typeof value === 'string')).toBe(false)
        const passes = editdisplayPasses()
        expect(passes).toBe(1)

        const second = mountBody('**second** row')
        const secondHtml = await sample(second)
        expect(secondHtml).not.toContain('second')
        expect(editdisplayPasses()).toBe(passes)
        expect(loader).toHaveBeenCalledTimes(1)
        expect(alertConfirm).toHaveBeenCalledTimes(1)
        expect(alertError).not.toHaveBeenCalled()
    })
})