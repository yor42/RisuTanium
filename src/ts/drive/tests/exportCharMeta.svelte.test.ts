/**
 * `risutaniumCharMeta` in a `.bin` export. `SaveLocalBackup` and `SavePartialLocalBackup` run for real over a store2 page
 * that holds the field; the browser writer stand-in keeps every chunk and the database entry is decoded from them through
 * `decodeRisuSave`.
 *
 * - The field travels in the decoded database root, byte-equal, with no prompt that names it, and a page without it
 *   exports a root without it (G2, G3).
 * - The partial `.bin` lists a library thumbnail as an asset, so a stored file is written and a file that is not stored is
 *   reported by name; a thumbnail that is also a character's profile image keeps that label (R5, N33).
 *
 * A passing test says nothing about a native writer or a real store.
 *
 * Titles: `reproducer` fails on the code before the change for the named assertion; `guard` passes before and after.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { writable } from 'svelte/store'
import type { Database } from 'src/ts/storage/database.svelte'

//#region module mocks

const platformBox = vi.hoisted(() => {
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true })
    return { isTauri: false }
})

/** What the writer stand-in is handed, kept by reference. */
const sink = vi.hoisted(() => ({
    chunks: [] as Uint8Array[],
    closedFile: null as Uint8Array | null,
}))

const forageKeysMock = vi.hoisted(() => vi.fn(async (): Promise<string[]> => []))
const forageGetItemMock = vi.hoisted(() => vi.fn(async (_key: string): Promise<Uint8Array | null> => null))
const forageSetItemMock = vi.hoisted(() => vi.fn(async (_key: string, _data: Uint8Array): Promise<void> => {}))
const getDatabaseMock = vi.hoisted(() => vi.fn(() => ({}) as unknown as Database))
const alertConfirmMock = vi.hoisted(() => vi.fn(async (_message: string) => true))
const alertErrorMock = vi.hoisted(() => vi.fn())
const saveDialogMock = vi.hoisted(() => vi.fn(async (): Promise<string | null> => 'backup-output.bin'))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => { }),
            removeItem: vi.fn(async () => { }),
            keys: vi.fn(async () => []),
        }),
    },
}))

vi.mock(import('src/ts/platform'), () => ({
    get isTauri() { return platformBox.isTauri },
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))

vi.mock('@tauri-apps/plugin-fs', () => ({
    BaseDirectory: { AppData: 0, Download: 1 },
    writeFile: vi.fn(async () => { }),
    readFile: vi.fn(async () => {
        throw new Error('the Tauri backend is not under test')
    }),
    readDir: vi.fn(async () => []),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(async () => { }),
    remove: vi.fn(async () => { }),
}))

vi.mock('@tauri-apps/plugin-process', () => ({
    relaunch: vi.fn(async () => { }),
}))

vi.mock('@tauri-apps/plugin-dialog', () => ({
    save: saveDialogMock,
}))

vi.mock('src/ts/vendor/streamSaver', () => ({
    default: {
        useBlobFallback: false,
        createWriteStream: () => ({
            ready: Promise.resolve(),
            writable: {
                getWriter: () => ({
                    write: async (chunk: Uint8Array) => {
                        sink.chunks.push(chunk)
                    },
                    close: async () => {
                        const file = new Uint8Array(sink.chunks.reduce((n, chunk) => n + chunk.length, 0))
                        let offset = 0
                        for (const chunk of sink.chunks) {
                            file.set(chunk, offset)
                            offset += chunk.length
                        }
                        sink.closedFile = file
                    },
                }),
            },
        }),
    },
}))

vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: getDatabaseMock,
    setDatabase: vi.fn(),
    presetTemplate: { name: 'test-preset' },
    defaultSdDataFunc: vi.fn(() => ({})),
    appVer: 'test',
    appSubVer: 'test',
    getCurrentCharacter: vi.fn(),
}) as unknown as typeof import('src/ts/storage/database.svelte'))

