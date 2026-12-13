/**
 * `runBulkDuplicate` (src/ts/characterBulk.ts) over the REAL `duplicateCharacter` and a real `$state` database: picks that
 * are cloned, picks that are skipped with a listed reason, and the single notice. Every other module `characters.ts`
 * imports is mocked purely so it loads (the set of `characters.duplicate.svelte.test.ts`). The cold-storage read is the
 * injected `readCold` seam: the real archive path is covered by `GridCatalog.coldStub.svelte.test.ts`.
 * All rows are new-rule tests with no pre-fix base; each is accepted by the named mutant it fails.
 */
import { writable } from 'svelte/store'
import { beforeEach, describe, test, expect, vi } from 'vitest'
import type { Database, folder } from './storage/database.svelte'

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
import { alertError } from 'src/ts/alert'
import { runBulkDuplicate } from './characterBulk'
import { language } from '../lang'
import type { ColdCopyOutcome } from './process/coldCharacterRestore'

//#region fixtures and helpers

type CharacterFixture = Database['characters'][number]

function makeChar(chaId: string, name: string, extra: Record<string, unknown> = {}): CharacterFixture {
    return {
        chaId, name, type: 'character', chatPage: 0, license: 'public',
        globalLore: [{ key: 'k', comment: 'c', content: 'x', alwaysActive: false }],
        chats: [{ id: `${chaId}-chat`, message: [], note: '', name: 'Chat', localLore: [] }],
        ...extra,
    } as unknown as CharacterFixture
}

function makeStub(chaId: string, name: string): CharacterFixture {
    return { chaId, name, type: 'character', chatPage: 0, chats: [{ id: `${chaId}-dummy`, message: [], note: '', name: '', localLore: [] }], coldstorage: `unit-${chaId}` } as unknown as CharacterFixture
}

function installDb(characters: CharacterFixture[], order: Database['characterOrder'], meta: unknown = { v: 1, entries: [] }): void {
    DBState.db = {
        formatversion: 5, botPresetsId: 0, botPresets: [], modules: [], loadouts: [], plugins: [],
        pluginCustomStorage: {}, characterOrder: order, characters, risutaniumCharMeta: meta,
    } as unknown as Database
    ;(globalThis as unknown as { __testDBState: Database }).__testDBState = DBState.db
}

const notices: string[] = []
const notify = (text: string): void => { notices.push(text) }

function fullFor(stub: CharacterFixture, extra: Record<string, unknown> = {}): ColdCopyOutcome {
    return { status: 'ok', character: makeChar(stub.chaId, stub.name, { globalLore: [{ key: 'cold', comment: '', content: 'cold lore', alwaysActive: false }], ...extra }) }
}

beforeEach(() => {
    notices.length = 0
})

//#endregion

