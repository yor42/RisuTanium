// @vitest-environment node
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { Sha256 } from 'src/ts/assetHash'
import { crc32, type JsonObject } from 'src/ts/storage/blockFrame'
import type { Database, character } from 'src/ts/storage/database.svelte'
import {
    createMemoryBackend, Store2BackendFailureError, type MemoryBackend, type Store2Backend,
} from 'src/ts/storage/store2/backend'
import {
    assembleCharacter, assembleDatabase, CodecAssembleError, hasCurrentEntryFields, IDENTITY, moduleBodyOf, moduleHandles, moduleListsCarriable, stubFromEntry, uniqueIdHandles, unitDigest,
    UnitSink, type ListDerivation, type PluginBody, type UnitSource,
} from 'src/ts/storage/store2/codec'
import { PreviousUnavailableError } from 'src/ts/storage/store2/deferredPrevious'
import { createKeyMint } from 'src/ts/storage/store2/commit'
import {
    encodeUnit, FRAME_HEADER_BYTES, keyOfRef, newUnitKey, randomId26, refOfFrame, UNIT_TYPE, type KeyEnv, type Ref, type ShardEntry,
} from 'src/ts/storage/store2/format'
import { checkedBytes, previousOfTree } from 'src/ts/storage/store2/previousOfTree'
import { createResidency, type Residency } from 'src/ts/storage/store2/residency'
import { getResidency, isEntityUnitKey, registerResidency, resetResidencyForTest } from 'src/ts/storage/store2/residencyActive'
import { residentSetOf } from 'src/ts/storage/store2/residencyPolicy'
import { createSaveEncoder, type SaveEncoder } from 'src/ts/storage/store2/saveEncoder'
import { readTreeBytes, type ResidentPlanInput } from 'src/ts/storage/store2/treeBytes'
import { createClock, seedTree, testEnv } from '../store2SaveKit'
import { createListDerivation } from 'src/ts/storage/store2/lists/derive'
import { moduleStubOf } from 'src/ts/storage/store2/moduleStubMatch'
import { buildSmall, fakeLists, seededEnv, type Obj } from './codecFixtures'
import { chunkItem, installAlt, memoryRecords, poolUnit, sharedUnits, summary, type BuiltUnit } from './sharedAltFixture'

/**
 * The residency library (policy, registry, `createResidency`) over a real memory backend and the real boot tree read.
 * Nothing in the application imports it yet: these cases are new behaviour, and the hand-back lists the mutant that
 * turns each red.
 */

const NOW = 1_700_000_000_000

afterEach(() => {
    resetResidencyForTest()
})

interface Booted {
    memory: MemoryBackend
    db: Database
    entries: ShardEntry[]
    /** The `u` the boot kept resident; every other entry is a stub in `db`. */
    resident: ReadonlySet<string>
    stubs: ShardEntry[]
    encoder: SaveEncoder
    residency: Residency
    /** The units the boot's own read took (only the residents' leaves). */
    bootSource: UnitSource
    /** Every unit of the tree. */
    source: UnitSource
}

/** Boots `source` the way a store2 page will: the policy decides who is resident, the others are stubs of their entries. */
async function bootOf(
    source: Database,
    options: { backend?: (memory: MemoryBackend) => Store2Backend, lists?: ListDerivation, install?: (memory: MemoryBackend, manifestKey: string) => void } = {},
): Promise<Booted> {
    const memory = createMemoryBackend()
    const clock = createClock()
    const env = testEnv(clock, 4242)
    const lists = options.lists ?? fakeLists
    const seeded = await seedTree(memory, JSON.parse(JSON.stringify(source)) as Database, env, lists)
    options.install?.(memory, seeded.manifestKey)
    let resident: ReadonlySet<string> = new Set()
    const read = await readTreeBytes(memory, seeded.manifestKey, {
        resident: (input) => {
            resident = residentSetOf(input)
            return resident
        },
    })
    if (read.status !== 'ok') {
        throw new Error(`The seeded tree read ${read.status}.`)
    }
    const db = assembleDatabase(read.tree.manifest, read.tree.source, {
        character: (entry, units) => (resident.has(entry.u) ? assembleCharacter(entry, units) : stubFromEntry(entry)),
    })
    const previous = previousOfTree(read.tree)
    const entries = (previous.objects?.shards ?? []).flatMap(shard => shard.entries)
    const context = { lists, env: seededEnv(77), encoder: createSaveEncoder({ previous, lists, env: seededEnv(77), now: () => NOW }) }
    const { encoder } = context
    const backend = options.backend?.(memory) ?? memory
    const residency = createResidency({ backend, context })
    const full = await readTreeBytes(memory, seeded.manifestKey)
    if (full.status !== 'ok') {
        throw new Error('The full read failed.')
    }
    return {
        memory, db, entries, resident, stubs: entries.filter(entry => !resident.has(entry.u)), encoder, residency,
        bootSource: read.tree.source, source: full.tree.source,
    }
}

function archiving(characters = 4, extra: Obj = {}): Database {
    return { ...(buildSmall(characters) as unknown as Obj), archiveCharacters: true, ...extra } as unknown as Database
}

function entryOf(booted: Booted, index: number): ShardEntry {
    return booted.stubs[index]
}

function plan(entries: Array<{ u: string, chaId: string }>, config: JsonObject | null, plugins: PluginBody[] = []): ResidentPlanInput {
    return { entries: entries as unknown as ShardEntry[], config, plugins }
}

describe('new behaviour: the boot policy', () => {
    const ids = (...chaIds: string[]) => chaIds.map((chaId, index) => ({ u: `u${index}`, chaId }))
    const residentIds = (input: ResidentPlanInput): string[] => input.entries.filter(entry => residentSetOf(input).has(entry.u)).map(entry => entry.chaId)

    test('with archiving off, or a config that did not check, everything is resident', () => {
        const entries = ids('aaaa', 'bbbb', 'cccc')
        expect(residentIds(plan(entries, { archiveCharacters: false }))).toEqual(['aaaa', 'bbbb', 'cccc'])
        expect(residentIds(plan(entries, null))).toEqual(['aaaa', 'bbbb', 'cccc'])
    })

    test('with archiving on, or the setting absent, a plain unique id is a stub', () => {
        const entries = ids('aaaa', 'bbbb')
        expect(residentIds(plan(entries, { archiveCharacters: true }))).toEqual([])
        expect(residentIds(plan(entries, {}))).toEqual([])
    })

    test('a hidden-character id, an empty id, an id that cannot name a block and a shared id stay resident', () => {
        const entries = ids('§hidden', '', 'root', 'x'.repeat(300), 'shared', 'shared', 'plain')
        expect(residentIds(plan(entries, { archiveCharacters: true }))).toEqual(['§hidden', '', 'root', 'x'.repeat(300), 'shared', 'shared'])
    })

    test('an enabled V2.1 plugin does not change who is resident', () => {
        const entries = ids('aaaa', 'bbbb')
        const plugin: PluginBody = { v: 1, list: 'plugins', plugin: { name: 'relay', version: '2.1', enabled: true } }
        expect(residentIds(plan(entries, { archiveCharacters: true }, [plugin]))).toEqual([])
    })

    test('a tree read with the policy reads only the resident entities: a shared id is read for both holders, and a unique one not at all', async () => {
        const db = archiving(5) as unknown as Obj
        const characters = db.characters as Obj[]
        characters[1] = { ...characters[1], chaId: characters[0].chaId, name: 'Second holder' }
        characters[2] = { ...characters[2], chaId: '§hidden' }
        const booted = await bootOf(db as unknown as Database)
        const byChaId = (chaId: string): ShardEntry[] => booted.entries.filter(entry => entry.chaId === chaId)
        expect(byChaId(String(characters[0].chaId))).toHaveLength(2)
        expect(booted.stubs.map(entry => entry.chaId).sort()).toEqual([String(characters[3].chaId), String(characters[4].chaId)].sort())
        expect(booted.entries).toHaveLength(5)
        for (const entry of booted.entries) {
            const isStub = booted.stubs.some(stub => stub.u === entry.u)
            expect(booted.resident.has(entry.u), entry.chaId).toBe(!isStub)
            // The boot's own read took the leaves of the residents and none of a stub's.
            expect(booted.bootSource.get(keyOfRef(entry.core)) !== undefined, entry.chaId).toBe(!isStub)
            expect(booted.bootSource.get(keyOfRef(entry.chats[0].chunks[0])) !== undefined, entry.chaId).toBe(!isStub)
        }
        // A stub of the boot is a stub in the assembled database, a resident is a whole character.
        const live = booted.db.characters as unknown as Obj[]
        for (const slot of live) {
            expect(Boolean(slot.coldstorage), String(slot.chaId)).toBe(booted.stubs.some(stub => stub.chaId === slot.chaId))
        }
    })
})

