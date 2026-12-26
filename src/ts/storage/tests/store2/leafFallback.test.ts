// @vitest-environment node
import { describe, expect, test } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'
import { matchColdStorageLoadErrorKey } from 'src/ts/process/coldstorageData'
import { createMemoryBackend, type MemoryBackend } from 'src/ts/storage/store2/backend'
import {
    assembleDatabase, CodecAssembleError, checkUnit, unitMapSource, type EncodedTree,
} from 'src/ts/storage/store2/codec'
import { FRAME_HEADER_BYTES, keyOfRef, UNIT_TYPE, type Shard, type ShardEntry } from 'src/ts/storage/store2/format'
import { createLeafFallback } from 'src/ts/storage/store2/leafFallback'
import { readTreeBytes, type FlaggedLeaf, type TreeBytesRead } from 'src/ts/storage/store2/treeBytes'
import { createClock, seedTree, testEnv } from '../store2SaveKit'
import { chat, dbWithCharacters, fakeLists, loreEntry, message, mulberry32, prosePool, sparseCharacter, type Obj } from './codecFixtures'
import { oracleFrame } from './goldenVectors'
import { chunkItem, installAlt, memoryRecords, sharedUnits, sortedJson, summary, type BuiltUnit } from './sharedAltFixture'

/**
 * The leaf fallback (`store2/leafFallback.ts`): the assembly of an entity whose tree has damaged or missing leaves is the
 * normal assembly with each damaged unit's contribution replaced by that unit's empty value. Every case below is an
 * instance of that rule. The expected value is computed by `expected*` below from the intact assembly by field, never by
 * calling the override. Labels: new behaviour.
 */

const NOW = 1_800_000_000_000
/** About 60 KB a message: five of them always seal into at least three chunks, whatever the chunk parameters (the tests take the tail as the last chunk and the middle as chunk 1). */
const BIG = 60_000
const TAIL_FIELDS = ['lastMemory', 'scriptstate', 'suggestMessages', 'lastDate']
const LORE_KEYS = ['globalLore']
const SCRIPT_KEYS = ['customscript', 'triggerscript']
const A_CHA_ID = 'cha-leaf-a'

function fixtureDb(): Database {
    const rng = mulberry32(5150)
    const pool = prosePool(rng, 20, 100, 400)
    const x = chat(rng, 0, Array.from({ length: 5 }, (_, i) => message(rng, pool, i, BIG)))
    x.id = 'chat-x'
    x.scriptstate = { visits: 3 }
    x.lastMemory = 'remembered'
    x.suggestMessages = ['one', 'two']
    const y = chat(rng, 1, [
        message(rng, pool, 0, 200),
        { role: 'char', data: 'see {{inlay::0123abcd-0123-4123-a123-0123456789ab}}', time: 1 },
    ])
    y.id = 'chat-y'
    const z = chat(rng, 2, [message(rng, pool, 0, 150)])
    z.id = ''
    const a = sparseCharacter(rng, pool, A_CHA_ID, 'Leaf A', [x, y, z], [loreEntry(rng, pool, 0, 300)])
    a.customscript = [{ comment: 'script', in: 'a', out: 'b', type: 'editinput', flag: '' }]
    a.creatorNotes = 'a long description '.repeat(400)
    a.lastInteraction = 1_700_000_000_500
    a.trashTime = 1_700_000_000_900
    a.chatPage = 1
    a.firstMsgIndex = 2
    const sibling = sparseCharacter(rng, pool, 'cha-leaf-group', 'Leaf Group', [chat(rng, 3, [message(rng, pool, 0, 120)])], [])
    sibling.type = 'group'
    sibling.characters = [A_CHA_ID]
    return dbWithCharacters([a, sibling])
}

interface World {
    memory: MemoryBackend
    tree: EncodedTree
    manifestKey: string
    /** The entries of the intact tree, by chaId. */
    entries: Map<string, ShardEntry>
    /** The intact assembly, characters as plain objects. */
    intact: Obj[]
    keys: Keys
}

