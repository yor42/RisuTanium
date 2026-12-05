/**
 * The approval log's restore entries (#1265 S4, E2/N2): a `.rtb` restore that landed or may have landed logs `restore`; one that
 * stopped after the approvals clear succeeded logs `restore-stopped`; one that stopped before the clear logs nothing. The entry is
 * written after the seal and the hold are released, so a slow log never delays them. Real stages with injected collaborators
 * over the real grants store; nothing here says anything about native stores.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import type { BootBuiltRequest, BootBuiltResult, BootImportFinish, BootImportTarget } from 'src/ts/storage/store2/legacy/bootImport'
import type { CommitKey } from 'src/ts/storage/store2/format'
import type { CommitResult } from 'src/ts/storage/store2/commit'
import type { CopyEnd, RtbInstallFacts } from 'src/ts/drive/rtbRestoreCopy'
import type { RestoreHold } from 'src/ts/drive/rtbRestoreHold'
import type { PickedRtb, RtbVerifyEnd, VerifiedRtb } from 'src/ts/drive/rtbRestorePlan'
import type { BusyHandle } from 'src/ts/process/memory/busyActions'
import { installRtbRestore, type RtbInstallDeps, type RtbInstallPlan } from 'src/ts/drive/rtbRestoreInstall'
import { runRtbBootRestore, type RtbBootDeps } from 'src/ts/drive/rtbBootRestore'
import { resetToolGrantsForTests } from 'src/ts/process/mcp/toolGrants'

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
}))
vi.mock('src/ts/drive/rtbRestoreHold', () => ({
    checkAuthoritativeBase: () => ({ kind: 'ok' }),
    rtbGuardedCommitter: (committer: unknown) => committer,
    isRtbBusyAbort: () => false,
    acquireRestoreHold: vi.fn(),
}))
vi.mock('src/ts/drive/rtb/sideStores', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/drive/rtb/sideStores')>()),
    applySideAction: vi.fn(async () => ({ id: 'side.plugin-permissions', status: 'cleared' })),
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
let store: MemoryByteStore

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    h.log.length = 0
    resetToolGrantsForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('the page restore (installRtbRestore)', () => {
    function run(options: { commit?: () => Promise<CommitResult>, deps?: Partial<RtbInstallDeps> } = {}) {
        const commit = vi.fn(async (): Promise<CommitResult> => (
            options.commit === undefined ? { status: 'committed', flushed: true } as CommitResult : await options.commit()
        ))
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
            guard: { check: async () => true },
            lock: 'write-lock',
            release: async () => { h.log.push('hold-release') },
        } as unknown as RestoreHold
        const deps: Partial<RtbInstallDeps> = {
            copy: async (): Promise<CopyEnd> => ({ kind: 'copied', facts: FACTS }),
            baseManifest: async () => ({ status: 'ok', manifest: { fixed: { legacyKeep: null }, req: [] } }) as never,
            planRestore: () => ({ newUnits: [], build: () => { throw new Error('not built') } }) as never,
            error: () => { },
            wait: () => { },
            auditRestore: vi.fn(async (kind) => { h.log.push(`audit:${kind}`); return true }),
            ...options.deps,
        }
        return { go: () => installRtbRestore(plan, hold, deps), deps }
    }

    test('a landed restore logs restore, after the hold is released', async () => {
        const r = run()
        expect((await r.go()).kind).toBe('landed')
        expect(h.log).toEqual(['audit:restore'])
    })

    test('an unconfirmed commit logs restore, because it may have landed', async () => {
        const r = run({ commit: async () => ({ status: 'unknown' }) as CommitResult })
        expect((await r.go()).kind).toBe('unconfirmed')
        expect(h.log).toEqual(['hold-release', 'audit:restore'])
    })

    test('a refused commit after the clear logs restore-stopped, after the hold is released', async () => {
        const r = run({ commit: async () => ({ status: 'refused', reason: 'too-new' }) as CommitResult })
        expect((await r.go()).kind).toBe('stopped')
        expect(h.log).toEqual(['hold-release', 'audit:restore-stopped'])
    })

    test('a stop before the approvals clear logs nothing', async () => {
        store.failWrite = () => new Error('disk full')
        const { addToolGrant } = await import('src/ts/process/mcp/toolGrants')
        store.failWrite = null
        await addToolGrant('ws1', 'internal:workspace', 'write_file')
        store.failWrite = () => new Error('disk full')
        const r = run()
        expect(await r.go()).toMatchObject({ kind: 'stopped', cause: 'grants-unwritable' })
        expect(r.deps.auditRestore).not.toHaveBeenCalled()
    })

    test('a log that throws never changes the end', async () => {
        const r = run({ deps: { auditRestore: vi.fn(async () => { throw new Error('log broke') }) } })
        expect((await r.go()).kind).toBe('landed')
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

    function boot(options: { outcome?: unknown, throwAfterGate?: boolean, deps?: Partial<RtbBootDeps> } = {}) {
        const hold = { busy: {}, release: async () => { h.log.push('hold-release') } } as unknown as RestoreHold
        const target: BootImportTarget = {
            install: async () => { throw new Error('unused') },
            readColdStorageItem: async () => ({ status: 'missing' }),
            installBuiltTree: async (request: BootBuiltRequest): Promise<BootBuiltResult> => {
                if (!await request.beforeFirstWrite()) {
                    return { entry: 'exit', outcome: { status: 'not-started' } }
                }
                if (options.throwAfterGate === true) {
                    throw new Error('installer broke')
                }
                return { entry: 'exit', outcome: (options.outcome ?? INSTALLED) as BootBuiltResult['outcome'] }
            },
        }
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
            clearGrants: async () => { },
            stageKeys: async () => null,
            applySides: async () => [],
            notice: async () => { },
            error: () => { },
            waitAlert: async () => { },
            wait: () => { },
            clearAlert: () => { },
            markReload: () => { },
            reload: () => { },
            auditRestore: vi.fn(async (kind) => { h.log.push(`audit:${kind}`); return true }),
            ...options.deps,
        }
        return { go: () => runRtbBootRestore(picked, target, deps), deps }
    }

    test('an installed profile logs restore once', async () => {
        const r = boot()
        expect((await r.go()).kind).toBe('finished')
        // Written as soon as the profile landed, before the side data and the release.
        expect(h.log).toEqual(['audit:restore', 'hold-release'])
    })

    test('a reclassify logs restore, because it may have landed', async () => {
        const r = boot({ outcome: { status: 'reclassify' } })
        await r.go()
        expect(h.log).toEqual(['hold-release', 'audit:restore'])
    })

    test('a blocked recovery logs restore-stopped', async () => {
        const r = boot({ outcome: { status: 'blocked' } })
        await r.go()
        expect(h.log).toEqual(['hold-release', 'audit:restore-stopped'])
    })

    test('an installer throw after the gate logs restore', async () => {
        const r = boot({ throwAfterGate: true })
        await r.go()
        expect(h.log).toEqual(['hold-release', 'audit:restore'])
    })

    test('a staging failure before the gate completes logs restore-stopped, because the approvals were already cleared', async () => {
        const r = boot({ deps: { stageKeys: async () => { throw new Error('staging broke') } } })
        expect(await r.go()).toEqual({ kind: 'cancelled' })
        expect(h.log).toEqual(['hold-release', 'audit:restore-stopped'])
    })

    test('a stop before the approvals clear logs nothing', async () => {
        const r = boot({ deps: { refuseWhileBusy: () => true } })
        await r.go()
        expect(r.deps.auditRestore).not.toHaveBeenCalled()
    })
})
