// @vitest-environment happy-dom

/**
 * After an import of one of the app's own chat files the first imported chat is the open one: the real
 * `importChat` over files from the real exporters (`exportAllChats`, `exportChat`). No exporter writes version 1
 * any more, so those two files are literal fixtures shaped by what `importChat` reads.
 */
import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database, character, Chat } from './storage/database.svelte'

//#region module mocks

const h = vi.hoisted(() => ({
    db: {} as unknown as Database,
    downloads: [] as Uint8Array[],
    select: [] as string[],
}))

vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) },
}))
vi.mock(import('src/ts/platform'), () => ({ isTauri: false, isNodeServer: false }) as unknown as typeof import('src/ts/platform'))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: h,
    selectedCharID: writable(-1),
    selIdState: { selId: 0 },
    CharEmotion: writable({}),
    MobileGUIStack: writable([]),
    OpenRealmStore: writable(null),
}) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock(import('src/ts/globalApi.svelte'), () => ({
    AppendableBuffer: class {},
    changeChatTo: vi.fn((index: number) => {
        ;(h.db.characters[0] as character).chatPage = index
        return 'switched'
    }),
    checkCharOrder: vi.fn(),
    downloadFile: vi.fn(async (_name: string, data: Uint8Array) => {
        h.downloads.push(data)
        return true
    }),
    getFileSrc: vi.fn(),
    requiresFullEncoderReload: { state: false },
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock(import('src/ts/alert'), () => ({
    alertAddCharacter: vi.fn(),
    alertClear: vi.fn(),
    alertConfirm: vi.fn(async () => true),
    alertError: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(async () => h.select.shift() ?? '0'),
    alertStore: writable({ type: 'none', msg: '' }),
    alertWait: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => h.db),
    setDatabase: vi.fn(),
    presetTemplate: { name: 'test-preset' },
    saveImage: vi.fn(),
    defaultSdDataFunc: vi.fn(() => ({})),
    getCharacterByIndex: vi.fn(),
    setCharacterByIndex: vi.fn(),
    getCurrentChat: vi.fn(),
    getCurrentCharacter: vi.fn(),
}) as unknown as typeof import('src/ts/storage/database.svelte'))
vi.mock(import('src/ts/util'), () => ({
    checkNullish: vi.fn((v: unknown) => v === null || v === undefined),
    findCharacterbyId: vi.fn(() => undefined),
    findCharacterIndexbyId: vi.fn(() => -1),
    getUserName: vi.fn(() => 'User'),
    selectMultipleFile: vi.fn(),
    selectSingleFile: vi.fn(),
}) as unknown as typeof import('src/ts/util'))
vi.mock(import('src/ts/media'), () => ({ getImageType: vi.fn() }) as unknown as typeof import('src/ts/media'))
vi.mock(import('src/ts/process/inlayScreen'), () => ({ updateInlayScreen: vi.fn() }) as unknown as typeof import('src/ts/process/inlayScreen'))
vi.mock(import('src/ts/parser/parser.svelte'), () => ({
    parseMarkdownSafe: vi.fn((v: string) => v),
    sanitizeMarkdownSafe: vi.fn((v: string) => v),
    hasher: vi.fn((s: string) => s),
}) as unknown as typeof import('src/ts/parser/parser.svelte'))
vi.mock(import('src/ts/parser/rendererChunk.svelte'), () => ({ ensureRenderer: vi.fn(async () => {}) }) as unknown as typeof import('src/ts/parser/rendererChunk.svelte'))
vi.mock(import('src/ts/translator/translator'), () => ({ translateHTML: vi.fn() }) as unknown as typeof import('src/ts/translator/translator'))
vi.mock(import('src/ts/process/index.svelte'), () => ({ doingChat: writable(false) }) as unknown as typeof import('src/ts/process/index.svelte'))
vi.mock(import('src/ts/characterCards'), () => ({ importCharacter: vi.fn() }) as unknown as typeof import('src/ts/characterCards'))
vi.mock(import('src/ts/pngChunk'), () => ({ PngChunk: class {} }) as unknown as typeof import('src/ts/pngChunk'))
vi.mock(import('src/ts/process/coldstorage.svelte'), () => ({ getColdStorageItem: vi.fn() }) as unknown as typeof import('src/ts/process/coldstorage.svelte'))
vi.mock(import('src/ts/media/avatarThumb'), () => ({ getAvatarThumbSrc: vi.fn(), isThumbEligible: vi.fn(() => false) }) as unknown as typeof import('src/ts/media/avatarThumb'))
vi.mock(import('src/ts/storage/characterSaveMarks'), () => ({ markCharacterForSave: vi.fn() }) as unknown as typeof import('src/ts/storage/characterSaveMarks'))

//#endregion

import { selectSingleFile } from 'src/ts/util'
import { alertSelect } from 'src/ts/alert'
import { selectedCharID } from 'src/ts/stores.svelte'
import { exportAllChats, exportChat, importChat } from './characters'

function makeChat(id: string, name: string): Chat {
    return { id, name, message: [{ role: 'user', data: `${name} says hi` }], note: 'a note', localLore: [] } as unknown as Chat
}

function makeCharacter(chats: Chat[], chatPage = 0): character {
    return { type: 'character', name: 'Solo', chats, chatFolders: [], chatPage, chaId: 'solo' } as unknown as character
}

const owner = () => h.db.characters[0] as character
const page = () => owner().chats[owner().chatPage]

/** The bytes the real exporter writes for `chats`; `mode` is the answer of its format question. */
async function exported(mode: 'all' | 'json' | 'html', chats: Chat[]): Promise<Uint8Array> {
    h.db = { characters: [makeCharacter(chats)] } as unknown as Database
    h.downloads.length = 0
    if (mode === 'all') {
        await exportAllChats()
    } else {
        h.select = mode === 'json' ? ['0'] : ['2', '1', '0']
        await exportChat(owner().chats[0])
    }
    expect(h.downloads).toHaveLength(1)
    return h.downloads[0]
}

const literal = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value))

