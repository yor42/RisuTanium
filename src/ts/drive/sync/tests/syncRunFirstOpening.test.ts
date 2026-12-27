// @vitest-environment node
/**
 * `syncRun` after a real first opening: the characters are written by the store2 encoder, PC A pulls them, opens them with the
 * real `changeChar` and saves through the real committer. An opening alone uploads nothing; an edit beside it uploads.
 * Synthetic data only. "Guard" marks a row that holds with and without the judge.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/process/chatOrigin', () => ({ isWriting: () => false }))
vi.mock('src/ts/storage/dbChangeEffects.svelte', () => ({ markIdentitySeen: vi.fn() }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }), config: vi.fn() } }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} }, selectedCharID: writable(-1), selIdState: { selId: -1 }, CharEmotion: writable({}),
        alertStore: writable({ type: 'none', msg: '' }), MobileGUI: writable(false), loadedStore: writable(false),
        OpenRealmStore: writable(false), PlaygroundStore: writable(0), settingsOpen: writable(false),
        ReloadGUIPointer: writable(0), ReloadChatPointer: writable({}),
    }
})
vi.mock('src/ts/globalApi.svelte', () => ({
    AppendableBuffer: class {}, changeChatTo: vi.fn(), afterNextSaveCommit: vi.fn(), isSaveClean: () => true,
    checkCharOrder: vi.fn(), downloadFile: vi.fn(), getFileSrc: vi.fn(), pickedAssetLimitBytes: vi.fn(),
    requiresFullEncoderReload: { state: false },
}))
vi.mock('src/ts/storage/database.svelte', async () => {
    const { DBState } = await import('src/ts/stores.svelte')
    const live = DBState as unknown as { db: { characters?: unknown[] } }
    return {
        getDatabase: vi.fn(() => live.db), setDatabase: vi.fn(), presetTemplate: { name: 't' }, saveImage: vi.fn(),
        defaultSdDataFunc: vi.fn(() => []), getCurrentChat: vi.fn(),
        getCharacterByIndex: vi.fn((i: number) => live.db.characters?.[i]),
        setCharacterByIndex: vi.fn((i: number, c: unknown) => { (live.db.characters as unknown[])[i] = c }),
    }
})
vi.mock('src/ts/util', () => ({
    checkNullish: vi.fn((v: unknown) => v === null || v === undefined), findCharacterbyId: vi.fn(),
    findCharacterIndexbyId: vi.fn(() => -1), getUserName: vi.fn(() => 'User'), selectMultipleFile: vi.fn(), selectSingleFile: vi.fn(),
}))
vi.mock('src/ts/media', () => ({ getImageType: vi.fn() }))
vi.mock('src/ts/media/avatarThumb', () => ({ getAvatarThumbSrc: vi.fn(), isThumbEligible: vi.fn(() => false) }))
vi.mock('src/ts/process/inlayScreen', async () => await import('src/ts/process/inlayScreenFill'))
vi.mock('src/ts/parser/parser.svelte', () => ({ parseMarkdownSafe: vi.fn(), sanitizeMarkdownSafe: vi.fn(), hasher: vi.fn((s: string) => s) }))
vi.mock('src/ts/translator/translator', () => ({ translateHTML: vi.fn() }))
vi.mock('src/ts/process/index.svelte', async () => { const { writable } = await import('svelte/store'); return { doingChat: writable(false) } })
vi.mock('src/ts/characterCards', () => ({ importCharacter: vi.fn() }))
vi.mock('src/ts/pngChunk', () => ({ PngChunk: class {} }))
// The store2 branch of readColdStorageItem, restated.
vi.mock('src/ts/process/coldstorage.svelte', async () => {
    const { getResidency, noteResidencyRead } = await import('src/ts/storage/store2/residencyActive')
    return {
        readColdStorageItem: async (key: string) => {
            const read = await getResidency()!.readCharacter(key)
            if (read.status === 'error') {
                return { status: 'error', error: read.error }
            }
            const result = { status: 'ok' as const, value: read.value }
            noteResidencyRead(result, read)
            return result
        },
    }
})
vi.mock('src/ts/storage/characterSaveMarks', () => ({ markCharacterForSave: vi.fn() }))

import { changeChar, characterFormatUpdate } from 'src/ts/characters'
import { DBState, selectedCharID } from 'src/ts/stores.svelte'
import { resetRetainedForTest } from 'src/ts/process/coldRetained'
import { assembleCharacter, assembleDatabase, stubFromEntry } from 'src/ts/storage/store2/codec'
import { classifyCommitRead } from 'src/ts/storage/store2/commitKey'
import { createListDerivation } from 'src/ts/storage/store2/lists/derive'
import { previousOfTree } from 'src/ts/storage/store2/previousOfTree'
import { createResidency } from 'src/ts/storage/store2/residency'
import { registerResidency, resetResidencyForTest } from 'src/ts/storage/store2/residencyActive'
import { createSaveEncoder } from 'src/ts/storage/store2/saveEncoder'
import { readTreeBytes } from 'src/ts/storage/store2/treeBytes'
import { buildLegacyCases, buildSmall, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'
import { committerOf, createClock, testEnv } from 'src/ts/storage/tests/store2/commitFixtures'
import { clearLandedPageForTests } from '../pullCommit'
import { didOf, syncedWorld, type RunWorld } from './syncNativeFake'

type Backend = RunWorld['a']['backend']
interface Store {
    characters: Obj[]
    characterOrder: unknown[]
}
const live = DBState as unknown as { db: Store }
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

let seeds = 500

beforeEach(() => {
    resetResidencyForTest()
    resetRetainedForTest()
    selectedCharID.set(-1)
})
afterEach(() => clearLandedPageForTests())

/** The current tree of `backend` with the characters of `stubIds` archived, ready to be saved through the real encoder. */
async function boot(backend: Backend, stubIds: readonly string[] = []) {
    const clock = createClock()
    const committer = committerOf(backend, clock, ++seeds)
    const commit = classifyCommitRead(await backend.readCommit())
    if (commit.status !== 'parsed' || commit.value.current === null) {
        throw new Error('The commit key names no current manifest.')
    }
    const read = await readTreeBytes(backend, commit.value.current.key, {
        resident: input => new Set(input.entries.filter(entry => !stubIds.includes(entry.chaId)).map(entry => entry.u)),
    })
    if (read.status !== 'ok') {
        throw new Error(`The tree read ${read.status}.`)
    }
    const db = assembleDatabase(read.tree.manifest, read.tree.source, {
        character: (entry, units) => (stubIds.includes(entry.chaId) ? stubFromEntry(entry) : assembleCharacter(entry, units)),
    }) as unknown as Store
    const env = testEnv(clock, ++seeds)
    const lists = createListDerivation()
    const encoder = createSaveEncoder({ previous: previousOfTree(read.tree), lists, env })
    registerResidency(createResidency({ backend, context: { encoder, lists, env } }))
    live.db = db
    const save = async (): Promise<void> => {
        const marked = new Set<string>(live.db.characters.filter(cha => !cha.coldstorage).map(cha => cha.chaId as string))
        const plan = await encoder.plan(live.db as never, { marked, modules: false, whole: false })
        const result = await committer.commit(await committer.readCommit(), plan.commitRequest())
        if (result.status !== 'committed') {
            throw new Error(`The save ended ${result.status}.`)
        }
        plan.acknowledge()
    }
    return { db, save }
}

