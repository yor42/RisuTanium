// @vitest-environment node
/**
 * The deleting pass of the asset sweep (`store2/sweep/run.ts`): the two-pass age rule, the keep-set members, the refusals and
 * stops, the per-delete checks, the deletion hold and the freshness probe of a Tauri page. The Node page's pass has its own file (`sweepRunNode.test.ts`).
 *
 * Stand-ins: the closure is real frames in the memory backend read through the production reader; the page store is a memory
 * byte store; the page's live facts (resident names, written names, other tabs, stop conditions) are functions of the test.
 * Nothing here says anything about a real store, a real library or a real browser. The Tauri native gate has its own file
 * (`sweepRunTauriGate.test.ts`).
 *
 * The pass does not exist on the base, so an import failure there proves nothing: every test is a guard that a named mutant
 * of the rule it pins turns red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { createYieldBudget, type YieldBudget } from 'src/ts/storage/saveYield'
import { AssetDeleteHoldOverlapError, assetDeletionSettled, holdAssetDeletion, isAssetDeletionHeld, resetAssetDeleteHoldForTests } from 'src/ts/storage/assetDeleteHold'
import type { AppStoreKind } from 'src/ts/storage/store/appStore'
import { createMemoryBackend, type MemoryBackend } from 'src/ts/storage/store2/backend'
import { openDeleterGate, type GateResult } from 'src/ts/storage/store2/boot'
import {
    encodeUnit, refOfFrame, SWEEP_KEY, UNIT_TYPE,
    type ListRef, type Manifest, type ModuleEntry, type Ref, type ShardEntry, type UnitType,
} from 'src/ts/storage/store2/format'
import {
    SWEEP_MIN_AGE_MS, peersAllow, readSweepRecord, runAssetSweep,
    type AssetSweepEnv, type AssetSweepResult, type AssetSweepSession,
} from 'src/ts/storage/store2/sweep'
import { createBackendClosureReader } from 'src/ts/storage/store2/sweep/backendReader'
import { buildClosureAssetKeepSet } from 'src/ts/storage/store2/sweep/keepSet'
import { SCAN_CHUNK } from 'src/ts/storage/store2/sweep/params'
import { assetListOf, commitKeyOf, inlayListOf, manifestKey, unitTail } from './sweepFixtures'

const NOW = 1_900_000_000_000
const DAY = SWEEP_MIN_AGE_MS
const REFERENCED = ['cfg.png', 'cur.png', 'ret.png', 'pin.png'] as const

interface World {
    backend: MemoryBackend
    store: MemoryByteStore
    kind: AppStoreKind
    now: number
    nextUnit: number
    idleReason: string | null
    written: Set<string>
    resident: Set<string>
    released: string[][]
    openGate: (deleter: Parameters<AssetSweepSession['openGate']>[0]) => Promise<GateResult>
    env: AssetSweepEnv
}

function newWorld(kind: AppStoreKind = 'tauri', over: Partial<AssetSweepEnv> = {}): World {
    const backend = createMemoryBackend()
    const store = createMemoryByteStore()
    const world: World = {
        backend, store, kind, now: NOW, nextUnit: 1, idleReason: null,
        written: new Set(), resident: new Set(), released: [],
        openGate: deleter => openDeleterGate(backend, deleter, { idleReason: world.idleReason }),
        env: null as never,
    }
    const session: AssetSweepSession = {
        kind,
        backend,
        get idleReason() { return world.idleReason },
        openGate: deleter => world.openGate(deleter),
    }
    world.env = {
        session,
        store,
        now: () => world.now,
        residentRefs: () => world.resident,
        writtenCount: () => world.written.size,
        writtenThisPage: () => world.written,
        peers: async () => 'alone',
        shouldStop: () => false,
        release: keys => { world.released.push([...keys]) },
        hold: remove => holdAssetDeletion(remove),
        ...over,
    }
    return world
}

async function storeUnit(world: World, type: UnitType, body: object): Promise<{ key: string, ref: Ref }> {
    const key = `store2/${unitTail(world.nextUnit++)}`
    const bytes = encodeUnit(type, body)
    await world.backend.putUnit(key, bytes)
    return { key, ref: refOfFrame(key, bytes) }
}

async function storeList(world: World, type: typeof UNIT_TYPE.assetList | typeof UNIT_TYPE.inlayList, list: { v: number }): Promise<{ key: string, ref: ListRef }> {
    const { key, ref } = await storeUnit(world, type, list)
    return { key, ref: [ref[0], ref[1], ref[2], list.v] }
}

interface ManifestSpec {
    config?: string[]
    characters?: { u: string, assets?: string[] }[]
}

/** Stores a manifest of the producer's shape under `manifestKey(n)`; its asset lists are real frames. */
async function addManifest(world: World, spec: ManifestSpec, n: number): Promise<{ key: string, configAl: string, characterAl: string[] }> {
    const characterAl: string[] = []
    const characters: ShardEntry[] = []
    for (const c of spec.characters ?? []) {
        const al = await storeList(world, UNIT_TYPE.assetList, assetListOf(c.assets ?? []))
        characterAl.push(al.key)
        characters.push({
            u: c.u, type: 'character', name: c.u, chaId: c.u, creatorNotes: '', chatPage: 0, firstMsgIndex: 0,
            core: [unitTail(0), 10, 1], lore: null, scripts: null, al: al.ref, il: null, dsp: false, chats: [],
        })
    }
    const shard = await storeUnit(world, UNIT_TYPE.shard, { v: 1, entries: characters })
    const modules: ModuleEntry[] = []
    const index = await storeUnit(world, UNIT_TYPE.moduleIndex, { v: 1, entries: modules })
    const configAl = await storeList(world, UNIT_TYPE.assetList, assetListOf(spec.config ?? []))
    const configIl = await storeList(world, UNIT_TYPE.inlayList, inlayListOf({}))
    const dummy: Ref = [unitTail(0), 10, 1]
    const manifest: Manifest = {
        fmt: 1, req: [], seq: n, createdAt: 0, shardCount: 1, shards: [shard.ref],
        fixed: {
            config: dummy, configAl: configAl.ref, il: configIl.ref, statics: dummy, order: dummy, loadouts: dummy,
            moduleIndex: index.ref, presets: [], plugins: [], pluginStorage: { buckets: 0, refs: [] },
            legacyKeep: null,
        },
    }
    const key = manifestKey(n)
    await world.backend.putUnit(key, encodeUnit(UNIT_TYPE.manifest, manifest))
    return { key, configAl: configAl.key, characterAl }
}