interface Keys {
    core: string
    lore: string
    scripts: string
    al: string
    il: string
    xCore: string
    xChunks: string[]
    yCore: string
    zCore: string
}

async function buildWorld(): Promise<World> {
    const memory = createMemoryBackend()
    const seeded = await seedTree(memory, JSON.parse(JSON.stringify(fixtureDb())) as Database, testEnv(createClock(), 4242), fakeLists)
    const source = unitMapSource(seeded.tree.units)
    const entries = new Map<string, ShardEntry>()
    for (const ref of seeded.tree.manifest.shards) {
        const checked = checkUnit(source, ref, UNIT_TYPE.shard)
        if (checked.status !== 'ok') {
            throw new Error('A shard of the intact tree does not check.')
        }
        for (const entry of (checked.body as Shard).entries) {
            entries.set(entry.chaId, entry)
        }
    }
    const a = entries.get(A_CHA_ID) as ShardEntry
    const keys: Keys = {
        core: keyOfRef(a.core),
        lore: keyOfRef(a.lore as NonNullable<ShardEntry['lore']>),
        scripts: keyOfRef(a.scripts as NonNullable<ShardEntry['scripts']>),
        al: keyOfRef(a.al),
        il: keyOfRef(a.il as NonNullable<ShardEntry['il']>),
        xCore: keyOfRef(a.chats[0].core),
        xChunks: a.chats[0].chunks.map(keyOfRef),
        yCore: keyOfRef(a.chats[1].core),
        zCore: keyOfRef(a.chats[2].core),
    }
    const intact = (assembleDatabase(seeded.tree.manifest, source) as unknown as { characters: Obj[] }).characters
    return { memory, tree: seeded.tree, manifestKey: seeded.manifestKey, entries, intact, keys }
}

function flipPayload(bytes: Uint8Array): Uint8Array {
    const out = new Uint8Array(bytes)
    out[FRAME_HEADER_BYTES + 1] ^= 0xff
    return out
}

type Damage = 'flip' | 'missing'

function damage(world: World, keys: readonly string[], how: Damage): void {
    for (const key of keys) {
        const bytes = world.memory.snapshot().get(key)
        if (bytes === undefined) {
            throw new Error(`No unit ${key}.`)
        }
        world.memory.poke(key, how === 'flip' ? flipPayload(bytes) : null)
    }
}

type OkRead = Extract<TreeBytesRead, { status: 'ok' }>

async function readOk(world: World): Promise<OkRead> {
    const read = await readTreeBytes(world.memory, world.manifestKey)
    if (read.status !== 'ok') {
        throw new Error(`The tree read ${read.status}.`)
    }
    return read
}

function loadError(key: string): Obj {
    return { time: NOW, data: `[Cold storage data could not be loaded. Key: ${key}]`, role: 'char' }
}

/** The chat the table gives for `damaged`, from the intact chat and the entry's chunk counts. */
function expectedChat(intact: Obj, entry: ShardEntry['chats'][number], damaged: ReadonlySet<string>): Obj {
    const messages = intact.message as Obj[]
    const coreKey = keyOfRef(entry.core)
    const tailKey = keyOfRef(entry.chunks[entry.chunks.length - 1])
    const message: Obj[] = []
    let at = 0
    for (const ref of entry.chunks) {
        const slice = messages.slice(at, at + ref[3])
        at += ref[3]
        message.push(...(damaged.has(keyOfRef(ref)) ? [loadError(keyOfRef(ref))] : slice))
    }
    const fields: Obj = {}
    for (const [name, value] of Object.entries(intact)) {
        if (name === 'message') {
            continue
        }
        const tail = TAIL_FIELDS.includes(name)
        if ((tail && damaged.has(tailKey)) || (!tail && damaged.has(coreKey))) {
            continue
        }
        fields[name] = value
    }
    if (damaged.has(coreKey)) {
        message.unshift(loadError(coreKey))
        if (!entry.cid.startsWith('~')) {
            fields.id = entry.cid
        }
    }
    return { ...fields, message }
}