/** Writes `characters` into the store, as they are, through the real encoder. */
async function write(backend: Backend, characters: Obj[]): Promise<void> {
    const { save } = await boot(backend)
    live.db.characters = clone(characters)
    live.db.characterOrder = characters.map(cha => cha.chaId)
    await save()
}

/** A folder both PCs hold `characters` of: B writes and uploads them, A pulls them. */
async function worldWith(characters: Obj[]): Promise<RunWorld> {
    const world = await syncedWorld()
    await world.pushOnB(async b => { await write(b.backend, characters) })
    expect(didOf(await world.sync()).action).toBe('pulled')
    clearLandedPageForTests()
    return world
}

const indexOf = (chaId: unknown): number => live.db.characters.findIndex(cha => cha.chaId === chaId)

/** Opens `chaId` on PC A, with `edit` made to the loaded data afterwards, and saves. */
async function openOnA(world: RunWorld, chaId: unknown, stubIds: readonly string[] = [], edit: (cha: Obj) => void = () => {}): Promise<void> {
    const { save } = await boot(world.a.backend, stubIds)
    // A first save settles what a first write of a booted tree changes, before the opening is measured.
    await save()
    await changeChar(indexOf(chaId))
    edit(live.db.characters[indexOf(chaId)])
    await save()
    selectedCharID.set(-1)
}

const characters = (): Obj[] => (clone(buildSmall(6).characters) as unknown as Obj[]).map(cha => {
    delete cha.additionalAssets
    return cha
})

