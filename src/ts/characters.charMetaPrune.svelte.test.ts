/**
 * `removeChar` and `removeTrashedCharacters` (src/ts/characters.ts) over `risutaniumCharMeta`: a permanent removal leaves
 * no entry for a chaId that no slot carries any more, an orphan entry is cleared at the same time, a trash move never
 * clears anything, and a twin that keeps the chaId keeps the entry.
 *
 * Drives the REAL `removeChar`, `removeTrashedCharacters` and `trashCharacters` against a real `$state` database; the
 * values are literal v1 shapes and this file imports no meta module. Every other module `characters.ts` imports is mocked
 * purely so the module loads (the set of `characters.removeCharPermanentRestored.svelte.test.ts`); the alert confirm is a
 * mock the test holds open and answers.
 *
 * Titles: `reproducer` fails while the removal does not clear the entries; `guard` passes before and after.
 */
import { writable } from 'svelte/store'
import { describe, test, expect, vi, beforeEach } from 'vitest'
import type { Database } from './storage/database.svelte'

//#region module mocks

const confirms = vi.hoisted(() => {
    const pending: Array<{ message: string, settle: (answer: boolean) => void }> = []
    return {
        pending,
        ask: (message: string) => new Promise<boolean>((settle) => { pending.push({ message, settle }) }),
    }
})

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
    alertConfirm: confirms.ask,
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
    findCharacterbyId: vi.fn((id: string) => {
        const db = (globalThis as unknown as { __testDBState: Database }).__testDBState
        return db.characters.find((c: { chaId: string }) => c.chaId === id)
    }),
    findCharacterIndexbyId: vi.fn((id: string) => {
        const db = (globalThis as unknown as { __testDBState: Database }).__testDBState
        return db.characters.findIndex((c: { chaId: string }) => c.chaId === id)
    }),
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

import { DBState, selectedCharID } from 'src/ts/stores.svelte'
import { removeChar, removeTrashedCharacters, trashCharacters } from './characters'

//#region fixtures and helpers

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

type CharacterFixture = Database['characters'][number]

function makeCharacter(chaId: string, name: string, trashTime?: number): CharacterFixture {
    return {
        chaId, name, type: 'character', chatPage: 0,
        chats: [{ id: `${chaId}-chat-0`, message: [], note: '', name: '', localLore: [] }],
        trashTime,
    } as unknown as CharacterFixture
}

const TRASHED_AT = 1_700_000_000_000

/** A literal v1 value, the shape a writer produces: one memo per chaId given. */
function metaFor(...chaIds: string[]): { v: 1, entries: { chaId: string, memo: string }[] } {
    return { v: 1, entries: chaIds.map((chaId) => ({ chaId, memo: `memo of ${chaId}` })) }
}

function installDb(characters: CharacterFixture[], meta: unknown): void {
    DBState.db = {
        formatversion: 5, botPresetsId: 0, botPresets: [], modules: [], loadouts: [], plugins: [],
        pluginCustomStorage: {}, characterOrder: characters.filter((c) => !c.trashTime).map((c) => c.chaId),
        characters,
        risutaniumCharMeta: meta,
    } as unknown as Database
    ;(globalThis as unknown as { __testDBState: Database }).__testDBState = DBState.db
    selectedCharID.set(-1)
}

const metaIds = () => ((DBState.db as unknown as { risutaniumCharMeta: { entries: { chaId: string }[] } }).risutaniumCharMeta.entries).map((entry) => entry.chaId)

const entryOf = (chaId: string) => ((DBState.db as unknown as { risutaniumCharMeta: { entries: { chaId: string, memo?: string, log?: unknown[] }[] } }).risutaniumCharMeta.entries).find((entry) => entry.chaId === chaId)

async function answer(value: boolean): Promise<void> {
    const next = confirms.pending.shift()
    if (!next) throw new Error('no confirmation is open')
    next.settle(value)
    await sleep(10)
}

beforeEach(() => {
    confirms.pending.length = 0
})

//#endregion

