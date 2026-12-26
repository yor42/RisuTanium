// @vitest-environment happy-dom
/**
 * A `.rtb` restore disarms the reminders and scheduled runs (`consent/schedule-state.json`) after every question and check it
 * asks, before every other clear and before the commit, on the page path (`installRtbRestore`) and the start-up path
 * (`runRtbBootRestore`). The stages run for real with injected collaborators; the schedule clear is the stage's own default
 * step over the real state module on an in-memory byte store. A failed disarm stops the restore with nothing replaced; its seal is
 * kept where the profile may have been replaced or the page reloads, and released otherwise.
 */
import { beforeEach, afterEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import type { BootBuiltRequest, BootBuiltResult, BootImportFinish, BootImportTarget } from 'src/ts/storage/store2/legacy/bootImport'
import type { CommitKey } from 'src/ts/storage/store2/format'
import type { CommitResult } from 'src/ts/storage/store2/commit'
import { RtbRestoreError } from 'src/ts/storage/store2/rtb/restoreBuild'
import { withCopiedKept, type CopyEnd, type RtbInstallFacts } from 'src/ts/drive/rtbRestoreCopy'
import type { RestoreHold } from 'src/ts/drive/rtbRestoreHold'
import type { PickedRtb, RtbVerifyEnd, VerifiedRtb } from 'src/ts/drive/rtbRestorePlan'
import type { BusyHandle } from 'src/ts/process/memory/busyActions'
import { installRtbRestore, type RtbInstallDeps, type RtbInstallPlan } from 'src/ts/drive/rtbRestoreInstall'
import { runRtbBootRestore, type RtbBootDeps } from 'src/ts/drive/rtbBootRestore'
import { disarmSchedulesForRestore } from 'src/ts/process/utility/schedules/scheduleRestoreClear'
import { resetScheduleStateForTests, scheduleStateSealed, SCHEDULE_STATE_KEY } from 'src/ts/process/utility/schedules/scheduleState'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    log: [] as string[],
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/alert', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/alert')>()),
    alertError: vi.fn(),
    alertWait: vi.fn(),
    waitUnreadNotice: vi.fn(async () => { }),
    alertConfirm: vi.fn(async () => true),
}))
vi.mock('src/ts/drive/rtbRestoreHold', () => ({
    checkAuthoritativeBase: () => ({ kind: 'ok' }),
    rtbGuardedCommitter: (committer: unknown) => committer,
    isRtbBusyAbort: () => false,
    acquireRestoreHold: vi.fn(),
}))
vi.mock('src/ts/drive/rtb/sideStores', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/drive/rtb/sideStores')>()),
    applySideAction: vi.fn(async () => { h.log.push('plugin-clear'); return { id: 'side.plugin-permissions', status: 'cleared' } }),
    defaultSideBackends: {},
}))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        botMakerMode: writable(false),
        loadedStore: writable(false),
        LoadingStatusState: { text: '' },
        ReloadGUIPointer: writable(0),
        bodyIntercepterStore: writable(null),
        savingStoppedReason: writable(''),
        frozenSaveKeysStore: writable([]),
    } as unknown as typeof import('src/ts/stores.svelte')
})

const FACTS: RtbInstallFacts = { assetsWritten: 0, assetsPresent: 0, skippedAssets: [], inlays: { written: 0, skipped: [], changed: false } }
const ARMED = JSON.stringify({ v: 1, arms: { a: { hv: 1, hash: 'h', at: 1 } }, ledger: { slot: 7 }, extra: { deep: [1, 2] } })
const armedBytes = () => new TextEncoder().encode(ARMED)
let store: MemoryByteStore

const stateText = () => new TextDecoder().decode(store.files.get(SCHEDULE_STATE_KEY))
const stateWrites = () => store.writes.filter((key) => key === SCHEDULE_STATE_KEY)
const failStateWrite = () => { store.failWrite = (key) => (key === SCHEDULE_STATE_KEY ? new Error('disk full') : null) }

/** Marks the state-file write in the shared call log, so an order assertion sees it between the clears. */
function logStateWrites(): void {
    const inner = store.write.bind(store)
    store.write = async (key, bytes, condition) => {
        if (key === SCHEDULE_STATE_KEY) {
            h.log.push('schedule-write')
        }
        return await inner(key, bytes, condition)
    }
}