async function plantCommit(world: World, over: Parameters<typeof commitKeyOf>[0]): Promise<void> {
    await world.backend.casCommit((await world.backend.readCommit()).token, encodeUnit(UNIT_TYPE.commit, commitKeyOf(over)))
}

function putAssets(world: World, names: readonly string[]): void {
    for (const name of names) {
        world.store.files.set(`assets/${name}`, new Uint8Array([1]))
    }
}

function has(world: World, name: string): boolean {
    return world.store.files.has(`assets/${name}`)
}

function orphanNames(count: number): string[] {
    return Array.from({ length: count }, (_, i) => `o${String(i).padStart(3, '0')}.png`)
}

/** Current, retained and pinned manifests each refer to one asset, the config to another; `orphans` are stored and referred to by nothing. */
async function libraryWorld(orphans: readonly string[], kind: AppStoreKind = 'tauri', over: Partial<AssetSweepEnv> = {}): Promise<World> {
    const world = newWorld(kind, over)
    const current = await addManifest(world, { config: ['cfg.png'], characters: [{ u: 'a'.repeat(26), assets: ['cur.png'] }] }, 1)
    const retained = await addManifest(world, { characters: [{ u: 'b'.repeat(26), assets: ['ret.png'] }] }, 2)
    const pinned = await addManifest(world, { characters: [{ u: 'c'.repeat(26), assets: ['pin.png'] }] }, 3)
    await plantCommit(world, {
        current: current.key,
        retained: [{ key: retained.key, at: 0 }],
        pins: [{ key: pinned.key, reason: 'test' }],
    })
    putAssets(world, [...REFERENCED, ...orphans])
    return world
}

let moves = 0

/** A commit by another writer: a new current manifest that also refers to `protect`, the earlier manifests kept as retained and pinned. */
async function moveCommit(world: World, protect: readonly string[] = []): Promise<void> {
    moves++
    const next = await addManifest(world, { config: ['cfg.png', ...protect] }, 100 + moves)
    await plantCommit(world, {
        current: next.key,
        retained: [{ key: manifestKey(1), at: 0 }, { key: manifestKey(2), at: 0 }],
        pins: [{ key: manifestKey(3), reason: 'test' }],
        seq: 10 + moves,
    })
}

function done(result: AssetSweepResult) {
    if (result.status !== 'done') {
        throw new Error(`The pass ended ${JSON.stringify(result)}.`)
    }
    return result
}

/** Records the orphans (first pass), then moves the clock past the minimum age and clears the store's write log. */
async function recordThenAge(world: World): Promise<void> {
    expect(done(await runAssetSweep(world.env)).phase).toBe('recorded')
    world.now += DAY + 1000
    world.store.writes.length = 0
    world.store.deletes.length = 0
}

beforeEach(() => {
    resetAssetDeleteHoldForTests()
})

afterEach(() => {
    resetAssetDeleteHoldForTests()
})

