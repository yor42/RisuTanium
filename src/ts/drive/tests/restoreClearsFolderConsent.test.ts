// @vitest-environment happy-dom
/**
 * A `.rtb` restore clears the workspaces' folder links right after the stdio approvals and before it stages or installs
 * anything, on the page path (`installRtbRestore`) and the start-up path (`runRtbBootRestore`). The stages run for real with
 * injected collaborators; the folder clear is the stage's DEFAULT dependency (never injected here), over the real consent
 * store on an in-memory byte store, with the folder commands answered at the invoke wire. On the desktop the native allow
 * set is emptied before the empty v1 file is written; on Android and the web no folder command is sent. Nothing here says
 * anything about the native side itself.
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
import { setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { WireOs } from 'src/ts/storage/tests/tauriWireFake'
import { installFolderWire, RejectWith, type FolderWire } from 'src/ts/process/mcp/folder/tests/folderWire'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    log: [] as string[],
    notices: [] as string[],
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

const KEY = 'consent/folder-bindings.json'
const FACTS: RtbInstallFacts = { assetsWritten: 0, assetsPresent: 0, skippedAssets: [], inlays: { written: 0, skipped: [], changed: false } }
const X = 'C:\\work\\x'
const Y = 'C:\\work\\y'
const EMPTY_V1 = { v: 1, bindings: {} }
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
let store: MemoryByteStore
let fw: FolderWire | null
let wireOs: WireOs | 'web' = 'windows'

type Loaded = {
    consent: typeof import('src/ts/process/mcp/folder/folderConsent')
    approval: typeof import('src/ts/process/mcp/stdioApproval')
    install: typeof import('src/ts/drive/rtbRestoreInstall')
    boot: typeof import('src/ts/drive/rtbBootRestore')
    grants: typeof import('src/ts/process/mcp/toolGrants')
    /** The reloaded graph's own page-mode module: a mode set on it is the one the reloaded consent reads. */
    mode: typeof import('src/ts/storage/pageStorageMode')
}

/** A fresh page over the same store: every module reloaded, so the consent state is read again. */
async function load(): Promise<Loaded> {
    // The modules load with no wire installed (the app's own startup code reads the Tauri window at import); the wire is
    // installed afterwards, since the folder commands and the operating system are read at call time.
    fw?.uninstall()
    fw = null
    vi.resetModules()
    const page: Loaded = {
        consent: await import('src/ts/process/mcp/folder/folderConsent'),
        approval: await import('src/ts/process/mcp/stdioApproval'),
        install: await import('src/ts/drive/rtbRestoreInstall'),
        boot: await import('src/ts/drive/rtbBootRestore'),
        grants: await import('src/ts/process/mcp/toolGrants'),
        mode: await import('src/ts/storage/pageStorageMode'),
    }
    setPageStorageMode({ kind: 'store2' })
    if (wireOs !== 'web') {
        fw = installFolderWire(wireOs)
        fw.reply = (cmd) => {
            h.log.push(cmd)
            return cmd === 'folder_forget_all' || cmd === 'folder_check_root' ? { ok: true } : { roots: 0, kept: true }
        }
    }
    return page
}

/** The operating system the next `load()` installs the wire for; `web` has no Tauri wire at all. */
function useOs(os: WireOs | 'web'): void {
    wireOs = os
}

/** Bindings for two workspaces written by the real `bindFolder`, then a fresh page over the same bytes. */
async function seedBindings(): Promise<void> {
    const first = await load()
    expect(await first.consent.bindFolder('w1', X)).toEqual({ ok: true, persisted: true })
    expect(await first.consent.bindFolder('w2', Y)).toEqual({ ok: true, persisted: true })
    h.log.length = 0
}

function stored(): unknown {
    return JSON.parse(new TextDecoder().decode(store.files.get(KEY)!))
}

function logConsentWrites(): void {
    const inner = store.write.bind(store)
    store.write = async (key, bytes, condition) => {
        if (key === KEY) {
            h.log.push('consent-write')
        }
        return await inner(key, bytes, condition)
    }
}

const failConsentWrite = () => { store.failWrite = (key) => (key === KEY ? new Error('disk full') : null) }

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    h.log.length = 0
    h.notices.length = 0
    fw = null
    useOs('windows')
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    fw?.uninstall()
    vi.restoreAllMocks()
})