describe('new behaviour: the registry and the entity key shape', () => {
    test('a registered residency is the one asked for, a later one replaces it, and a reset clears it', async () => {
        const booted = await bootOf(archiving())
        expect(getResidency()).toBeNull()
        registerResidency(booted.residency)
        expect(getResidency()).toBe(booted.residency)
        const later = await bootOf(archiving())
        registerResidency(later.residency)
        expect(getResidency()).toBe(later.residency)
        resetResidencyForTest()
        expect(getResidency()).toBeNull()
    })

    test('isEntityUnitKey accepts every entity id the key generator makes and nothing a legacy cold-storage key looks like', () => {
        const env: KeyEnv = seededEnv(3)
        for (let i = 0; i < 200; i++) {
            expect(isEntityUnitKey(randomId26(env))).toBe(true)
        }
        expect(isEntityUnitKey('0'.repeat(26))).toBe(true)
        expect(isEntityUnitKey('v'.repeat(26))).toBe(true)
        const uuid = '3f1c2b7e-5a49-4d6e-9b1d-0a7c8e2f4a10'
        for (const key of [uuid, `${uuid}_accessMeta`, '', 'a'.repeat(25), 'a'.repeat(27), 'w'.repeat(26), 'A'.repeat(26), `${'a'.repeat(25)}-`, uuid.replace(/-/g, '')]) {
            expect(isEntityUnitKey(key), key).toBe(false)
        }
    })
})

describe('new behaviour: a character read from its units', () => {
    test('the entry is the acknowledged encoding\'s, and an unknown entity has none', async () => {
        const booted = await bootOf(archiving())
        const entry = entryOf(booted, 0)
        expect(booted.residency.entryOf(entry.u)).toEqual(entry)
        expect(booted.residency.entryOf('0'.repeat(26))).toBeNull()
    })

    test('the character comes back whole and equal to the one assembled from the full tree, with the size of its units', async () => {
        const booted = await bootOf(archiving())
        const entry = entryOf(booted, 1)
        const read = await booted.residency.readCharacter(entry.u)
        if (read.status !== 'ok') {
            throw new Error(`The read was ${read.status}.`)
        }
        expect(read.value.character).toEqual(assembleCharacter(entry, booted.source))
        expect(read.bytes).toBeGreaterThan(0)
        expect((read.value.character.chats as unknown[]).length).toBe(entry.chats.length)
    })

    test('a copy read hydrates nothing, a load hydrates every unit of the entity in place', async () => {
        const booted = await bootOf(archiving())
        const entry = entryOf(booted, 0)
        const units = (): Array<[string, string | undefined]> =>
            [...booted.encoder.acknowledged().units].filter(([identity]) => identity.includes(entry.u)).map(([identity, unit]) => [identity, unit.digest])
        expect(units().length).toBeGreaterThan(0)
        expect(units().every(([, digest]) => digest === undefined)).toBe(true)

        await booted.residency.readCharacter(entry.u)
        expect(units().every(([, digest]) => digest === undefined)).toBe(true)

        const held = new Map(booted.encoder.acknowledged().units)
        const read = await booted.residency.load(entry.u)
        expect(read.status).toBe('ok')
        expect(units().every(([, digest]) => digest !== undefined)).toBe(true)
        for (const [identity, unit] of booted.encoder.acknowledged().units) {
            expect(unit, identity).toBe(held.get(identity))
        }
        const core = booted.encoder.acknowledged().units.get(`char:${entry.u}:core`)
        expect(core?.digest).toBe(unitDigest(booted.source.get(keyOfRef(entry.core)) as Uint8Array))
    })

    test('a loaded character is clean, an edited one dirty, and the first pass over the loaded one writes nothing', async () => {
        const booted = await bootOf(archiving())
        const entry = entryOf(booted, 2)
        const read = await booted.residency.load(entry.u)
        if (read.status !== 'ok') {
            throw new Error(`The load was ${read.status}.`)
        }
        const loaded = JSON.parse(JSON.stringify(read.value.character)) as Obj
        const live = booted.db as unknown as { characters: Obj[] }
        const index = live.characters.findIndex(slot => slot.chaId === entry.chaId)
        expect(booted.residency.verdict(loaded as unknown as character)).toBe('clean')
        live.characters[index] = loaded
        const pass = await booted.encoder.plan(booted.db, { marked: new Set([entry.chaId]), modules: false, whole: false })
        expect(pass.newUnits).toBe(1)
        expect(pass.unchanged).toBe(true)
        loaded.personality = 'edited after the load'
        expect(booted.residency.verdict(loaded as unknown as character)).toBe('dirty')
    })

    test('a character that was not loaded has no verdict: its units carry no digest', async () => {
        const booted = await bootOf(archiving())
        const entry = entryOf(booted, 0)
        const copy = await booted.residency.readCharacter(entry.u)
        if (copy.status !== 'ok') {
            throw new Error('The copy read failed.')
        }
        expect(booted.residency.verdict(copy.value.character as unknown as character)).toBe('unknown')
    })
})

describe('new behaviour: a read that fails answers by the cold-storage vocabulary, and a u is never missing', () => {
    function flipByte(memory: MemoryBackend, key: string): void {
        const bytes = new Uint8Array(memory.snapshot().get(key) as Uint8Array)
        bytes[FRAME_HEADER_BYTES + 1] ^= 0xff
        memory.poke(key, bytes)
    }

    const damages: Array<[string, (booted: Booted, entry: ShardEntry) => void]> = [
        ['a unit that is absent', (booted, entry) => booted.memory.poke(keyOfRef(entry.core), null)],
        ['a chat chunk that is absent', (booted, entry) => booted.memory.poke(keyOfRef(entry.chats[0].chunks[0]), null)],
        ['a unit whose bytes are flipped', (booted, entry) => flipByte(booted.memory, keyOfRef(entry.core))],
        ['an asset list that is absent', (booted, entry) => booted.memory.poke(keyOfRef(entry.al), null)],
    ]

    test.each(damages)('%s is an error of kind damaged, for the copy read and the load', async (_label, damage) => {
        for (const how of ['readCharacter', 'load'] as const) {
            const booted = await bootOf(archiving())
            const entry = entryOf(booted, 0)
            damage(booted, entry)
            const read = await booted.residency[how](entry.u)
            expect(read.status, how).toBe('error')
            expect(read.status, how).not.toBe('missing')
            expect(read).toMatchObject({ status: 'error', kind: 'damaged' })
        }
    })

    test('an entity the acknowledged encoding does not hold is an error of kind damaged', async () => {
        const booted = await bootOf(archiving())
        for (const how of ['readCharacter', 'load'] as const) {
            const read = await booted.residency[how]('0'.repeat(26))
            expect(read).toMatchObject({ status: 'error', kind: 'damaged' })
        }
    })

    test('a backend that fails is an error with no kind, whether it throws its own error or any other', async () => {
        const booted = await bootOf(archiving())
        const entry = entryOf(booted, 0)
        booted.memory.injectFault(1, 'fail')
        const failed = await booted.residency.readCharacter(entry.u)
        expect(failed.status).toBe('error')
        expect(failed).not.toHaveProperty('kind')
        expect((failed as { error: unknown }).error).toBeInstanceOf(Store2BackendFailureError)

        const thrown = await bootOf(archiving(), {
            backend: memory => ({ ...memory, readUnits: async () => { throw new TypeError('the page lost its storage') } }),
        })
        const other = await thrown.residency.load(entryOf(thrown, 0).u)
        expect(other.status).toBe('error')
        expect(other).not.toHaveProperty('kind')
        expect((other as { error: unknown }).error).toBeInstanceOf(TypeError)
    })

    test('a unit a newer build wrote is an error with no kind, not damage', async () => {
        const booted = await bootOf(archiving())
        const entry = entryOf(booted, 0)
        const bytes = new Uint8Array(booted.memory.snapshot().get(keyOfRef(entry.core)) as Uint8Array)
        // The format version byte of the frame header; the header checksum is recomputed by the helper below.
        const header = bytes.subarray(0, 12)
        header[4] = 9
        new DataView(bytes.buffer, bytes.byteOffset + 12, 4).setUint32(0, crc32(header), true)
        booted.memory.poke(keyOfRef(entry.core), bytes)
        const read = await booted.residency.readCharacter(entry.u)
        expect(read.status).toBe('error')
        expect(read).not.toHaveProperty('kind')
    })

    test('units that pass their check but do not hold a character are an error of kind damaged, never missing', async () => {
        const booted = await bootOf(archiving())
        const entry = entryOf(booted, 0)
        // A core unit with a valid frame and a body whose `f` is not an object: the unit check accepts it, assembly cannot.
        const bytes = encodeUnit(UNIT_TYPE.characterCore, { v: 1, f: 'not an object' })
        const key = newUnitKey(seededEnv(31))
        await booted.memory.putUnit(key, bytes)
        // `entry` is the object the acknowledged encoding holds, so the residency reads the crafted core.
        entry.core = refOfFrame(key, bytes)
        for (const how of ['readCharacter', 'load'] as const) {
            const read = await booted.residency[how](entry.u)
            expect(read.status, how).toBe('error')
            expect(read, how).toMatchObject({ status: 'error', kind: 'damaged' })
            expect((read as { error: unknown }).error, how).toBeInstanceOf(CodecAssembleError)
        }
    })

    test('a failed load leaves the digests as they were: nothing was hydrated', async () => {
        const booted = await bootOf(archiving())
        const entry = entryOf(booted, 0)
        booted.memory.poke(keyOfRef(entry.chats[0].chunks[0]), null)
        await booted.residency.load(entry.u)
        const hydrated = [...booted.encoder.acknowledged().units].filter(([identity, unit]) => identity.includes(entry.u) && unit.digest !== undefined)
        expect(hydrated).toEqual([])
    })
})