describe('the two-pass age rule', () => {
    test('C1: the first pass records the orphan and deletes nothing, the pass 24 hours later deletes it and keeps every referenced asset', async () => {
        const world = await libraryWorld(['orphan.png'])

        const first = done(await runAssetSweep(world.env))

        expect(first).toMatchObject({ phase: 'recorded', deleted: 0, recorded: true, candidates: 1 })
        expect(has(world, 'orphan.png')).toBe(true)
        expect(world.store.deletes).toEqual([])
        expect(await readSweepRecord(world.store)).toMatchObject({ status: 'ok', value: { at: NOW, items: [['orphan.png', null]] } })

        world.now += DAY + 1000
        const second = done(await runAssetSweep(world.env))

        expect(second).toMatchObject({ phase: 'swept', deleted: 1, failed: 0, keptLive: 0, recorded: true })
        expect(has(world, 'orphan.png')).toBe(false)
        for (const name of REFERENCED) {
            expect(has(world, name)).toBe(true)
        }
    })

    // Compatibility guard (passes before and after the interrupted-restore marker, MC-350): the exact marker key under
    // `derived/` is not an asset, so neither pass of the asset sweep lists or deletes it.
    test('C1m: the marker key survives the recording pass and the sweeping pass that deletes the orphan', async () => {
        const world = await libraryWorld(['orphan.png'])
        const marker = 'derived/restore-interrupted/restore.flag'
        world.store.files.set(marker, new Uint8Array([1]))

        done(await runAssetSweep(world.env))
        world.now += DAY + 1000
        const second = done(await runAssetSweep(world.env))

        expect(second).toMatchObject({ phase: 'swept', deleted: 1 })
        expect(has(world, 'orphan.png')).toBe(false)
        expect(world.store.files.has(marker)).toBe(true)
        expect(world.store.deletes).not.toContain(marker)
    })
    test('C2: assets only a retained or a pinned manifest names are kept, and the swept pass rewrites the record with the assets first seen now', async () => {
        const world = await libraryWorld(['orphan.png'])
        await recordThenAge(world)
        putAssets(world, ['fresh.png'])

        const second = done(await runAssetSweep(world.env))

        expect(second).toMatchObject({ phase: 'swept', deleted: 1, recorded: true })
        expect(has(world, 'ret.png') && has(world, 'pin.png')).toBe(true)
        expect(has(world, 'fresh.png')).toBe(true)
        expect(await readSweepRecord(world.store)).toMatchObject({ status: 'ok', value: { at: world.now, items: [['fresh.png', null]] } })
    })

    test('C3: a pass inside the minimum age writes nothing and deletes nothing', async () => {
        const world = await libraryWorld(['orphan.png'])
        await recordThenAge(world)
        world.now = NOW + DAY - 60_000
        const before = await world.store.read(SWEEP_KEY)

        const second = done(await runAssetSweep(world.env))

        expect(second).toMatchObject({ phase: 'young', deleted: 0, recorded: false })
        expect(world.store.writes).toEqual([])
        expect(world.store.deletes).toEqual([])
        expect(has(world, 'orphan.png')).toBe(true)
        expect((await world.store.read(SWEEP_KEY)).bytes).toEqual(before.bytes)
    })

    test('C13: a record dated more than ten minutes ahead is recorded again, one within ten minutes is young', async () => {
        const world = await libraryWorld(['orphan.png'])
        const plant = (at: number) => world.store.files.set(SWEEP_KEY, encodeUnit(UNIT_TYPE.sweepRecord, { v: 1, at, items: [['orphan.png', null]] }))

        plant(NOW + 11 * 60_000)
        const far = done(await runAssetSweep(world.env))
        expect(far).toMatchObject({ phase: 'recorded', deleted: 0, recorded: true })
        expect(await readSweepRecord(world.store)).toMatchObject({ value: { at: NOW } })

        world.store.writes.length = 0
        plant(NOW + 5 * 60_000)
        const near = done(await runAssetSweep(world.env))
        expect(near).toMatchObject({ phase: 'young', recorded: false })
        expect(world.store.writes).toEqual([])
        expect(has(world, 'orphan.png')).toBe(true)
    })
})

describe('what ends the pass before any delete', () => {
    test('C4: an incomplete keep-set deletes nothing and leaves the record as it was', async () => {
        const world = await libraryWorld(['orphan.png'])
        await recordThenAge(world)
        const before = await world.store.read(SWEEP_KEY)
        const next = await addManifest(world, { config: ['x.png'] }, 50)
        await plantCommit(world, { current: next.key })
        world.backend.poke(next.configAl, null)

        const result = await runAssetSweep(world.env)

        expect(result).toEqual({ status: 'refused', reason: 'keep-incomplete' })
        expect(world.store.deletes).toEqual([])
        expect(world.store.writes).toEqual([])
        expect((await world.store.read(SWEEP_KEY)).bytes).toEqual(before.bytes)
        expect(has(world, 'orphan.png')).toBe(true)
    })

    test.each([
        ['an idle session', 'idle', (world: World) => { world.idleReason = 'The commit key could not be flushed.' }],
        ['a fence', 'fenced', async (world: World) => {
            await world.backend.casFence((await world.backend.readFence()).token, encodeUnit(UNIT_TYPE.fenceRecord, { v: 1, at: 0, priorCommits: [], keys: [] }))
        }],
        ['a standing marker', 'staging', (world: World) => plantCommit(world, {
            current: manifestKey(1),
            staging: { owner: 'b'.repeat(26), prefix: 'store2/g-0123456789abcdef-', startedAt: 0, label: 'bulk' },
        })],
        ['no current manifest', 'no-current', (world: World) => plantCommit(world, { current: null })],
    ])('C5: %s refuses at the gate and lists, reads, writes and deletes nothing', async (_name, reason, setup) => {
        const world = await libraryWorld(['orphan.png'])
        await recordThenAge(world)
        await setup(world)
        world.store.reads.length = 0
        world.store.lists.length = 0

        const result = await runAssetSweep(world.env)

        expect(result).toEqual({ status: 'refused', reason })
        expect(world.store.reads).toEqual([])
        expect(world.store.lists).toEqual([])
        expect(world.store.writes).toEqual([])
        expect(world.store.deletes).toEqual([])
    })

    test('C15: a count above the limit, and a store that cannot count, delete nothing and write nothing', async () => {
        const world = await libraryWorld(['orphan.png'], 'tauri', { limit: 3 })
        world.store.countPrefix = async () => 5

        expect(await runAssetSweep(world.env)).toEqual({ status: 'refused', reason: 'over-limit' })

        world.env.limit = undefined
        world.store.countPrefix = async () => null
        expect(await runAssetSweep(world.env)).toEqual({ status: 'refused', reason: 'unknown-count' })
        expect(world.store.writes).toEqual([])
        expect(world.store.deletes).toEqual([])
    })

    test('C16: a record a newer build wrote, and a record the store could not read, refuse with no write; a damaged record starts a new clock', async () => {
        const world = await libraryWorld(['orphan.png'])
        world.store.files.set(SWEEP_KEY, encodeUnit(UNIT_TYPE.sweepRecord, { v: 2, at: 1, items: [['orphan.png', null]] }))
        expect(await runAssetSweep(world.env)).toEqual({ status: 'refused', reason: 'record-too-new' })
        expect(world.store.writes).toEqual([])

        world.store.files.set(SWEEP_KEY, new Uint8Array([1, 2, 3]))
        world.store.failRead = key => key === SWEEP_KEY ? new Error('read failed') : null
        expect(await runAssetSweep(world.env)).toEqual({ status: 'refused', reason: 'record-io-failed' })
        expect(world.store.writes).toEqual([])
        expect([...(world.store.files.get(SWEEP_KEY) ?? [])]).toEqual([1, 2, 3])

        world.store.failRead = null
        expect(done(await runAssetSweep(world.env))).toMatchObject({ phase: 'recorded', recorded: true, deleted: 0 })
        expect(has(world, 'orphan.png')).toBe(true)
    })

    test.each(['tauri'] as const)('C16: a commit key that moves between the gate and the record write writes no record (%s)', async (kind) => {
        const world = await libraryWorld(['orphan.png'], kind)
        const openGate = world.openGate
        world.openGate = async deleter => {
            const gate = await openGate(deleter)
            await moveCommit(world)
            return gate
        }

        const result = done(await runAssetSweep(world.env))

        expect(result).toMatchObject({ stopped: 'commit-conflict', recorded: false, deleted: 0 })
        expect(world.store.writes).toEqual([])
    })

    test('C12: a page with no backend is skipped without a read', async () => {
        const world = await libraryWorld(['orphan.png'], 'tauri')
        const session: AssetSweepSession = { kind: 'tauri', backend: null, idleReason: null, openGate: world.openGate }

        expect(await runAssetSweep({ ...world.env, session })).toEqual({ status: 'skipped' })
        expect(world.store.lists).toEqual([])
    })
})

