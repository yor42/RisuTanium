// @vitest-environment node
/**
 * The unit uploader over a scripted backend whose replies land on a later macrotask. Every test here guards a rule of
 * the uploader (the module is new, so none can fail on a base without it); the commit-site rules are in
 * commitPutBatch.test.ts.
 */
import { describe, expect, test } from 'vitest'
import {
    createMemoryBackend, PUT_UNITS_MAX, PUT_UNITS_MAX_BYTES, Store2BackendFailureError, Store2OverwriteRefusedError,
    type Store2WriteResult, type UnitPutOutcome, type UnitWrite,
} from 'src/ts/storage/store2/backend'
import { createUnitUploader, type UploadStop } from 'src/ts/storage/store2/unitUploader'
import { unitKey } from './backendConformance'
import { laterMacrotask } from './batchingBackend'

function unitOf(n: number, size = 7): UnitWrite {
    return { key: unitKey(n), bytes: new Uint8Array(size).fill(n % 251) }
}

type Reply = (batch: UnitWrite[], call: number) => Promise<UnitPutOutcome[]> | UnitPutOutcome[]

const allWritten: Reply = batch => batch.map(() => ({ status: 'written', flushed: true }))

/** Replies with a stop at `index` of the batch numbered `call` (1-based); every later unit of that batch is skipped. */
function stopAt(call: number, index: number, outcome: UnitPutOutcome): Reply {
    return (batch, number) => {
        if (number !== call) {
            return allWritten(batch, number)
        }
        return batch.map((_, i) => i < index ? { status: 'written', flushed: true } : i === index ? outcome : { status: 'skipped' })
    }
}

function scripted(reply: Reply = allWritten) {
    const batches: UnitWrite[][] = []
    const singles: string[] = []
    const order: string[] = []
    const backend = {
        async putUnits(batch: readonly UnitWrite[]): Promise<UnitPutOutcome[]> {
            const copy = batch.map(unit => ({ key: unit.key, bytes: new Uint8Array(unit.bytes) }))
            batches.push(copy)
            order.push(...copy.map(unit => unit.key))
            await laterMacrotask()
            return reply(copy, batches.length)
        },
        async putUnit(key: string): Promise<Store2WriteResult> {
            singles.push(key)
            order.push(key)
            await laterMacrotask()
            return { flushed: true }
        },
    }
    return { backend, batches, singles, order }
}

async function addAll(uploader: ReturnType<typeof createUnitUploader>, units: UnitWrite[]): Promise<UploadStop | null> {
    for (const unit of units) {
        const stop = await uploader.add(unit)
        if (stop !== null) {
            return stop
        }
    }
    return null
}

function deferred(): { promise: Promise<void>, release(): void } {
    let release = (): void => {}
    const promise = new Promise<void>(resolve => { release = resolve })
    return { promise, release }
}