const files: Array<[string, string, () => Promise<Uint8Array>, string]> = [
    ['all chats, version 2', 'all.json', () => exported('all', [makeChat('s1', 'First'), makeChat('s2', 'Second')]), 'First'],
    ['one chat, version 2', 'one.json', () => exported('json', [makeChat('s1', 'First')]), 'First'],
    ['all chats, version 1', 'v1all.json', async () => literal({ type: 'risuAllChats', ver: 1, data: [makeChat('s1', 'First'), makeChat('s2', 'Second')] }), 'First'],
    ['one chat, version 1', 'v1.json', async () => literal({ type: 'risuChat', ver: 1, data: makeChat('s1', 'First') }), 'First'],
    ['HTML', 'one.html', () => exported('html', [makeChat('s1', 'First')]), 'First'],
]

beforeEach(() => {
    localStorage.clear()
    selectedCharID.set(0)
    vi.mocked(alertSelect).mockClear()
})

// With chat 0 open the page stays put while the list slides, so those cases are guards (G), not reproducers (R).
describe('T46: the first imported chat is the open one', () => {
    test.each(files.flatMap(([name, file, bytes, first]) => [0, 2].map((at) => [at === 0 ? 'G' : 'R', name, at, file, bytes, first] as const)))(
        '%s T46: %s, with chat %i open and the former chat 0 marked',
        async (_kind, _name, at, file, bytes, first) => {
            const data = await bytes()
            vi.mocked(selectSingleFile).mockResolvedValue({ name: file, data })
            h.db = { characters: [makeCharacter([makeChat('old-0', 'Old 0'), makeChat('old-1', 'Old 1'), makeChat('old-2', 'Old 2')], at)] } as unknown as Database
            localStorage.setItem('risutanium.chat.opening', JSON.stringify([{ chaId: 'solo', chatId: 'old-0' }]))
            vi.mocked(alertSelect).mockClear()

            await importChat()

            expect(owner().chats.length).toBeGreaterThan(3)
            expect(owner().chatPage).toBe(0)
            expect(page().name).toBe(first)
            expect(page().id).not.toBe('old-0')
            expect(alertSelect).not.toHaveBeenCalled()
        },
    )

    test('G T46: a version 2 file without chats changes nothing', async () => {
        vi.mocked(selectSingleFile).mockResolvedValue({ name: 'none.json', data: literal({ type: 'risuAllChats', ver: 2, data: [], folders: [] }) })
        h.db = { characters: [makeCharacter([makeChat('old-0', 'Old 0'), makeChat('old-1', 'Old 1')], 1)] } as unknown as Database

        await importChat()

        expect(owner().chats).toHaveLength(2)
        expect(owner().chatPage).toBe(1)
    })
})
