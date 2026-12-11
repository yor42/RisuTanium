/**
 * The change-log rows `characters.ts` writes into `risutaniumCharMeta` (new, avatar, trash, restore) through the real
 * `characterMetaLog` helper and the real T2 writer, over a real `$state` database.
 *
 * Drives the REAL `createNewCharacter`, `createNewGroup`, `selectCharImg`, `changeCharImage`, `makeGroupImage`, `removeChar`,
 * `trashCharacters`, `trashImportedCharacters`, `trashFolderMembers`, `restoreCharacterFromTrash` (also through the library
 * Undo action) and `restoreGroupMembers`. Every other module `characters.ts` imports is mocked purely so it loads (the set
 * of `characters.charMetaPrune.svelte.test.ts`), plus the file picker, the image store, the canvas and the cold restore, which
 * are the seams of the avatar and group-member rows.
 * All rows are new-rule tests with no pre-fix base; each is accepted by the named mutant it fails.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, test, expect, vi } from 'vitest'
import type { Database, folder } from './storage/database.svelte'

//#region module mocks

const seams = vi.hoisted(() => ({
    pickedFile: null as { size: number } | null,
    onSaveImage: null as (() => void) | null,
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
    pickedAssetLimitBytes: vi.fn(async () => 1_000_000_000),
    requiresFullEncoderReload: { state: false },
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock(import('src/ts/alert'), () => ({
    alertAddCharacter: vi.fn(),
    alertConfirm: vi.fn(async () => true),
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
    saveImage: vi.fn(async () => {
        seams.onSaveImage?.()
        return 'assets/new-image.png'
    }),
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
    selectSingleFileObject: vi.fn(async () => seams.pickedFile),
    readPickedFileBytes: vi.fn(async () => new Uint8Array([1, 2, 3])),
}) as unknown as typeof import('src/ts/util'))

vi.mock(import('src/ts/media'), () => ({
    getImageType: vi.fn(() => 'JPG'),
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

vi.mock(import('src/ts/process/coldCharacterRestore'), () => ({
    findChaIdHolders: vi.fn((chaId: string) => {
        const db = (globalThis as unknown as { __testDBState: Database }).__testDBState
        return db.characters.flatMap((c: { chaId: string }, i: number) => (c.chaId === chaId ? [i] : []))
    }),
    restoreColdCharacter: vi.fn(),
}) as unknown as typeof import('src/ts/process/coldCharacterRestore'))

vi.mock(import('src/ts/toast/toastHost.svelte'), () => ({
    postUndoToast: vi.fn(),
}) as unknown as typeof import('src/ts/toast/toastHost.svelte'))

//#endregion

import { DBState, selectedCharID } from 'src/ts/stores.svelte'
import { changeCharImage, createNewCharacter, createNewGroup, makeGroupImage, removeChar, restoreCharacterFromTrash, restoreGroupMembers, selectCharImg, trashCharacters, trashFolderMembers, trashImportedCharacters } from './characters'
import { trashUndoAction } from './libraryUndo'
import { restoreColdCharacter } from './process/coldCharacterRestore'
import { getCharacterByIndex, type groupChat } from './storage/database.svelte'

//#region fixtures and helpers

type CharacterFixture = Database['characters'][number]

function makeCharacter(chaId: string, extra: Record<string, unknown> = {}): CharacterFixture {
    return {
        chaId, name: chaId, type: 'character', chatPage: 0, image: '',
        chats: [{ id: `${chaId}-chat-0`, message: [], note: '', name: '', localLore: [] }],
        ...extra,
    } as unknown as CharacterFixture
}

function installDb(characters: CharacterFixture[], meta: unknown = { v: 1, entries: [] }): void {
    DBState.db = {
        formatversion: 5, botPresetsId: 0, botPresets: [], modules: [], loadouts: [], plugins: [],
        pluginCustomStorage: {}, characterOrder: characters.filter((c) => !c.trashTime).map((c) => c.chaId),
        characters,
        risutaniumCharMeta: meta,
    } as unknown as Database
    if (meta === undefined) {
        delete (DBState.db as unknown as { risutaniumCharMeta?: unknown }).risutaniumCharMeta
    }
    ;(globalThis as unknown as { __testDBState: Database }).__testDBState = DBState.db
    selectedCharID.set(-1)
}

type Row = [number, string]
interface MetaShape { entries: { chaId: string, memo?: string, log?: Row[] }[] }
const metaValue = () => (DBState.db as unknown as { risutaniumCharMeta: MetaShape }).risutaniumCharMeta
const rowsOf = (chaId: string): Row[] => metaValue().entries.find((entry) => entry.chaId === chaId)?.log ?? []
const kindsOf = (chaId: string): string[] => rowsOf(chaId).map((row) => row[1])
const allRowCount = (): number => metaValue().entries.reduce((sum, entry) => sum + (entry.log?.length ?? 0), 0)

/** An image whose load settles on the next microtask, loading or failing as `loads` says. */
class FakeImage {
    static loads = true
    crossOrigin = ''
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    set src(_value: string) {
        queueMicrotask(() => (FakeImage.loads ? this.onload : this.onerror)?.())
    }
}

