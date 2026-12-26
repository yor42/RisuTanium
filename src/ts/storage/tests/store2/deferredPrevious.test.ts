import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import { previousFrom, stubFromEntry, type PreviousEncoding } from 'src/ts/storage/store2/codec'
import { scheduleAfterFirstFrame } from 'src/ts/storage/store2/afterFirstFrame'
import {
    createDeferredPrevious, createDeferredSaveEncoder, createMemoryPreviousHint, PreviousUnavailableError,
    type DeferredPreviousHint,
} from 'src/ts/storage/store2/deferredPrevious'
import { previousOfTree, type StoredTree } from 'src/ts/storage/store2/previousOfTree'
import type { SaveEncoder } from 'src/ts/storage/store2/saveEncoder'
import { readTreeBytes } from 'src/ts/storage/store2/treeBytes'
import type { Database } from 'src/ts/storage/database.svelte'
import { createClock, seedTree, testEnv } from '../store2SaveKit'
import { buildSmall, encodeWith, fakeLists, seededEnv } from './codecFixtures'

/**
 * The deferred acknowledged encoding and its encoder facade, over a tree the real writer produced into an in-memory
 * backend (a mocked store says nothing about a native one). Every case is a guard of the new rule: the build runs once,
 * at the first need, never leaves a held tree and fails closed; the facade forces on every member but the exempt readers.
 */

async function storedTree(): Promise<{ tree: StoredTree, db: Database }> {
    const memory = createMemoryBackend()
    const db = JSON.parse(JSON.stringify(buildSmall(3))) as Database
    const seeded = await seedTree(memory, db, testEnv(createClock(), 4242), fakeLists)
    const read = await readTreeBytes(memory, seeded.manifestKey)
    if (read.status !== 'ok') {
        throw new Error(`The seeded tree read ${read.status}.`)
    }
    return { tree: read.tree, db }
}

function countingCompute(): { compute: (tree: StoredTree) => PreviousEncoding, count: () => number } {
    let runs = 0
    return {
        compute: (tree) => {
            runs += 1
            return previousOfTree(tree)
        },
        count: () => runs,
    }
}

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('DeferredPrevious: one build, no held tree, a failure that stays failed', () => {
    test('two gets build once and give the one object; the tree is released after a success', async () => {
        const { tree } = await storedTree()
        const counted = countingCompute()
        const deferred = createDeferredPrevious({ tree, compute: counted.compute, hint: createMemoryPreviousHint() })
        expect(deferred.state()).toBe('pending')
        expect(deferred.pinned()).toBe(true)

        const first = deferred.get('frame')
        const second = deferred.get('loop')

        expect(second).toBe(first)
        expect(counted.count()).toBe(1)
        expect(deferred.state()).toBe('ready')
        expect(deferred.pinned()).toBe(false)
    })

    test('a failed build is recorded in the hint, releases the tree, and fails every later call without building again', async () => {
        const { tree } = await storedTree()
        let runs = 0
        const hint = createMemoryPreviousHint()
        const deferred = createDeferredPrevious({
            tree,
            compute: () => { runs += 1; throw new Error('cannot build') },
            hint,
        })

        expect(() => deferred.get('frame')).toThrow(PreviousUnavailableError)
        expect(() => deferred.get('loop')).toThrow(PreviousUnavailableError)

        expect(runs).toBe(1)
        expect(deferred.state()).toBe('failed')
        expect(deferred.pinned()).toBe(false)
        expect(hint.get()).toBe(tree.manifestKey)
        expect(() => deferred.settle('demand')).not.toThrow()
        expect(deferred.ensure('loop')).toBe(false)
    })

    test('a hint that cannot be written leaves the failure and the stop in place', async () => {
        const { tree } = await storedTree()
        const hint: DeferredPreviousHint = { get: () => null, set: () => { throw new Error('storage refused') }, clear: () => { } }
        const deferred = createDeferredPrevious({ tree, compute: () => { throw new Error('cannot build') }, hint })

        expect(() => deferred.get('demand')).toThrow(PreviousUnavailableError)
        expect(deferred.state()).toBe('failed')
        expect(deferred.ensure('loop')).toBe(false)
    })
})

