/**
 * `duplicateCharacter` (src/ts/characters.ts): an independent copy with one empty chat, a new `chaId`, the "(copy)" name,
 * the source's memo and thumbnail (never its log), and none of the trash, realm, interaction, retained-asset or cold state.
 *
 * Drives the REAL `duplicateCharacter` against a real `$state` database and the real meta module; every other module
 * `characters.ts` imports is mocked purely so it loads (the set of `characters.charMetaPrune.svelte.test.ts`).
 * All rows are new-rule tests with no pre-fix base; each is accepted by the named mutant it fails.
 */
import { writable } from 'svelte/store'
import { afterEach, describe, test, expect, vi } from 'vitest'
import type { Database, character } from './storage/database.svelte'

//#region module mocks

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(),
    readFile: vi.fn(),
    BaseDirectory: { AppData: 0 },
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        CharEmotion: writable({}),
        MobileGUIStack: writable([]),
        OpenRealmStore: writable(null),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    AppendableBuffer: class {},
    changeChatTo: vi.fn(),
    checkCharOrder: vi.fn(),
    downloadFile: vi.fn(),
    getFileSrc: vi.fn(),
    requiresFullEncoderReload: { state: false },
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/alert'), () => ({
    alertAddCharacter: vi.fn(),
    alertConfirm: vi.fn(),
    alertError: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
    alertStore: writable({ type: 'none', msg: '' }),
    alertWait: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => (globalThis as unknown as { __testDBState: Database }).__testDBState),
    setDatabase: vi.fn(),
    presetTemplate: { name: 'test-preset' },
    saveImage: vi.fn(),
    defaultSdDataFunc: vi.fn(() => ({})),
    getCharacterByIndex: vi.fn(),
    setCharacterByIndex: vi.fn(),
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/util'), () => ({
    checkNullish: vi.fn((v: unknown) => v === null || v === undefined),
    findCharacterbyId: vi.fn(),
    findCharacterIndexbyId: vi.fn(),
    getUserName: vi.fn(() => 'User'),
    selectMultipleFile: vi.fn(),
    selectSingleFile: vi.fn(),
}) as unknown as typeof import('src/ts/util'))

vi.mock(import('src/ts/media'), () => ({
    getImageType: vi.fn(),
}) as unknown as typeof import('src/ts/media'))

vi.mock(import('src/ts/process/inlayScreen'), () => ({
    updateInlayScreen: vi.fn(),
}) as unknown as typeof import('src/ts/process/inlayScreen'))

vi.mock(import('src/ts/parser/parser.svelte'), () => ({
    parseMarkdownSafe: vi.fn(),
    hasher: vi.fn((s: string) => s),
}) as unknown as typeof import('src/ts/parser/parser.svelte'))

vi.mock(import('src/ts/translator/translator'), () => ({
    translateHTML: vi.fn(),
}) as unknown as typeof import('src/ts/translator/translator'))

vi.mock(import('src/ts/process/index.svelte'), () => ({
    doingChat: writable(false),
}) as unknown as typeof import('src/ts/process/index.svelte'))

vi.mock(import('src/ts/characterCards'), () => ({
    importCharacter: vi.fn(),
}) as unknown as typeof import('src/ts/characterCards'))

vi.mock(import('src/ts/pngChunk'), () => ({
    PngChunk: class {},
}) as unknown as typeof import('src/ts/pngChunk'))

vi.mock(import('src/ts/process/coldstorage.svelte'), () => ({
    getColdStorageItem: vi.fn(),
}) as unknown as typeof import('src/ts/process/coldstorage.svelte'))

vi.mock(import('src/ts/media/avatarThumb'), () => ({
    getAvatarThumbSrc: vi.fn(),
    isThumbEligible: vi.fn(() => false),
}) as unknown as typeof import('src/ts/media/avatarThumb'))

vi.mock(import('src/ts/process/chatOrigin'), async (importOriginal) => {
    const actual = await importOriginal()
    return {
        ...actual,
        hasWorkIn: vi.fn(() => false),
        stopWorkIn: vi.fn(),
    }
})

//#endregion

import { DBState } from 'src/ts/stores.svelte'
import { duplicateCharacter } from './characters'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from './storage/characterSaveMarks'
import type { toSaveType } from './storage/risuSave'

//#region fixtures and helpers

type CharacterFixture = Database['characters'][number]

const first = (): character => DBState.db.characters[0] as character

function makeSource(): CharacterFixture {
    return {
        chaId: 'src', name: 'Ann', type: 'character', chatPage: 2, license: 'public',
        globalLore: [{ key: 'k1', comment: 'one', content: 'c1', alwaysActive: false }, { key: 'k2', comment: 'two', content: 'c2', alwaysActive: false }],
        chats: [
            { id: 'c-a', message: [{ role: 'user', data: 'hi' }], note: 'n', name: 'A', localLore: [] },
            { id: 'c-b', message: [], note: '', name: 'B', localLore: [] },
            { id: 'c-c', message: [], note: '', name: 'C', localLore: [] },
        ],
        chatFolders: [{ id: 'f', name: 'F', chatIds: ['c-a'] }],
        trashTime: 5, realmId: 'realm', lastInteraction: 9,
        risutanium_asset_retained: ['assets/x.png'],
        coldstorage: 'unit-key', coldStoragedChats: ['c-b'], coldVersion: 2, coldChatCount: 3,
    } as unknown as CharacterFixture
}