/** The character the table gives for `damaged`. */
function expectedCharacter(intact: Obj, entry: ShardEntry, damaged: ReadonlySet<string>): Obj {
    const out: Obj = {}
    const coreDamaged = damaged.has(keyOfRef(entry.core))
    const loreDamaged = entry.lore !== null && damaged.has(keyOfRef(entry.lore))
    const scriptsDamaged = entry.scripts !== null && damaged.has(keyOfRef(entry.scripts))
    if (coreDamaged) {
        out.type = entry.type
        out.name = entry.name
        if (entry.image !== undefined) {
            out.image = entry.image
        }
        out.chaId = entry.chaId
        if (entry.characters !== undefined) {
            out.characters = entry.characters
        }
        if (entry.tags !== undefined) {
            out.tags = entry.tags
        }
        if (entry.creator !== undefined) {
            out.creator = entry.creator
        }
        out.creatorNotes = entry.creatorNotes
        if (entry.lastInteraction !== undefined) {
            out.lastInteraction = entry.lastInteraction
        }
        if (entry.trashTime !== undefined) {
            out.trashTime = entry.trashTime
        }
        out.chatPage = entry.chatPage
        out.firstMsgIndex = entry.firstMsgIndex
    }
    for (const [name, value] of Object.entries(intact)) {
        if (name === 'chats') {
            continue
        }
        const lore = LORE_KEYS.includes(name)
        const script = SCRIPT_KEYS.includes(name)
        if ((lore && loreDamaged) || (script && scriptsDamaged)) {
            continue
        }
        if (lore || script || !coreDamaged) {
            out[name] = value
        }
    }
    out.chats = (intact.chats as Obj[]).map((one, index) => expectedChat(one, entry.chats[index], damaged))
    return out
}

async function assembled(flagged: readonly FlaggedLeaf[], read: OkRead): Promise<{ characters: Obj[], items: ReturnType<ReturnType<typeof createLeafFallback>['items']> }> {
    const fallback = createLeafFallback(flagged, () => NOW)
    const database = assembleDatabase(read.tree.manifest, read.tree.source, { character: fallback.character }) as unknown as { characters: Obj[] }
    return { characters: database.characters, items: fallback.items() }
}

const INSTANCES: [label: string, pick: (keys: Keys) => string[]][] = [
    ['character core', k => [k.core]],
    ['lore', k => [k.lore]],
    ['scripts', k => [k.scripts]],
    ['asset list', k => [k.al]],
    ['inlay list', k => [k.il]],
    ['chat X core', k => [k.xCore]],
    ['chat X first chunk', k => [k.xChunks[0]]],
    ['chat X middle chunk', k => [k.xChunks[1]]],
    ['chat X tail chunk', k => [k.xChunks.at(-1) as string]],
    ['chat X core and middle chunk', k => [k.xCore, k.xChunks[1]]],
    ['chat X first and tail chunks', k => [k.xChunks[0], k.xChunks.at(-1) as string]],
    ['character core and lore', k => [k.core, k.lore]],
    ['chat X middle chunk and chat Y core', k => [k.xChunks[1], k.yCore]],
    ['chat Y core (stable id)', k => [k.yCore]],
    ['chat Z core (positional handle)', k => [k.zCore]],
]

describe('the fixture', () => {
    test('chat X seals into at least three chunks with its per-send state on the tail, chat Z has a positional handle, the group sibling is a group', async () => {
        const world = await buildWorld()
        const a = world.entries.get(A_CHA_ID) as ShardEntry
        expect(a.chats.map(entry => entry.cid)).toEqual(['chat-x', 'chat-y', '~2'])
        expect(a.chats[0].chunks.length).toBeGreaterThanOrEqual(3)
        expect(a.lore).not.toBeNull()
        expect(a.scripts).not.toBeNull()
        expect(a.il).not.toBeNull()
        expect(world.entries.get('cha-leaf-group')?.type).toBe('group')
        expect(world.intact[0].chats).toHaveLength(3)
    })
})