beforeEach(() => {
    seams.pickedFile = null
    seams.onSaveImage = null
})

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

//#endregion

describe('new character and group', () => {
    test('T3-N1a: createNewCharacter writes one new row on the pushed slot, with the meta absent or empty', () => {
        for (const meta of [undefined, { v: 1, entries: [] }]) {
            installDb([makeCharacter('old')], meta)

            const index = createNewCharacter()

            const created = DBState.db.characters[index]
            expect(index).toBe(1)
            expect(rowsOf(created.chaId)).toEqual([[expect.any(Number), 'new']])
            expect(allRowCount(), 'no row for another character').toBe(1)
        }
    })

    test('T3-N1b: createNewGroup writes one new row on the pushed group', () => {
        for (const meta of [undefined, { v: 1, entries: [] }]) {
            installDb([makeCharacter('old')], meta)

            const index = createNewGroup()

            const created = DBState.db.characters[index]
            expect(created.type).toBe('group')
            expect(rowsOf(created.chaId)).toEqual([[expect.any(Number), 'new']])
            expect(allRowCount()).toBe(1)
        }
    })
})

describe('avatar rows', () => {
    test('T3-N7: selectCharImg adds an avatar row after the image is saved, and none when the character left meanwhile', async () => {
        installDb([makeCharacter('a', { image: 'assets/old.png' }), makeCharacter('b')])
        seams.pickedFile = { size: 3 }

        await selectCharImg(0)

        expect(DBState.db.characters[0].image).toBe('assets/new-image.png')
        expect(rowsOf('a')).toEqual([[expect.any(Number), 'avatar']])
        expect(allRowCount()).toBe(1)

        seams.onSaveImage = () => { DBState.db.characters.splice(1, 1) }
        await selectCharImg(1)

        expect(DBState.db.characters.map((c) => c.chaId)).toEqual(['a'])
        expect(allRowCount(), 'a dropped image change logs nothing').toBe(1)
        expect(kindsOf('b')).toEqual([])
    })

    test('T3-N7: changeCharImage adds an avatar row for the character it changed', () => {
        installDb([makeCharacter('a', { image: 'assets/main.png', ccAssets: [{ type: 'icon', name: 'iconx', uri: 'assets/alt.png', ext: 'png' }] }), makeCharacter('b')])

        changeCharImage(0, 0)

        expect(DBState.db.characters[0].image).toBe('assets/alt.png')
        expect(rowsOf('a')).toEqual([[expect.any(Number), 'avatar']])
        expect(allRowCount()).toBe(1)
    })

    function stubGroupCanvas(loads: boolean): void {
        FakeImage.loads = loads
        vi.stubGlobal('Image', FakeImage)
        const real = document.createElement.bind(document)
        vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
            if (tag === 'canvas') {
                return { width: 0, height: 0, getContext: () => ({ drawImage: vi.fn() }), toDataURL: () => 'data:image/png;base64,AAAA', remove: vi.fn() }
            }
            return real(tag)
        }) as typeof document.createElement)
    }

    function installGroup(): void {
        const group = { chaId: 'g', name: 'Crew', type: 'group', chats: [], chatPage: 0, characters: ['m1'], image: '' } as unknown as groupChat
        installDb([makeCharacter('m1', { image: 'assets/m1.png' }), group as unknown as CharacterFixture])
        selectedCharID.set(1)
    }

    test('T3-N7b: makeGroupImage adds an avatar row on the group only when the composite was set', async () => {
        installGroup()
        stubGroupCanvas(true)

        await makeGroupImage()

        expect((DBState.db.characters[1] as groupChat).image).toBe('assets/new-image.png')
        expect(rowsOf('g')).toEqual([[expect.any(Number), 'avatar']])
        expect(allRowCount()).toBe(1)
    })

    test('T3-N7b: makeGroupImage adds no row when no member image could be loaded', async () => {
        installGroup()
        stubGroupCanvas(false)

        await makeGroupImage()

        expect((DBState.db.characters[1] as groupChat).image).toBe('')
        expect(allRowCount()).toBe(0)
    })
})

