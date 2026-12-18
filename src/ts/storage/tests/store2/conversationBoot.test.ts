import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        loadedStore: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/platform'), () => ({
    isTauri: false,
    isNodeServer: false,
    isIOS: () => false,
}) as unknown as typeof import('src/ts/platform'))
vi.mock(import('src/ts/process/index.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return { doingChat: writable(false) } as unknown as typeof import('src/ts/process/index.svelte')
})
vi.mock(import('src/ts/alert'), () => ({
    alertError: vi.fn(),
    alertConfirm: vi.fn(async () => true),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/storage/dbChangeEffects.svelte'), () => ({
    markIdentitySeen: vi.fn(),
}) as unknown as typeof import('src/ts/storage/dbChangeEffects.svelte'))
vi.mock(import('src/ts/characters'), () => ({
    characterFormatUpdate: vi.fn(),
}) as unknown as typeof import('src/ts/characters'))
vi.mock(import('src/ts/storage/store/appStore'), () => ({
    getAppStore: vi.fn(async () => ({
        read: async () => ({ bytes: null, version: null }),
        has: async () => false,
    })),
}) as unknown as typeof import('src/ts/storage/store/appStore'))

import { FRAME_HEADER_BYTES, keyOfRef, readUnit, UNIT_TYPE, type ConversationPage } from 'src/ts/storage/store2/format'
import { COMMIT_KEY } from 'src/ts/storage/store2/format/keys'
import type { Database } from 'src/ts/storage/database.svelte'
import { getPageStorageMode, resetPageStorageModeForTests } from 'src/ts/storage/pageStorageMode'
import { resetStore2BootForTest, type Store2BootResult } from 'src/ts/storage/store2/bootActive'
import { classifyCommitRead } from 'src/ts/storage/store2/commitKey'
import { markLiveKeys } from 'src/ts/storage/store2/gc/mark'
import { resetResidencyForTest } from 'src/ts/storage/store2/residencyActive'
import { getActiveStore2Save, resetStore2SaveForTest } from 'src/ts/storage/store2/saveActive'
import { readTreeBytes } from 'src/ts/storage/store2/treeBytes'
import { resetRetainedForTest } from 'src/ts/process/coldRetained'
import { createMemoryBackend, type MemoryBackend } from 'src/ts/storage/store2/backend'
import type { Store2Backend } from 'src/ts/storage/store2/backend/types'
import { bootThroughDispatch, createClock, seedTree, testEnv } from '../store2SaveKit'
import { asDatabase, fakeLists, type Obj } from './codecFixtures'
import { conversation, dbWith, plain, reframed, seedReframed, turn, type Edit } from './conversationFixtures'
import { isPlaceholder, type SavedConversation } from 'src/ts/process/utility/conversations/conversationModel'

/**
 * Damaged saved Utility conversations at boot (#1266 S1, T31, T4, T40). A conversation unit that is missing or damaged is
 * `kept`: the boot asks nothing, the conversation opens as a placeholder that names the stored units, and every later pass,
 * the collection mark and a re-boot keep those units. Every case boots through the real dispatch over an in-memory
 * backend (a boot that asked a question would answer 'stopped', because the kit declines every question).
 */

const IDS = ['A', 'B', 'C'] as const

function convs(): Obj[] {
    return IDS.map(id => conversation(id, [turn(`${id}1`, 'user', `ask ${id}`), turn(`${id}2`, 'assistant', `answer ${id}`)], { title: `Title ${id}` }))
}

interface World {
    memory: MemoryBackend
    manifestKey: string
    keyOf: (identity: string) => string
    tree: Awaited<ReturnType<typeof seedTree>>['tree']
}