describe.each<[Damage]>([['flip'], ['missing']])('new behaviour: the fallback table, damage by %s', (how) => {
    test.each(INSTANCES)('%s', async (_label, pick) => {
        const world = await buildWorld()
        const damagedKeys = pick(world.keys)
        damage(world, damagedKeys, how)
        const read = await readOk(world)
        expect(read.flagged.map(leaf => leaf.key).sort()).toEqual([...damagedKeys].sort())

        const result = await assembled(read.flagged, read)

        const a = world.entries.get(A_CHA_ID) as ShardEntry
        const sibling = world.entries.get('cha-leaf-group') as ShardEntry
        expect(result.characters[0]).toEqual(expectedCharacter(world.intact[0], a, new Set(damagedKeys)))
        // The group sibling holds no damaged unit: it is what normal assembly gives.
        expect(result.characters[1]).toEqual(world.intact[1])
        expect(sibling.chaId).toBe('cha-leaf-group')

        // The prompt names the character, and the chat for a chat unit.
        expect(result.items.map(item => item.key).sort()).toEqual([...damagedKeys].sort())
        for (const item of result.items) {
            expect(item.name).toBe('Leaf A')
            if (item.kind === 'task-preset' || item.kind === 'workspace-file') {
                throw new Error('A character fixture raised a task preset or workspace file flag.')
            }
            expect(item.chaId).toBe(A_CHA_ID)
            expect(item.why).toBe(how === 'flip' ? 'damaged' : 'missing')
            if (item.kind === 'chat') {
                const owner = a.chats.find(entry => [keyOfRef(entry.core), ...entry.chunks.map(keyOfRef)].includes(item.key))
                expect(item.chatId).toBe(owner?.cid)
            }
        }
    })
})

