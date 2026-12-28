// @vitest-environment happy-dom
/**
 * Every restore entry on a Node-served page switches off the server's workspace folders: the `.bin` import (page and start-up)
 * and the `.rtb` restore (page and start-up) each send exactly one `restore-clear`, whatever the page mode or the server's
 * caps (the start-up restore runs before store2), and a failed clear stops the restore like a failed consent write. The entry
 * functions are the real ones with injected collaborators; the folder clear is their default dependency over the real
 * consent store on an in-memory byte store; the server is the fetch seam. The server's own clear is pinned in
 * `nodeWorkspaceRoutes.test.ts`. The same entries also send one `restore-clear` of the server's MCP programs, through a
 * stubbed global `fetch`. (NR) = new-rule regression: the base never sends `restore-clear`; (RR) = fails there on the
 * missing clear of the programs.
 */
import { beforeEach, afterEach, describe, expect, test, vi } from 'vitest'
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
import type { RtbInstallDeps, RtbInstallPlan } from 'src/ts/drive/rtbRestoreInstall'
import type { RtbBootDeps } from 'src/ts/drive/rtbBootRestore'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
}))

vi.mock('src/ts/storage/nodeStorage', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/nodeStorage')>()),
    nodeServerAuthHeader: async () => 'page-sig',
}))

vi.mock('src/ts/storage/store/appStore', () => ({
    getAppStore: async () => h.store,
    nodeRequestAuth: async () => async () => 'page-sig',
}))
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

type Loaded = {
    install: typeof import('src/ts/drive/rtbRestoreInstall')
    boot: typeof import('src/ts/drive/rtbBootRestore')
    grants: typeof import('src/ts/process/mcp/toolGrants')
    approval: typeof import('src/ts/process/mcp/stdioApproval')
    device: typeof import('src/ts/drive/deviceConsentClear')
}

/** What the stub server saw: one entry per `restore-clear`, with the auth header it carried. */
let clears: string[] = []
let restoreAnswer: () => Response = () => json({ ok: true, off: 0 })

/** One entry per `restore-clear` of the MCP programs. */
let programClears: string[] = []
let programAnswer: () => Response = () => json({ ok: true, removed: 0 })

/** One entry per clear of the reminders the server sends. */
let reminderClears: string[] = []

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), { status })
}

/**
 * A fresh page over the same store: every module reloaded. A Node page with the page mode and caps the entry runs under:
 * `unset` is the start-up restore's mode, and a failing caps read must not matter.
 */
