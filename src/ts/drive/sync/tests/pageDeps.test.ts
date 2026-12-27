/**
 * The deps a Sync of this page is built from (#410 S7): the sandbox keeps its own values and restarts at once, a caller's
 * own question, quiet refusal and watch reach the hold, the committer and the run, and the pull guard by itself. The page
 * modules are recorders. Guards.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { busyKinds } from 'src/ts/process/memory/busyActions'
import { resetPluginStoreGateForTest, writePluginStore } from 'src/ts/plugins/pluginStoreGate'
import { resetRestoreInProgressForTests, restoreInProgress } from '../../restoreInProgress'
import { createPullGuard, syncPageDeps, type PageSyncOwn } from '../pageDeps'
import { clearLandedPageForTests, markLandedPageForTests } from '../pullCommit'
import type { PullDeps } from '../syncPull'

/** The calls into the page's modules, in order. */
const calls = vi.hoisted(() => [] as unknown[][])
const note = (...call: unknown[]): void => { calls.push(call) }
const push = vi.hoisted(() => ({ deps: null as unknown }))

vi.mock('src/ts/storage/store/appStore', () => ({
    getAppStoreKind: async () => 'tauri',
    getAppStore: async () => ({ openWriter: () => ({}) }),
}))
vi.mock('src/ts/storage/store2/bootActive', () => ({ getStore2BootSession: () => ({ backend: {}, committer: {}, reflush: null }) }))
vi.mock('src/ts/storage/tauriAssetBatch', () => ({ listAssetsSized: async () => [] }))
vi.mock('src/ts/process/files/inlayStore', () => ({ listAppInlayKeys: async () => ({ ids: [] }), readAppInlayRecord: async () => null }))
vi.mock('src/ts/drive/inlayBackupExport', () => ({ openInlay: async () => null }))
vi.mock('src/ts/drive/rtbRestoreHold', () => ({
    acquireRestoreHold: async (_busy: unknown, options: unknown) => { note('acquire', options); return { kind: 'refused' } },
    isRtbBusyAbort: () => false,
    rtbGuardedCommitter: (committer: unknown, _busy: unknown, options: unknown) => { note('guardCommitter', options); return committer },
}))
vi.mock('src/ts/drive/storeRestore', () => ({ saveFirst: async (...args: unknown[]) => { note('saveFirst', ...args) }, SAVE_FIRST_BOUND_MS: 10_000 }))
vi.mock('src/ts/drive/restoreReload', () => ({ reloadAfterRestore: async () => { note('reload') } }))
vi.mock('src/ts/reloadGuard', () => ({ markAppInitiatedReload: () => { note('markReload') } }))
vi.mock('src/ts/globalApi.svelte', () => ({ noteAndSettleAssetWrite: async () => { } }))
vi.mock('src/ts/drive/rtbExportSources', () => ({ livePlatform: () => ({ platform: 'desktop-test' }) }))
vi.mock(import('../syncPush'), async (importOriginal) => ({
    ...await importOriginal(),
    pushSnapshot: async (input) => {
        push.deps = input.deps
        return { kind: 'declined' }
    },
}))

beforeEach(() => {
    calls.length = 0
    push.deps = null
})

afterEach(() => {
    clearLandedPageForTests()
    resetRestoreInProgressForTests()
    resetPluginStoreGateForTest()
})

const own = (extra: Partial<PageSyncOwn> = {}): PageSyncOwn => ({
    device: { label: 'Desk', tag: 'abcdefgh' },
    writer: '1.2.3',
    flush: async () => { },
    onLowSpace: async () => 'continue',
    finishLanded: async () => { },
    ...extra,
})

const busy = {} as never

