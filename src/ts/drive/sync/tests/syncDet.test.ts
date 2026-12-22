// @vitest-environment node
/**
 * Same content, same objects (#410 S3a): the portable tree of one profile equals the portable tree of a profile restored
 * from its `.rtb` (S3-DET), an appended message across a chunk seal changes only the expected objects (S3-DELTA), and the
 * restore signal fires for a real restore and for nothing else (S3-RESTORESIG, build side). The stores are written by
 * the real producer and restored by the real restore plan and commit.
 *
 * Labels: "guard" has no pre-fix base; its red run is the scratch mutant named beside it (M8: the portable manifest keeps
 * `seq` and `createdAt`; M48: the signal fires from table misses alone).
 */
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { createMemoryBackend, type MemoryBackend } from 'src/ts/storage/store2/backend'
import { encodeDatabase } from 'src/ts/storage/store2/codec'
import { createListDerivation } from 'src/ts/storage/store2/lists/derive'
import { readUnit, UNIT_TYPE, type Manifest, type UnitType } from 'src/ts/storage/store2/format'
import { omittedTailsOf, planRestore } from 'src/ts/storage/store2/rtb/restoreBuild'
import { buildSmall, bytesOf, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'
import { captureExport, commitRestore, publishCommit, rtbWorld, type RtbWorld, type RtbWorldOptions } from 'src/ts/storage/tests/store2/rtbFixtures'
import { id32ToText } from '../objectIds'
import { buildPortable, type PortableResult } from '../portable'
import { decodeSyncTable, encodeSyncTable, restoreSignal, type TableEntry } from '../syncTable'
import { publishedOf, pushWorld, rootOf } from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
// The push harness loads the inlay store, which takes its byte store as an argument; the page's own selection is not used here.
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) },
}))

const K_ID = new Uint8Array(32).map((_, i) => 7 * i + 3)
const OTHER_K_ID = new Uint8Array(32).map((_, i) => 5 * i + 9)

const oidText = (result: PortableResult): string => id32ToText(result.manifestOid)

async function portableOf(backend: MemoryBackend, table: ReadonlyMap<string, TableEntry> | null = null, kId = K_ID): Promise<PortableResult> {
    return await buildPortable({ backend, kId, table })
}

async function restoreOf(world: RtbWorld): Promise<{ backend: MemoryBackend, manifestKey: string, units: Map<string, Uint8Array> }> {
    const cap = await captureExport(await world.open())
    return await commitRestore(planRestore({
        frames: cap.frames, root: cap.root, omitted: omittedTailsOf(cap.omitted), target: { legacyKeep: null, req: [] },
    }))
}

function manifestOf(units: ReadonlyMap<string, Uint8Array>, key: string): Manifest {
    const parsed = readUnit(units.get(key) as Uint8Array, UNIT_TYPE.manifest)
    if (parsed.status !== 'ok' && parsed.status !== 'stale') {
        throw new Error('The manifest does not parse.')
    }
    return parsed.value.body as Manifest
}