describe('createDeferredSaveEncoder: every member forces the build but the exempt ones', () => {
    type Probe = (facade: SaveEncoder, context: { db: Database, tree: StoredTree }) => unknown
    const request = { marked: new Set<string>(), modules: false, whole: false }

    // Typed over every member of `SaveEncoder`, so a new member fails the type check until it is classified here.
    const probes: Record<keyof SaveEncoder, { exempt?: true, probe: Probe }> = {
        plan: { probe: (f, c) => f.plan(c.db, request) },
        adoptIfCurrent: { probe: (f) => f.adoptIfCurrent(null) },
        fastForward: { probe: (f, c) => f.fastForward(previousOfTree(c.tree)) },
        fastForwarded: { probe: (f) => f.fastForwarded },
        pendingKey: { probe: (f) => f.pendingKey },
        grantRestoreBasis: { probe: (f, c) => { const entry = previousFrom(encodeWith(c.db, { env: seededEnv(9) })).objects?.shards?.flatMap(shard => shard.entries)[0]; return entry === undefined ? undefined : f.grantRestoreBasis?.(entry.u, entry, true) } },
        carriesModules: { probe: (f) => f.carriesModules() },
        manifestKey: { probe: (f) => f.manifestKey },
        acknowledged: { probe: (f) => f.acknowledged() },
        hasStubs: { probe: (f, c) => f.hasStubs(c.db) },
        verdictOf: { probe: (f, c) => f.verdictOf(c.db.characters[0]) },
        verdictOfYielding: { probe: (f, c) => f.verdictOfYielding(c.db.characters[0], async () => { }) },
        sliceStatus: { exempt: true, probe: (f) => f.sliceStatus?.('a', 0, 0) },
        sliceVerdictOf: { probe: (f, c) => f.sliceVerdictOf?.(c.db.characters[0], async () => { }, { at: 1, windowMs: 0, continueOnly: true }) },
        openSweeps: { exempt: true, probe: (f) => f.openSweeps?.(0, 0) },
        closeSweeps: { exempt: true, probe: (f) => f.closeSweeps?.() },
        contentVerdictOf: { probe: (f, c) => f.contentVerdictOf(c.db.characters[0]) },
        frontVerdictOf: { probe: (f, c) => f.frontVerdictOf(c.db) },
        workspacesMatch: { probe: (f, c) => f.workspacesMatch(c.db, previousOfTree(c.tree)) },
        readWorkspaces: { probe: (f, c) => f.readWorkspaces(c.db, previousOfTree(c.tree)) },
        pruneShadows: { exempt: true, probe: (f) => f.pruneShadows(new Set()) },
        shadowStats: { exempt: true, probe: (f) => f.shadowStats() },
        chunkMemoStats: { exempt: true, probe: (f) => f.chunkMemoStats() },
        workspaceMemoStats: { exempt: true, probe: (f) => f.workspaceMemoStats() },
        stubsNeedFullPass: { probe: (f, c) => f.stubsNeedFullPass(c.db) },
        unheldChaIds: { probe: (f, c) => f.unheldChaIds(c.db) },
        holdsChaId: { exempt: true, probe: (f) => f.holdsChaId('a') },
        netScan: { probe: (f, c) => f.netScan(c.db, { at: 0, withinMs: 30_000 }) },
    }

    const members = Object.keys(probes) as (keyof SaveEncoder)[]

    test.each(members)('%s: forces exactly when it is not one of the exempt readers', async (member) => {
        const { tree, db } = await storedTree()
        const counted = countingCompute()
        const deferred = createDeferredPrevious({ tree, compute: counted.compute, hint: createMemoryPreviousHint() })
        const facade = createDeferredSaveEncoder(deferred, { lists: fakeLists, env: testEnv(createClock(), 99) })

        try {
            await probes[member].probe(facade, { db, tree })
        } catch {
            // What the member does after the build is not this case's subject; only whether it built.
        }

        expect(counted.count()).toBe(probes[member].exempt === true ? 0 : 1)
    })

    test('workspacesMatch answers what the built encoder answers', async () => {
        const { tree, db } = await storedTree()
        const deferred = createDeferredPrevious({ tree, compute: countingCompute().compute, hint: createMemoryPreviousHint() })
        const facade = createDeferredSaveEncoder(deferred, { lists: fakeLists, env: testEnv(createClock(), 99) })

        expect(facade.workspacesMatch(db, facade.acknowledged())).toBe(true)
        expect(facade.workspacesMatch({ ...db, utilityWorkspaces: [{ id: 'w9', name: 'n', createdAt: 1, files: [] }] }, facade.acknowledged())).toBe(false)
    })

    test('readWorkspaces answers what the built encoder answers', async () => {
        const { tree, db } = await storedTree()
        const deferred = createDeferredPrevious({ tree, compute: countingCompute().compute, hint: createMemoryPreviousHint() })
        const facade = createDeferredSaveEncoder(deferred, { lists: fakeLists, env: testEnv(createClock(), 99) })
        const listed = { ...db, utilityWorkspaces: [{ id: 'w9', name: 'n', createdAt: 1, files: [] }] }

        expect(facade.readWorkspaces(listed, facade.acknowledged())?.map(workspace => workspace.id)).toEqual(['w9'])
    })

    test('after a failed build every forcing member throws and the exempt readers still answer', async () => {
        const { tree, db } = await storedTree()
        const deferred = createDeferredPrevious({ tree, compute: () => { throw new Error('cannot build') }, hint: createMemoryPreviousHint() })
        const facade = createDeferredSaveEncoder(deferred, { lists: fakeLists, env: testEnv(createClock(), 99) })

        await expect(facade.plan(db, request)).rejects.toBeInstanceOf(PreviousUnavailableError)
        expect(() => facade.manifestKey).toThrow(PreviousUnavailableError)
        expect(() => facade.acknowledged()).toThrow(PreviousUnavailableError)
        expect(facade.shadowStats()).toEqual({ entries: 0, charged: 0 })
    })
})

