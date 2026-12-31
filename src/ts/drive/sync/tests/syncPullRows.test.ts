// @vitest-environment node
/**
 * The pull's rows (#410 S4a-2): the run of steps 1 to 3 over the recording fake, from the record refusals to the additive
 * phase. Two PCs share one fake folder: B pushes the target with the real S3 push, this PC (A) pulls it into its own real
 * store2 profile, real inlay store and a store wrapper that mirrors the native file system (N12). Synthetic data only.
 * "Guard" has no pre-fix base and is falsified by the scratch mutant named beside it.
 */
import { sha256 } from '@noble/hashes/sha2.js'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { oracleFrame } from 'src/ts/storage/tests/store2/goldenVectors'
import { newerTypeFrame, damagedFrame, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { encodeUnit, keyOfTail, readUnit, refOfFrame, refsOfWith, UNIT_TYPE, type Manifest, type Shard, type UnitBody, type UnitType } from 'src/ts/storage/store2/format'
import { PATH_TYPES } from 'src/ts/storage/store2/recoveryPick'
import { WALK_PARENT_TYPES, WALK_TABLE } from 'src/ts/storage/store2/rtb/rows'
import type { BuildContext, CommitResult } from 'src/ts/storage/store2/commit'
import { committerOf, createClock } from 'src/ts/storage/tests/store2/commitFixtures'
import { FRAME_FMT } from 'src/ts/storage/store2/format/versions'
import { classifyCommitRead } from 'src/ts/storage/store2/commitKey'
import type { Store2Read, UnitWrite } from 'src/ts/storage/store2/backend/types'
import { inlayMetaKey } from 'src/ts/process/files/inlayKeys'
import { readAppInlayRecord, removeAppInlay, withInlayLock } from 'src/ts/process/files/inlayStore'
import { assetBucketOf, assetOidFromName, buildBuckets, parseBucketBody, type BucketItem } from '../buckets'
import { encodeInlayPlain, inlayOid, inlayPlainOf } from '../inlayPlain'
import { id32FromText, id32ToText, oidOf } from '../objectIds'
import { IRIS_STORE } from '../../rtb/sideStoreConfig'
import type { ObjRead, PullReplacing } from '../syncNative'
import { buildOmitted, encodeRoot, type OmittedItem, type RootBody } from '../snapshotRoot'
import type { Kdf } from '../../rtb/sealed/kdf'
import { clearLandedPageForTests, pageHoldsLandedPull } from '../pullCommit'
import { buildLocal } from '../syncPush'
import { NO_HELD } from '../heldSides'
import { pageLegacyInlayIds, pullPrepareRun, pullRun, targetRootOf, type PullDeps, type PullPrepareDeps, type PullPrepared, type PullResult, type PullStop, type PullStore } from '../syncPull'
import { encodeSyncTable } from '../syncTable'
import { readView } from '../syncView'
import {
    addInlay, bytesOfText, hashName, LITERAL_BYTES, LITERAL_KEY, NAMED_BYTES, NAMED_KEY, plainWorld, profileWith, PUSH_PASSWORD,
    publishedOf, pushWorld, rootOf, snapIdOf, CrashError, peerCommit, resave, pullWorld, PULL_INLAY_ID,
    type FakeRecord, type FakeSyncNative, type PullWorld, type PushWorld,
} from './syncNativeFake'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
const legacy = vi.hoisted(() => ({ ids: new Set<string>(), fail: false }))
vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: async () => null,
            keys: async () => {
                if (legacy.fail) {
                    throw new Error('the legacy store is unavailable')
                }
                return [...legacy.ids]
            },
        }),
    },
}))

afterEach(() => { clearLandedPageForTests() })

const cheapKdf: Kdf = async (password, salt) => sha256(Uint8Array.from([...password, ...salt]))
const text = id32ToText
const INLAY_ID = 'inlay-one.png'

// ---------------------------------------------------------------- the two PCs

interface Hooks {
    /** Runs before the store answers `has` for an asset or meta key. */
    beforeHas: ((key: string) => void | Promise<void>) | null
    /** Runs when a writer is opened for `key`, after the absence check. */
    onOpen: ((key: string) => void) | null
    /** Keys the store reports present although the native side cannot read them. */
    readonly phantom: Set<string>
}

/** The store the pull writes through: asset keys over the native file system model (N12), every other key in the app inlay store. */
function pullStoreOf(world: PushWorld, ops: string[], hooks: Hooks): PullStore {
    const { native, inlayStore } = world
    const isAsset = (key: string): boolean => key.startsWith('assets/')
    return {
        ...inlayStore,
        has: async key => {
            ops.push(`store:has:${key}`)
            await hooks.beforeHas?.(key)
            return isAsset(key) ? native.assets.has(key) || hooks.phantom.has(key) : await inlayStore.has(key)
        },
        write: async (key, bytes, condition) => {
            ops.push(`store:write:${key}`)
            return await inlayStore.write(key, bytes, condition)
        },
        openWriter: key => {
            ops.push(`store:open:${key}`)
            const opened = native.folders.open(key)
            hooks.onOpen?.(key)
            const pieces: Uint8Array[] = []
            return {
                write: async data => {
                    if (!opened) {
                        throw new Error('a file stands where the folder must be')
                    }
                    pieces.push(data.slice())
                },
                finish: async finalKey => {
                    ops.push(`store:finish:${finalKey}`)
                    if (finalKey === undefined || !native.folders.finish(key, finalKey)) {
                        throw new Error('the writer cannot finish onto that key')
                    }
                    if (!native.assets.has(finalKey)) {
                        const whole = new Uint8Array(pieces.reduce((total, piece) => total + piece.length, 0))
                        let at = 0
                        for (const piece of pieces) {
                            whole.set(piece, at)
                            at += piece.length
                        }
                        native.assets.set(finalKey, whole)
                    }
                },
                abort: async () => {
                    ops.push(`store:abort:${key}`)
                    native.folders.abort(key)
                },
            }
        },
    }
}

interface World {
    readonly b: PushWorld
    readonly a: PushWorld
    readonly profile: RtbWorld
    readonly native: FakeSyncNative
    readonly snapId: string
    readonly root: RootBody
    /** Every native command and store operation, in order. */
    readonly ops: string[]
    readonly notes: string[]
    readonly asks: [number, number][]
    readonly hooks: Hooks
    answer: 'continue' | 'cancel'
    deps: PullPrepareDeps
    pull(overrides?: Partial<PullPrepareDeps>, snapId?: string): Promise<PullResult>
}

interface Spec {
    /** What B pushes. Default: the named and the literal asset. */
    readonly target?: readonly (readonly [string, Uint8Array])[]
    readonly targetInlay?: string | null
    /** What this PC holds before the pull. */
    readonly local?: readonly (readonly [string, Uint8Array])[]
    readonly localInlay?: string | null
    /** Frames of this PC's store2 profile replaced before the pull opens it. */
    readonly localReplace?: (profile: RtbWorld) => ReadonlyMap<string, Uint8Array | null>
}

const DEFAULT_TARGET: readonly (readonly [string, Uint8Array])[] = [[NAMED_KEY, NAMED_BYTES], [LITERAL_KEY, LITERAL_BYTES]]

/** This PC holds `bytes` at `key` as the store and the native file system both see it. */
function hold(world: PushWorld, key: string, bytes: Uint8Array): void {
    world.native.assets.set(key, bytes)
    world.native.folders.write(key)
}

async function worlds(spec: Spec = {}): Promise<World> {
    const target = spec.target ?? DEFAULT_TARGET
    const { push: b } = await plainWorld(target.map(([key]) => key))
    const native = b.native
    native.assets.clear()
    for (const [key, bytes] of target) {
        native.assets.set(key, bytes)
    }
    if (spec.targetInlay !== null) {
        await addInlay(b, INLAY_ID, spec.targetInlay ?? 'inlay body')
    }
    const pushed = publishedOf(await b.run())
    const root = rootOf(b, pushed.snapId)
    // This PC is another profile with its own stores, joining a folder it has no record of.
    const profile = await profileWith(['assets/local-only.png'], 11)
    const a = await pushWorld(await profile.open(spec.localReplace?.(profile)), {}, native)
    native.record = null
    native.assets.clear()
    for (const [key, bytes] of spec.local ?? []) {
        hold(a, key, bytes)
    }
    if (spec.localInlay !== undefined && spec.localInlay !== null) {
        await addInlay(a, INLAY_ID, spec.localInlay)
    }
    const ops: string[] = []
    native.log.length = 0
    native.oidCounts.length = 0
    native.onCall = name => ops.push(`native:${name}`)
    const hooks: Hooks = { beforeHas: null, onOpen: null, phantom: new Set() }
    const world: World = {
        b, a, profile, native, snapId: pushed.snapId, root, ops, notes: [], asks: [], hooks, answer: 'continue',
        deps: {
            ...a.deps,
            store: pullStoreOf(a, ops, hooks),
            legacyInlayIds: async () => new Set<string>(),
            platform: 'posix',
            noteAndSettle: async key => {
                world.notes.push(key)
                ops.push(`note:${key}`)
            },
            onLowSpace: async (estimate, free) => {
                world.asks.push([estimate, free])
                return world.answer
            },
        },
        pull: (overrides = {}, snapId = pushed.snapId) => pullPrepareRun({
            slots: native, session: native, password: PUSH_PASSWORD, deps: { ...world.deps, ...overrides }, snapId, slotOptions: { kdf: cheapKdf },
        }),
    }
    return world
}

function preparedOf(result: PullResult): PullPrepared {
    if (result.kind !== 'prepared') {
        throw new Error(`Expected a prepared pull, got ${result.kind}${result.kind === 'stopped' ? ` ${JSON.stringify(result.stop)}` : ''}`)
    }
    return result.prepared
}

function stopOf(result: PullResult): PullStop {
    if (result.kind !== 'stopped') {
        throw new Error(`Expected a stop, got ${result.kind}`)
    }
    return result.stop
}

const itemOf = (prepared: PullPrepared, ref: string): PullPrepared['items'][number] => {
    const found = prepared.items.find(item => item.ref === ref)
    if (found === undefined) {
        throw new Error(`The plan holds no ${ref}.`)
    }
    return found
}

/** The fetched (not carried) leaves and the parents of the default target, from a baseline pull of an identical pair of PCs. */
async function baseline(spec?: Spec): Promise<{ leaves: string[], parents: string[] }> {
    const probe = await worlds(spec)
    const prepared = preparedOf(await probe.pull())
    return {
        leaves: prepared.leaves.filter(leaf => leaf.tail === null).map(leaf => leaf.oid),
        parents: prepared.tree.tree.filter(object => object.role === 'parent' && object.oid !== probe.root.manifest.oid).map(object => object.oid),
    }
}

/** This PC's asset files as the native file system holds them, to compare before and after a run. */
function assetsOf(world: World): [string, number[]][] {
    return [...world.native.assets].map(([key, bytes]) => [key, [...bytes]] as [string, number[]]).sort((a, b) => (a[0] < b[0] ? -1 : 1))
}

interface Before {
    readonly assets: [string, number[]][]
    readonly record: unknown
}

const beforeOf = (world: World): Before => ({ assets: assetsOf(world), record: structuredClone(world.native.record) })

/** The record a read that found damage leaves on a PC that had none: an empty one, which a plain close writes. */
const EMPTY_RECORD = { base: null, pending: null, verifyFailed: [] }

/** What a stop of step 1 leaves: no write, no stage, no pending pull, the record as `record` says (by default as it was), and the close the table names. */
function expectNothingWritten(world: World, before: Before, close: 'discard' | 'ordinary', record: unknown = before.record): void {
    expect(world.native.log).not.toContain('pullBegin')
    expect(world.native.log).not.toContain('stageObjects')
    expect(world.ops.filter(op => /^store:(write|open|finish)/.test(op))).toEqual([])
    expect(assetsOf(world)).toEqual(before.assets)
    expect(world.native.record).toEqual(record)
    expect(world.native.stageDirs.size).toBe(0)
    expect(world.native.closes.at(-1)).toEqual({ discard: close === 'discard' })
}

/** A session on the fake, for a row that reads or seeds the device state itself. */
async function inSession<T>(world: World, work: (token: number) => Promise<T>): Promise<T> {
    const { token } = await world.native.sessionOpen(world.a.kId, new Uint8Array(32), world.native.folderId)
    try {
        return await work(token)
    } finally {
        await world.native.sessionClose(token)
    }
}

/** A push of `snapId` with no choice, begun before any root had reached the folder; the roots arrive afterwards. */
async function beginPushBeforeTheRoots(world: World, snapId: string): Promise<void> {
    const roots = new Map(world.native.roots)
    world.native.roots.clear()
    await inSession(world, async token => {
        await world.native.view(token)
        await world.native.pushBegin(token, snapId)
    })
    for (const [id, root] of roots) {
        world.native.roots.set(id, root)
    }
}

/** Replaces the plaintext of an object the folder holds, keeping its oid and kind: what a lying folder serves. */
function tamper(world: World, oid: string, plain: Uint8Array): void {
    const held = world.native.objects.get(oid)
    if (held === undefined) {
        throw new Error(`The folder holds no ${oid}.`)
    }
    world.native.objects.set(oid, { kind: held.kind, plain })
}

/** The backend of this PC with its commit key read through `read`. */
function withCommit(backend: PushWorld['backend'], read: (real: Store2Read) => Store2Read): PushWorld['backend'] {
    return Object.create(backend, { readCommit: { value: async () => read(await backend.readCommit()) } }) as PushWorld['backend']
}

describe('P1: a join pull writes every additive key and leaves the pending pull and the stage (guard)', () => {
    test('everything the target holds is additive here and is written, the pending pull is durable and store2 is untouched', async () => {
        const world = await worlds()
        const before = await world.a.backend.readCommit()
        const prepared = preparedOf(await world.pull())
        expect(world.native.assets.get(NAMED_KEY)).toEqual(NAMED_BYTES)
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(LITERAL_BYTES)
        expect(prepared.items.filter(item => item.kind === 'asset').every(item => item.cls === 'additive' && item.written)).toBe(true)
        expect(world.native.record?.pending).toMatchObject({ kind: 'pull', snapId: world.snapId })
        expect(world.native.stageDirs.has(world.snapId)).toBe(true)
        // The stage holds every tree object and every fetched leaf, and the plan marks each fetched leaf staged: S4b reads no folder.
        const stage = world.native.stageDirs.get(world.snapId)
        expect(prepared.tree.tree.length).toBeGreaterThan(0)
        expect(prepared.tree.tree.every(object => stage?.has(object.oid) === true)).toBe(true)
        const fetched = prepared.leaves.filter(leaf => leaf.tail === null)
        expect(fetched.length).toBeGreaterThan(0)
        expect(fetched.every(leaf => leaf.staged && stage?.has(leaf.oid) === true)).toBe(true)
        expect((await world.a.backend.readCommit()).bytes).toEqual(before.bytes)
        expect(world.native.closes.at(-1)).toEqual({ discard: false })
    })
})