async function load(mode: 'store2' | 'unset', caps: 'workspace' | 'failing'): Promise<Loaded> {
    vi.resetModules()
    const backend = await import('src/ts/process/mcp/folder/folderBackendNode')
    const nodeStorage = await import('src/ts/storage/nodeStorage')
    const pageMode = await import('src/ts/storage/pageStorageMode')
    const page: Loaded = {
        install: await import('src/ts/drive/rtbRestoreInstall'),
        boot: await import('src/ts/drive/rtbBootRestore'),
        grants: await import('src/ts/process/mcp/toolGrants'),
        approval: await import('src/ts/process/mcp/stdioApproval'),
        device: await import('src/ts/drive/deviceConsentClear'),
    }
    Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
    pageMode.resetPageStorageModeForTests()
    if (mode === 'store2') {
        pageMode.setPageStorageMode({ kind: 'store2' })
    }
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
        if (url === '/api/mcp-programs/restore-clear') {
            programClears.push(String((init.headers as Record<string, string>)['risu-auth']))
            return programAnswer()
        }
        if (url === '/api/push/reminders/clear') {
            reminderClears.push(String((init.headers as Record<string, string>)['risu-auth']))
            return json({ epoch: 'epoch-2' })
        }
        throw new TypeError(`no server for ${url}`)
    })
    nodeStorage.setNodeCapsSourceForTests({
        fetch: async () => {
            if (caps === 'failing') {
                throw new TypeError('down')
            }
            return json({ workspace: 1, now: Date.now() })
        },
        authHeader: async () => 'caps-auth',
    })
    backend.setNodeFolderSourceForTests({
        origin: 'http://h',
        authHeader: async () => 'sig-1',
        fetch: async (url, init) => {
            if (url === 'http://h/api/workspace/restore-clear') {
                clears.push(String((init.headers as Record<string, string>)['risu-auth']))
                return restoreAnswer()
            }
            return json({ ok: true, on: [] })
        },
    })
    return page
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    clears = []
    restoreAnswer = () => json({ ok: true, off: 0 })
    programClears = []
    programAnswer = () => json({ ok: true, removed: 0 })
    reminderClears = []
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    Reflect.deleteProperty(globalThis, '__NODE__')
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('the .bin import', () => {
    test.each([
        ['the page import (store2, caps with the workspace)', 'store2', 'workspace', 'page-refused'],
        ['the start-up import (page mode unset, caps failing)', 'unset', 'failing', 'boot-cancelled'],
    ] as const)('(NR) %s sends one restore-clear; the notice names folder links exactly when a switch was on', async (_label, mode, caps, outcome) => {
        let page = await load(mode, caps)
        restoreAnswer = () => json({ ok: true, off: 2 })
        const cleared = await page.device.clearDeviceConsentForImport()
        expect(programClears).toEqual(['page-sig'])
        expect(clears).toEqual(['sig-1'])
        const folderStore = cleared.stores.find((entry) => entry.store === 'folder-links')
        expect(folderStore).toMatchObject({ state: 'cleared', removed: true })
        const notices = page.device.settleDeviceConsent(cleared, outcome).notices
        expect(notices.join('\n')).toContain(language.binImportConsent.folderLinks)

        clears = []
        page = await load(mode, caps)
        restoreAnswer = () => json({ ok: true, off: 0 })
        const none = await page.device.clearDeviceConsentForImport()
        expect(clears).toEqual(['sig-1'])
        expect(none.stores.find((entry) => entry.store === 'folder-links')).toMatchObject({ state: 'cleared', removed: false })
        expect(page.device.settleDeviceConsent(none, outcome).notices).toEqual([])
    })

    test('(NR) a failing restore-clear fails the folder store with its detail and the import still clears the others', async () => {
        const page = await load('store2', 'workspace')
        restoreAnswer = () => json({}, 500)

        const cleared = await page.device.clearDeviceConsentForImport()

        expect(cleared.stores.find((entry) => entry.store === 'folder-links')).toMatchObject({ state: 'failed', detail: 'workspace_restore_clear: 500' })
        expect(cleared.stores.map((entry) => entry.state)).toEqual(['cleared', 'cleared', 'failed', 'cleared', 'cleared', 'cleared'])
    })
})