async function seedWorld(build: (tree: World['tree']) => { edits: Edit[] } | null = () => null, list: Obj[] = convs()): Promise<World> {
    const memory = createMemoryBackend()
    const env = testEnv(createClock(), 4242)
    const source = dbWith(list)
    const database = JSON.parse(JSON.stringify(source)) as Database
    const seeded = await seedTree(memory, database, env, fakeLists)
    const keyOf = (identity: string): string => {
        const unit = seeded.tree.units.find(candidate => candidate.identity === identity)
        if (unit === undefined) {
            throw new Error(`No unit ${identity} in the tree.`)
        }
        return unit.key
    }
    const edits = build(seeded.tree)
    if (edits !== null) {
        // The same units and manifest key, re-framed, in a store of their own with a commit key that names them.
        const fresh = createMemoryBackend()
        await seedReframed(fresh, seeded.tree, reframed(seeded.tree, edits.edits), testEnv(createClock(), 4243))
        return { memory: fresh, manifestKey: seeded.manifestKey, keyOf, tree: seeded.tree }
    }
    return { memory, manifestKey: seeded.manifestKey, keyOf, tree: seeded.tree }
}

function flip(world: World, key: string): void {
    const bytes = new Uint8Array(world.memory.snapshot().get(key) as Uint8Array)
    bytes[FRAME_HEADER_BYTES + 1] ^= 0xff
    world.memory.poke(key, bytes)
}

function opened(result: Store2BootResult): Extract<Store2BootResult, { kind: 'store2' }> {
    if (result.kind !== 'store2') {
        throw new Error(`The boot answered ${result.kind}.`)
    }
    return result
}

const listOf = (database: Database): SavedConversation[] => (database as unknown as { utilityConversations?: SavedConversation[] }).utilityConversations ?? []

function resetPage(): void {
    resetStore2SaveForTest()
    resetResidencyForTest()
    resetStore2BootForTest()
    resetPageStorageModeForTests()
    resetRetainedForTest()
}

beforeEach(() => {
    vi.clearAllMocks()
    resetPage()
})

afterEach(() => {
    resetPage()
})

async function readOk(world: World) {
    const read = await readTreeBytes(world.memory, world.manifestKey)
    if (read.status !== 'ok') {
        throw new Error(`The read is ${read.status}.`)
    }
    return read
}

/** One pass through the active save context, committed and acknowledged; answers the manifest key now current and the pass's skipped items. */
async function pass(database: Database, memory: MemoryBackend): Promise<{ current: string, skipped: number, carried: number }> {
    const context = getActiveStore2Save()
    const committer = context?.session.committer
    if (context === null || context.encoder === undefined || committer === null || committer === undefined) {
        throw new Error('No save context.')
    }
    const plan = await context.encoder.plan(database, { marked: new Set<string>(), modules: false, whole: false })
    const result = await committer.commit(await committer.readCommit(), plan.commitRequest())
    expect(result.status).toBe('committed')
    plan.acknowledge()
    const commit = classifyCommitRead(await memory.readCommit())
    if (commit.status !== 'parsed' || commit.value.current === null) {
        throw new Error('The commit key names no current tree.')
    }
    return { current: commit.value.current.key, skipped: plan.skippedItems.length, carried: plan.carried.units }
}

async function savedPage(memory: MemoryBackend, current: string): Promise<{ page: ConversationPage, keys: string[] }> {
    const read = await readTreeBytes(memory, current)
    if (read.status !== 'ok') {
        throw new Error(`The saved tree reads ${read.status}.`)
    }
    const ref = read.tree.manifest.fixed.utilityConversations?.[0]
    if (ref === undefined) {
        throw new Error('The saved manifest names no page.')
    }
    const parsed = readUnit(memory.snapshot().get(keyOfRef(ref)) as Uint8Array, UNIT_TYPE.utilityConversationPage)
    if (parsed.status !== 'ok') {
        throw new Error('The saved page does not read.')
    }
    const page = parsed.value.body as ConversationPage
    return { page, keys: page.conversations.flatMap(entry => [keyOfRef(entry.record), ...entry.chunks.map(chunk => keyOfRef(chunk))]) }
}