describe('new behaviour: a damaged alternatives unit does not keep a character from opening', () => {
    function archivingWithAlt(): Database {
        const db = archiving() as unknown as Obj
        for (const slot of db.characters as Obj[]) {
            ;((slot.chats as Obj[])[0]).alt = [
                { m: { role: 'char', data: 'first alternative', time: 1, chatId: 'alt-1' }, p: null, a: 1 },
                { m: { role: 'char', data: 'second alternative', time: 2, chatId: 'alt-2' }, p: null, a: 2 },
            ]
        }
        return db as unknown as Database
    }

    function flipByte(memory: MemoryBackend, key: string): void {
        const bytes = new Uint8Array(memory.snapshot().get(key) as Uint8Array)
        bytes[FRAME_HEADER_BYTES + 1] ^= 0xff
        memory.poke(key, bytes)
    }

    const altIdentityOf = (entry: ShardEntry): string => `${IDENTITY.chat}${entry.u}:${entry.chats[0].cid}:alt:0`

    test.each(['readCharacter', 'load'] as const)('%s: a damaged alternatives unit is dropped and named, the conversation is whole (regression reproducer)', async (how) => {
        const booted = await bootOf(archivingWithAlt())
        const entry = entryOf(booted, 0)
        const altKey = keyOfRef((entry.chats[0].alt ?? [])[0])
        const intact = assembleCharacter(entry, booted.source) as unknown as { chats: Obj[] }
        flipByte(booted.memory, altKey)
        const read = await booted.residency[how](entry.u)
        expect(read.status).toBe('ok')
        if (read.status !== 'ok') {
            return
        }
        expect(read.droppedAlt).toHaveLength(1)
        expect(read.droppedAlt[0]).toMatchObject({ kind: 'chat', chaId: entry.chaId, chatId: entry.chats[0].cid, part: 'alt', key: altKey })
        const chats = (read.value.character as unknown as { chats: Obj[] }).chats
        expect(chats[0].message).toEqual(intact.chats[0].message)
        expect(Object.hasOwn(chats[0], 'alt')).toBe(false)
        expect(chats.slice(1)).toEqual(intact.chats.slice(1))
        expect(read.source.get(altKey)).toBeUndefined()
        const dropped = booted.encoder.acknowledged().units.get(altIdentityOf(entry))
        expect(dropped?.digest, how).toBeUndefined()
    })

    test('a load with nothing dropped reports none and hydrates the alternatives unit', async () => {
        const booted = await bootOf(archivingWithAlt())
        const entry = entryOf(booted, 1)
        const read = await booted.residency.load(entry.u)
        expect(read.status).toBe('ok')
        if (read.status === 'ok') {
            expect(read.droppedAlt).toEqual([])
            expect((read.value.character as unknown as { chats: Obj[] }).chats[0].alt).toHaveLength(2)
        }
        expect(booted.encoder.acknowledged().units.get(altIdentityOf(entry))?.digest).toBeDefined()
    })

    test('a damaged message chunk still makes the read damaged when an alternatives unit is damaged too', async () => {
        const booted = await bootOf(archivingWithAlt())
        const entry = entryOf(booted, 0)
        flipByte(booted.memory, keyOfRef((entry.chats[0].alt ?? [])[0]))
        flipByte(booted.memory, keyOfRef(entry.chats[0].chunks[0]))
        const read = await booted.residency.load(entry.u)
        expect(read).toMatchObject({ status: 'error', kind: 'damaged' })
    })

    test('when the commit key no longer names the tree, the read refuses without damage and hydrates nothing', async () => {
        const booted = await bootOf(archivingWithAlt(), {
            backend: memory => ({ ...memory, readCommit: async () => ({ ...(await memory.readCommit()), bytes: null }) }),
        })
        const entry = entryOf(booted, 0)
        flipByte(booted.memory, keyOfRef((entry.chats[0].alt ?? [])[0]))
        const read = await booted.residency.load(entry.u)
        expect(read.status).toBe('error')
        expect(read).not.toHaveProperty('kind')
        const hydrated = [...booted.encoder.acknowledged().units].filter(([identity, unit]) => identity.includes(entry.u) && unit.digest !== undefined)
        expect(hydrated).toEqual([])
    })
})