describe('new behaviour: what the table says about positions, state and ids', () => {
    test('a damaged middle chunk becomes one load-error message in its position; both neighbours are byte-equal to the intact load', async () => {
        const world = await buildWorld()
        damage(world, [world.keys.xChunks[1]], 'flip')
        const read = await readOk(world)
        const chats = (await assembled(read.flagged, read)).characters[0].chats as Obj[]
        const intact = (world.intact[0].chats as Obj[])[0].message as Obj[]
        const message = chats[0].message as Obj[]
        const counts = (world.entries.get(A_CHA_ID) as ShardEntry).chats[0].chunks.map(ref => ref[3])
        expect(counts.length).toBeGreaterThanOrEqual(3)
        expect(counts.reduce((sum, count) => sum + count, 0)).toBe(intact.length)
        expect(message).toHaveLength(counts[0] + 1 + counts.slice(2).reduce((sum, count) => sum + count, 0))
        expect(message.slice(0, counts[0])).toEqual(intact.slice(0, counts[0]))
        expect(message[counts[0]]).toEqual(loadError(world.keys.xChunks[1]))
        expect(message.slice(counts[0] + 1)).toEqual(intact.slice(counts[0] + counts[1]))
        expect(chats[0].scriptstate).toEqual({ visits: 3 })
    })

    test('a damaged tail chunk takes the per-send state with it: the chat has none of it, and its other fields stay', async () => {
        const world = await buildWorld()
        damage(world, [world.keys.xChunks.at(-1) as string], 'flip')
        const read = await readOk(world)
        const chat = ((await assembled(read.flagged, read)).characters[0].chats as Obj[])[0]
        for (const name of TAIL_FIELDS) {
            expect(chat, name).not.toHaveProperty(name)
        }
        expect(chat.id).toBe('chat-x')
        expect(chat.name).toBe('Chat 1')
        expect((chat.message as Obj[]).at(-1)).toEqual(loadError(world.keys.xChunks.at(-1) as string))
    })

    test('a damaged chat core keeps every chunk and the tail state, puts one load-error message first and keeps a stable id', async () => {
        const world = await buildWorld()
        damage(world, [world.keys.xCore], 'flip')
        const read = await readOk(world)
        const chat = ((await assembled(read.flagged, read)).characters[0].chats as Obj[])[0]
        const intact = (world.intact[0].chats as Obj[])[0]
        expect((chat.message as Obj[])[0]).toEqual(loadError(world.keys.xCore))
        expect((chat.message as Obj[]).slice(1)).toEqual(intact.message)
        expect(chat.scriptstate).toEqual({ visits: 3 })
        expect(chat.lastMemory).toBe('remembered')
        expect(chat.id).toBe('chat-x')
        expect(chat).not.toHaveProperty('name')
        expect(chat).not.toHaveProperty('note')
    })

    test('a positional handle is never a chat id: the replaced core carries no id, and the intact load of that chat is unchanged', async () => {
        const world = await buildWorld()
        damage(world, [world.keys.zCore], 'flip')
        const read = await readOk(world)
        const chats = (await assembled(read.flagged, read)).characters[0].chats as Obj[]
        expect(chats[2]).not.toHaveProperty('id')
        expect(JSON.stringify(chats[2])).not.toContain('~2')
        expect(chats[0]).toEqual((world.intact[0].chats as Obj[])[0])
        expect(chats[1]).toEqual((world.intact[0].chats as Obj[])[1])
    })

    test('a damaged character core keeps the identity and the moved fields the entry holds, in the entry\'s own form, with lore, scripts and all three chats', async () => {
        const world = await buildWorld()
        damage(world, [world.keys.core], 'missing')
        const read = await readOk(world)
        const character = (await assembled(read.flagged, read)).characters[0]
        const entry = world.entries.get(A_CHA_ID) as ShardEntry
        expect(character).toMatchObject({
            type: 'character', name: 'Leaf A', chaId: A_CHA_ID, image: '', trashTime: 1_700_000_000_900, lastInteraction: 1_700_000_000_500,
            chatPage: 1, firstMsgIndex: 2, creatorNotes: entry.creatorNotes, tags: entry.tags, creator: entry.creator,
        })
        expect(String(character.creatorNotes).length).toBeLessThan(String(world.intact[0].creatorNotes).length)
        expect(character.globalLore).toEqual(world.intact[0].globalLore)
        expect(character.customscript).toEqual(world.intact[0].customscript)
        expect(character.chats).toEqual(world.intact[0].chats)
        expect(character).not.toHaveProperty('desc')
    })

    test('a damaged asset or inlay list changes nothing in the loaded character', async () => {
        for (const pick of [(k: Keys) => k.al, (k: Keys) => k.il]) {
            const world = await buildWorld()
            damage(world, [pick(world.keys)], 'flip')
            const read = await readOk(world)
            expect((await assembled(read.flagged, read)).characters).toEqual(world.intact)
        }
    })
})

describe('new behaviour: the flags drive the fallback and nothing else does', () => {
    test('a unit that fails the check but is not flagged still throws CodecAssembleError, for a lore bag and for a chat chunk', async () => {
        for (const pick of [(k: Keys) => k.lore, (k: Keys) => k.xChunks[1]]) {
            const world = await buildWorld()
            damage(world, [pick(world.keys)], 'flip')
            const read = await readOk(world)
            const fallback = createLeafFallback([], () => NOW)
            expect(() => assembleDatabase(read.tree.manifest, read.tree.source, { character: fallback.character })).toThrow(CodecAssembleError)
        }
    })

    test('a flag on one unit does not excuse another damaged unit', async () => {
        const world = await buildWorld()
        damage(world, [world.keys.xChunks[1], world.keys.yCore], 'flip')
        const read = await readOk(world)
        const onlyChunk = read.flagged.filter(leaf => leaf.key === world.keys.xChunks[1])
        expect(onlyChunk).toHaveLength(1)
        const fallback = createLeafFallback(onlyChunk, () => NOW)
        expect(() => assembleDatabase(read.tree.manifest, read.tree.source, { character: fallback.character })).toThrow(CodecAssembleError)
    })

    test('the load-error text is the legacy cold-storage text of the damaged unit key, and a message carries the injected time', async () => {
        const world = await buildWorld()
        damage(world, [world.keys.xChunks[0]], 'flip')
        const read = await readOk(world)
        const chats = (await assembled(read.flagged, read)).characters[0].chats as Obj[]
        const first = (chats[0].message as Obj[])[0]
        expect(first.data).toBe(`[Cold storage data could not be loaded. Key: ${world.keys.xChunks[0]}]`)
        expect(matchColdStorageLoadErrorKey(first.data)).toBe(world.keys.xChunks[0])
        expect(first).toEqual({ time: NOW, data: first.data, role: 'char' })
    })
})