// ---------------------------------------------------------------- step 1.1: the record refusals

describe('S4a-EARLY: each refusing record state stops at step 1.1 with N1\'s code before any listing, read or ask (T1; guard; mutants MA84, MA85)', () => {
    const SNAP_OTHER = 'b'.repeat(26)

    async function viewReads(world: World): Promise<string[]> {
        world.native.readRequests.length = 0
        await inSession(world, async token => {
            await readView({ native: world.native, token, folderId: world.native.folderId, verifyFailed: [] })
        })
        const reads = [...world.native.readRequests]
        world.native.readRequests.length = 0
        return reads
    }

    async function refused(world: World, code: string, close: 'discard' | 'ordinary'): Promise<void> {
        const before = beforeOf(world)
        const expected = await viewReads(world)
        world.native.log.length = 0
        world.ops.length = 0
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe(code)
        expect(world.native.closes.at(-1)).toEqual({ discard: close === 'discard' })
        expect(world.native.readRequests).toEqual(expected)
        for (const name of ['locate', 'leafHead', 'hashAssets', 'pullProbeKeys', 'pullBegin', 'stageObjects', 'pullFree']) {
            expect(world.native.log, name).not.toContain(name)
        }
        expect(world.asks).toEqual([])
        expect(world.native.record).toEqual(before.record)
        expect(assetsOf(world)).toEqual(before.assets)
    }

    test('a newer view stops newer and closes with discard', async () => {
        const world = await worlds()
        world.native.newerIndex = true
        await refused(world, 'newer', 'discard')
    })

    test('an unparsable record stops base-damaged and closes ordinarily', async () => {
        const world = await worlds()
        world.native.recordDamaged = true
        await refused(world, 'base-damaged', 'ordinary')
    })

    test('a pull pending (made by the first pull of the same target) stops pull-pending', async () => {
        const world = await worlds()
        preparedOf(await world.pull())
        await refused(world, 'pull-pending', 'ordinary')
    })

    test('a push pending with a choice stops needs-choice', async () => {
        const world = await worlds()
        await inSession(world, async token => {
            await world.native.view(token)
            await world.native.pushBegin(token, SNAP_OTHER, { kind: 'keep' })
        })
        await refused(world, 'needs-choice', 'ordinary')
    })

    test('a push pending whose root is in the view stops order', async () => {
        const world = await worlds()
        await beginPushBeforeTheRoots(world, world.snapId)
        await refused(world, 'order', 'ordinary')
    })

    test('a push pending whose root is not in the view goes on', async () => {
        const world = await worlds()
        await beginPushBeforeTheRoots(world, SNAP_OTHER)
        expect(preparedOf(await world.pull()).packs).toBe(0)
    })

    test('a snapId that names no root, and one that names a damaged root, stop order before the walk', async () => {
        const world = await worlds()
        world.native.plantRoot(SNAP_OTHER, null, 'damaged')
        // A view that notes the damaged root makes the record: the one a stop must leave as it is.
        const { token } = await world.native.sessionOpen(new Uint8Array(32), new Uint8Array(32), world.native.folderId)
        await world.native.view(token)
        await world.native.sessionClose(token)
        for (const snapId of ['c'.repeat(26), SNAP_OTHER]) {
            const before = beforeOf(world)
            world.native.log.length = 0
            expect(stopOf(await world.pull({}, snapId)).code).toBe('order')
            expect(world.native.log).not.toContain('locate')
            expect(world.native.record).toEqual(before.record)
        }
    })

    test('targetRootOf finds an ok root and nothing else', async () => {
        const world = await worlds()
        world.native.plantRoot(SNAP_OTHER, null, 'damaged')
        const view = await inSession(world, token => readView({ native: world.native, token, folderId: world.native.folderId, verifyFailed: [] }))
        expect(targetRootOf(view, world.snapId)?.snapId).toBe(world.snapId)
        expect(targetRootOf(view, SNAP_OTHER)).toBeNull()
        expect(targetRootOf(view, 'd'.repeat(26))).toBeNull()
    })
})

// ---------------------------------------------------------------- step 1.9: the low-space ask

describe('S4a-LOWSPACE: the ask before anything is written (T13, MC-15340; guard; mutants MA25, MA26, MA28, MA32, MA50)', () => {
    /** What the estimate is, computed from the fixture: the additive bytes plus 32 and the envelope length of every object staged. */
    async function estimateOf(): Promise<number> {
        const probe = await worlds()
        const prepared = preparedOf(await probe.pull())
        const staged = [...(probe.native.stageDirs.get(probe.snapId) ?? new Map()).values()]
        const envelope = (length: number): number => 16 + length + 16 * Math.max(1, Math.ceil(length / probe.native.stageChunk))
        const additive = NAMED_BYTES.length + LITERAL_BYTES.length + encodeInlayPlain({ id: INLAY_ID, repr: 'blob', mime: 'image/png', fields: {} }, bytesOfText('inlay body')).length
        expect(prepared.items.filter(item => item.cls === 'additive')).toHaveLength(3)
        return additive + staged.reduce((sum, object) => sum + 32 + envelope(object.plain.length), 0)
    }

    test('free below the estimate asks once with the exact estimate and the free bytes, before pull_begin', async () => {
        const estimate = await estimateOf()
        const world = await worlds()
        world.native.freeBytes = { appDir: estimate - 1, stage: estimate + 5, folder: null }
        preparedOf(await world.pull())
        expect(world.asks).toEqual([[estimate, estimate - 1]])
        expect(world.ops.indexOf('native:pullFree')).toBeLessThan(world.ops.indexOf('native:pullBegin'))
    })

    test('Cancel is declined: the close discards, and the record, the stage and the store are as they were', async () => {
        const estimate = await estimateOf()
        const world = await worlds()
        world.answer = 'cancel'
        world.native.freeBytes = { appDir: estimate - 1, stage: null, folder: null }
        const before = beforeOf(world)
        expect(await world.pull()).toEqual({ kind: 'declined' })
        expect(world.asks).toHaveLength(1)
        expectNothingWritten(world, before, 'discard')
    })

    test('free equal to the estimate, and both values unknown, do not ask', async () => {
        const estimate = await estimateOf()
        for (const free of [{ appDir: estimate, stage: estimate, folder: null }, { appDir: null, stage: null, folder: null }]) {
            const world = await worlds()
            world.native.freeBytes = free
            preparedOf(await world.pull())
            expect(world.asks).toEqual([])
        }
    })

    test('one unknown value leaves the other to decide; the smaller of two known values decides', async () => {
        const estimate = await estimateOf()
        const short = await worlds()
        short.native.freeBytes = { appDir: null, stage: estimate - 1, folder: null }
        preparedOf(await short.pull())
        expect(short.asks).toEqual([[estimate, estimate - 1]])
        const enough = await worlds()
        enough.native.freeBytes = { appDir: estimate, stage: null, folder: null }
        preparedOf(await enough.pull())
        expect(enough.asks).toEqual([])
        const smaller = await worlds()
        smaller.native.freeBytes = { appDir: estimate + 100, stage: estimate - 7, folder: null }
        preparedOf(await smaller.pull())
        expect(smaller.asks).toEqual([[estimate, estimate - 7]])
    })

    test('free between the additive bytes alone and the estimate still asks: the stage counts', async () => {
        const estimate = await estimateOf()
        const world = await worlds()
        world.native.freeBytes = { appDir: 100, stage: 100, folder: null }
        preparedOf(await world.pull())
        expect(world.asks).toEqual([[estimate, 100]])
    })

    test('a record that refuses the pull comes before any ask', async () => {
        const world = await worlds()
        preparedOf(await world.pull())
        world.native.freeBytes = { appDir: 1, stage: 1, folder: null }
        world.asks.length = 0
        expect(stopOf(await world.pull()).code).toBe('pull-pending')
        expect(world.asks).toEqual([])
    })
})

// ---------------------------------------------------------------- what the folder holds: missing, damaged, newer

describe('S4-MISS: a missing object stops the pull naming the device, before any write (T3, T6, T7, T8; guard; mutants M13, M42, MA99a)', () => {
    async function expectMissing(world: World, close = 'ordinary' as const): Promise<PullStop> {
        const before = beforeOf(world)
        const stop = stopOf(await world.pull())
        expect(stop).toMatchObject({ code: 'missing', device: world.root.device.label, createdAt: world.root.createdAt })
        expect(stop.count).toBeGreaterThanOrEqual(1)
        expectNothingWritten(world, before, close)
        return stop
    }

    test('a missing bucket', async () => {
        const world = await worlds()
        world.native.objects.delete(world.root.assets[assetBucketOf(NAMED_KEY)])
        await expectMissing(world)
    })

    test('a missing asset object', async () => {
        const world = await worlds()
        const item = (await bucketItems(world, NAMED_KEY))
        world.native.objects.delete(text(item.oid))
        await expectMissing(world)
    })

    test('a missing leaf at or below the cap, and every missing leaf is counted', async () => {
        const { leaves } = await baseline()
        const world = await worlds()
        world.native.objects.delete(leaves[0])
        expect((await expectMissing(world)).count).toBe(1)
        const two = await worlds()
        two.native.objects.delete(leaves[0])
        two.native.objects.delete(leaves[1])
        expect((await expectMissing(two)).count).toBe(2)
    })

    test('a leaf above the cap that the fake drops at the head read, after locate answered it, is missing', async () => {
        const { leaves } = await baseline()
        const world = await worlds()
        const dropped = leaves[0]
        const note = world.native.onCall
        world.native.onCall = name => {
            note?.(name)
            if (name === 'leafHead') {
                world.native.objects.delete(dropped)
            }
        }
        const stop = await expectMissing(Object.assign(world, { deps: { ...world.deps, readObjectCap: 1 } }))
        expect(stop.count).toBe(1)
        expect(world.native.log).toContain('leafHead')
    })
})

async function bucketItems(world: World, key: string): Promise<BucketItem> {
    const bucket = world.native.objects.get(world.root.assets[assetBucketOf(key)])
    const items = bucket === undefined ? null : parseBucketBody('assets', assetBucketOf(key), bucket.plain)
    const found = items?.find(item => item.key === key)
    if (found === undefined) {
        throw new Error(`The target holds no ${key}.`)
    }
    return found
}

describe('S4-DAMAGED: an object no location opens stops the pull as damaged/unreadable naming the device (T3, T6, T7, T8; guard; mutants MA93, MA99b)', () => {
    async function expectDamaged(world: World, record?: unknown): Promise<PullStop> {
        const before = beforeOf(world)
        const stop = stopOf(await world.pull())
        expect(stop).toMatchObject({ code: 'damaged', detail: 'unreadable', device: world.root.device.label, createdAt: world.root.createdAt })
        expectNothingWritten(world, before, 'ordinary', record ?? before.record)
        return stop
    }

    test('a bucket and a leaf at or below the cap', async () => {
        const world = await worlds()
        world.native.damaged.add(world.root.assets[assetBucketOf(NAMED_KEY)])
        await expectDamaged(world, EMPTY_RECORD)
        const { leaves } = await baseline()
        const leaf = await worlds()
        leaf.native.damaged.add(leaves[0])
        expect((await expectDamaged(leaf, EMPTY_RECORD)).count).toBe(1)
    })

    test('a leaf above the cap that the head read cannot open', async () => {
        const { leaves } = await baseline()
        const world = await worlds()
        world.native.damaged.add(leaves[0])
        await expectDamaged(Object.assign(world, { deps: { ...world.deps, readObjectCap: 1 } }), EMPTY_RECORD)
        expect(world.native.log).toContain('leafHead')
    })

    test('an oid whose only location is known bad is damaged with no read of it, although its bytes are intact', async () => {
        const world = await worlds()
        const item = await bucketItems(world, LITERAL_KEY)
        world.native.bad.add(text(item.oid))
        await expectDamaged(world)
        expect(world.native.readRequests).not.toContain(text(item.oid))
    })
})

describe('S4-TOONEW: a too-new object is refused as newer before any write, with the discard close (T2, T3, T7, T8; guard; mutants M37, MA8, MA14, MA33, MA42, MA47, MA60)', () => {
    async function expectNewer(world: World): Promise<void> {
        const before = beforeOf(world)
        expect(stopOf(await world.pull()).code).toBe('newer')
        expectNothingWritten(world, before, 'discard')
    }

    const newerShard = oracleFrame(UNIT_TYPE.shard, '{"entries":[]}', { fmt: FRAME_FMT + 1 })

    test('a root whose max is above this build', async () => {
        const world = await worlds()
        const snapId = patched(world, { max: { ...world.root.max, frameFmt: FRAME_FMT + 1 } })
        const before = beforeOf(world)
        expect(stopOf(await world.pull({}, snapId)).code).toBe('newer')
        expectNothingWritten(world, before, 'discard')
    })

    test('a root with an unknown req token, which the view already calls newer', async () => {
        const world = await worlds()
        const snapId = patched(world, { req: ['not-a-token-this-build-knows'] })
        const before = beforeOf(world)
        expect(stopOf(await world.pull({}, snapId)).code).toBe('newer')
        expectNothingWritten(world, before, 'discard')
    })

    test('a too-new parent', async () => {
        const { parents } = await baseline()
        const world = await worlds()
        tamper(world, parents[0], newerShard)
        await expectNewer(world)
    })

    test('a too-new leaf at or below the cap', async () => {
        const { leaves } = await baseline()
        const world = await worlds()
        tamper(world, leaves[0], newerShard)
        await expectNewer(world)
    })

    test('a too-new leaf above the cap is found from its head', async () => {
        const { leaves } = await baseline()
        const world = await worlds()
        tamper(world, leaves[0], newerShard)
        world.deps = { ...world.deps, readObjectCap: 1 }
        await expectNewer(world)
        expect(world.native.log).toContain('leafHead')
    })

    test('a too-new leaf wins over a damaged one in the same run', async () => {
        const { leaves } = await baseline()
        const world = await worlds()
        tamper(world, leaves[0], newerShard)
        world.native.damaged.add(leaves[1])
        await expectNewer(world)
    })
})

