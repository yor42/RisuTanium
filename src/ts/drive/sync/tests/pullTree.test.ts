// @vitest-environment node
/**
 * The target tree walk of the pull (#410 S4a, step 1.3) over roots the real S3 push published, and the frame header status
 * the walk and the large-leaf check share. The folder is the recording fake; every ref of the walk is an asset key, an inlay
 * id, a side id or an omitted ref. Synthetic data only. "Guard" has no pre-fix base and is falsified by the scratch mutant
 * named beside it.
 */
import { describe, expect, test, vi } from 'vitest'
import { encodeUnit, frameHeaderStatus, UNIT_TYPE } from 'src/ts/storage/store2/format'
import { oracleFrame } from 'src/ts/storage/tests/store2/goldenVectors'
import { KIND_BUCKET } from '../buckets'
import { id32ToText, oidOf } from '../objectIds'
import { walkTarget, type PullTreeResult, type TargetTree } from '../pullTree'
import { buildOmitted, KIND_OMITTED_LIST, type RootBody } from '../snapshotRoot'
import { PULL_OID_BATCH, type ObjRead } from '../syncNative'
import { SYNCED_SIDE_IDS } from '../syncSides'
import {
    addInlay, LITERAL_KEY, NAMED_KEY, plainWorld, publishedOf, rootOf, type PushWorld,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({
    default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) },
}))

const text = id32ToText

interface Pushed {
    push: PushWorld
    root: RootBody
    closure: string[]
    build: ReturnType<typeof publishedOf>['build']
}

async function pushed(): Promise<Pushed> {
    const { push } = await plainWorld()
    await addInlay(push, 'inlay-one.png', 'inlay body')
    const result = publishedOf(await push.run())
    await push.native.sessionOpen(push.kId, push.kId, push.native.folderId)
    await push.native.view(push.native.sessionToken())
    return { push, root: rootOf(push, result.snapId), closure: result.closure.map(text), build: result.build }
}

function walk(world: Pushed, root: RootBody = world.root, native = world.push.native): Promise<PullTreeResult> {
    return walkTarget({ native, token: native.sessionToken(), root })
}

function okOf(result: PullTreeResult): TargetTree {
    if (result.status !== 'ok') {
        throw new Error(`Expected an ok walk, got ${JSON.stringify(result.stop)}`)
    }
    return result.tree
}

function stoppedOf(result: PullTreeResult): Extract<PullTreeResult, { status: 'stopped' }>['stop'] {
    if (result.status !== 'stopped') {
        throw new Error('Expected the walk to stop.')
    }
    return result.stop
}

describe('frameHeaderStatus (S4a-FRAMEHEAD support; guard; mutants MA33, MA74)', () => {
    const whole = oracleFrame(UNIT_TYPE.shard, '{"v":1}')

    test('an ok header gives the type and the payload length', () => {
        expect(frameHeaderStatus(whole.subarray(0, 16))).toEqual({ status: 'ok', type: UNIT_TYPE.shard, length: 7 })
        expect(frameHeaderStatus(whole)).toEqual({ status: 'ok', type: UNIT_TYPE.shard, length: 7 })
    })

    test.each([
        ['a head cut off inside the header', (): Uint8Array => whole.slice(0, 15)],
        ['a bad magic', (): Uint8Array => Uint8Array.from(whole, (byte, i) => (i === 2 ? 0 : byte))],
        ['a failed header checksum', (): Uint8Array => Uint8Array.from(whole, (byte, i) => (i === 13 ? byte ^ 1 : byte))],
        ['format 0', (): Uint8Array => oracleFrame(UNIT_TYPE.shard, '{"v":1}', { fmt: 0 })],
    ])('%s is damaged', (_name, make) => {
        expect(frameHeaderStatus(make()).status).toBe('damaged')
    })

    test.each([
        ['a newer format', { fmt: 2 }, UNIT_TYPE.shard],
        ['an unknown codec', { codec: 1 }, UNIT_TYPE.shard],
        ['an unknown reserved byte', { reserved: 1 }, UNIT_TYPE.shard],
        ['an unknown unit type', {}, 99],
    ])('%s is too-new, never damaged', (_name, header, type) => {
        expect(frameHeaderStatus(oracleFrame(type, '{"v":1}', header).subarray(0, 16)).status).toBe('too-new')
    })
})

