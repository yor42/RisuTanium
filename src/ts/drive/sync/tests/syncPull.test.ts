// @vitest-environment node
/**
 * The pull's reading of a target tree (#410 S4a, step 1.3 and the frame arms of steps 1.7 and 1.8): a parent frame is judged
 * by `decodeFrame`, a too-new one is `newer` (never `damaged`) and a leaf is judged by its frame or, above the read cap, by
 * its header. Targets are built with the real bucket writer, the real unit encoder and the independent frame oracle, each
 * object sealed under its own oid; the folder is the recording fake. Synthetic data only. Labels: "guard" has no pre-fix
 * base and is falsified by the scratch mutant named beside it.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { encodeUnit, UNIT_TYPE } from 'src/ts/storage/store2/format'
import { FRAME_CODEC, FRAME_FMT } from 'src/ts/storage/store2/format/versions'
import { oracleFrame } from 'src/ts/storage/tests/store2/goldenVectors'
import { buildBuckets, KIND_BUCKET, type BucketItem } from '../buckets'
import { id32ToText, oidOf } from '../objectIds'
import { frameStop, walkTarget, type PullTreeResult } from '../pullTree'
import type { RootBody } from '../snapshotRoot'
import { FakeSyncNative } from './syncNativeFake'

const FOLDER = 'f'.repeat(26)
const K_ID = Uint8Array.from({ length: 32 }, (_, i) => i + 1)
const text = (oid: Uint8Array): string => id32ToText(oid)
const ref = (oid: Uint8Array): [string, number, number] => [text(oid), 10, 0]
const KIND_LEAF = 1
const KIND_PARENT = 2

interface Target {
    native: FakeSyncNative
    root: RootBody
    manifest: Uint8Array
    shard: Uint8Array
    leaves: Uint8Array[]
    asset: Uint8Array
}

/** How one object of the target is replaced: the plaintext sealed under its own oid. */
interface Tamper {
    shardFrame?: (ok: Uint8Array, leafRefs: [string, number, number][]) => Uint8Array
    manifestFrame?: (ok: Uint8Array, shard: Uint8Array) => Uint8Array
}

/** A manifest with one shard and one config leaf, the shard with one entry leaf, one asset bucket item. */
async function target(tamper: Tamper = {}): Promise<Target> {
    const native = new FakeSyncNative(FOLDER)
    const configLeaf = oidOf(K_ID, KIND_LEAF, Uint8Array.of(1))
    const entryLeaf = oidOf(K_ID, KIND_LEAF, Uint8Array.of(2))
    const asset = oidOf(K_ID, 3, Uint8Array.of(3))
    const side = oidOf(K_ID, 5, Uint8Array.of(4))
    const entryRef = ref(entryLeaf)
    const okShard = encodeUnit(UNIT_TYPE.shard, { entries: [{ core: entryRef }] })
    const shardFrame = tamper.shardFrame?.(okShard, [entryRef]) ?? okShard
    const shard = oidOf(K_ID, KIND_PARENT, shardFrame)
    const okManifest = encodeUnit(UNIT_TYPE.manifest, { shards: [ref(shard)], fixed: { config: ref(configLeaf) } })
    const manifestFrame = tamper.manifestFrame?.(okManifest, shard) ?? okManifest
    const manifest = oidOf(K_ID, KIND_PARENT, manifestFrame)
    const items: BucketItem[] = [{ key: 'assets/one.png', oid: asset, size: 3 }]
    const assets = buildBuckets(K_ID, 'assets', items)
    const inlays = buildBuckets(K_ID, 'inlays', [])
    native.plantObject(shard, KIND_PARENT, shardFrame)
    native.plantObject(manifest, KIND_PARENT, manifestFrame)
    for (const bucket of [...assets, ...inlays]) {
        native.plantObject(bucket.oid, KIND_BUCKET, bucket.body)
    }
    await native.sessionOpen(K_ID, K_ID, FOLDER)
    await native.view(native.sessionToken())
    const root: RootBody = {
        rts: 1,
        snapId: 'a'.repeat(26),
        folderId: FOLDER,
        parent: null,
        lineage: [],
        supersedes: [],
        device: { label: 'd', platform: 'test', tag: 'abcdefgh' },
        writer: 'test',
        createdAt: 1,
        committedAt: 2,
        state: text(oidOf(K_ID, 1, Uint8Array.of(250))),
        manifest: { oid: text(manifest), req: [] },
        max: { frameFmt: FRAME_FMT, codec: FRAME_CODEC, unitTypes: [], sideV: {} },
        assets: assets.map(bucket => text(bucket.oid)),
        inlays: inlays.map(bucket => text(bucket.oid)),
        side: { sideone: text(side) },
        omitted: { counts: [], list: null },
        counts: { objects: 5, bytes: 50 },
    }
    return { native, root, manifest, shard, leaves: [configLeaf, entryLeaf], asset }
}

