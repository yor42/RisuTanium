// @vitest-environment node
/**
 * The run of a Sync (#410 S5): `syncRun` over the real modules and the recording fake. Two PCs share one folder; B pushes
 * with the real push, this PC (A) syncs with its own store2 profile and inlay store. Synthetic data only. "Guard" has no
 * pre-fix base and is falsified by the scratch mutant named beside it.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { decodeFrame, encodeUnit, FRAME_FMT, KNOWN_REQ, UNIT_TYPE } from 'src/ts/storage/store2/format'
import type { Store2Backend } from 'src/ts/storage/store2/backend/types'
import { oracleFrame } from 'src/ts/storage/tests/store2/goldenVectors'
import { isId26, id32ToText, oidOf } from '../objectIds'
import { assetBucketOf, buildBuckets, type BucketItem } from '../buckets'
import { encodeInlayPlain } from '../inlayPlain'
import { classifyRoot, encodeRoot, type RootBody } from '../snapshotRoot'
import { clearLandedPageForTests, markLandedPageForTests } from '../pullCommit'
import { PULL_RECORD_LIMIT, pullRecordBytes, type PullDeps } from '../syncPull'
import { publishAs, runOf, storeMarkOf, buildLocal, type PublishPlan } from '../syncPush'
import { NO_HELD } from '../heldSides'
import { decodeSyncTable } from '../syncTable'
import { readBase } from '../baseRecord'
import { readView } from '../syncView'
import { withSyncSession } from '../syncSession'
import { tipsOf } from '../tips'
import type { SyncAsk, SyncAnswer } from '../syncAsk'
import type { SyncResult, SyncDid, SyncStop } from '../syncRun'
import { SyncNativeError, type PullPre, type PullReplacing } from '../syncNative'
import {
    addInlay, bytesOfText, CrashError, editPreset, forgeRoot, manifestBodyOf, NAMED_KEY, peerCommit, PULL_INLAY_ID, PUSH_PASSWORD, restoreManifest, rootOf, runWorld,
    snapIdOf, syncedWorld, useAnswer, type RunWorld,
} from './syncNativeFake'
import { sha256 } from '@noble/hashes/sha2.js'
import type { Kdf } from '../../rtb/sealed/kdf'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => { throw new Error('no page store in this test') } }))
vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: async () => null, keys: async () => [] }) } }))

afterEach(() => {
    clearLandedPageForTests()
    vi.restoreAllMocks()
})

const cheapKdf: Kdf = async (password, salt) => sha256(Uint8Array.from([...password, ...salt]))
const text = id32ToText
/** The id of the `n`th root A publishes. */
const mineId = (n: number): string => snapIdOf(100 + n)

// ---------------------------------------------------------------- reading results

function askOfResult(result: SyncResult): SyncAsk {
    if (result.kind !== 'ask') {
        throw new Error(`Expected a question, got ${JSON.stringify(result)}`)
    }
    return result.ask
}

function didOf(result: SyncResult): SyncDid {
    if (result.kind !== 'done') {
        throw new Error(`Expected a completed run, got ${JSON.stringify(result)}`)
    }
    return result.did
}

function stopOfResult(result: SyncResult): SyncStop {
    if (result.kind !== 'stopped') {
        throw new Error(`Expected a stop, got ${JSON.stringify(result)}`)
    }
    return result.stop
}

const mine = (ask: SyncAsk): SyncAnswer => ({ act: 'mine', fingerprint: ask.fingerprint })

/** The record and the roots as they are now, to compare after a run that must write nothing more. */
function frozen(world: RunWorld): unknown {
    return {
        record: structuredClone(world.native.record),
        roots: [...world.native.roots.values()].map(root => `${root.snapId}:${root.state}`),
        objects: [...world.native.objects.keys()],
        stages: [...world.native.stageDirs.keys()],
    }
}

/** The tips of the folder over every ok root in it. */
function tipsIn(world: RunWorld): string[] {
    const roots = [...world.native.roots.values()].flatMap(root => {
        const got = root.plain === null || root.state !== 'ok' ? null : classifyRoot(root.plain, { snapId: root.snapId, folderId: world.native.folderId })
        return got?.status === 'ok'
            ? [{ snapId: root.snapId, status: 'ok' as const, lineage: got.root.lineage, supersedes: got.root.supersedes }]
            : []
    })
    return tipsOf(roots).map(root => root.snapId)
}

const bodyOf = (world: RunWorld, snapId: string): RootBody => rootOf(world.b, snapId)

/** A PC with no record over a folder with no root. */
async function emptyFolderWorld(): Promise<RunWorld> {
    const world = await runWorld()
    world.native.roots.clear()
    return world
}

/** A root on top of `tip` with `change` applied, planted as a second writer would leave it. */
function forge(world: RunWorld, tip: string, change: (root: RootBody) => void): string {
    const root = structuredClone(bodyOf(world, tip))
    const snapId = 'f'.repeat(25) + 'r'
    root.lineage = [tip, ...root.lineage]
    root.parent = tip
    root.snapId = snapId
    change(root)
    world.native.plantRoot(snapId, encodeRoot(root))
    return snapId
}

/** `items` as the asset or inlay buckets of `root`, planted. */
function plantBuckets(world: RunWorld, root: RootBody, set: 'assets' | 'inlays', items: BucketItem[]): void {
    const buckets = buildBuckets(world.b.kId, set, items)
    for (const bucket of buckets) {
        world.native.plantObject(bucket.oid, 6, bucket.body)
    }
    root[set] = buckets.map(bucket => text(bucket.oid))
}

/** `plain` under its own id as an object of `kind`. */
function plantOwn(world: RunWorld, kind: number, plain: Uint8Array): Uint8Array {
    const oid = oidOf(world.b.kId, kind, plain)
    world.native.plantObject(oid, kind, plain)
    return oid
}

