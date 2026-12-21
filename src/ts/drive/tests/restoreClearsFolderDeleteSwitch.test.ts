/**
 * A restore or an import turns the delete switch off together with the saved tool approvals (#2465): the page `.rtb` restore,
 * the start-up restore and the `.bin` clear, with the real clear step over an in-memory byte store. A switch that cannot be
 * written stops the `.rtb` restore with nothing replaced and the grants untouched; the `.bin` import continues with the grants
 * sealed and this page reading the switch off. (RR) = regression reproducer; (CG) = compatibility guard.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import type { BootBuiltRequest, BootBuiltResult, BootImportEnd, BootImportFinish, BootImportTarget } from 'src/ts/storage/store2/legacy/bootImport'
import type { CommitKey } from 'src/ts/storage/store2/format'
import type { CommitResult } from 'src/ts/storage/store2/commit'
import type { CopyEnd, RtbInstallFacts } from 'src/ts/drive/rtbRestoreCopy'
import { withCopiedKept } from 'src/ts/drive/rtbRestoreCopy'
import type { RestoreHold } from 'src/ts/drive/rtbRestoreHold'
import type { PickedRtb, RtbVerifyEnd, VerifiedRtb } from 'src/ts/drive/rtbRestorePlan'
import type { BusyHandle } from 'src/ts/process/memory/busyActions'
import { installRtbRestore, type RtbInstallDeps, type RtbInstallPlan } from 'src/ts/drive/rtbRestoreInstall'
import { runRtbBootRestore, type RtbBootDeps } from 'src/ts/drive/rtbBootRestore'
import { addToolGrant as addGrant, resetToolGrantsForTests } from 'src/ts/process/mcp/toolGrants'
import { readFolderDeleteSwitch, resetFolderDeleteSwitchForTests } from 'src/ts/process/mcp/folder/folderDeleteSwitch'
import { clearDeviceConsentForImport, DEFAULT_IMPORT_CLEARS } from 'src/ts/drive/deviceConsentClear'

const addToolGrant = (workspaceId: string, tool: string) => addGrant(workspaceId, 'internal:workspace', tool)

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

const KEY = 'consent/workspace-tool-grants.json'
const SWITCH = 'consent/folder-delete-switch.json'
const ON = '{"v":1,"on":true,"epoch":"0123456789abcdef0123456789abcdef"}'
const OFF = '{"v":1,"on":false}'
const text = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes)
const FACTS: RtbInstallFacts = { assetsWritten: 0, assetsPresent: 0, skippedAssets: [], inlays: { written: 0, skipped: [], changed: false } }
let store: MemoryByteStore

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    h.log.length = 0
    resetToolGrantsForTests()
    resetFolderDeleteSwitchForTests()
    store.files.set(SWITCH, new TextEncoder().encode(ON))
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('the page restore (installRtbRestore)', () => {
    interface Rig {
        plan: RtbInstallPlan
        hold: RestoreHold
        errors: string[]
        releases: boolean[]
        commit: ReturnType<typeof vi.fn>
        deps: Partial<RtbInstallDeps>
    }

    function rig(options: { commit?: () => Promise<CommitResult>, deps?: Partial<RtbInstallDeps> } = {}): Rig {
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
            guard: { check: async () => true },
            lock: 'write-lock',
            release: async (keep: boolean) => { releases.push(keep) },
        } as unknown as RestoreHold
        const deps: Partial<RtbInstallDeps> = {
            copy: async (): Promise<CopyEnd> => { h.log.push('copy'); return { kind: 'copied', facts: FACTS } },
            baseManifest: async () => ({ status: 'ok', manifest: { fixed: { legacyKeep: null }, req: [] } }) as never,
            planRestore: () => { h.log.push('plan'); return { newUnits: [], build: () => { throw new Error('not built') } } as never },
            error: (text) => { errors.push(text) },
            wait: () => { },
            ...options.deps,
        }
        return { plan, hold, errors, releases, commit, deps }
    }

    test('(RR) a landed restore leaves the switch off, and this page reads it off', async () => {
        const r = rig()

        const end = await installRtbRestore(r.plan, r.hold, r.deps)

        expect(end.kind).toBe('landed')
        expect(text(store.files.get(SWITCH))).toBe(OFF)
        expect(await readFolderDeleteSwitch()).toBeNull()
    })

    test('(CG) a switch that cannot be written stops with nothing replaced and the grants untouched', async () => {
        await addToolGrant('ws1', 'write_file')
        const before = text(store.files.get(KEY))
        store.failWrite = (key) => key === SWITCH ? new Error('disk full') : null
        const r = rig()

        const end = await installRtbRestore(r.plan, r.hold, r.deps)

        expect(end).toMatchObject({ kind: 'stopped', outcome: 'nothing-replaced', cause: 'grants-unwritable' })
        expect(r.commit).not.toHaveBeenCalled()
        expect(h.log).not.toContain('plugin-clear')
        expect(r.errors).toEqual([withCopiedKept(language.toolGrantsClearFailed('disk full'))])
        expect(text(store.files.get(KEY))).toBe(before)
        expect(text(store.files.get(SWITCH))).toBe(ON)
        expect(await readFolderDeleteSwitch()).toBeNull()
    })

    test('(CG) a grants write that fails after the switch was written leaves the switch off and the rows in place', async () => {
        await addToolGrant('ws1', 'write_file')
        const before = text(store.files.get(KEY))
        store.failWrite = (key) => key === KEY ? new Error('disk full') : null
        const r = rig()

        const end = await installRtbRestore(r.plan, r.hold, r.deps)

        expect(end).toMatchObject({ kind: 'stopped', outcome: 'nothing-replaced', cause: 'grants-unwritable' })
        expect(text(store.files.get(SWITCH))).toBe(OFF)
        expect(text(store.files.get(KEY))).toBe(before)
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

    function bootRig(deps: Partial<RtbBootDeps> = {}) {
        const errors: string[] = []
        const releases: boolean[] = []
        let installerStarted = false
        const hold = { busy: {}, release: async (keep: boolean) => { releases.push(keep) } } as unknown as RestoreHold
        const target: BootImportTarget = {
            install: async () => { throw new Error('unused') },
            readColdStorageItem: async () => ({ status: 'missing' }),
            installBuiltTree: async (request: BootBuiltRequest): Promise<BootBuiltResult> => {
                if (!await request.beforeFirstWrite()) {
                    return { entry: 'exit', outcome: { status: 'not-started' } }
                }
                installerStarted = true
                return { entry: 'exit', outcome: INSTALLED }
            },
        }
        const all: Partial<RtbBootDeps> = {
            beginBusy: () => ({ end: () => { } }) as unknown as BusyHandle,
            settled: async () => { },
            refuseOnReadOnlyPage: async () => false,
            refuseWhileBusy: () => false,
            acquireHold: async () => ({ kind: 'held', hold }),
            verify: async (): Promise<RtbVerifyEnd> => ({ kind: 'ok', verified: PLAN }),
            copy: async (): Promise<CopyEnd> => ({ kind: 'copied', facts: FACTS }),
            reread: async () => ({ kind: 'ok', frames: new Map() }),
            planRestore: () => ({ newUnits: 1, build: () => { throw new Error('not built') } }) as never,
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
            ...deps,
        }
        return { run: () => runRtbBootRestore(picked, target, all), errors, releases, installerStarted: () => installerStarted }
    }

    test('(RR) an installed restore leaves the switch off', async () => {
        const r = bootRig()

        const end = await r.run()

        expect(end).toEqual({ kind: 'finished', result: INSTALLED })
        expect(text(store.files.get(SWITCH))).toBe(OFF)
    })

    test('(CG) a switch that cannot be written ends cancelled: the installer never starts and the grants are untouched', async () => {
        await addToolGrant('ws1', 'write_file')
        const before = text(store.files.get(KEY))
        store.failWrite = (key) => key === SWITCH ? new Error('disk full') : null
        const r = bootRig()

        const end: BootImportEnd = await r.run()

        expect(end).toEqual({ kind: 'cancelled' })
        expect(r.errors).toEqual([withCopiedKept(language.toolGrantsClearFailed('disk full'))])
        expect(r.installerStarted()).toBe(false)
        expect(text(store.files.get(KEY))).toBe(before)
        expect(text(store.files.get(SWITCH))).toBe(ON)
    })
})

describe('the .bin import clear', () => {
    test('(RR) the tool-approvals step turns the switch off and reports that it removed something even with no grant stored', async () => {
        const result = await clearDeviceConsentForImport([DEFAULT_IMPORT_CLEARS[0]])

        expect(result.stores).toHaveLength(1)
        expect(result.stores[0]).toMatchObject({ store: 'tool-approvals', state: 'cleared', removed: true })
        expect(text(store.files.get(SWITCH))).toBe(OFF)
    })

    test('(CG) a switch that was already off removes nothing', async () => {
        store.files.set(SWITCH, new TextEncoder().encode(OFF))

        const result = await clearDeviceConsentForImport([DEFAULT_IMPORT_CLEARS[0]])

        expect(result.stores[0]).toMatchObject({ state: 'cleared', removed: false })
    })

    test('(CG) a switch that cannot be written fails the step, keeps the seal, lets the next step run and this page reads the switch off', async () => {
        await addToolGrant('ws1', 'write_file')
        store.failWrite = (key) => key === SWITCH ? new Error('disk full') : null
        let next = false

        const result = await clearDeviceConsentForImport([
            DEFAULT_IMPORT_CLEARS[0],
            { store: 'program-approvals', clear: async () => { next = true; return { ok: true, release: () => { }, removed: false } } },
        ])

        expect(result.stores[0]).toMatchObject({ store: 'tool-approvals', state: 'failed' })
        expect(next).toBe(true)
        expect(text(store.files.get(SWITCH))).toBe(ON)
        expect(await readFolderDeleteSwitch()).toBeNull()
        expect(await addToolGrant('ws1', 'write_file')).toBe(false)
        result.stores[0].release()
        expect(await addToolGrant('ws1', 'write_file')).toBe(true)
    })
})