function walk(world: Target): Promise<PullTreeResult> {
    return walkTarget({ native: world.native, token: world.native.sessionToken(), root: world.root })
}

function stoppedOf(result: PullTreeResult): Extract<PullTreeResult, { status: 'stopped' }>['stop'] {
    if (result.status !== 'stopped') {
        throw new Error('Expected the walk to stop.')
    }
    return result.stop
}

const SHARD_BODY = (entry: [string, number, number]): string => JSON.stringify({ entries: [{ core: entry }] })

describe('S4-TOONEW: a too-new parent is newer, never damaged (T3; guard; mutant MA47)', () => {
    test('a shard whose header names a newer format is `newer` with the discard close', async () => {
        const world = await target({ shardFrame: (_ok, [entry]) => oracleFrame(UNIT_TYPE.shard, SHARD_BODY(entry), { fmt: FRAME_FMT + 1 }) })
        const stop = stoppedOf(await walk(world))
        expect(stop.code).toBe('newer')
        expect(stop.discard).toBe(true)
        expect(stop.oid).toBe(text(world.shard))
    })

    test.each([
        ['codec', { codec: 1 }],
        ['reserved byte', { reserved: 1 }],
    ])('a shard with an unknown %s is `newer`', async (_name, header) => {
        const world = await target({ shardFrame: (_ok, [entry]) => oracleFrame(UNIT_TYPE.shard, SHARD_BODY(entry), header) })
        const stop = stoppedOf(await walk(world))
        expect(stop.code).toBe('newer')
        expect(stop.discard).toBe(true)
    })

    test('a shard of an unknown unit type is `newer`', async () => {
        const world = await target({ shardFrame: (_ok, [entry]) => oracleFrame(99, SHARD_BODY(entry)) })
        expect(stoppedOf(await walk(world)).code).toBe('newer')
    })

    test('a too-new manifest is `newer`', async () => {
        const world = await target({ manifestFrame: () => oracleFrame(UNIT_TYPE.manifest, '{}', { fmt: FRAME_FMT + 1 }) })
        const stop = stoppedOf(await walk(world))
        expect(stop.code).toBe('newer')
        expect(stop.oid).toBe(text(world.manifest))
    })

    test('a too-new parent wins over a damaged one found in the same walk', async () => {
        const world = await target({
            shardFrame: (_ok, [entry]) => oracleFrame(UNIT_TYPE.shard, SHARD_BODY(entry), { fmt: FRAME_FMT + 1 }),
        })
        world.native.damaged.add(world.root.assets[0])
        world.native.damaged.add(world.root.assets[world.root.assets.length - 1])
        expect(stoppedOf(await walk(world)).code).toBe('newer')
    })
})

describe('S4a-FRAME: a damaged parent frame is damaged/invalid (T3 (c), (d); guard; mutants MA75, MA92)', () => {
    test('(c) a shard whose payload checksum fails is `damaged`/`invalid` with the ordinary close', async () => {
        const world = await target({
            shardFrame: ok => {
                const bad = ok.slice()
                bad[16] ^= 0xff
                return bad
            },
        })
        const stop = stoppedOf(await walk(world))
        expect(stop.code).toBe('damaged')
        expect(stop.detail).toBe('invalid')
        expect(stop.discard).toBe(false)
        expect(stop.oid).toBe(text(world.shard))
    })

    test('(c) a shard with a bad magic is `damaged`/`invalid`', async () => {
        const world = await target({
            shardFrame: ok => {
                const bad = ok.slice()
                bad[0] = 0x58
                return bad
            },
        })
        const stop = stoppedOf(await walk(world))
        expect(stop.code).toBe('damaged')
        expect(stop.detail).toBe('invalid')
    })

    test('(d) an authentic shard with an ok frame whose body does not parse is `damaged`/`invalid`', async () => {
        const world = await target({ shardFrame: () => oracleFrame(UNIT_TYPE.shard, 'this is not json') })
        const stop = stoppedOf(await walk(world))
        expect(stop.code).toBe('damaged')
        expect(stop.detail).toBe('invalid')
        expect(stop.discard).toBe(false)
    })

    test('(d) an ok frame whose body names an oid that is not canonical text is `damaged`/`invalid`', async () => {
        const world = await target({
            shardFrame: () => oracleFrame(UNIT_TYPE.shard, JSON.stringify({ entries: [{ core: ['not-an-oid', 10, 0] }] })),
        })
        const stop = stoppedOf(await walk(world))
        expect(stop.code).toBe('damaged')
        expect(stop.detail).toBe('invalid')
    })
})