/** The backend of this PC, running `before` ahead of the first read of the commit key for which `due` answers true. */
function hookedBackend(world: RunWorld, due: () => boolean, before: () => Promise<void>): Store2Backend {
    let ran = false
    return new Proxy(world.a.deps.backend, {
        get(target, key) {
            if (key === 'readCommit') {
                return async () => {
                    if (!ran && due()) {
                        ran = true
                        await before()
                    }
                    return await target.readCommit()
                }
            }
            const value: unknown = Reflect.get(target, key, target)
            return typeof value === 'function' ? value.bind(target) : value
        },
    })
}

/** True once the pull's own view was asked: the run reads one for its pre-checks and one for its table before it. */
function pullStarted(world: RunWorld): () => boolean {
    world.native.log.length = 0
    return () => world.native.log.filter(name => name === 'view').length >= 3
}

/** The first leaf a `putObjects` call carries fails its seal once, so the build starts over. */
function mismatchFirstLeaf(world: RunWorld): void {
    const real = world.native.putObjects.bind(world.native)
    let armed = true
    vi.spyOn(world.native, 'putObjects').mockImplementation(async (token, frames) => {
        const leaf = frames.find(frame => frame.kind === 1)
        if (!armed || leaf === undefined) {
            return await real(token, frames)
        }
        armed = false
        world.native.mismatch.add(text(leaf.oid))
        try {
            return await real(token, frames)
        } finally {
            world.native.mismatch.clear()
        }
    })
}

/** Another PC published `count` syncs on top of this PC's base, and every root is still in the folder. */
async function behind(count: number): Promise<{ world: RunWorld, tip: string }> {
    const world = await syncedWorld()
    const t = await world.advanceB('one')
    const like = rootOf(world.b, t)
    world.native.roots.delete(t)
    let lineage = [world.snapId]
    let tip = world.snapId
    for (let n = 1; n <= count; n++) {
        tip = `${'c'.repeat(22)}${String(n).padStart(4, '0')}`
        forgeRoot(world, like, tip, { lineage: lineage.slice(0, 256) })
        lineage = [tip, ...lineage]
    }
    return { world, tip }
}

// ---------------------------------------------------------------- the rows

describe('S5-CASES: a PC further behind than a lineage reaches, its own root still in the folder (guard)', () => {
    const SLOW = { timeout: 120_000 }

    test.each([[256, null], [257, 'unlinked']] as const)('%i syncs behind with no change: pulled, then unchanged', SLOW, async (count, notice) => {
        const { world, tip } = await behind(count)
        expect(tipsIn(world)).toEqual([tip])
        const did = didOf(await world.sync())
        expect(did.action).toBe('pulled')
        expect(did.notice?.kind ?? null).toBe(notice)
        expect(world.native.record?.base?.snapId).toBe(tip)
        clearLandedPageForTests()
        expect(didOf(await world.sync()).action).toBe('unchanged')
    })

    test('256 syncs behind with a change: the history still links, and it asks diverged', SLOW, async () => {
        const { world } = await behind(256)
        await editPreset(world.a.backend, 'mine')
        expect(askOfResult(await world.sync()).case).toBe('diverged')
    })

    test('257 syncs behind with a change: asks unlinked, and Use pulls the tip', SLOW, async () => {
        const { world, tip } = await behind(257)
        await editPreset(world.a.backend, 'mine')
        const before = frozen(world)
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('unlinked')
        expect(asked.own).toBe('ok')
        expect(asked.tips.map(held => [held.snapId, held.relation])).toEqual([[tip, 'separate']])
        expect(asked.options.use.map(held => held.snapId)).toEqual([tip])
        expect(asked.options.mine).toBe(true)
        expect(frozen(world)).toEqual(before)
        expect(didOf(await world.sync(useAnswer(asked, tip))).action).toBe('pulled')
        expect(tipsIn(world)).toEqual([tip])
        clearLandedPageForTests()
        expect(didOf(await world.sync()).action).toBe('unchanged')
    })

    test('257 syncs behind with a change: Keep mine leaves one tip', SLOW, async () => {
        const { world } = await behind(257)
        await editPreset(world.a.backend, 'mine')
        const asked = askOfResult(await world.sync())
        expect(didOf(await world.sync(mine(asked))).action).toBe('pushed')
        expect(tipsIn(world)).toEqual([mineId(1)])
        expect(didOf(await world.sync()).action).toBe('unchanged')
    })
})

describe('S6-LABEL: a root whose body this page refuses is unreadable and not arriving (regression; mutant G-T3)', () => {
    test.each([['ok', false], ['damaged', true]] as const)('the file read %s by Rust: arriving %s', async (state, arriving) => {
        const world = await syncedWorld()
        // `ok`: the file opened and the page refuses what is in it. `damaged`: the file did not open.
        world.native.roots.set(world.snapId, { snapId: world.snapId, state, plain: state === 'ok' ? bytesOfText('not a root') : null })
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('own-unreadable')
        expect(asked.unreadable.map(held => [held.snapId, held.arriving])).toEqual([[world.snapId, arriving]])
    })
})

describe('S5-MAP: another sync folder at this path leaves the run as itself (guard)', () => {
    test('the session does not open: folder-changed, nothing written', async () => {
        const world = await syncedWorld()
        const { SyncNativeError } = await import('../syncNative')
        vi.spyOn(world.native, 'sessionOpen').mockRejectedValue(new SyncNativeError('folder-changed'))
        const before = frozen(world)
        expect(stopOfResult(await world.sync())).toEqual({ code: 'folder-changed', message: 'folder-changed' })
        expect(frozen(world)).toEqual(before)
    })
})

