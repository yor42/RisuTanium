// @vitest-environment node
/**
 * The commit sites over a backend that batches (`batchingBackend`, whose replies and writes land on a later macrotask),
 * so a send or barrier a commit forgets to await finishes after the step that needed it. Faults are keyed by write
 * ordinal and apply in `putUnit` too: the failure-outcome tests (C3, C3b, C3c, C3d, C4, C8, C9, C10) are guards that
 * hold on a commit that writes per put; C2, C5, C5b and C6 are the ones that need the batch path.
 */
import { describe, expect, test } from 'vitest'
import {
    createMemoryBackend, PUT_UNITS_MAX, PUT_UNITS_MAX_BYTES, Store2OverwriteRefusedError, Store2UnknownOutcomeError,
    type Store2Backend, type UnitWrite,
} from 'src/ts/storage/store2/backend'
import {
    IMPORT_REPLACES_BASE, Store2BulkAbortError, type CommitRequest, type CommitResult, type StreamedCommitRequest,
} from 'src/ts/storage/store2/commit'
import { batchingBackend, laterMacrotask, type BatchingFaults, type UnitFault } from './batchingBackend'
import {
    buildTree, committerOf, createClock, expectInvariant, hooked, parsedCommit, seedStore, testEnv, treeUnitCount,
} from './commitFixtures'

/** What a build issued: every unit (as built, copied) and the manifest key. */
interface Seen {
    units: UnitWrite[]
    manifest: string
}

function newSeen(): Seen {
    return { units: [], manifest: '' }
}

interface BuildOptions {
    seen?: Seen
    /** How many of the units go through `put`; the rest are the tail. Defaults to all of them. */
    putCount?: number
    /** Unit index to byte length: replaces the encoded unit body (the commit never parses unit bytes). */
    sizes?: ReadonlyMap<number, number>
    /** Throws after the puts. */
    throwAfter?: boolean
    /** Catches and ignores every error `put` raises. */
    swallow?: boolean
    /** Overwrites each unit's buffer once its `put` resolved. */
    mutate?: boolean
}

function streamedRequest(extra: number, options: BuildOptions = {}): StreamedCommitRequest {
    return {
        newUnits: treeUnitCount(extra),
        label: 'import',
        force: true,
        carry: IMPORT_REPLACES_BASE,
        async build(context) {
            const built = buildTree(extra, context, 'streamed')
            const units = built.units.map((unit, i) => {
                const size = options.sizes?.get(i)
                return size === undefined ? unit : { key: unit.key, bytes: new Uint8Array(size).fill((i % 250) + 1) }
            })
            if (options.seen !== undefined) {
                options.seen.units.push(...units.map(unit => ({ key: unit.key, bytes: new Uint8Array(unit.bytes) })))
                options.seen.manifest = built.manifest.key
            }
            const putCount = options.putCount ?? units.length
            for (const unit of units.slice(0, putCount)) {
                if (options.swallow === true) {
                    try {
                        await context.put(unit)
                    } catch {
                        // A build that ignores the stop: the commit must still not land.
                    }
                } else {
                    await context.put(unit)
                }
                if (options.mutate === true) {
                    unit.bytes.fill(0xFF)
                }
            }
            if (options.throwAfter === true) {
                throw new Error('the build failed')
            }
            return { units: units.slice(putCount), manifest: built.manifest }
        },
    }
}

/** A whole-path request: the build returns every unit and nothing is put. */
function wholeRequest(extra: number, seen: Seen, label: CommitRequest['label'] = 'import'): CommitRequest {
    return {
        newUnits: treeUnitCount(extra),
        label,
        carry: IMPORT_REPLACES_BASE,
        build(context) {
            const built = buildTree(extra, context, 'whole')
            seen.units.push(...built.units.map(unit => ({ key: unit.key, bytes: new Uint8Array(unit.bytes) })))
            seen.manifest = built.manifest.key
            return built
        },
    }
}

async function setup(options: { faults?: BatchingFaults, withBatch?: boolean } = {}) {
    const raw = createMemoryBackend()
    const clock = createClock()
    const m0 = await seedStore(raw, testEnv(clock, 1))
    const batching = batchingBackend(raw, options)
    const committer = committerOf(batching.backend, clock, 100)
    return { raw, batching, committer, m0 }
}