describe('T31 (a), (b), (c), (e): a damaged conversation unit is kept, quietly', () => {
    const cases: [string, (world: World) => Promise<World>, 'record' | 'chunk', string][] = [
        ['(a) a CRC-damaged record', async (world) => { flip(world, world.keyOf('uc:A')); return world }, 'record', 'damaged'],
        ['(a) a missing record', async (world) => { world.memory.poke(world.keyOf('uc:A'), null); return world }, 'record', 'missing'],
        ['(b) a CRC-damaged chunk', async (world) => { flip(world, world.keyOf('uct:A:0')); return world }, 'chunk', 'damaged'],
        ['(c) a record whose body is not an object', async () => await seedWorld(() => ({ edits: [{ identity: 'uc:A', raw: '[1]' }] })), 'record', 'damaged'],
        ['(e) a chunk Ref whose count the body does not hold', async () => await seedWorld(() => ({ edits: [{ identity: 'ucp:0', edit: (page) => {
            const entry = (page.conversations as { chunks: number[][] }[])[0]
            entry.chunks[0][3] += 1
        } }] })), 'chunk', 'damaged'],
    ]

    test.each(cases)('%s', async (_label, damage, which, why) => {
        const world = await damage(await seedWorld())
        const key = which === 'record' ? world.keyOf('uc:A') : world.keyOf('uct:A:0')
        const read = await readOk(world)
        expect(read.flagged).toEqual([])
        expect(read.kept).toEqual([{ key, type: which === 'record' ? UNIT_TYPE.utilityConversationRecord : UNIT_TYPE.utilityTurnChunk, why }])
        // The unit's bytes are not in the source, so nothing downstream can mistake them for a readable unit.
        expect(read.tree.source.get(key)).toBeUndefined()

        const boot = await bootThroughDispatch(world.memory)
        const list = listOf(opened(boot.result).database)
        expect(list.map(item => item.id)).toEqual([...IDS])
        const [first, second, third] = list
        expect(isPlaceholder(first)).toBe(true)
        expect(first).toMatchObject({ id: 'A', cause: 'damaged' })
        if (isPlaceholder(first)) {
            expect(first.title).toBe(which === 'record' ? undefined : 'Title A')
            expect(first.storedEntry.record).toBeDefined()
        }
        expect(isPlaceholder(second)).toBe(false)
        expect(isPlaceholder(third)).toBe(false)
    })

    test('guard: an undamaged store keeps nothing and opens every conversation readable', async () => {
        const world = await seedWorld()
        expect((await readOk(world)).kept).toBeUndefined()
        const list = listOf(opened((await bootThroughDispatch(world.memory)).result).database)
        expect(list.every(item => !isPlaceholder(item))).toBe(true)
    })
})

describe('T31 (f): a finding is acted on only while the commit key names the tree', () => {
    test('the commit key moved after the unit reads gives moved, not a kept unit', async () => {
        const world = await seedWorld()
        flip(world, world.keyOf('uc:A'))
        let reads = 0
        const watched: Store2Backend = {
            ...world.memory,
            readUnits: async (keys) => {
                const result = await world.memory.readUnits(keys)
                reads += 1
                if (reads === 3) {
                    world.memory.poke(COMMIT_KEY, null)
                }
                return result
            },
        }
        expect(await readTreeBytes(watched, world.manifestKey)).toEqual({ status: 'moved' })
    })
})

describe('T31 (g): a repeated id is carried from its own stored entry', () => {
    test('the repeat opens as a duplicate placeholder and its units stay named by the saved page', async () => {
        const world = await seedWorld(() => ({ edits: [{ identity: 'ucp:0', edit: (page) => { (page.conversations as { id: string }[])[1].id = 'A' } }] }))
        const boot = await bootThroughDispatch(world.memory)
        const database = opened(boot.result).database
        const list = listOf(database)
        expect(list.map(item => [item.id, isPlaceholder(item) ? (item as { cause: string }).cause : 'readable'])).toEqual([['A', 'readable'], ['A', 'duplicate'], ['C', 'readable']])
        const duplicate = list[1]
        const ownRecord = isPlaceholder(duplicate) ? duplicate.storedEntry.record : undefined
        const read = await readOk(world)
        const bKey = world.keyOf('uc:B')
        expect(read.kept).toBeUndefined()
        const saved = await pass(database, world.memory)
        const { keys } = await savedPage(world.memory, saved.current)
        expect(keys).toContain(bKey)
        expect(saved.skipped).toBe(0)
        expect(ownRecord).toBeDefined()
    })
})