describe('new behaviour: the memory the alternatives share, on a character load', () => {
    const SHARED_CHAT = 'chat-shared'
    const built = () => sharedUnits(memoryRecords())

    /** Boots with the first chat of the first stub replaced by the shared form; `keys` are the units put, records first. */
    async function bootShared(units: BuiltUnit[]): Promise<{ booted: Booted, keys: string[] }> {
        const db = archiving() as unknown as Obj
        const first = (db.characters as Obj[])[0]
        const chat = (first.chats as Obj[])[0]
        chat.id = SHARED_CHAT
        chat.alt = [memoryRecords()[2]]
        let keys: string[] = []
        const booted = await bootOf(db as unknown as Database, {
            install: (memory, manifestKey) => { keys = installAlt(memory, manifestKey, SHARED_CHAT, units).keys },
        })
        return { booted, keys }
    }

    const stripped = (): Obj[] => memoryRecords().map((record, index) => {
        const out = JSON.parse(JSON.stringify(record)) as Obj
        if (index < 2) {
            delete (out.mem as Obj).hypaV3Data
        }
        if (index === 0) {
            delete (out.mem as Obj).hypaV2Data
        }
        return out
    })

    function damaged(memory: MemoryBackend, key: string): void {
        const bytes = new Uint8Array(memory.snapshot().get(key) as Uint8Array)
        bytes[FRAME_HEADER_BYTES + 1] ^= 0xff
        memory.poke(key, bytes)
    }

    function entryOfShared(booted: Booted): ShardEntry {
        return booted.entries.find(entry => entry.chats.some(chat => chat.cid === SHARED_CHAT)) as ShardEntry
    }

    async function loadOk(booted: Booted) {
        const read = await booted.residency.readCharacter(entryOfShared(booted).u)
        expect(read.status).toBe('ok')
        if (read.status !== 'ok') {
            throw new Error(`The read was ${read.status}.`)
        }
        const chats = (read.value.character as unknown as { chats: Obj[] }).chats
        return { read, chat: chats[0] }
    }

    test('an intact shared form loads whole and grants the restore basis', async () => {
        const { booted } = await bootShared([...built().records, ...built().pools])
        const grant = vi.spyOn(booted.encoder, 'grantRestoreBasis')
        const { read, chat } = await loadOk(booted)
        expect(read.droppedAlt).toEqual([])
        expect(chat.alt).toEqual(memoryRecords())
        booted.residency.installed(read)
        expect(grant).toHaveBeenCalledTimes(1)
    })

    test.each([
        ['a damaged pool unit', 'flip', 'damaged'],
        ['a missing pool unit', 'remove', 'missing'],
        ['a pool Ref that is gone', 'gone', 'missing'],
    ] as const)('%s: the character opens, the kept rerolls lose only the memory, and no restore basis is granted', async (_name, how, why) => {
        const units = built()
        const { booted, keys } = await bootShared(how === 'gone' ? units.records : [...units.records, ...units.pools])
        const target = how === 'gone' ? keys[0] : keys[1]
        if (how === 'flip') {
            damaged(booted.memory, target)
        } else if (how === 'remove') {
            booted.memory.poke(target, null)
        }
        const grant = vi.spyOn(booted.encoder, 'grantRestoreBasis')
        const { read, chat } = await loadOk(booted)
        expect(read.droppedAlt).toEqual([{ kind: 'chat', chaId: entryOfShared(booted).chaId, chatId: SHARED_CHAT, part: 'altMemory', key: target, why }])
        expect(chat.alt).toEqual(stripped())
        booted.residency.installed(read)
        expect(grant).not.toHaveBeenCalled()
    })

    test('a damaged record unit is dropped as part alt and a damaged pool unit beside it as altMemory', async () => {
        const units = sharedUnits(memoryRecords(), { recordsPerUnit: 1 })
        const { booted, keys } = await bootShared([...units.records, ...units.pools])
        damaged(booted.memory, keys[2])
        damaged(booted.memory, keys[3])
        const { read, chat } = await loadOk(booted)
        expect(read.droppedAlt.map(leaf => leaf.kind === 'chat' && leaf.part).sort()).toEqual(['alt', 'altMemory'])
        expect(chat.alt).toEqual(stripped().slice(0, 2))
    })

    test('a damaged record unit alone is dropped as part alt and the other records keep their memory', async () => {
        const units = sharedUnits(memoryRecords(), { recordsPerUnit: 1 })
        const { booted, keys } = await bootShared([...units.records, ...units.pools])
        damaged(booted.memory, keys[0])
        const { read, chat } = await loadOk(booted)
        expect(read.droppedAlt).toEqual([expect.objectContaining({ part: 'alt', key: keys[0], why: 'damaged' })])
        expect(chat.alt).toEqual(memoryRecords().slice(1))
    })

    test('when only pool units are left the character loads with no alt field', async () => {
        const units = built()
        const { booted, keys } = await bootShared([...units.records, ...units.pools])
        damaged(booted.memory, keys[0])
        const grant = vi.spyOn(booted.encoder, 'grantRestoreBasis')
        const { read, chat } = await loadOk(booted)
        expect(chat).not.toHaveProperty('alt')
        booted.residency.installed(read)
        expect(grant).not.toHaveBeenCalled()
    })

    // HypaV2 keeps two lists in one store: losing either loses the whole store key.
    const hypaV2 = () => [{
        m: { role: 'char', data: 'kept', chatId: 'r-1' }, p: 'msg-1', a: 1,
        mem: { hypaV2Data: { mainChunks: [chunkItem('m1')], chunks: [chunkItem('c1')], lastMainChunkID: 0 }, hypaV3Data: { summaries: [summary('a')] } },
    }]

    test.each([['mainChunks', 1], ['chunks', 2]] as const)('a HypaV2 record with only %s unresolved loads without the whole hypaV2Data key', async (_list, poolIndex) => {
        // One item per pool unit, in first-use order: the summary, the main chunk, the chunk.
        const units = sharedUnits(hypaV2(), { itemsPerPool: 1 })
        const { booted, keys } = await bootShared([...units.records, ...units.pools])
        damaged(booted.memory, keys[units.records.length + poolIndex])
        const { read, chat } = await loadOk(booted)
        expect(read.droppedAlt).toEqual([expect.objectContaining({ part: 'altMemory', why: 'damaged' })])
        expect(chat.alt).toEqual([{ ...hypaV2()[0], mem: { hypaV3Data: { summaries: [summary('a')] } } }])
    })

    test.each([
        ['a number that is not finite', '{"pool":[{"x":1e999}],"recs":[],"v":2}'],
        ['a list nested 1,001 deep', `{"pool":[${'['.repeat(1001)}${']'.repeat(1001)}],"recs":[],"v":2}`],
        ['a list nested 20,000 deep', `{"pool":[${'['.repeat(20000)}${']'.repeat(20000)}],"recs":[],"v":2}`],
    ])('a pool item with %s makes its unit damaged and never throws', async (_name, payload) => {
        const units = built()
        const { booted, keys } = await bootShared([...units.records, ...units.pools, { payload, count: 0 }])
        const { read, chat } = await loadOk(booted)
        expect(read.droppedAlt).toEqual([expect.objectContaining({ part: 'altMemory', key: keys[2], why: 'damaged' })])
        // The good pool unit is still read, so every record resolves.
        expect(chat.alt).toEqual(memoryRecords())
    })

    test('a hostile item in the only pool unit leaves the records without the memory', async () => {
        const units = built()
        const { booted, keys } = await bootShared([...units.records, { ...poolUnit([]), payload: '{"pool":[{"x":1e999}],"recs":[],"v":2}' }])
        const { read, chat } = await loadOk(booted)
        expect(read.droppedAlt).toEqual([expect.objectContaining({ part: 'altMemory', key: keys[1], why: 'damaged' })])
        expect(chat.alt).toEqual(stripped())
    })
})

describe('new behaviour: the stub for a live character', () => {
    test('it names the acknowledged entry\'s entity and carries the live fields a stub may change', async () => {
        const booted = await bootOf(archiving())
        const entry = entryOf(booted, 1)
        const read = await booted.residency.load(entry.u)
        if (read.status !== 'ok') {
            throw new Error('The load failed.')
        }
        const live = JSON.parse(JSON.stringify(read.value.character)) as Obj
        live.name = 'Renamed since the commit'
        live.trashTime = 5150
        live.lastInteraction = 99
        live.creatorNotes = 'new notes'
        live.tags = ['fresh']
        const stub = booted.residency.stubFor(live as unknown as character) as Obj
        expect(stub.coldstorage).toBe(entry.u)
        expect(stub.chaId).toBe(entry.chaId)
        expect(stub.name).toBe('Renamed since the commit')
        expect(stub.trashTime).toBe(5150)
        expect(stub.lastInteraction).toBe(99)
        expect(stub.creatorNotes).toBe('new notes')
        expect(stub.tags).toEqual(['fresh'])
        expect(stub.coldChatCount).toBe(entry.chats.length)
        expect(stub.chatPage).toBe(0)
        const untouched = booted.residency.stubFor(JSON.parse(JSON.stringify(read.value.character)) as character) as Obj
        const { chats: untouchedChats, ...untouchedFields } = untouched
        const { chats: baseChats, ...baseFields } = stubFromEntry(entry) as Obj
        expect(untouchedFields).toEqual(baseFields)
        expect(untouchedChats).toHaveLength(1)
        expect(baseChats).toHaveLength(1)
    })

    test('a character the encoding does not hold has no stub, and neither has one whose id is shared', async () => {
        const db = archiving(4) as unknown as Obj
        const characters = db.characters as Obj[]
        characters[1] = { ...characters[1], chaId: characters[0].chaId, name: 'Second holder' }
        const booted = await bootOf(db as unknown as Database)
        expect(booted.residency.stubFor({ ...(characters[2] as unknown as character), chaId: 'never-saved' })).toBeNull()
        expect(booted.residency.stubFor(characters[0] as unknown as character)).toBeNull()
        const [one] = booted.db.characters.filter(slot => slot.chaId === String(characters[2].chaId))
        expect(one.type).toBe('character')
    })
})

describe('new behaviour: the residency follows the latest acknowledged encoding', () => {
    test('after a pass renames a character the entry and the stub carry the new name, and a unit read follows the new entry', async () => {
        const booted = await bootOf(archiving(), { })
        const entry = entryOf(booted, 0)
        const read = await booted.residency.load(entry.u)
        if (read.status !== 'ok') {
            throw new Error('The load failed.')
        }
        expect(booted.residency.entryOf(entry.u)?.name).toBe(entry.name)

        const loaded = JSON.parse(JSON.stringify(read.value.character)) as Obj
        loaded.name = 'Renamed and saved'
        const live = booted.db as unknown as { characters: Obj[] }
        live.characters[live.characters.findIndex(slot => slot.chaId === entry.chaId)] = loaded
        const pass = await booted.encoder.plan(booted.db, { marked: new Set([entry.chaId]), modules: false, whole: false })
        const { mint } = createKeyMint(seededEnv(900), null)
        const built = await pass.commitRequest().build({ mint, seq: 2, now: NOW })
        for (const unit of built.units) {
            await booted.memory.putUnit(unit.key, unit.bytes)
        }
        pass.acknowledge()

        expect(booted.residency.entryOf(entry.u)?.name).toBe('Renamed and saved')
        const stub = booted.residency.stubFor(loaded as unknown as character) as Obj
        expect(stub.name).toBe('Renamed and saved')
        const again = await booted.residency.readCharacter(entry.u)
        expect(again.status === 'ok' ? again.value.character.name : null).toBe('Renamed and saved')
    })
})

describe('new behaviour: the residency works over the save loop\'s own context', () => {
    test('a verdict derives its lists from the context it was created with, and a hydrate of an earlier read makes the copy clean', async () => {
        let derivations = 0
        const counting: ListDerivation = {
            ...fakeLists,
            characterAssets: (character) => { derivations += 1; return fakeLists.characterAssets(character) },
        }
        const booted = await bootOf(archiving(), { lists: counting })
        const entry = entryOf(booted, 0)
        const copy = await booted.residency.readCharacter(entry.u)
        if (copy.status !== 'ok') {
            throw new Error('The copy read failed.')
        }
        expect(booted.residency.verdict(copy.value.character as unknown as character)).toBe('unknown')

        booted.residency.hydrate(copy)
        derivations = 0
        expect(booted.residency.verdict(copy.value.character as unknown as character)).toBe('clean')
        expect(derivations).toBeGreaterThan(0)
    })
})