describe('S5-CASES: an own verify-failed root is no root (guard; real roots after a failed verify)', () => {
    test.each([['reading ok', 'ok'], ['reading damaged', 'damaged']] as const)('no base and only that root, %s: a first push that supersedes it, one tip, no question', async (_name, state) => {
        const world = await emptyFolderWorld()
        world.native.failVerify.add(mineId(1))
        expect(stopOfResult(await world.sync()).code).toBe('verify-failed')
        const root = world.native.roots.get(mineId(1))
        world.native.roots.set(mineId(1), { snapId: mineId(1), plain: root?.plain ?? null, state })
        const did = didOf(await world.sync())
        expect(did.action).toBe('pushed')
        expect(rootOf(world.a, mineId(2)).supersedes).toContain(mineId(1))
        expect(tipsIn(world)).toEqual([mineId(2)])
    })

    test('the run whose own verify of a pending push fails goes on to the first push, hashing a literal asset in the failed phase', async () => {
        const world = await emptyFolderWorld()
        world.native.assets.set('assets/local-only.png', bytesOfText('literal bytes'))
        world.native.crashAt('before:pushVerify')
        await expect(world.sync()).rejects.toBeInstanceOf(CrashError)
        world.native.restart()
        world.native.failVerify.add(mineId(1))
        world.native.log.length = 0
        const did = didOf(await world.sync())
        expect(did.action).toBe('pushed')
        const failed = world.native.log.indexOf('pushVerify')
        expect(world.native.log.indexOf('hashAssets', failed)).toBeGreaterThan(failed)
        expect(tipsIn(world)).toEqual([mineId(2)])
    })
})

describe('S5-CASES: an own verify-failed root does not hide a sync it names (guard; mutant MS60)', () => {
    test('a push whose verify failed names the base, which stays a tip: the next run pushes again without a question', async () => {
        const world = await syncedWorld()
        await editPreset(world.a.backend, 'mine')
        world.native.failVerify.add(mineId(1))
        expect(stopOfResult(await world.sync()).code).toBe('verify-failed')
        expect(rootOf(world.a, mineId(1)).lineage[0]).toBe(world.snapId)
        expect(didOf(await world.sync()).action).toBe('pushed')
        expect(rootOf(world.a, mineId(2)).parent).toBe(world.snapId)
    })
})

describe('S5-PLAIN: a plain push without a mark is the push of before (compat)', () => {
    test('pushSnapshot begins with a token and a snap id only, and records no mark; a Sync records the store mark', async () => {
        const world = await emptyFolderWorld()
        const begin = vi.spyOn(world.native, 'pushBegin')
        expect((await world.a.run()).kind).toBe('published')
        expect(begin.mock.calls).toEqual([[expect.any(Number), expect.any(String)]])
        expect(world.native.record?.mark).toBeUndefined()

        await editPreset(world.a.backend, 'edited')
        begin.mockClear()
        expect(didOf(await world.sync()).action).toBe('pushed')
        const mark = (await storeMarkOf(world.a.backend)).mark
        expect(begin.mock.calls[0]).toEqual([expect.any(Number), mineId(1), undefined, undefined, undefined, mark])
        expect(world.native.record?.mark).toBe(mark)
    })
})

/** A sync this PC has, whose tips are a second push of B on top of a first one: A's base is below both. */
async function twoAbove(): Promise<{ world: RunWorld, t1: string, t: string, leaves: string[] }> {
    const world = await syncedWorld()
    const t1 = await world.advanceB('one')
    const before = new Set(world.native.objects.keys())
    const t = await world.advanceB('two')
    const leaves = [...world.native.objects].filter(([oid, held]) => held.kind === 1 && !before.has(oid)).map(([oid]) => oid)
    return { world, t1, t, leaves }
}

type Broken = {
    readonly name: string
    readonly code: 'missing' | 'damaged' | 'record-full'
    readonly overrides?: Partial<PullDeps>
    /** Breaks the sync and returns the id of the broken tip. */
    readonly brk: (world: RunWorld, t: string, leaves: string[]) => string
}

const junk = bytesOfText('not what the format says')
const pair = (world: RunWorld, key: string): BucketItem => ({ key, oid: oidOf(world.b.kId, 3, bytesOfText(key)), size: key.length })

const BROKEN: readonly Broken[] = [
    { name: 'a missing manifest', code: 'missing', brk: (world, t) => { world.native.objects.delete(bodyOf(world, t).manifest.oid); return t } },
    { name: 'an envelope that does not open', code: 'damaged', brk: (world, t) => { world.native.damaged.add(bodyOf(world, t).manifest.oid); return t } },
    {
        name: 'a key this PC cannot hold', code: 'damaged',
        brk: (world, t) => forge(world, t, root => plantBuckets(world, root, 'assets', [pair(world, 'assets/a:b.png')])),
    },
    { name: 'a record too small', code: 'record-full', overrides: { recordLimit: 1 }, brk: (_world, t) => t },
    {
        name: 'a malformed manifest', code: 'damaged',
        brk: (world, t) => forge(world, t, root => { root.manifest = { ...root.manifest, oid: text(plantOwn(world, 2, junk)) } }),
    },
    {
        name: 'a malformed bucket', code: 'damaged',
        brk: (world, t) => forge(world, t, root => { root.assets[assetBucketOf(NAMED_KEY)] = text(plantOwn(world, 6, junk)) }),
    },
    {
        name: 'a malformed leaf', code: 'damaged',
        brk: (world, t, leaves) => forge(world, t, root => {
            const held = world.native.objects.get(root.manifest.oid)
            const frame = held === undefined ? null : decodeFrame(held.plain)
            if (frame === null || frame.status !== 'ok') {
                throw new Error('The manifest of the tip does not parse.')
            }
            const payload = new TextDecoder().decode(frame.payload)
            const renamed = payload.replace(leaves[0], text(plantOwn(world, 1, junk)))
            expect(renamed).not.toBe(payload)
            root.manifest = { ...root.manifest, oid: text(plantOwn(world, 2, encodeUnit(UNIT_TYPE.manifest, JSON.parse(renamed)))) }
        }),
    },
    {
        name: 'an asset whose size is not the bucket entry\'s', code: 'damaged',
        brk: (world, t) => forge(world, t, root => {
            const bytes = bytesOfText('forged asset')
            plantBuckets(world, root, 'assets', [{ key: 'assets/forged', oid: plantOwn(world, 3, bytes), size: bytes.length + 1 }])
        }),
    },
    {
        name: 'an inlay whose size is not the bucket entry\'s', code: 'damaged',
        brk: (world, t) => forge(world, t, root => {
            const plain = encodeInlayPlain({ id: 'forged.png', repr: 'blob', mime: 'image/png', fields: {} }, bytesOfText('forged'))
            plantBuckets(world, root, 'inlays', [{ key: 'forged.png', oid: plantOwn(world, 4, plain), size: plain.length + 1 }])
        }),
    },
    {
        name: 'a side of another kind', code: 'damaged',
        brk: (world, t) => forge(world, t, root => { root.side = { 'side.iris': text(plantOwn(world, 3, junk)) } }),
    },
]