describe('S4a-FRAME: an authentic object whose frame is damaged is damaged/invalid, not newer (T3, T7, T8; guard; mutants MA73, MA74, MA75, MA92)', () => {
    const OK = oracleFrame(UNIT_TYPE.shard, '{"entries":[]}')
    const flipped = (at: number, frame = OK): Uint8Array => {
        const copy = frame.slice()
        copy[at] ^= 0xff
        return copy
    }

    async function expectInvalid(world: World): Promise<void> {
        const before = beforeOf(world)
        expect(stopOf(await world.pull())).toMatchObject({ code: 'damaged', detail: 'invalid', device: world.root.device.label, createdAt: world.root.createdAt })
        expectNothingWritten(world, before, 'ordinary')
    }

    test.each([
        ['a bad payload checksum', flipped(OK.length - 1)],
        ['a bad magic', flipped(0)],
    ])('(a) a leaf at or below the cap with %s', async (_name, frame) => {
        const { leaves } = await baseline()
        const world = await worlds()
        tamper(world, leaves[0], frame)
        await expectInvalid(world)
    })

    test.each([
        ['a bad header checksum', flipped(13)],
        ['a bad magic', flipped(0)],
        ['format 0', oracleFrame(UNIT_TYPE.shard, '{"entries":[]}', { fmt: 0 })],
    ])('(b) a leaf above the cap with %s', async (_name, frame) => {
        const { leaves } = await baseline()
        const world = await worlds()
        tamper(world, leaves[0], frame)
        world.deps = { ...world.deps, readObjectCap: 1 }
        await expectInvalid(world)
        expect(world.native.log).toContain('leafHead')
    })

    test('(c) a parent with a bad payload checksum', async () => {
        const { parents } = await baseline()
        const world = await worlds()
        tamper(world, parents[0], flipped(OK.length - 1))
        await expectInvalid(world)
    })

    test('(d) an authentic parent with an ok frame whose body does not parse', async () => {
        const { parents } = await baseline()
        const world = await worlds()
        tamper(world, parents[0], oracleFrame(UNIT_TYPE.shard, 'this is not json'))
        await expectInvalid(world)
    })
})

describe('S4a-REQ: a req that is not a list of strings never reaches the pull (T2; guard; mutant MA46)', () => {
    test.each([['not a list', 'x'], ['a number in the list', [1]]])('req as %s makes the root damaged for the view, so the target is no ok root and the stop is order', async (_name, req) => {
        const world = await worlds()
        const snapId = patched(world, { req })
        const before = beforeOf(world)
        expect(stopOf(await world.pull({}, snapId))).toMatchObject({ code: 'order' })
        expectNothingWritten(world, before, 'ordinary')
    })
})

// ---------------------------------------------------------------- patched roots

const SNAP_PATCHED = 'p'.repeat(26)

interface Patch {
    readonly assets?: readonly BucketItem[]
    readonly inlays?: readonly BucketItem[]
    readonly omitted?: readonly OmittedItem[]
    readonly side?: Readonly<Record<string, string>>
    readonly max?: RootBody['max']
    readonly req?: unknown
    readonly snapId?: string
}

/** A root like B's with fields replaced: the buckets and the omitted list come from the real encoders and are planted in the folder. */
function patched(world: World, change: Patch): string {
    const kId = world.b.kId
    const root = structuredClone(world.root) as RootBody
    const snapId = change.snapId ?? SNAP_PATCHED
    root.snapId = snapId
    for (const [set, items] of [['assets', change.assets], ['inlays', change.inlays]] as const) {
        if (items !== undefined) {
            const buckets = buildBuckets(kId, set, items)
            for (const bucket of buckets) {
                world.native.plantObject(bucket.oid, 6, bucket.body)
            }
            root[set] = buckets.map(bucket => text(bucket.oid))
        }
    }
    if (change.omitted !== undefined) {
        const built = buildOmitted(kId, change.omitted)
        if (built.list !== null) {
            world.native.plantObject(built.list.oid, 7, built.list.body)
        }
        root.omitted = { counts: built.counts, list: built.list === null ? null : text(built.list.oid) }
    }
    if (change.side !== undefined) {
        root.side = { ...change.side }
    }
    if (change.max !== undefined) {
        root.max = change.max
    }
    if (change.req !== undefined) {
        root.manifest = { ...root.manifest, req: change.req as string[] }
    }
    world.native.plantRoot(snapId, encodeRoot(root))
    return snapId
}

// ---------------------------------------------------------------- step 1.4 and 1.5: the decision read and the local build

describe('S4a-BASEREAD: the decision read of the commit key (T4; guard; mutants MA45a-d)', () => {
    /** The decision read answers `make`; every later read of the commit key (the build's) is the real one, so only the decision read can stop the pull. */
    async function commitWith(world: World, make: (real: Store2Read) => Store2Read): Promise<void> {
        let reads = 0
        world.deps = { ...world.deps, backend: withCommit(world.a.backend, real => (++reads === 1 ? make(real) : real)) }
    }

    test('a too-new commit key is newer with the discard close', async () => {
        const world = await worlds()
        await commitWith(world, real => ({ ...real, bytes: oracleFrame(UNIT_TYPE.commit, '{}', { fmt: FRAME_FMT + 1 }) }))
        const before = beforeOf(world)
        expect(stopOf(await world.pull()).code).toBe('newer')
        expectNothingWritten(world, before, 'discard')
    })

    test.each([
        ['an absent commit key', (real: Store2Read): Store2Read => ({ ...real, bytes: null })],
        ['a damaged commit key', (real: Store2Read): Store2Read => ({ ...real, bytes: damagedFrame(real.bytes as Uint8Array) })],
    ])('%s is store-damaged with the ordinary close', async (_name, make) => {
        const world = await worlds()
        await commitWith(world, make)
        const before = beforeOf(world)
        expect(stopOf(await world.pull()).code).toBe('store-damaged')
        expectNothingWritten(world, before, 'ordinary')
    })

    test('a commit key that names no current manifest is store-damaged', async () => {
        const world = await worlds()
        await commitWith(world, real => {
            const parsed = classifyCommitRead(real)
            if (parsed.status !== 'parsed') {
                throw new Error('The fixture commit key must parse.')
            }
            return { ...real, bytes: encodeUnit(UNIT_TYPE.commit, { ...parsed.value, current: null }) }
        })
        const before = beforeOf(world)
        expect(stopOf(await world.pull()).code).toBe('store-damaged')
        expectNothingWritten(world, before, 'ordinary')
    })
})

describe('S4a-DECIDE: pre.baseSeq is the seq of the decision read, taken before the local build (T4; guard; mutant MA3)', () => {
    test('a save that lands during the build moves seq; the pending pull records the seq read before it', async () => {
        const world = await worlds()
        const first = classifyCommitRead(await world.a.backend.readCommit())
        if (first.status !== 'parsed') {
            throw new Error('The fixture commit key must parse.')
        }
        let reads = 0
        world.deps = {
            ...world.deps,
            backend: withCommit(world.a.backend, real => {
                reads++
                const parsed = classifyCommitRead(real)
                return parsed.status === 'parsed' && reads > 1 ? { ...real, bytes: encodeUnit(UNIT_TYPE.commit, { ...parsed.value, seq: parsed.value.seq + reads }) } : real
            }),
        }
        preparedOf(await world.pull())
        expect(reads).toBeGreaterThan(1)
        const pending = world.native.record?.pending
        expect(pending?.kind === 'pull' ? pending.pre?.baseSeq : null).toBe(first.value.seq)
    })
})

describe('S4a-BUILDSTOP: a build that cannot finish stops before any write (T5; guard; mutants MA87, MA88)', () => {
    test('a local unit of a newer format is newer with the discard close', async () => {
        const world = await worlds({ localReplace: profile => new Map([[profile.keysOfType(UNIT_TYPE.taskPreset)[0], newerTypeFrame(profile.store.get(profile.keysOfType(UNIT_TYPE.taskPreset)[0]) as Uint8Array)]]) })
        const before = beforeOf(world)
        expect(stopOf(await world.pull()).code).toBe('newer')
        expectNothingWritten(world, before, 'discard')
    })

    test('a damaged local chat chunk is store-damaged with the ordinary close', async () => {
        const world = await worlds({
            localReplace: profile => {
                const key = keyOfTail(profile.refsByRow.get('3:entries[].chats[].chunks[]')?.[0] as string)
                return new Map([[key, damagedFrame(profile.store.get(key) as Uint8Array)]])
            },
        })
        const before = beforeOf(world)
        expect(stopOf(await world.pull()).code).toBe('store-damaged')
        expectNothingWritten(world, before, 'ordinary')
    })

    test('a base table of a newer version is newer with the discard close', async () => {
        const world = await worlds()
        const table = encodeSyncTable(new Map())
        table[4] = 2
        world.native.setBase(snapIdOf(40), 's'.repeat(52), table)
        const before = beforeOf(world)
        expect(stopOf(await world.pull()).code).toBe('newer')
        expect(world.native.log).not.toContain('pullBegin')
        expect(world.native.record).toEqual(before.record)
        expect(world.native.closes.at(-1)).toEqual({ discard: true })
    })
})

// ---------------------------------------------------------------- step 1.6: keys, hash binding, classes

const longKey = (segments: number, last = 240): string => `assets/${[...Array.from({ length: segments }, () => 'a'.repeat(240)), 'a'.repeat(last)].join('/')}`

const pairOf = (kId: Uint8Array, key: string): BucketItem => ({ key, oid: oidOf(kId, 3, bytesOfText(key)), size: key.length })

describe('S4a-KEYS: a key this PC cannot store stops the pull before it writes (T10; MC-15342; guard; mutants MA35, MA48, MA65, MA82)', () => {
    test('five keys, sorted, reason store, count 5, none of them probed; close discard, nothing written', async () => {
        const world = await worlds()
        const over = longKey(16)
        expect(new TextEncoder().encode(over).length).toBe(4103)
        const kId = world.b.kId
        const snapId = patched(world, {
            assets: ['docs/x.png', 'assets/a:b.png', over].map(key => pairOf(kId, key)),
            inlays: [pairOf(kId, '')],
            omitted: [{ kind: 'asset', ref: 'assets/c:d.png', reason: 'unreadable' }],
        })
        const before = beforeOf(world)
        const stop = stopOf(await world.pull({}, snapId))
        expect(stop).toMatchObject({ code: 'damaged', detail: 'key', count: 5, device: world.root.device.label })
        expect(stop.keys?.map(entry => [entry.origin, entry.kind, entry.ref, entry.reasons.join()])).toEqual([
            ['target', 'asset', 'assets/a:b.png', 'store'],
            ['target', 'asset', over, 'store'],
            ['target', 'asset', 'assets/c:d.png', 'store'],
            ['target', 'asset', 'docs/x.png', 'store'],
            ['target', 'inlay', '', 'store'],
        ])
        expect(world.native.log).not.toContain('pullProbeKeys')
        expectNothingWritten(world, before, 'discard')
    })

    test('a target of sound keys is not stopped', async () => {
        const world = await worlds()
        expect(preparedOf(await world.pull()).items.some(item => item.kind === 'asset')).toBe(true)
    })
})

describe('S4a-KEYSET: two keys that one name folds to, and a file against a folder, stop the pull (T10; MC-15343 to MC-15345; guard; mutants MA51-MA59)', () => {
    const bytes = (n: number): Uint8Array => bytesOfText(`bytes ${n}`)
    const targetOf = (...keys: string[]): (readonly [string, Uint8Array])[] => keys.map((key, index) => [key, bytes(index)] as const)

    async function stopped(spec: Spec, overrides: Partial<PullPrepareDeps> = {}): Promise<PullStop> {
        const world = await worlds(spec)
        const before = beforeOf(world)
        const stop = stopOf(await world.pull(overrides))
        expectNothingWritten(world, before, 'discard')
        return stop
    }

    const shape = (stop: PullStop): string[] => (stop.keys ?? []).map(entry => `${entry.origin}:${entry.ref}:${entry.reasons.join('+')}`)

    test.each(['posix', 'windows'] as const)('assets/Pic.png beside assets/pic.png (a case-sensitive store, as a Linux PC) stops on %s with both keys, reason fold', async platform => {
        const stop = await stopped({ target: targetOf('assets/Pic.png', 'assets/pic.png') }, { platform })
        expect(stop).toMatchObject({ code: 'damaged', detail: 'key', count: 2 })
        expect(shape(stop)).toEqual(['target:assets/Pic.png:fold', 'target:assets/pic.png:fold'])
    })

    test.each([
        ['a folder-case pair', ['assets/Sub/x.png', 'assets/sub/x.png'], [], ['target:assets/Sub/x.png:fold', 'target:assets/sub/x.png:fold']],
        ['an NFC and an NFD name', ['assets/caf\u00E9.png', 'assets/cafe\u0301.png'], [], ['target:assets/cafe\u0301.png:fold', 'target:assets/caf\u00E9.png:fold']],
        ['a three-key group', ['assets/Pic.png', 'assets/pic.png', 'assets/PIC.png'], [], ['target:assets/PIC.png:fold', 'target:assets/Pic.png:fold', 'target:assets/pic.png:fold']],
        ['a file and a folder of the target', ['assets/a', 'assets/a/b.png'], [], ['target:assets/a:folder', 'target:assets/a/b.png:folder']],
        ['a file and a folder of the target under another case', ['assets/A', 'assets/a/b.png'], [], ['target:assets/A:folder', 'target:assets/a/b.png:folder']],
        ['a target key under a local file', ['assets/a/b.png'], ['assets/a'], ['local:assets/a:folder', 'target:assets/a/b.png:store+folder']],
        ['a target file over a local folder', ['assets/a'], ['assets/a/b.png'], ['local:assets/a/b.png:folder', 'target:assets/a:folder']],
        ['a colon pair that is also a case pair', ['assets/a:b.png', 'assets/A:b.png'], [], ['target:assets/A:b.png:store+fold', 'target:assets/a:b.png:store+fold']],
    ])('%s', async (_name, target, local, expected) => {
        const stop = await stopped({ target: targetOf(...target), local: local.map(key => [key, bytes(9)] as const) })
        expect(stop).toMatchObject({ code: 'damaged', detail: 'key', count: expected.length })
        expect(shape(stop)).toEqual(expected)
    })

    test('a bucket key beside an omitted ref that folds equal', async () => {
        const world = await worlds()
        const snapId = patched(world, {
            assets: [pairOf(world.b.kId, 'assets/Pic.png')], omitted: [{ kind: 'asset', ref: 'assets/pic.png', reason: 'unreadable' }],
        })
        const before = beforeOf(world)
        const stop = stopOf(await world.pull({}, snapId))
        expect(shape(stop)).toEqual(['target:assets/Pic.png:fold', 'target:assets/pic.png:fold'])
        expectNothingWritten(world, before, 'discard')
    })

    test.each([
        ['different names', ['assets/pic.png', 'assets/pic2.png'], []],
        ['a file beside a differently named folder', ['assets/a.png', 'assets/a/b.png'], []],
        ['a local-only pair with no target key in it', [], ['assets/x', 'assets/X/y.png']],
        ['a target key equal to a local fold variant', ['assets/Pic.png'], ['assets/pic.png']],
    ])('not stopped: %s', async (_name, target, local) => {
        const world = await worlds({ target: target.length === 0 ? undefined : targetOf(...target), local: local.map(key => [key, bytes(9)] as const) })
        preparedOf(await world.pull())
        expect(world.native.record?.pending?.kind).toBe('pull')
    })
})