describe('what the pass keeps at the moment of each delete', () => {
    test.each(['tauri'] as const)('C8: an asset this page wrote after the keep-set was built is kept, also under another case (%s)', async (kind) => {
        const world = await libraryWorld(['late.png', 'other.png'], kind)
        await recordThenAge(world)
        // `now` is read once per round, after the keep-set is built.
        world.env.now = () => {
            world.written.add('assets/LATE.png')
            return world.now
        }

        const result = done(await runAssetSweep(world.env))

        expect(result).toMatchObject({ deleted: 1, keptLive: 1 })
        expect(has(world, 'late.png')).toBe(true)
        expect(has(world, 'other.png')).toBe(false)
    })

    test('C9: resident names are read again for every batch, so a name that became resident after the keep-set was built is kept', async () => {
        const orphans = orphanNames(26)
        const world = await libraryWorld(orphans)
        await recordThenAge(world)
        world.env.now = () => {
            world.resident.add(orphans[0])
            return world.now
        }
        world.env.pace = async () => {
            world.resident.add(orphans[25])
        }

        const result = done(await runAssetSweep(world.env))

        expect(result).toMatchObject({ deleted: 24, keptLive: 2, batches: 2 })
        expect(has(world, orphans[0])).toBe(true)
        expect(has(world, orphans[25])).toBe(true)
        expect(has(world, orphans[1])).toBe(false)
    })

    test('C17: a name nested under assets/ is not an asset, and a delete the store fails is counted without naming the asset while the rest are removed', async () => {
        const world = await libraryWorld(['bad.png', 'good.png'])
        world.store.files.set('assets/sub/deep.png', new Uint8Array([1]))
        await recordThenAge(world)
        world.store.failDelete = key => key === 'assets/bad.png' ? new Error('delete failed') : null

        const result = done(await runAssetSweep(world.env))

        expect(result).toMatchObject({ deleted: 1, failed: 1, phase: 'swept', recorded: true })
        expect(JSON.stringify(result)).not.toContain('bad.png')
        expect(has(world, 'bad.png')).toBe(true)
        expect(has(world, 'good.png')).toBe(false)
        expect(world.store.files.has('assets/sub/deep.png')).toBe(true)
    })

    test('C14: the keys released are exactly the keys removed', async () => {
        const world = await libraryWorld(['bad.png', 'good.png', 'live.png'])
        await recordThenAge(world)
        world.resident.add('live.png')
        world.env.now = () => world.now
        world.store.failDelete = key => key === 'assets/bad.png' ? new Error('delete failed') : null

        done(await runAssetSweep(world.env))

        expect(world.released).toEqual([['assets/good.png']])
    })
})