vi.mock(import('src/ts/stores.svelte'), () => ({
    DBState: { db: {} as unknown as Database },
    selectedCharID: writable(-1),
    selIdState: { selId: -1 },
    alertStore: writable({ type: 'none', msg: '' }),
    MobileGUI: writable(false),
    botMakerMode: writable(false),
    loadedStore: writable(false),
    LoadingStatusState: { text: '' },
    ReloadGUIPointer: writable(0),
    bodyIntercepterStore: writable(null),
    savingStoppedReason: writable(null),
    CharEmotion: writable({}),
    MobileGUIStack: writable([]),
    OpenRealmStore: writable(null),
}) as unknown as typeof import('src/ts/stores.svelte'))

vi.mock(import('src/ts/process/index.svelte'), () => ({
    doingChat: writable(false),
}) as unknown as typeof import('src/ts/process/index.svelte'))

vi.mock(import('src/ts/alert'), () => ({
    alertClear: vi.fn(),
    alertConfirm: alertConfirmMock,
    alertError: alertErrorMock,
    alertWait: vi.fn(),
    alertMd: vi.fn(),
    alertNormal: vi.fn(),
    alertSelect: vi.fn(),
    alertToast: vi.fn(),
    alertInput: vi.fn(),
    alertNormalWait: vi.fn(),
    alertAddCharacter: vi.fn(),
    alertStore: writable({ type: 'none', msg: '' }),
    waitAlert: vi.fn(async () => { }),
}))

vi.mock(import('src/ts/util'), () => ({
    changeFullscreen: vi.fn(),
    checkNullish: vi.fn((v: unknown) => v === null || v === undefined),
    sleep: vi.fn(async () => { }),
    sleepForever: vi.fn(async () => { }),
    findCharacterbyId: vi.fn(),
    findCharacterIndexbyId: vi.fn(() => -1),
    getUserName: vi.fn(() => 'User'),
    selectMultipleFile: vi.fn(),
    selectSingleFile: vi.fn(),
}) as unknown as typeof import('src/ts/util'))

vi.mock('@tauri-apps/api/core', () => ({
    convertFileSrc: vi.fn((p: string) => p),
    invoke: vi.fn(async () => undefined),
}))

vi.mock('@tauri-apps/api/path', () => ({
    appDataDir: vi.fn(async () => '/appdata'),
    join: vi.fn(async (...p: string[]) => p.join('/')),
    basename: vi.fn(async (p: string) => p.split('/').pop()),
}))

vi.mock('@tauri-apps/plugin-shell', () => ({
    open: vi.fn(async () => { }),
}))

vi.mock('@tauri-apps/api/webviewWindow', () => ({
    getCurrentWebviewWindow: vi.fn(() => ({
        listen: vi.fn(),
        setTitle: vi.fn(),
    })),
}))

vi.mock('@tauri-apps/plugin-http', () => ({
    fetch: vi.fn(async () => new Response(null, { status: 404 })),
}))

vi.mock('@tauri-apps/api/event', () => ({
    listen: vi.fn(async () => vi.fn()),
}))

vi.mock(import('src/ts/update'), () => ({
    checkRisuUpdate: vi.fn(async () => { }),
}))