function faultAt(ordinal: number, fault: UnitFault): BatchingFaults {
    return { byOrdinal: new Map([[ordinal, fault]]) }
}

function streamedOf(committer: Awaited<ReturnType<typeof setup>>['committer']) {
    return committer.commitStreamed as NonNullable<typeof committer.commitStreamed>
}

function committedOf(result: CommitResult): Extract<CommitResult, { status: 'committed' }> {
    expect(result.status).toBe('committed')
    if (result.status !== 'committed') {
        throw new Error(`Expected committed, got ${result.status}.`)
    }
    return result
}

function abandonedOf(result: CommitResult): Extract<CommitResult, { status: 'abandoned' }> {
    expect(result.status).toBe('abandoned')
    if (result.status !== 'abandoned') {
        throw new Error(`Expected abandoned, got ${result.status}.`)
    }
    expect(result.reason).toBe('upload-failed')
    return result
}

/** The call names with their sizes dropped: `putUnits(64, 448)` becomes `putUnits(64)`. */
function shapeOf(calls: string[]): string[] {
    return calls.map(call => call.replace(/^(putUnits\(\d+), \d+\)$/, '$1)'))
}

const streamedText = (key: string): string => `The unit ${key} was written but its flush failed or was not reported as done, so the commit was abandoned.`
const bulkText = (key: string): string => `The unit ${key} was written but its flush failed or was not reported as done, so the bulk commit was abandoned.`

/** After an abandoned import: the marker is gone, the base is current, and no unit call follows the stop. */
async function expectAbandonedState(h: Awaited<ReturnType<typeof setup>>, seen: Seen, written: number): Promise<void> {
    await laterMacrotask()
    const after = await parsedCommit(h.raw)
    expect(after.staging).toBeNull()
    expect(after.current?.key).toBe(h.m0)
    expect(h.batching.writes).toEqual(seen.units.slice(0, written).map(unit => unit.key))
    const calls = h.batching.calls()
    const lastPut = calls.reduce((last, call, i) => call.startsWith('put') ? i : last, -1)
    expect(calls.slice(lastPut + 1)).toEqual(['casCommit'])
    expect(calls.filter(call => call === 'casCommit')).toHaveLength(2)
    expect(calls.some(call => call === `putUnit(${seen.manifest})`)).toBe(false)
}

