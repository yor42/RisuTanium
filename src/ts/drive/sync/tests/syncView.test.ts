// @vitest-environment node
/**
 * The page's reading of the folder (#410 S3b): the roots of one `view` call classified, and R as the union of the closures of
 * every ok root, walked through `read_objects` over tree objects only (manifest and its parents, buckets, omitted list). The
 * folder is the recording fake; roots, buckets and frames are built with the real S3a writers. Synthetic data only.
 */
import { describe, expect, test } from 'vitest'
import { encodeUnit, UNIT_TYPE } from 'src/ts/storage/store2/format'
import { FRAME_CODEC, FRAME_FMT } from 'src/ts/storage/store2/format/versions'
import { buildBuckets, KIND_BUCKET, type BucketItem } from '../buckets'
import { id32ToText, oidOf } from '../objectIds'
import { encodeRoot, type RootBody } from '../snapshotRoot'
import { decodeReads, encodeFrames, encodeNeedItems, encodeOids, decodePuts, encodeAssetReqs } from '../syncNative'
import { readView } from '../syncView'
import { tipsOf } from '../tips'
import { FakeSyncNative } from './syncNativeFake'

const FOLDER = 'f'.repeat(26)
const K_ID = Uint8Array.from({ length: 32 }, (_, i) => i + 1)
const snapOf = (c: string): string => c.repeat(26)
const leaf = (n: number): Uint8Array => oidOf(K_ID, 1, Uint8Array.of(n))
const text = (oid: Uint8Array): string => id32ToText(oid)
const ref = (oid: Uint8Array): [string, number, number] => [text(oid), 10, 0]

interface World {
    native: FakeSyncNative
    treeTexts: Set<string>
}

interface Made {
    plain: Uint8Array
    manifest: Uint8Array
    shard: Uint8Array
    leaves: Uint8Array[]
    asset: Uint8Array
    side: Uint8Array
}

/** A root with a manifest (one shard, one config leaf), one asset in a bucket, one side and no omitted list. */
function makeRoot(world: World, c: string, seed: number, extra: Partial<RootBody> = {}): Made {
    const configLeaf = leaf(seed)
    const entryLeaf = leaf(seed + 100)
    const asset = leaf(seed + 200)
    const side = oidOf(K_ID, 5, Uint8Array.of(seed))
    const shardFrame = encodeUnit(UNIT_TYPE.shard, { entries: [{ core: ref(entryLeaf) }] })
    const shard = oidOf(K_ID, 2, shardFrame)
    const manifestFrame = encodeUnit(UNIT_TYPE.manifest, { shards: [ref(shard)], fixed: { config: ref(configLeaf) } })
    const manifest = oidOf(K_ID, 2, manifestFrame)
    const items: BucketItem[] = [{ key: `assets/${seed}.png`, oid: asset, size: 3 }]
    const assets = buildBuckets(K_ID, 'assets', items)
    const inlays = buildBuckets(K_ID, 'inlays', [])
    world.native.plantObject(shard, 2, shardFrame)
    world.native.plantObject(manifest, 2, manifestFrame)
    for (const bucket of [...assets, ...inlays]) {
        world.native.plantObject(bucket.oid, KIND_BUCKET, bucket.body)
        world.treeTexts.add(text(bucket.oid))
    }
    world.treeTexts.add(text(shard))
    world.treeTexts.add(text(manifest))
    const body: RootBody = {
        rts: 1,
        snapId: snapOf(c),
        folderId: FOLDER,
        parent: null,
        lineage: [],
        supersedes: [],
        device: { label: 'd', platform: 'test', tag: 'abcdefgh' },
        writer: 'test',
        createdAt: 1,
        committedAt: 2,
        state: text(leaf(250)),
        manifest: { oid: text(manifest), req: [] },
        max: { frameFmt: FRAME_FMT, codec: FRAME_CODEC, unitTypes: [], sideV: {} },
        assets: assets.map(bucket => text(bucket.oid)),
        inlays: inlays.map(bucket => text(bucket.oid)),
        side: { sideone: text(side) },
        omitted: { counts: [], list: null },
        counts: { objects: 5, bytes: 50 },
        ...extra,
    }
    return { plain: encodeRoot(body), manifest, shard, leaves: [configLeaf, entryLeaf], asset, side }
}

function newWorld(): World {
    return { native: new FakeSyncNative(FOLDER), treeTexts: new Set() }
}

async function viewOf(world: World, verifyFailed: string[] = []): Promise<Awaited<ReturnType<typeof readView>>> {
    await world.native.sessionOpen(K_ID, K_ID, FOLDER)
    return readView({ native: world.native, token: world.native.sessionToken(), folderId: FOLDER, verifyFailed })
}