describe('the leaf arms of S4-TOONEW and S4a-FRAME (T7, T8; guard; mutants MA33, MA42, MA73, MA74)', () => {
    const OK = oracleFrame(UNIT_TYPE.shard, '{"v":1}')

    test('a frame at or below the cap: too-new is `newer` with discard, a bad payload CRC and a bad magic are damaged/invalid', () => {
        const tooNew = oracleFrame(UNIT_TYPE.shard, '{"v":1}', { fmt: FRAME_FMT + 1 })
        expect(frameStop(tooNew, 'x')).toMatchObject({ code: 'newer', discard: true, oid: 'x' })
        const crc = OK.slice()
        crc[17] ^= 0xff
        expect(frameStop(crc, 'x')).toMatchObject({ code: 'damaged', detail: 'invalid', discard: false })
        const magic = OK.slice()
        magic[1] = 0
        expect(frameStop(magic, 'x')).toMatchObject({ code: 'damaged', detail: 'invalid', discard: false })
        expect(frameStop(OK, 'x')).toBeNull()
    })

    test('a head of a frame above the cap: only its first 16 bytes decide, too-new is `newer`, header faults are damaged/invalid', () => {
        const head = (frame: Uint8Array): Uint8Array => frame.slice(0, 16)
        expect(frameStop(head(OK), 'x', { head: true })).toBeNull()
        expect(frameStop(head(oracleFrame(UNIT_TYPE.shard, '{"v":1}', { fmt: FRAME_FMT + 1 })), 'x', { head: true }))
            .toMatchObject({ code: 'newer', discard: true })
        const crc = head(OK)
        crc[13] ^= 0xff
        expect(frameStop(crc, 'x', { head: true })).toMatchObject({ code: 'damaged', detail: 'invalid' })
        const magic = head(OK)
        magic[0] = 0
        expect(frameStop(magic, 'x', { head: true })).toMatchObject({ code: 'damaged', detail: 'invalid' })
        expect(frameStop(head(oracleFrame(UNIT_TYPE.shard, '{"v":1}', { fmt: 0 })), 'x', { head: true }))
            .toMatchObject({ code: 'damaged', detail: 'invalid' })
        // The payload length and checksum are read by B2, not here: a head over a cut-off payload still passes.
        expect(frameStop(head(OK), 'x', { head: true })).toBeNull()
    })
})

describe('S4b-DEVENTRY: the sandbox entry of the PC rows is reachable only by a dynamic import in a development build (guard; mutants: a static import, a static platform import, no gate)', () => {
    const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..')
    const ENTRY = join(SRC, 'ts', 'drive', 'sync', 'devSyncSandbox.ts')

    function sourcesUnder(dir: string): string[] {
        return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
            const path = join(dir, entry.name)
            if (entry.isDirectory()) {
                return entry.name === 'node_modules' ? [] : sourcesUnder(path)
            }
            return /\.(ts|svelte)$/.test(entry.name) ? [path] : []
        })
    }

    test('no other source names it except through `import(`', () => {
        const mentions = sourcesUnder(SRC)
            .filter(path => path !== ENTRY && !/\.test\.(ts|svelte\.ts)$/.test(path))
            .flatMap(path => readFileSync(path, 'utf8').split(/\r?\n/).filter(line => line.includes('devSyncSandbox')).map(line => `${path}: ${line.trim()}`))
        expect(mentions.filter(line => !/\bimport\(/.test(line))).toEqual([])
    })

    test('it imports no page module statically (platform, hold, stores), and only installs under a development build on the desktop app', () => {
        const source = readFileSync(ENTRY, 'utf8')
        const staticImports = source.split(/\r?\n/).filter(line => /^import\b/.test(line))
        expect(staticImports.filter(line => /platform'|rtbRestoreHold|appStore|bootActive|storeRestore|globalApi/.test(line))).toEqual([])
        expect(source).toContain('if (!import.meta.env.DEV) {')
        expect(source).toContain('if (!isTauri) {')
    })
})
