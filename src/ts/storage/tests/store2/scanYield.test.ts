// @vitest-environment node
/**
 * The opt-in scan yields of the startup clean-up, seen from the collector pass and from the manual entry. A pass given a
 * `scanBudget` returns what it returns without one and removes the same keys in the same batches, and no scan yield runs
 * inside a protected run (a stop check and the delete it guards). The manual clean-up is handed no budget.
 *
 * A budget here is always elapsed, so every `maybeYield` yields; a yield is one entry of the trace. The backend is a
 * memory backend, so nothing here says anything about a native store.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'

const sweep = vi.hoisted(() => ({ env: null as unknown }))

// The runner's default trigger drags in the whole save loop; no case here starts one.
vi.mock(import('src/ts/process/memory/putBackQuiet'), () => ({
    startQuietTrigger: () => { throw new Error('The real quiet trigger is not used in this test.') },
}) as unknown as typeof import('src/ts/process/memory/putBackQuiet'))

// The manual clean-up's own round is replaced by a recorder of the environment it was handed.
vi.mock('src/ts/storage/store2/sweep/run', async importOriginal => ({
    ...await importOriginal<typeof import('src/ts/storage/store2/sweep/run')>(),
    runAssetSweep: async (env: unknown) => {
        sweep.env = env
        return { status: 'skipped' }
    },
}))

import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { createYieldBudget, type YieldBudget } from 'src/ts/storage/saveYield'
import { createMemoryBackend, REMOVE_BATCH_MAX, type Store2Backend } from 'src/ts/storage/store2/backend'
import { encodeUnit, newUnitKey, UNIT_TYPE } from 'src/ts/storage/store2/format'
import { gcPass, type GcResult } from 'src/ts/storage/store2/gc/pass'
import { resetMaintenanceForTests, runManualCleanUp, type SweepPageFacts } from 'src/ts/storage/store2/maintenance'
import { Store2Session } from 'src/ts/storage/store2/session'
import { createClock, seedStore, testEnv } from './commitFixtures'
import { flushConfirming } from './flushConfirmBackend'

afterEach(() => {
    vi.unstubAllGlobals()
    resetPageStorageModeForTests()
    resetMaintenanceForTests()
})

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

const ORPHANS = 60

interface GcRun {
    result: GcResult
    removed: unknown[][]
    trace: string[]
}

/** One collector pass over a seeded store holding `ORPHANS` unnamed units, with or without a scan budget. */
async function gcRun(budgeted: boolean): Promise<GcRun> {
    const env = testEnv(createClock(), 4242)
    const backend: Store2Backend = createMemoryBackend()
    await seedStore(backend, env)
    for (let n = 0; n < ORPHANS; n++) {
        const key = newUnitKey(env)
        await backend.putUnit(key, encodeUnit(UNIT_TYPE.preset, { v: 1, orphan: key }))
    }
    const trace: string[] = []
    const removed: unknown[][] = []
    traceOps(backend, trace)
    const removeBatch = backend.removeBatch.bind(backend)
    backend.removeBatch = (...args: Parameters<Store2Backend['removeBatch']>) => {
        removed.push(args)
        return removeBatch(...args)
    }
    const result = await gcPass({
        backend,
        kind: 'tauri',
        idleReason: () => null,
        shouldStop: () => {
            trace.push('stop')
            return false
        },
        scanBudget: budgeted ? elapsedBudget(trace) : undefined,
    })
    return { result, removed, trace }
}

describe('the collector pass with a scan budget', () => {
    test('E1: it returns the same result and removes the same keys in the same batches, and no yield follows a stop check', async () => {
        const plain = await gcRun(false)
        const budgeted = await gcRun(true)

        expect(plain.result).toEqual({ status: 'done', deleted: ORPHANS, batches: Math.ceil(ORPHANS / REMOVE_BATCH_MAX) })
        expect(plain.result.status === 'done' && plain.result.batches).toBeGreaterThan(2)
        expect(budgeted.result).toEqual(plain.result)
        expect(budgeted.removed).toEqual(plain.removed)
        expect(plain.trace.filter(event => event === 'yield')).toEqual([])
        expect(budgeted.trace.filter(event => event === 'yield').length).toBeGreaterThan(0)
        expect(budgeted.trace.filter(event => event === 'stop').length).toBeGreaterThan(2)
        // The next event after a stop check is never a yield.
        for (const [index, event] of budgeted.trace.entries()) {
            if (event === 'stop') {
                let next = index + 1
                while (budgeted.trace[next] === 'stop') {
                    next += 1
                }
                expect(budgeted.trace[next], `after the stop check at ${index}`).not.toBe('yield')
            }
        }
        const firstRemoval = budgeted.trace.indexOf('op:removeBatch')
        expect(firstRemoval).toBeGreaterThan(0)
        expect(budgeted.trace.lastIndexOf('yield'), 'every scan yield comes before the first removal').toBeLessThan(firstRemoval)
    })
})

describe('the manual clean-up', () => {
    test('O1: it hands the asset round no scan budget and never yields to the event loop', async () => {
        const yielded = vi.fn(async () => {})
        vi.stubGlobal('scheduler', { yield: yielded })
        setPageStorageMode({ kind: 'store2' })
        const backend = createMemoryBackend()
        await seedStore(backend, testEnv(createClock(), 3))
        const session = await Store2Session.open(createMemoryByteStore(), { kind: 'tauri', backend: flushConfirming(backend).backend, upstreamMainFile: async () => false })
        const facts: SweepPageFacts = {
            residentRefs: () => [], writtenCount: () => 0, writtenThisPage: () => [], peers: async () => 'alone',
            shouldStop: () => false, release: () => { }, hold: remove => remove(),
        }
        vi.spyOn(console, 'info').mockImplementation(() => { })

        const outcome = await runManualCleanUp({ progress: vi.fn(), confirm: vi.fn(async () => true) }, { session: () => session, store: async () => createMemoryByteStore(), sweepFacts: facts })

        expect(outcome.status).toBe('ended')
        expect(sweep.env).not.toBeNull()
        expect(sweep.env).not.toHaveProperty('scanBudget')
        expect(yielded).not.toHaveBeenCalled()
    })
})
