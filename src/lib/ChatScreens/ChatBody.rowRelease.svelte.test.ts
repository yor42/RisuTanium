// @vitest-environment jsdom

/**
 * Mounts the real `ChatBody.svelte` with the real `rowRelease`. Inside the opening batch a settled surface row whose
 * `opensFirst` says no keeps its display write until the drain; a streaming tail and a body outside the surface write at
 * once. The parser is a held double the test answers, and `trimMarkdown` is an identity: these rows prove when the write
 * happens, not what the sanitizer does.
 *
 * Labels: N = new-rule guard (imports the new module, so it cannot run on the base), G = guard (passes before and after).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { clearChatBodyRenderCache } from './chatBodyRenderCache'

//#region module mocks

interface Held {
    args: unknown[]
    resolve: (value: string) => void
}

const h = vi.hoisted(() => ({ parses: [] as Held[] }))

vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const state = $state({ db: {} as Record<string, unknown> })
    return {
        DBState: state,
        selectedCharID: writable(0),
        ReloadGUIPointer: writable(0),
        ReloadChatPointer: writable({} as Record<number, number>),
    }
})

vi.mock('src/ts/parser/parser.svelte', () => ({
    applyMarkdownToNode: () => {},
    risuChatParser: (data: string) => data,
    ParseMarkdown: vi.fn((...args: unknown[]) => new Promise<string>((resolve) => { h.parses.push({ args, resolve }) })),
    addMetadataToElement: (html: string) => html,
    postTranslationParse: (html: string) => html,
    trimMarkdown: (html: string) => html,
    getDistance: () => 0,
}))

vi.mock('src/ts/translator/translator', () => ({
    getLLMCache: async () => null,
    waitForTranslatorModules: async () => {},
    translateHTML: vi.fn(async (text: string) => text),
}))

vi.mock('src/ts/alert', () => ({
    alertError: vi.fn(),
    alertWait: vi.fn(),
}))

vi.mock('src/ts/util', () => ({
    checkPersonaBinded: vi.fn(() => false),
    sleep: vi.fn(async () => {}),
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
    return { getDatabase: db, getCurrentCharacter, getCurrentChat }
})

vi.mock('src/ts/process/modules', () => ({
    getModuleAssets: () => [],
    getModuleRegexScripts: () => [],
    moduleUpdate: () => {},
}))
vi.mock('src/ts/globalApi.svelte', () => ({ getFileSrc: async () => 'blob:x' }))

//#endregion

import { DBState } from 'src/ts/stores.svelte'
import ChatBody from './ChatBody.svelte'
import { chatSurface } from './chatSurface.svelte'
import { rowRelease } from 'src/ts/chatShell/rowRelease'

const ui = $state({ source: 'FIRST' })
const mounted: Array<{ target: HTMLElement, instance: Record<string, unknown> }> = []

function setDb(streaming: boolean) {
    DBState.db = {
        translatorType: 'google', translator: 'ko', translatorInputLanguage: 'en', aiModel: 'gpt',
        autoTranslate: false, autoTranslateCachedOnly: false, translateBeforeHTMLFormatting: false, legacyTranslation: false,
        showTranslationLoading: false, newImageHandlingBeta: false,
        characters: [{
            chaId: 'a', type: 'character', chatPage: 0, modules: [], customscript: [],
            additionalAssets: [], prebuiltAssetStyle: '',
            chats: [{ id: 'cA', modules: [], isStreaming: streaming, message: [{ role: 'char', data: 'x' }] }],
        }],
        modules: [], enabledModules: [], moduleIntergration: '', personas: [],
    } as never
}

function mountBody(extra: Record<string, unknown>) {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const props = { character: 'char', idx: 0, get msgDisplay() { return ui.source }, role: 'char', bodyRoot: target, modelShortName: '', ...extra }
    const instance = mount(ChatBody, { target, props: props as never }) as Record<string, unknown>
    flushSync()
    mounted.push({ target, instance })
    return target
}

async function microtasks(): Promise<void> {
    for (let i = 0; i < 50; i++) await Promise.resolve()
    flushSync()
}
async function nextTask(): Promise<void> {
    await new Promise<void>((resolve) => setTimeout(resolve, 20))
    flushSync()
}

beforeEach(() => {
    h.parses.length = 0
    ui.source = 'FIRST'
    clearChatBodyRenderCache()
    vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(async () => {
    for (const row of mounted.splice(0)) {
        await unmount(row.instance).catch(() => {})
        row.target.remove()
    }
    document.body.replaceChildren()
    rowRelease.reset()
    vi.restoreAllMocks()
})

describe('ChatBody display write inside the opening batch', () => {
    // N: the harness proves a settled surface row is really held, so the two rows below are not passing for another reason.
    test('a settled surface row that does not open first shows its text only after the batch closes', async () => {
        setDb(false)
        rowRelease.arm()
        const target = mountBody({ surfaceEpoch: chatSurface.rebuildEpoch, opensFirst: () => false })
        h.parses[0].resolve('HELLO')
        await microtasks()
        expect(target.textContent).not.toContain('HELLO')
        expect(rowRelease.size()).toBe(1)

        await nextTask()
        expect(target.textContent).toContain('HELLO')
        expect(rowRelease.size()).toBe(0)
    })

    // N: C5. A streaming tail is never queued.
    test('a streaming tail writes at once inside the batch', async () => {
        setDb(true)
        rowRelease.arm()
        const target = mountBody({ surfaceEpoch: chatSurface.rebuildEpoch, opensFirst: () => false })
        h.parses[0].resolve('HELLO')
        await microtasks()

        expect(target.textContent).toContain('HELLO')
        expect(rowRelease.size()).toBe(0)
    })

    // N: C6. A body outside the chat surface is never queued.
    test('a body outside the surface writes at once inside the batch', async () => {
        setDb(false)
        rowRelease.arm()
        const target = mountBody({ opensFirst: () => false })
        h.parses[0].resolve('HELLO')
        await microtasks()

        expect(target.textContent).toContain('HELLO')
        expect(rowRelease.size()).toBe(0)
    })

    // N: onDestroy cancel. A destroyed row leaves the queue at once.
    test('a held write is dropped when its row is destroyed', async () => {
        setDb(false)
        rowRelease.arm()
        const target = mountBody({ surfaceEpoch: chatSurface.rebuildEpoch, opensFirst: () => false })
        h.parses[0].resolve('HELLO')
        await microtasks()
        expect(rowRelease.size()).toBe(1)

        const row = mounted.pop()!
        await unmount(row.instance)
        expect(rowRelease.size()).toBe(0)
        row.target.remove()
        expect(target.isConnected).toBe(false)
    })

    // N: E1. A direct write cancels the held write of an earlier run, so a stale release can never follow it.
    test('a direct write cancels the held write of the earlier run of the row', async () => {
        setDb(false)
        rowRelease.arm()
        mountBody({ surfaceEpoch: chatSurface.rebuildEpoch, opensFirst: () => false })
        h.parses[0].resolve('HELLO')
        await microtasks()
        expect(rowRelease.size()).toBe(1)

        ;(DBState.db as unknown as { characters: { chats: { isStreaming: boolean }[] }[] }).characters[0].chats[0].isStreaming = true
        ui.source = 'SECOND'
        flushSync()
        h.parses[1].resolve('WORLD')
        await microtasks()

        expect(rowRelease.size()).toBe(0)
    })
})