vi.mock(import('src/ts/plugins/plugins.svelte'), () => ({
    loadPlugins: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/plugins/plugins.svelte'))

vi.mock(import('src/ts/parser/parser.svelte'), () => ({
    hasher: vi.fn((s: string) => s),
    parseMarkdownSafe: vi.fn(),
}) as unknown as typeof import('src/ts/parser/parser.svelte'))

vi.mock(import('src/ts/characterCards'), () => ({
    characterURLImport: vi.fn(),
    importCharacter: vi.fn(),
    hubURL: 'https://example.invalid',
}) as unknown as typeof import('src/ts/characterCards'))

vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), () => ({
    registerDbChangeEffects: vi.fn(),
}) as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte'))

vi.mock(import('src/ts/storage/autoStorage'), () => ({
    AutoStorage: class {
        realStorage: unknown = undefined
        getItem = forageGetItemMock
        setItem = forageSetItemMock
        keys = forageKeysMock
        removeItem = vi.fn(async () => { })
    },
}) as unknown as typeof import('src/ts/storage/autoStorage'))

vi.mock(import('src/ts/gui/animation'), () => ({
    updateAnimationSpeed: vi.fn(),
}) as unknown as typeof import('src/ts/gui/animation'))

vi.mock(import('src/ts/gui/colorscheme'), () => ({
    updateColorScheme: vi.fn(),
    updateTextThemeAndCSS: vi.fn(),
}) as unknown as typeof import('src/ts/gui/colorscheme'))

vi.mock(import('src/ts/observer.svelte'), () => ({
    startObserveDom: vi.fn(),
}) as unknown as typeof import('src/ts/observer.svelte'))

vi.mock(import('src/ts/gui/guisize'), () => ({
    updateGuisize: vi.fn(),
}) as unknown as typeof import('src/ts/gui/guisize'))

vi.mock(import('src/ts/characters'), () => ({
    updateLorebooks: vi.fn((v: unknown) => v),
}) as unknown as typeof import('src/ts/characters'))

vi.mock(import('src/ts/hotkey'), () => ({
    initMobileGesture: vi.fn(),
}) as unknown as typeof import('src/ts/hotkey'))

vi.mock(import('src/ts/process/modules'), () => ({
    moduleUpdate: vi.fn(async () => { }),
}) as unknown as typeof import('src/ts/process/modules'))

//#endregion

//#region the legacy OPFS stand-in

class MockNotFoundError extends Error {
    name = 'NotFoundError'
}

const mockDirectoryHandle = {
    async getFileHandle(name: string) {
        throw new MockNotFoundError("not found: " + name)
    },
    async removeEntry() { },
    entries() {
        return {
            [Symbol.asyncIterator]() {
                return {
                    async next() {
                        return { done: true as const, value: undefined }
                    },
                }
            },
        }
    },
}
Object.defineProperty(globalThis.navigator, 'storage', {
    configurable: true,
    value: {
        getDirectory: async () => mockDirectoryHandle,
    },
})

//#endregion

import { SaveLocalBackup, SavePartialLocalBackup, type BackupExportOptions, type ExportOutcome } from 'src/ts/drive/backuplocal'
import { dbWriteLock } from 'src/ts/globalApi.svelte'
import { injectAppStore } from 'src/ts/storage/store/appStore'
import { createForageBackedStore } from 'src/ts/storage/tests/forageBackedStore'
import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import { assembleDatabase } from 'src/ts/storage/store2/codec'
import { previousOfTree } from 'src/ts/storage/store2/previousOfTree'
import { createResidency } from 'src/ts/storage/store2/residency'
import { registerResidency, resetResidencyForTest } from 'src/ts/storage/store2/residencyActive'
import { createSaveEncoder } from 'src/ts/storage/store2/saveEncoder'
import { readTreeBytes } from 'src/ts/storage/store2/treeBytes'
import { decodeRisuSave } from 'src/ts/storage/risuSave'
import { createClock, seedTree, testEnv } from 'src/ts/storage/tests/store2SaveKit'
import { buildSmall, fakeLists, seededEnv, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'

//#region helpers

const decoder = new TextDecoder()
const NOW = 1_700_000_000_000

const THUMB = 'assets/metathumb0123456789.jpg'
const EXTRA = 'assets/metaextra0123456789.png'

interface WrittenEntry {
    name: string
    data: Uint8Array
}

/** The entries of a container, in order: a name length, the name, a data length and the data, each length 32 bits little-endian. */
function entriesOf(bytes: Uint8Array): WrittenEntry[] {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const entries: WrittenEntry[] = []
    let offset = 0
    while (offset + 4 <= bytes.length) {
        const nameLength = view.getUint32(offset, true)
        offset += 4
        const name = decoder.decode(bytes.subarray(offset, offset + nameLength))
        offset += nameLength
        const dataLength = view.getUint32(offset, true)
        offset += 4
        entries.push({ name, data: bytes.subarray(offset, offset + dataLength) })
        offset += dataLength
    }
    return entries
}

/** msgpackr under Node rejects strings of 64 or more characters, so the fixture keeps them short. */
function shortened(value: unknown): unknown {
    if (typeof value === 'string') {
        return value.slice(0, 50)
    }
    if (Array.isArray(value)) {
        return value.map(shortened)
    }
    if (typeof value === 'object' && value !== null) {
        return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, shortened(inner)]))
    }
    return value
}

