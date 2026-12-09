// @vitest-environment happy-dom
/**
 * A `.rtb` restore empties the device-local script approvals file before it stages or installs anything, on the page path
 * (`installRtbRestore`) and the start-up path (`runRtbBootRestore`). The stages run for real with injected collaborators;
 * the script clear is the stage's DEFAULT dependency (never injected here), over an in-memory byte store. This file imports
 * no script module: it reads and seeds the approvals bytes directly, so it runs against any build.
 */
import { beforeEach, afterEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import type { BootBuiltRequest, BootBuiltResult, BootImportFinish, BootImportTarget } from 'src/ts/storage/store2/legacy/bootImport'
import type { CommitKey } from 'src/ts/storage/store2/format'
import type { CommitResult } from 'src/ts/storage/store2/commit'
import type { CopyEnd, RtbInstallFacts } from 'src/ts/drive/rtbRestoreCopy'
import type { RestoreHold } from 'src/ts/drive/rtbRestoreHold'
import type { PickedRtb, RtbVerifyEnd, VerifiedRtb } from 'src/ts/drive/rtbRestorePlan'
import type { BusyHandle } from 'src/ts/process/memory/busyActions'
import type { RtbInstallDeps, RtbInstallPlan } from 'src/ts/drive/rtbRestoreInstall'
import type { RtbBootDeps } from 'src/ts/drive/rtbBootRestore'
import { setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { installFolderWire, type FolderWire } from 'src/ts/process/mcp/folder/tests/folderWire'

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

const KEY = 'consent/script-approvals.json'
const FACTS: RtbInstallFacts = { assetsWritten: 0, assetsPresent: 0, skippedAssets: [], inlays: { written: 0, skipped: [], changed: false } }
const GOLDEN_APPROVALS = '{"v":1,"approvals":{"w1":{"aaaaaaaa":{"hash":"931b725c0952f3f44273d527d98dfde14d8b9e93ae8389759bba6442c824a82f","at":1700000000000}}}}'
const NEWER_APPROVALS = GOLDEN_APPROVALS.replace('{"v":1,', '{"v":2,')
const EMPTY_V1 = '{"v":1,"approvals":{}}'
const encode = (text: string) => new TextEncoder().encode(text)
let store: MemoryByteStore
let fw: FolderWire | null

type Loaded = {
    approval: typeof import('src/ts/process/mcp/stdioApproval')
    install: typeof import('src/ts/drive/rtbRestoreInstall')
    boot: typeof import('src/ts/drive/rtbBootRestore')
    grants: typeof import('src/ts/process/mcp/toolGrants')
}

/** A fresh page over the same store: every module reloaded. No script module is loaded here. */
async function load(): Promise<Loaded> {
    fw?.uninstall()
    fw = null
    vi.resetModules()
    const page: Loaded = {
        approval: await import('src/ts/process/mcp/stdioApproval'),
        install: await import('src/ts/drive/rtbRestoreInstall'),
        boot: await import('src/ts/drive/rtbBootRestore'),
        grants: await import('src/ts/process/mcp/toolGrants'),
    }
    setPageStorageMode({ kind: 'store2' })
    fw = installFolderWire('windows')
    fw.reply = (cmd) => {
        h.log.push(cmd)
        return cmd === 'folder_forget_all' || cmd === 'folder_check_root' ? { ok: true } : { roots: 0, kept: true }
    }
    return page
}

async function seed(text: string): Promise<void> {
    await store.write(KEY, encode(text), 'unconditional')
    expect(store.files.has(KEY)).toBe(true)
}

function stored(): string {
    return new TextDecoder().decode(store.files.get(KEY)!)
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    h.log.length = 0
    fw = null
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    fw?.uninstall()
    vi.restoreAllMocks()
})

describe('the page restore (installRtbRestore)', () => {
    function rig(page: Loaded) {
        const commit = vi.fn(async (): Promise<CommitResult> => {
            h.log.push('commit')
            return { status: 'committed', flushed: true } as CommitResult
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
            release: async () => { },
        } as unknown as RestoreHold
        const deps: Partial<RtbInstallDeps> = {
            copy: async (): Promise<CopyEnd> => ({ kind: 'copied', facts: FACTS }),
            baseManifest: async () => ({ status: 'ok', manifest: { fixed: { legacyKeep: null }, req: [] } }) as never,
            planRestore: () => ({ newUnits: [], build: () => { throw new Error('not built') } }) as never,
            clearToolGrants: async () => await page.grants.clearToolGrantsForRestore(),
            clearStdioApprovals: async () => await page.approval.clearWorkspaceStdioApprovalsForRestore(),
            auditRestore: async () => true,
            error: () => { },
            wait: () => { },
        }
        return { plan, hold, deps }
    }

    test.each([
        ['an ok file', GOLDEN_APPROVALS],
        ['a newer file', NEWER_APPROVALS],
    ])('B8 a landed restore leaves %s as the exact empty v1 file', async (_name, bytes) => {
        await seed(bytes)
        const page = await load()
        const r = rig(page)

        const end = await page.install.installRtbRestore(r.plan, r.hold, r.deps)

        expect(end.kind).toBe('landed')
        expect(stored()).toBe(EMPTY_V1)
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

    function bootRig(page: Loaded) {
        const hold = { busy: {}, release: async () => { } } as unknown as RestoreHold
        const target: BootImportTarget = {
            install: async () => { throw new Error('unused') },
            readColdStorageItem: async () => ({ status: 'missing' }),
            installBuiltTree: async (request: BootBuiltRequest): Promise<BootBuiltResult> => {
                if (!await request.beforeFirstWrite()) {
                    return { entry: 'exit', outcome: { status: 'not-started' } }
                }
                return { entry: 'exit', outcome: INSTALLED }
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
            clearToolGrants: async () => await page.grants.clearToolGrantsForRestore(),
            clearStdioApprovals: async () => await page.approval.clearWorkspaceStdioApprovalsForRestore(),
            auditRestore: async () => true,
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
        }
        return { run: () => page.boot.runRtbBootRestore(picked, target, deps) }
    }

    test.each([
        ['an ok file', GOLDEN_APPROVALS],
        ['a newer file', NEWER_APPROVALS],
    ])('B9 an installed boot restore leaves %s as the exact empty v1 file', async (_name, bytes) => {
        await seed(bytes)
        const page = await load()
        const r = bootRig(page)

        expect(await r.run()).toEqual({ kind: 'finished', result: INSTALLED })

        expect(stored()).toBe(EMPTY_V1)
    })
})