describe('the page restore (installRtbRestore)', () => {
    interface Rig {
        plan: RtbInstallPlan
        hold: RestoreHold
        errors: string[]
        releases: boolean[]
        audits: string[]
        commit: ReturnType<typeof vi.fn>
        deps: Partial<RtbInstallDeps>
    }

    /** The folder clear is not in `deps`: the stage's own default wiring runs. */
    function rig(page: Loaded, options: { commit?: () => Promise<CommitResult> } = {}): Rig {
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
        }
        return { plan, hold, errors, releases, audits, commit, deps }
    }

    test('F14 the clear runs after the stdio clear, empties the native set before the consent write, and precedes the plugin clear and the commit; a landed restore keeps the seal', async () => {
        await seedBindings()
        const page = await load()
        logConsentWrites()
        const r = rig(page)

        const end = await page.install.installRtbRestore(r.plan, r.hold, r.deps)

        expect(end.kind).toBe('landed')
        expect(h.log).toEqual(['copy', 'plan', 'clear-grants', 'clear-stdio', 'folder_grants_revoke_all', 'folder_forget_all', 'consent-write', 'plugin-clear', 'commit'])
        expect(stored()).toEqual(EMPTY_V1)
        expect(await page.consent.bindFolder('w3', 'C:\\work\\z')).toEqual({ ok: false, reason: 'sealed' })
        expect(await page.consent.getFolderConsent('w1')).toBeNull()
        expect(r.audits).toEqual(['restore'])
    })

    test('T2a-page a restore on a page whose mode is not store2 still revokes the grants before forget_all', async () => {
        await seedBindings()
        const page = await load()
        page.mode.resetPageStorageModeForTests()
        logConsentWrites()
        const r = rig(page)

        const end = await page.install.installRtbRestore(r.plan, r.hold, r.deps)

        expect(end.kind).toBe('landed')
        expect(h.log.filter((entry) => entry.startsWith('folder_') || entry === 'consent-write')).toEqual(['folder_grants_revoke_all', 'folder_forget_all', 'consent-write'])
    })

    test('T2c a rejected folder_grants_revoke_all stops with nothing replaced and the log ends at the revoke', async () => {
        await seedBindings()
        const before = Array.from(store.files.get(KEY)!)
        const page = await load()
        fw!.reply = (cmd) => {
            h.log.push(cmd)
            return cmd === 'folder_grants_revoke_all' ? new RejectWith('io') : { ok: true }
        }
        const r = rig(page)

        const end = await page.install.installRtbRestore(r.plan, r.hold, r.deps)

        expect(end).toMatchObject({ kind: 'stopped', outcome: 'nothing-replaced', cause: 'folder-consent-unwritable' })
        expect(r.errors).toEqual([withCopiedKept(language.restoreFolderClearFailed('folder_grants_revoke_all: io'))])
        expect(r.commit).not.toHaveBeenCalled()
        expect(h.log).toEqual(['copy', 'plan', 'clear-grants', 'clear-stdio', 'folder_grants_revoke_all'])
        expect(Array.from(store.files.get(KEY)!)).toEqual(before)
        expect(await page.consent.bindFolder('w3', 'C:\\work\\z')).toMatchObject({ ok: true })
    })

    test('M91 an unreadable and a newer consent file are overwritten with the empty v1 file', async () => {
        for (const bytes of [new TextEncoder().encode('not json {'), encode({ v: 2, bindings: { w1: { canon: X, at: 1 } } })]) {
            store.files.set(KEY, bytes)
            const page = await load()
            const r = rig(page)

            expect((await page.install.installRtbRestore(r.plan, r.hold, r.deps)).kind).toBe('landed')

            expect(stored()).toEqual(EMPTY_V1)
        }
    })

    test('M92 a desktop restore sends folder_forget_all exactly once', async () => {
        await seedBindings()
        const page = await load()
        const r = rig(page)

        await page.install.installRtbRestore(r.plan, r.hold, r.deps)

        expect(h.log.filter((entry) => entry === 'folder_forget_all')).toHaveLength(1)
        expect(h.log.filter((entry) => entry === 'folder_grants_revoke_all')).toHaveLength(1)
        expect(h.log.filter((entry) => entry.startsWith('folder_') && entry !== 'folder_forget_all' && entry !== 'folder_grants_revoke_all')).toEqual([])
    })

    test('F14 a rejected folder_forget_all stops with nothing replaced before the staging, names the folder message and leaves the file and the seal alone', async () => {
        await seedBindings()
        const before = Array.from(store.files.get(KEY)!)
        const page = await load()
        fw!.reply = (cmd) => {
            h.log.push(cmd)
            return cmd === 'folder_forget_all' ? new RejectWith('io') : { ok: true }
        }
        const r = rig(page)

        const end = await page.install.installRtbRestore(r.plan, r.hold, r.deps)

        expect(end).toMatchObject({ kind: 'stopped', outcome: 'nothing-replaced', cause: 'folder-consent-unwritable' })
        expect(r.errors).toEqual([withCopiedKept(language.restoreFolderClearFailed('folder_forget_all: io'))])
        expect(r.commit).not.toHaveBeenCalled()
        expect(h.log).toEqual(['copy', 'plan', 'clear-grants', 'clear-stdio', 'folder_grants_revoke_all', 'folder_forget_all'])
        expect(r.releases).toEqual([false])
        expect(r.audits).toEqual(['restore-stopped'])
        expect(Array.from(store.files.get(KEY)!)).toEqual(before)
        expect(await page.consent.bindFolder('w3', 'C:\\work\\z')).toMatchObject({ ok: true })
    })

    test('F14 a consent write that throws stops the same way, with the file unchanged and no later stage', async () => {
        await seedBindings()
        const before = Array.from(store.files.get(KEY)!)
        const page = await load()
        failConsentWrite()
        const r = rig(page)

        const end = await page.install.installRtbRestore(r.plan, r.hold, r.deps)

        expect(end).toMatchObject({ kind: 'stopped', outcome: 'nothing-replaced', cause: 'folder-consent-unwritable' })
        expect(r.errors).toEqual([withCopiedKept(language.restoreFolderClearFailed('disk full'))])
        expect(r.errors[0]).toContain('disk full')
        expect(h.log).not.toContain('plugin-clear')
        expect(r.commit).not.toHaveBeenCalled()
        expect(Array.from(store.files.get(KEY)!)).toEqual(before)
        store.failWrite = null
        expect(await page.consent.bindFolder('w3', 'C:\\work\\z')).toMatchObject({ ok: true })
    })

    test('M-seal a restore that stops after the clear (the commit is refused) lifts the folder seal; an unconfirmed one keeps it', async () => {
        const first = await load()
        const stopped = rig(first, { commit: async () => ({ status: 'refused', reason: 'too-new' }) as CommitResult })
        expect((await first.install.installRtbRestore(stopped.plan, stopped.hold, stopped.deps)).kind).toBe('stopped')
        expect(await first.consent.bindFolder('w3', 'C:\\work\\z')).toMatchObject({ ok: true })

        const second = await load()
        const unconfirmed = rig(second, { commit: async () => ({ status: 'unknown' }) as CommitResult })
        expect((await second.install.installRtbRestore(unconfirmed.plan, unconfirmed.hold, unconfirmed.deps)).kind).toBe('unconfirmed')
        expect(await second.consent.bindFolder('w3', 'C:\\work\\z')).toEqual({ ok: false, reason: 'sealed' })
    })

    test.each([['android', ['folder_forget_all']], ['web', []]] as const)('F14v %s: the empty v1 file is written, only the expected folder commands are sent and the restore lands', async (os, commands) => {
        await seedBindings()
        useOs(os)
        const page = await load()
        const r = rig(page)

        const end = await page.install.installRtbRestore(r.plan, r.hold, r.deps)

        expect(end.kind).toBe('landed')
        // Android forgets its native rows (and never a grant command); a page with no Tauri shell sends nothing.
        expect(h.log.filter((entry) => entry.startsWith('folder_'))).toEqual(commands)
        expect(stored()).toEqual(EMPTY_V1)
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

    /** The folder clear is not in `deps`: the start-up restore's own default wiring runs. */
    function bootRig(page: Loaded, over: Partial<RtbBootDeps> = {}) {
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
                    return { entry: 'exit', outcome: { status: 'not-started' } }
                }
                installerStarted = true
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
            clearToolGrants: async () => { h.log.push('clear-grants'); return await page.grants.clearToolGrantsForRestore() },
            clearStdioApprovals: async () => { h.log.push('clear-stdio'); return await page.approval.clearWorkspaceStdioApprovalsForRestore() },
            auditRestore: async (kind) => { audits.push(kind); return true },
            clearGrants: async () => { h.log.push('plugin-clear') },
            stageKeys: async () => { h.log.push('stage-keys'); return null },
            applySides: async () => [],
            notice: async (text) => { h.notices.push(text) },
            error: (text) => { errors.push(text) },
            waitAlert: async () => { },
            wait: () => { },
            clearAlert: () => { },
            markReload: () => { },
            reload: () => { },
            ...over,
        }
        return { run: () => page.boot.runRtbBootRestore(picked, target, deps), errors, releases, audits, installerStarted: () => installerStarted }
    }

    test('F14 the clear comes right after the stdio clear, empties the native set before the consent write, and precedes the plugin clear and the staging', async () => {
        await seedBindings()
        const page = await load()
        logConsentWrites()
        const r = bootRig(page)

        const end = await r.run()

        expect(end).toEqual({ kind: 'finished', result: INSTALLED })
        expect(h.log).toEqual(['clear-grants', 'clear-stdio', 'folder_grants_revoke_all', 'folder_forget_all', 'consent-write', 'plugin-clear', 'stage-keys'])
        expect(r.installerStarted()).toBe(true)
        expect(stored()).toEqual(EMPTY_V1)
    })

    test('F14 T2a-boot a start-up restore on a page whose mode is still unset revokes grants before forget_all', async () => {
        await seedBindings()
        const page = await load()
        page.mode.resetPageStorageModeForTests()
        logConsentWrites()
        const r = bootRig(page)

        const end = await r.run()

        expect(end).toEqual({ kind: 'finished', result: INSTALLED })
        expect(h.log.filter((entry) => entry.startsWith('folder_') || entry === 'consent-write')).toEqual(['folder_grants_revoke_all', 'folder_forget_all', 'consent-write'])
    })

    test('T2c a rejected folder_grants_revoke_all ends cancelled and the log ends at the revoke', async () => {
        await seedBindings()
        const before = Array.from(store.files.get(KEY)!)
        const page = await load()
        fw!.reply = (cmd) => {
            h.log.push(cmd)
            return cmd === 'folder_grants_revoke_all' ? new RejectWith('io') : { ok: true }
        }
        const r = bootRig(page)

        expect(await r.run()).toEqual({ kind: 'cancelled' })

        expect(r.errors).toEqual([withCopiedKept(language.restoreFolderClearFailed('folder_grants_revoke_all: io'))])
        expect(r.installerStarted()).toBe(false)
        expect(h.log).toEqual(['clear-grants', 'clear-stdio', 'folder_grants_revoke_all'])
        expect(Array.from(store.files.get(KEY)!)).toEqual(before)
    })

    test('M91 an unreadable and a newer consent file are overwritten with the empty v1 file', async () => {
        for (const bytes of [new TextEncoder().encode('not json {'), encode({ v: 2, bindings: { w1: { canon: X, at: 1 } } })]) {
            store.files.set(KEY, bytes)
            const page = await load()
            const r = bootRig(page)

            expect(await r.run()).toEqual({ kind: 'finished', result: INSTALLED })

            expect(stored()).toEqual(EMPTY_V1)
        }
    })

    test('M92 a desktop restore sends folder_forget_all exactly once', async () => {
        await seedBindings()
        const page = await load()
        const r = bootRig(page)

        await r.run()

        expect(h.log.filter((entry) => entry === 'folder_forget_all')).toHaveLength(1)
    })

    test('F14 a rejected folder_forget_all ends cancelled with the folder message: no installer, no plugin clear, no staging, every seal released', async () => {
        await seedBindings()
        const before = Array.from(store.files.get(KEY)!)
        const page = await load()
        fw!.reply = (cmd) => {
            h.log.push(cmd)
            return cmd === 'folder_forget_all' ? new RejectWith('io') : { ok: true }
        }
        const r = bootRig(page)

        const end: BootImportEnd = await r.run()

        expect(end).toEqual({ kind: 'cancelled' })
        expect(r.errors).toEqual([withCopiedKept(language.restoreFolderClearFailed('folder_forget_all: io'))])
        expect(r.installerStarted()).toBe(false)
        expect(h.log).toEqual(['clear-grants', 'clear-stdio', 'folder_grants_revoke_all', 'folder_forget_all'])
        expect(r.releases).toEqual([false])
        expect(r.audits).toEqual(['restore-stopped'])
        expect(Array.from(store.files.get(KEY)!)).toEqual(before)
        expect(await page.consent.bindFolder('w3', 'C:\\work\\z')).toMatchObject({ ok: true })
    })

    test('F14 a consent write that throws ends cancelled the same way with the file unchanged', async () => {
        await seedBindings()
        const before = Array.from(store.files.get(KEY)!)
        const page = await load()
        failConsentWrite()
        const r = bootRig(page)

        expect(await r.run()).toEqual({ kind: 'cancelled' })

        expect(r.errors).toEqual([withCopiedKept(language.restoreFolderClearFailed('disk full'))])
        expect(h.log).not.toContain('plugin-clear')
        expect(h.log).not.toContain('stage-keys')
        expect(Array.from(store.files.get(KEY)!)).toEqual(before)
    })

    test('M-seal a restore that stops after the clear (the staging throws) lifts the folder seal', async () => {
        const page = await load()
        const r = bootRig(page, { stageKeys: async () => { throw new Error('staging failed') } })

        expect(await r.run()).toEqual({ kind: 'cancelled' })

        expect(await page.consent.bindFolder('w3', 'C:\\work\\z')).toMatchObject({ ok: true })
    })

    test.each([['android', ['folder_forget_all']], ['web', []]] as const)('F14v %s: the empty v1 file is written and only the expected folder commands are sent', async (os, commands) => {
        await seedBindings()
        useOs(os)
        const page = await load()
        const r = bootRig(page)

        expect(await r.run()).toEqual({ kind: 'finished', result: INSTALLED })

        // Android forgets its native rows (and never a grant command); a page with no Tauri shell sends nothing.
        expect(h.log.filter((entry) => entry.startsWith('folder_'))).toEqual(commands)
        expect(stored()).toEqual(EMPTY_V1)
    })
})