describe('S4a-KEYFOLDER: a folder this PC holds at a target key stops the pull before pull_begin (T10, T11; MC-15346; guard; mutants MA67, MA70, MA71, MA94, MA105)', () => {
    const bytes = bytesOfText('folder case bytes')
    const target = (...keys: string[]): (readonly [string, Uint8Array])[] => keys.map(key => [key, bytes] as const)

    /** A world whose store wrote and removed `assets/p/q.png` (an empty folder) and abandoned a writer in `assets/t` (a temp only). */
    async function withFolders(...keys: string[]): Promise<World> {
        const world = await worlds({ target: target(...keys) })
        world.native.folders.write('assets/p/q.png')
        world.native.folders.remove('assets/p/q.png')
        world.native.folders.open('assets/t/incoming-1')
        return world
    }

    const shape = (stop: PullStop): string[] => (stop.keys ?? []).map(entry => `${entry.origin}:${entry.ref}:${entry.reasons.join('+')}`)

    test('an empty folder and a temps-only folder at target keys: both named, reason folder, count 2, no pull_begin, discard', async () => {
        const world = await withFolders('assets/p', 'assets/t')
        const before = beforeOf(world)
        const stop = stopOf(await world.pull())
        expect(stop).toMatchObject({ code: 'damaged', detail: 'key', count: 2 })
        expect(shape(stop)).toEqual(['target:assets/p:folder', 'target:assets/t:folder'])
        expect(world.native.log).toContain('pullProbeKeys')
        expectNothingWritten(world, before, 'discard')
    })

    test.each(['assets/p', 'assets/t'])('%s alone gives one entry', async key => {
        const world = await withFolders(key)
        expect(stopOf(await world.pull())).toMatchObject({ code: 'damaged', detail: 'key', count: 1 })
    })

    test('a target key under the empty folder is not stopped and is written there', async () => {
        const world = await withFolders('assets/p/r.png')
        preparedOf(await world.pull())
        expect(world.native.assets.get('assets/p/r.png')).toEqual(bytes)
    })

    test('the probe receives exactly the target keys that pass rule 1 and are not listed', async () => {
        const world = await worlds({ target: target('assets/p', 'assets/a:b.png', 'assets/listed.png'), local: [['assets/listed.png', bytes]] })
        const spy = vi.spyOn(world.native, 'pullProbeKeys')
        await world.pull()
        expect(spy).toHaveBeenCalledTimes(1)
        expect(spy.mock.calls[0][1]).toEqual(['assets/p'])
    })

    test('a rule-4 pair and a rule-5 folder are one stop naming all three keys', async () => {
        const world = await withFolders('assets/a', 'assets/a/b.png', 'assets/p')
        const stop = stopOf(await world.pull())
        expect(shape(stop)).toEqual(['target:assets/a:folder', 'target:assets/a/b.png:folder', 'target:assets/p:folder'])
        expect(stop.count).toBe(3)
    })

    test.each(['io', 'session-gone'] as const)('a probe that fails %s stops with that code, an ordinary close and no pull_begin', async code => {
        const world = await worlds({ target: target('assets/p') })
        world.native.failAt('pullProbeKeys', code)
        const before = beforeOf(world)
        expect(stopOf(await world.pull()).code).toBe(code)
        expectNothingWritten(world, before, 'ordinary')
    })

    test('a probe the native side refuses as a bad request stops internal: no key rule 1 admits draws it', async () => {
        const world = await worlds({ target: target('assets/p') })
        world.native.failAt('pullProbeKeys', 'bad-request')
        const before = beforeOf(world)
        expect(stopOf(await world.pull()).code).toBe('internal')
        expectNothingWritten(world, before, 'ordinary')
    })

    test('S4af-UNDERFILE: a target key under a local file is stopped for both reasons before pull_begin, with nothing written', async () => {
        const world = await worlds({ target: target('assets/a/b.png'), local: [['assets/a', bytes]] })
        const before = beforeOf(world)
        const stop = stopOf(await world.pull())
        expect(stop).toMatchObject({ code: 'damaged', detail: 'key', count: 2 })
        expect(shape(stop)).toEqual(['local:assets/a:folder', 'target:assets/a/b.png:store+folder'])
        expect(world.native.log).not.toContain('pullBegin')
        expectNothingWritten(world, before, 'discard')
    })

    test('a path the host cannot hold is a stop with reason store and the discard close', async () => {
        const world = await worlds({ target: target('assets/long.png', 'assets/ok.png') })
        world.native.folders.cannotHold('assets/long.png')
        const before = beforeOf(world)
        const stop = stopOf(await world.pull())
        expect(shape(stop)).toEqual(['target:assets/long.png:store'])
        expectNothingWritten(world, before, 'discard')
    })
})

describe('S4a-HASHBIND, S4a-BIND and S4a-SIZEKIND: a lying bucket steers nothing (T6, T10; guard; mutants MA6, MA7, MA38)', () => {
    test('a hash-named key whose bucket entry names another authentic asset oid is damaged/invalid with nothing written', async () => {
        const world = await worlds()
        const literal = await bucketItems(world, LITERAL_KEY)
        const named = await bucketItems(world, NAMED_KEY)
        const snapId = patched(world, { assets: [{ ...named, oid: literal.oid, size: literal.size }, literal] })
        const before = beforeOf(world)
        expect(stopOf(await world.pull({}, snapId))).toMatchObject({ code: 'damaged', detail: 'invalid' })
        expectNothingWritten(world, before, 'ordinary')
    })

    test('a bucket size other than the object\'s plain length is damaged/invalid before any write', async () => {
        const world = await worlds()
        const literal = await bucketItems(world, LITERAL_KEY)
        const snapId = patched(world, { assets: [{ ...literal, size: literal.size + 1 }] })
        const before = beforeOf(world)
        expect(stopOf(await world.pull({}, snapId))).toMatchObject({ code: 'damaged', detail: 'invalid' })
        expectNothingWritten(world, before, 'ordinary')
    })

    test('an inlay object at an asset position is damaged/invalid before any write', async () => {
        const world = await worlds()
        const inlay = world.native.objects.get(world.root.inlays.map(oid => oid).find(oid => world.native.objects.get(oid) !== undefined) ?? '')
        expect(inlay).toBeDefined()
        const inlayItems = (await Promise.all(world.root.inlays.map(async oid => parseBucketBody('inlays', world.root.inlays.indexOf(oid), world.native.objects.get(oid)?.plain as Uint8Array) ?? []))).flat()
        const item = inlayItems[0]
        const snapId = patched(world, { assets: [{ key: 'assets/liar', oid: item.oid, size: item.size }] })
        const before = beforeOf(world)
        expect(stopOf(await world.pull({}, snapId))).toMatchObject({ code: 'damaged', detail: 'invalid' })
        expectNothingWritten(world, before, 'ordinary')
    })

    test('an inlay whose meta names another id is damaged/invalid, is not written, and the pending pull is kept', async () => {
        const world = await worlds()
        const [item] = (await Promise.all(world.root.inlays.map(async (oid, index) => parseBucketBody('inlays', index, world.native.objects.get(oid)?.plain as Uint8Array) ?? []))).flat()
        const plain = world.native.objects.get(text(item.oid))?.plain as Uint8Array
        const lie = encodeInlayPlain({ id: 'inlay-two.png', repr: 'blob', mime: 'image/png', fields: {} }, bytesOfText('inlay body'))
        expect(lie.length).toBe(plain.length)
        tamper(world, text(item.oid), lie)
        const stop = stopOf(await world.pull())
        expect(stop).toMatchObject({ code: 'damaged', detail: 'invalid' })
        expect(world.ops.filter(op => op.startsWith('store:write:inlays/'))).toEqual([])
        expect(world.native.record?.pending?.kind).toBe('pull')
        expect(world.native.closes.at(-1)).toEqual({ discard: false })
    })
})

describe('S4a-SIDEIDS and S4a-A1C6: ids outside the synced list are counted, and this PC\'s values for what the target left out are recorded (T4; guard; mutants MA16, MA17, MA18, MA44)', () => {
    test('ui-prefs, plugin-permissions and an unknown id in the side map are ignored and counted, never classified', async () => {
        const world = await worlds()
        const some = Object.values(world.root.side)[0]
        const snapId = patched(world, { side: { ...world.root.side, 'ui-prefs': some, 'plugin-permissions': some, 'unknown-side': some } })
        const prepared = preparedOf(await world.pull({}, snapId))
        expect(prepared.ignored).toBe(3)
        expect(prepared.items.map(item => item.ref)).not.toEqual(expect.arrayContaining(['ui-prefs']))
        expect(prepared.items.filter(item => item.kind === 'side')).toHaveLength(Object.keys(world.root.side).length)
    })

    test('an omitted asset and inlay present here but unreferenced are recorded at their local oids; a unit ref is not recorded; a synced side in neither map is kept', async () => {
        const world = await worlds()
        const heldKey = hashName(bytesOfText('only here'))
        hold(world.a, heldKey, bytesOfText('only here'))
        await addInlay(world.a, 'only-here.png', 'only here body')
        const sides = Object.fromEntries(Object.entries(world.root.side).filter(([id]) => id !== 'side.iris'))
        const snapId = patched(world, {
            side: sides,
            omitted: [
                { kind: 'asset', ref: heldKey, reason: 'changed' },
                { kind: 'asset', ref: 'assets/not-here.png', reason: 'too-large' },
                { kind: 'inlay', ref: 'only-here.png', reason: 'changed' },
                { kind: 'unit', ref: 'taskPresets[0]', reason: 'changed' },
            ],
        })
        preparedOf(await world.pull({}, snapId))
        const pending = world.native.record?.pending
        const omitted = pending?.kind === 'pull' ? pending.pre?.omitted ?? [] : []
        const open = await world.a.deps.inlays.open('only-here.png')
        const inlayText = text(inlayOid(world.a.kId, await inlayPlainOf('only-here.png', open as Exclude<typeof open, 'unsupported' | null>)))
        expect(omitted.filter(item => item.kind !== 'side')).toEqual([
            { kind: 'asset', ref: heldKey, oid: text(assetOidFromName(world.a.kId, heldKey) as Uint8Array) },
            { kind: 'asset', ref: 'assets/not-here.png', oid: null },
            { kind: 'inlay', ref: 'only-here.png', oid: inlayText },
        ])
        expect(omitted.some(item => item.kind === 'side' && item.ref === 'side.iris')).toBe(true)
        expect(omitted.some(item => item.kind === 'unit' as string)).toBe(false)
    })
})

describe('S4a-LEGACY: an inlay held only by the old store is replacing with no preOid, and a failed legacy listing stops io (T12; guard; mutant MA30)', () => {
    test('a legacy-only id is not written and is appended with a null preOid, its envelope staged', async () => {
        const world = await worlds()
        legacy.ids = new Set([INLAY_ID])
        const prepared = preparedOf(await world.pull({ legacyInlayIds: pageLegacyInlayIds }))
        legacy.ids = new Set()
        const item = itemOf(prepared, INLAY_ID)
        expect(item).toMatchObject({ cls: 'replacing', preOid: null, written: false, staged: true })
        expect(world.ops.filter(op => op.startsWith('store:write:inlays/'))).toEqual([])
        const pending = world.native.record?.pending
        expect(pending?.kind === 'pull' ? pending.replacing : []).toEqual([{ ref: INLAY_ID, kind: 'inlay', preOid: null, targetOid: item.targetOid }])
    })

    test('a failed legacy listing stops io before any write', async () => {
        const world = await worlds()
        legacy.fail = true
        const before = beforeOf(world)
        const stop = stopOf(await world.pull({ legacyInlayIds: pageLegacyInlayIds }))
        legacy.fail = false
        expect(stop.code).toBe('io')
        expectNothingWritten(world, before, 'ordinary')
    })
})

// ---------------------------------------------------------------- step 3: the additive phase

const pendingOf = (world: World): NonNullable<FakeRecord['pending']> => {
    const pending = world.native.record?.pending ?? null
    if (pending === null || pending.kind !== 'pull') {
        throw new Error('Expected a pending pull.')
    }
    return pending
}

const replacingOf = (world: World): PullReplacing[] => pendingOf(world).replacing ?? []

const OTHER_LITERAL = Uint8Array.from(LITERAL_BYTES, byte => byte ^ 1)

const opIndex = (world: World, op: string | RegExp, from = 0): number =>
    world.ops.findIndex((entry, index) => index >= from && (typeof op === 'string' ? entry === op : op.test(entry)))

describe('S4-NOTE and S4a-ORDER: every additive key is noted before its check and write, and the pending pull comes first (guard; mutants M26, MA11)', () => {
    test('each key is noted, then checked, then written through a writer in its own folder', async () => {
        const world = await worlds()
        preparedOf(await world.pull())
        expect(world.notes).toEqual([LITERAL_KEY, NAMED_KEY].sort())
        for (const key of world.notes) {
            const noted = opIndex(world, `note:${key}`)
            const checked = opIndex(world, `store:has:${key}`, noted)
            const opened = opIndex(world, /^store:open:assets\/incoming-/, checked)
            const finished = opIndex(world, `store:finish:${key}`, opened)
            expect([noted, checked, opened, finished].every(index => index >= 0)).toBe(true)
            expect(noted < checked && checked < opened && opened < finished).toBe(true)
        }
    })

    test('the pending pull is written before the first stage, asset or inlay write', async () => {
        const world = await worlds()
        preparedOf(await world.pull())
        const begun = opIndex(world, 'native:pullBegin')
        const staged = opIndex(world, 'native:stageObjects')
        const firstWrite = opIndex(world, /^(store:(open|write|finish)|note:)/)
        expect(begun).toBeGreaterThan(opIndex(world, 'native:pullFree'))
        expect(begun).toBeLessThan(staged)
        expect(staged).toBeLessThan(firstWrite)
    })
})

describe('S4-INLAY: an additive inlay goes through writeAppInlay under the lock and reads back at the target oid (guard; mutant M51)', () => {
    async function readBack(world: World, id: string): Promise<string> {
        const open = await world.a.deps.inlays.open(id)
        return text(inlayOid(world.a.kId, await inlayPlainOf(id, open as Exclude<typeof open, 'unsupported' | null>)))
    }

    test('a blob inlay: the record and body are written, and the oid of what reads back is the target\'s', async () => {
        const world = await worlds()
        const prepared = preparedOf(await world.pull())
        expect(itemOf(prepared, INLAY_ID)).toMatchObject({ cls: 'additive', written: true })
        expect(await readBack(world, INLAY_ID)).toBe(itemOf(prepared, INLAY_ID).targetOid)
        expect(await readAppInlayRecord(world.a.inlayStore, INLAY_ID)).toMatchObject({ repr: 'blob', mime: 'image/png' })
    })

    test.each([['string', bytesOfText('a string inlay')], ['string16', new Uint8Array([104, 0, 105, 0])]] as const)('a %s inlay reads back as the string it was', async (repr, body) => {
        const world = await worlds()
        const id = 'inlay-two.png'
        const plain = encodeInlayPlain({ id, repr, mime: '', fields: { note: 'x' } }, body)
        const oid = inlayOid(world.b.kId, plain)
        world.native.plantObject(oid, 4, plain)
        const snapId = patched(world, { inlays: [{ key: id, oid, size: plain.length }] })
        const prepared = preparedOf(await world.pull({}, snapId))
        expect(itemOf(prepared, id)).toMatchObject({ cls: 'additive', written: true })
        expect(await readBack(world, id)).toBe(text(oid))
        expect(await readAppInlayRecord(world.a.inlayStore, id)).toMatchObject({ repr, fields: { note: 'x' } })
    })

    test('the write waits for the inlay lock of its id', async () => {
        const world = await worlds()
        let release: () => void = () => {}
        const gate = new Promise<void>(resolve => { release = resolve })
        const held = withInlayLock(INLAY_ID, () => gate)
        const run = world.pull()
        await new Promise(resolve => setTimeout(resolve, 60))
        expect(await world.a.inlayStore.has(inlayMetaKey(INLAY_ID) as string)).toBe(false)
        release()
        await held
        preparedOf(await run)
        expect(await world.a.inlayStore.has(inlayMetaKey(INLAY_ID) as string)).toBe(true)
    })
})

