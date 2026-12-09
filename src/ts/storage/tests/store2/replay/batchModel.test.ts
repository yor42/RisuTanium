// @vitest-environment node
/**
 * The disk model of the batched unit write (`batchModel.ts`) against the shared fixture (`stepTraces` of
 * `store2PutBatchCases.json`, the same entries the Rust test asserts for `perFile`), and its durability and restart
 * semantics. The fixture tests are the evidence that the model's sync points are the fixture's; the semantics tests are
 * what each step makes durable.
 */
import { describe, expect, test } from 'vitest'
import table from '../../store2PutBatchCases.json'
import type { UnitBatchOutcome } from 'src/ts/storage/store/contract'
import { isTraceEntry, traceEntriesOf, type BatchFault, type BatchMode } from './batchModel'
import { createTauriSemanticStore } from './tauriSemanticStore'

const entries = traceEntriesOf(table.stepTraces.entries)

function bytesOf(key: string): Uint8Array {
    return new TextEncoder().encode(`bytes of ${key}`)
}

function storeFor(mode: BatchMode, options: { fresh?: boolean, existing?: readonly string[], fault?: BatchFault | null } = {}) {
    const fake = createTauriSemanticStore({ batch: { mode, fault: options.fault ?? null } })
    if (options.fresh !== true) {
        // The directory exists before the call: it holds a file of an earlier commit.
        fake.plant('store2/zz-earlier', bytesOf('earlier'))
    }
    for (const key of options.existing ?? []) {
        fake.plant(key, bytesOf(key))
    }
    return fake
}

async function put(fake: ReturnType<typeof storeFor>, keys: readonly string[]): Promise<UnitBatchOutcome[]> {
    const write = fake.store.writeUnitBatch
    if (write === undefined) {
        throw new Error('The store offers no writeUnitBatch.')
    }
    return write.call(fake.store, keys.map((key) => ({ key, bytes: bytesOf(key) })))
}

describe('the disk model replays the shared fixture', () => {
    test('the fixture has both modes', () => {
        expect(new Set(entries.map((entry) => entry.mode))).toEqual(new Set(['perFile', 'step2']))
    })

    test.each(entries.map((entry) => [entry.name, entry] as const))('%s: steps and outcomes equal the fixture', async (_name, entry) => {
        const fake = storeFor(entry.mode, { fresh: entry.freshStore2 === true, existing: entry.existing, fault: entry.fault ?? null })
        const outcomes = await put(fake, entry.units)
        expect(fake.batch.lastTrace()).toEqual(entry.steps)
        expect(outcomes.map((outcome) => outcome.k === 'error' ? { k: 'error' } : outcome)).toEqual(
            entry.outcomes.map((outcome) => outcome.k === 'error' ? { k: 'error' } : outcome),
        )
        // A failed unit leaves no temp behind.
        expect(fake.batch.temps()).toEqual([])
    })
})