describe('unitUploader batch mode', () => {
    test('U1: 130 small units go in calls of 64, 64 and 2, the last on flush, in order', async () => {
        const { backend, batches } = scripted()
        const uploader = createUnitUploader(backend)
        const units = Array.from({ length: 130 }, (_, i) => unitOf(i))
        expect(await addAll(uploader, units)).toBeNull()
        expect(batches.map(batch => batch.length)).toEqual([64, 64])
        expect(await uploader.flush()).toBeNull()
        expect(batches.map(batch => batch.length)).toEqual([64, 64, 2])
        expect(batches.flat().map(unit => unit.key)).toEqual(units.map(unit => unit.key))
        expect(uploader.batching).toBe(true)
    })

    test('U2: five 0.6 MiB units among 70 small ones never exceed either cap and keep order', async () => {
        const { backend, batches, order } = scripted()
        const uploader = createUnitUploader(backend)
        const units: UnitWrite[] = []
        let n = 0
        for (let i = 0; i < 75; i++) {
            units.push(i % 15 === 7 ? unitOf(n++, Math.floor(0.6 * 1024 * 1024)) : unitOf(n++))
        }
        expect(units.filter(unit => unit.bytes.byteLength > 1000)).toHaveLength(5)
        expect(await addAll(uploader, units)).toBeNull()
        expect(await uploader.flush()).toBeNull()
        for (const batch of batches) {
            expect(batch.length).toBeLessThanOrEqual(PUT_UNITS_MAX)
            expect(batch.reduce((sum, unit) => sum + unit.bytes.byteLength, 0)).toBeLessThanOrEqual(PUT_UNITS_MAX_BYTES)
        }
        expect(order).toEqual(units.map(unit => unit.key))
    })

    test('U3: a unit above the byte cap flushes the queue first and goes alone through putUnit, in order', async () => {
        const { backend, batches, singles, order } = scripted()
        const uploader = createUnitUploader(backend)
        const units = [unitOf(1), unitOf(2), unitOf(3, PUT_UNITS_MAX_BYTES + 1), unitOf(4), unitOf(5)]
        expect(await addAll(uploader, units)).toBeNull()
        expect(await uploader.flush()).toBeNull()
        expect(singles).toEqual([unitKey(3)])
        expect(batches.map(batch => batch.map(unit => unit.key))).toEqual([[unitKey(1), unitKey(2)], [unitKey(4), unitKey(5)]])
        expect(order).toEqual(units.map(unit => unit.key))
    })

    test('U3: a unit of exactly the byte cap on an empty queue is batched, not sent alone', async () => {
        const { backend, batches, singles } = scripted()
        const uploader = createUnitUploader(backend)
        expect(await uploader.add(unitOf(1, PUT_UNITS_MAX_BYTES))).toBeNull()
        expect(await uploader.flush()).toBeNull()
        expect(singles).toEqual([])
        expect(batches).toHaveLength(1)
    })

    test('U4: a stop at unit 10 of batch 1 is returned by add; later add and flush return it and make no backend call', async () => {
        const failure = new Store2OverwriteRefusedError(unitKey(9))
        const { backend, batches, singles } = scripted(stopAt(1, 9, { status: 'failed', error: failure }))
        const uploader = createUnitUploader(backend)
        const stop = await addAll(uploader, Array.from({ length: 64 }, (_, i) => unitOf(i)))
        expect(stop).toEqual({ key: unitKey(9), kind: 'failed', cause: failure })
        expect(await uploader.add(unitOf(100))).toBe(stop)
        expect(await uploader.flush()).toBe(stop)
        expect(await uploader.add(unitOf(101, PUT_UNITS_MAX_BYTES + 1))).toBe(stop)
        expect(batches).toHaveLength(1)
        expect(singles).toEqual([])
    })

    test('U5: 130 concurrent adds with batch 1 stopping never send batch 2', async () => {
        const failure = new Store2OverwriteRefusedError(unitKey(0))
        const { backend, batches } = scripted(stopAt(1, 0, { status: 'failed', error: failure }))
        const uploader = createUnitUploader(backend)
        const results = await Promise.all(Array.from({ length: 130 }, (_, i) => uploader.add(unitOf(i))))
        expect(await uploader.flush()).not.toBeNull()
        expect(batches).toHaveLength(1)
        expect(results.filter(stop => stop !== null).length).toBeGreaterThan(0)
    })

    test('U6: bytes are copied at queue time, so changing the caller buffer after add changes nothing sent', async () => {
        const { backend, batches } = scripted()
        const uploader = createUnitUploader(backend)
        const unit = unitOf(1)
        const original = [...unit.bytes]
        expect(await uploader.add(unit)).toBeNull()
        unit.bytes.fill(0xFF)
        expect(await uploader.flush()).toBeNull()
        expect([...batches[0][0].bytes]).toEqual(original)
    })

    test('U6: a unit sent alone is copied at queue time too', async () => {
        const { backend, singles } = scripted()
        let seen: number[] = []
        const sent = { ...backend, async putUnit(key: string, bytes: Uint8Array) { seen = [...bytes]; return backend.putUnit(key) } }
        const uploader = createUnitUploader(sent)
        const big = unitOf(1, PUT_UNITS_MAX_BYTES + 1)
        const pending = uploader.add(big)
        big.bytes.fill(0xFF)
        await pending
        expect(singles).toEqual([unitKey(1)])
        expect(seen[0]).toBe(1)
    })

    test('U7: discard after 30 queued units makes no backend call, ever; a later add throws and flush sends nothing', async () => {
        const { backend, batches, singles } = scripted()
        const uploader = createUnitUploader(backend)
        expect(await addAll(uploader, Array.from({ length: 30 }, (_, i) => unitOf(i)))).toBeNull()
        await uploader.discard()
        await expect(uploader.add(unitOf(99))).rejects.toThrow(Error)
        expect(await uploader.flush()).toBeNull()
        await laterMacrotask()
        expect(batches).toHaveLength(0)
        expect(singles).toHaveLength(0)
    })

    test('U7: discard with a send in flight resolves only after that send settles', async () => {
        const gate = deferred()
        const { backend, batches } = scripted(async batch => {
            await gate.promise
            return allWritten(batch, 0)
        })
        const uploader = createUnitUploader(backend)
        const adds = Array.from({ length: 64 }, (_, i) => uploader.add(unitOf(i)))
        await laterMacrotask()
        expect(batches).toHaveLength(1)
        let discarded = false
        const discarding = uploader.discard().then(() => { discarded = true })
        await laterMacrotask()
        expect(discarded).toBe(false)
        gate.release()
        await discarding
        expect(discarded).toBe(true)
        await Promise.all(adds)
        await expect(uploader.add(unitOf(99))).rejects.toThrow(Error)
    })

    test('U7: of two chained sends with the first held, discard lets the second resolve without calling the backend', async () => {
        const gate = deferred()
        const { backend, batches } = scripted(async batch => {
            await gate.promise
            return allWritten(batch, 0)
        })
        const uploader = createUnitUploader(backend)
        const adds = Array.from({ length: 128 }, (_, i) => uploader.add(unitOf(i)))
        await laterMacrotask()
        expect(batches).toHaveLength(1)
        const discarding = uploader.discard()
        gate.release()
        await discarding
        await Promise.all(adds)
        await laterMacrotask()
        expect(batches).toHaveLength(1)
    })

    test('U8: a flushed-false outcome is an unflushed stop keyed by the unit', async () => {
        const { backend } = scripted(stopAt(1, 3, { status: 'written', flushed: false }))
        const stop = await addAll(createUnitUploader(backend), Array.from({ length: 64 }, (_, i) => unitOf(i)))
        expect(stop).toEqual({ key: unitKey(3), kind: 'unflushed' })
    })

    test('U8: a skipped outcome before any stop is a not-attempted failure', async () => {
        const { backend } = scripted(batch => batch.map(() => ({ status: 'skipped' })))
        const stop = await addAll(createUnitUploader(backend), Array.from({ length: 64 }, (_, i) => unitOf(i)))
        expect(stop?.kind).toBe('failed')
        expect(stop?.kind === 'failed' && stop.cause).toBeInstanceOf(Store2BackendFailureError)
        expect(stop?.kind === 'failed' && stop.cause.message).toContain('was not attempted')
        expect(stop?.key).toBe(unitKey(0))
    })

    test('U8: a backend-error rejection is a failure keyed by the first key of the batch', async () => {
        const failure = new Store2BackendFailureError('the call failed')
        const { backend } = scripted(() => Promise.reject(failure))
        const stop = await addAll(createUnitUploader(backend), Array.from({ length: 64 }, (_, i) => unitOf(i + 5)))
        expect(stop).toEqual({ key: unitKey(5), kind: 'failed', cause: failure })
    })

    test('U8: a rejection that is not a backend error is rethrown and sticky', async () => {
        const broken = new TypeError('not a backend error')
        const { backend, batches } = scripted(() => Promise.reject(broken))
        const uploader = createUnitUploader(backend)
        await expect(addAll(uploader, Array.from({ length: 64 }, (_, i) => unitOf(i)))).rejects.toBe(broken)
        await expect(uploader.add(unitOf(100))).rejects.toBe(broken)
        await expect(uploader.flush()).rejects.toBe(broken)
        expect(batches).toHaveLength(1)
    })
})

