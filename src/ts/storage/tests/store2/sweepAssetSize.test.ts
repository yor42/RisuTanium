// @vitest-environment node
/**
 * The size of the assets the manual clean-up offers to delete (`store2/sweep/assetSize.ts`): the source each store kind
 * offers, the rule that no asset body goes through `read`, the stop between names and the pace.
 *
 * What is a stand-in: the Tauri probe is a `sizeOf` double (it is not the native ranged read). The Node listing is the real `listSized` of `createNodeHttpStore` against the
 * real server process.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { createNodeHttpStore } from 'src/ts/storage/store/nodeHttpStore'
import { SIZE_PACE_EVERY, SIZE_PROBES_IN_FLIGHT, sizeAssets } from 'src/ts/storage/store2/sweep/assetSize'
import { startNodeServer, type NodeServerFixture } from '../nodeServerFixture'

const servers: NodeServerFixture[] = []

afterEach(async () => {
    await Promise.all(servers.splice(0).map(server => server.stop()))
})

const never = (): boolean => false

describe('the source of the size', () => {
    test('S1 node: one real listSized answer sums the names, and a name the listing omits counts 0', async () => {
        const fixture = await startNodeServer()
        servers.push(fixture)
        const store = createNodeHttpStore({ baseUrl: fixture.baseUrl, authHeader: () => fixture.authHeader() })
        await store.write('assets/a.png', new Uint8Array(3), 'unconditional')
        await store.write('assets/b.png', new Uint8Array(5), 'unconditional')
        await store.write('assets/other.png', new Uint8Array(100), 'unconditional')
        const listing = vi.spyOn(store, 'listSized')

        const sized = await sizeAssets({ kind: 'node', store, names: ['a.png', 'b.png', 'gone.png'], shouldStop: never })

        expect(sized).toEqual({ status: 'sized', bytes: 8 })
        expect(listing).toHaveBeenCalledTimes(1)
    })

    test('S1 tauri: the sizeOf probe is asked once per name with the assets key', async () => {
        const sizeOf = vi.fn(async (key: string) => (key === 'assets/gone.png' ? null : 7))

        const sized = await sizeAssets({ kind: 'tauri', store: createMemoryByteStore(), names: ['a.png', 'gone.png', 'b.png'], shouldStop: never, sizeOf })

        expect(sized).toEqual({ status: 'sized', bytes: 14 })
        expect(sizeOf.mock.calls.map(call => call[0])).toEqual(['assets/a.png', 'assets/gone.png', 'assets/b.png'])
    })

    test('S1 no source: a kind without one answers null, so does a source that rejects or answers null', async () => {
        const plain = createMemoryByteStore()
        plain.files.set('assets/a.png', new Uint8Array(3))
        const nodeNull = createMemoryByteStore()
        nodeNull.listSized = async () => null

        expect(await sizeAssets({ kind: 'node', store: plain, names: ['a.png'], shouldStop: never })).toEqual({ status: 'sized', bytes: null })
        expect(await sizeAssets({ kind: 'tauri', store: plain, names: ['a.png'], shouldStop: never })).toEqual({ status: 'sized', bytes: null })
        expect(await sizeAssets({ kind: 'node', store: nodeNull, names: ['a.png'], shouldStop: never })).toEqual({ status: 'sized', bytes: null })
        expect(await sizeAssets({ kind: 'tauri', store: plain, names: ['a.png'], shouldStop: never, sizeOf: async () => { throw new Error('boom') } })).toEqual({ status: 'sized', bytes: null })
    })
})

describe('no asset body is read', () => {
    test('S2: with the listing absent or the probe answering, store.read is never asked for an asset', async () => {
        const store = createMemoryByteStore()
        store.files.set('assets/a.png', new Uint8Array(3))
        store.files.set('assets/b.png', new Uint8Array(4))

        store.listSized = undefined
        expect(await sizeAssets({ kind: 'node', store, names: ['a.png', 'b.png'], shouldStop: never })).toEqual({ status: 'sized', bytes: null })
        expect(await sizeAssets({ kind: 'tauri', store, names: ['a.png', 'b.png'], shouldStop: never, sizeOf: async key => store.files.get(key)?.length ?? null })).toEqual({ status: 'sized', bytes: 7 })

        expect(store.reads.filter(key => key.startsWith('assets/'))).toEqual([])
    })
})

describe('stop and pace', () => {
    test('S3: a stop after name k ends the measurement with k probes made', async () => {
        const names = Array.from({ length: 10 }, (_, i) => `n${i}.png`)
        const sizeOf = vi.fn(async () => 1)

        const sized = await sizeAssets({ kind: 'tauri', store: createMemoryByteStore(), names, sizeOf, shouldStop: () => sizeOf.mock.calls.length >= 4 })

        expect(sized).toEqual({ status: 'stopped' })
        expect(sizeOf).toHaveBeenCalledTimes(4)
    })

    test('S3: a stop before the Node listing ends the measurement without listing', async () => {
        const store = createMemoryByteStore()
        const listing = vi.fn(async () => [])
        store.listSized = listing

        expect(await sizeAssets({ kind: 'node', store, names: ['a.png'], shouldStop: () => true })).toEqual({ status: 'stopped' })
        expect(listing).not.toHaveBeenCalled()
    })

    test('S3: pace is awaited every SIZE_PACE_EVERY names', async () => {
        const names = Array.from({ length: SIZE_PACE_EVERY * 2 + 50 }, (_, i) => `n${i}.png`)
        const pace = vi.fn(async () => { })
        const sizeOf = vi.fn(async () => 1)

        const sized = await sizeAssets({ kind: 'tauri', store: createMemoryByteStore(), names, sizeOf, pace, shouldStop: never })

        expect(sized).toEqual({ status: 'sized', bytes: names.length })
        expect(pace).toHaveBeenCalledTimes(2)
    })
})

describe('bounded concurrency', () => {
    /** A probe that stays pending until released, recording how many are pending at once. */
    function gatedProbe(sizeFor: (key: string) => number | null = () => 1) {
        let inFlight = 0
        let maxInFlight = 0
        const pending: (() => void)[] = []
        const sizeOf = vi.fn((key: string) => new Promise<number | null>((resolve) => {
            inFlight++
            maxInFlight = Math.max(maxInFlight, inFlight)
            pending.push(() => {
                inFlight--
                resolve(sizeFor(key))
            })
        }))
        return { sizeOf, max: () => maxInFlight, pendingCount: () => pending.length, releaseAll: () => pending.splice(0).forEach(release => release()) }
    }
    const tick = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0))

    test('S4: at most SIZE_PROBES_IN_FLIGHT probes are pending, and exactly that many while names remain', async () => {
        const names = Array.from({ length: 40 }, (_, i) => `n${i}.png`)
        const probe = gatedProbe()
        const sized = sizeAssets({ kind: 'tauri', store: createMemoryByteStore(), names, sizeOf: probe.sizeOf, shouldStop: never })
        await tick()
        expect(probe.sizeOf).toHaveBeenCalledTimes(SIZE_PROBES_IN_FLIGHT)
        for (let guard = 0; guard < 100 && probe.pendingCount() > 0; guard++) {
            probe.releaseAll()
            await tick()
        }
        expect(await sized).toEqual({ status: 'sized', bytes: 40 })
        expect(probe.max()).toBe(SIZE_PROBES_IN_FLIGHT)
        expect(probe.sizeOf).toHaveBeenCalledTimes(40)
    })

    test('S4: the sum is independent of completion order, and every name is probed exactly once', async () => {
        const names = Array.from({ length: 30 }, (_, i) => `n${i}.png`)
        const sizeOf = vi.fn(async (key: string) => {
            const i = Number(/n(\d+)\./.exec(key)![1])
            await new Promise(resolve => setTimeout(resolve, (30 - i) % 7))
            return i % 5 === 0 ? null : i
        })

        const sized = await sizeAssets({ kind: 'tauri', store: createMemoryByteStore(), names, sizeOf, shouldStop: never })

        const expected = names.reduce((sum, _name, i) => sum + (i % 5 === 0 ? 0 : i), 0)
        expect(sized).toEqual({ status: 'sized', bytes: expected })
        expect(sizeOf.mock.calls.map(call => call[0]).sort()).toEqual(names.map(name => `assets/${name}`).sort())
    })

    test('S5: one rejected probe among pending ones gives null bytes once the pending probes settle, and starts no further name', async () => {
        const names = Array.from({ length: 50 }, (_, i) => `n${i}.png`)
        const sizeOf = vi.fn(async (key: string) => {
            await tick()
            if (key === 'assets/n3.png') {
                throw new Error('boom')
            }
            return 1
        })

        const sized = await sizeAssets({ kind: 'tauri', store: createMemoryByteStore(), names, sizeOf, shouldStop: never })

        expect(sized).toEqual({ status: 'sized', bytes: null })
        expect(sizeOf.mock.calls.length).toBeLessThanOrEqual(SIZE_PROBES_IN_FLIGHT + SIZE_PROBES_IN_FLIGHT)
    })

    test('S5: a rejection with a stop pending still reports null, never a partial sum', async () => {
        const names = ['a.png', 'b.png', 'c.png']
        const sized = await sizeAssets({ kind: 'tauri', store: createMemoryByteStore(), names, sizeOf: async key => { if (key === 'assets/b.png') { throw new Error('boom') } return 5 }, shouldStop: never })
        expect(sized).toEqual({ status: 'sized', bytes: null })
    })

    test('S3: a stop while probes are pending launches no new name and waits for the pending ones', async () => {
        const names = Array.from({ length: 40 }, (_, i) => `n${i}.png`)
        const probe = gatedProbe()
        let stop = false
        const sized = sizeAssets({ kind: 'tauri', store: createMemoryByteStore(), names, sizeOf: probe.sizeOf, shouldStop: () => stop })
        await tick()
        stop = true
        probe.releaseAll()

        expect(await sized).toEqual({ status: 'stopped' })
        expect(probe.sizeOf).toHaveBeenCalledTimes(SIZE_PROBES_IN_FLIGHT)
    })

    test('S3: fewer names than the window start only as many probes as names', async () => {
        const probe = gatedProbe()
        const sized = sizeAssets({ kind: 'tauri', store: createMemoryByteStore(), names: ['a.png', 'b.png'], sizeOf: probe.sizeOf, shouldStop: never })
        await tick()
        expect(probe.sizeOf).toHaveBeenCalledTimes(2)
        probe.releaseAll()
        expect(await sized).toEqual({ status: 'sized', bytes: 2 })
        expect(await sizeAssets({ kind: 'tauri', store: createMemoryByteStore(), names: [], sizeOf: probe.sizeOf, shouldStop: never })).toEqual({ status: 'sized', bytes: 0 })
    })
})