describe('S3-DET: one content, one manifest oid across a real .rtb round trip (guard; M8)', () => {
    test.each<[string, RtbWorldOptions]>([
        ['layout 1', { layout: 1 }],
        ['layout 2', { layout: 2 }],
        ['layout 1 with an old-file keep list', { layout: 1, keep: true }],
    ])('%s: the restored profile builds the same manifest oid and the same objects', async (_label, options) => {
        const original = await rtbWorld(options)
        const restored = await restoreOf(original)
        const before = manifestOf(original.store, original.manifestKey)
        const after = manifestOf(restored.units, restored.manifestKey)
        // The two stores differ in everything a device owns, so equality below is not an accident of identical stores.
        expect([after.seq, after.createdAt]).not.toEqual([before.seq, before.createdAt])
        expect(restored.units.size).toBeGreaterThan(0)
        expect([...restored.units.keys()].some(key => original.store.has(key))).toBe(false)
        if (options.keep === true) {
            expect(before.fixed.legacyKeep).not.toBeNull()
            expect(after.fixed.legacyKeep).toBeNull()
        }

        const one = await portableOf(await original.open())
        const two = await portableOf(restored.backend)
        expect(oidText(two)).toBe(oidText(one))
        expect([...two.sources.keys()].sort()).toEqual([...one.sources.keys()].sort())
        expect(two.omitted).toEqual([])
    })

    test('another K_id gives another manifest oid for the same content', async () => {
        const original = await rtbWorld({ layout: 1 })
        const one = await portableOf(await original.open())
        const other = await portableOf(await original.open(), null, OTHER_K_ID)
        expect(oidText(other)).not.toBe(oidText(one))
    })

    test('a changed unit changes the manifest oid', async () => {
        const original = await rtbWorld({ layout: 1 })
        const edited = await rtbWorld({ layout: 1, seed: 3, database: (() => {
            const db = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
            ;((db.characters as Obj[])[0] as Obj).name = 'Renamed'
            return db
        })() })
        expect(oidText(await portableOf(await edited.open()))).not.toBe(oidText(await portableOf(await original.open())))
    })
})

describe('S3-DELTA: one appended message across a chunk seal (guard)', () => {
    let first: PortableResult
    let second: PortableResult
    let secondCold: PortableResult
    let types: Map<string, UnitType>

    const messages = (count: number): Obj[] => Array.from({ length: count }, (_, index) => ({
        role: index % 2 === 0 ? 'user' : 'char',
        data: `${index}:`.padEnd(20_000, 'x'),
        time: 1_700_000_000_000 + index * 60_000,
    }))

    beforeAll(async () => {
        const database = (count: number): Obj => {
            const db = JSON.parse(JSON.stringify(buildSmall(1))) as Obj
            ;(((db.characters as Obj[])[0].chats as Obj[])[0]).message = messages(count)
            return db
        }
        // Five to six messages seals the fourth chunk: the tail state lives only in the last chunk, so the sealed chunk is
        // rewritten without it and a new tail chunk appears. Six to seven would only grow the open tail chunk.
        const world = await rtbWorld({ layout: 1, database: database(5) })
        const tree = encodeDatabase(database(6) as never, {
            env: world.env, lists: createListDerivation(), seq: 2, createdAt: 2, previous: world.tree.index,
        })
        const store = new Map(world.store)
        for (const unit of tree.units) {
            if (unit.reused !== true) {
                store.set(unit.key, bytesOf(unit))
            }
        }
        const grown = createMemoryBackend()
        for (const [key, bytes] of store) {
            await grown.putUnit(key, bytes)
        }
        await publishCommit(grown, tree.manifestKey, world.env)

        first = await portableOf(await world.open())
        second = await portableOf(grown, first.table)
        secondCold = await portableOf(grown)
        types = new Map([...store].map(([key, bytes]) => [key.slice('store2/'.length), bytes[5] as UnitType]))
    })

    const added = (): string[] => [...second.sources.keys()].filter(oid => !first.sources.has(oid))
    const typeOf = (oid: string): UnitType => {
        const source = second.sources.get(oid)
        if (source === undefined) {
            throw new Error('Unknown oid')
        }
        return (source.kind === 'parent' ? source.frame[5] : types.get(source.tail)) as UnitType
    }

    test('only the previous tail chunk, the new chunk, the owning shard and the manifest are new; everything else keeps its oid', () => {
        const chunkCount = (result: PortableResult): number => [...result.sources.values()].filter(source =>
            source.kind !== 'parent' && types.get(source.tail) === UNIT_TYPE.chatChunk).length
        // The seal is real: the appended message opens a new chunk instead of growing the old tail.
        expect(chunkCount(second)).toBe(chunkCount(first) + 1)
        expect(added().map(typeOf).sort((a, b) => a - b)).toEqual([UNIT_TYPE.manifest, UNIT_TYPE.shard, UNIT_TYPE.chatChunk, UNIT_TYPE.chatChunk].sort((a, b) => a - b))
        const kept = [...first.sources.keys()].filter(oid => second.sources.has(oid))
        expect(kept.length).toBeGreaterThan(added().length)
    })

    test('the table answers every leaf the append did not touch and rehashes the new tail', () => {
        expect(second.eligible - second.hits).toBe(2)
        expect(restoreSignal({ table: first.table, eligible: second.eligible, hits: second.hits })).toBe(false)
    })

    test('with the table or without it the same tree comes out', () => {
        expect(oidText(second)).toBe(oidText(secondCold))
        expect([...second.sources.keys()].sort()).toEqual([...secondCold.sources.keys()].sort())
    })
})