describe('contract: the residency reads and hydrates one module', () => {
    /** A boot whose module units carry no digest, as the units of a module stub will (the boot did not read them). */
    async function bootedWithoutModuleDigests(options: Parameters<typeof bootOf>[1] = {}) {
        const booted = await bootOf(archiving(2), options)
        const index = booted.encoder.acknowledged().objects?.moduleIndex
        if (index === undefined) {
            throw new Error('The boot holds no module index.')
        }
        const handles = moduleHandles(index.entries)
        const identitiesOf = (handle: string): string[] => [IDENTITY.module, IDENTITY.alModule, IDENTITY.ilModule].map(prefix => `${prefix}${handle}`)
        for (const handle of handles) {
            for (const identity of identitiesOf(handle)) {
                const unit = booted.encoder.acknowledged().units.get(identity)
                if (unit !== undefined) {
                    delete unit.digest
                }
            }
        }
        const digestOf = (identity: string): string | undefined => booted.encoder.acknowledged().units.get(identity)?.digest
        return { booted, index, handles, identitiesOf, digestOf }
    }

    function withHeader(bytes: Uint8Array, edit: (header: Uint8Array) => void): Uint8Array {
        const out = new Uint8Array(bytes)
        edit(out.subarray(0, 12))
        new DataView(out.buffer, out.byteOffset + 12, 4).setUint32(0, crc32(out.subarray(0, 12)), true)
        return out
    }

    test('moduleEntryOf answers the entry of the acknowledged module index by handle, and null for a handle it does not hold', async () => {
        const { booted, index, handles } = await bootedWithoutModuleDigests()
        expect(handles.length).toBeGreaterThanOrEqual(2)
        handles.forEach((handle, position) => expect(booted.residency.moduleEntryOf(handle)).toBe(index.entries[position]))
        expect(booted.residency.moduleEntryOf('no-such-module#0')).toBeNull()
        expect(booted.residency.moduleEntryOf(`${index.entries[0].id}#1`)).toBeNull()
    })

    test('readModule answers a copy of the stored module and hydrates nothing', async () => {
        const { booted, index, handles, identitiesOf, digestOf } = await bootedWithoutModuleDigests()
        const read = await booted.residency.readModule(handles[1])
        if (read.status !== 'ok') {
            throw new Error(`The module read ${read.status}.`)
        }
        expect(read.entry).toBe(index.entries[1])
        expect(read.handle).toBe(handles[1])
        expect(read.value).toEqual((JSON.parse(JSON.stringify(booted.db)) as { modules: unknown[] }).modules[1])
        expect(read.source.get(keyOfRef(read.entry.unit))).toBeDefined()
        expect(read.bytes).toBeGreaterThan(0)
        expect(identitiesOf(handles[1]).every(identity => digestOf(identity) === undefined)).toBe(true)
    })

    test('hydrateModule gives the module\'s units their digests in place and leaves every other module without one', async () => {
        const { booted, handles, identitiesOf, digestOf } = await bootedWithoutModuleDigests()
        const read = await booted.residency.readModule(handles[1])
        if (read.status !== 'ok') {
            throw new Error(`The module read ${read.status}.`)
        }
        booted.residency.hydrateModule(read)
        const units = booted.encoder.acknowledged().units
        expect(digestOf(`${IDENTITY.module}${handles[1]}`)).toBe(unitDigest(read.source.get(keyOfRef(read.entry.unit)) as Uint8Array))
        expect(units.get(`${IDENTITY.alModule}${handles[1]}`)?.digest).toBeDefined()
        for (const handle of handles.filter(candidate => candidate !== handles[1])) {
            expect(identitiesOf(handle).every(identity => digestOf(identity) === undefined), handle).toBe(true)
        }
    })

    test('a read that went stale hydrates nothing: the acknowledged encoding names another unit for the module', async () => {
        const { booted, handles, digestOf } = await bootedWithoutModuleDigests()
        const read = await booted.residency.readModule(handles[1])
        if (read.status !== 'ok') {
            throw new Error(`The module read ${read.status}.`)
        }
        const held = booted.encoder.acknowledged().units.get(`${IDENTITY.module}${handles[1]}`)
        if (held === undefined) {
            throw new Error('The module unit is not registered.')
        }
        held.key = 'a-key-the-read-did-not-name'
        booted.residency.hydrateModule(read)
        expect(digestOf(`${IDENTITY.module}${handles[1]}`)).toBeUndefined()
    })

    test('a handle the acknowledged encoding does not hold is an error with reason no-entry', async () => {
        const { booted } = await bootedWithoutModuleDigests()
        const read = await booted.residency.readModule('no-such-module#0')
        expect(read).toMatchObject({ status: 'error', reason: 'no-entry' })
    })

    test('a module unit that is absent, damaged or not a module is an error with reason damaged, and the store is untouched', async () => {
        const { booted, index, handles } = await bootedWithoutModuleDigests()
        const key = keyOfRef(index.entries[1].unit)
        const original = booted.memory.snapshot().get(key) as Uint8Array
        try {
            booted.memory.poke(key, null)
            expect(await booted.residency.readModule(handles[1])).toMatchObject({ status: 'error', reason: 'damaged' })
            const flipped = new Uint8Array(original)
            flipped[flipped.length - 1] ^= 0xff
            booted.memory.poke(key, flipped)
            expect(await booted.residency.readModule(handles[1])).toMatchObject({ status: 'error', reason: 'damaged' })
        } finally {
            booted.memory.poke(key, original)
        }
        expect((await booted.residency.readModule(handles[1])).status).toBe('ok')
    })

    test('a module unit a newer build wrote is an error with reason too-new', async () => {
        const { booted, index, handles } = await bootedWithoutModuleDigests()
        const key = keyOfRef(index.entries[1].unit)
        const original = booted.memory.snapshot().get(key) as Uint8Array
        try {
            booted.memory.poke(key, withHeader(original, header => { header[4] = 9 }))
            expect(await booted.residency.readModule(handles[1])).toMatchObject({ status: 'error', reason: 'too-new' })
        } finally {
            booted.memory.poke(key, original)
        }
    })

    test('an asset list that is absent or damaged is not an error: the module reads ok and that list has no bytes in the source', async () => {
        const { booted, index, handles } = await bootedWithoutModuleDigests()
        const key = keyOfRef(index.entries[1].al)
        const original = booted.memory.snapshot().get(key) as Uint8Array
        try {
            for (const bytes of [null, original.slice(0, 4)]) {
                booted.memory.poke(key, bytes)
                const read = await booted.residency.readModule(handles[1])
                expect(read.status).toBe('ok')
                if (read.status === 'ok') {
                    expect(read.source.get(key)).toBeUndefined()
                    booted.residency.hydrateModule(read)
                    expect(booted.encoder.acknowledged().units.get(`${IDENTITY.alModule}${handles[1]}`)?.digest).toBeUndefined()
                    expect(booted.encoder.acknowledged().units.get(`${IDENTITY.module}${handles[1]}`)?.digest).toBeDefined()
                }
            }
        } finally {
            booted.memory.poke(key, original)
        }
    })

    test('a module unit that matches its Ref but holds no module object is an error with reason damaged', async () => {
        const { booted, index, handles } = await bootedWithoutModuleDigests()
        const entry = index.entries[1]
        const key = keyOfRef(entry.unit)
        const framed = encodeUnit(UNIT_TYPE.module, { v: 1, module: 5 })
        booted.memory.poke(key, framed)
        entry.unit = refOfFrame(key, framed)
        const read = await booted.residency.readModule(handles[1])
        expect(read).toMatchObject({ status: 'error', reason: 'damaged' })
        if (read.status === 'error') {
            expect(read.error).toBeInstanceOf(CodecAssembleError)
        }
    })

    test('after an acknowledged pass that changes the module index, moduleEntryOf answers the new entries', async () => {
        const { booted, handles } = await bootedWithoutModuleDigests()
        const before = booted.residency.moduleEntryOf(handles[1])
        expect(before?.name).not.toBe('Renamed after boot')
        const live = booted.db as unknown as { modules: Obj[] }
        live.modules[1] = { ...live.modules[1], name: 'Renamed after boot' }
        const pass = await booted.encoder.plan(booted.db, { marked: new Set(), modules: true, whole: false })
        const { mint } = createKeyMint(seededEnv(901), null)
        const built = await pass.commitRequest().build({ mint, seq: 2, now: NOW })
        for (const unit of built.units) {
            await booted.memory.putUnit(unit.key, unit.bytes)
        }
        pass.acknowledge()
        const after = booted.residency.moduleEntryOf(handles[1])
        expect(after).not.toBe(before)
        expect(after?.name).toBe('Renamed after boot')
        const read = await booted.residency.readModule(handles[1])
        expect(read.status === 'ok' ? read.entry : null).toBe(after)
    })

    test('a failing store is an error with reason unreadable and the cause, never damage', async () => {
        const { booted, handles } = await bootedWithoutModuleDigests({
            backend: memory => ({
                ...memory,
                readUnits: async () => { throw new Store2BackendFailureError('the disk went away') },
            }),
        })
        const read = await booted.residency.readModule(handles[1])
        expect(read).toMatchObject({ status: 'error', reason: 'unreadable' })
        if (read.status === 'error') {
            expect(read.error).toBeInstanceOf(Store2BackendFailureError)
        }
    })
})