describe('S5-KEEPMINE: a tip that cannot come in asks broken-sync, and Keep mine supersedes it (guard; mutants M88, M89, MS63)', () => {
    test.each(BROKEN)('$name, on an unchanged PC', async ({ code, overrides, brk }) => {
        const { world, t1, t, leaves } = await twoAbove()
        const bad = brk(world, t, leaves)
        const asked = askOfResult(await world.sync(undefined, overrides))
        expect(asked.case).toBe('broken-sync')
        expect(asked.options).toEqual({ use: [], finish: null, mine: true })
        expect(asked.broken).toMatchObject({ snapId: bad, code })
        expect(asked.tips.map(tip => [tip.snapId, tip.broken])).toEqual([[bad, code]])
        expect(asked.dirty).toBe(false)
        expect(world.native.record?.pending ?? null).toBeNull()
        const after = frozen(world)
        // Asked again, the same question comes back and nothing more is written.
        expect(askOfResult(await world.sync(undefined, overrides)).fingerprint).toEqual(asked.fingerprint)
        expect(frozen(world)).toEqual(after)

        const did = didOf(await world.sync(mine(asked), overrides))
        expect(did.action).toBe('pushed')
        const root = rootOf(world.a, mineId(1))
        expect(root.supersedes).toEqual(expect.arrayContaining([bad, t1]))
        expect(tipsIn(world)).toEqual([mineId(1)])
        world.native.roots.delete(bad)
        expect(tipsIn(world)).toEqual([mineId(1)])
    })
})

describe('S5-RECFULL: a pull the record cannot hold writes nothing (guard; mutant MS62)', () => {
    /** A synced PC whose inlay differs from the tip's, so the pull replaces it. */
    async function replacingWorld(): Promise<RunWorld> {
        const world = await syncedWorld()
        await world.pushOnB(async b => {
            await addInlay(b, PULL_INLAY_ID, 'another inlay body')
            await editPreset(b.backend, 'one')
        })
        return world
    }

    /** What the record members of that pull come to, measured from a pull that went through. */
    async function measure(): Promise<number> {
        const world = await replacingWorld()
        const begin = vi.spyOn(world.native, 'pullBegin')
        const add = vi.spyOn(world.native, 'pullAddReplacing')
        expect(didOf(await world.sync()).action).toBe('pulled')
        const pre = begin.mock.calls[0][1].pre as PullPre
        return pullRecordBytes(pre, add.mock.calls.map(call => call[1] as PullReplacing))
    }

    test('the default limit leaves 512 KiB of the 8 MiB cap, and each replacing entry has room for its counter', () => {
        expect(PULL_RECORD_LIMIT).toBe(8 * 1024 * 1024 - 512 * 1024)
        const pre: PullPre = { state: 's', manifestOid: 'm', baseSeq: 1, sides: {}, omitted: [] }
        const entry: PullReplacing = { ref: 'x', kind: 'inlay', preOid: null, targetOid: 't' }
        const added = pullRecordBytes(pre, [entry]) - pullRecordBytes(pre, [])
        expect(added).toBeGreaterThanOrEqual(JSON.stringify({ ...entry, failed: 0xffffffff }).length)
    })

    test('just under: it pulls, and with every item failing once after the landing the counted record still reads', async () => {
        const limit = await measure()
        const world = await replacingWorld()
        world.hooks.failKey = key => key.startsWith('inlays/')
        expect(stopOfResult(await world.sync(undefined, { recordLimit: limit + 1 })).code).toBe('replace-failed')
        clearLandedPageForTests()
        await world.recover()
        const pending = world.native.record?.pending
        expect(pending?.replacing?.map(entry => entry.failed)).toEqual([1])
        // What the record now holds, the counter included, is within what the limit was judged on: the reserve covered it.
        const entries = (pending?.replacing ?? []) as unknown as PullReplacing[]
        const bytes = (value: object): number => new TextEncoder().encode(JSON.stringify(value)).length
        expect(entries.reduce((total, entry) => total + bytes(entry), bytes(pending?.pre as PullPre))).toBeLessThan(limit)
    })

    test('over: no record write, a broken-sync question with the count, and Keep mine publishes', async () => {
        const limit = await measure()
        const world = await replacingWorld()
        const begin = vi.spyOn(world.native, 'pullBegin')
        const asked = askOfResult(await world.sync(undefined, { recordLimit: limit }))
        expect(begin).not.toHaveBeenCalled()
        expect(asked.case).toBe('broken-sync')
        expect(asked.broken).toMatchObject({ code: 'record-full', count: 1 })
        expect(didOf(await world.sync(mine(asked), { recordLimit: limit })).action).toBe('pushed')
        expect(tipsIn(world)).toEqual([mineId(1)])
    })
})