/** A store2 page of `count` resident characters; `edit` changes the fixture before it is seeded. */
async function pageOf(count: number, edit: (fixture: Obj) => void): Promise<Database> {
    const memory = createMemoryBackend()
    const clock = createClock()
    const env = testEnv(clock, 4242)
    const shaped = shortened(buildSmall(count)) as Obj
    edit(shaped)
    const fixture = shaped as unknown as Database
    const seeded = await seedTree(memory, JSON.parse(JSON.stringify(fixture)) as Database, env, fakeLists)
    const read = await readTreeBytes(memory, seeded.manifestKey)
    if (read.status !== 'ok') {
        throw new Error(`The seeded tree read ${read.status}.`)
    }
    const db = assembleDatabase(read.tree.manifest, read.tree.source)
    const previous = previousOfTree(read.tree)
    const context = { lists: fakeLists, env: seededEnv(77), encoder: createSaveEncoder({ previous, lists: fakeLists, env: seededEnv(77), now: () => NOW }) }
    registerResidency(createResidency({ backend: memory, context }))
    getDatabaseMock.mockImplementation(() => db)
    return db
}

type Runner = (options?: BackupExportOptions) => Promise<ExportOutcome>

/** The database entry of the written file, decoded. */
async function exportedRoot(): Promise<Record<string, unknown>> {
    const entry = entriesOf(sink.closedFile as Uint8Array).find((candidate) => candidate.name === 'database.risudat')
    if (!entry) {
        throw new Error('the export wrote no database entry')
    }
    return await decodeRisuSave(entry.data) as unknown as Record<string, unknown>
}

function writtenNames(): string[] {
    return entriesOf(sink.closedFile as Uint8Array).map((entry) => entry.name)
}

/** The chaIds of the page's characters, in slot order. */
function idsOf(fixture: Obj): string[] {
    return (fixture.characters as Obj[]).map((slot) => String(slot.chaId))
}

/** Makes `key` a stored asset of the page: listed by the store and readable. */
function store(...keys: string[]): void {
    forageKeysMock.mockImplementation(async () => keys)
    forageGetItemMock.mockImplementation(async (key) => keys.includes(key) ? new Uint8Array([1, 2, 3]) : null)
}

//#endregion

beforeEach(() => {
    platformBox.isTauri = false
    sink.chunks.length = 0
    sink.closedFile = null
    forageKeysMock.mockReset()
    forageGetItemMock.mockReset()
    forageSetItemMock.mockClear()
    alertConfirmMock.mockReset()
    alertConfirmMock.mockImplementation(async () => true)
    alertErrorMock.mockClear()
    saveDialogMock.mockReset()
    saveDialogMock.mockImplementation(async () => 'backup-output.bin')
    resetResidencyForTest()
    forageKeysMock.mockImplementation(async () => [])
    forageGetItemMock.mockImplementation(async () => null)
    forageSetItemMock.mockImplementation(async () => { })
    injectAppStore(createForageBackedStore({
        getItem: async (key) => forageGetItemMock(key),
        setItem: async (key, value) => { await forageSetItemMock(key, value) },
        keys: async () => [...(await forageKeysMock())],
        removeItem: async () => { },
    }))
    getDatabaseMock.mockImplementation(() => ({}) as unknown as Database)
    vi.spyOn(console, 'log').mockImplementation(() => { })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(dbWriteLock, 'acquire').mockResolvedValue(() => { })
})

afterEach(() => {
    resetResidencyForTest()
    vi.restoreAllMocks()
})

/** The value a writer produces for one thumbnail: `{ v: 1, entries: [{ chaId, thumb }] }`. */
const metaOf = (chaId: string, thumb: string): Obj => ({ v: 1, entries: [{ chaId, thumb }] })

