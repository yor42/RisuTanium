// @vitest-environment happy-dom
/**
 * The grant history clear sits right after the folder clear and the script approvals clear right after that, on the page
 * path (`installRtbRestore`) and the start-up path (`runRtbBootRestore`): the stages run for real with injected collaborators
 * and the script clear is the stage's DEFAULT dependency, over the real approvals store on an in-memory byte store. A failed clear stops the restore with
 * nothing replaced and the new message; every seal is released on a stop; a landed restore and a first-life reload keep the
 * script seal, and the recovery exit releases it. This file loads the script module, so it only runs on a build that has it;
 * the byte-level reproducers are in restoreClearsScriptApprovals.test.ts.
 */
import { beforeEach, afterEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import type { BootBuiltRequest, BootBuiltResult, BootImportFinish, BootImportTarget } from 'src/ts/storage/store2/legacy/bootImport'
import type { CommitKey } from 'src/ts/storage/store2/format'
import type { CommitResult } from 'src/ts/storage/store2/commit'
import type { CopyEnd, RtbInstallFacts } from 'src/ts/drive/rtbRestoreCopy'
import { withCopiedKept } from 'src/ts/drive/rtbRestoreCopy'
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
const JOURNAL_KEY = 'consent/folder-undo/index.json'
const NEWER_JOURNAL = '{"v":3,"entries":[]}'
const FACTS: RtbInstallFacts = { assetsWritten: 0, assetsPresent: 0, skippedAssets: [], inlays: { written: 0, skipped: [], changed: false } }
const HASH = '931b725c0952f3f44273d527d98dfde14d8b9e93ae8389759bba6442c824a82f'
const GOLDEN_APPROVALS = `{"v":1,"approvals":{"w1":{"aaaaaaaa":{"hash":"${HASH}","at":1700000000000}}}}`
const EMPTY_V1 = '{"v":1,"approvals":{}}'
let store: MemoryByteStore
let fw: FolderWire | null

type Loaded = {
    consent: typeof import('src/ts/process/mcp/folder/folderConsent')
    approval: typeof import('src/ts/process/mcp/stdioApproval')
    install: typeof import('src/ts/drive/rtbRestoreInstall')
    boot: typeof import('src/ts/drive/rtbBootRestore')
    grants: typeof import('src/ts/process/mcp/toolGrants')
    scripts: typeof import('src/ts/process/mcp/scriptApprovals')
    history: typeof import('src/ts/process/mcp/folder/folderGrantHistory')
}

/** A fresh page over the same store: every module reloaded. */
async function load(): Promise<Loaded> {
    fw?.uninstall()
    fw = null
    vi.resetModules()
    const page: Loaded = {
        consent: await import('src/ts/process/mcp/folder/folderConsent'),
        approval: await import('src/ts/process/mcp/stdioApproval'),
        install: await import('src/ts/drive/rtbRestoreInstall'),
        boot: await import('src/ts/drive/rtbBootRestore'),
        grants: await import('src/ts/process/mcp/toolGrants'),
        scripts: await import('src/ts/process/mcp/scriptApprovals'),
        history: await import('src/ts/process/mcp/folder/folderGrantHistory'),
    }
    setPageStorageMode({ kind: 'store2' })
    fw = installFolderWire('windows')
    fw.reply = (cmd) => {
        h.log.push(cmd)
        return cmd === 'folder_forget_all' || cmd === 'folder_check_root' ? { ok: true } : { roots: 0, kept: true }
    }
    return page
}

function seed(text: string): void {
    store.files.set(KEY, new TextEncoder().encode(text))
}

function stored(): string {
    return new TextDecoder().decode(store.files.get(KEY)!)
}

function logScriptWrites(): void {
    const inner = store.write.bind(store)
    store.write = async (key, bytes, condition) => {
        if (key === KEY) {
            h.log.push('script-write')
        }
        return await inner(key, bytes, condition)
    }
}

const failScriptWrite = () => { store.failWrite = (key) => (key === KEY ? new Error('disk full') : null) }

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
    function rig(page: Loaded, options: { commit?: () => Promise<CommitResult>, deps?: Partial<RtbInstallDeps> } = {}) {
        const errors: string[] = []
        const releases: boolean[] = []
        const audits: string[] = []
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
            clearToolGrants: async () => { h.log.push('clear-grants'); return await page.grants.clearToolGrantsForRestore() },
            clearStdioApprovals: async () => { h.log.push('clear-stdio'); return await page.approval.clearWorkspaceStdioApprovalsForRestore() },
            auditRestore: async (kind) => { audits.push(kind); return true },
            error: (text) => { errors.push(text) },
            wait: () => { },
            ...options.deps,
        }
        return { plan, hold, errors, releases, audits, commit, deps }
    }

    test('B10 the script clear runs fourth, after the folder clear and before the plugin clear and the commit; a landed restore keeps the script seal and leaves the empty file', async () => {
        seed(GOLDEN_APPROVALS)
        const page = await load()
        logScriptWrites()
        const r = rig(page)

        const end = await page.install.installRtbRestore(r.plan, r.hold, r.deps)

        expect(end.kind).toBe('landed')
        expect(h.log).toEqual(['copy', 'plan', 'clear-grants', 'clear-stdio', 'folder_grants_revoke_all', 'folder_forget_all', 'script-write', 'plugin-clear', 'commit'])
        expect(stored()).toBe(EMPTY_V1)
        expect(await page.scripts.approveScript('w1', 'aaaaaaaa', HASH)).toEqual({ ok: false, reason: 'sealed' })
        expect(await page.scripts.lookupScriptApproval('w1', 'aaaaaaaa', HASH)).toBe(false)
        expect(r.audits).toEqual(['restore'])
    })

    test('B10 a script clear that fails stops with nothing replaced and the new message, before the plugin clear and the commit, with every seal released', async () => {
        seed(GOLDEN_APPROVALS)
        const page = await load()
        failScriptWrite()
        const r = rig(page)

        const end = await page.install.installRtbRestore(r.plan, r.hold, r.deps)

        expect(end).toMatchObject({ kind: 'stopped', outcome: 'nothing-replaced', cause: 'script-approvals-unwritable' })
        expect(r.errors).toEqual([withCopiedKept(language.restoreScriptsClearFailed('disk full'))])
        expect(h.log).not.toContain('plugin-clear')
        expect(h.log).not.toContain('commit')
        expect(r.releases).toEqual([false])
        expect(r.audits).toEqual(['restore-stopped'])
        expect(stored()).toBe(GOLDEN_APPROVALS)
        expect(page.grants.toolGrantsOffered()).toBe(true)
        expect(page.approval.workspaceStdioSealed()).toBe(false)
        expect(await page.consent.bindFolder('w3', 'C:\\work\\z')).toMatchObject({ ok: true })
        store.failWrite = null
        expect(await page.scripts.approveScript('w1', 'bbbbbbbb', HASH)).toEqual({ ok: true })
    })

    test('B10 an earlier clear that fails leaves the script file untouched and the script clear is not run', async () => {
        seed(GOLDEN_APPROVALS)
        const page = await load()
        logScriptWrites()
        const r = rig(page, { deps: { clearFolderConsent: async () => ({ ok: false, detail: 'no folder' }) } })

        const end = await page.install.installRtbRestore(r.plan, r.hold, r.deps)

        expect(end).toMatchObject({ kind: 'stopped', cause: 'folder-consent-unwritable' })
        expect(h.log).not.toContain('script-write')
        expect(stored()).toBe(GOLDEN_APPROVALS)
        expect(await page.scripts.lookupScriptApproval('w1', 'aaaaaaaa', HASH)).toBe(true)
    })

    test('B11 the grant history clear runs right after the folder clear and before the script clear', async () => {
        seed(GOLDEN_APPROVALS)
        const page = await load()
        logScriptWrites()
        const r = rig(page, { deps: { clearGrantHistory: async () => { h.log.push('clear-history'); return await page.history.clearGrantHistoryForRestore() } } })

        expect((await page.install.installRtbRestore(r.plan, r.hold, r.deps)).kind).toBe('landed')

        expect(h.log).toEqual(['copy', 'plan', 'clear-grants', 'clear-stdio', 'folder_grants_revoke_all', 'folder_forget_all', 'clear-history', 'script-write', 'plugin-clear', 'commit'])
    })

    test('B11 a grant history clear that fails stops with nothing replaced and its own message; the script clear, the plugin clear and the commit do not run', async () => {
        seed(GOLDEN_APPROVALS)
        const page = await load()
        logScriptWrites()
        const r = rig(page, { deps: { clearGrantHistory: async () => ({ ok: false, detail: 'journal busy' }) } })

        const end = await page.install.installRtbRestore(r.plan, r.hold, r.deps)

        expect(end).toMatchObject({ kind: 'stopped', outcome: 'nothing-replaced', cause: 'grant-history-unwritable' })
        expect(r.errors).toEqual([withCopiedKept(language.restoreGrantHistoryClearFailed('journal busy'))])
        expect(h.log).not.toContain('script-write')
        expect(h.log).not.toContain('plugin-clear')
        expect(h.log).not.toContain('commit')
        expect(r.releases).toEqual([false])
        expect(stored()).toBe(GOLDEN_APPROVALS)
    })

    test('B11 a journal written by a newer build is not touched, and the real history clear stops the restore', async () => {
        store.files.set(JOURNAL_KEY, new TextEncoder().encode(NEWER_JOURNAL))
        const page = await load()
        const r = rig(page)

        const end = await page.install.installRtbRestore(r.plan, r.hold, r.deps)

        expect(end).toMatchObject({ kind: 'stopped', outcome: 'nothing-replaced', cause: 'grant-history-unwritable' })
        expect(r.errors).toEqual([withCopiedKept(language.restoreGrantHistoryClearFailed('folder undo index: unreadable or newer'))])
        expect(new TextDecoder().decode(store.files.get(JOURNAL_KEY))).toBe(NEWER_JOURNAL)
        expect(h.log).not.toContain('commit')
    })

    test('B10 a restore that stops after the clear (the commit is refused) releases the script seal, with the file already empty', async () => {
        seed(GOLDEN_APPROVALS)
        const page = await load()
        const r = rig(page, { commit: async () => ({ status: 'refused', reason: 'too-new' }) as CommitResult })

        expect((await page.install.installRtbRestore(r.plan, r.hold, r.deps)).kind).toBe('stopped')

        expect(stored()).toBe(EMPTY_V1)
        expect(await page.scripts.approveScript('w1', 'aaaaaaaa', HASH)).toEqual({ ok: true })
    })

    test('B10 an unconfirmed restore keeps the script seal', async () => {
        const page = await load()
        const r = rig(page, { commit: async () => ({ status: 'unknown' }) as CommitResult })

        expect((await page.install.installRtbRestore(r.plan, r.hold, r.deps)).kind).toBe('unconfirmed')

        expect(await page.scripts.approveScript('w1', 'aaaaaaaa', HASH)).toEqual({ ok: false, reason: 'sealed' })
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

    function bootRig(page: Loaded, entry: 'exit' | 'first-life' = 'exit', extra: Partial<RtbBootDeps> = {}) {
        const errors: string[] = []
        const releases: boolean[] = []
        const audits: string[] = []
        let installerStarted = false
        const hold = { busy: {}, release: async (keep: boolean) => { releases.push(keep) } } as unknown as RestoreHold
        const target: BootImportTarget = {
            install: async () => { throw new Error('unused') },
            readColdStorageItem: async () => ({ status: 'missing' }),
            installBuiltTree: async (request: BootBuiltRequest): Promise<BootBuiltResult> => {
                if (!await request.beforeFirstWrite()) {
                    return { entry, outcome: { status: 'not-started' } }
                }
                installerStarted = true
                return { entry, outcome: INSTALLED }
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
            clearToolGrants: async () => { h.log.push('clear-grants'); return await page.grants.clearToolGrantsForRestore() },
            clearStdioApprovals: async () => { h.log.push('clear-stdio'); return await page.approval.clearWorkspaceStdioApprovalsForRestore() },
            auditRestore: async (kind) => { audits.push(kind); return true },
            clearGrants: async () => { h.log.push('plugin-clear') },
            stageKeys: async () => { h.log.push('stage-keys'); return null },
            applySides: async () => [],
            notice: async () => { },
            error: (text) => { errors.push(text) },
            waitAlert: async () => { },
            wait: () => { },
            clearAlert: () => { },
            markReload: () => { },
            reload: () => { h.log.push('reload') },
            ...extra,
        }
        return { run: () => page.boot.runRtbBootRestore(picked, target, deps), errors, releases, audits, installerStarted: () => installerStarted }
    }

    test('B10 the script clear comes right after the folder clear and before the plugin clear and the staging', async () => {
        seed(GOLDEN_APPROVALS)
        const page = await load()
        logScriptWrites()
        const r = bootRig(page)

        expect(await r.run()).toEqual({ kind: 'finished', result: INSTALLED })

        expect(h.log).toEqual(['clear-grants', 'clear-stdio', 'folder_grants_revoke_all', 'folder_forget_all', 'script-write', 'plugin-clear', 'stage-keys'])
        expect(r.installerStarted()).toBe(true)
        expect(stored()).toBe(EMPTY_V1)
    })

    test('B10 a script clear that fails ends cancelled with the new message: no installer, no plugin clear, no staging, every seal released', async () => {
        seed(GOLDEN_APPROVALS)
        const page = await load()
        failScriptWrite()
        const r = bootRig(page)

        expect(await r.run()).toEqual({ kind: 'cancelled' })

        expect(r.errors).toEqual([withCopiedKept(language.restoreScriptsClearFailed('disk full'))])
        expect(r.installerStarted()).toBe(false)
        expect(h.log).not.toContain('plugin-clear')
        expect(h.log).not.toContain('stage-keys')
        expect(r.releases).toEqual([false])
        expect(r.audits).toEqual(['restore-stopped'])
        expect(stored()).toBe(GOLDEN_APPROVALS)
        expect(page.grants.toolGrantsOffered()).toBe(true)
        expect(page.approval.workspaceStdioSealed()).toBe(false)
        store.failWrite = null
        expect(await page.scripts.approveScript('w1', 'bbbbbbbb', HASH)).toEqual({ ok: true })
    })

    test('B11 the grant history clear comes right after the folder clear and before the script clear', async () => {
        seed(GOLDEN_APPROVALS)
        const page = await load()
        logScriptWrites()
        const r = bootRig(page, 'exit', { clearGrantHistory: async () => { h.log.push('clear-history'); return await page.history.clearGrantHistoryForRestore() } })

        expect(await r.run()).toEqual({ kind: 'finished', result: INSTALLED })

        expect(h.log).toEqual(['clear-grants', 'clear-stdio', 'folder_grants_revoke_all', 'folder_forget_all', 'clear-history', 'script-write', 'plugin-clear', 'stage-keys'])
    })

    test('B11 a grant history clear that fails ends cancelled with its own message: no script clear, no installer, no staging, every seal released', async () => {
        seed(GOLDEN_APPROVALS)
        const page = await load()
        logScriptWrites()
        const r = bootRig(page, 'exit', { clearGrantHistory: async () => ({ ok: false, detail: 'journal busy' }) })

        expect(await r.run()).toEqual({ kind: 'cancelled' })

        expect(r.errors).toEqual([withCopiedKept(language.restoreGrantHistoryClearFailed('journal busy'))])
        expect(r.installerStarted()).toBe(false)
        expect(h.log).not.toContain('script-write')
        expect(h.log).not.toContain('stage-keys')
        expect(r.releases).toEqual([false])
        expect(stored()).toBe(GOLDEN_APPROVALS)
    })

    test('B11 a journal written by a newer build is not touched, and the real history clear cancels the restore', async () => {
        store.files.set(JOURNAL_KEY, new TextEncoder().encode(NEWER_JOURNAL))
        const page = await load()
        const r = bootRig(page)

        expect(await r.run()).toEqual({ kind: 'cancelled' })

        expect(r.errors).toEqual([withCopiedKept(language.restoreGrantHistoryClearFailed('folder undo index: unreadable or newer'))])
        expect(new TextDecoder().decode(store.files.get(JOURNAL_KEY))).toBe(NEWER_JOURNAL)
        expect(r.installerStarted()).toBe(false)
    })

    test('B10 the recovery exit releases the script seal like the other seals, with the file empty', async () => {
        seed(GOLDEN_APPROVALS)
        const page = await load()
        const r = bootRig(page, 'exit')

        expect(await r.run()).toEqual({ kind: 'finished', result: INSTALLED })

        expect(stored()).toBe(EMPTY_V1)
        expect(await page.scripts.approveScript('w1', 'aaaaaaaa', HASH)).toEqual({ ok: true })
    })

    test('B10 a first-life reload keeps the script seal after the reload was called', async () => {
        seed(GOLDEN_APPROVALS)
        const page = await load()
        const r = bootRig(page, 'first-life')

        void r.run()
        await vi.waitFor(() => { expect(h.log).toContain('reload') })

        expect(stored()).toBe(EMPTY_V1)
        expect(await page.scripts.approveScript('w1', 'aaaaaaaa', HASH)).toEqual({ ok: false, reason: 'sealed' })
    })
})