describe('new behaviour: workspace files in the fallback', () => {
    test('only the flagged workspace-file keys are placeholders; task-preset and character flags are not, and the item has no character name', () => {
        const flagged: FlaggedLeaf[] = [
            { kind: 'workspace-file', wsId: 'w1', path: 'a.md', key: 'k-file', why: 'damaged' },
            { kind: 'task-preset', position: 0, key: 'k-preset', why: 'missing' },
        ]
        const fallback = createLeafFallback(flagged, () => NOW)
        expect([...fallback.placeholderWorkspaceFiles]).toEqual(['k-file'])
        expect([...fallback.skipTaskPresets]).toEqual(['k-preset'])
        expect(fallback.items()[0]).toEqual({ kind: 'workspace-file', wsId: 'w1', path: 'a.md', key: 'k-file', why: 'damaged', name: '' })
    })

    test('an unflagged damaged workspace file still throws CodecAssembleError: only a flag excuses it', async () => {
        const memory = createMemoryBackend()
        const source = dbWithCharacters([], { utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [{ id: 'f1', path: 'a.md', text: 'rules', size: 5, mtime: 1 }] }] })
        const seeded = await seedTree(memory, JSON.parse(JSON.stringify(source)) as Database, testEnv(createClock(), 4242), fakeLists)
        const key = seeded.tree.units.find(unit => unit.identity === 'wsf:w1:f1')?.key as string
        const bytes = new Uint8Array(memory.snapshot().get(key) as Uint8Array)
        bytes[FRAME_HEADER_BYTES + 1] ^= 0xff
        memory.poke(key, bytes)
        const read = await readTreeBytes(memory, seeded.manifestKey)
        if (read.status !== 'ok') {
            throw new Error('The read is not ok.')
        }
        expect(() => assembleDatabase(read.tree.manifest, read.tree.source, { character: createLeafFallback([], () => NOW).character })).toThrow(CodecAssembleError)
        const flagged = createLeafFallback(read.flagged, () => NOW)
        expect(() => assembleDatabase(read.tree.manifest, read.tree.source, { character: flagged.character, placeholderWorkspaceFiles: flagged.placeholderWorkspaceFiles })).not.toThrow()
    })
})

// ---- the memory the alternatives share ----

const SHARED_CHAT = 'chat-shared'

interface SharedWorld {
    memory: MemoryBackend
    manifestKey: string
    /** The keys of the record units, then those of the pool units, in the order installed. */
    records: string[]
    pools: string[]
}

async function sharedWorld(built: { records: BuiltUnit[], pools: BuiltUnit[] }, omitPools = false): Promise<SharedWorld> {
    const rng = mulberry32(31)
    const pool = prosePool(rng, 6, 20, 60)
    const one = chat(rng, 0, Array.from({ length: 3 }, (_, i) => ({ ...message(rng, pool, i, 40), chatId: `msg-${i}` })))
    one.id = SHARED_CHAT
    one.alt = [memoryRecords()[2]]
    const database = dbWithCharacters([sparseCharacter(mulberry32(5), pool, 'holder', 'Holder', [one], [])])
    const memory = createMemoryBackend()
    const seeded = await seedTree(memory, JSON.parse(JSON.stringify(database)) as Database, testEnv(createClock(), 4242), fakeLists)
    const installed = installAlt(memory, seeded.manifestKey, SHARED_CHAT, [...built.records, ...(omitPools ? [] : built.pools)])
    return {
        memory, manifestKey: seeded.manifestKey,
        records: installed.keys.slice(0, built.records.length), pools: installed.keys.slice(built.records.length),
    }
}