describe('S3b view and R', () => {
    test('R holds the oids of the closure and only tree objects are read', async () => {
        const world = newWorld()
        const made = makeRoot(world, 'a', 1)
        world.native.plantRoot(snapOf('a'), made.plain)
        const view = await viewOf(world)
        expect(view.incomplete).toBe(false)
        expect(view.bad).toEqual([])
        for (const oid of [made.manifest, made.shard, ...made.leaves, made.asset, made.side]) {
            expect(view.closure.has(text(oid)), text(oid)).toBe(true)
        }
        expect(world.native.readRequests.length).toBeGreaterThan(0)
        for (const requested of world.native.readRequests) {
            expect(world.treeTexts.has(requested), requested).toBe(true)
        }
        for (const oid of [...made.leaves, made.asset, made.side]) {
            expect(world.native.readRequests).not.toContain(text(oid))
        }
    })

    test('R is the union over every ok root, a verify-failed one included, while kept and tips leave it out', async () => {
        const world = newWorld()
        const a = makeRoot(world, 'a', 1)
        const b = makeRoot(world, 'b', 2)
        world.native.plantRoot(snapOf('a'), a.plain)
        world.native.plantRoot(snapOf('b'), b.plain)
        const view = await viewOf(world, [snapOf('a')])
        expect(view.closure.has(text(a.asset))).toBe(true)
        expect(view.closure.has(text(b.asset))).toBe(true)
        expect(view.kept.map(root => root.snapId)).toEqual([snapOf('b')])
        expect(view.ignored.map(root => root.snapId)).toEqual([snapOf('a')])
        expect(tipsOf(view.kept).map(root => root.snapId)).toEqual([snapOf('b')])
        expect(view.closures.get(snapOf('a'))?.has(text(a.side))).toBe(true)
    })

    test('a tree object that fails every location goes to bad and marks the view incomplete, the rest is still walked', async () => {
        const world = newWorld()
        const made = makeRoot(world, 'a', 1)
        world.native.plantRoot(snapOf('a'), made.plain)
        world.native.damaged.add(text(made.shard))
        const view = await viewOf(world)
        expect(view.bad).toEqual([text(made.shard)])
        expect(view.incomplete).toBe(true)
        expect(view.closure.has(text(made.asset))).toBe(true)
        expect(view.closure.has(text(made.leaves[0]))).toBe(true)
        expect(view.closure.has(text(made.leaves[1]))).toBe(false)
    })

    test('a missing manifest is bad as well', async () => {
        const world = newWorld()
        const made = makeRoot(world, 'a', 1)
        world.native.plantRoot(snapOf('a'), made.plain)
        world.native.objects.delete(text(made.manifest))
        const view = await viewOf(world)
        expect(view.bad).toContain(text(made.manifest))
        expect(view.incomplete).toBe(true)
    })

    test('roots are classified ok, damaged and newer, and a newer root marks the view newer', async () => {
        const world = newWorld()
        world.native.plantRoot(snapOf('a'), makeRoot(world, 'a', 1).plain)
        world.native.plantRoot(snapOf('b'), new TextEncoder().encode('not json'))
        world.native.plantRoot(snapOf('c'), null, 'damaged')
        world.native.plantRoot(snapOf('d'), null, 'newer')
        const view = await viewOf(world)
        expect(view.roots.map(root => [root.snapId[0], root.status])).toEqual([['a', 'ok'], ['b', 'damaged'], ['c', 'damaged'], ['d', 'newer']])
        expect(view.newer).toBe(true)
        expect(tipsOf(view.roots).map(root => root.snapId)).toEqual([snapOf('a')])
    })

    test('a root whose own snapId disagrees with its name is damaged', async () => {
        const world = newWorld()
        world.native.plantRoot(snapOf('z'), makeRoot(world, 'a', 1).plain)
        const view = await viewOf(world)
        expect(view.roots[0].status).toBe('damaged')
    })
})

describe('S3b wire codecs', () => {
    test('a read reply decodes frame by frame in request order', () => {
        const oid = Uint8Array.from({ length: 32 }, (_, i) => i)
        const plain = Uint8Array.of(9, 8, 7)
        const ok = new Uint8Array([0, ...oid, 2, 3, 0, 0, 0, 0, 0, 0, 0, ...plain])
        const missing = new Uint8Array([1, ...oid, 0, 0, 0, 0, 0, 0, 0, 0, 0])
        const reads = decodeReads(new Uint8Array([...ok, ...missing]))
        expect(reads).toEqual([{ status: 'ok', oid, kind: 2, plain }, { status: 'missing', oid }])
        expect(() => decodeReads(ok.subarray(0, ok.length - 1))).toThrow()
    })

    test('requests carry what Rust parses: oids back to back, need flags, frames and asset requests', () => {
        const oid = Uint8Array.from({ length: 32 }, (_, i) => 200 - i)
        expect(encodeOids([oid, oid])).toHaveLength(64)
        expect(Array.from(encodeNeedItems([{ oid, inR: true }]).subarray(32))).toEqual([1])
        const frame = encodeFrames([{ kind: 1, oid, plain: Uint8Array.of(5, 6) }])
        expect(Array.from(frame.subarray(0, 1))).toEqual([1])
        expect(Array.from(frame.subarray(33, 41))).toEqual([2, 0, 0, 0, 0, 0, 0, 0])
        expect(Array.from(frame.subarray(41))).toEqual([5, 6])
        const asset = encodeAssetReqs([{ literal: false, oid, key: 'assets/ab.png' }])
        expect(asset[0]).toBe(1)
        expect(Array.from(asset.subarray(33, 37))).toEqual([13, 0, 0, 0])
        expect(new TextDecoder().decode(asset.subarray(37))).toBe('assets/ab.png')
        expect(decodePuts(new Uint8Array([6, ...oid]))).toEqual([{ status: 6, oid }])
        expect(() => encodeOids([new Uint8Array(31)])).toThrow()
    })
})