describe('the .rtb page restore (installRtbRestore)', () => {
    function rig(page: Loaded) {
        const errors: string[] = []
        const commit = vi.fn(async (): Promise<CommitResult> => ({ status: 'committed', flushed: true }) as CommitResult)
        const plan = {
            store2: { blocks: [], tails: new Map(), root: ['root', 1, 2] },
            manifest: { omitted: [] },
            target: { committer: { readCommit: async () => ({}), commit }, backend: {} },
            base: { seq: 1, at: 1, currentKey: 'k' },
            side: [],
            held: null,
        } as unknown as RtbInstallPlan
        const hold = { busy: {}, guard: { check: async () => true }, lock: 'write-lock', release: async () => { } } as unknown as RestoreHold
        const deps: Partial<RtbInstallDeps> = {
            copy: async (): Promise<CopyEnd> => ({ kind: 'copied', facts: FACTS }),
            baseManifest: async () => ({ status: 'ok', manifest: { fixed: { legacyKeep: null }, req: [] } }) as never,
            planRestore: () => ({ newUnits: [], build: () => { throw new Error('not built') } }) as never,
            clearToolGrants: async () => await page.grants.clearToolGrantsForRestore(),
            clearStdioApprovals: async () => await page.approval.clearWorkspaceStdioApprovalsForRestore(),
            auditRestore: async () => true,
            error: (text) => { errors.push(text) },
            wait: () => { },
        }
        return { plan, hold, errors, commit, deps }
    }

    test('(NR) the restore sends one restore-clear and lands', async () => {
        const page = await load('store2', 'workspace')
        const r = rig(page)

        expect((await page.install.installRtbRestore(r.plan, r.hold, r.deps)).kind).toBe('landed')

        expect(clears).toEqual(['sig-1'])
        expect(reminderClears).toEqual(['page-sig'])
    })

    test('(RR) the restore sends one restore-clear of the MCP programs', async () => {
        const page = await load('store2', 'workspace')
        const r = rig(page)

        expect((await page.install.installRtbRestore(r.plan, r.hold, r.deps)).kind).toBe('landed')

        expect(programClears).toEqual(['page-sig'])
    })

    test('(NR) a failing clear of the MCP programs stops with nothing replaced; an older server passes', async () => {
        let page = await load('store2', 'workspace')
        programAnswer = () => json({}, 500)
        let r = rig(page)

        expect(await page.install.installRtbRestore(r.plan, r.hold, r.deps)).toMatchObject({ kind: 'stopped', outcome: 'nothing-replaced' })
        expect(r.errors).toEqual([withCopiedKept(language.mcpStdioApprovalsClearFailed('mcp-programs restore-clear: 500'))])
        expect(r.commit).not.toHaveBeenCalled()

        page = await load('store2', 'workspace')
        programAnswer = () => new Response('Not Found', { status: 404 })
        r = rig(page)
        expect((await page.install.installRtbRestore(r.plan, r.hold, r.deps)).kind).toBe('landed')
    })

    test('(NR) a failing restore-clear stops with nothing replaced and names the clear', async () => {
        const page = await load('store2', 'workspace')
        restoreAnswer = () => json({}, 500)
        const r = rig(page)

        const end = await page.install.installRtbRestore(r.plan, r.hold, r.deps)

        expect(end).toMatchObject({ kind: 'stopped', outcome: 'nothing-replaced', cause: 'folder-consent-unwritable' })
        expect(r.errors).toEqual([withCopiedKept(language.restoreFolderClearFailed('workspace_restore_clear: 500'))])
        expect(r.commit).not.toHaveBeenCalled()
    })
})

describe('the .rtb start-up restore (runRtbBootRestore)', () => {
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
                return { entry: 'exit', outcome: INSTALLED }
            },
        } as unknown as BootImportTarget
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
            error: (text) => { errors.push(text) },
            waitAlert: async () => { },
            wait: () => { },
            clearAlert: () => { },
            markReload: () => { },
            reload: () => { },
        }
        return { run: () => page.boot.runRtbBootRestore(picked, target, deps), errors, installerStarted: () => installerStarted }
    }

    test('(NR) with the page mode unset and the caps failing the restore still sends one restore-clear and installs', async () => {
        const page = await load('unset', 'failing')
        const r = bootRig(page)

        expect(await r.run()).toEqual({ kind: 'finished', result: INSTALLED })

        expect(programClears).toEqual(['page-sig'])
        expect(clears).toEqual(['sig-1'])
        expect(reminderClears).toEqual(['page-sig'])
        expect(r.installerStarted()).toBe(true)
    })

    test('(NR) a failing restore-clear ends cancelled before the installer with the clear named', async () => {
        const page = await load('unset', 'failing')
        restoreAnswer = () => json({}, 500)
        const r = bootRig(page)

        const end: BootImportEnd = await r.run()

        expect(end).toEqual({ kind: 'cancelled' })
        expect(r.errors).toEqual([withCopiedKept(language.restoreFolderClearFailed('workspace_restore_clear: 500'))])
        expect(r.installerStarted()).toBe(false)
    })
})