interface Opened {
    flagged: readonly FlaggedLeaf[]
    chat: Obj
}

/** `parts` are the flags the boot read must raise; they are checked before the assembly, which throws without them. */
async function openShared(world: SharedWorld, parts: ('alt' | 'altMemory')[]): Promise<Opened> {
    const read = await readTreeBytes(world.memory, world.manifestKey)
    if (read.status !== 'ok') {
        throw new Error(`The tree read ${read.status}.`)
    }
    expect(read.flagged.map(leaf => leaf.kind === 'chat' && leaf.part).sort()).toEqual(parts)
    const result = await assembled(read.flagged, read)
    return { flagged: read.flagged, chat: (result.characters[0].chats as Obj[])[0] }
}

/** The records of `memoryRecords` with the named stores of the given records removed. */
function without(removals: Record<number, string[]>): Obj[] {
    return memoryRecords().map((record, index) => {
        const out = JSON.parse(JSON.stringify(record)) as Obj
        for (const store of removals[index] ?? []) {
            delete (out.mem as Obj)[store]
        }
        return out
    })
}

function flag(part: 'alt' | 'altMemory', key: string, why: 'missing' | 'damaged'): FlaggedLeaf {
    return { kind: 'chat', chaId: 'holder', chatId: SHARED_CHAT, part, key, why }
}

const EVERY_STORE = { 0: ['hypaV3Data', 'hypaV2Data'], 1: ['hypaV3Data'] }

describe('new behaviour: the memory the alternatives share', () => {
    const built = () => sharedUnits(memoryRecords())

    test.each(['flip', 'missing'] as const)('a pool unit that is %s is flagged altMemory, and each record loses only the stores it cannot resolve', async (how) => {
        const world = await sharedWorld(built())
        damage(world as unknown as World, [world.pools[0]], how)
        const opened = await openShared(world, ['altMemory'])
        expect(opened.flagged).toEqual([flag('altMemory', world.pools[0], how === 'flip' ? 'damaged' : 'missing')])
        expect(opened.chat.alt).toEqual(without(EVERY_STORE))
        expect((opened.chat.alt as Obj[])[0]).toHaveProperty('mem.lastMemory', 'msg-2')
        expect((opened.chat.message as Obj[])).toHaveLength(3)
    })

    test('a pool Ref that is gone is flagged altMemory on the first record unit that names it, and that unit is still read', async () => {
        const all = sharedUnits(memoryRecords(), { recordsPerUnit: 1 })
        const world = await sharedWorld(all, true)
        const opened = await openShared(world, ['altMemory'])
        expect(opened.flagged).toEqual([flag('altMemory', world.records[0], 'missing')])
        expect(opened.chat.alt).toEqual(without(EVERY_STORE))
    })

    test('a damaged record unit before the unit that cannot resolve does not shift the flag', async () => {
        const all = sharedUnits([memoryRecords()[2], ...memoryRecords().slice(0, 2)], { recordsPerUnit: 1 })
        const world = await sharedWorld(all, true)
        damage(world as unknown as World, [world.records[0]], 'flip')
        const opened = await openShared(world, ['alt', 'altMemory'])
        expect(opened.flagged).toEqual([flag('alt', world.records[0], 'damaged'), flag('altMemory', world.records[1], 'missing')])
    })

    test('a damaged record unit is flagged alt and only its records are lost; the other records keep their memory', async () => {
        const world = await sharedWorld(sharedUnits(memoryRecords(), { recordsPerUnit: 1 }))
        damage(world as unknown as World, [world.records[0]], 'flip')
        const opened = await openShared(world, ['alt'])
        expect(opened.flagged).toEqual([flag('alt', world.records[0], 'damaged')])
        expect(opened.chat.alt).toEqual(memoryRecords().slice(1))
    })

    test('both kinds of damage in one chat', async () => {
        const world = await sharedWorld(sharedUnits(memoryRecords(), { recordsPerUnit: 1 }))
        damage(world as unknown as World, [world.records[2], world.pools[0]], 'flip')
        const opened = await openShared(world, ['alt', 'altMemory'])
        expect(opened.flagged.map(leaf => leaf.kind === 'chat' && leaf.part).sort()).toEqual(['alt', 'altMemory'])
        expect(opened.chat.alt).toEqual(without(EVERY_STORE).slice(0, 2))
    })

    test('when only pool units are left the chat has no alt field', async () => {
        const world = await sharedWorld(built())
        damage(world as unknown as World, [world.records[0]], 'flip')
        const opened = await openShared(world, ['alt'])
        expect(opened.chat).not.toHaveProperty('alt')
        expect((opened.chat.message as Obj[])).toHaveLength(3)
    })

    // HypaV2 keeps two lists in one store: losing either loses the whole store key, and the other list is not put back.
    const hypaV2 = () => [{
        m: { role: 'char', data: 'kept', chatId: 'r-1' }, p: 'msg-1', a: 1,
        mem: { hypaV2Data: { mainChunks: [chunkItem('m1')], chunks: [chunkItem('c1')], lastMainChunkID: 0 }, hypaV3Data: { summaries: [summary('a')] } },
    }]

    test.each([['mainChunks', 1], ['chunks', 2]] as const)('a HypaV2 record with only %s unresolved loses the whole hypaV2Data key', async (_list, poolIndex) => {
        // One item per pool unit, in first-use order: the summary, the main chunk, the chunk.
        const world = await sharedWorld(sharedUnits(hypaV2(), { itemsPerPool: 1 }))
        expect(world.pools).toHaveLength(3)
        damage(world as unknown as World, [world.pools[poolIndex]], 'flip')
        const opened = await openShared(world, ['altMemory'])
        expect(opened.chat.alt).toEqual([{ ...hypaV2()[0], mem: { hypaV3Data: { summaries: [summary('a')] } } }])
        expect((opened.chat.alt as Obj[])[0].mem).not.toHaveProperty('hypaV2Data')
    })
})