describe('T31: kept units survive passes, the mark and a re-boot', () => {
    test('after two passes and the collection mark every kept key is present and named by the current page; the re-boot reads the same', async () => {
        const world = await seedWorld()
        const damaged = [world.keyOf('uc:A'), world.keyOf('uct:A:0')]
        flip(world, damaged[0])
        const bytesBefore = new Uint8Array(world.memory.snapshot().get(damaged[0]) as Uint8Array)
        const boot = await bootThroughDispatch(world.memory)
        const database = opened(boot.result).database
        // The writer replaces the list as a whole; a readable conversation grows, a placeholder is never touched.
        const grow = (): void => {
            const next = plain<Obj[]>(listOf(database))
            const readable = next.find(item => Array.isArray(item.turns)) as Obj
            ;(readable.turns as Obj[]).push(turn(`B${(readable.turns as Obj[]).length + 1}`, 'user', 'more'))
            ;(database as unknown as Obj).utilityConversations = next
        }
        grow()
        const first = await pass(database, world.memory)
        expect(first.skipped).toBe(0)
        grow()
        const second = await pass(database, world.memory)
        expect(second.skipped).toBe(0)

        const { keys } = await savedPage(world.memory, second.current)
        for (const key of damaged) {
            expect(keys).toContain(key)
        }
        const marked = await markLiveKeys(world.memory, await world.memory.readCommit())
        expect(marked.status).toBe('marked')
        if (marked.status === 'marked') {
            for (const key of damaged) {
                expect(marked.live.has(key)).toBe(true)
            }
        }
        // Nothing wrote the damaged unit again: it still holds the exact bytes the damage left.
        expect(new Uint8Array(world.memory.snapshot().get(damaged[0]) as Uint8Array)).toEqual(bytesBefore)

        resetPage()
        const reboot = await readTreeBytes(world.memory, second.current)
        expect(reboot.status === 'ok' && reboot.flagged).toEqual([])
        expect(reboot.status === 'ok' && reboot.kept?.map(unit => unit.key).includes(damaged[0])).toBe(true)
    })
})

describe('T31: a placeholder\'s units are held by the pass like the units of a readable conversation', () => {
    /** The units an unchanged pass after the boot holds (reused or carried), as the plan counts them. */
    async function heldAfterPass(world: World): Promise<number> {
        const database = opened((await bootThroughDispatch(world.memory)).result).database
        const saved = await pass(database, world.memory)
        expect(saved.skipped).toBe(0)
        return saved.carried
    }
    const repeatA = (): Edit => ({ identity: 'ucp:0', edit: (page) => { (page.conversations as { id: string }[])[1].id = 'A' } })

    test('a damaged conversation\'s record and chunk count as held units, as they do when it reads', async () => {
        const healthy = await heldAfterPass(await seedWorld())
        const damaged = await seedWorld()
        flip(damaged, damaged.keyOf('uc:A'))
        flip(damaged, damaged.keyOf('uct:A:0'))
        expect(await heldAfterPass(damaged)).toBe(healthy)
        expect(healthy).toBeGreaterThanOrEqual(6)
    })

    test('two placeholders of one id hold their own units each: the carry is by stored key, not by id and type', async () => {
        const healthy = await heldAfterPass(await seedWorld(() => ({ edits: [repeatA()] })))
        const damaged = await seedWorld(() => ({ edits: [repeatA()] }))
        flip(damaged, damaged.keyOf('uc:A'))
        flip(damaged, damaged.keyOf('uct:A:0'))
        expect(await heldAfterPass(damaged)).toBe(healthy)
    })
})