describe('S5-EXPECT: an edit saved between the classification and the pull\'s own build stops the pull (guard; mutant MS21)', () => {
    test('stop saved, nothing written, the edit kept', async () => {
        const world = await syncedWorld()
        await world.advanceB('one')
        const before = frozen(world)
        const begin = vi.spyOn(world.native, 'pullBegin')
        // The pull's first read of the commit key is its decision read; the edit is in place before the build after it.
        const backend = hookedBackend(world, pullStarted(world), () => editPreset(world.a.backend, 'typed meanwhile'))
        expect(stopOfResult(await world.sync(undefined, { backend })).code).toBe('saved')
        expect(begin).not.toHaveBeenCalled()
        expect(frozen(world)).toEqual(before)
        expect(askOfResult(await world.sync()).case).toBe('diverged')
    })

    test('an answered pull names the state of its question', async () => {
        const world = await syncedWorld()
        await world.advanceB('one')
        await editPreset(world.a.backend, 'mine')
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('diverged')
        const backend = hookedBackend(world, pullStarted(world), () => editPreset(world.a.backend, 'typed meanwhile'))
        const answer: SyncAnswer = { act: 'use', snapId: asked.tips[0].snapId, fingerprint: asked.fingerprint }
        expect(stopOfResult(await world.sync(answer, { backend })).code).toBe('saved')
        expect(askOfResult(await world.sync(answer)).fingerprint.state).not.toBe(asked.fingerprint.state)
    })
})

describe('S5-OVER-ONCE: a begin over a pending passes `over` only once (guard; mutant MS20)', () => {
    test('a Mine over a damaged record, with one leaf failing to seal', async () => {
        const world = await syncedWorld()
        world.native.recordDamaged = true
        await editPreset(world.a.backend, 'mine')
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('join')
        expect(asked.warnings.recordDamaged).toBe(true)
        const begin = vi.spyOn(world.native, 'pushBegin')
        mismatchFirstLeaf(world)
        expect(didOf(await world.sync(mine(asked))).action).toBe('pushed')
        expect(begin.mock.calls.map(call => call[3])).toEqual(['damaged', undefined])
    })

    test('a Mine over a pull pending, with one leaf failing to seal', async () => {
        const world = await syncedWorld()
        const t = await world.advanceB('one')
        await editPreset(world.a.backend, 'mine')
        world.native.crashAt('after:pullBegin')
        await expect(world.pull()).rejects.toBeInstanceOf(CrashError)
        world.native.restart()
        const pendingSnap = world.native.record?.pending?.snapId as string
        const begin = vi.spyOn(world.native, 'pushBegin')
        mismatchFirstLeaf(world)
        const outcome = await withSyncSession(world.native, world.native, PUSH_PASSWORD, async session => {
            const read = await readBase(session.native, session.token)
            if (read.kind !== 'ok' || read.record.base === null) {
                throw new Error('The record has no base.')
            }
            const view = await readView({ native: session.native, token: session.token, folderId: session.folderId, verifyFailed: read.record.verifyFailed })
            const decoded = decodeSyncTable(read.tableBytes)
            const table = decoded.status === 'ok' ? decoded.table : null
            const run = runOf(session, world.deps)
            const build = await buildLocal(run, table, new Set(), NO_HELD)
            const plan: PublishPlan = {
                kind: 'choice', mark: (await storeMarkOf(world.a.backend)).mark, parent: read.record.base.snapId, supersedes: [t],
                over: { kind: 'pull', snapId: pendingSnap, phase: 'pending' },
                choice: { kind: 'mine', kept: read.record.base.snapId, snapId: snapIdOf(7), supersedes: [t], tipsAtChoice: [t], noted: [] },
            }
            return await publishAs(run, { session, deps: world.deps, view, record: read.record, base: read.record.base, build }, plan, table)
        }, { kdf: cheapKdf })
        expect(outcome.kind === 'ok' ? outcome.value.kind : outcome.kind).toBe('published')
        expect(begin.mock.calls.map(call => call[3])).toEqual([{ kind: 'pull', snapId: pendingSnap, phase: 'pending' }, undefined])
        const choices = begin.mock.calls.map(call => call[2] as { snapId: string, supersedes: string[] })
        expect(choices.map(choice => choice.supersedes)).toEqual([[t], [t]])
        expect(choices[0].snapId).not.toBe(choices[1].snapId)
        expect(world.native.roots.has(choices[1].snapId)).toBe(true)
    })
})