describe.each([
    ['SaveLocalBackup', SaveLocalBackup as Runner],
    ['SavePartialLocalBackup', SavePartialLocalBackup as Runner],
])('%s of a store2 page that holds risutaniumCharMeta', (_name, run) => {
    test('G2 guard: the field is in the decoded database root, byte-equal, and no prompt names it', async () => {
        let meta: Obj = {}
        await pageOf(2, (fixture) => {
            meta = { v: 1, entries: [{ chaId: idsOf(fixture)[0], memo: 'a note', thumb: THUMB, log: [[1_700_000_000_000, 'import', 3]] }], imports: { cmv5: { done: 1_700_000_000_000 } } }
            fixture.risutaniumCharMeta = meta
        })
        store(THUMB)

        const outcome = await run({ mode: 'inline' })

        expect(outcome).toMatchObject({ status: 'saved' })
        expect((await exportedRoot()).risutaniumCharMeta).toEqual(meta)
        const prompts = alertConfirmMock.mock.calls.map((call) => String(call[0]))
        expect(prompts.some((message) => /risutaniumCharMeta|memo/i.test(message))).toBe(false)
        expect(alertErrorMock).not.toHaveBeenCalled()
    }, 120_000)

    test('G2 guard: a value this build cannot read travels as it is', async () => {
        const unreadable = { v: 99, entries: [{ chaId: 'x', thumb: THUMB, x: 1 }] }
        await pageOf(2, (fixture) => { fixture.risutaniumCharMeta = unreadable })
        store(THUMB)

        await run({ mode: 'inline' })

        expect((await exportedRoot()).risutaniumCharMeta).toEqual(unreadable)
    }, 120_000)

    test('G3 guard: a page without the field exports a root without it', async () => {
        await pageOf(2, () => { })

        await run({ mode: 'inline' })

        expect('risutaniumCharMeta' in await exportedRoot()).toBe(false)
    }, 120_000)
})

describe('SavePartialLocalBackup lists a library thumbnail as an asset', () => {
    test('R5 reproducer: a stored thumbnail is written into the file', async () => {
        await pageOf(2, (fixture) => { fixture.risutaniumCharMeta = metaOf(idsOf(fixture)[0], THUMB) })
        store(THUMB)

        const outcome = await SavePartialLocalBackup({ mode: 'inline' })

        expect(outcome).toMatchObject({ status: 'saved' })
        expect(writtenNames()).toContain(THUMB.slice('assets/'.length))
    }, 120_000)

    test('N33: a thumbnail that is also a character\'s profile image keeps the "Profile Image" label', async () => {
        await pageOf(2, (fixture) => {
            const [a] = idsOf(fixture);
            (fixture.characters as Obj[])[0].image = THUMB
            fixture.risutaniumCharMeta = metaOf(a, THUMB)
        })

        const outcome = await SavePartialLocalBackup({ mode: 'inline' })

        expect(outcome).toMatchObject({ status: 'saved' })
        const notice = outcome.status === 'saved' ? outcome.notices.join('\n') : ''
        expect(notice).toContain(`**Profile Image** (from *Small 0*)`)
        expect(notice).not.toContain('Library Thumbnail')
        expect(outcome.status === 'saved' && outcome.omitted.assets).toEqual([THUMB])
    }, 120_000)

    test('N33: a thumbnail only the meta names, not stored, is reported as a "Library Thumbnail" of the slot that carries it', async () => {
        await pageOf(2, (fixture) => { fixture.risutaniumCharMeta = metaOf(idsOf(fixture)[1], THUMB) })

        const outcome = await SavePartialLocalBackup({ mode: 'inline' })

        const notice = outcome.status === 'saved' ? outcome.notices.join('\n') : ''
        expect(notice).toContain(`**Library Thumbnail** (from *Small 1*)`)
        expect(outcome.status === 'saved' && outcome.omitted.assets).toEqual([THUMB])
    }, 120_000)

    test('N33: a path of a value this build cannot read is reported under the name "Character"', async () => {
        await pageOf(2, (fixture) => { fixture.risutaniumCharMeta = { v: 99, entries: [{ chaId: idsOf(fixture)[0], thumb: THUMB, x: { pic: EXTRA } }] } })

        const outcome = await SavePartialLocalBackup({ mode: 'inline' })

        const notice = outcome.status === 'saved' ? outcome.notices.join('\n') : ''
        expect(notice).toContain(`**Library Thumbnail** (from *Character*)`)
        expect(outcome.status === 'saved' && [...outcome.omitted.assets].sort()).toEqual([THUMB, EXTRA].sort())
    }, 120_000)

    test('G9 guard: a memo that only looks like a path adds no asset', async () => {
        await pageOf(1, (fixture) => {
            fixture.risutaniumCharMeta = { v: 1, entries: [{ chaId: idsOf(fixture)[0], memo: 'assets/a.png and more' }] }
        })

        const outcome = await SavePartialLocalBackup({ mode: 'inline' })

        expect(outcome).toMatchObject({ status: 'saved' })
        expect(outcome.status === 'saved' && outcome.omitted.assets).toEqual([])
    }, 120_000)
})