describe('what ends the pass between and at deletes', () => {
    test('C10: a Tauri page never asks about other tabs', async () => {
        const world = await libraryWorld(['o1.png'], 'tauri')
        const peers = vi.fn(async () => 'others' as const)
        world.env.peers = peers

        expect(done(await runAssetSweep(world.env)).recorded).toBe(true)
        expect(peers).not.toHaveBeenCalled()
    })

    test('C11: a stop condition after the first delete ends the pass before the next delete and writes no record', async () => {
        const world = await libraryWorld(['o1.png', 'o2.png', 'o3.png'])
        await recordThenAge(world)
        world.env.shouldStop = () => world.store.deletes.length >= 1

        const result = done(await runAssetSweep(world.env))

        expect(result).toMatchObject({ stopped: 'yielded', deleted: 1, recorded: false })
        expect(world.store.deletes).toHaveLength(1)
        expect(world.store.writes).toEqual([])
    })

    test('C11: a stop condition already true at the start touches nothing', async () => {
        const world = await libraryWorld(['o1.png'])
        world.env.shouldStop = () => true
        world.store.reads.length = 0

        expect(done(await runAssetSweep(world.env))).toMatchObject({ stopped: 'yielded', phase: null })
        expect(world.store.reads).toEqual([])
        expect(world.store.lists).toEqual([])
    })

    test('S3: a session that goes idle between batches stops the pass before the next batch', async () => {
        const orphans = orphanNames(26)
        const world = await libraryWorld(orphans, 'tauri')
        await recordThenAge(world)
        world.env.pace = async () => {
            world.idleReason = 'The commit key could not be flushed.'
        }

        const result = done(await runAssetSweep(world.env))

        expect(result).toMatchObject({ stopped: 'idle', deleted: 25, recorded: false })
        expect(has(world, orphans[25])).toBe(true)
    })

    test.each(['tauri'] as const)('C6: a fence that appears between batches stops the pass before the next batch (%s)', async (kind) => {
        const orphans = orphanNames(26)
        const world = await libraryWorld(orphans, kind)
        await recordThenAge(world)
        world.env.pace = async () => {
            await world.backend.casFence((await world.backend.readFence()).token, encodeUnit(UNIT_TYPE.fenceRecord, { v: 1, at: 0, priorCommits: [], keys: [] }))
        }

        const result = done(await runAssetSweep(world.env))

        expect(result).toMatchObject({ stopped: 'fence-conflict', deleted: 25, recorded: false })
        expect(has(world, orphans[25])).toBe(true)
        expect(world.store.writes).toEqual([])
    })

    test.each(['tauri'] as const)('C7: a commit between batches rebuilds the keep-set, so an asset the new commit refers to survives (%s)', async (kind) => {
        const orphans = orphanNames(26)
        const world = await libraryWorld(orphans, kind)
        await recordThenAge(world)
        world.env.pace = async () => {
            await moveCommit(world, [orphans[25]])
        }

        const result = done(await runAssetSweep(world.env))

        expect(result).toMatchObject({ phase: 'swept', deleted: 25, batches: 1, recorded: true })
        expect(result.stopped).toBeUndefined()
        expect(has(world, orphans[25])).toBe(true)
        expect(await readSweepRecord(world.store)).toMatchObject({ status: 'ok', value: { at: world.now, items: [] } })
    })

    test.each(['tauri'] as const)('C7: a commit key that moves in every round ends the pass after two rounds with nothing deleted (%s)', async (kind) => {
        const world = await libraryWorld(['o1.png'], kind)
        await recordThenAge(world)
        const openGate = world.openGate
        let opened = 0
        world.openGate = async deleter => {
            opened++
            const gate = await openGate(deleter)
            await moveCommit(world)
            return gate
        }

        const result = done(await runAssetSweep(world.env))

        expect(result).toMatchObject({ stopped: 'commit-conflict', deleted: 0, recorded: false })
        expect(opened).toBe(2)
        expect(has(world, 'o1.png')).toBe(true)
        expect(world.store.writes).toEqual([])
    })

    test('C7: a refusal in the round after a rebuild carries the deletes of the earlier round', async () => {
        const orphans = orphanNames(26)
        const world = await libraryWorld(orphans)
        await recordThenAge(world)
        world.env.pace = async () => {
            await moveCommit(world)
        }
        const openGate = world.openGate
        let opened = 0
        world.openGate = async deleter => {
            opened++
            if (opened === 2) {
                return { status: 'refused', reason: 'staging', detail: 'test' }
            }
            return openGate(deleter)
        }

        const result = await runAssetSweep(world.env)

        expect(result).toEqual({ status: 'refused', reason: 'staging', deleted: 25, failed: 0 })
        expect(world.store.writes).toEqual([])
    })

    test('M30a: a stop that turns true only after the last delete and before the record write writes no record', async () => {
        const world = await libraryWorld(['o1.png'])
        await recordThenAge(world)
        world.env.shouldStop = () => world.store.deletes.length >= 1

        const result = done(await runAssetSweep(world.env))

        expect(result).toMatchObject({ stopped: 'yielded', deleted: 1, recorded: false })
        expect(world.store.writes).toEqual([])
    })
})

describe('the deletion hold', () => {
    test('C18: every delete runs inside the hold callback and the hold is registered once per delete', async () => {
        const world = await libraryWorld(['o1.png', 'o2.png'])
        await recordThenAge(world)
        const original = world.store.delete.bind(world.store)
        world.store.delete = async (key, condition) => {
            if (!isAssetDeletionHeld()) {
                throw new Error('A delete ran outside the hold.')
            }
            return original(key, condition)
        }
        const hold = vi.fn((remove: () => Promise<void>) => holdAssetDeletion(remove))
        world.env.hold = hold

        const result = done(await runAssetSweep(world.env))

        expect(result).toMatchObject({ deleted: 2, failed: 0 })
        expect(hold).toHaveBeenCalledTimes(2)
        expect(isAssetDeletionHeld()).toBe(false)
    })

    test('C19: a same-page writer that notes the asset in a microtask after the written check waits for the delete and writes afterwards, so the asset is present at the end', async () => {
        const world = await libraryWorld(['x1.png', 'x2.png'])
        await recordThenAge(world)
        let reads = 0
        let writer: Promise<void> = Promise.resolve()
        world.env.writtenCount = () => {
            reads++
            if (reads === 1) {
                queueMicrotask(() => {
                    writer = (async () => {
                        world.written.add('assets/x1.png')
                        if (isAssetDeletionHeld()) {
                            await assetDeletionSettled()
                        }
                        world.store.files.set('assets/x1.png', new Uint8Array([2]))
                    })()
                })
            }
            return world.written.size
        }

        const result = done(await runAssetSweep(world.env))
        await writer

        expect(result).toMatchObject({ deleted: 2 })
        expect([...(world.store.files.get('assets/x1.png') ?? [])]).toEqual([2])
        expect(has(world, 'x2.png')).toBe(false)
    })

    test('E1: a hold overlap is a programming error that ends the pass with a rejection and writes no record', async () => {
        const world = await libraryWorld(['o1.png', 'o2.png'])
        await recordThenAge(world)
        world.env.hold = () => {
            throw new AssetDeleteHoldOverlapError()
        }

        await expect(runAssetSweep(world.env)).rejects.toBeInstanceOf(AssetDeleteHoldOverlapError)

        expect(world.store.writes).toEqual([])
        expect(world.store.deletes).toEqual([])
    })
})