describe('the target walk over a real push (guard; mutants MA41, MA92)', () => {
    test('the plan items are the pushed refs, each at its own oid and size', async () => {
        const world = await pushed()
        const tree = okOf(await walk(world))
        const byKey = (a: { ref: string }, b: { ref: string }): number => (a.ref < b.ref ? -1 : 1)
        const items = (list: readonly { key: string, oid: Uint8Array, size: number }[]): unknown[] =>
            list.map(item => ({ ref: item.key, oid: text(item.oid), size: item.size })).sort(byKey)
        expect([...tree.assets].sort(byKey)).toEqual(items(world.build.assets))
        expect([...tree.inlays].sort(byKey)).toEqual(items(world.build.inlays))
        expect(tree.assets.map(item => item.ref)).toContain(NAMED_KEY)
        expect(tree.assets.map(item => item.ref)).toContain(LITERAL_KEY)
        expect(tree.inlays.map(item => item.ref)).toEqual(['inlay-one.png'])
        expect(tree.sides.map(item => item.ref).sort()).toEqual([...SYNCED_SIDE_IDS].sort())
        expect(Object.fromEntries(tree.sides.map(item => [item.ref, item.oid]))).toEqual(world.root.side)
        expect(tree.sides.every(item => item.size === null)).toBe(true)
        expect(tree.omitted).toEqual([])
    })

    test('the tree objects are the manifest, its parents, every bucket and no leaf; the leaves are the carried leaf oids', async () => {
        const world = await pushed()
        const tree = okOf(await walk(world))
        const treeOids = new Set(tree.tree.map(object => object.oid))
        expect(treeOids.has(world.root.manifest.oid)).toBe(true)
        for (const oid of [...world.root.assets, ...world.root.inlays]) {
            expect(treeOids.has(oid)).toBe(true)
        }
        expect(tree.tree.filter(object => object.role === 'bucket').length).toBe(new Set([...world.root.assets, ...world.root.inlays]).size)
        expect(tree.leaves.length).toBeGreaterThan(0)
        for (const leaf of tree.leaves) {
            expect(treeOids.has(leaf), leaf).toBe(false)
            expect(world.push.native.objects.get(leaf)?.kind, leaf).toBe(1)
        }
        expect(new Set(tree.leaves).size).toBe(tree.leaves.length)
        for (const oid of [...treeOids, ...tree.leaves]) {
            expect(world.closure, oid).toContain(oid)
        }
        // Only tree objects are read: no leaf, asset, inlay or side.
        const read = new Set(world.push.native.readRequests)
        for (const leaf of tree.leaves) {
            expect(read.has(leaf), leaf).toBe(false)
        }
        for (const item of [...tree.assets, ...tree.inlays, ...tree.sides]) {
            expect(read.has(item.oid), item.ref).toBe(false)
        }
    })

    test('an omitted list is read and its refs are the omitted items', async () => {
        const world = await pushed()
        const built = buildOmitted(world.push.kId, [
            { kind: 'asset', ref: 'assets/gone.png', reason: 'unreadable' },
            { kind: 'unit', ref: 'chat-x', reason: 'changed' },
        ])
        if (built.list === null) {
            throw new Error('expected a list')
        }
        world.push.native.plantObject(built.list.oid, KIND_OMITTED_LIST, built.list.body)
        const root: RootBody = { ...world.root, omitted: { counts: built.counts, list: text(built.list.oid) } }
        const tree = okOf(await walk(world, root))
        expect(tree.omitted).toEqual([
            { kind: 'asset', ref: 'assets/gone.png', reason: 'unreadable' },
            { kind: 'unit', ref: 'chat-x', reason: 'changed' },
        ])
        expect(tree.tree.find(object => object.oid === text(built.list?.oid ?? new Uint8Array(0)))?.role).toBe('omitted-list')
    })

    test('an omitted list that does not parse is damaged/invalid and one that is gone is missing', async () => {
        const world = await pushed()
        const bad = oidOf(world.push.kId, KIND_OMITTED_LIST, Uint8Array.of(1, 2, 3))
        world.push.native.plantObject(bad, KIND_OMITTED_LIST, Uint8Array.of(1, 2, 3))
        const broken: RootBody = { ...world.root, omitted: { counts: [], list: text(bad) } }
        expect(stoppedOf(await walk(world, broken))).toMatchObject({ code: 'damaged', detail: 'invalid', oid: text(bad) })
        const gone = oidOf(world.push.kId, KIND_OMITTED_LIST, Uint8Array.of(9))
        const lost: RootBody = { ...world.root, omitted: { counts: [], list: text(gone) } }
        expect(stoppedOf(await walk(world, lost))).toMatchObject({ code: 'missing', oid: text(gone), discard: false })
    })
})