describe('S4a-BIG: objects above the cap stream from the stage and read back at their target oid (T9, T15; guard; mutants MA34, MA96, MA97, MA98)', () => {
    const capped = (world: World, cap: number): void => {
        world.deps = { ...world.deps, readObjectCap: cap }
        world.native.stageChunk = 8
    }

    test('an additive asset and inlay above the cap are written chunk by chunk from the stage and read back equal', async () => {
        const world = await worlds()
        capped(world, 10)
        const prepared = preparedOf(await world.pull())
        expect(world.native.assets.get(NAMED_KEY)).toEqual(NAMED_BYTES)
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(LITERAL_BYTES)
        const begun = opIndex(world, 'native:pullBegin')
        expect(world.ops.slice(begun).filter(op => op === 'native:stageRead').length).toBeGreaterThanOrEqual(5)
        expect(world.ops.slice(begun)).not.toContain('native:readObjects')
        const open = await world.a.deps.inlays.open(INLAY_ID)
        expect(text(inlayOid(world.a.kId, await inlayPlainOf(INLAY_ID, open as Exclude<typeof open, 'unsupported' | null>)))).toBe(itemOf(prepared, INLAY_ID).targetOid)
    })

    const indexOfBytes = (haystack: Uint8Array, needle: string): number => Buffer.from(haystack).indexOf(needle)

    test('a head that is not canonical stops damaged/invalid after pull_begin and the inlay is not written, above and below the cap', async () => {
        for (const cap of [10, 1_000_000]) {
            const world = await worlds()
            capped(world, cap)
            const [item] = (await Promise.all(world.root.inlays.map(async (oid, index) => parseBucketBody('inlays', index, world.native.objects.get(oid)?.plain as Uint8Array) ?? []))).flat()
            const plain = (world.native.objects.get(text(item.oid))?.plain as Uint8Array).slice()
            plain.set(bytesOfText('"v":2'), indexOfBytes(plain, '"v":1'))
            tamper(world, text(item.oid), plain)
            expect(stopOf(await world.pull())).toMatchObject({ code: 'damaged', detail: 'invalid' })
            expect(world.ops.filter(op => op.startsWith('store:write:inlays/'))).toEqual([])
            expect(pendingOf(world).kind).toBe('pull')
        }
    })

    describe('a stage read that fails stops io naming the key, aborts the open writer and leaves nothing behind', () => {
        type Failure = (world: World, oid: string) => void
        const failures: [string, Failure][] = [
            ['the stage file is gone', (world, _oid) => {
                const note = world.native.onCall
                let done = false
                world.native.onCall = name => {
                    note?.(name)
                    if (name === 'stageRead' && !done) {
                        done = true
                        world.native.stageDirs.get(world.snapId)?.delete(_oid)
                    }
                }
            }],
            ['a chunk is damaged', (world, oid) => { world.native.stageDamaged.add(`${world.snapId}:${oid}:1`) }],
            ['the command fails io', world => { world.native.failAt('stageRead', 'io') }],
        ]

        test.each(failures)('an additive asset above the cap: %s', async (_name, fail) => {
            const world = await worlds()
            capped(world, 10)
            const literal = await bucketItems(world, LITERAL_KEY)
            fail(world, text(literal.oid))
            let atBegin: unknown = null
            const note = world.native.onCall
            world.native.onCall = name => {
                note?.(name)
                if (name === 'stageObjects') {
                    atBegin = structuredClone(world.native.record?.pending)
                }
            }
            const stop = stopOf(await world.pull())
            expect(stop).toMatchObject({ code: 'io', ref: LITERAL_KEY })
            expect(world.ops.some(op => /^store:abort:assets\/incoming-/.test(op))).toBe(true)
            expect(world.ops.filter(op => op.startsWith('store:finish'))).toEqual([])
            expect(world.native.assets.size).toBe(0)
            expect(world.notes).toEqual([LITERAL_KEY])
            expect(world.native.record?.pending).toEqual(atBegin)
            expect(world.native.closes.at(-1)).toEqual({ discard: false })
        })

        test.each(failures)('an additive inlay above the cap: %s', async (_name, fail) => {
            const world = await worlds()
            capped(world, 30)
            const [item] = (await Promise.all(world.root.inlays.map(async (oid, index) => parseBucketBody('inlays', index, world.native.objects.get(oid)?.plain as Uint8Array) ?? []))).flat()
            fail(world, text(item.oid))
            const stop = stopOf(await world.pull())
            expect(stop).toMatchObject({ code: 'io', ref: INLAY_ID })
            expect(world.ops.filter(op => op.startsWith('store:write:inlays/'))).toEqual([])
            expect(world.native.assets.get(NAMED_KEY)).toEqual(NAMED_BYTES)
            expect(pendingOf(world).kind).toBe('pull')
        })
    })
})

describe('S4a-NESTED: an additive key under a folder this PC does not have is written through a writer opened in that folder (guard; mutant MA37)', () => {
    test('assets/sub/pic.png reads back at the target oid', async () => {
        const bytes = bytesOfText('nested picture bytes')
        const world = await worlds({ target: [['assets/sub/pic.png', bytes]] })
        const prepared = preparedOf(await world.pull())
        expect(world.native.assets.get('assets/sub/pic.png')).toEqual(bytes)
        expect(world.ops.some(op => /^store:open:assets\/sub\/incoming-/.test(op))).toBe(true)
        expect(itemOf(prepared, 'assets/sub/pic.png')).toMatchObject({ cls: 'additive', written: true })
    })
})