/** The manual clean-up entry: `plan` reads only, `delete` removes what `approved` names. */
const planOf = (world: World) => runAssetSweep({ ...world.env, manual: { step: 'plan' } })
const deleteOf = (world: World, approved: readonly string[]) => runAssetSweep({ ...world.env, manual: { step: 'delete', approved: new Set(approved) } })

function planned(result: AssetSweepResult) {
    if (result.status !== 'planned') {
        throw new Error(`The pass ended ${JSON.stringify(result)}.`)
    }
    return result
}

describe('the manual clean-up entry', () => {
    test('RR1: a manual delete runs over the automatic limit and with an unknown count, and writes no record', async () => {
        const world = await libraryWorld(['orphan.png'], 'tauri', { limit: 3 })
        world.store.countPrefix = async () => 5

        const over = done(await deleteOf(world, ['orphan.png']))

        expect(over).toMatchObject({ deleted: 1, failed: 0, recorded: false })
        expect(has(world, 'orphan.png')).toBe(false)
        for (const name of REFERENCED) {
            expect(has(world, name)).toBe(true)
        }
        expect(world.store.writes).toEqual([])

        putAssets(world, ['orphan2.png'])
        world.env.limit = undefined
        world.store.countPrefix = async () => null
        expect(done(await deleteOf(world, ['orphan2.png']))).toMatchObject({ deleted: 1, recorded: false })
        expect(has(world, 'orphan2.png')).toBe(false)
        expect(world.store.writes).toEqual([])
    })

    test.each(['tauri'] as const)('RR2: a manual delete with no record deletes on the first run and writes none (%s)', async (kind) => {
        const world = await libraryWorld(['orphan.png'], kind)

        const result = done(await deleteOf(world, ['orphan.png']))

        expect(result).toMatchObject({ deleted: 1, recorded: false })
        expect(has(world, 'orphan.png')).toBe(false)
        expect(world.store.writes).toEqual([])
        expect(world.store.files.has(SWEEP_KEY)).toBe(false)
    })

    test('RR3: a manual delete removes only the approved names of a day-old record', async () => {
        const world = await libraryWorld(['a.png', 'b.png'])
        await recordThenAge(world)

        const result = done(await deleteOf(world, ['a.png']))

        expect(result).toMatchObject({ deleted: 1 })
        expect(has(world, 'a.png')).toBe(false)
        expect(has(world, 'b.png')).toBe(true)
    })

    test('G10: a manual delete of a tauri page leaves an existing record as it was', async () => {
        const world = await libraryWorld(['orphan.png'], 'tauri')
        await recordThenAge(world)
        const before = await world.store.read(SWEEP_KEY)

        expect(done(await deleteOf(world, ['orphan.png']))).toMatchObject({ deleted: 1, recorded: false })

        expect(world.store.writes).toEqual([])
        expect((await world.store.read(SWEEP_KEY)).bytes).toEqual(before.bytes)
    })

    test.each(['tauri'] as const)('G6: a commit between batches rebuilds, the filter is worked out again and the asset the new commit names survives (%s)', async (kind) => {
        const orphans = orphanNames(26)
        const world = await libraryWorld(orphans, kind)
        world.env.pace = async () => {
            await moveCommit(world, [orphans[25]])
        }

        const result = done(await deleteOf(world, orphans))

        expect(result).toMatchObject({ deleted: 25, batches: 1, recorded: false })
        expect(has(world, orphans[25])).toBe(true)
        expect(world.store.writes).toEqual([])
    })

    test('G2: an incomplete keep-set refuses the plan and the delete within the limit', async () => {
        const world = await libraryWorld(['orphan.png'])
        const next = await addManifest(world, { config: ['x.png'] }, 50)
        await plantCommit(world, { current: next.key })
        world.backend.poke(next.configAl, null)

        expect(await planOf(world)).toEqual({ status: 'refused', reason: 'keep-incomplete' })
        expect(await deleteOf(world, ['orphan.png'])).toEqual({ status: 'refused', reason: 'keep-incomplete' })
        expect(world.store.deletes).toEqual([])
        expect(world.store.writes).toEqual([])
        expect(has(world, 'orphan.png')).toBe(true)
    })

    test.each([
        ['a standing marker', 'staging', (world: World) => plantCommit(world, {
            current: manifestKey(1),
            staging: { owner: 'b'.repeat(26), prefix: 'store2/g-0123456789abcdef-', startedAt: 0, label: 'bulk' },
        })],
        ['a fence', 'fenced', async (world: World) => {
            await world.backend.casFence((await world.backend.readFence()).token, encodeUnit(UNIT_TYPE.fenceRecord, { v: 1, at: 0, priorCommits: [], keys: [] }))
        }],
    ])('G3: %s refuses a manual delete at the gate and removes nothing', async (_name, reason, setup) => {
        const world = await libraryWorld(['orphan.png'])
        await setup(world)

        expect(await deleteOf(world, ['orphan.png'])).toEqual({ status: 'refused', reason })
        expect(world.store.deletes).toEqual([])
        expect(has(world, 'orphan.png')).toBe(true)
    })

    test('G4: a stop condition true at the start ends both steps yielded, and one that turns true after the first delete stops with one deleted', async () => {
        const world = await libraryWorld(['o1.png', 'o2.png', 'o3.png'])
        world.env.shouldStop = () => true
        expect(await planOf(world)).toMatchObject({ status: 'done', stopped: 'yielded' })
        expect(await deleteOf(world, ['o1.png'])).toMatchObject({ status: 'done', stopped: 'yielded', deleted: 0 })

        world.env.shouldStop = () => world.store.deletes.length >= 1
        const result = done(await deleteOf(world, ['o1.png', 'o2.png', 'o3.png']))

        expect(result).toMatchObject({ stopped: 'yielded', deleted: 1, recorded: false })
        expect(world.store.deletes).toHaveLength(1)
    })

    test('G5: a manual delete keeps an asset this page wrote after the keep-set and a name that became resident for a later batch', async () => {
        const written = await libraryWorld(['late.png', 'other.png'])
        // The stop check is asked at the round start, at the batch start and then before each delete: the third answer is the
        // first delete's, after the keep-set was built.
        let asked = 0
        written.env.shouldStop = () => {
            if (++asked >= 3) {
                written.written.add('assets/LATE.png')
            }
            return false
        }

        expect(done(await deleteOf(written, ['late.png', 'other.png']))).toMatchObject({ deleted: 1, keptLive: 1 })
        expect(has(written, 'late.png')).toBe(true)
        expect(has(written, 'other.png')).toBe(false)

        const orphans = orphanNames(26)
        const resident = await libraryWorld(orphans)
        resident.env.pace = async () => {
            resident.resident.add(orphans[25])
        }

        expect(done(await deleteOf(resident, orphans))).toMatchObject({ deleted: 25, keptLive: 1, batches: 2 })
        expect(has(resident, orphans[25])).toBe(true)
    })

    test.each(['tauri'] as const)('G11: the plan names exactly what the delete step removes and reads only (%s)', async (kind) => {
        const world = await libraryWorld(['a.png', 'b.png'], kind)

        const plan = planned(await planOf(world))

        expect(plan).toMatchObject({ status: 'planned', phase: 'swept', candidates: 2, later: 0 })
        expect([...plan.deletable].sort()).toEqual(['a.png', 'b.png'])
        expect(world.store.writes).toEqual([])
        expect(world.store.deletes).toEqual([])
        expect(has(world, 'a.png') && has(world, 'b.png')).toBe(true)

        const result = done(await deleteOf(world, plan.deletable))
        expect(result.deleted).toBe(plan.deletable.length)
    })

    test('G11: a record a newer build wrote refuses the plan', async () => {
        const world = await libraryWorld(['orphan.png'])
        world.store.files.set(SWEEP_KEY, encodeUnit(UNIT_TYPE.sweepRecord, { v: 2, at: 1, items: [['orphan.png', null]] }))

        expect(await planOf(world)).toEqual({ status: 'refused', reason: 'record-too-new' })
        expect(await deleteOf(world, ['orphan.png'])).toEqual({ status: 'refused', reason: 'record-too-new' })
        expect(world.store.writes).toEqual([])
    })
})