const okClear = (name: string) => async () => { h.log.push(name); return { ok: true as const, release: () => { } } }
const scheduleClear = async () => { h.log.push('clear-schedules'); return await disarmSchedulesForRestore() }

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    h.log.length = 0
    resetScheduleStateForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('the page restore (installRtbRestore)', () => {
    function rig(options: { commit?: () => Promise<CommitResult>, guard?: boolean, plan?: () => never } = {}) {
        const errors: string[] = []
        const releases: boolean[] = []
        const commit = vi.fn(async (): Promise<CommitResult> => {
            h.log.push('commit')
            return options.commit === undefined ? { status: 'committed', flushed: true } as CommitResult : await options.commit()
        })
        const plan = {
            store2: { blocks: [], tails: new Map(), root: ['root', 1, 2] },
            manifest: { omitted: [] },
            target: { committer: { readCommit: async () => ({}), commit }, backend: {} },
            base: { seq: 1, at: 1, currentKey: 'k' },
            side: [],
            held: null,
        } as unknown as RtbInstallPlan
        const hold = {
            busy: {},
            guard: { check: async () => options.guard ?? true },
            lock: 'write-lock',
            release: async (keep: boolean) => { releases.push(keep) },
        } as unknown as RestoreHold
        const clearSchedules = vi.fn(scheduleClear)
        const deps: Partial<RtbInstallDeps> = {
            copy: async (): Promise<CopyEnd> => { h.log.push('copy'); return { kind: 'copied', facts: FACTS } },
            baseManifest: async () => ({ status: 'ok', manifest: { fixed: { legacyKeep: null }, req: [] } }) as never,
            planRestore: options.plan ?? (() => { h.log.push('plan'); return { newUnits: [], build: () => { throw new Error('not built') } } as never }),
            clearSchedules,
            clearToolGrants: okClear('clear-grants'),
            clearStdioApprovals: okClear('clear-stdio'),
            clearFolderConsent: okClear('clear-folder'),
            clearGrantHistory: okClear('clear-history'),
            clearScriptApprovals: okClear('clear-scripts'),
            clearReadGrants: okClear('clear-reads'),
            auditRestore: async () => true,
            error: (text) => { errors.push(text) },
            wait: () => { },
        }
        return { plan, hold, errors, releases, commit, deps, clearSchedules }
    }

    test('new behaviour: the state-file write comes after the plan and before every other clear and the commit; the arms are emptied, the rest kept, and a landed restore keeps the seal', async () => {
        store.files.set(SCHEDULE_STATE_KEY, armedBytes())
        logStateWrites()
        const r = rig()

        const end = await installRtbRestore(r.plan, r.hold, r.deps)

        expect(end.kind).toBe('landed')
        expect(h.log).toEqual(['copy', 'plan', 'clear-schedules', 'schedule-write', 'clear-grants', 'clear-stdio', 'clear-folder', 'clear-history', 'clear-scripts', 'clear-reads', 'plugin-clear', 'commit'])
        expect(JSON.parse(stateText())).toEqual({ v: 1, arms: {}, ledger: { slot: 7 }, extra: { deep: [1, 2] } })
        expect(scheduleStateSealed()).toBe(true)
    })

    test('dormancy: with no state file nothing is written or created, and the restore lands', async () => {
        logStateWrites()
        const r = rig()

        expect((await installRtbRestore(r.plan, r.hold, r.deps)).kind).toBe('landed')

        expect(stateWrites()).toEqual([])
        expect(store.files.has(SCHEDULE_STATE_KEY)).toBe(false)
    })

    test('new behaviour: a failed disarm stops with nothing replaced, names the schedules message plus the copied-kept text, runs no other clear and no commit, and releases the seal', async () => {
        store.files.set(SCHEDULE_STATE_KEY, armedBytes())
        failStateWrite()
        const r = rig()

        const end = await installRtbRestore(r.plan, r.hold, r.deps)

        expect(end).toMatchObject({ kind: 'stopped', outcome: 'nothing-replaced', cause: 'schedule-arms-unwritable' })
        expect(r.errors).toEqual([withCopiedKept(language.restoreSchedulesClearFailed('disk full'))])
        expect(h.log).toEqual(['copy', 'plan', 'clear-schedules'])
        expect(r.commit).not.toHaveBeenCalled()
        expect(r.releases).toEqual([false])
        expect(stateText()).toBe(ARMED)
        expect(scheduleStateSealed()).toBe(false)
    })

    test('settlement: a restore that stops after the disarm (the commit is refused) lifts the seal; an unconfirmed one keeps it', async () => {
        store.files.set(SCHEDULE_STATE_KEY, armedBytes())
        const stopped = rig({ commit: async () => ({ status: 'refused', reason: 'too-new' }) as CommitResult })
        expect((await installRtbRestore(stopped.plan, stopped.hold, stopped.deps)).kind).toBe('stopped')
        expect(scheduleStateSealed()).toBe(false)

        const unconfirmed = rig({ commit: async () => ({ status: 'unknown' }) as CommitResult })
        expect((await installRtbRestore(unconfirmed.plan, unconfirmed.hold, unconfirmed.deps)).kind).toBe('unconfirmed')
        expect(scheduleStateSealed()).toBe(true)
    })

    test('lower bound: a decline at the guard asked again before the plan disarms nothing and leaves an armed file byte-identical and unsealed', async () => {
        store.files.set(SCHEDULE_STATE_KEY, armedBytes())
        logStateWrites()
        const r = rig({ guard: false })

        const end = await installRtbRestore(r.plan, r.hold, r.deps)

        expect(end).toMatchObject({ kind: 'stopped', outcome: 'nothing-replaced', cause: 'declined' })
        expect(r.clearSchedules).not.toHaveBeenCalled()
        expect(stateWrites()).toEqual([])
        expect(stateText()).toBe(ARMED)
        expect(scheduleStateSealed()).toBe(false)
    })

    test('lower bound: a damaged plan disarms nothing and leaves an armed file byte-identical and unsealed', async () => {
        store.files.set(SCHEDULE_STATE_KEY, armedBytes())
        logStateWrites()
        const r = rig({ plan: () => { throw new RtbRestoreError('missing-frame', 'a frame is missing') } })

        const end = await installRtbRestore(r.plan, r.hold, r.deps)

        expect(end).toMatchObject({ kind: 'stopped', outcome: 'nothing-replaced', cause: 'damaged' })
        expect(r.clearSchedules).not.toHaveBeenCalled()
        expect(stateWrites()).toEqual([])
        expect(stateText()).toBe(ARMED)
        expect(scheduleStateSealed()).toBe(false)
    })
})

