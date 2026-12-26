// @vitest-environment jsdom

/**
 * A chat does not count as opened while the card background has no result. The real `BackgroundDom.svelte` and the
 * production recorder of `startLastCharacterRestore`, which remembers a chat once it has opened; the message list
 * is an empty element (a chat with only comment rows has no body that waits). The parser is a held double: these
 * rows assert when the chat counts as opened, not sanitizer output.
 *
 * Labels: R = regression reproducer (the base remembers the chat while the background still waits), G = guard.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    pending: false,
    parses: [] as Array<{ resolve: (html: string) => void, reject: (error: Error) => void }>,
}))

vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    const DBState = $state({ db: {} as Record<string, unknown> })
    const selIdState = $state({ selId: -1 })
    return {
        DBState,
        selIdState,
        selectedCharID: writable(-1),
        ReloadGUIPointer: writable(0),
        moduleBackgroundEmbedding: writable(''),
    }
})
vi.mock('src/ts/parser/parser.svelte', () => ({
    risuChatParser: vi.fn((text: string) => text),
    ParseMarkdown: vi.fn(() => new Promise<string>((resolve, reject) => { h.parses.push({ resolve, reject }) })),
}))
vi.mock('src/ts/storage/database.svelte', async () => {
    const stores = await import('src/ts/stores.svelte')
    const db = () => (stores.DBState as unknown as { db: { characters: Array<{ chats: unknown[] }> } }).db
    return {
        getDatabase: () => db(),
        getCurrentCharacter: () => db().characters[0],
        getCurrentChat: () => db().characters[0]?.chats[0],
    }
})
vi.mock('src/ts/process/moduleEnsure', async () => {
    const { writable } = await import('svelte/store')
    return { moduleRunVersion: writable(0), selectedModulesPending: () => h.pending }
})
vi.mock('src/ts/storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('src/ts/characters', () => ({ changeCharGeneration: () => 0, supersedeChangeChar: vi.fn() }))
vi.mock('src/ts/characterPick', () => ({ changeCharOrAlert: vi.fn() }))
vi.mock('src/lib/Utility/utilityGate', async () => ({ utilityOpen: (await import('svelte/store')).writable(false) }))
vi.mock('src/lib/UI/Home/homeView.svelte', () => ({ homeView: { libraryEngaged: false } }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/process/memory/busyActions', () => ({ busyKinds: () => [] }))
vi.mock('src/ts/alertPrompts', () => ({ noticeShowing: () => false }))
vi.mock('src/ts/alertTask.svelte', () => ({ taskShown: () => false }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn() }))
vi.mock('src/ts/util', () => ({ checkPersonaBinded: vi.fn(() => false) }))

import BackgroundDom from 'src/lib/ChatScreens/BackgroundDom.svelte'
import { clearChatBodyRenderCache } from 'src/lib/ChatScreens/chatBodyRenderCache'
import { DBState, moduleBackgroundEmbedding, selIdState, selectedCharID } from 'src/ts/stores.svelte'
import { moduleRunVersion } from 'src/ts/process/moduleEnsure'
import { startLastCharacterRestore } from 'src/ts/lastCharacterRestore'
import { LAST_CHARACTER_KEY } from 'src/ts/lastCharacterMemory'

const select = selectedCharID as unknown as ReturnType<typeof writable<number>>
const version = moduleRunVersion as unknown as ReturnType<typeof writable<number>>
const embedding = moduleBackgroundEmbedding as unknown as ReturnType<typeof writable<string>>

const remembered = (): string | null => {
    const stored = localStorage.getItem(LAST_CHARACTER_KEY)
    return stored ? (JSON.parse(stored) as { chaId: string }).chaId : null
}

/** Long enough for two of the recorder's checks. */
const checks = async (): Promise<void> => {
    flushSync()
    await vi.advanceTimersByTimeAsync(1100)
    flushSync()
}

let instance: ReturnType<typeof mount> | undefined
let target: HTMLElement | undefined

/** Selects the one character, with the message list in the document and the background mounted. */
function open(backgroundHTML: string | undefined): void {
    DBState.db = {
        characters: [{ chaId: 'A', type: 'character', chatPage: 0, backgroundHTML, chats: [{ id: 'A-1', message: [{ role: 'user', data: 'c', isComment: true }] }] }],
    } as never
    const list = document.createElement('div')
    list.setAttribute('data-part', 'chat-messages')
    document.body.appendChild(list)
    selIdState.selId = 0
    select.set(0)
    target = document.createElement('div')
    document.body.appendChild(target)
    instance = mount(BackgroundDom, { target })
    flushSync()
}

function modulesLoaded(embedded = ''): void {
    h.pending = false
    embedding.set(embedded)
    version.update((value) => value + 1)
    flushSync()
}

beforeAll(async () => {
    await startLastCharacterRestore(undefined, { launchClaimed: true })
})

beforeEach(() => {
    vi.useFakeTimers()
    h.pending = false
    h.parses.length = 0
    embedding.set('')
    localStorage.clear()
    clearChatBodyRenderCache()
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(async () => {
    select.set(-1)
    selIdState.selId = -1
    if (instance) {
        await unmount(instance).catch(() => {})
    }
    instance = undefined
    document.body.replaceChildren()
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('R T9: the background parse holds the chat back', () => {
    test.each([
        ['resolved', () => h.parses[0].resolve('<div></div>')],
        ['rejected', () => h.parses[0].reject(new Error('parse'))],
        ['torn down', () => { void unmount(instance!); instance = undefined }],
    ])('opened once the parse is %s', async (_name, end) => {
        open('CARD')
        await checks()
        expect(h.parses).toHaveLength(1)
        expect(remembered()).toBeNull()

        end()
        await checks()
        expect(remembered()).toBe('A')
    })

    test('a character background waits while the modules load', async () => {
        h.pending = true
        open('CARD')
        await checks()
        expect(remembered()).toBeNull()

        modulesLoaded()
        await checks()
        expect(remembered()).toBeNull()

        h.parses[0].resolve('<div></div>')
        await checks()
        expect(remembered()).toBe('A')
    })

    test('a background that only a module brings waits while the modules load', async () => {
        h.pending = true
        open(undefined)
        await checks()
        expect(remembered()).toBeNull()

        modulesLoaded('EMBED')
        await checks()
        expect(remembered()).toBeNull()

        h.parses[0].resolve('<div></div>')
        await checks()
        expect(remembered()).toBe('A')
    })
})

describe('G: nothing to parse', () => {
    test('a chat without any background is opened at once', async () => {
        open(undefined)
        await checks()
        expect(h.parses).toHaveLength(0)
        expect(remembered()).toBe('A')
    })
})