describe('a streamed commit on a backend that batches', () => {
    test('C1: 70 units are committed and every unit the manifest names reads back with its bytes', async () => {
        const h = await setup()
        const seen = newSeen()
        const committer = h.committer
        const result = committedOf(await streamedOf(committer)(await committer.readCommit(), streamedRequest(60, { seen })))
        expect(seen.units).toHaveLength(70)
        const read = await h.raw.readUnits([...seen.units.map(unit => unit.key), result.manifestKey])
        for (const unit of seen.units) {
            expect([...(read.get(unit.key) ?? [])]).toEqual([...unit.bytes])
        }
        await expectInvariant(h.raw)
    })

    test('C2: puts go as 64 then 6, the manifest alone after both resolved, and the final write after it', async () => {
        const h = await setup()
        const seen = newSeen()
        const committer = h.committer
        committedOf(await streamedOf(committer)(await committer.readCommit(), streamedRequest(60, { seen })))
        const manifestCall = `putUnit(${seen.manifest})`
        expect(shapeOf(h.batching.calls())).toEqual(['casCommit', 'putUnits(64)', 'putUnits(6)', manifestCall, 'casCommit'])
        const manifest = h.batching.log.find(entry => entry.call === manifestCall)
        expect(manifest?.written).toEqual(seen.units.map(unit => unit.key))
        const last = h.batching.log.at(-1)
        expect(last?.written).toEqual([...seen.units.map(unit => unit.key), seen.manifest])
        expect(h.batching.writes).toEqual([...seen.units.map(unit => unit.key), seen.manifest])
    })

    test.each(['error', 'exists', 'unflushed'] as const)('C3b: a %s at unit 67, in the barrier batch, abandons the commit with the streamed outcome', async (fault) => {
        const h = await setup({ faults: faultAt(67, fault) })
        const seen = newSeen()
        const committer = h.committer
        const result = abandonedOf(await streamedOf(committer)(await committer.readCommit(), streamedRequest(60, { seen })))
        if (fault === 'unflushed') {
            expect(result.cause.message).toBe(streamedText(seen.units[66].key))
            await expectAbandonedState(h, seen, 67)
        } else {
            expect(result.cause).toBeInstanceOf(fault === 'exists' ? Store2OverwriteRefusedError : Store2UnknownOutcomeError)
            await expectAbandonedState(h, seen, 66)
        }
    })

    test.each(['error', 'exists'] as const)('C3: a %s at unit 10 of the first batch abandons the commit; units 1 to 9 stay, the rest are never written', async (fault) => {
        const h = await setup({ faults: faultAt(10, fault) })
        const seen = newSeen()
        const committer = h.committer
        const result = abandonedOf(await streamedOf(committer)(await committer.readCommit(), streamedRequest(60, { seen })))
        expect(result.cause).toBeInstanceOf(fault === 'exists' ? Store2OverwriteRefusedError : Store2UnknownOutcomeError)
        await expectAbandonedState(h, seen, 9)
    })

    test('C4: an unflushed unit at 10 inside a put-triggered batch stops with the streamed text', async () => {
        const h = await setup({ faults: faultAt(10, 'unflushed') })
        const seen = newSeen()
        const committer = h.committer
        const result = abandonedOf(await streamedOf(committer)(await committer.readCommit(), streamedRequest(60, { seen })))
        expect(result.cause.message).toBe(streamedText(seen.units[9].key))
        await expectAbandonedState(h, seen, 10)
    })

    test('C5: a build that throws after 30 queued puts writes no unit; the build error wins and the marker is cleared', async () => {
        const h = await setup()
        const seen = newSeen()
        const committer = h.committer
        const error = await streamedOf(committer)(await committer.readCommit(), streamedRequest(60, { seen, putCount: 30, throwAfter: true })).catch((caught: unknown) => caught)
        expect(error).toBeInstanceOf(Store2BulkAbortError)
        const abort = error as Store2BulkAbortError
        expect((abort.original as Error).message).toBe('the build failed')
        expect(abort.cleared?.status).toBe('cleared')
        await laterMacrotask()
        expect(h.batching.writes).toEqual([])
        expect(h.batching.batches).toEqual([])
        expect((await parsedCommit(h.raw)).staging).toBeNull()
    })

    test('C5b: 70 puts and then a throw write exactly the 64 sent units, none after the marker is cleared', async () => {
        const h = await setup()
        const seen = newSeen()
        const committer = h.committer
        const error = await streamedOf(committer)(await committer.readCommit(), streamedRequest(60, { seen, putCount: 70, throwAfter: true })).catch((caught: unknown) => caught)
        expect(error).toBeInstanceOf(Store2BulkAbortError)
        await laterMacrotask()
        await laterMacrotask()
        expect(h.batching.writes).toEqual(seen.units.slice(0, 64).map(unit => unit.key))
        const lastClear = h.batching.log.filter(entry => entry.call === 'casCommit').at(-1)
        expect(lastClear?.written).toHaveLength(64)
        expect(h.batching.writes).toHaveLength(64)
    })

    test('C5c: a build that throws while a send is in flight lets that send land before the marker is cleared and queues nothing more', async () => {
        const h = await setup()
        const committer = h.committer
        const issued: string[] = []
        const error = await streamedOf(committer)(await committer.readCommit(), {
            newUnits: treeUnitCount(80),
            label: 'import',
            force: true,
            carry: IMPORT_REPLACES_BASE,
            async build(context) {
                const built = buildTree(80, context, 'streamed')
                issued.push(...built.units.map(unit => unit.key))
                // Not awaited: the 64th put starts a send that is still in flight when the build throws.
                void Promise.allSettled(built.units.slice(0, 70).map(unit => context.put(unit)))
                throw new Error('the build failed')
            },
        }).catch((caught: unknown) => caught)
        expect(error).toBeInstanceOf(Store2BulkAbortError)
        await laterMacrotask()
        await laterMacrotask()
        const lastClear = h.batching.log.filter(entry => entry.call === 'casCommit').at(-1)
        expect(h.batching.writes).toEqual(issued.slice(0, 64))
        expect(lastClear?.written).toEqual(issued.slice(0, 64))
        expect((await parsedCommit(h.raw)).staging).toBeNull()
    })

    test('C7: five 0.6 MiB units, 70 small ones and one unit above the byte cap stay within both caps and keep their order', async () => {
        const h = await setup()
        const seen = newSeen()
        const medium = Math.floor(0.6 * 1024 * 1024)
        const sizes = new Map<number, number>([[3, medium], [10, medium], [20, medium], [21, medium], [50, medium], [60, PUT_UNITS_MAX_BYTES + 1]])
        const committer = h.committer
        const result = committedOf(await streamedOf(committer)(await committer.readCommit(), streamedRequest(66, { seen, sizes })))
        expect(seen.units).toHaveLength(76)
        const sent = new Map(h.batching.batches.map((keys, i) => [i, keys]))
        for (const [i, keys] of sent) {
            expect(keys.length).toBeLessThanOrEqual(PUT_UNITS_MAX)
            const bytes = keys.reduce((sum, key) => sum + (seen.units.find(unit => unit.key === key)?.bytes.byteLength ?? 0), 0)
            expect(bytes, `batch ${i}`).toBeLessThanOrEqual(PUT_UNITS_MAX_BYTES)
        }
        expect(h.batching.writes).toEqual([...seen.units.map(unit => unit.key), result.manifestKey])
        expect(h.batching.calls().filter(call => call === `putUnit(${seen.units[60].key})`)).toHaveLength(1)
    })

    test('C8: a build that swallows the stop raised inside put is still abandoned', async () => {
        const h = await setup({ faults: faultAt(10, 'exists') })
        const seen = newSeen()
        const committer = h.committer
        const result = abandonedOf(await streamedOf(committer)(await committer.readCommit(), streamedRequest(60, { seen, swallow: true })))
        expect(result.cause).toBeInstanceOf(Store2OverwriteRefusedError)
        await expectAbandonedState(h, seen, 9)
    })

    test('C10: changing each unit buffer after its put resolved changes no committed unit', async () => {
        const h = await setup()
        const seen = newSeen()
        const committer = h.committer
        committedOf(await streamedOf(committer)(await committer.readCommit(), streamedRequest(60, { seen, mutate: true })))
        const read = await h.raw.readUnits(seen.units.map(unit => unit.key))
        for (const unit of seen.units) {
            expect([...(read.get(unit.key) ?? [])]).toEqual([...unit.bytes])
        }
    })
})