describe('new behaviour: one unit named as a pool unit and as a record unit', () => {
    test('its records are left out and the profile opens', async () => {
        const world = await sharedWorld(sharedUnits(memoryRecords()))
        const store = world.memory.snapshot()
        const payloadOf = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes.subarray(16, bytes.length - 4))) as Obj
        const crcOf = (frame: Uint8Array) => new DataView(frame.buffer, frame.byteOffset + frame.length - 4, 4).getUint32(0, true)
        const manifest = payloadOf(store.get(world.manifestKey)!)
        const shards = manifest.shards as [string, number, number][]
        for (const [index, ref] of shards.entries()) {
            const shardKey = `store2/${ref[0]}`
            const shard = payloadOf(store.get(shardKey)!)
            const chats = (shard.entries as { chats: { cid: string, alt?: [string, number, number, number][] }[] }[]).flatMap(entry => entry.chats)
            const shared = chats.find(chat => chat.cid === SHARED_CHAT)
            if (shared?.alt === undefined) {
                continue
            }
            const record = shared.alt[0]
            shared.alt = [...shared.alt, [record[0], record[1], record[2], 0]]
            const framed = oracleFrame(3, sortedJson(shard))
            world.memory.poke(shardKey, framed)
            shards[index] = [ref[0], framed.length, crcOf(framed)]
        }
        world.memory.poke(world.manifestKey, oracleFrame(2, sortedJson(manifest)))

        const read = await readTreeBytes(world.memory, world.manifestKey)
        if (read.status !== 'ok') {
            throw new Error(`The tree read ${read.status}.`)
        }
        expect(read.flagged.map(leaf => leaf.kind === 'chat' && leaf.part)).toContain('altMemory')
        const result = await assembled(read.flagged, read)
        const opened = (result.characters[0].chats as Obj[])[0]
        expect(opened.alt).toBeUndefined()
        expect(opened.message as Obj[]).toHaveLength(3)
    })
})
