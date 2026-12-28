/**
 * Which page gets the tool seams at its boot. REAL: the boot module, the claim port over the state chain. MOCKED: the byte
 * store, the platform transport kind, the native sync answer, the runner module (a spy that keeps what it was given), the
 * tool loop and the report module.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'
import { rig } from './scheduledRunRig'

const h = vi.hoisted(() => ({
    kind: 'desktop',
    sync: 'dormant',
    created: [] as Array<Record<string, unknown>>,
    loopFor: vi.fn(async (_run: unknown, _open?: unknown) => null),
    report: vi.fn(async (_report: unknown) => { }),
    apply: vi.fn((_report: unknown) => Promise.resolve()),
    pagePause: { seam: 'desktop' },
}))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()), transportKind: () => h.kind }))
vi.mock('src/ts/android/schedHost', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/android/schedHost')>()), nativeSyncState: async () => h.sync }))
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../scheduledRun', () => ({
    createPageScheduledRunner: (_port: unknown, overrides: Record<string, unknown>) => {
        h.created.push(overrides)
        return { start: async () => { }, stop: () => { }, trigger: async () => { } }
    },
}))
vi.mock('../unattendedRun', () => ({ unattendedLoopFor: h.loopFor }))
vi.mock('../desktopPauses', () => ({ createDesktopPagePause: () => h.pagePause }))
vi.mock('../scheduleToolReport', () => ({ reportPageRun: h.report }))
vi.mock('../runCardApply', () => ({ applyRunCards: h.apply }))

import { DBState } from '../../../../stores.svelte'
import type { Database } from '../../../../storage/database.svelte'
import { openRunFolders } from '../runFolderGrants'
import { resetScheduleClaimsForTests } from '../scheduleClaimRegistry'
import { resetScheduleRunEventsForTests } from '../scheduleRunEvents'
import { resetScheduledRunBootForTests, scheduledRunsAtBoot } from '../scheduledRunBoot'
import { SCHEDULE_STATE_KEY, resetScheduleStateForTests } from '../scheduleState'

let store: MemoryByteStore

beforeEach(() => {
    ;(DBState as unknown as { db: Database }).db = { utilitySchedules: [] } as unknown as Database
    store = createMemoryByteStore()
    store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, runs: { on: true } })))
    rig.store = store
    rig.kind = 'tauri'
    h.created = []
    h.loopFor.mockClear()
    h.report.mockClear()
    h.apply.mockReset().mockImplementation(() => Promise.resolve())
    resetScheduleStateForTests()
    resetScheduleClaimsForTests()
    resetScheduleRunEventsForTests()
    resetScheduledRunBootForTests()
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('T3: the desktop boot', () => {
    test('hands the runner the tool loop, the page report and the pauses, each loaded when a run asks', async () => {
        h.kind = 'desktop'
        await scheduledRunsAtBoot()

        expect(h.created).toHaveLength(1)
        const seams = h.created[0] as { loopFor: (run: unknown) => Promise<unknown>, pageReport: (report: unknown) => Promise<void>, pagePause: unknown, nodeRunner?: unknown }
        expect(Object.keys(seams).sort()).toEqual(['loopFor', 'pagePause', 'pageReport'])
        expect(seams.pagePause).toBe(h.pagePause)
        expect(h.loopFor).not.toHaveBeenCalled()
        await seams.loopFor({ id: 'r1' })
        await seams.pageReport({ run: 'sched-1' })
        expect(h.loopFor).toHaveBeenCalledWith({ id: 'r1' }, openRunFolders)
        expect(h.report).toHaveBeenCalledWith({ run: 'sched-1' })
    })

    test('the page report starts the cards and does not wait for them; a failing apply is not an unhandled rejection', async () => {
        h.kind = 'desktop'
        await scheduledRunsAtBoot()
        const seams = h.created[0] as { pageReport: (report: unknown) => Promise<void> }
        let release: () => void = () => { }
        h.apply.mockImplementation(() => new Promise<void>((resolve) => { release = resolve }))

        await seams.pageReport({ run: 'sched-1', replied: true })

        await vi.waitFor(() => expect(h.apply).toHaveBeenCalledWith({ run: 'sched-1', replied: true }))
        expect(h.report).toHaveBeenCalledWith({ run: 'sched-1', replied: true })
        release()
        const logged = vi.spyOn(console, 'error').mockImplementation(() => { })
        h.apply.mockImplementation(() => Promise.reject(new Error('boom')))
        await seams.pageReport({ run: 'sched-2', replied: true })
        await vi.waitFor(() => expect(logged).toHaveBeenCalled())
    })

    test.each(['dormant', 'unavailable'])('Android with a %s host boots the state-file path with no seams', async (sync) => {
        h.kind = 'android'
        h.sync = sync
        await scheduledRunsAtBoot()

        expect(h.created).toEqual([{}])
    })
})