/** A whole-path import of 130 declared units: 129 tail units plus the manifest, so the tail is sent as 64, 64 and 1. */
const WHOLE_EXTRA = 119

describe('the tail of a bulk commit on a backend that batches', () => {
    test('C6: a whole-path bulk commit sends its 129 tail units as 64, 64 and 1 and puts the manifest alone after them', async () => {
        const h = await setup()
        const seen = newSeen()
        const committer = h.committer
        committedOf(await committer.commit(await committer.readCommit(), wholeRequest(WHOLE_EXTRA, seen)))
        expect(seen.units).toHaveLength(129)
        expect(shapeOf(h.batching.calls())).toEqual(['casCommit', 'putUnits(64)', 'putUnits(64)', 'putUnits(1)', `putUnit(${seen.manifest})`, 'casCommit'])
        expect(h.batching.log.find(entry => entry.call === `putUnit(${seen.manifest})`)?.written).toEqual(seen.units.map(unit => unit.key))
        await expectInvariant(h.raw)
    })

    test('C6: commitHeld sends its tail as 64, 64 and 1 and puts the manifest alone after them', async () => {
        const h = await setup()
        const seen = newSeen()
        const committer = h.committer
        const opened = await committer.openHeldBulk?.(await committer.readCommit(), { label: 'restore' })
        expect(opened?.status).toBe('opened')
        if (opened?.status !== 'opened') {
            return
        }
        const commitHeld = committer.commitHeld as NonNullable<typeof committer.commitHeld>
        committedOf(await commitHeld(opened.held, opened.read, wholeRequest(WHOLE_EXTRA, seen, 'restore')))
        expect(shapeOf(h.batching.calls())).toEqual(['casCommit', 'putUnits(64)', 'putUnits(64)', 'putUnits(1)', `putUnit(${seen.manifest})`, 'casCommit'])
        await expectInvariant(h.raw)
    })

    test.each(['error', 'exists', 'unflushed'] as const)('C3c: a %s at unit 70, in the second tail batch of a whole-path bulk commit, abandons it with the bulk outcome', async (fault) => {
        const h = await setup({ faults: faultAt(70, fault) })
        const seen = newSeen()
        const committer = h.committer
        const result = abandonedOf(await committer.commit(await committer.readCommit(), wholeRequest(WHOLE_EXTRA, seen)))
        if (fault === 'unflushed') {
            expect(result.cause.message).toBe(bulkText(seen.units[69].key))
            await expectAbandonedState(h, seen, 70)
        } else {
            expect(result.cause).toBeInstanceOf(fault === 'exists' ? Store2OverwriteRefusedError : Store2UnknownOutcomeError)
            await expectAbandonedState(h, seen, 69)
        }
    })

    test.each(['error', 'unflushed'] as const)('C3d: a %s in the last tail batch of commitHeld abandons it with the bulk outcome', async (fault) => {
        const h = await setup({ faults: faultAt(129, fault) })
        const seen = newSeen()
        const committer = h.committer
        const opened = await committer.openHeldBulk?.(await committer.readCommit(), { label: 'restore' })
        expect(opened?.status).toBe('opened')
        if (opened?.status !== 'opened') {
            return
        }
        const commitHeld = committer.commitHeld as NonNullable<typeof committer.commitHeld>
        const result = abandonedOf(await commitHeld(opened.held, opened.read, wholeRequest(WHOLE_EXTRA, seen, 'restore')))
        if (fault === 'unflushed') {
            expect(result.cause.message).toBe(bulkText(seen.units[128].key))
            await expectAbandonedState(h, seen, 129)
        } else {
            expect(result.cause).toBeInstanceOf(Store2UnknownOutcomeError)
            await expectAbandonedState(h, seen, 128)
        }
    })
})