function installDb(characters: CharacterFixture[], meta: unknown): void {
    DBState.db = {
        formatversion: 5, botPresetsId: 0, botPresets: [], modules: [], loadouts: [], plugins: [],
        pluginCustomStorage: {}, characterOrder: characters.map((c) => c.chaId),
        characters,
        risutaniumCharMeta: meta,
    } as unknown as Database
    ;(globalThis as unknown as { __testDBState: Database }).__testDBState = DBState.db
}

interface MetaShape { entries: { chaId: string, memo?: string, thumb?: string, log?: unknown[] }[] }
const metaEntry = (chaId: string) => (DBState.db as unknown as { risutaniumCharMeta: MetaShape }).risutaniumCharMeta.entries.find((entry) => entry.chaId === chaId)

afterEach(() => {
    resetCharacterSaveMarksForTest()
})

//#endregion

describe('duplicateCharacter', () => {
    test('T4-N1: editing the clone\'s lorebook leaves the source unchanged', () => {
        installDb([makeSource()], { v: 1, entries: [] })
        const source = first()

        const { clone } = duplicateCharacter(source)
        const cloneLore = (clone as unknown as { globalLore: { content: string }[] }).globalLore
        cloneLore[0].content = 'edited'
        cloneLore.push({ content: 'added' } as never)

        const sourceLore = (source as unknown as { globalLore: { content: string }[] }).globalLore
        expect(sourceLore.map((entry) => entry.content)).toEqual(['c1', 'c2'])
        expect(clone.chaId).not.toBe(source.chaId)
    })

    test('T4-N7: one empty chat, same memo and thumbnail path, only its own dup row, and the cleared fields are absent', () => {
        installDb([makeSource()], {
            v: 1,
            entries: [{ chaId: 'src', memo: 'a memo', thumb: 'assets/thumb0123456789.jpg', log: [[1, 'chat']] }],
        })
        vi.useFakeTimers()
        vi.setSystemTime(7000)

        let result: ReturnType<typeof duplicateCharacter>
        try {
            result = duplicateCharacter(first())
        } finally {
            vi.useRealTimers()
        }
        const { clone, meta } = result

        expect(meta).toBe('written')
        expect(DBState.db.characters).toHaveLength(2)
        expect(DBState.db.characters[1]).toBe(clone)
        const chats = (clone as unknown as { chats: { id: string, message: unknown[], name: string }[] }).chats
        expect(chats).toHaveLength(1)
        expect(chats[0].message).toEqual([])
        expect(chats[0].name).toBe('Chat 1')
        expect(chats[0].id).not.toBe('c-a')
        expect(clone.chatPage).toBe(0)
        expect((clone as unknown as { chatFolders: unknown[] }).chatFolders).toEqual([])
        expect(clone.name).toBe('Ann (copy)')
        for (const key of ['trashTime', 'realmId', 'lastInteraction', 'risutanium_asset_retained', 'coldstorage', 'coldStoragedChats', 'coldVersion', 'coldChatCount']) {
            expect(Object.hasOwn(clone, key), key).toBe(false)
        }
        const entry = metaEntry(clone.chaId)
        expect(entry?.memo).toBe('a memo')
        expect(entry?.thumb).toBe('assets/thumb0123456789.jpg')
        expect(entry?.log, 'the source log is never copied; the clone has exactly its dup row').toEqual([[7000, 'dup']])
        expect(metaEntry('src')?.log).toEqual([[1, 'chat']])
        expect(DBState.db.characters[0].chats).toHaveLength(3)
    })

    test('T3-N5: a source with no meta entry still gives the clone one dup row, and the source gets none', () => {
        installDb([makeSource()], { v: 1, entries: [] })
        vi.useFakeTimers()
        vi.setSystemTime(8000)
        let cloneId: string
        try {
            cloneId = duplicateCharacter(first()).clone.chaId
        } finally {
            vi.useRealTimers()
        }

        expect(metaEntry(cloneId)).toEqual({ chaId: cloneId, log: [[8000, 'dup']] })
        expect(metaEntry('src')).toBeUndefined()
    })

    test('T4-N3: the push is reactive and marked for save', () => {
        installDb([makeSource()], { v: 1, entries: [] })
        const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
        const schedule = vi.fn()
        installCharacterSaveMarks({ tracker, schedule })

        const { clone } = duplicateCharacter(first())

        expect(DBState.db.characters.some((c) => c.chaId === clone.chaId), 'the clone is in the live reactive list').toBe(true)
        expect(tracker.character).toContain(clone.chaId)
        expect(schedule).toHaveBeenCalled()
    })

    test('T4-N18: an unreadable meta value keeps the clone and reports unreadable, leaving the value as it was', () => {
        const unreadable = { v: 99, entries: [{ chaId: 'src', memo: 'm' }] }
        installDb([makeSource()], unreadable)

        const { clone, meta } = duplicateCharacter(first())

        expect(meta).toBe('unreadable')
        expect(DBState.db.characters.map((c) => c.chaId)).toContain(clone.chaId)
        expect((DBState.db as unknown as { risutaniumCharMeta: unknown }).risutaniumCharMeta).toEqual(unreadable)
    })

    test('the placement callback receives the saved order and the clone id, and its result becomes the order', () => {
        installDb([makeSource()], { v: 1, entries: [] })

        let seenId = ''
        const { clone } = duplicateCharacter(first(), (order, id) => {
            seenId = id
            return ['first', ...order]
        })

        expect(seenId).toBe(clone.chaId)
        expect(DBState.db.characterOrder).toEqual(['first', 'src'])
    })
})