describe('peersAllow', () => {
    const manuals = [undefined, { step: 'plan' }, { step: 'delete', approved: new Set<string>() }] as const

    test.each(['node'] as const)('G14: the answer table of a %s page', (kind) => {
        for (const manual of manuals) {
            expect(peersAllow(kind, 'alone', manual)).toBe('go')
            expect(peersAllow(kind, 'others', manual)).toBe('other-tab')
            expect(peersAllow(kind, 'unsupported', manual)).toBe(kind === 'node' && manual !== undefined ? 'go' : 'no-web-locks')
        }
    })
})

/** A budget that is always elapsed, so every `maybeYield` yields; each yield pushes `'yield'` to `trace`. */
function elapsedBudget(trace: string[]): YieldBudget {
    let t = 0
    return createYieldBudget({ now: () => (t += 10), yieldFn: async () => { trace.push('yield') } })
}

/** Replaces every function of `target` with one that first pushes `op:<name>` to `trace`. */
function traceOps<T extends object>(target: T, trace: string[]): void {
    const record = target as Record<string, unknown>
    for (const name of Object.keys(record)) {
        const original = record[name]
        if (typeof original === 'function') {
            record[name] = (...args: unknown[]) => {
                trace.push(`op:${name}`)
                return (original as (...rest: unknown[]) => unknown).apply(target, args)
            }
        }
    }
}

/** Marks the page's stop checks, tab proof and deletion hold in `trace`, in the order the pass makes them. */
function traceProtectedCalls(world: World, trace: string[]): void {
    const { shouldStop, peers, hold } = world.env
    world.env.shouldStop = () => {
        trace.push('stop')
        return shouldStop()
    }
    world.env.peers = () => {
        trace.push('stop')
        return peers()
    }
    world.env.hold = async remove => {
        trace.push('hold:start')
        try {
            await hold(remove)
        } finally {
            trace.push('hold:end')
        }
    }
}