describe('S4-LITERAL, S4-SPLIT and S4-NOMIX: what this PC already holds with another value is never written, and is replacing with its preOid (T12; guard; mutants M47, M59, M60, M95, M96, MA89)', () => {
    test('a literal key of equal size and other bytes is replacing at its own oid, not written; its envelope is staged and it is in the pending pull', async () => {
        const world = await worlds({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        const prepared = preparedOf(await world.pull())
        const item = itemOf(prepared, LITERAL_KEY)
        expect(item).toMatchObject({ cls: 'replacing', written: false, staged: true, preOid: text(oidOf(world.b.kId, 3, OTHER_LITERAL)) })
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(OTHER_LITERAL)
        expect(world.ops.filter(op => op.startsWith('store:open'))).toHaveLength(1)
        expect(replacingOf(world)).toEqual([{ ref: LITERAL_KEY, kind: 'asset', preOid: item.preOid, targetOid: item.targetOid }])
        expect(world.native.stageDirs.get(world.snapId)?.has(item.targetOid as string)).toBe(true)
    })

    test('T12: a literal key whose hash cannot be read is replacing with a null preOid', async () => {
        const world = await worlds()
        const listed = world.deps.assets
        world.deps = { ...world.deps, assets: { listSized: async () => [...await listed.listSized(), { key: LITERAL_KEY, size: 3 }] } }
        const prepared = preparedOf(await world.pull())
        expect(itemOf(prepared, LITERAL_KEY)).toMatchObject({ cls: 'replacing', preOid: null, written: false })
    })

    test('an existing inlay with other bytes, a hash-named key of another size and a literal key with other bytes are not written and are all in the pending pull (the state S4b starts from)', async () => {
        const world = await worlds({ local: [[NAMED_KEY, bytesOfText('another size entirely, longer')], [LITERAL_KEY, OTHER_LITERAL]], localInlay: 'other body' })
        const prepared = preparedOf(await world.pull())
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(OTHER_LITERAL)
        expect(world.native.assets.get(NAMED_KEY)).toEqual(bytesOfText('another size entirely, longer'))
        expect(world.ops.filter(op => /^store:(open|write:inlays)/.test(op))).toEqual([])
        expect(replacingOf(world).map(entry => `${entry.kind}:${entry.ref}`).sort()).toEqual([`asset:${LITERAL_KEY}`, `asset:${NAMED_KEY}`, `inlay:${INLAY_ID}`].sort())
        const named = itemOf(prepared, NAMED_KEY)
        expect(named.preOid).toBe(named.targetOid)
        expect(itemOf(prepared, INLAY_ID).preOid).not.toBeNull()
        for (const entry of replacingOf(world)) {
            expect(world.native.stageDirs.get(world.snapId)?.has(entry.targetOid)).toBe(true)
        }
    })

    test('T12: an inlay whose local value cannot be read is replacing with a null preOid', async () => {
        const world = await worlds({ localInlay: 'other body' })
        world.deps = { ...world.deps, inlays: { ...world.deps.inlays, open: async () => null } }
        const prepared = preparedOf(await world.pull())
        expect(itemOf(prepared, INLAY_ID)).toMatchObject({ cls: 'replacing', preOid: null, written: false })
    })

    test('an inlay that appears under the lock with other bytes is moved: its envelope is staged and then appended, with the preOid of what appeared', async () => {
        const world = await worlds()
        const meta = inlayMetaKey(INLAY_ID) as string
        let calls = 0
        world.hooks.beforeHas = async key => {
            if (key === meta && ++calls === 2) {
                await addInlay(world.a, INLAY_ID, 'raced body')
            }
        }
        const prepared = preparedOf(await world.pull())
        const item = itemOf(prepared, INLAY_ID)
        const open = await world.a.deps.inlays.open(INLAY_ID)
        const racedOid = text(inlayOid(world.a.kId, await inlayPlainOf(INLAY_ID, open as Exclude<typeof open, 'unsupported' | null>)))
        expect(item).toMatchObject({ cls: 'replacing', written: false, staged: true, preOid: racedOid })
        expect(replacingOf(world)).toEqual([{ ref: INLAY_ID, kind: 'inlay', preOid: racedOid, targetOid: item.targetOid }])
        expect(world.ops.filter(op => op.startsWith('store:write:inlays/'))).toEqual([])
        expect(opIndex(world, 'native:pullAddReplacing')).toBeGreaterThan(opIndex(world, 'native:stageObjects', opIndex(world, 'store:has:' + meta, opIndex(world, 'store:has:' + meta) + 1)))
    })

    test('an inlay that appears with the target\'s own bytes is skipped and not appended', async () => {
        const world = await worlds()
        const meta = inlayMetaKey(INLAY_ID) as string
        let calls = 0
        world.hooks.beforeHas = async key => {
            if (key === meta && ++calls === 2) {
                await addInlay(world.a, INLAY_ID, 'inlay body')
            }
        }
        const prepared = preparedOf(await world.pull())
        expect(itemOf(prepared, INLAY_ID)).toMatchObject({ cls: 'equal', written: false })
        expect(replacingOf(world)).toEqual([])
        expect(world.ops.filter(op => op.startsWith('store:write:inlays/'))).toEqual([])
    })
})

describe('S4a-MOVEASSET: an asset key that appears during step 3 is kept, staged and appended (T15; guard; mutants MA13, MA36, MA62)', () => {
    const appears = (world: World, key: string, bytes: Uint8Array): void => {
        const noted = world.deps.noteAndSettle
        world.deps = { ...world.deps, noteAndSettle: async name => {
            await noted(name)
            if (name === key) {
                hold(world.a, key, bytes)
            }
        } }
    }

    async function stagedReadable(world: World, oid: string, plainLen: number): Promise<boolean> {
        const reply = await inSession(world, token => world.native.stageRead(token, world.snapId, id32FromText(oid) as Uint8Array, 0, plainLen))
        return reply.status === 'ok'
    }

    test('(a) a literal key that appears with other bytes before its re-check is not overwritten, and is staged and appended with the right preOid', async () => {
        const world = await worlds()
        appears(world, LITERAL_KEY, OTHER_LITERAL)
        const prepared = preparedOf(await world.pull())
        const item = itemOf(prepared, LITERAL_KEY)
        expect(item).toMatchObject({ cls: 'replacing', written: false, staged: true, preOid: text(oidOf(world.b.kId, 3, OTHER_LITERAL)) })
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(OTHER_LITERAL)
        expect(replacingOf(world)).toEqual([{ ref: LITERAL_KEY, kind: 'asset', preOid: item.preOid, targetOid: item.targetOid }])
        expect(await stagedReadable(world, item.targetOid as string, LITERAL_BYTES.length)).toBe(true)
    })

    test('(a) a literal key that appears with the target\'s own bytes is skipped, not appended', async () => {
        const world = await worlds()
        appears(world, LITERAL_KEY, LITERAL_BYTES)
        const prepared = preparedOf(await world.pull())
        expect(itemOf(prepared, LITERAL_KEY)).toMatchObject({ cls: 'equal', written: false })
        expect(replacingOf(world)).toEqual([])
    })

    test('(a) a hash-named key that appears with the same size is skipped; with another size it is moved at the name oid', async () => {
        const same = await worlds()
        appears(same, NAMED_KEY, new Uint8Array(NAMED_BYTES.length).fill(7))
        expect(itemOf(preparedOf(await same.pull()), NAMED_KEY)).toMatchObject({ cls: 'equal', written: false })
        expect(replacingOf(same)).toEqual([])
        const other = await worlds()
        appears(other, NAMED_KEY, new Uint8Array(NAMED_BYTES.length + 3))
        const item = itemOf(preparedOf(await other.pull()), NAMED_KEY)
        const name = text(assetOidFromName(other.b.kId, NAMED_KEY) as Uint8Array)
        expect(item).toMatchObject({ cls: 'replacing', preOid: name, targetOid: name })
        expect(replacingOf(other)).toEqual([{ ref: NAMED_KEY, kind: 'asset', preOid: name, targetOid: name }])
    })

    test('T12: a literal key that appears and cannot be hashed is moved with a null preOid, never taken as equal', async () => {
        const world = await worlds()
        const noted = world.deps.noteAndSettle
        world.deps = { ...world.deps, noteAndSettle: async key => {
            await noted(key)
            if (key === LITERAL_KEY) {
                world.hooks.phantom.add(LITERAL_KEY)
            }
        } }
        const prepared = preparedOf(await world.pull())
        expect(itemOf(prepared, LITERAL_KEY)).toMatchObject({ cls: 'replacing', preOid: null, written: false })
        expect(replacingOf(world)).toEqual([{ ref: LITERAL_KEY, kind: 'asset', preOid: null, targetOid: itemOf(prepared, LITERAL_KEY).targetOid }])
    })

    test('(b) a literal key that appears between the check and finish keeps the other value and is moved with the hashed preOid', async () => {
        const world = await worlds()
        let first = true
        world.hooks.onOpen = () => {
            if (first) {
                first = false
                world.native.assets.set(LITERAL_KEY, OTHER_LITERAL)
            }
        }
        const prepared = preparedOf(await world.pull())
        const item = itemOf(prepared, LITERAL_KEY)
        expect(item).toMatchObject({ cls: 'replacing', written: false, staged: true, preOid: text(oidOf(world.b.kId, 3, OTHER_LITERAL)) })
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(OTHER_LITERAL)
        expect(replacingOf(world).map(entry => entry.ref)).toEqual([LITERAL_KEY])
        expect(await stagedReadable(world, item.targetOid as string, LITERAL_BYTES.length)).toBe(true)
    })
})

describe('S4a-INVREF: two refs that share an oid are decided one by one (guard; mutants MA41, MA64)', () => {
    const SAME = bytesOfText('one set of bytes under two keys')
    const target: Spec['target'] = [['assets/k1', SAME], ['assets/k2', SAME]]

    test('K1 equal here and K2 absent: only K2 is written, K1 is untouched', async () => {
        const world = await worlds({ target, local: [['assets/k1', SAME]] })
        const prepared = preparedOf(await world.pull())
        expect(itemOf(prepared, 'assets/k1')).toMatchObject({ cls: 'equal', written: false })
        expect(itemOf(prepared, 'assets/k2')).toMatchObject({ cls: 'additive', written: true })
        expect(world.ops).not.toContain('store:finish:assets/k1')
        expect(world.native.assets.get('assets/k2')).toEqual(SAME)
    })

    test('both absent: both are written, though they share one oid', async () => {
        const world = await worlds({ target })
        preparedOf(await world.pull())
        expect(world.native.assets.get('assets/k1')).toEqual(SAME)
        expect(world.native.assets.get('assets/k2')).toEqual(SAME)
    })

    test('K2 present with other bytes: K2 is replacing with its own preOid and K1 is written', async () => {
        const other = Uint8Array.from(SAME, byte => byte ^ 1)
        const world = await worlds({ target, local: [['assets/k2', other]] })
        const prepared = preparedOf(await world.pull())
        expect(itemOf(prepared, 'assets/k1')).toMatchObject({ cls: 'additive', written: true })
        expect(itemOf(prepared, 'assets/k2')).toMatchObject({ cls: 'replacing', preOid: text(oidOf(world.b.kId, 3, other)) })
        expect(world.native.assets.get('assets/k2')).toEqual(other)
    })

    test('two sides at the empty oid, one differing here: only that side is replacing', async () => {
        const world = await worlds()
        world.a.sides.forage(IRIS_STORE).data.set('k', { v: 'x' })
        const prepared = preparedOf(await world.pull())
        const sides = prepared.items.filter(item => item.kind === 'side')
        expect(sides.filter(item => item.cls === 'replacing').map(item => item.ref)).toEqual(['side.iris'])
        expect(sides.filter(item => item.cls === 'equal')).toHaveLength(sides.length - 1)
        expect(replacingOf(world).map(entry => `${entry.kind}:${entry.ref}`)).toEqual(['side:side.iris'])
    })
})

describe('S4a-UNREF and S4a-HASHRULE: presence comes from the full listing, and the hash rule is the one the push uses (guard; mutants MA4, MA5)', () => {
    test('an unreferenced hash-named key present here is equal, never additive', async () => {
        const world = await worlds({ local: [[NAMED_KEY, NAMED_BYTES]] })
        const prepared = preparedOf(await world.pull())
        expect(itemOf(prepared, NAMED_KEY)).toMatchObject({ cls: 'equal', written: false })
        expect(world.ops).not.toContain(`store:finish:${NAMED_KEY}`)
    })

    test('a hash-looking key under a folder is literal: another value of the same size is replacing', async () => {
        const key = `assets/sub/${NAMED_KEY.slice('assets/'.length)}`
        const bytes = bytesOfText('target bytes!!')
        const world = await worlds({ target: [[key, bytes]], local: [[key, Uint8Array.from(bytes, byte => byte ^ 1)]] })
        const prepared = preparedOf(await world.pull())
        expect(itemOf(prepared, key)).toMatchObject({ cls: 'replacing', written: false })
    })
})

describe('S4-PRECHECK: a step-3 read that finds nothing or damage stops with the pending pull kept and nothing replaced (T15; guard; mutants M63, MA90)', () => {
    test('a replacing envelope that is damaged stops damaged/unreadable at the stage; the pending pull stays and replacing is empty', async () => {
        const world = await worlds({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        const literal = await bucketItems(world, LITERAL_KEY)
        world.native.damaged.add(text(literal.oid))
        const stop = stopOf(await world.pull())
        expect(stop).toMatchObject({ code: 'damaged', detail: 'unreadable', device: world.root.device.label })
        expect(pendingOf(world).kind).toBe('pull')
        expect(replacingOf(world)).toEqual([])
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(OTHER_LITERAL)
    })

    test('an object whose pack is gone after pull_begin stops missing: at the stage for a replacing item, at the read for an additive one', async () => {
        for (const [spec, key] of [[{ local: [[LITERAL_KEY, OTHER_LITERAL]] } as Spec, LITERAL_KEY], [{} as Spec, NAMED_KEY]] as const) {
            const world = await worlds(spec)
            const item = await bucketItems(world, key)
            const note = world.native.onCall
            world.native.onCall = name => {
                note?.(name)
                if (name === 'stageObjects') {
                    world.native.objects.delete(text(item.oid))
                }
            }
            const stop = stopOf(await world.pull())
            expect(stop).toMatchObject({ code: 'missing', device: world.root.device.label })
            expect(pendingOf(world).kind).toBe('pull')
            expect(world.native.closes.at(-1)).toEqual({ discard: false })
        }
    })
})

describe('S4a-WRITEFAIL: a folder made at an additive key after the probe fails that key\'s write, naming it (T15, B7; guard; mutant MA91)', () => {
    test('io naming the key; the pending pull is durable; the folder is untouched; no later key is written', async () => {
        const world = await worlds()
        world.hooks.beforeHas = key => {
            if (key === LITERAL_KEY) {
                world.native.folders.open(`${LITERAL_KEY}/incoming-other`)
            }
        }
        const stop = stopOf(await world.pull())
        expect(stop).toMatchObject({ code: 'io', ref: LITERAL_KEY })
        expect(pendingOf(world).kind).toBe('pull')
        expect(world.native.folders.probe(LITERAL_KEY)).toBe('folder')
        expect(world.native.assets.size).toBe(0)
        expect(world.notes).toEqual([LITERAL_KEY])
        expect(world.ops.some(op => /^store:abort:assets\/incoming-/.test(op))).toBe(true)
        expect(world.native.closes.at(-1)).toEqual({ discard: false })
    })
})

describe('S4-GRANTS (pre-commit half): the pull writes only assets and inlay records, and touches no side store (guard; mutants M12, M31)', () => {
    test('every store operation is under assets/ or inlays/, whole writes only under inlays/, and the side stores are as they were', async () => {
        const world = await worlds({ local: [[LITERAL_KEY, OTHER_LITERAL]] })
        const snapshot = (): string => JSON.stringify([[...world.a.sides.forages].flatMap(([name, forage]) => [...forage.data].map(entry => [name, entry])), [...world.a.sides.vectors], [...world.a.sides.storage.data]])
        const before = snapshot()
        preparedOf(await world.pull())
        const keyed = world.ops.filter(op => op.startsWith('store:') && !op.startsWith('store:abort'))
        expect(keyed.length).toBeGreaterThan(0)
        for (const op of keyed) {
            expect(op, op).toMatch(/^store:(has|open|finish|write):(assets|inlays)\//)
        }
        for (const op of world.ops.filter(entry => entry.startsWith('store:write:'))) {
            expect(op).toMatch(/^store:write:inlays\//)
        }
        expect(snapshot()).toBe(before)
    })
})

// ---------------------------------------------------------------- crash points

describe('S4a-CRASH: the state on disk after each named crash point (K2, K3, K6, K9; guard; mutants MA11, MA61, M92)', () => {
    test('K2: a crash right after the pending pull is durable leaves the pending pull, no stage and no write', async () => {
        const world = await worlds()
        world.native.crashAt('after:pullBegin')
        await expect(world.pull()).rejects.toMatchObject({ point: 'after:pullBegin' })
        expect(pendingOf(world).kind).toBe('pull')
        expect(world.native.stageDirs.size).toBe(0)
        expect(world.native.assets.size).toBe(0)
        expect(world.ops.filter(op => /^store:(open|write|finish)/.test(op))).toEqual([])
    })

    test('K3: a crash right after the stage leaves the pending pull and the stage and still no write', async () => {
        const world = await worlds()
        world.native.crashAt('after:stageObjects')
        await expect(world.pull()).rejects.toMatchObject({ point: 'after:stageObjects' })
        expect(pendingOf(world).kind).toBe('pull')
        expect(world.native.stageDirs.get(world.snapId)?.size).toBeGreaterThan(0)
        expect(world.native.assets.size).toBe(0)
    })

    test('K6: a crash after the first asset is finished leaves that key written; after the pending pull is dropped, a rerun finds it equal and writes the rest', async () => {
        const world = await worlds()
        const noted = world.deps.noteAndSettle
        world.deps = { ...world.deps, noteAndSettle: async key => {
            if (key !== LITERAL_KEY) {
                throw new CrashError('between the assets')
            }
            await noted(key)
        } }
        await expect(world.pull()).rejects.toThrow('between the assets')
        expect(world.native.assets.has(LITERAL_KEY)).toBe(true)
        expect(world.native.assets.has(NAMED_KEY)).toBe(false)
        expect(pendingOf(world).kind).toBe('pull')
        world.native.restart()
        await inSession(world, async token => {
            await world.native.view(token)
            await world.native.pullDrop(token)
        })
        world.deps = { ...world.deps, noteAndSettle: noted }
        const prepared = preparedOf(await world.pull())
        expect(itemOf(prepared, LITERAL_KEY)).toMatchObject({ cls: 'equal', written: false })
        expect(itemOf(prepared, NAMED_KEY)).toMatchObject({ cls: 'additive', written: true })
    })

    test('K9: a crash inside the moved item\'s stage call leaves the item staged nowhere and not in replacing; the item is this PC\'s own', async () => {
        const world = await worlds()
        const noted = world.deps.noteAndSettle
        world.deps = { ...world.deps, noteAndSettle: async key => {
            await noted(key)
            if (key === LITERAL_KEY) {
                hold(world.a, LITERAL_KEY, OTHER_LITERAL)
                world.native.crashAt('before:stageObjects')
            }
        } }
        await expect(world.pull()).rejects.toMatchObject({ point: 'before:stageObjects' })
        expect(replacingOf(world)).toEqual([])
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(OTHER_LITERAL)
    })

    test('K9: an append the native side refuses leaves the item out of replacing and stops with that code', async () => {
        const world = await worlds()
        const noted = world.deps.noteAndSettle
        world.deps = { ...world.deps, noteAndSettle: async key => {
            await noted(key)
            if (key === LITERAL_KEY) {
                hold(world.a, LITERAL_KEY, OTHER_LITERAL)
                world.native.failAt('pullAddReplacing', 'internal')
            }
        } }
        expect(stopOf(await world.pull()).code).toBe('internal')
        expect(replacingOf(world)).toEqual([])
        expect(world.native.stageDirs.get(world.snapId)?.size).toBeGreaterThan(0)
    })

    test('a moved item is staged before it is appended', async () => {
        const world = await worlds()
        const noted = world.deps.noteAndSettle
        world.deps = { ...world.deps, noteAndSettle: async key => {
            await noted(key)
            if (key === LITERAL_KEY) {
                hold(world.a, LITERAL_KEY, OTHER_LITERAL)
            }
        } }
        preparedOf(await world.pull())
        const stages = world.ops.map((op, index) => [op, index] as const).filter(([op]) => op === 'native:stageObjects').map(([, index]) => index)
        expect(stages).toHaveLength(2)
        expect(opIndex(world, 'native:pullAddReplacing')).toBeGreaterThan(stages[1])
    })
})

// ---------------------------------------------------------------- a push after a pull

describe('S4a-PUSHAFTERPULL: after a prepared pull the next push stops pull-pending, not not-fast-forward (T16; guard; mutant MA39b)', () => {
    test('device A pushes R, B pushes T on R, A pulls T; A\'s push then stops pull-pending before any verify or advance', async () => {
        const { push: x } = await plainWorld()
        publishedOf(await x.run())
        const saved = structuredClone(x.native.record)
        await addInlay(x, INLAY_ID, 'text from B')
        const target = publishedOf(await x.run())
        // B's push left A's record where A's own push of R did.
        x.native.record = saved
        await removeAppInlay(x.inlayStore, INLAY_ID)
        const ops: string[] = []
        const hooks: Hooks = { beforeHas: null, onOpen: null, phantom: new Set() }
        const deps: PullPrepareDeps = {
            ...x.deps,
            store: pullStoreOf(x, ops, hooks),
            legacyInlayIds: async () => new Set<string>(),
            platform: 'posix',
            noteAndSettle: async () => {},
            onLowSpace: async () => 'continue',
        }
        const pulled = await pullPrepareRun({ slots: x.native, session: x.native, password: PUSH_PASSWORD, deps, snapId: target.snapId, slotOptions: { kdf: cheapKdf } })
        const prepared = preparedOf(pulled)
        expect(prepared.items.find(item => item.ref === INLAY_ID)).toMatchObject({ cls: 'additive', written: true })
        // A fast-forward carries every unchanged leaf with its tail: it is neither located nor staged, and S4b reads no folder for it.
        const carried = prepared.leaves.filter(leaf => leaf.tail !== null)
        expect(carried.length).toBeGreaterThan(0)
        expect(carried.every(leaf => !leaf.staged)).toBe(true)
        const stage = x.native.stageDirs.get(target.snapId)
        expect(carried.every(leaf => stage?.has(leaf.oid) !== true)).toBe(true)
        expect(prepared.leaves.filter(leaf => leaf.tail === null).every(leaf => leaf.staged && stage?.has(leaf.oid) === true)).toBe(true)
        const pending = structuredClone(x.native.record?.pending)
        x.native.log.length = 0
        const pushed = await x.run()
        expect(pushed).toEqual({ kind: 'stopped', stop: { code: 'pull-pending' } })
        expect(x.native.log).not.toContain('pushVerify')
        expect(x.native.log).not.toContain('pushAdvance')
        expect(x.native.log).not.toContain('hashAssets')
        expect(x.native.record?.pending).toEqual(pending)
    })
})

// ---------------------------------------------------------------- the whole pull (S4b)

/** The whole pull of `snapId` over the world's commit-capable deps. */
const pullOf = (world: PullWorld, snapId: string, overrides: Partial<PullDeps> = {}): Promise<PullResult> => pullRun({
    slots: world.native, session: world.native, password: PUSH_PASSWORD, deps: { ...world.deps, ...overrides }, snapId, slotOptions: { kdf: cheapKdf },
})

function pulledOf(result: PullResult): Extract<PullResult, { kind: 'pulled' }> {
    if (result.kind !== 'pulled') {
        throw new Error(`Expected a pulled result, got ${result.kind}${result.kind === 'stopped' ? ` ${JSON.stringify(result.stop)}` : ''}`)
    }
    return result
}

/** The state digest and portable manifest of this PC as a push would build them now. */
async function localOf(world: PullWorld): Promise<{ state: string, manifest: string }> {
    const { native } = world
    const { token } = await native.sessionOpen(world.a.kId, new Uint8Array(32), native.folderId)
    try {
        const build = await buildLocal({ deps: world.a.deps, native, token, kId: world.a.kId }, null, new Set(), NO_HELD)
        return { state: build.state, manifest: id32ToText(build.portable.manifestOid) }
    } finally {
        await native.sessionClose(token)
    }
}

/** What the page does when it reloads after a landed pull. */
const reload = (): void => { clearLandedPageForTests() }

async function inlayTextOf(world: PullWorld, id: string): Promise<string | null> {
    const record = await readAppInlayRecord(world.a.inlayStore, id)
    const body = record === null ? null : (await world.a.inlayStore.read(record.body)).bytes
    return body === null ? null : new TextDecoder().decode(body)
}

describe('S4b-E2E: a whole pull from the prepare to the base advance, then a push over it (AS1; guard; mutant MB72)', () => {
    test('a join pull lands the target, advances the base and clears the pending pull; the next push publishes this PC\'s edit', async () => {
        const world = await pullWorld()
        const done = pulledOf(await world.pull())
        expect(done.omittedUnits).toEqual([])
        reload()
        const built = await localOf(world)
        expect(world.native.record?.pending).toBeNull()
        expect(world.native.record?.base).toMatchObject({ snapId: world.snapId, state: built.state })
        expect(world.native.stageDirs.has(world.snapId)).toBe(false)
        expect(await inlayTextOf(world, PULL_INLAY_ID)).toBe('inlay body')
        await addInlay(world.a, PULL_INLAY_ID, 'edited on this PC')
        const pushed = publishedOf(await world.a.run())
        expect(world.native.record?.base?.snapId).toBe(pushed.snapId)
        expect(world.native.record?.pending).toBeNull()
    })

    test('a fast-forward pull carries what this PC holds, replaces what the target changed and ends equal to the target', async () => {
        const world = await pullWorld()
        pulledOf(await world.pull())
        reload()
        const second = await world.pushOnB(async b => { await addInlay(b, PULL_INLAY_ID, 'edited on the other PC') })
        pulledOf(await pullOf(world, second))
        reload()
        expect(await inlayTextOf(world, PULL_INLAY_ID)).toBe('edited on the other PC')
        expect(world.native.assets.get(NAMED_KEY)).toEqual(NAMED_BYTES)
        const built = await localOf(world)
        expect(built.manifest).toBe(rootOf(world.b, second).manifest.oid)
        expect(world.native.record?.base).toMatchObject({ snapId: second, state: built.state })
        expect(world.native.record?.pending).toBeNull()
        expect(world.platform.events).toEqual(['acquire', 'finish', 'release:true', 'acquire', 'finish', 'release:true'])
    })

    test('a save between the decision and the hold stops `saved`, replaces nothing, and the recovery of the pending pull completes it (AS2)', async () => {
        const world = await pullWorld({ local: [[LITERAL_KEY, Uint8Array.from(LITERAL_BYTES, byte => byte ^ 1)]], targetInlay: null })
        world.platform.beforeHold = async () => { await resave(world) }
        const stopped = await world.pull()
        expect(stopped.kind === 'stopped' && stopped.stop.code).toBe('saved')
        expect(world.native.assets.get(LITERAL_KEY)).not.toEqual(LITERAL_BYTES)
        expect(world.native.record?.pending).toMatchObject({ kind: 'pull', committing: false })
        world.platform.beforeHold = null
        const recovered = await world.recover()
        expect(recovered.kind).toBe('pulled')
        expect(world.native.assets.get(LITERAL_KEY)).toEqual(LITERAL_BYTES)
        expect(world.native.record?.base).toMatchObject({ snapId: world.snapId })
    })
})

describe('S4b-TABLE: the pull\'s table is the committed store\'s, so the next push sees no restore signal (guard; mutant MB45)', () => {
    test('after a join pull a push of an unchanged state is not stopped for a choice or a restore', async () => {
        const world = await pullWorld()
        pulledOf(await world.pull())
        reload()
        const idle = await world.a.run()
        expect(idle.kind).not.toBe('stopped')
        expect(world.native.log).not.toContain('pushPrepare')
    })

    test('after a pull over a base this PC already had, the next push finds the pulled leaves in the table, not a restore of unknown keys', async () => {
        const world = await pullWorld()
        // The base this PC held before holds a non-empty table of unit keys the target does not share.
        const stale = new Map([['0'.repeat(26), { oid: new Uint8Array(32), bytes: 40, crc: 1, fmt: 1 }]])
        world.native.setBase(world.snapId, 'earlier state', encodeSyncTable(stale))
        pulledOf(await world.pull())
        reload()
        await addInlay(world.a, PULL_INLAY_ID, 'edited after the pull')
        publishedOf(await world.a.run())
    })
})

describe('S4b-TABLE (PR2): every outcome of the whole pull maps to its stop, its record phase and its hold (guard; one mapped-wrong mutant per status)', () => {
    type Phase = 'none' | 'pending' | 'committing' | 'landed'
    const phaseOf = (world: PullWorld): Phase => {
        const pending = world.native.record?.pending ?? null
        return pending === null ? 'none' : pending.landed ? 'landed' : pending.committing ? 'committing' : 'pending'
    }
    const refusal = (reason: string) => ({ status: 'refused', reason, detail: `refused: ${reason}` }) as unknown as CommitResult
    const answering = (world: PullWorld, result: CommitResult): Partial<PullDeps> => ({ committer: { ...world.deps.committer, commit: async () => result } })
    const LOCAL_LITERAL = Uint8Array.from(LITERAL_BYTES, byte => byte ^ 1)

    interface Outcome {
        readonly name: string
        readonly spec?: Parameters<typeof pullWorld>[0]
        readonly arrange?: (world: PullWorld) => Partial<PullDeps> | void
        readonly result: string
        readonly phase: Phase
        readonly events: readonly string[]
        readonly landedPage: boolean
    }
    const FREE = ['acquire', 'release:false']
    const outcomes: readonly Outcome[] = [
        { name: 'completes', result: 'pulled', phase: 'none', events: ['acquire', 'finish', 'release:true'], landedPage: true },
        { name: 'a save between the decision and the hold', arrange: world => { world.platform.beforeHold = async () => { await peerCommit(world) } }, result: 'saved', phase: 'pending', events: FREE, landedPage: false },
        { name: 'a synced side changed under the hold', arrange: world => { world.platform.beforeHold = async () => { world.a.sides.forage(IRIS_STORE).data.set('k', { v: 'x' }) } }, result: 'changed', phase: 'pending', events: FREE, landedPage: false },
        { name: 'the person declines the unsaved-edits question', arrange: world => { world.platform.guard = false }, result: 'guard-declined', phase: 'pending', events: FREE, landedPage: false },
        { name: 'the commit refuses for another reason', arrange: world => answering(world, refusal('marker-present')), result: 'refused', phase: 'pending', events: FREE, landedPage: false },
        { name: 'the commit refuses because the base is unnamed', arrange: world => answering(world, refusal('base-unnamed')), result: 'saved', phase: 'pending', events: FREE, landedPage: false },
        { name: 'the busy guard refuses at the flip', arrange: world => { world.platform.busy = true }, result: 'busy', phase: 'pending', events: FREE, landedPage: false },
        { name: 'the hold is not granted', arrange: () => ({ acquireHold: async () => ({ kind: 'refused' as const }) }), result: 'busy', phase: 'pending', events: [], landedPage: false },
        { name: 'the commit is not known flushed', arrange: world => { world.platform.durable = false }, result: 'unconfirmed', phase: 'committing', events: ['acquire'], landedPage: true },
        { name: 'the commit answers unknown', arrange: world => answering(world, { status: 'unknown' } as unknown as CommitResult), result: 'unconfirmed', phase: 'committing', events: ['acquire'], landedPage: true },
        {
            name: 'a replacing write fails', spec: { local: [[LITERAL_KEY, LOCAL_LITERAL]] }, arrange: world => { world.hooks.failKey = key => key === LITERAL_KEY },
            result: 'replace-failed', phase: 'landed', events: ['acquire'], landedPage: true,
        },
        { name: 'an additive file cannot be made durable', arrange: world => { world.native.failSyncs.add(`f:${NAMED_KEY}`) }, result: 'flush-failed', phase: 'pending', events: [], landedPage: false },
        {
            name: 'a replacing file cannot be made durable', spec: { local: [[LITERAL_KEY, LOCAL_LITERAL]] }, arrange: world => { world.native.failSyncs.add(`f:${LITERAL_KEY}`) },
            result: 'replace-failed', phase: 'landed', events: ['acquire'], landedPage: true,
        },
    ]

    test.each(outcomes)('$name -> $result', async outcome => {
        const world = await pullWorld(outcome.spec)
        const arranged = outcome.arrange?.(world)
        const result = await world.pull(typeof arranged === 'object' ? arranged : {})
        expect(result.kind === 'stopped' ? result.stop.code : result.kind).toBe(outcome.result)
        expect(phaseOf(world)).toBe(outcome.phase)
        expect(world.platform.events).toEqual(outcome.events)
        expect(pageHoldsLandedPull()).toBe(outcome.landedPage)
    })

    test('a page that holds a landed pull answers `restart` and changes nothing', async () => {
        const world = await pullWorld()
        world.platform.durable = false
        await world.pull()
        const record = structuredClone(world.native.record)
        world.native.log.length = 0
        const result = await world.pull()
        expect(result.kind === 'stopped' && result.stop.code).toBe('restart')
        expect(world.native.log).toEqual([])
        expect(world.native.record).toEqual(record)
    })
})

/** A committed store's manifest and one shard that holds characters, read through the real decoders. */
interface ShardView {
    readonly read: Store2Read
    readonly manifestKey: string
    readonly body: Manifest
    readonly at: number
    readonly shard: Shard
}

async function shardView(backend: PushWorld['backend'], which: 'first' | 'last'): Promise<ShardView> {
    const read = await backend.readCommit()
    const classified = classifyCommitRead(read)
    if (classified.status !== 'parsed' || classified.value.current === null) {
        throw new Error('The commit key names no current manifest.')
    }
    const manifestKey = classified.value.current.key
    const manifest = readUnit((await backend.readUnits([manifestKey])).get(manifestKey) as Uint8Array, UNIT_TYPE.manifest)
    if (manifest.status !== 'ok') {
        throw new Error('The current manifest does not parse.')
    }
    const body = manifest.value.body as Manifest
    const found: { at: number, shard: Shard }[] = []
    for (const [at, ref] of body.shards.entries()) {
        const key = keyOfTail(ref[0])
        const shard = readUnit((await backend.readUnits([key])).get(key) as Uint8Array, UNIT_TYPE.shard)
        if (shard.status !== 'ok') {
            throw new Error('A shard does not parse.')
        }
        if ((shard.value.body as Shard).entries.length > 0) {
            found.push({ at, shard: shard.value.body as Shard })
        }
    }
    const chosen = which === 'first' ? found[0] : found[found.length - 1]
    if (chosen === undefined) {
        throw new Error('No shard holds a character.')
    }
    return { read, manifestKey, body, ...chosen }
}

/** B's next commit: `change` of the chosen shard, written as a new shard unit under a new manifest. */
async function commitShard(
    backend: PushWorld['backend'], which: 'first' | 'last', label: string,
    change: (shard: Shard, mint: BuildContext['mint']) => { readonly shard: Shard, readonly units: readonly UnitWrite[] },
    extraUnits = 0,
): Promise<void> {
    const view = await shardView(backend, which)
    const committer = committerOf(backend, createClock(), 9)
    const result = await committer.commit(view.read, {
        newUnits: 2 + extraUnits, label: 'import', force: true, carry: { from: view.manifestKey, units: 0 },
        build: context => {
            const key = context.mint.shard()
            const changed = change(view.shard, context.mint)
            const bytes = encodeUnit(UNIT_TYPE.shard, changed.shard)
            const shards = view.body.shards.map((ref, at) => (at === view.at ? refOfFrame(key, bytes) : ref))
            return {
                units: [...changed.units, { key, bytes }],
                manifest: { key: context.mint.manifest(), body: { ...view.body, shards, seq: context.seq, createdAt: context.now } },
            }
        },
    })
    if (result.status !== 'committed') {
        throw new Error(`The ${label} commit ended ${result.status}.`)
    }
}

describe('S4-DEL: a character the target deleted is gone from this PC after the pull (guard; mutant MB71)', () => {
    /** B's committed store with its last character removed, written through the real encoder and committer. */
    const deleteLastCharacter = (b: PushWorld): Promise<void> => commitShard(b.backend, 'last', 'deleting', shard => ({ shard: { ...shard, entries: shard.entries.slice(0, -1) }, units: [] }))

    async function charactersOf(world: PullWorld): Promise<string[]> {
        const read = classifyCommitRead(await world.a.backend.readCommit())
        if (read.status !== 'parsed' || read.value.current === null) {
            throw new Error('The commit key names no current manifest.')
        }
        const key = read.value.current.key
        const manifest = readUnit((await world.a.backend.readUnits([key])).get(key) as Uint8Array, UNIT_TYPE.manifest)
        if (manifest.status !== 'ok') {
            throw new Error('The current manifest does not parse.')
        }
        const names: string[] = []
        for (const ref of (manifest.value.body as Manifest).shards) {
            const shardKey = keyOfTail(ref[0])
            const shard = readUnit((await world.a.backend.readUnits([shardKey])).get(shardKey) as Uint8Array, UNIT_TYPE.shard)
            if (shard.status !== 'ok') {
                throw new Error('A shard does not parse.')
            }
            names.push(...(shard.value.body as Shard).entries.map(entry => entry.name))
        }
        return names
    }

    test('the fast-forward pull of a target without one character leaves this PC with exactly the target\'s characters', async () => {
        const world = await pullWorld()
        pulledOf(await world.pull())
        reload()
        const before = await charactersOf(world)
        expect(before.length).toBeGreaterThan(1)
        const second = await world.pushOnB(deleteLastCharacter)
        pulledOf(await pullOf(world, second))
        reload()
        const after = await charactersOf(world)
        expect(after).toEqual(before.slice(0, -1))
        const built = await localOf(world)
        expect(built.manifest).toBe(rootOf(world.b, second).manifest.oid)
        expect(world.native.record?.base).toMatchObject({ snapId: second, state: built.state })
    })
})

describe('S4b-GS end to end: two failed recoveries of the same side offer Keep mine, the side left partly restored (MC-15731)', () => {
    test('a side whose write fails after its clear: no offer in the run, none at the first recovery, the offer at the second', async () => {
        const world = await pullWorld({ targetSides: sides => { sides.forage(IRIS_STORE).data.set('k', { v: 'target' }) } })
        const iris = world.a.sides.forage(IRIS_STORE)
        iris.data.set('k', { v: 'local' })
        iris.setItem = async () => { throw new Error('the store cannot write') }
        const failedOf = (): number | undefined => world.native.record?.pending?.replacing?.find(item => item.ref === 'side.iris')?.failed
        const inRun = await world.pull()
        expect(inRun.kind === 'stopped' && inRun.stop.code).toBe('replace-failed')
        expect(failedOf()).toBeUndefined()
        // The clear ran and the write did not: the side holds neither version.
        expect(iris.data.has('k')).toBe(false)
        world.native.restart()
        reload()
        const first = await world.recover()
        expect(first.kind === 'stopped' && first.stop.code).toBe('replace-failed')
        expect(first.kind === 'stopped' && first.stop.offer).toBeUndefined()
        expect(failedOf()).toBe(1)
        const second = await world.recover()
        expect(second.kind === 'stopped' && second.stop.offer).toBe('keep-mine')
        expect(failedOf()).toBe(2)
        expect(world.native.log).not.toContain('pullAdvance')
        expect(world.native.record?.pending).toMatchObject({ landed: true })
    })
})

describe('S4b-SHAREDUNIT (diagnostic): two chats of the target that share one chunk keep it through a pull and an edit of one of them', () => {
    /** B's store with its first character holding a second chat that names the first chat's core and chunks. */
    const shareChunk = (b: PushWorld): Promise<void> => commitShard(b.backend, 'first', 'sharing', shard => {
        const [first, ...rest] = shard.entries
        const twin = { ...first.chats[0], cid: `${first.chats[0].cid}-twin` }
        return { shard: { ...shard, entries: [{ ...first, chats: [first.chats[0], twin, ...first.chats.slice(1)] }, ...rest] }, units: [] }
    })

    const firstEntryOf = async (world: PullWorld): Promise<Shard['entries'][number]> => (await shardView(world.a.backend, 'first')).shard.entries[0]

    /** The keys the committed manifest reaches, walked as the commit plan walks the target. */
    async function reachableKeys(backend: PushWorld['backend']): Promise<Set<string>> {
        const view = await shardView(backend, 'first')
        const reached = new Set<string>([view.manifestKey])
        const visit = async (type: UnitType, body: UnitBody): Promise<void> => {
            for (const target of refsOfWith(WALK_TABLE, type, body)) {
                const key = keyOfTail(target.tail)
                const childType = PATH_TYPES[target.path]
                if (reached.has(key) || childType === undefined) {
                    continue
                }
                reached.add(key)
                if (WALK_PARENT_TYPES.has(childType)) {
                    const parsed = readUnit((await backend.readUnits([key])).get(key) as Uint8Array, childType)
                    if (parsed.status === 'ok' || parsed.status === 'stale') {
                        await visit(childType, parsed.value.body)
                    }
                }
            }
        }
        await visit(UNIT_TYPE.manifest, view.body)
        return reached
    }

    test('after the pull both chats name one chunk unit and the pull wrote no unit the manifest does not reach; an edit of one chat leaves the other\'s chunk readable and unchanged', async () => {
        const world = await pullWorld()
        // This PC joins at the sharing snapshot, so the shared chunk is fetched, not carried from a local unit.
        const second = await world.pushOnB(shareChunk)
        const before = new Set(await world.a.backend.listStore2())
        pulledOf(await pullOf(world, second))
        reload()
        const reached = await reachableKeys(world.a.backend)
        const written = (await world.a.backend.listStore2()).filter(key => !before.has(key))
        expect(written.length).toBeGreaterThan(0)
        expect(written.filter(key => !reached.has(key))).toEqual([])
        const entry = await firstEntryOf(world)
        const [one, two] = entry.chats
        expect(two.cid).toBe(`${one.cid}-twin`)
        expect(two.chunks[0][0]).toBe(one.chunks[0][0])
        const chunkKey = keyOfTail(one.chunks[0][0])
        const held = (await world.a.backend.readUnits([chunkKey])).get(chunkKey) as Uint8Array
        expect(held.length).toBeGreaterThan(0)

        // An edit of the first chat only: it moves to a copy of the chunk under a new key.
        await commitShard(world.a.backend, 'first', 'editing', (shard, mint) => {
            const copyKey = mint.unit()
            const [tail, bytes, crc] = refOfFrame(copyKey, held)
            const moved: typeof one.chunks[0] = [tail, bytes, crc, one.chunks[0][3]]
            const [first, ...rest] = shard.entries
            return { shard: { ...shard, entries: [{ ...first, chats: [{ ...one, chunks: [moved] }, ...first.chats.slice(1)] }, ...rest] }, units: [{ key: copyKey, bytes: held }] }
        }, 1)
        const after = await firstEntryOf(world)
        expect(after.chats[0].chunks[0][0]).not.toBe(one.chunks[0][0])
        expect(after.chats[1].chunks[0][0]).toBe(one.chunks[0][0])
        expect((await world.a.backend.readUnits([chunkKey])).get(chunkKey)).toEqual(held)
        expect(after.chats[1].cid).toBe(`${one.cid}-twin`)
    })
})

// ---------------------------------------------------------------- batching

describe('S4a-NET: a pull over more than 512 objects at or below the cap asks no read for more than 512 oids (guard; mutant MA102)', () => {
    test('1,025 additive assets are read in requests of at most 512 oids, and every one is written', async () => {
        const target = Array.from({ length: 1025 }, (_, index) => [`assets/n${String(index).padStart(4, '0')}`, bytesOfText(`asset bytes ${index}`)] as const)
        const world = await worlds({ target })
        preparedOf(await world.pull())
        const reads = world.native.oidCounts.filter(count => count.command === 'readObjects').map(count => count.oids)
        expect(reads.length).toBeGreaterThanOrEqual(3)
        expect(Math.max(...reads)).toBeLessThanOrEqual(512)
        expect(world.native.assets.size).toBe(1025)
    })
})

// ---------------------------------------------------------------- a parent position the reader calls too large

describe('S4a-BIGPARENT: a parent-kind object the reader calls too large at a parent position stops the pull; a leaf-kind one stays a header-checked leaf (I12, P4; mutant MA110)', () => {
    /** Makes `read_objects` answer `tooLarge` for `oid`, as it does for any object above its cap. */
    function callTooLarge(world: World, oid: string): void {
        const real = world.native.readObjects.bind(world.native)
        world.native.readObjects = async (token, oids) => (await real(token, oids)).map((read): ObjRead => (text(read.oid) === oid ? { status: 'tooLarge', oid: read.oid } : read))
    }

    test('a kind-2 object at a parent position is damaged/invalid before pull_begin: its children are never located, so the walk cannot vouch for them', async () => {
        const { parents } = await baseline()
        const world = await worlds()
        callTooLarge(world, parents[0])
        const shard = world.native.objects.get(parents[0])
        expect(shard?.kind).toBe(2)
        world.deps = { ...world.deps, readObjectCap: 1 }
        const before = beforeOf(world)
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe('damaged')
        expect(stop).toMatchObject({ detail: 'invalid' })
        expectNothingWritten(world, before, 'ordinary')
    })

    test('X7: a kind-2 object whose frame is a leaf type at a parent position is damaged/invalid by its kind alone (guard; mutant MA110)', async () => {
        const { parents } = await baseline()
        const world = await worlds()
        callTooLarge(world, parents[0])
        world.native.objects.set(parents[0], { kind: 2, plain: oracleFrame(UNIT_TYPE.characterCore, '{}') })
        world.deps = { ...world.deps, readObjectCap: 1 }
        const before = beforeOf(world)
        const stop = stopOf(await world.pull())
        expect(stop.code).toBe('damaged')
        expect(stop).toMatchObject({ detail: 'invalid' })
        expectNothingWritten(world, before, 'ordinary')
    })

    test('a kind-1 object at a parent position is a leaf: its header is checked and a too-new one is newer', async () => {
        const { parents } = await baseline()
        const world = await worlds()
        callTooLarge(world, parents[0])
        const newerShard = oracleFrame(UNIT_TYPE.shard, '{"entries":[]}', { fmt: FRAME_FMT + 1 })
        world.native.objects.set(parents[0], { kind: 1, plain: newerShard })
        world.deps = { ...world.deps, readObjectCap: 1 }
        const before = beforeOf(world)
        expect(stopOf(await world.pull()).code).toBe('newer')
        expectNothingWritten(world, before, 'discard')
    })
})

// ---------------------------------------------------------------- a leaf whose frame is a parent type

describe('S4a-LEAFTYPE: a fetched leaf whose frame is the manifest or a parent unit type is damaged/invalid before pull_begin, as its subtree is never walked (I6, I12, P4; mutant MA112)', () => {
    /** A root whose manifest names one shard (kind `shardKind`); the shard's entry names `core`, which the folder holds as (kind, frame). */
    async function lyingRoot(world: World, shardKind: 1 | 2, shardFrame: (core: Uint8Array) => Uint8Array, core: { readonly kind: 1 | 2, readonly frame: Uint8Array }) {
        const native = world.native
        const kId = world.b.kId
        const coreOid = oidOf(kId, core.kind, core.frame)
        native.plantObject(coreOid, core.kind, core.frame)
        const shardBytes = shardFrame(coreOid)
        const shard = oidOf(kId, shardKind, shardBytes)
        native.plantObject(shard, shardKind, shardBytes)
        const manifestFrame = encodeUnit(UNIT_TYPE.manifest, { shards: [[text(shard), 10, 0]] })
        const manifest = oidOf(kId, 2, manifestFrame)
        native.plantObject(manifest, 2, manifestFrame)
        const root = structuredClone(world.root) as RootBody
        root.snapId = 'leaftype-root'
        root.manifest = { oid: text(manifest), req: [] }
        native.plantRoot(root.snapId, encodeRoot(root))
        return root
    }
    const tooNew = oracleFrame(UNIT_TYPE.shard, '{"entries":[]}', { fmt: FRAME_FMT + 1 })
    const shardNaming = (core: Uint8Array) => encodeUnit(UNIT_TYPE.shard, { entries: [{ core: [text(core), 10, 0] }] })

    test('arm 1: a kind-1 object of shard type at a parent position hides the too-new unit it names', async () => {
        const world = await worlds()
        const root = await lyingRoot(world, 1, shardNaming, { kind: 1, frame: tooNew })
        const before = beforeOf(world)
        const stop = stopOf(await world.pull({}, root.snapId))
        expect(stop.code).toBe('damaged')
        expect(stop).toMatchObject({ detail: 'invalid' })
        expectNothingWritten(world, before, 'ordinary')
    })

    test('arm 2: a kind-2 object of shard type at a leaf position hides the too-new unit it names', async () => {
        const world = await worlds()
        const kId = world.b.kId
        const innerCore = oidOf(kId, 1, tooNew)
        world.native.plantObject(innerCore, 1, tooNew)
        const inner = shardNaming(innerCore)
        const root = await lyingRoot(world, 2, shardNaming, { kind: 2, frame: inner })
        const before = beforeOf(world)
        const stop = stopOf(await world.pull({}, root.snapId))
        expect(stop.code).toBe('damaged')
        expect(stop).toMatchObject({ detail: 'invalid' })
        expectNothingWritten(world, before, 'ordinary')
    })

    test('a manifest frame at a leaf position is refused too', async () => {
        const world = await worlds()
        const root = await lyingRoot(world, 2, shardNaming, { kind: 2, frame: encodeUnit(UNIT_TYPE.manifest, { shards: [] }) })
        const before = beforeOf(world)
        expect(stopOf(await world.pull({}, root.snapId)).code).toBe('damaged')
        expectNothingWritten(world, before, 'ordinary')
    })

    test('above the read cap the head alone gives the type: the same lie is refused', async () => {
        const world = await worlds()
        const root = await lyingRoot(world, 1, shardNaming, { kind: 1, frame: oracleFrame(UNIT_TYPE.shard, '{"entries":[]}') })
        world.deps = { ...world.deps, readObjectCap: 1 }
        const before = beforeOf(world)
        const stop = stopOf(await world.pull({}, root.snapId))
        expect(stop.code).toBe('damaged')
        expectNothingWritten(world, before, 'ordinary')
    })
})

// ---------------------------------------------------------------- the run frame

describe('S4a-RUNSTOP: a session that cannot open is a stop value, as the push\'s run frame gives it (guard; mutant MA111)', () => {
    test('another run holding the folder answers stopped/busy with no pull_begin and no write', async () => {
        const world = await worlds()
        const before = beforeOf(world)
        const held = await world.native.sessionOpen(world.a.kId, new Uint8Array(32), world.native.folderId)
        try {
            const result = await world.pull()
            expect(result).toMatchObject({ kind: 'stopped', stop: { code: 'busy' } })
        } finally {
            await world.native.sessionClose(held.token)
        }
        expect(world.native.log).not.toContain('pullBegin')
        expect(assetsOf(world)).toEqual(before.assets)
    })
})

describe('S4a-LEAFNET: more than 512 fetched leaves at or below the cap are judged in requests of at most 512 oids (guard; mutant MA102a)', () => {
    test('600 leaves at parent positions: no read asks for more than 512 oids, and the last leaf is judged', async () => {
        const world = await worlds()
        const native = world.native
        const kId = world.b.kId
        const count = 600
        const shards = Array.from({ length: count }, (_, i) => {
            const entry = oidOf(kId, 1, Uint8Array.of(i & 255, i >> 8, 77))
            const frame = i === count - 1
                ? oracleFrame(UNIT_TYPE.shard, '{"entries":[]}', { fmt: FRAME_FMT + 1 })
                : encodeUnit(UNIT_TYPE.shard, { entries: [{ core: [text(entry), 10, 0] }] })
            const oid = oidOf(kId, 1, Uint8Array.of(i & 255, i >> 8, 99))
            native.plantObject(oid, 1, frame)
            return oid
        })
        const manifestFrame = encodeUnit(UNIT_TYPE.manifest, { shards: shards.map(oid => [text(oid), 10, 0]) })
        const manifest = oidOf(kId, 2, manifestFrame)
        native.plantObject(manifest, 2, manifestFrame)
        const root = structuredClone(world.root) as RootBody
        root.snapId = 'leafnet-root'
        root.manifest = { oid: text(manifest), req: [] }
        native.plantRoot(root.snapId, encodeRoot(root))
        native.oidCounts.length = 0
        const before = beforeOf(world)
        expect(stopOf(await world.pull({}, root.snapId)).code).toBe('newer')
        expectNothingWritten(world, before, 'discard')
        const reads = native.oidCounts.filter(entry => entry.command === 'readObjects').map(entry => entry.oids)
        expect(Math.max(...reads)).toBeLessThanOrEqual(512)
        expect(reads.reduce((sum, size) => sum + size, 0)).toBeGreaterThanOrEqual(2 * count)
    })
})