describe('S5-MAP: each status has its own arm (guard; mutant MS24)', () => {
    test('a record that cannot be read at all: newer closes with discard, io stops', async () => {
        const world = await syncedWorld()
        world.native.recordNewer = true
        expect(stopOfResult(await world.sync()).code).toBe('newer')
        expect(world.native.closes.at(-1)).toEqual({ discard: true })
        world.native.recordNewer = false
        vi.spyOn(world.native, 'baseRead').mockRejectedValueOnce(new (await import('../syncNative')).SyncNativeError('io'))
        expect(stopOfResult(await world.sync()).code).toBe('io')
    })

    test('a newer view stops newer with discard', async () => {
        const world = await syncedWorld()
        world.native.newerIndex = true
        expect(stopOfResult(await world.sync()).code).toBe('newer')
        expect(world.native.closes.at(-1)).toEqual({ discard: true })
    })

    test('damaged roots are never tips: with no base they are a join with no tips, named as unreadable', async () => {
        const world = await runWorld()
        for (const root of [...world.native.roots.values()]) {
            world.native.roots.set(root.snapId, { ...root, state: 'damaged' })
        }
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('join')
        expect(asked.tips).toEqual([])
        expect(asked.unreadable.map(root => root.snapId)).toEqual([world.snapId])
    })

    test.each([['absent', { bytes: null }], ['damaged', { bytes: Uint8Array.of(1, 2, 3) }]] as const)('a commit key that is %s stops store-damaged', async (_name, read) => {
        const world = await syncedWorld()
        const backend = new Proxy(world.a.deps.backend, {
            get(target, key) {
                if (key === 'readCommit') {
                    return async () => read
                }
                const value: unknown = Reflect.get(target, key, target)
                return typeof value === 'function' ? value.bind(target) : value
            },
        })
        expect(stopOfResult(await world.sync(undefined, { backend })).code).toBe('store-damaged')
    })

    test.each(['missing', 'damaged'] as const)('a %s base table warns: a change asks publish instead of pushing', async state => {
        const world = await syncedWorld()
        const gen = world.native.record?.base?.tableGen as number
        if (state === 'missing') {
            world.native.tables.delete(gen)
        } else {
            world.native.rottedTables.add(gen)
        }
        await editPreset(world.a.backend, 'mine')
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('publish')
        expect(asked.warnings.table).toBe(true)
    })

    test('a table of a newer format stops newer with discard', async () => {
        const world = await syncedWorld()
        const real = world.native.baseRead.bind(world.native)
        vi.spyOn(world.native, 'baseRead').mockImplementation(async token => {
            const reply = await real(token)
            const table = reply.table.slice()
            table[4] = 2
            return { ...reply, table }
        })
        expect(stopOfResult(await world.sync()).code).toBe('newer')
        expect(world.native.closes.at(-1)).toEqual({ discard: true })
    })

    test('a pull that stops newer closes with discard and asks nothing', async () => {
        const world = await syncedWorld()
        const t = await world.advanceB('one')
        // A manifest of a later frame format under a root of this version: only the pull's own walk can tell.
        forge(world, t, root => {
            const later = oracleFrame(UNIT_TYPE.manifest, '{}', { fmt: FRAME_FMT + 1 })
            root.manifest = { ...root.manifest, oid: text(plantOwn(world, 2, later)) }
        })
        const read = vi.spyOn(world.native, 'readObjects')
        expect(stopOfResult(await world.sync()).code).toBe('newer')
        expect(read).toHaveBeenCalled()
        expect(world.native.closes.at(-1)).toEqual({ discard: true })
    })

    test.each(['own changes', 'no base', 'an answered question'] as const)('a root with a feature name this build does not know stops newer over %s: no question, nothing written', async over => {
        const world = over === 'no base' ? await runWorld() : await syncedWorld()
        let answer: SyncAnswer | undefined
        let tip = world.snapId
        if (over !== 'no base') {
            await editPreset(world.a.backend, 'mine')
        }
        if (over === 'an answered question') {
            tip = await world.advanceB('one')
            answer = mine(askOfResult(await world.sync()))
        }
        forge(world, tip, root => { root.manifest = { ...root.manifest, req: [...root.manifest.req, 'a-later-feature'] } })
        const before = frozen(world)
        expect(stopOfResult(await world.sync(answer)).code).toBe('newer')
        expect(frozen(world)).toEqual(before)
        expect(world.native.closes.at(-1)).toEqual({ discard: true })
    })

    test('a store that needs every feature this build knows pushes a root this build reads (guard)', async () => {
        const world = await emptyFolderWorld()
        await restoreManifest(world, { ...await manifestBodyOf(world), req: [...KNOWN_REQ].sort() })
        expect(didOf(await world.sync()).action).toBe('pushed')
        expect(rootOf(world.a, mineId(1)).manifest.req).toEqual([...KNOWN_REQ].sort())
        await editPreset(world.a.backend, 'mine')
        expect(didOf(await world.sync()).action).toBe('pushed')
        expect(tipsIn(world)).toEqual([mineId(2)])
    })

    test('a pull that stops io stays a stop, never a question', async () => {
        const world = await syncedWorld()
        await world.pushOnB(async b => {
            await addInlay(b, PULL_INLAY_ID, 'another inlay body')
            await editPreset(b.backend, 'one')
        })
        const real = world.native.stageObjects.bind(world.native)
        vi.spyOn(world.native, 'stageObjects').mockImplementation(async (token, snapId, oids) => {
            world.native.failAt('stageObjects', 'io')
            return await real(token, snapId, oids)
        })
        expect(stopOfResult(await world.sync()).code).toBe('io')
    })

    test.each(['needs-choice', 'pull-pending'] as const)('a pull that answers %s is internal', async code => {
        const world = await syncedWorld()
        await world.advanceB('one')
        const { SyncNativeError } = await import('../syncNative')
        vi.spyOn(world.native, 'pullBegin').mockRejectedValue(new SyncNativeError(code))
        expect(stopOfResult(await world.sync()).code).toBe('internal')
    })

    test.each(['not-fast-forward', 'needs-choice'] as const)('a push that answers %s is internal', async code => {
        const world = await syncedWorld()
        await editPreset(world.a.backend, 'mine')
        const { SyncNativeError } = await import('../syncNative')
        vi.spyOn(world.native, 'pushBegin').mockRejectedValue(new SyncNativeError(code))
        expect(stopOfResult(await world.sync()).code).toBe('internal')
    })

    test.each([
        'saved', 'changed', 'busy', 'moved', 'unstable', 'guard-declined', 'refused', 'io', 'store-damaged', 'unconfirmed',
        'flush-failed', 'replace-failed', 'internal', 'session-gone', 'order', 'restart', 'base-damaged',
    ] as const)('a pull that answers %s stops with that code, never a question', async code => {
        const world = await syncedWorld()
        await world.advanceB('one')
        const { SyncNativeError } = await import('../syncNative')
        vi.spyOn(world.native, 'pullBegin').mockRejectedValue(new SyncNativeError(code))
        expect(stopOfResult(await world.sync()).code).toBe(code)
        expect(world.native.closes.at(-1)).toEqual({ discard: false })
    })

    test.each([
        'busy', 'session-gone', 'order', 'store-damaged', 'unstable', 'moved', 'base-damaged', 'verify-failed', 'io', 'internal', 'restart',
    ] as const)('a push that answers %s stops with that code', async code => {
        const world = await syncedWorld()
        await editPreset(world.a.backend, 'mine')
        const { SyncNativeError } = await import('../syncNative')
        vi.spyOn(world.native, 'pushBegin').mockRejectedValue(new SyncNativeError(code))
        expect(stopOfResult(await world.sync()).code).toBe(code)
        expect(world.native.closes.at(-1)).toEqual({ discard: false })
    })

    test('a push that answers pull-pending is internal, and one that answers newer closes with discard', async () => {
        const world = await syncedWorld()
        await editPreset(world.a.backend, 'mine')
        const { SyncNativeError } = await import('../syncNative')
        const begin = vi.spyOn(world.native, 'pushBegin').mockRejectedValueOnce(new SyncNativeError('pull-pending'))
        expect(stopOfResult(await world.sync()).code).toBe('internal')
        begin.mockRejectedValueOnce(new SyncNativeError('newer'))
        expect(stopOfResult(await world.sync()).code).toBe('newer')
        expect(world.native.closes.at(-1)).toEqual({ discard: true })
    })

    test('a commit key of a newer version stops newer with discard', async () => {
        const world = await syncedWorld()
        const { newerTypeFrame } = await import('src/ts/storage/tests/store2/rtbFixtures')
        const read = await world.a.deps.backend.readCommit()
        if (read.bytes === null) {
            throw new Error('The store has no commit key.')
        }
        const newer = newerTypeFrame(read.bytes)
        const backend = new Proxy(world.a.deps.backend, {
            get(target, key) {
                if (key === 'readCommit') {
                    return async () => ({ ...read, bytes: newer })
                }
                const value: unknown = Reflect.get(target, key, target)
                return typeof value === 'function' ? value.bind(target) : value
            },
        })
        expect(stopOfResult(await world.sync(undefined, { backend })).code).toBe('newer')
        expect(world.native.closes.at(-1)).toEqual({ discard: true })
    })

    test('a failed verify stops verify-failed and leaves the answer recorded', async () => {
        const world = await syncedWorld()
        world.native.recordDamaged = true
        const asked = askOfResult(await world.sync())
        world.native.failVerify.add(mineId(1))
        expect(stopOfResult(await world.sync(mine(asked))).code).toBe('verify-failed')
        expect(world.native.record?.pending?.choice).not.toBeNull()
    })

    test('a declined low-space question on a push records nothing', async () => {
        const world = await syncedWorld()
        await editPreset(world.a.backend, 'mine')
        const begin = vi.spyOn(world.native, 'pushBegin')
        world.native.freeBytes = { appDir: null, stage: null, folder: 0 }
        const asks: number[][] = []
        const before = frozen(world)
        const result = await world.sync(undefined, { onLowSpace: async (planned, free) => { asks.push([planned, free]); return 'cancel' } })
        expect(result).toEqual({ kind: 'declined' })
        expect(asks).toEqual([[expect.any(Number), 0]])
        expect(asks[0][0]).toBeGreaterThan(0)
        expect(begin).not.toHaveBeenCalled()
        expect(frozen(world)).toEqual(before)
    })

    test('low space is the folder\'s: full app volumes ask nothing of a push, and an unknown folder asks nothing (mutant G-T4)', async () => {
        for (const free of [{ appDir: 0, stage: 0, folder: null }, { appDir: 0, stage: 0, folder: Number.MAX_SAFE_INTEGER }]) {
            const world = await syncedWorld()
            await editPreset(world.a.backend, 'mine')
            world.native.freeBytes = free
            const asks: number[] = []
            const result = await world.sync(undefined, { onLowSpace: async (_planned, bytes) => { asks.push(bytes); return 'cancel' } })
            expect(didOf(result).action).toBe('pushed')
            expect(asks).toEqual([])
        }
    })

    test('Continue at the low-space question publishes', async () => {
        const world = await syncedWorld()
        await editPreset(world.a.backend, 'mine')
        world.native.freeBytes = { appDir: null, stage: null, folder: 0 }
        let asks = 0
        const result = await world.sync(undefined, { onLowSpace: async () => { asks++; return 'continue' } })
        expect(didOf(result).action).toBe('pushed')
        expect(asks).toBe(1)
    })

    test('a declined low-space question on a pull records nothing and discards', async () => {
        const world = await syncedWorld()
        await world.pushOnB(async b => {
            await addInlay(b, PULL_INLAY_ID, 'another inlay body')
            await editPreset(b.backend, 'one')
        })
        world.native.freeBytes = { appDir: 0, stage: null, folder: null }
        const begin = vi.spyOn(world.native, 'pullBegin')
        expect(await world.sync(undefined, { onLowSpace: async () => 'cancel' })).toEqual({ kind: 'declined' })
        expect(begin).not.toHaveBeenCalled()
        expect(world.native.closes.at(-1)).toEqual({ discard: true })
    })

    test('the store replaced after the build and before the begin: moved, no begin', async () => {
        const world = await syncedWorld()
        await editPreset(world.a.backend, 'mine')
        const begin = vi.spyOn(world.native, 'pushBegin')
        // The first read of the commit key is the mark the run is judged on; the restore lands right after it.
        let reads = 0
        const backend = hookedBackend(world, () => ++reads === 2, () => peerCommit(world))
        expect(stopOfResult(await world.sync(undefined, { backend })).code).toBe('moved')
        expect(begin).not.toHaveBeenCalled()
    })

    test('a page that holds a landed pull restarts, before any flush or session', async () => {
        const world = await syncedWorld()
        markLandedPageForTests()
        const flushes = world.a.flushes
        world.native.log.length = 0
        expect(stopOfResult(await world.sync()).code).toBe('restart')
        expect(world.a.flushes).toBe(flushes)
        expect(world.native.log).toEqual([])
    })
})