describe('runBulkDuplicate', () => {
    test('T4-N6: two characters, a folder and a group give two clones placed after their sources and one notice naming the skips', async () => {
        const a = makeChar('a', 'Ann')
        const b = makeChar('b', 'Bob')
        const g = { chaId: 'g', name: 'Crew', type: 'group', chats: [], chatPage: 0, characters: [] } as unknown as CharacterFixture
        const box: folder = { name: 'Box', data: ['b'], color: '', id: 'f1' }
        installDb([a, b, g], ['a', box, 'g'])

        const result = await runBulkDuplicate({ characters: [a, b, g], folders: [box] }, { notify })

        expect(result.cloned).toEqual(['Ann (copy)', 'Bob (copy)'])
        expect(result.skipped.map((s) => s.name).sort()).toEqual(['Box', 'Crew'])
        expect(DBState.db.characters).toHaveLength(5)
        const [ann, bob] = [DBState.db.characters[3], DBState.db.characters[4]]
        expect(DBState.db.characterOrder).toEqual(['a', ann.chaId, { ...box, data: ['b', bob.chaId] }, 'g'])
        expect(notices).toHaveLength(1)
        expect(notices[0]).toContain('Duplicated 2 characters.')
        expect(notices[0]).toContain('Box: folder')
        expect(notices[0]).toContain('Crew: group')
        const entries = (DBState.db as unknown as { risutaniumCharMeta: { entries: { chaId: string, log?: unknown[] }[] } }).risutaniumCharMeta.entries
        expect(entries.map((entry) => entry.chaId).sort(), 'one entry per clone, none for a source').toEqual([ann.chaId, bob.chaId].sort())
        for (const entry of entries) {
            expect(entry.log, entry.chaId).toEqual([[expect.any(Number), 'dup']])
        }
    })

    test('T4-N2: a stub is cloned from the full copy read from cold storage; the stub is unchanged and nothing is installed', async () => {
        const stub = makeStub('s', 'Stubby')
        installDb([stub], ['s'])
        const before = JSON.stringify(stub)
        const readCold = vi.fn(async () => fullFor(stub))

        const result = await runBulkDuplicate({ characters: [stub], folders: [] }, { readCold, notify })

        expect(result.cloned).toEqual(['Stubby (copy)'])
        expect(DBState.db.characters).toHaveLength(2)
        const clone = DBState.db.characters[1] as unknown as { globalLore: { content: string }[], coldstorage?: string, chats: unknown[] }
        expect(clone.globalLore[0].content).toBe('cold lore')
        expect(clone.coldstorage).toBeUndefined()
        expect(clone.chats).toHaveLength(1)
        expect(JSON.stringify(stub)).toBe(before)
        expect(DBState.db.characters[0].coldstorage, 'the stub is still a stub in its slot').toBe('unit-s')
    })

    test('T4-N13: a live private character and a stub whose unit is private give no clone and two restricted lines', async () => {
        const live = makeChar('p', 'Priv', { license: 'private' })
        const stub = makeStub('s', 'Stubby')
        installDb([live, stub], ['p', 's'])
        const readCold = vi.fn(async () => fullFor(stub, { license: 'private' }))

        const result = await runBulkDuplicate({ characters: [live, stub], folders: [] }, { readCold, notify })

        expect(result.cloned).toEqual([])
        expect(result.skipped).toEqual([{ name: 'Priv', reason: 'restricted' }, { name: 'Stubby', reason: 'restricted' }])
        expect(DBState.db.characters).toHaveLength(2)
        expect(notices[0]).toContain('Priv: restricted')
        expect(notices[0]).toContain('Stubby: restricted')
    })

    test('T4-N17: a stub whose unit is missing is listed as not loadable and no error alert is shown', async () => {
        const stub = makeStub('s', 'Stubby')
        installDb([stub], ['s'])
        const readCold = vi.fn(async (): Promise<ColdCopyOutcome> => ({ status: 'missing' }))

        const result = await runBulkDuplicate({ characters: [stub], folders: [] }, { readCold, notify })

        expect(result.skipped).toEqual([{ name: 'Stubby', reason: "couldn't be loaded" }])
        expect(DBState.db.characters).toHaveLength(1)
        expect(alertError).not.toHaveBeenCalled()
        expect(notices).toHaveLength(1)
    })

    test('T4-N18: unreadable meta {v:99} still makes the clone and adds one line to the one notice', async () => {
        const a = makeChar('a', 'Ann')
        const unreadable = { v: 99, entries: [{ chaId: 'a', memo: 'm' }] }
        installDb([a], ['a'], unreadable)

        const result = await runBulkDuplicate({ characters: [a], folders: [] }, { notify })

        expect(result.cloned).toEqual(['Ann (copy)'])
        expect(result.metaUnreadable).toBe(true)
        expect(DBState.db.characters).toHaveLength(2)
        expect(notices).toHaveLength(1)
        expect(notices[0]).toContain(language.charMetaBulkUnreadable)
        expect(notices[0]).not.toContain(language.charMetaUnreadable)
        expect((DBState.db as unknown as { risutaniumCharMeta: unknown }).risutaniumCharMeta).toEqual(unreadable)
    })

    test('a run with nothing to report shows no notice', async () => {
        installDb([], [])

        const result = await runBulkDuplicate({ characters: [], folders: [] }, { notify })

        expect(result).toEqual({ cloned: [], skipped: [], metaUnreadable: false })
        expect(notices).toHaveLength(0)
    })
})
