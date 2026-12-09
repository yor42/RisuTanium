// @vitest-environment node
/**
 * One case per row of the crash-window tables (PLAN 2.2 Step 1, 2.3 Step 2, 2.4 Step 3), driven by the shared fixture
 * (`stepTraces` of `store2PutBatchCases.json`) wherever the row is a single batch call, and by the real producers
 * (`batchReplay.test.ts`) where the row is a page-level moment (between batches, the manifest, C).
 *
 * Every fixture entry is replayed with a crash at every boundary of its call, under a kill and under power losses that
 * drop everything and a seeded subset; after each restart no final name holds torn bytes and no temp remains. The closing
 * test fails when a fixture entry was never exercised, so no entry is dead.
 */
import { describe, expect, test } from 'vitest'
import table from '../../store2PutBatchCases.json'
import type { BatchFault, BatchMode, BatchStep } from './batchModel'
import { createTauriSemanticStore, type TauriSemanticStore } from './tauriSemanticStore'

interface TraceEntry {
    name: string
    mode: BatchMode
    units: string[]
    existing?: string[]
    freshStore2?: boolean
    fault?: BatchFault
    outcomes: Array<{ k: string, flushed?: boolean }>
    steps: BatchStep[]
}

const entries = table.stepTraces.entries as unknown as TraceEntry[]
const exercised = new Set<string>()
const crashesFired = { count: 0 }

const earlier = 'store2/zz-earlier'

function bytesOf(key: string): Uint8Array {
    return new TextEncoder().encode(`bytes of ${key}`)
}

function rigFor(entry: TraceEntry): TauriSemanticStore {
    const fake = createTauriSemanticStore({ batch: { mode: entry.mode, fault: entry.fault ?? null } })
    if (entry.freshStore2 !== true) {
        fake.plant(earlier, bytesOf('earlier'))
    }
    for (const key of entry.existing ?? []) {
        fake.plant(key, bytesOf(key))
    }
    return fake
}

async function put(fake: TauriSemanticStore, keys: readonly string[]): Promise<Array<{ k: string, flushed?: boolean }>> {
    const write = fake.store.writeUnitBatch
    if (write === undefined) {
        throw new Error('The store offers no writeUnitBatch.')
    }
    return write.call(fake.store, keys.map((key) => ({ key, bytes: bytesOf(key) })))
}

/** What no restart may leave: a final name with torn bytes, or a temp. */
function tornOrTemp(fake: TauriSemanticStore, keys: readonly string[]): string[] {
    const found: string[] = []
    for (const key of keys) {
        const bytes = fake.peek(key)
        if (bytes !== null && new TextDecoder().decode(bytes) !== `bytes of ${key}`) {
            found.push(`${key} holds torn bytes`)
        }
    }
    for (const temp of fake.batch.temps()) {
        found.push(`${temp} remains`)
    }
    return found
}

interface Restart {
    drop: boolean
    seed?: number
}

const RESTARTS: readonly Restart[] = [{ drop: false }, { drop: true }, { drop: true, seed: 1 }, { drop: true, seed: 2 }, { drop: true, seed: 3 }]

describe('every fixture entry, crashed at every boundary of its call (rows 2.2 during unit k and 2.3 during the rename loop)', () => {
    test.each(entries.map((entry) => [entry.name, entry] as const))('%s', async (_name, entry) => {
        const dry = rigFor(entry)
        let total = 0
        dry.batch.config.onBoundary = () => { total++ }
        await put(dry, entry.units)
        // Every step of the fixture plus the reply boundary.
        expect(total).toBe(entry.steps.length + 1)
        exercised.add(entry.name)

        for (let at = 0; at < total; at++) {
            for (const restart of RESTARTS) {
                const fake = rigFor(entry)
                let fired = false
                let seen = 0
                fake.batch.config.onBoundary = () => {
                    if (seen++ === at) {
                        fired = true
                        throw new Error('crash')
                    }
                }
                await expect(put(fake, entry.units)).rejects.toThrow('crash')
                expect(fired).toBe(true)
                crashesFired.count++
                fake.restart(restart.drop, restart.seed)
                expect(tornOrTemp(fake, [...entry.units, ...(entry.existing ?? [])]), `boundary ${at}, ${JSON.stringify(restart)}`).toEqual([])
                // The earlier commit's file survives every restart.
                if (entry.freshStore2 !== true) {
                    expect(fake.peek(earlier)).not.toBeNull()
                }
                for (const key of entry.existing ?? []) {
                    expect(fake.peek(key), `${key} planted before the call`).not.toBeNull()
                }
            }
        }
    })

    test.each(entries.map((entry) => [entry.name, entry] as const))('%s: a unit the reply reported flushed survives a power loss', async (_name, entry) => {
        const fake = rigFor(entry)
        const outcomes = await put(fake, entry.units)
        const flushed = entry.units.filter((_, i) => outcomes[i].k === 'ok' && outcomes[i].flushed === true)
        fake.restart(true)
        for (const key of flushed) {
            expect(fake.peek(key), `${key} was reported flushed`).not.toBeNull()
        }
        expect(tornOrTemp(fake, entry.units)).toEqual([])
    })
})