describe('the start-up restore (runRtbBootRestore)', () => {
    const picked = { name: 'a.rtb', size: 1, lastModified: 1, source: null } as unknown as PickedRtb
    const PLAN = {
        store2: { root: ['root-tail', 1, 2] },
        manifest: { omitted: [] },
        notice: { unknownOptionalRows: [], outsideEntryCount: 0, omittedUnits: [], omittedEntries: [], unreadableLists: 0 },
        assets: { limit: 1_000_000 },
        side: [],
    } as unknown as VerifiedRtb
    const INSTALLED = { status: 'installed', manifestKey: 'm', value: null as unknown as CommitKey, flushed: true, repair: { dropped: 0, changed: 0, recovered: 0 } } as BootImportFinish

    function bootRig(over: Partial<RtbBootDeps> = {}, built: (request: BootBuiltRequest) => Promise<BootBuiltResult> = async () => ({ entry: 'exit', outcome: INSTALLED })) {
        const errors: string[] = []
        let installerStarted = false
        const hold = { busy: {}, release: async () => { } } as unknown as RestoreHold
        const target: BootImportTarget = {
            install: async () => { throw new Error('unused') },
            readColdStorageItem: async () => ({ status: 'missing' }),
            installBuiltTree: async (request: BootBuiltRequest): Promise<BootBuiltResult> => {
                if (!await request.beforeFirstWrite()) {
                    return { entry: 'exit', outcome: { status: 'not-started' } }
                }
                installerStarted = true
                return await built(request)
            },
        }
        const clearSchedules = vi.fn(scheduleClear)
        const deps: Partial<RtbBootDeps> = {
            beginBusy: () => ({ end: () => { } }) as unknown as BusyHandle,
            settled: async () => { },
            refuseOnReadOnlyPage: async () => false,
            refuseWhileBusy: () => false,
            acquireHold: async () => ({ kind: 'held', hold }),
            verify: async (): Promise<RtbVerifyEnd> => ({ kind: 'ok', verified: PLAN }),
            copy: async (): Promise<CopyEnd> => ({ kind: 'copied', facts: FACTS }),
            reread: async () => ({ kind: 'ok', frames: new Map() }),
            planRestore: () => ({ newUnits: 1, build: () => { throw new Error('not built') } }) as never,
            clearSchedules,
            clearToolGrants: okClear('clear-grants'),
            clearStdioApprovals: okClear('clear-stdio'),
            clearFolderConsent: okClear('clear-folder'),
            clearGrantHistory: okClear('clear-history'),
            clearScriptApprovals: okClear('clear-scripts'),
            clearReadGrants: okClear('clear-reads'),
            auditRestore: async () => true,
            clearGrants: async () => { h.log.push('plugin-clear') },
            stageKeys: async () => { h.log.push('stage-keys'); return null },
            applySides: async () => [],
            notice: async () => { },
            error: (text) => { errors.push(text) },
            waitAlert: async () => { },
            wait: () => { },
            clearAlert: () => { },
            markReload: () => { },
            reload: () => { },
            ...over,
        }
        return { run: () => runRtbBootRestore(picked, target, deps), errors, clearSchedules, installerStarted: () => installerStarted }
    }

    test('new behaviour: the state-file write comes after the busy gate and before every other clear and the staging; the arms are emptied and the rest kept', async () => {
        store.files.set(SCHEDULE_STATE_KEY, armedBytes())
        logStateWrites()
        const r = bootRig()

        expect(await r.run()).toEqual({ kind: 'finished', result: INSTALLED })

        expect(h.log).toEqual(['clear-schedules', 'schedule-write', 'clear-grants', 'clear-stdio', 'clear-folder', 'clear-history', 'clear-scripts', 'clear-reads', 'plugin-clear', 'stage-keys'])
        expect(JSON.parse(stateText())).toEqual({ v: 1, arms: {}, ledger: { slot: 7 }, extra: { deep: [1, 2] } })
    })

    test('dormancy: with no state file nothing is written or created', async () => {
        logStateWrites()
        const r = bootRig()

        expect(await r.run()).toEqual({ kind: 'finished', result: INSTALLED })

        expect(stateWrites()).toEqual([])
        expect(store.files.has(SCHEDULE_STATE_KEY)).toBe(false)
    })

    test('new behaviour: a failed disarm ends cancelled with the schedules message and the copied-kept text: no installer, no other clear, no staging, seal released', async () => {
        store.files.set(SCHEDULE_STATE_KEY, armedBytes())
        failStateWrite()
        const r = bootRig()

        expect(await r.run()).toEqual({ kind: 'cancelled' })

        expect(r.errors).toEqual([withCopiedKept(language.restoreSchedulesClearFailed('disk full'))])
        expect(r.installerStarted()).toBe(false)
        expect(h.log).toEqual(['clear-schedules'])
        expect(stateText()).toBe(ARMED)
        expect(scheduleStateSealed()).toBe(false)
    })

    test('settlement: every end that returns releases the seal (finished, a stop after the disarm, a throw)', async () => {
        store.files.set(SCHEDULE_STATE_KEY, armedBytes())
        const finished = bootRig()
        expect(await finished.run()).toEqual({ kind: 'finished', result: INSTALLED })
        expect(scheduleStateSealed()).toBe(false)

        const staged = bootRig({ stageKeys: async () => { throw new Error('staging failed') } })
        expect(await staged.run()).toEqual({ kind: 'cancelled' })
        expect(scheduleStateSealed()).toBe(false)

        const reclassified = bootRig({}, async () => ({ entry: 'exit', outcome: { status: 'reclassify' } }))
        expect(await reclassified.run()).toEqual({ kind: 'finished', result: { status: 'reclassify' } })
        expect(scheduleStateSealed()).toBe(false)
    })

    test('settlement: a first-life install that landed hands off to the reload and keeps the seal', async () => {
        store.files.set(SCHEDULE_STATE_KEY, armedBytes())
        const reload = vi.fn()
        const r = bootRig({ reload }, async () => ({ entry: 'first-life', outcome: INSTALLED }))

        void r.run()
        await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))

        expect(scheduleStateSealed()).toBe(true)
    })

    test('lower bound: a busy page at the gate disarms nothing and leaves an armed file byte-identical and unsealed', async () => {
        store.files.set(SCHEDULE_STATE_KEY, armedBytes())
        logStateWrites()
        let asked = 0
        // The first busy check is the one before the hold; the second is the gate inside the installer's first write.
        const r = bootRig({ refuseWhileBusy: () => { asked += 1; return asked === 2 } })

        expect(await r.run()).toEqual({ kind: 'cancelled' })

        expect(r.installerStarted()).toBe(false)
        expect(r.clearSchedules).not.toHaveBeenCalled()
        expect(stateWrites()).toEqual([])
        expect(stateText()).toBe(ARMED)
        expect(scheduleStateSealed()).toBe(false)
    })
})
