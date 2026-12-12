// @vitest-environment node
/**
 * The startup maintenance step carries MEASURE-only boot marks (#1761): its start, the end of each of the four parts and its
 * end, in that order, so a device run can read the step's wall time and per-part cost. The marks change no behaviour: the
 * step still runs the same parts in the same order.
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/process/memory/putBackQuiet'), () => ({
    startQuietTrigger: () => { throw new Error('The real quiet trigger is not used in this test.') },
}) as unknown as typeof import('src/ts/process/memory/putBackQuiet'))

import { BOOT_MARK_PREFIX } from 'src/ts/bootMarks'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { getStartupCleanup, resetStartupCleanupForTests } from 'src/ts/storage/startupCleanupState'
import { createMemoryBackend } from 'src/ts/storage/store2/backend'
import { resetMaintenanceForTests, startStore2Maintenance, type InlayPageFacts, type MaintenanceEnv, type SweepPageFacts } from 'src/ts/storage/store2/maintenance'
import type { AutoGcFacts } from 'src/ts/storage/store2/gc/autoGc'
import { Store2Session } from 'src/ts/storage/store2/session'
import { createClock, seedStore, testEnv } from './commitFixtures'
import { flushConfirming } from './flushConfirmBackend'

const noStore: MaintenanceEnv = { store: async () => createMemoryByteStore(), listBackupTimes: async () => [] }
const QUIET_GC: AutoGcFacts = {
    isBusy: () => true, saveLoopParked: () => false, isSaveClean: () => true, restoreInProgress: () => false,
    peers: async () => 'alone', ownBase: () => null,
}
const QUIET_SWEEP: SweepPageFacts = {
    residentRefs: () => [], writtenCount: () => 0, writtenThisPage: () => [], peers: async () => 'alone',
    shouldStop: () => true, release: () => {}, hold: remove => remove(),
}
const QUIET_INLAYS: InlayPageFacts = {
    shouldStop: () => true, saveMarks: () => 0, writtenThisPage: () => false, legacyInlayIds: async () => [],
    residentInlays: async () => null, lock: (_id, work) => work(),
}

beforeEach(() => {
    resetPageStorageModeForTests()
    resetStartupCleanupForTests()
    resetMaintenanceForTests()
    setPageStorageMode({ kind: 'store2' })
    performance.clearMarks()
})
afterEach(() => performance.clearMarks())

function maintenanceMarks(): string[] {
    return performance.getEntriesByType('mark').map(entry => entry.name).filter(name => name.startsWith(BOOT_MARK_PREFIX + 'maintenance-')).map(name => name.slice(BOOT_MARK_PREFIX.length))
}

test('the maintenance step records its start, each part end and its end, in order', async () => {
    const clock = createClock()
    const backend = createMemoryBackend()
    await seedStore(backend, testEnv(clock, 3))
    const session = await Store2Session.open(createMemoryByteStore(), { kind: 'tauri', backend: flushConfirming(backend).backend, upstreamMainFile: async () => false })
    let fire: () => void = () => { throw new Error('not started') }
    startStore2Maintenance(noStore, {
        session: () => session,
        startTrigger: run => { fire = run; return { arm: () => {}, stop: () => {} } },
        deletion: vi.fn(async () => ({ status: 'completed' as const, deleted: 0, abandoned: 0, flushed: undefined })),
        gcPageFacts: QUIET_GC, sweepFacts: QUIET_SWEEP, inlayFacts: QUIET_INLAYS,
    })
    fire()
    await vi.waitFor(() => expect(getStartupCleanup()).not.toBeNull())
    await getStartupCleanup()

    expect(maintenanceMarks()).toEqual(['maintenance-start', 'maintenance-deletion-end', 'maintenance-gc-end', 'maintenance-sweep-end', 'maintenance-end'])
})