describe('removeChar with permanent', () => {
    test('R7a\' reproducer: the removed character\'s entry is removed and a remaining character\'s entry stays', async () => {
        installDb([makeCharacter('live', 'Live'), makeCharacter('other', 'Other')], metaFor('live', 'other'))

        const done = removeChar(DBState.db.characters[0], 'Live', 'permanent')
        await sleep(10)
        await answer(true)
        await answer(true)
        await done

        expect(DBState.db.characters.map((c) => c.chaId)).toEqual(['other'])
        expect(metaIds()).toEqual(['other'])
    })

    test('R7d reproducer: an orphan entry no slot carries is removed with the permanent removal of another character', async () => {
        installDb([makeCharacter('live', 'Live'), makeCharacter('other', 'Other')], metaFor('live', 'other', 'orphan-z'))

        const done = removeChar(DBState.db.characters[0], 'Live', 'permanent')
        await sleep(10)
        await answer(true)
        await answer(true)
        await done

        expect(metaIds()).toEqual(['other'])
    })

    test('R7a\' reproducer: permanentForce removes the entry too, with no confirmation', async () => {
        installDb([makeCharacter('live', 'Live'), makeCharacter('other', 'Other')], metaFor('live', 'other'))

        await removeChar(DBState.db.characters[0], 'Live', 'permanentForce')

        expect(confirms.pending).toHaveLength(0)
        expect(metaIds()).toEqual(['other'])
    })

    test('guard: a value this build cannot read is left as it is', async () => {
        const unreadable = { v: 99, entries: [{ chaId: 'live', memo: 'm', x: 1 }] }
        installDb([makeCharacter('live', 'Live'), makeCharacter('other', 'Other')], unreadable)

        const done = removeChar(DBState.db.characters[0], 'Live', 'permanent')
        await sleep(10)
        await answer(true)
        await answer(true)
        await done

        expect(DBState.db.characters.map((c) => c.chaId)).toEqual(['other'])
        expect((DBState.db as unknown as { risutaniumCharMeta: unknown }).risutaniumCharMeta).toEqual(unreadable)
    })

    test('guard: an absent field stays absent', async () => {
        installDb([makeCharacter('live', 'Live'), makeCharacter('other', 'Other')], undefined)
        delete (DBState.db as unknown as { risutaniumCharMeta?: unknown }).risutaniumCharMeta

        await removeChar(DBState.db.characters[0], 'Live', 'permanentForce')

        expect(Object.hasOwn(DBState.db, 'risutaniumCharMeta')).toBe(false)
    })
})

describe('removeTrashedCharacters', () => {
    test('R7b\' reproducer: Empty Trash of two trashed slots removes both entries and keeps the live one', async () => {
        installDb([makeCharacter('live', 'Live'), makeCharacter('t1', 'T1', TRASHED_AT), makeCharacter('t2', 'T2', TRASHED_AT)], metaFor('live', 't1', 't2'))

        const done = removeTrashedCharacters([DBState.db.characters[1], DBState.db.characters[2]], { matching: false })
        await sleep(10)
        await answer(true)
        await done

        expect(DBState.db.characters.map((c) => c.chaId)).toEqual(['live'])
        expect(metaIds()).toEqual(['live'])
    })

    test('G8 guard: Empty Trash of the trashed twin keeps the entry of the chaId the live twin still carries', async () => {
        installDb([makeCharacter('x', 'X'), makeCharacter('x', 'X twin', TRASHED_AT), makeCharacter('t2', 'T2', TRASHED_AT)], metaFor('x', 't2'))

        const done = removeTrashedCharacters([DBState.db.characters[1], DBState.db.characters[2]], { matching: false })
        await sleep(10)
        await answer(true)
        await done

        expect(DBState.db.characters.map((c) => c.name)).toEqual(['X'])
        expect(metaIds()).toContain('x')
    })
})

describe('moving to the trash', () => {
    test('N3 guard: removeChar normal keeps the entry', async () => {
        installDb([makeCharacter('live', 'Live'), makeCharacter('other', 'Other')], metaFor('live', 'other', 'orphan'))

        const done = removeChar(DBState.db.characters[0], 'Live', 'normal')
        await sleep(10)
        await answer(true)
        await done

        expect(DBState.db.characters[0].trashTime).toBeTypeOf('number')
        expect(metaIds(), 'trash prunes nothing, not even an entry no slot carries').toEqual(['live', 'other', 'orphan'])
        expect(entryOf('live'), 'the entry keeps its memo and gains exactly the trash row').toMatchObject({ memo: 'memo of live', log: [[expect.any(Number), 'trash']] })
        expect(entryOf('other')?.log, 'a character that was not trashed gets no row').toBeUndefined()
    })

    test('N3 guard: trashCharacters keeps the entry', async () => {
        installDb([makeCharacter('live', 'Live'), makeCharacter('other', 'Other')], metaFor('live', 'other', 'orphan'))

        const moved = trashCharacters({ characters: [DBState.db.characters[0]], folders: [] })
        await sleep(10)
        while (confirms.pending.length > 0) {
            await answer(true)
        }
        await moved

        expect(DBState.db.characters[0].trashTime).toBeTypeOf('number')
        expect(metaIds()).toEqual(['live', 'other', 'orphan'])
        expect(entryOf('live')).toMatchObject({ memo: 'memo of live', log: [[expect.any(Number), 'trash']] })
    })
})