describe('U4 createDeferredSaveEncoder holdsChaId never forces, answers held until built and forwards after', () => {
    test('before the encoder is built it answers held for any id and builds nothing', async () => {
        const { tree, db } = await storedTree()
        const counted = countingCompute()
        const deferred = createDeferredPrevious({ tree, compute: counted.compute, hint: createMemoryPreviousHint() })
        const facade = createDeferredSaveEncoder(deferred, { lists: fakeLists, env: testEnv(createClock(), 99) })

        expect(facade.holdsChaId(String(db.characters[0].chaId))).toBe(true)
        expect(facade.holdsChaId('zz-not-held')).toBe(true)
        expect(counted.count()).toBe(0)
        expect(deferred.state()).toBe('pending')
    })

    test('a ready memo without a built encoder still answers held and reads no memo', async () => {
        const { tree } = await storedTree()
        const counted = countingCompute()
        const deferred = createDeferredPrevious({ tree, compute: counted.compute, hint: createMemoryPreviousHint() })
        const facade = createDeferredSaveEncoder(deferred, { lists: fakeLists, env: testEnv(createClock(), 99) })

        expect(deferred.ensure('loop')).toBe(true)
        expect(facade.holdsChaId('zz-not-held')).toBe(true)
        expect(counted.count()).toBe(1)
    })

    test('after the build it forwards both answers', async () => {
        const { tree, db } = await storedTree()
        const deferred = createDeferredPrevious({ tree, hint: createMemoryPreviousHint() })
        const facade = createDeferredSaveEncoder(deferred, { lists: fakeLists, env: testEnv(createClock(), 99) })

        facade.acknowledged()

        expect(facade.holdsChaId(String(db.characters[0].chaId))).toBe(true)
        expect(facade.holdsChaId('zz-not-held')).toBe(false)
    })

    test('after a failed build it answers held and does not throw', async () => {
        const { tree } = await storedTree()
        const deferred = createDeferredPrevious({ tree, compute: () => { throw new Error('cannot build') }, hint: createMemoryPreviousHint() })
        const facade = createDeferredSaveEncoder(deferred, { lists: fakeLists, env: testEnv(createClock(), 99) })

        expect(() => facade.acknowledged()).toThrow(PreviousUnavailableError)

        expect(facade.holdsChaId('zz-not-held')).toBe(true)
    })
})