describe('what a walk refuses (guard; mutants MA41, MA92, MA21)', () => {
    test('an object that is gone is `missing`, naming its oid, with the ordinary close', async () => {
        const world = await pushed()
        world.push.native.objects.delete(world.root.manifest.oid)
        expect(stoppedOf(await walk(world))).toMatchObject({ code: 'missing', oid: world.root.manifest.oid, discard: false })
    })

    test('an object that fails every location is damaged/unreadable', async () => {
        const world = await pushed()
        world.push.native.damaged.add(world.root.manifest.oid)
        expect(stoppedOf(await walk(world))).toMatchObject({ code: 'damaged', detail: 'unreadable', oid: world.root.manifest.oid, discard: false })
    })

    test('a bucket that holds a key of another slot is damaged/invalid whichever slot is met first: the check is per ref, not per oid', async () => {
        const world = await pushed()
        const filled = world.root.assets.findIndex(oid => (JSON.parse(new TextDecoder().decode(world.push.native.objects.get(oid)?.plain)) as unknown[]).length > 0)
        expect(filled).toBeGreaterThanOrEqual(0)
        const oid = world.root.assets[filled]
        // After its own slot: the walk has parsed the bucket ok by the time it meets the copy.
        const later = { ...world.root, inlays: [oid, ...world.root.inlays.slice(1)] }
        expect(stoppedOf(await walk(world, later))).toMatchObject({ code: 'damaged', detail: 'invalid', oid })
        // Before its own slot, or after: a copy at another asset slot.
        const other = filled === 0 ? 1 : 0
        const moved = world.root.assets.slice()
        moved[other] = oid
        expect(stoppedOf(await walk(world, { ...world.root, assets: moved }))).toMatchObject({ code: 'damaged', detail: 'invalid', oid })
    })

    test('a bucket body that does not parse is damaged/invalid', async () => {
        const world = await pushed()
        const body = new TextEncoder().encode('[["a"]]')
        const oid = oidOf(world.push.kId, KIND_BUCKET, body)
        world.push.native.plantObject(oid, KIND_BUCKET, body)
        const broken = world.root.assets.slice()
        broken[3] = text(oid)
        expect(stoppedOf(await walk(world, { ...world.root, assets: broken }))).toMatchObject({ code: 'damaged', detail: 'invalid', oid: text(oid) })
    })

    test('a position that holds an object of another kind is damaged/invalid', async () => {
        const world = await pushed()
        world.push.native.objects.set(world.root.assets[0], { kind: 3, plain: new Uint8Array(0) })
        expect(stoppedOf(await walk(world))).toMatchObject({ code: 'damaged', detail: 'invalid', oid: world.root.assets[0] })
    })

    test('a reply for another oid than the request, or fewer replies than requested, is `internal`', async () => {
        const world = await pushed()
        const native = world.push.native
        const real = native.readObjects.bind(native)
        native.readObjects = async (token, oids) => {
            const reads = await real(token, oids)
            return reads.map((read, i): ObjRead => (i === 0 ? { ...read, oid: oids[oids.length - 1].map(byte => byte ^ 1) } : read))
        }
        expect(stoppedOf(await walk(world, world.root, native)).code).toBe('internal')
        native.readObjects = async (token, oids) => (await real(token, oids)).slice(0, -1)
        expect(stoppedOf(await walk(world, world.root, native)).code).toBe('internal')
    })

    test('a request is at most PULL_OID_BATCH oids and a deferred oid is asked again, so the walk still completes', async () => {
        const world = await pushed()
        const native = world.push.native
        const real = native.readObjects.bind(native)
        const deferredOnce = new Set<string>()
        native.readObjects = async (token, oids) => {
            const reads = await real(token, oids)
            return reads.map((read): ObjRead => {
                const key = text(read.oid)
                if (!deferredOnce.has(key) && key === world.root.manifest.oid) {
                    deferredOnce.add(key)
                    return { status: 'deferred', oid: read.oid }
                }
                return read
            })
        }
        const tree = okOf(await walk(world, world.root, native))
        expect(deferredOnce.size).toBe(1)
        expect(tree.tree.some(object => object.oid === world.root.manifest.oid)).toBe(true)
        expect(Math.max(...native.oidCounts.filter(entry => entry.command === 'readObjects').map(entry => entry.oids))).toBeLessThanOrEqual(PULL_OID_BATCH)
    })

    test('more tree objects than one request holds are read in requests of at most PULL_OID_BATCH oids', async () => {
        const world = await pushed()
        const native = world.push.native
        const count = PULL_OID_BATCH + 88
        const shards = Array.from({ length: count }, (_, i) => {
            const entry = oidOf(world.push.kId, 1, Uint8Array.of(i & 255, i >> 8, 77))
            const frame = encodeUnit(UNIT_TYPE.shard, { entries: [{ core: [text(entry), 10, 0] }] })
            const oid = oidOf(world.push.kId, 2, frame)
            native.plantObject(oid, 2, frame)
            return oid
        })
        const frame = encodeUnit(UNIT_TYPE.manifest, { shards: shards.map(oid => [text(oid), 10, 0]) })
        const manifest = oidOf(world.push.kId, 2, frame)
        native.plantObject(manifest, 2, frame)
        native.oidCounts.length = 0
        const tree = okOf(await walk(world, { ...world.root, manifest: { oid: text(manifest), req: [] } }))
        expect(tree.tree.filter(object => object.role === 'parent').length).toBe(count + 1)
        expect(tree.leaves.length).toBe(count)
        const sizes = native.oidCounts.filter(entry => entry.command === 'readObjects').map(entry => entry.oids)
        expect(Math.max(...sizes)).toBe(PULL_OID_BATCH)
        expect(sizes.length).toBeGreaterThan(1)
    })

    test('a parent position that holds a leaf, or one the reader calls too large, is a leaf candidate: it is not walked, joins `leaves`, and only the second is marked `bigParents` (the pull then allows a leaf kind alone there)', async () => {
        const world = await pushed()
        const native = world.push.native
        const shardOid = [...native.objects].find(([, held]) => held.kind === 2 && held !== native.objects.get(world.root.manifest.oid))?.[0]
        if (shardOid === undefined) {
            throw new Error('the fixture holds a shard')
        }
        const held = native.objects.get(shardOid)
        native.objects.set(shardOid, { kind: 1, plain: held?.plain ?? new Uint8Array(0) })
        const plain = okOf(await walk(world))
        expect(plain.leaves).toContain(shardOid)
        expect(plain.bigParents).toEqual([])
        native.objects.set(shardOid, { kind: 2, plain: held?.plain ?? new Uint8Array(0) })
        const real = native.readObjects.bind(native)
        native.readObjects = async (token, oids) => (await real(token, oids)).map((read): ObjRead => (text(read.oid) === shardOid ? { status: 'tooLarge', oid: read.oid } : read))
        const tree = okOf(await walk(world, world.root, native))
        expect(tree.leaves).toContain(shardOid)
        expect(tree.bigParents).toEqual([shardOid])
        expect(tree.tree.some(object => object.oid === shardOid)).toBe(false)
    })
})