describe('contract: moduleIsStored judges a module against the acknowledged encoding', () => {
    /** A boot with the real list derivation whose module units carry no digest; one module is then read and hydrated. */
    async function hydratedModule() {
        const booted = await bootOf(archiving(2), { lists: createListDerivation() })
        const index = booted.encoder.acknowledged().objects?.moduleIndex
        if (index === undefined) {
            throw new Error('The boot holds no module index.')
        }
        const handles = moduleHandles(index.entries)
        const identitiesOf = (handle: string): string[] => [IDENTITY.module, IDENTITY.alModule, IDENTITY.ilModule].map(prefix => `${prefix}${handle}`)
        for (const handle of handles) {
            for (const identity of identitiesOf(handle)) {
                delete booted.encoder.acknowledged().units.get(identity)?.digest
            }
        }
        const read = await booted.residency.readModule(handles[1])
        if (read.status !== 'ok') {
            throw new Error(`The module read ${read.status}.`)
        }
        return { booted, handles, read, identitiesOf }
    }

    const unitOf = (booted: Booted, identity: string) => {
        const unit = booted.encoder.acknowledged().units.get(identity)
        if (unit === undefined) {
            throw new Error(`${identity} is not registered.`)
        }
        return unit
    }

    test('is true for the stored body once hydrated, and false before: no unit has a digest to reuse', async () => {
        const { booted, handles, read } = await hydratedModule()
        expect(booted.residency.moduleIsStored(handles[1], structuredClone(read.value))).toBe(false)
        booted.residency.hydrateModule(read)
        expect(booted.residency.moduleIsStored(handles[1], structuredClone(read.value))).toBe(true)
    })

    test('is false for an edit, a stub, an unknown handle and a body that is not an object', async () => {
        const { booted, handles, read } = await hydratedModule()
        booted.residency.hydrateModule(read)
        expect(booted.residency.moduleIsStored(handles[1], { ...structuredClone(read.value), name: 'edited' })).toBe(false)
        const entry = booted.residency.moduleEntryOf(handles[1])
        if (entry === null) {
            throw new Error('The module has no entry.')
        }
        expect(booted.residency.moduleIsStored(handles[1], moduleStubOf(entry))).toBe(false)
        expect(booted.residency.moduleIsStored('no-such-module#0', structuredClone(read.value))).toBe(false)
        expect(booted.residency.moduleIsStored(handles[1], 5)).toBe(false)
    })

    test('is false when the module unit\'s digest is not the stored one, or its key is not the one the entry names', async () => {
        const { booted, handles, read } = await hydratedModule()
        booted.residency.hydrateModule(read)
        const unit = unitOf(booted, `${IDENTITY.module}${handles[1]}`)
        const digest = unit.digest
        const key = unit.key
        unit.digest = `${digest ?? ''}x`
        expect(booted.residency.moduleIsStored(handles[1], structuredClone(read.value))).toBe(false)
        unit.digest = digest
        expect(booted.residency.moduleIsStored(handles[1], structuredClone(read.value))).toBe(true)
        unit.key = 'a-key-the-entry-does-not-name'
        expect(booted.residency.moduleIsStored(handles[1], structuredClone(read.value))).toBe(false)
        unit.key = key
    })

    test('W11 guard: is false when the module unit\'s ref head is not the one the entry names although its digest, bytes and both list units still match', async () => {
        const { booted, handles, read } = await hydratedModule()
        booted.residency.hydrateModule(read)
        const unit = unitOf(booted, `${IDENTITY.module}${handles[1]}`)
        const tail = unit.ref[0]
        expect(booted.residency.moduleIsStored(handles[1], structuredClone(read.value))).toBe(true)
        unit.ref[0] = `${tail}x`
        expect(booted.residency.moduleIsStored(handles[1], structuredClone(read.value))).toBe(false)
        unit.ref[0] = tail
        expect(booted.residency.moduleIsStored(handles[1], structuredClone(read.value))).toBe(true)
    })

    test('is false when a list unit has no digest although the module unit has one', async () => {
        const { booted, handles, read } = await hydratedModule()
        booted.residency.hydrateModule(read)
        for (const prefix of [IDENTITY.alModule, IDENTITY.ilModule]) {
            const unit = unitOf(booted, `${prefix}${handles[1]}`)
            const digest = unit.digest
            delete unit.digest
            expect(booted.residency.moduleIsStored(handles[1], structuredClone(read.value)), prefix).toBe(false)
            unit.digest = digest
            expect(booted.residency.moduleIsStored(handles[1], structuredClone(read.value)), prefix).toBe(true)
        }
    })

    test('is false for every module when the list derivation carries no list versions', async () => {
        const booted = await bootOf(archiving(2))
        const index = booted.encoder.acknowledged().objects?.moduleIndex
        const handles = moduleHandles(index?.entries ?? [])
        const read = await booted.residency.readModule(handles[1])
        if (read.status !== 'ok') {
            throw new Error(`The module read ${read.status}.`)
        }
        booted.residency.hydrateModule(read)
        expect(booted.residency.moduleIsStored(handles[1], structuredClone(read.value))).toBe(false)
    })
})

describe('contract: moduleIsStored proves a module from the payload print recorded when it was read', () => {
    async function hydratedModule() {
        const booted = await bootOf(archiving(2), { lists: createListDerivation() })
        const index = booted.encoder.acknowledged().objects?.moduleIndex
        if (index === undefined) {
            throw new Error('The boot holds no module index.')
        }
        const handles = moduleHandles(index.entries)
        for (const handle of handles) {
            for (const prefix of [IDENTITY.module, IDENTITY.alModule, IDENTITY.ilModule]) {
                delete booted.encoder.acknowledged().units.get(`${prefix}${handle}`)?.digest
            }
        }
        const read = await booted.residency.readModule(handles[1])
        if (read.status !== 'ok') {
            throw new Error(`The module read ${read.status}.`)
        }
        return { booted, handles, read }
    }

    /** The module with one character of `name` replaced by another of the same UTF-8 length. */
    function sameLengthEdit(value: JsonObject): JsonObject {
        const name = value.name
        if (typeof name !== 'string' || !/^[\x20-\x7e]+$/.test(name)) {
            throw new Error('The fixture module name is not printable ASCII.')
        }
        const last = name.slice(-1)
        return { ...structuredClone(value), name: `${name.slice(0, -1)}${last === 'x' ? 'y' : 'x'}` }
    }

    test('RS1 reproducer: proving an unedited copy of a hydrated module computes no SHA-256', async () => {
        const { booted, handles, read } = await hydratedModule()
        booted.residency.hydrateModule(read)
        const update = vi.spyOn(Sha256.prototype, 'update')
        try {
            expect(booted.residency.moduleIsStored(handles[1], structuredClone(read.value))).toBe(true)
            expect(update).not.toHaveBeenCalled()
        } finally {
            update.mockRestore()
        }
    })

    test('RS2 guard, new surface: a copy with one character replaced by another of the same length is not the stored module', async () => {
        const { booted, handles, read } = await hydratedModule()
        booted.residency.hydrateModule(read)
        expect(booted.residency.moduleIsStored(handles[1], structuredClone(read.value))).toBe(true)
        expect(booted.residency.moduleIsStored(handles[1], sameLengthEdit(read.value))).toBe(false)
    })

    test('RS3 guard, new surface: a read whose frames sit at an unaligned offset records a print that still proves the copy', async () => {
        const { booted, handles, read } = await hydratedModule()
        const unaligned: UnitSource = {
            get(key) {
                const frame = read.source.get(key)
                if (frame === undefined) {
                    return undefined
                }
                const padded = new Uint8Array(frame.length + 1)
                padded.set(frame, 1)
                return padded.subarray(1)
            },
        }
        expect(unaligned.get(keyOfRef(read.entry.unit))?.byteOffset).toBe(1)
        booted.residency.hydrateModule({ ...read, source: unaligned })
        expect(booted.residency.moduleIsStored(handles[1], structuredClone(read.value))).toBe(true)
        expect(booted.residency.moduleIsStored(handles[1], sameLengthEdit(read.value))).toBe(false)
    })

    test('RS5 guard, new surface: digests without a read-time record prove nothing until the module is hydrated', async () => {
        const { booted, handles, read } = await hydratedModule()
        const units = booted.encoder.acknowledged().units
        const named: Array<[string, Ref]> = [
            [`${IDENTITY.module}${handles[1]}`, read.entry.unit],
            [`${IDENTITY.alModule}${handles[1]}`, read.entry.al],
            [`${IDENTITY.ilModule}${handles[1]}`, read.entry.il ?? read.entry.al],
        ]
        for (const [identity, ref] of named) {
            const unit = units.get(identity)
            const bytes = checkedBytes(read.source, ref)
            if (unit === undefined || bytes === undefined) {
                throw new Error(`${identity} cannot be digested by hand.`)
            }
            unit.digest = unitDigest(bytes)
        }
        expect(booted.residency.moduleIsStored(handles[1], structuredClone(read.value))).toBe(false)
        booted.residency.hydrateModule(read)
        expect(booted.residency.moduleIsStored(handles[1], structuredClone(read.value))).toBe(true)
    })
    test('GX1 guard, new surface: a read that went stale during a commit records nothing for the new unit', async () => {
        const { booted, handles, read } = await hydratedModule()
        const unit = booted.encoder.acknowledged().units.get(`${IDENTITY.module}${handles[1]}`)
        if (unit === undefined) {
            throw new Error('The boot holds no module unit.')
        }
        const readKey = unit.key
        unit.key = 'a-unit-the-read-did-not-read'
        unit.digest = 'a-digest-of-the-newer-unit'
        booted.residency.hydrateModule(read)
        expect(booted.residency.moduleIsStored(handles[1], structuredClone(read.value))).toBe(false)
        unit.key = readKey
        delete unit.digest
        booted.residency.hydrateModule(read)
        expect(booted.residency.moduleIsStored(handles[1], structuredClone(read.value))).toBe(true)
    })
})