describe('R4 createDeferredSaveEncoder hands the netScan trust window to the encoder it builds', () => {
    test('over 20 stubs of a seeded tree, the second scan 2 s later reads only the stubs whose boundary has come', async () => {
        const memory = createMemoryBackend()
        const db = JSON.parse(JSON.stringify(buildSmall(20))) as Database
        const seeded = await seedTree(memory, db, testEnv(createClock(), 4242), fakeLists)
        const read = await readTreeBytes(memory, seeded.manifestKey)
        if (read.status !== 'ok') {
            throw new Error(`The seeded tree read ${read.status}.`)
        }
        const deferred = createDeferredPrevious({ tree: read.tree, hint: createMemoryPreviousHint() })
        const facade = createDeferredSaveEncoder(deferred, { lists: fakeLists, env: testEnv(createClock(), 99) })
        const entries = (deferred.get('demand').objects?.shards ?? []).flatMap(shard => shard.entries)
        expect(entries).toHaveLength(20)
        const reads = { count: 0 }
        const stubs = entries.map((entry) => {
            const stub = stubFromEntry(entry) as unknown as Record<string, unknown>
            let name = stub.name
            Object.defineProperty(stub, 'name', {
                get() {
                    reads.count += 1
                    return name
                },
                set(next: unknown) {
                    name = next
                },
                enumerable: true,
                configurable: true,
            })
            return stub
        })
        const live = { ...db, characters: stubs } as unknown as Database
        const at = 1_800_000_000_000

        expect(facade.netScan(live, { at, withinMs: 30_000 }).stubsNeedFull).toBe(false)
        expect(reads.count).toBe(20)
        reads.count = 0
        expect(facade.netScan(live, { at: at + 2000, withinMs: 30_000 }).stubsNeedFull).toBe(false)
        expect(reads.count).toBeLessThanOrEqual(3)
    })
})

describe('scheduleAfterFirstFrame: after two frames and the task that follows', () => {
    function stubs() {
        const frames: Array<() => void> = []
        const timers: Array<() => void> = []
        return {
            raf: (callback: () => void) => { frames.push(callback) },
            setTimeout: (callback: () => void) => { timers.push(callback) },
            frame: () => frames.splice(0).forEach(callback => callback()),
            flush: () => timers.splice(0).forEach(callback => callback()),
        }
    }

    test('run is not called after one frame nor during the second, and is called after the second frame and a timer flush', () => {
        const env = stubs()
        const run = vi.fn()
        scheduleAfterFirstFrame(run, { raf: env.raf, setTimeout: env.setTimeout, hidden: () => false })

        env.frame()
        env.flush()
        expect(run).not.toHaveBeenCalled()

        env.frame()
        expect(run).not.toHaveBeenCalled()

        env.flush()
        expect(run).toHaveBeenCalledTimes(1)
    })

    test('without frames, or on a hidden page, nothing is scheduled', () => {
        const env = stubs()
        const run = vi.fn()

        scheduleAfterFirstFrame(run, { raf: env.raf, setTimeout: env.setTimeout, hidden: () => true })
        env.frame()
        env.frame()
        env.flush()

        expect(run).not.toHaveBeenCalled()
    })
})