describe('trash rows', () => {
    test('T3-N9: removeChar normal adds one trash row; a character already in the trash and a permanent removal add none', async () => {
        installDb([makeCharacter('a'), makeCharacter('b', { trashTime: 5 }), makeCharacter('c'), makeCharacter('d')])

        await removeChar(DBState.db.characters[0], 'a', 'normal')
        expect(kindsOf('a')).toEqual(['trash'])
        expect(allRowCount()).toBe(1)

        await removeChar(DBState.db.characters[1], 'b', 'normal')
        await removeChar(DBState.db.characters[0], 'a', 'normal')
        expect(kindsOf('b'), 'already trashed').toEqual([])
        expect(kindsOf('a'), 'trashed a second time').toEqual(['trash'])

        await removeChar(DBState.db.characters[2], 'c', 'permanent')
        await removeChar(DBState.db.characters.find((c) => c.chaId === 'd') as CharacterFixture, 'd', 'permanentForce')
        expect(kindsOf('c')).toEqual([])
        expect(kindsOf('d')).toEqual([])
        expect(allRowCount()).toBe(1)
    })

    test('T3-N10: trashCharacters gives one row to each of 3 picks and the 2 members of a picked folder, and none to the rest', async () => {
        const characters = ['p1', 'p2', 'p3', 'f1', 'f2', 'rest'].map((id) => makeCharacter(id))
        installDb(characters)
        const box: folder = { name: 'Box', data: ['f1', 'f2'], color: '', id: 'box' }
        DBState.db.characterOrder = ['p1', 'p2', 'p3', box, 'rest']
        const live = DBState.db.characterOrder[3] as folder

        const count = await trashCharacters({ characters: [DBState.db.characters[0], DBState.db.characters[1], DBState.db.characters[2]], folders: [live] })

        expect(count).toBe(5)
        for (const id of ['p1', 'p2', 'p3', 'f1', 'f2']) {
            expect(rowsOf(id), id).toEqual([[expect.any(Number), 'trash']])
        }
        expect(kindsOf('rest')).toEqual([])
        expect(allRowCount()).toBe(5)
    })

    test('T3-N10: trashImportedCharacters adds one trash row after the import row, and none for one already trashed', () => {
        installDb([makeCharacter('i1'), makeCharacter('i2', { trashTime: 5 })], {
            v: 1, entries: [{ chaId: 'i1', log: [[1, 'import']] }, { chaId: 'i2', log: [[2, 'import']] }],
        })

        const count = trashImportedCharacters([DBState.db.characters[0], DBState.db.characters[1]])

        expect(count).toBe(1)
        expect(kindsOf('i1')).toEqual(['import', 'trash'])
        expect(kindsOf('i2')).toEqual(['import'])
    })

    test('T3-N11: trashFolderMembers adds one row per newly trashed member; hidden and already trashed members get none', async () => {
        installDb([makeCharacter('m1'), makeCharacter('m2'), makeCharacter('m3', { trashTime: 5 }), makeCharacter('§playground'), makeCharacter('out')])
        const box: folder = { name: 'Box', data: ['m1', 'm2', 'm3', '§playground'], color: '', id: 'box' }
        DBState.db.characterOrder = [box, 'out']

        const count = await trashFolderMembers(DBState.db.characterOrder[0] as folder, 'Box')

        expect(count).toBe(2)
        expect(kindsOf('m1')).toEqual(['trash'])
        expect(kindsOf('m2')).toEqual(['trash'])
        expect(kindsOf('m3')).toEqual([])
        expect(kindsOf('§playground')).toEqual([])
        expect(kindsOf('out')).toEqual([])
        expect(allRowCount()).toBe(2)
    })
})

describe('restore rows', () => {
    test('T3-N12: restoreCharacterFromTrash adds one restore row; an untrashed slot adds none', () => {
        installDb([makeCharacter('a', { trashTime: 5 }), makeCharacter('b')], { v: 1, entries: [{ chaId: 'a', log: [[1, 'trash']] }] })

        restoreCharacterFromTrash('a')
        restoreCharacterFromTrash('b')
        restoreCharacterFromTrash('a')

        expect(kindsOf('a')).toEqual(['trash', 'restore'])
        expect(kindsOf('b')).toEqual([])
        expect(allRowCount()).toBe(2)
    })

    test('T3-N12: the library Undo of a trash adds the restore row through the same function', async () => {
        installDb([makeCharacter('a'), makeCharacter('b')])
        const batches: { at: number, chaIds: readonly string[] }[] = []
        await trashCharacters({ characters: [DBState.db.characters[0], DBState.db.characters[1]], folders: [] }, { onTrashed: (batch) => { batches.push(batch) } })

        const outcome = await trashUndoAction(batches[0]).run()

        expect(outcome.ok).toBe(true)
        expect(kindsOf('a')).toEqual(['trash', 'restore'])
        expect(kindsOf('b')).toEqual(['trash', 'restore'])
    })

    test('T3-N13: restoreGroupMembers (loading archived members) adds no row', async () => {
        const stub = makeCharacter('m1', { coldstorage: 'unit-m1' })
        const group = { chaId: 'g', name: 'Crew', type: 'group', chats: [], chatPage: 0, characters: ['m1'] } as unknown as CharacterFixture
        installDb([stub, group])
        vi.mocked(restoreColdCharacter).mockImplementation(async () => {
            const live = makeCharacter('m1', { newGenData: true, globalLore: [] })
            DBState.db.characters[0] = live
            return { status: 'restored', character: DBState.db.characters[0] } as unknown as Awaited<ReturnType<typeof restoreColdCharacter>>
        })

        vi.mocked(getCharacterByIndex).mockImplementation((index: number) => DBState.db.characters[index] as never)

        const failed = await restoreGroupMembers(group as unknown as groupChat)

        expect(failed).toEqual([])
        expect(DBState.db.characters[0].coldstorage).toBeUndefined()
        expect(vi.mocked(restoreColdCharacter)).toHaveBeenCalledTimes(1)
        expect(allRowCount()).toBe(0)
    })
})