describe('what a step makes durable', () => {
    test('perFile: every unit is durable at its reply', async () => {
        const fake = storeFor('perFile')
        await put(fake, ['store2/a', 'store2/b', 'store2/c'])
        expect(fake.batch.pending()).toEqual([])
        expect(fake.restart(true)).toEqual([])
        expect(fake.list('store2/').sort()).toEqual(['store2/a', 'store2/b', 'store2/c', 'store2/zz-earlier'])
    })

    test('a boundary before the first directory sync: a power loss drops every renamed name and leaves its temp until boot sweeps it', async () => {
        const fake = storeFor('step2')
        fake.batch.config.onBoundary = (boundary) => {
            if (boundary.step?.op === 'sync_dir') {
                throw new Error('crash')
            }
        }
        await expect(put(fake, ['store2/a', 'store2/b'])).rejects.toThrow('crash')
        expect(fake.batch.pending()).toEqual(['store2/a', 'store2/b'])
        expect(fake.list('store2/').sort()).toEqual(['store2/a', 'store2/b', 'store2/zz-earlier'])
        fake.batch.config.sweep = false
        expect(fake.restart(true)).toEqual(['store2/a', 'store2/b'])
        expect(fake.list('store2/')).toEqual(['store2/zz-earlier'])
        // Each dropped rename left the temp whose data an fsync covered.
        expect(fake.batch.temps()).toHaveLength(2)
    })

    test('a kill, not a power loss, keeps what the page cache held, and boot sweeps temps', async () => {
        const fake = storeFor('step2')
        fake.batch.config.onBoundary = (boundary) => {
            if (boundary.step?.op === 'rename' && boundary.step.path === 'store2/b') {
                throw new Error('crash')
            }
        }
        await expect(put(fake, ['store2/a', 'store2/b'])).rejects.toThrow('crash')
        // a was renamed; b's temp is still a temp.
        expect(fake.batch.temps()).toHaveLength(1)
        expect(fake.restart(false)).toEqual([])
        expect(fake.list('store2/').sort()).toEqual(['store2/a', 'store2/zz-earlier'])
        expect(fake.batch.temps()).toEqual([])
    })

    test('the boot sweep is the model: without it a temp stays', async () => {
        const fake = storeFor('perFile')
        fake.batch.config.sweep = false
        fake.batch.config.onBoundary = (boundary) => {
            if (boundary.step?.op === 'rename') {
                throw new Error('crash')
            }
        }
        await expect(put(fake, ['store2/a'])).rejects.toThrow('crash')
        fake.restart(false)
        expect(fake.batch.temps()).toHaveLength(1)
        fake.batch.sweepTemps()
        expect(fake.batch.temps()).toEqual([])
    })

    test('a new directory whose entry in its parent was never synced takes its units with it', async () => {
        const fake = storeFor('perFile', { fresh: true })
        fake.batch.config.onBoundary = (boundary) => {
            // After store2's own sync, before the data root's.
            if (boundary.step?.op === 'sync_dir' && boundary.step.path === '.') {
                throw new Error('crash')
            }
        }
        await expect(put(fake, ['store2/a'])).rejects.toThrow('crash')
        expect(fake.list('store2/')).toEqual(['store2/a'])
        expect(fake.restart(true)).toEqual(['store2/a'])
        expect(fake.list('store2/')).toEqual([])
    })

    async function crashBetweenDirectorySyncs(coversAll: boolean) {
        const fake = storeFor('step2')
        fake.batch.config.syncDirCoversAll = coversAll
        fake.batch.config.onBoundary = (boundary) => {
            // After the sync of store2, before the sync of store2/sub.
            if (boundary.step?.op === 'sync_dir' && boundary.step.path === 'store2/sub') {
                throw new Error('crash')
            }
        }
        await expect(put(fake, ['store2/a', 'store2/sub/b'])).rejects.toThrow('crash')
        return fake
    }

    test('a directory sync makes durable the entries of its own directory only', async () => {
        const fake = await crashBetweenDirectorySyncs(false)
        expect(fake.batch.lastTrace().map((step) => step.op)).toEqual(['is_file', 'create_synced', 'rename', 'is_file', 'create_synced', 'rename', 'sync_dir'])
        expect(fake.batch.pending()).toEqual(['store2/sub/b'])
        const dropped = fake.restart(true)
        expect(dropped).toContain('store2/sub/b')
        expect(dropped).not.toContain('store2/a')
    })

    test('the model that lets a directory sync cover every directory is told apart by the same scenario', async () => {
        const broken = await crashBetweenDirectorySyncs(true)
        // The assertion of the test above fails on this model: store2/sub/b already counts as durable.
        expect(broken.batch.pending()).toEqual([])
        expect(broken.batch.pending()).not.toEqual(['store2/sub/b'])
    })

    test('a batch whose first unit fails before any rename runs no directory sync', async () => {
        const fake = storeFor('step2', { fault: { step: 'create_synced', nth: 1 } })
        const outcomes = await put(fake, ['store2/sub/a', 'store2/b'])
        expect(outcomes.map((outcome) => outcome.k)).toEqual(['error', 'skipped'])
        expect(fake.batch.lastTrace().some((step) => step.op === 'sync_dir')).toBe(false)
    })

    test('the fixture boundary guard accepts every entry and names a malformed one', () => {
        expect(table.stepTraces.entries.every(isTraceEntry)).toBe(true)
        const broken = { ...table.stepTraces.entries[0], steps: [{ op: 'fsync', path: 'x' }] }
        expect(isTraceEntry(broken)).toBe(false)
        expect(() => traceEntriesOf([{ ...table.stepTraces.entries[0] }, broken])).toThrow(/entry 1/)
        expect(isTraceEntry({ ...table.stepTraces.entries[0], mode: 'batch' })).toBe(false)
        expect(isTraceEntry(null)).toBe(false)
    })

    test('a seeded restart drops a subset: different seeds drop different sets, one seed always the same', async () => {
        const keys = Array.from({ length: 12 }, (_, i) => `store2/u${i.toString().padStart(2, '0')}`)
        const dropsOf = async (seed: number): Promise<string[]> => {
            const fake = storeFor('step2')
            fake.batch.config.onBoundary = (boundary) => {
                if (boundary.step?.op === 'sync_dir') {
                    throw new Error('crash')
                }
            }
            await expect(put(fake, keys)).rejects.toThrow('crash')
            return fake.restart(true, seed)
        }
        const seen = new Set<string>()
        for (let seed = 1; seed <= 8; seed++) {
            const first = await dropsOf(seed)
            expect(await dropsOf(seed)).toEqual(first)
            seen.add(first.join(','))
            expect(first.length).toBeLessThan(keys.length)
        }
        expect(seen.size).toBeGreaterThan(1)
    })

    test('data no fsync covered is dropped to zero or half length, and a covered one is not', async () => {
        const keys = Array.from({ length: 10 }, (_, i) => `store2/d${i}`)
        const fake = storeFor('perFile')
        fake.batch.config.fsyncData = false
        // The names are durable (a directory sync per unit); the data is not.
        await put(fake, keys)
        expect(fake.batch.pending()).toEqual([...keys].sort())
        fake.restart(true, 3)
        const lengths = keys.map((key) => fake.peek(key)?.length)
        const full = bytesOf(keys[0]).length
        expect(lengths.some((length) => length === 0)).toBe(true)
        expect(lengths.some((length) => length === full >> 1)).toBe(true)
        expect(lengths.every((length) => length === 0 || length === full >> 1 || length === full)).toBe(true)
        // Control: with the fsync the same run keeps every byte.
        const sound = storeFor('perFile')
        await put(sound, keys)
        sound.restart(true, 3)
        expect(keys.every((key) => sound.peek(key)?.length === full)).toBe(true)
    })

    test('replyEarly leaves the directory syncs queued: a power loss before them drops names the reply called flushed', async () => {
        const fake = storeFor('step2')
        fake.batch.config.replyEarly = true
        expect(await put(fake, ['store2/a', 'store2/b'])).toEqual([{ k: 'ok', flushed: true }, { k: 'ok', flushed: true }])
        expect(fake.batch.pending()).toEqual(['store2/a', 'store2/b'])
        fake.batch.flushDeferred()
        expect(fake.batch.pending()).toEqual([])
    })

    test('a batch refuses a key outside store2/ and a repeated key, and applies nothing', async () => {
        const fake = storeFor('perFile')
        await expect(put(fake, ['store2/a', 'other/b'])).rejects.toThrow()
        await expect(put(fake, ['store2/a', 'store2/a'])).rejects.toThrow()
        expect(fake.list('store2/')).toEqual(['store2/zz-earlier'])
    })

    test('a removal by the store ends the key\'s volatile state', async () => {
        const fake = storeFor('step2')
        fake.batch.config.replyEarly = true
        await put(fake, ['store2/a'])
        fake.remove('store2/a')
        expect(fake.batch.pending()).toEqual([])
    })
})