describe('T1-DEPS: the sandbox keeps its values and restarts at once (guard)', () => {
    async function sandboxDeps(): Promise<PullDeps> {
        const { syncSandbox } = await import('../devSyncSandbox')
        await syncSandbox.push('secret')
        return push.deps as PullDeps
    }

    test('its label, writer, platform and tag', async () => {
        const deps = await sandboxDeps()
        expect(deps.device.label).toBe('Sandbox PC')
        expect(deps.device.platform).toBe('desktop-test')
        expect(deps.device.tag).toMatch(/^[0-9a-f]{8}$/)
        expect(deps.writer).toBe('sandbox')
        expect(deps.watch).toBeUndefined()
    })

    test('it saves first with the dialog, cancels on low space, and asks the hold and committer as before', async () => {
        const deps = await sandboxDeps()
        await deps.flush()
        expect(await deps.onLowSpace?.(1, 0)).toBe('cancel')
        await deps.acquireHold(busy)
        deps.guardCommitter(deps.committer, busy)
        expect(calls).toEqual([['saveFirst', 10_000], ['acquire', { askUnsaved: undefined }], ['guardCommitter', { quietBusy: undefined }]])
    })

    test('a landed pull releases keeping the lock, then restarts', async () => {
        const deps = await sandboxDeps()
        await deps.finishLanded({ busy, guard: { check: async () => true }, release: async keep => { note('release', keep) } })
        expect(calls).toEqual([['release', true], ['markReload'], ['reload']])
    })
})

describe('syncPageDeps: what a caller decides reaches its place (guard; mutant M45)', () => {
    test('the question, the quiet refusal, the watch and the values are handed through', async () => {
        const askUnsaved = async (): Promise<boolean> => true
        const watch = { phase: () => { }, upload: () => { } }
        const finishLanded = async (): Promise<void> => { }
        const onLowSpace = async (): Promise<'continue'> => 'continue'
        const deps = await syncPageDeps(own({ askUnsaved, quietBusy: true, watch, finishLanded, onLowSpace }))
        await deps.acquireHold(busy)
        deps.guardCommitter(deps.committer, busy)
        expect(calls).toEqual([['acquire', { askUnsaved }], ['guardCommitter', { quietBusy: true }]])
        expect(deps.watch).toBe(watch)
        expect(deps.finishLanded).toBe(finishLanded)
        expect(deps.onLowSpace).toBe(onLowSpace)
        expect(deps.device).toEqual({ label: 'Desk', platform: 'desktop-test', tag: 'abcdefgh' })
    })
})

describe('the pull guard by itself (guard; mutants M16, M43)', () => {
    /** Whether a plugin write made now runs; one that waits stays queued. */
    async function open(): Promise<boolean> {
        let ran = false
        void writePluginStore(() => { ran = true })
        await new Promise(resolve => setTimeout(resolve, 0))
        return ran
    }

    test.each(['pull', 'store'] as const)('`%s` closes the storage and opens a restore run; a second take changes nothing', async phase => {
        const guard = createPullGuard()
        await guard.phase(phase)
        await guard.phase(phase)
        expect(await open()).toBe(false)
        expect(restoreInProgress()).toBe(true)
        await guard.leave(false)
        expect(await open()).toBe(true)
        expect(restoreInProgress()).toBe(false)
        expect(busyKinds()).toEqual([])
    })

    test('`upload` gives it back and forgets that items were replaced, so a later stop marks nothing', async () => {
        const guard = createPullGuard()
        await guard.phase('pull')
        await guard.phase('replace')
        await guard.phase('upload')
        expect(await open()).toBe(true)
        expect(restoreInProgress()).toBe(false)
        await guard.leave(true)
        expect(calls).toEqual([])
    })

    test('a landed page keeps both for its life, at `upload` and at the end', async () => {
        const guard = createPullGuard()
        await guard.phase('pull')
        markLandedPageForTests()
        await guard.leave(false)
        expect(await open()).toBe(false)
        expect(restoreInProgress()).toBe(true)
    })

    test('a run that never took it opens nothing', async () => {
        const first = createPullGuard()
        await first.phase('pull')
        markLandedPageForTests()
        await first.leave(false)
        await createPullGuard().leave(true)
        expect(await open()).toBe(false)
        expect(restoreInProgress()).toBe(true)
    })
})