describe('S5-MAP: a commit key that goes bad between the build and the begin stops the push (guard; mutant MS24)', () => {
    test.each([['absent', { bytes: null }], ['damaged', { bytes: Uint8Array.of(1, 2, 3) }]] as const)('%s at the comparison before the begin: store-damaged, no begin', async (_name, read) => {
        const world = await syncedWorld()
        await editPreset(world.a.backend, 'mine')
        const begin = vi.spyOn(world.native, 'pushBegin')
        // The presence check is the last native call before the mark comparison, so the next read of the commit key is that comparison.
        let compared = false
        world.native.onCall = name => { compared ||= name === 'need' }
        const backend = new Proxy(world.a.deps.backend, {
            get(target, key) {
                if (key === 'readCommit') {
                    return async () => compared ? read : await target.readCommit()
                }
                const value: unknown = Reflect.get(target, key, target)
                return typeof value === 'function' ? value.bind(target) : value
            },
        })
        expect(stopOfResult(await world.sync(undefined, { backend })).code).toBe('store-damaged')
        expect(begin).not.toHaveBeenCalled()
    })
})

describe('S5-SETUP2: a folder set up twice stops with nothing written (guard; mutant MS40)', () => {
    test('one marker copy: set-up-twice, no view or record write', async () => {
        const world = await runWorld()
        world.native.markerCopies = 1
        world.native.log.length = 0
        expect(stopOfResult(await world.sync())).toMatchObject({ code: 'set-up-twice', count: 1 })
        expect(world.native.record).toBeNull()
        expect(world.native.closes.at(-1)).toEqual({ discard: true })
        expect(world.native.log).not.toContain('recover')
        expect(world.native.log).not.toContain('pushBegin')
    })
})