describe('contract: storedPrintOf hands out the recorded print only while it still describes the acknowledged unit', () => {
    async function hydratedModule() {
        const booted = await bootOf(archiving(2), { lists: createListDerivation() })
        const index = booted.encoder.acknowledged().objects?.moduleIndex
        if (index === undefined) {
            throw new Error('The boot holds no module index.')
        }
        const handles = moduleHandles(index.entries)
        for (const handle of handles) {
            for (const prefix of [IDENTITY.module, IDENTITY.alModule, IDENTITY.ilModule]) {
                delete booted.encoder.acknowledged().units.get(`${prefix}${handle}`)?.digest
            }
        }
        const read = await booted.residency.readModule(handles[1])
        if (read.status !== 'ok') {
            throw new Error(`The module read ${read.status}.`)
        }
        return { booted, handles, read }
    }

    test('U4 guard, new surface: the identical frozen record comes back across calls and repeat hydration', async () => {
        const { booted, handles, read } = await hydratedModule()
        booted.residency.hydrateModule(read)
        const first = booted.residency.storedPrintOf(handles[1])
        expect(first).not.toBeNull()
        expect(Object.isFrozen(first)).toBe(true)
        expect(booted.residency.storedPrintOf(handles[1])).toBe(first)
        booted.residency.hydrateModule(read)
        expect(booted.residency.storedPrintOf(handles[1])).toBe(first)
    })

    test('U5 guard, new surface: null after a digest or key tamper, a missing list digest, an unknown list version, or no hydration', async () => {
        const { booted, handles, read } = await hydratedModule()
        expect(booted.residency.storedPrintOf(handles[1])).toBeNull()
        booted.residency.hydrateModule(read)
        expect(booted.residency.storedPrintOf(handles[1])).not.toBeNull()
        expect(booted.residency.storedPrintOf('no-such-module#0')).toBeNull()
        const units = booted.encoder.acknowledged().units
        const moduleUnit = units.get(`${IDENTITY.module}${handles[1]}`)
        const listUnit = units.get(`${IDENTITY.alModule}${handles[1]}`)
        if (moduleUnit === undefined || moduleUnit.digest === undefined || listUnit === undefined || listUnit.digest === undefined) {
            throw new Error('The hydrated module holds no digests.')
        }
        const { digest, key } = moduleUnit
        moduleUnit.digest = 'another-digest'
        expect(booted.residency.storedPrintOf(handles[1])).toBeNull()
        moduleUnit.digest = digest
        moduleUnit.key = 'another-key'
        expect(booted.residency.storedPrintOf(handles[1])).toBeNull()
        moduleUnit.key = key
        expect(booted.residency.storedPrintOf(handles[1])).not.toBeNull()
        const listDigest = listUnit.digest
        delete listUnit.digest
        expect(booted.residency.storedPrintOf(handles[1])).toBeNull()
        listUnit.digest = listDigest
        const version = read.entry.al[3]
        read.entry.al[3] = version + 1000
        expect(booted.residency.storedPrintOf(handles[1])).toBeNull()
        read.entry.al[3] = version
        expect(booted.residency.storedPrintOf(handles[1])).not.toBeNull()
    })
})
describe('contract: moduleVerdict judges a resident module against the acknowledged encoding', () => {
    /** A boot with the real list derivation whose module units carry no digest; one module is then read and hydrated, as a loader does. */
    async function loadedModule(options: { hydrate?: boolean } = {}) {
        const booted = await bootOf(archiving(2), { lists: createListDerivation() })
        const index = booted.encoder.acknowledged().objects?.moduleIndex
        if (index === undefined) {
            throw new Error('The boot holds no module index.')
        }
        const handles = moduleHandles(index.entries)
        for (const handle of handles) {
            for (const prefix of [IDENTITY.module, IDENTITY.alModule, IDENTITY.ilModule]) {
                delete booted.encoder.acknowledged().units.get(`${prefix}${handle}`)?.digest
            }
        }
        const read = await booted.residency.readModule(handles[1])
        if (read.status !== 'ok') {
            throw new Error(`The module read ${read.status}.`)
        }
        if (options.hydrate !== false) {
            booted.residency.hydrateModule(read)
        }
        const handle = handles[1]
        return { booted, index, handles, handle, read, live: uniqueIdHandles(index.entries), slot: structuredClone(read.value) }
    }

    const unitOf = (booted: Booted, identity: string) => {
        const unit = booted.encoder.acknowledged().units.get(identity)
        if (unit === undefined) {
            throw new Error(`${identity} is not registered.`)
        }
        return unit
    }

    /** Writes the module list of `db` as one pass and acknowledges it, as the save loop's commit does. */
    async function commitModules(booted: Booted): Promise<void> {
        const pass = await booted.encoder.plan(booted.db, { marked: new Set(), modules: true, whole: false })
        const { mint } = createKeyMint(seededEnv(901), null)
        const built = await pass.commitRequest().build({ mint, seq: 2, now: NOW })
        for (const unit of built.units) {
            await booted.memory.putUnit(unit.key, unit.bytes)
        }
        pass.acknowledge()
    }

    test('T1-1 an unedited loaded module is clean, with the acknowledged entry and a body that is a copy', async () => {
        const { booted, handle, slot, live } = await loadedModule()
        const verdict = booted.residency.moduleVerdict(slot, handle, live)
        if (verdict.verdict !== 'clean') {
            throw new Error(`The verdict was ${verdict.verdict}.`)
        }
        expect(verdict.entry).toEqual(booted.residency.moduleEntryOf(handle))
        expect(verdict.body).toEqual(slot)
        expect(verdict.body).not.toBe(slot)
        const before = structuredClone(verdict.body)
        ;(slot as Obj).name = 'changed after the verdict'
        expect(verdict.body).toEqual(before)
        // The verdict reads and writes nothing of the acknowledged encoding.
        expect(booted.residency.moduleEntryOf(handle)).toEqual(verdict.entry)
    })

    test('T1-1 the stub minted from the clean verdict is one the next pass carries without a write', async () => {
        const booted = await bootOf(archiving(2), { lists: createListDerivation() })
        const index = booted.encoder.acknowledged().objects?.moduleIndex
        const handles = moduleHandles(index?.entries ?? [])
        const live = uniqueIdHandles(index?.entries ?? [])
        const slots = (booted.db as unknown as { modules: Obj[] }).modules
        const verdict = booted.residency.moduleVerdict(structuredClone(slots[1]), handles[1], live)
        if (verdict.verdict !== 'clean') {
            throw new Error(`The verdict was ${verdict.verdict}.`)
        }
        slots[1] = moduleStubOf(verdict.entry) as Obj
        const pass = await booted.encoder.plan(booted.db, { marked: new Set(), modules: true, whole: false })
        expect(pass.unchanged).toBe(true)
    })

    test('T1-2 an edit that a commit has landed is clean against the new acknowledged unit; an edit not yet committed is dirty', async () => {
        const { booted, handle, read, live } = await loadedModule()
        const slots = (booted.db as unknown as { modules: Obj[] }).modules
        const edited = { ...structuredClone(read.value), description: 'edited and saved' } as Obj
        expect(booted.residency.moduleVerdict(edited, handle, live).verdict).toBe('dirty')
        expect(booted.residency.moduleVerdict(structuredClone(read.value), handle, live).verdict).toBe('clean')
        slots[1] = edited
        await commitModules(booted)
        const verdict = booted.residency.moduleVerdict(structuredClone(edited), handle, live)
        if (verdict.verdict !== 'clean') {
            throw new Error(`The verdict was ${verdict.verdict}.`)
        }
        expect(verdict.entry.description).toBe('edited and saved')
        expect(verdict.entry).toBe(booted.residency.moduleEntryOf(handle))
        // The payload print recorded when the module was read describes the unit before the edit, so it cannot prove this one.
        expect(booted.residency.moduleIsStored(handle, structuredClone(edited))).toBe(false)
        // The earlier body is no longer the stored one.
        expect(booted.residency.moduleVerdict(structuredClone(read.value), handle, live).verdict).toBe('dirty')
    })

    test('T1-2 a body field outside the entry fields is dirty too', async () => {
        const { booted, handle, read, live } = await loadedModule()
        const edited = { ...structuredClone(read.value), cjs: 'a script nobody saved' } as Obj
        expect(booted.residency.moduleVerdict(edited, handle, live).verdict).toBe('dirty')
    })

    test('T1-3 a save attempt of unknown outcome makes every module unknown, and an adopted one lifts it', async () => {
        const { booted, handle, read, live } = await loadedModule()
        const slots = (booted.db as unknown as { modules: Obj[] }).modules
        expect(booted.residency.moduleVerdict(structuredClone(read.value), handle, live).verdict).toBe('clean')
        slots[1] = { ...slots[1], description: 'attempt of unknown outcome' }
        const pass = await booted.encoder.plan(booted.db, { marked: new Set(), modules: true, whole: false })
        const { mint } = createKeyMint(seededEnv(902), null)
        await pass.commitRequest().build({ mint, seq: 2, now: NOW })
        pass.keepAsPending()
        expect(booted.encoder.pendingKey).not.toBeNull()
        expect(booted.residency.moduleVerdict(structuredClone(read.value), handle, live).verdict).toBe('unknown')
    })

    test('T1-4 unknown when the units carry no digest: a module not hydrated on this page', async () => {
        const { booted, handle, slot, live } = await loadedModule({ hydrate: false })
        expect(booted.residency.moduleVerdict(slot, handle, live).verdict).toBe('unknown')
    })

    test('T1-4 unknown when the asset list or the inlay list has no digest although the module unit has one', async () => {
        const { booted, handle, slot, live } = await loadedModule()
        for (const prefix of [IDENTITY.alModule, IDENTITY.ilModule]) {
            const unit = unitOf(booted, `${prefix}${handle}`)
            const digest = unit.digest
            delete unit.digest
            expect(booted.residency.moduleVerdict(slot, handle, live).verdict, prefix).toBe('unknown')
            unit.digest = digest
            expect(booted.residency.moduleVerdict(slot, handle, live).verdict, prefix).toBe('clean')
        }
    })

    test('T1-4 unknown when the acknowledged index holds a second module of the id', async () => {
        const { booted, index, handle, slot, live } = await loadedModule()
        const entry = booted.residency.moduleEntryOf(handle)
        if (entry === null) {
            throw new Error('The module has no entry.')
        }
        index.entries.push({ ...entry, unit: [...entry.unit], al: [...entry.al], il: entry.il === null ? null : [...entry.il] })
        expect(moduleHandles(index.entries)).toContain(`${entry.id}#1`)
        expect(booted.residency.moduleVerdict(slot, handle, live).verdict).toBe('unknown')
        index.entries.pop()
        expect(booted.residency.moduleVerdict(slot, handle, live).verdict).toBe('clean')
    })

    test('T1-4 unknown when the live module list holds the id twice, and for a handle that is not the first occurrence or not held', async () => {
        const { booted, handle, slot, live } = await loadedModule()
        const without = new Set([...live].filter(held => held !== handle))
        expect(booted.residency.moduleVerdict(slot, handle, without).verdict).toBe('unknown')
        expect(booted.residency.moduleVerdict(slot, handle.replace(/#0$/, '#1'), live).verdict).toBe('unknown')
        expect(booted.residency.moduleVerdict(slot, 'no-such-module#0', live).verdict).toBe('unknown')
    })

    test('T1-4 unknown when an entry list version is not the one this build carries', async () => {
        const { booted, handle, slot, live } = await loadedModule()
        const entry = booted.residency.moduleEntryOf(handle)
        if (entry === null || entry.il === null) {
            throw new Error('The module has no inlay list entry.')
        }
        for (const list of [entry.al, entry.il]) {
            const version = list[3]
            list[3] = version + 1000
            expect(booted.residency.moduleVerdict(slot, handle, live).verdict).toBe('unknown')
            list[3] = version
        }
        expect(booted.residency.moduleVerdict(slot, handle, live).verdict).toBe('clean')
    })

    test('T1-4 unknown for a stub slot, a slot that cannot be read as JSON and a slot that is not an object', async () => {
        const { booted, handle, slot, live } = await loadedModule()
        const entry = booted.residency.moduleEntryOf(handle)
        if (entry === null) {
            throw new Error('The module has no entry.')
        }
        expect(booted.residency.moduleVerdict(moduleStubOf(entry), handle, live).verdict).toBe('unknown')
        const unreadable = { ...slot }
        Object.defineProperty(unreadable, 'lorebook', { enumerable: true, get() { throw new Error('a getter that throws') } })
        expect(booted.residency.moduleVerdict(unreadable, handle, live).verdict).toBe('unknown')
        expect(booted.residency.moduleVerdict(5, handle, live).verdict).toBe('unknown')
        expect(booted.residency.moduleVerdict(null, handle, live).verdict).toBe('unknown')
    })

    test('T1-4 unknown for an entry written before the entry-fields tag, which a stub could not be carried for (frozen pre-tag tree)', async () => {
        interface FixtureFile { manifestKey: string, units: { key: string, bytes: string }[] }
        const fixture = JSON.parse(readFileSync(path.join(process.cwd(), 'src/ts/storage/tests/store2/moduleIndexPreB1.fixture.json'), 'utf8')) as FixtureFile
        const memory = createMemoryBackend()
        for (const unit of fixture.units) {
            await memory.putUnit(unit.key, new Uint8Array(Buffer.from(unit.bytes, 'base64')))
        }
        const tree = await readTreeBytes(memory, fixture.manifestKey)
        if (tree.status !== 'ok') {
            throw new Error(`The fixture tree read ${tree.status}.`)
        }
        const lists = createListDerivation()
        const context = { lists, env: seededEnv(77), encoder: createSaveEncoder({ previous: previousOfTree(tree.tree), lists, env: seededEnv(77), now: () => NOW }) }
        const residency = createResidency({ backend: memory, context })
        const index = context.encoder.acknowledged().objects?.moduleIndex
        if (index === undefined) {
            throw new Error('The fixture holds no module index.')
        }
        const handle = 'plain#0'
        const read = await residency.readModule(handle)
        if (read.status !== 'ok') {
            throw new Error(`The module read ${read.status}.`)
        }
        residency.hydrateModule(read)
        const entry = residency.moduleEntryOf(handle)
        if (entry === null) {
            throw new Error('The fixture holds no entry for the module.')
        }
        const live = uniqueIdHandles(index.entries)
        // Everything but the entry-fields tag holds: the lists are carriable, the unit is reused, the id is unique.
        expect(hasCurrentEntryFields(entry)).toBe(false)
        expect(live.has(handle)).toBe(true)
        expect(moduleListsCarriable(context.encoder.acknowledged(), entry, handle, lists.moduleListVersions)).not.toBeNull()
        const sink = new UnitSink(context.env, context.encoder.acknowledged(), undefined, { reuseOnly: true })
        expect(sink.put(`${IDENTITY.module}${handle}`, UNIT_TYPE.module, moduleBodyOf(read.value)).reused).toBe(true)
        expect(residency.moduleVerdict(structuredClone(read.value), handle, live).verdict).toBe('unknown')
    })

    test('T1-5 an acknowledged encoding that could not be built is unknown, never a throw', () => {
        const encoder = {
            get pendingKey() { return null },
            acknowledged(): never { throw new PreviousUnavailableError(new Error('cannot build')) },
        } as unknown as SaveEncoder
        const residency = createResidency({ backend: createMemoryBackend(), context: { lists: createListDerivation(), env: seededEnv(77), encoder } })
        expect(residency.moduleVerdict({ id: 'a', name: 'a' }, 'a#0', new Set(['a#0']))).toEqual({ verdict: 'unknown' })
    })
})