describe('T4: a token this reader lacks makes the page read-only and keeps the bytes', () => {
    test('an unknown req token is too-new: read-only boot, no unit rewritten', async () => {
        const world = await seedWorld()
        const built = reframed(world.tree, [])
        built.manifest.req = [...built.manifest.req, 'utility-conversations-v2']
        const fresh = createMemoryBackend()
        await seedReframed(fresh, world.tree, built, testEnv(createClock(), 77))
        const before = new Map(fresh.snapshot())
        const boot = await bootThroughDispatch(fresh, { expectReadOnly: true })
        expect(boot.result.kind).not.toBe('store2')
        expect(getPageStorageMode().kind).toBe('read-only')
        expect(new Map(fresh.snapshot())).toEqual(before)
    })

    test('guard: this build knows the token it writes', async () => {
        const world = await seedWorld()
        expect(world.tree.manifest.req).toContain('utility-conversations')
        const boot = await bootThroughDispatch(world.memory)
        expect(boot.result.kind).toBe('store2')
    })
})

describe('T12: the checklist record field through boot and two passes (compatibility guard, passes on the base too)', () => {
    test('a v1 value with a top-level extra, an item-extra value and version 2 are deep-equal after boot, two passes and a re-boot', async () => {
        const values: unknown[] = [
            { v: 1, items: [{ text: 'a', status: 'in_progress' }], future: { deep: [1, { x: 2 }] } },
            { v: 1, items: [{ text: 'a', status: 'todo', activeForm: 'b' }] },
            { v: 2, items: [{ text: 'a', status: 'todo' }], more: [1] },
        ]
        const list = values.map((checklist, index) => conversation(`K${index}`, [turn(`K${index}1`, 'user', 'q')], { checklist }))
        const world = await seedWorld(() => null, list)
        const boot = await bootThroughDispatch(world.memory)
        const database = opened(boot.result).database
        expect(plain(listOf(database))).toEqual(plain(list))
        await pass(database, world.memory)
        ;(database as unknown as Obj).utilityConversations = plain(listOf(database))
        await pass(database, world.memory)
        resetPage()
        const reboot = await bootThroughDispatch(world.memory)
        expect(plain(listOf(opened(reboot.result).database))).toEqual(plain(list))
    })
})

describe('T40: extras of a newer writer through boot and two passes', () => {
    test('record, turn and step extras are deep-equal; page, entry and chunk top-level extras are gone', async () => {
        const rich = [conversation('A', [
            turn('A1', 'user', 'q', { turnExtra: { deep: [1, { x: 2 }] } }),
            turn('A2', 'assistant', 'a', { steps: [{ name: 'n', summary: 's', outcome: 'ok', stepExtra: { k: [true] } }] }),
        ], { recordExtra: { nested: { list: [1, 2, { z: 3 }] } }, compaction: { summary: 's', through: 'A1', createdAt: 1, modelKey: 'm', more: { a: 1 } } })]
        const world = await seedWorld((tree) => ({
            edits: [
                { identity: tree.units.find(unit => unit.identity.startsWith('uct:A:'))!.identity, edit: (body) => { body.chunkExtra = 1 } },
                { identity: 'ucp:0', edit: (page) => { page.pageExtra = [1]; (page.conversations as Obj[])[0].entryExtra = 'e' } },
            ],
        }), rich)
        const boot = await bootThroughDispatch(world.memory)
        const database = opened(boot.result).database
        expect(plain(listOf(database))).toEqual(plain(asDatabase({ utilityConversations: rich }).utilityConversations))
        const first = await pass(database, world.memory)
        ;(database as unknown as Obj).utilityConversations = plain(listOf(database))
        const second = await pass(database, world.memory)
        for (const current of [first.current, second.current]) {
            const { page } = await savedPage(world.memory, current)
            expect(Object.keys(page).sort()).toEqual(['conversations', 'v'])
            expect(Object.keys(page.conversations[0]).sort()).toEqual(['chunks', 'id', 'record'])
        }
        resetPage()
        const reboot = await bootThroughDispatch(world.memory)
        expect(plain(listOf(opened(reboot.result).database))).toEqual(plain(rich))
    })
})