describe('a backend without putUnits', () => {
    test('C9: the streamed call sequence is one awaited putUnit per unit, the manifest last, as without batching', async () => {
        const raw = createMemoryBackend()
        const clock = createClock()
        await seedStore(raw, testEnv(clock, 1))
        const wrapped = hooked(raw)
        expect('putUnits' in wrapped.backend).toBe(false)
        const committer = committerOf(wrapped.backend, clock, 100)
        const seen = newSeen()
        committedOf(await streamedOf(committer)(await committer.readCommit(), streamedRequest(10, { seen, putCount: 4 })))
        expect(wrapped.log).toEqual(['readCommit', 'casCommit', 'readCommit', ...Array<string>(treeUnitCount(10)).fill('putUnit'), 'casCommit'])
    })

    test('C9: a whole-path bulk commit and commitHeld write one putUnit per unit and then the final write', async () => {
        const raw = createMemoryBackend()
        const clock = createClock()
        await seedStore(raw, testEnv(clock, 1))
        const wrapped = hooked(raw)
        const committer = committerOf(wrapped.backend, clock, 100)
        const seen = newSeen()
        wrapped.log.length = 0
        committedOf(await committer.commit(await committer.readCommit(), wholeRequest(WHOLE_EXTRA, seen)))
        expect(wrapped.log).toEqual(['readCommit', 'casCommit', 'readCommit', ...Array<string>(treeUnitCount(WHOLE_EXTRA)).fill('putUnit'), 'casCommit'])
    })

    test('C9: a failing unit stops the streamed commit at that unit, as before', async () => {
        const backend = createMemoryBackend()
        const clock = createClock()
        await seedStore(backend, testEnv(clock, 1))
        let puts = 0
        const spy: Store2Backend = {
            ...backend,
            putUnit: (key, bytes) => {
                puts++
                return puts === 3 ? Promise.reject(new Store2OverwriteRefusedError(key)) : backend.putUnit(key, bytes)
            },
        }
        const committer = committerOf(spy, clock, 100)
        const result = abandonedOf(await streamedOf(committer)(await committer.readCommit(), streamedRequest(10, { putCount: 6 })))
        expect(result.cause).toBeInstanceOf(Store2OverwriteRefusedError)
        expect(puts).toBe(3)
    })
})