describe('S3-RESTORESIG: the signal of a real restore (guard; M48)', () => {
    let original: RtbWorld
    let table: ReadonlyMap<string, TableEntry>

    beforeAll(async () => {
        original = await rtbWorld({ layout: 1 })
        table = (await portableOf(await original.open())).table
    })

    test('after a real restore every leaf is a miss, the table is non-empty and the signal fires', async () => {
        const restored = await restoreOf(original)
        const result = await portableOf(restored.backend, table)
        expect(result.eligible).toBeGreaterThan(0)
        expect(result.hits).toBe(0)
        expect(restoreSignal({ table, eligible: result.eligible, hits: result.hits })).toBe(true)
    })

    test('after an ordinary edit some leaves are still hits and the signal stays quiet although other leaves miss', async () => {
        const database = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
        ;(((database.characters as Obj[])[0].chats as Obj[])[0]).message = [{ role: 'user', data: 'edited', time: 5 }]
        const edited = await rtbWorld({ layout: 1, database })
        const result = await portableOf(await edited.open(), table)
        expect(result.eligible - result.hits).toBeGreaterThan(0)
        expect(result.hits).toBeGreaterThan(0)
        expect(restoreSignal({ table, eligible: result.eligible, hits: result.hits })).toBe(false)
    })

    test('an unchanged store hits everything and the signal is quiet', async () => {
        const result = await portableOf(await original.open(), table)
        expect(result.hits).toBe(result.eligible)
        expect(restoreSignal({ table, eligible: result.eligible, hits: result.hits })).toBe(false)
    })

    test('a missing table, an empty table and a damaged table never fire it', async () => {
        const restored = await restoreOf(original)
        const bytes = encodeSyncTable(new Map(table))
        const damaged = Uint8Array.from(bytes)
        damaged[0] ^= 1
        expect(decodeSyncTable(damaged).status).toBe('damaged')
        for (const used of [null, new Map<string, TableEntry>()]) {
            const result = await portableOf(restored.backend, used)
            expect(result.hits).toBe(0)
            expect(restoreSignal({ table: used, eligible: result.eligible, hits: result.hits })).toBe(false)
        }
    })
})

describe('S3-DET end to end: one content, one root over a real .rtb round trip (guard; M8)', () => {
    test.each<[string, RtbWorldOptions]>([
        ['layout 1', { layout: 1 }],
        ['layout 2', { layout: 2 }],
        ['layout 1 with an old-file keep list', { layout: 1, keep: true }],
    ])('%s: the restored profile pushes a root with the same manifest oid and the same state', async (_label, options) => {
        const original = await rtbWorld(options)
        const restored = await restoreOf(original)
        const one = await pushWorld(await original.open())
        const two = await pushWorld(restored.backend)
        const rootOne = rootOf(one, publishedOf(await one.run()).snapId)
        const rootTwo = rootOf(two, publishedOf(await two.run()).snapId)
        expect(rootTwo.manifest.oid).toBe(rootOne.manifest.oid)
        expect(rootTwo.state).toBe(rootOne.state)
        expect(rootTwo.assets).toEqual(rootOne.assets)
        expect(rootTwo.side).toEqual(rootOne.side)
        // The folder of the second profile holds the same tree objects: nothing but device-local names differ.
        const kinds = (world: typeof one): string[] => [...world.native.objects].filter(([, object]) => object.kind === 2 || object.kind === 1).map(([oid]) => oid).sort()
        expect(kinds(two)).toEqual(kinds(one))
    })
})