describe('S5-REPAIR: a publish after an incomplete folder uploads the missing objects (guard)', () => {
    test('an asset object gone from the folder is sealed again by the push', async () => {
        const world = await syncedWorld()
        const bytes = world.native.assets.get(NAMED_KEY) as Uint8Array
        const oid = [...world.native.objects].find(([, held]) => held.kind === 3 && Buffer.from(held.plain).equals(Buffer.from(bytes)))?.[0] as string
        world.native.objects.delete(oid)
        await editPreset(world.a.backend, 'mine')
        expect(didOf(await world.sync()).action).toBe('pushed')
        expect(world.native.objects.has(oid)).toBe(true)
    })
})

describe('S5-OWNTIP: this PC\'s own last root is repaired before a tip above it is pulled (guard)', () => {
    test('the manifest of the base root, gone from the folder, is put back before the pull begins', async () => {
        const world = await syncedWorld()
        await world.advanceB('one')
        const oid = bodyOf(world, world.snapId).manifest.oid
        world.native.objects.delete(oid)
        world.native.log.length = 0
        const did = didOf(await world.sync())
        expect(did.action).toBe('pulled')
        expect(did.repair?.repaired).toBeGreaterThan(0)
        expect(world.native.objects.has(oid)).toBe(true)
        expect(world.native.log.indexOf('repairEnd')).toBeGreaterThan(-1)
        expect(world.native.log.indexOf('repairEnd')).toBeLessThan(world.native.log.indexOf('pullBegin'))
    })
})

describe('S5-PUBLISH-SAME: Keep mine publishes a root although nothing changed here (guard; mutant MS19)', () => {
    test('rollback', async () => {
        const world = await syncedWorld()
        const t1 = await world.advanceB('one')
        expect(didOf(await world.sync()).action).toBe('pulled')
        clearLandedPageForTests()
        world.native.roots.delete(t1)
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('rollback')
        expect(asked.dirty).toBe(false)
        expect(didOf(await world.sync(mine(asked))).action).toBe('pushed')
        expect(world.native.roots.has(mineId(1))).toBe(true)
        expect(tipsIn(world)).toEqual([mineId(1)])
    })

    test('own last sync unreadable', async () => {
        const world = await syncedWorld()
        const root = world.native.roots.get(world.snapId)
        world.native.roots.set(world.snapId, { snapId: world.snapId, plain: root?.plain ?? null, state: 'damaged' })
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('own-unreadable')
        expect(didOf(await world.sync(mine(asked))).action).toBe('pushed')
        expect(tipsIn(world)).toEqual([mineId(1)])
    })
})

describe('S5-LIN256: a root names at most 256 ancestors (compat)', () => {
    test('300 recorded ancestors: 256 kept, the two id lists under 16 KiB', async () => {
        const world = await syncedWorld()
        const ancestors = Array.from({ length: 300 }, (_, i) => `${'b'.repeat(23)}${String(i).padStart(3, '0')}`)
        expect(ancestors.every(isId26)).toBe(true)
        const base = world.native.record?.base
        if (base === null || base === undefined) {
            throw new Error('The record has no base.')
        }
        base.lineage = ancestors
        await editPreset(world.a.backend, 'mine')
        expect(didOf(await world.sync()).action).toBe('pushed')
        const root = rootOf(world.a, mineId(1))
        expect(root.lineage).toHaveLength(256)
        expect(root.lineage.slice(0, 2)).toEqual([world.snapId, ancestors[0]])
        // The two id lists are the part of a root that grows with history.
        expect(JSON.stringify([root.lineage, root.supersedes]).length).toBeLessThan(16 * 1024)
    })
})

describe('S5-MAP: a folder that cannot be opened ends the run itself (guard)', () => {
    test.each([
        ['not-bound', 'slotsList'], ['marker-not-ok', 'sessionOpen'],
    ] as const)('%s from %s is the stop of the run', async (code, command) => {
        const world = await syncedWorld()
        await editPreset(world.a.backend, 'mine')
        const refused = vi.spyOn(world.native, command).mockRejectedValue(new SyncNativeError(code))
        expect(await world.sync()).toMatchObject({ kind: 'stopped', stop: { code } })
        expect(refused).toHaveBeenCalled()
    })
})