const group = (members: Obj[]): Obj => ({
    type: 'group', chaId: 'group-1', name: 'G', characters: members.map(member => member.chaId),
    chats: [{ id: 'group-chat', message: [], note: '', name: 'c', localLore: [] }], chatPage: 0, firstMessage: '', globalLore: [], image: '',
})

/** A character as an earlier opening left it. */
const formatted = (cha: Obj): Obj => clone(characterFormatUpdate(clone(cha) as never)) as unknown as Obj

interface Scene {
    readonly characters: Obj[]
    readonly target: unknown
    readonly stubs: readonly string[]
}

const SCENES: Record<string, () => Scene> = {
    'never formatted, resident': () => {
        const [a, b] = characters()
        return { characters: [a, b], target: a.chaId, stubs: [] }
    },
    'never formatted, archived': () => {
        const [a, b] = characters()
        return { characters: [a, b], target: a.chaId, stubs: [a.chaId as string] }
    },
    'a group never opened, with archived members, one of them opened before': () => {
        const [a, unopened] = characters()
        const b = formatted(unopened)
        return { characters: [group([a, b]), a, b], target: 'group-1', stubs: [a.chaId as string, b.chaId as string] }
    },
}

describe('A6: a first opening uploads nothing', () => {
    test.each(Object.keys(SCENES))('%s: unchanged, no new root', async label => {
        const scene = SCENES[label]()
        const world = await worldWith(scene.characters)
        const roots = [...world.native.roots.keys()]

        await openOnA(world, scene.target, scene.stubs)

        const did = didOf(await world.sync())
        expect(did.action).toBe('unchanged')
        expect([...world.native.roots.keys()]).toEqual(roots)
    })

    test.each(Object.keys(SCENES))('%s: a real edit on the other PC is pulled without a question', async label => {
        const scene = SCENES[label]()
        const world = await worldWith(scene.characters)
        await openOnA(world, scene.target, scene.stubs)
        const target = await world.pushOnB(async b => {
            await write(b.backend, scene.characters.map((cha, at) => (at === 0 ? { ...cha, name: 'renamed' } : cha)))
        })

        const did = didOf(await world.sync())

        expect(did.action).toBe('pulled')
        expect(world.native.record?.base?.snapId).toBe(target)
    })

    // Holds without the first-opening part of the judge, since opening this one fills nothing.
    test('an archived character that was formatted before', async () => {
        const [a, b] = characters()
        const world = await worldWith([formatted(a), b])

        await openOnA(world, a.chaId, [a.chaId as string])

        expect(didOf(await world.sync()).action).toBe('unchanged')
    })
})

const chatsOf = (cha: Obj): Obj[] => cha.chats as Obj[]

const EDITS: Record<string, (cha: Obj) => void> = {
    description: cha => { cha.desc = 'edited' },
    message: cha => { (chatsOf(cha)[0].message as Obj[])[0].data = 'edited' },
    'greeting swipe': cha => { chatsOf(cha)[0].fmIndex = 0 },
    'chat name': cha => { chatsOf(cha)[0].name = 'edited' },
    'lore text': cha => { (cha.globalLore as Obj[])[0].content = 'edited' },
    trash: cha => { cha.trashTime = 1_750_000_000_000 },
    'deleted chat': cha => { chatsOf(cha).pop() },
    picture: cha => { cha.image = 'assets/other.png' },
}

describe('A7: an edit beside a first opening uploads (guard)', () => {
    test.each(Object.keys(EDITS))('%s: pushed', async label => {
        const [a, b] = characters()
        const world = await worldWith([a, b])

        await openOnA(world, a.chaId, [], EDITS[label])

        expect(didOf(await world.sync()).action).toBe('pushed')
    })
})

/** The legacy shapes whose first opening writes more than the judge allows. */
const CHANGED = new Set([
    'postHistoryInstructions', 'chatPage-negative', 'chatPage-null', 'chatPage-fraction', 'empty-chats', 'chats-absent', 'chat-missing-id',
])

describe('every legacy character shape, opened for real', () => {
    test.each(buildLegacyCases().map(entry => [entry.label, entry.character] as const))('%s', async (label, character) => {
        const held = clone(character)
        const world = await worldWith([held])

        await openOnA(world, held.chaId)

        expect(didOf(await world.sync()).action).toBe(CHANGED.has(label) ? 'pushed' : 'unchanged')
    })
})