/** No yield directly follows a stop check, none runs inside a hold, and none lies between a fence read and the commit probe. */
function expectNoYieldInProtectedRuns(trace: string[]): void {
    let open = 0
    let fenceRead = false
    // Only a fence read made right after a stop check counts (the freshness read of a delete batch): the gate's own fence read is followed by the scans.
    for (const [index, event] of trace.entries()) {
        if (event === 'stop') {
            let next = index + 1
            while (trace[next] === 'stop') {
                next += 1
            }
            expect(trace[next], `after the stop check at ${index}`).not.toBe('yield')
            fenceRead = false
        } else if (event === 'hold:start') {
            open += 1
        } else if (event === 'hold:end') {
            open -= 1
        } else if (event === 'op:readFence') {
            fenceRead = trace[index - 1] === 'stop'
        } else if (event === 'op:casCommit') {
            fenceRead = false
        } else if (event === 'yield') {
            expect(open, 'a yield inside a deletion hold').toBe(0)
            expect(fenceRead, 'a yield between a fence read and the commit probe').toBe(false)
        }
    }
}

describe('scan yields', () => {
    const SPEC = [10, 10, 10]

    /** Three manifests of ten characters each, published as current, retained and pinned. */
    async function walkWorld(): Promise<{ world: World, commitKey: ReturnType<typeof commitKeyOf>, sinks: number }> {
        const world = newWorld()
        let sinks = 0
        for (const [m, count] of SPEC.entries()) {
            const characters = Array.from({ length: count }, (_, i) => ({ u: 'abc'[m].repeat(24) + String(i).padStart(2, '0'), assets: [`m${m}c${i}.png`] }))
            await addManifest(world, { config: [`cfg${m}.png`], characters }, m + 1)
            // One config sink per walked manifest plus one per shard entry; the world has no module or legacy entries.
            sinks += 1 + characters.length
        }
        const commitKey = commitKeyOf({
            current: manifestKey(1),
            retained: [{ key: manifestKey(2), at: 0 }],
            pins: [{ key: manifestKey(3), reason: 'test' }],
        })
        return { world, commitKey, sinks }
    }

    test('T3: the keep-set walk yields once before each config, character, module and legacy sink call', async () => {
        const { world, commitKey, sinks } = await walkWorld()
        const trace: string[] = []

        const result = await buildClosureAssetKeepSet({ commitKey, reader: createBackendClosureReader(world.backend), scanBudget: elapsedBudget(trace) })

        expect(result.status).toBe('complete')
        expect(sinks).toBeGreaterThan(30)
        expect(trace).toHaveLength(sinks)
    })

    test('O1: a keep-set walk without a budget never yields to the event loop', async () => {
        const { world, commitKey } = await walkWorld()
        const yielded = vi.fn(async () => {})
        vi.stubGlobal('scheduler', { yield: yielded })
        try {
            const result = await buildClosureAssetKeepSet({ commitKey, reader: createBackendClosureReader(world.backend) })

            expect(result.status).toBe('complete')
            expect(yielded).not.toHaveBeenCalled()
        } finally {
            vi.unstubAllGlobals()
        }
    })

    test('T4: from the listing to the record read the pass yields at each keep-set sink and each candidate chunk', async () => {
        const world = await libraryWorld(orphanNames(600))
        const trace: string[] = []
        world.env.scanBudget = elapsedBudget(trace)
        const list = world.store.list.bind(world.store)
        world.store.list = async prefix => {
            const keys = await list(prefix)
            if (prefix === 'assets/') {
                trace.push('listed')
            }
            return keys
        }
        const read = world.store.read.bind(world.store)
        world.store.read = async key => {
            if (key === SWEEP_KEY) {
                trace.push('record-read')
            }
            return read(key)
        }

        done(await runAssetSweep(world.env))

        const segment = trace.slice(trace.indexOf('listed') + 1, trace.indexOf('record-read'))
        // Each of the three manifests of libraryWorld has a config sink and one character sink.
        const sinks = 3 * (1 + 1)
        const names = [...world.store.files.keys()].filter(key => key.startsWith('assets/')).length
        expect(names).toBe(REFERENCED.length + 600)
        expect(segment.filter(event => event === 'yield')).toHaveLength(sinks + Math.ceil(names / SCAN_CHUNK))
        expect(segment.every(event => event === 'yield')).toBe(true)
    })

    test('E2: a budgeted pass returns the same result and deletes the same names in the same order, all 600 orphans', async () => {
        const runs: { result: ReturnType<typeof done>, deletes: string[] }[] = []
        const traces: string[][] = []
        for (const budgeted of [false, true]) {
            const world = await libraryWorld(orphanNames(600))
            const trace: string[] = []
            traces.push(trace)
            if (budgeted) {
                world.env.scanBudget = elapsedBudget(trace)
                traceOps(world.store, trace)
                traceOps(world.backend, trace)
                traceProtectedCalls(world, trace)
            }
            await recordThenAge(world)

            runs.push({ result: done(await runAssetSweep(world.env)), deletes: world.store.deletes.map(String) })
        }

        expect(runs[1]).toEqual(runs[0])
        expect(runs[0].result.deleted).toBe(600)
        expect(new Set(runs[0].deletes).size).toBe(600)
        expect(traces[1].filter(event => event === 'yield').length).toBeGreaterThan(0)
        expect(traces[1].filter(event => event === 'stop').length).toBeGreaterThan(2)
        expect(traces[1].filter(event => event === 'hold:start').length).toBeGreaterThan(2)
        expectNoYieldInProtectedRuns(traces[1])
    })
})