describe('row 2.3: any subset of this batch\'s renames may be lost; a lost rename leaves a temp that boot sweeps', () => {
    const keys = Array.from({ length: 20 }, (_, i) => `store2/u${i.toString().padStart(2, '0')}`)

    test('a crash before the directory syncs: some seeds drop a proper subset, none leaves a temp or a torn name after boot', async () => {
        const sizes = new Set<number>()
        for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
            const fake = createTauriSemanticStore({ batch: { mode: 'step2' } })
            fake.plant(earlier, bytesOf('earlier'))
            fake.batch.config.onBoundary = (boundary) => {
                if (boundary.step?.op === 'sync_dir') {
                    throw new Error('crash')
                }
            }
            await expect(put(fake, keys)).rejects.toThrow('crash')
            crashesFired.count++
            const before = fake.list('store2/').length
            const dropped = fake.restart(true, seed)
            sizes.add(dropped.length)
            expect(fake.list('store2/').length).toBe(before - dropped.length)
            expect(tornOrTemp(fake, keys)).toEqual([])
        }
        // Different seeds drop different amounts, and not always everything or nothing.
        expect(sizes.size).toBeGreaterThan(2)
        expect([...sizes].some((size) => size > 0 && size < keys.length)).toBe(true)
    })

    test('after the reply the batch is as Step 1: nothing is lost by a power loss', async () => {
        const fake = createTauriSemanticStore({ batch: { mode: 'step2' } })
        fake.plant(earlier, bytesOf('earlier'))
        const outcomes = await put(fake, keys)
        expect(outcomes.every((outcome) => outcome.k === 'ok' && outcome.flushed === true)).toBe(true)
        expect(fake.restart(true)).toEqual([])
        expect(fake.list('store2/').sort()).toEqual([...keys, earlier].sort())
    })
})

describe('row 2.4: Step 3 torn temps before the data commit point are swept and visible to no reader', () => {
    test('a temp whose data no fsync covered is zero-length or half-length after a power loss, and boot removes it', async () => {
        for (const seed of [1, 2, 3, 4, 5, 6]) {
            const fake = createTauriSemanticStore({ batch: { mode: 'step2', fsyncData: false, sweep: false } })
            fake.plant(earlier, bytesOf('earlier'))
            fake.batch.config.onBoundary = (boundary) => {
                // The data commit point has not been reached: nothing has been renamed.
                if (boundary.step?.op === 'rename') {
                    throw new Error('crash')
                }
            }
            await expect(put(fake, ['store2/a'])).rejects.toThrow('crash')
            crashesFired.count++
            fake.restart(true, seed)
            expect(fake.list('store2/')).toEqual([earlier])
            expect(fake.batch.temps()).toHaveLength(1)
            fake.batch.sweepTemps()
            expect(fake.batch.temps()).toEqual([])
        }
    })
})

describe('no fixture entry is dead', () => {
    test('every stepTraces entry was exercised by the replay above, and the crashes fired', () => {
        expect(entries.length).toBe(14)
        expect([...exercised].sort()).toEqual(entries.map((entry) => entry.name).sort())
        expect(crashesFired.count).toBeGreaterThan(entries.length * RESTARTS.length)
    })
})