describe('unitUploader pass-through mode', () => {
    test('U9: with no putUnits every add is one awaited putUnit, an unreported flush passes, false stops, and no copy is made', async () => {
        const memory = createMemoryBackend()
        const seen: Uint8Array[] = []
        const log: string[] = []
        const backend = {
            putUnit: async (key: string, bytes: Uint8Array) => {
                log.push(key)
                seen.push(bytes)
                return memory.putUnit(key, bytes)
            },
        }
        const uploader = createUnitUploader(backend)
        expect(uploader.batching).toBe(false)
        const units = [unitOf(1), unitOf(2), unitOf(3)]
        expect(await addAll(uploader, units)).toBeNull()
        expect(await uploader.flush()).toBeNull()
        await uploader.discard()
        expect(log).toEqual(units.map(unit => unit.key))
        expect(seen[0]).toBe(units[0].bytes)

        const unflushed = createUnitUploader({ putUnit: async () => ({ flushed: false }) })
        const stop = await unflushed.add(unitOf(9))
        expect(stop).toEqual({ key: unitKey(9), kind: 'unflushed' })
        expect(await unflushed.flush()).toBe(stop)
    })

    test('U9: a backend error is a failed stop and any other rejection is rethrown', async () => {
        const failure = new Store2BackendFailureError('no')
        const failing = createUnitUploader({ putUnit: async () => { throw failure } })
        expect(await failing.add(unitOf(1))).toEqual({ key: unitKey(1), kind: 'failed', cause: failure })
        const broken = new RangeError('broken')
        const throwing = createUnitUploader({ putUnit: async () => { throw broken } })
        await expect(throwing.add(unitOf(1))).rejects.toBe(broken)
    })

    test('U9: a stopped pass-through uploader makes no further call', async () => {
        const calls: string[] = []
        const uploader = createUnitUploader({ putUnit: async (key: string) => { calls.push(key); return { flushed: false } } })
        await uploader.add(unitOf(1))
        await uploader.add(unitOf(2))
        expect(calls).toEqual([unitKey(1)])
    })
})
