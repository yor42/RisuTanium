// @vitest-environment happy-dom
/**
 * A `.rtb` restore empties the folder links and the grant-owned part of the folder undo journal, and leaves the workspace
 * part alone (#1269 T6-4 W23, #2293): a workspace-only journal's index and copies are byte-equal after the restore, and a
 * grant entry and its copy are gone while the workspace entry and its copy stay, on the page path and the start-up path. Same
 * harness as the folder consent clear.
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
import { decodeIndex, encodeIndex, type FolderUndoEntry } from 'src/ts/process/mcp/folder/folderUndoPlan'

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

const JOURNAL_INDEX = 'consent/folder-undo/index.json'
const JOURNAL_BLOB = 'consent/folder-undo/p-0001'
const GRANT_BLOB = 'consent/folder-undo/p-0002'
const BEFORE = 'b'.repeat(64)
const AFTER = 'c'.repeat(64)

function workspaceEntry(): FolderUndoEntry {
    return { id: 'e1', at: 1_700_000_000_000, state: 'done', run: 'r1', conv: 'c1', ws: 'w1', rootKey: 'rk', op: 'replace', rel: 'a.txt', preKey: JOURNAL_BLOB, preHash: BEFORE, postHash: AFTER, mode: null, tmp: null, size: 26 }
}

function grantEntry(): FolderUndoEntry {
    return {
        id: 'g1', at: 1_700_000_000_001, state: 'done', run: 'r2', conv: 'c2', ws: null, owner: { kind: 'grant', sub: { kind: 'assistant', id: 'x' } },
        rootKey: 'rk', op: 'replace', rel: 'b.txt', preKey: GRANT_BLOB, preHash: BEFORE, postHash: AFTER, mode: null, tmp: null, size: 26,
    }
}

/** A journal as the engine writes it: an index naming a copy per entry, and the copies. A grant entry makes the index v2. */
function seedJournal(withGrant = false): Record<string, number[]> {
    store.files.set(JOURNAL_INDEX, encodeIndex(withGrant ? [workspaceEntry(), grantEntry()] : [workspaceEntry()]))
    store.files.set(JOURNAL_BLOB, new TextEncoder().encode('the file before the change'))
    if (withGrant) {
        store.files.set(GRANT_BLOB, new TextEncoder().encode('the grant file before the change'))
    }
    return { [JOURNAL_INDEX]: Array.from(store.files.get(JOURNAL_INDEX)!), [JOURNAL_BLOB]: Array.from(store.files.get(JOURNAL_BLOB)!) }
}

/** The workspace entry and its copy stay; the grant entry and its copy are gone; the index is a v1 file again. */
function expectGrantPartGone(): void {
    const decoded = decodeIndex(store.files.get(JOURNAL_INDEX)!)
    expect(decoded.kind).toBe('ok')
    if (decoded.kind === 'ok') {
        expect(decoded.index.v).toBe(1)
        expect(decoded.index.entries).toEqual([workspaceEntry()])
    }
    expect(new TextDecoder().decode(store.files.get(JOURNAL_BLOB))).toBe('the file before the change')
    expect(store.files.has(GRANT_BLOB)).toBe(false)
}

function expectJournal(before: Record<string, number[]>): void {
    for (const [key, bytes] of Object.entries(before)) {
        expect(Array.from(store.files.get(key) ?? [])).toEqual(bytes)
    }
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

    test('(NR) W23 the links are emptied and the journal index and a copy stay byte-equal', async () => {
        await seedBindings()
        const journal = seedJournal()
        const page = await load()
        const r = rig(page)

        expect((await page.install.installRtbRestore(r.plan, r.hold, r.deps)).kind).toBe('landed')

        expect(stored()).toEqual(EMPTY_V1)
        expectJournal(journal)
    })

    test('(NR) W23 the grant entry and its copy are removed, the workspace entry and its copy and the index stay', async () => {
        await seedBindings()
        seedJournal(true)
        const page = await load()
        const r = rig(page)

        expect((await page.install.installRtbRestore(r.plan, r.hold, r.deps)).kind).toBe('landed')

        expect(stored()).toEqual(EMPTY_V1)
        expectGrantPartGone()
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

    test('(NR) W23 the links are emptied and the journal index and a copy stay byte-equal', async () => {
        await seedBindings()
        const journal = seedJournal()
        const page = await load()
        const r = bootRig(page)

        expect(await r.run()).toEqual({ kind: 'finished', result: INSTALLED })

        expect(stored()).toEqual(EMPTY_V1)
        expectJournal(journal)
    })

    test('(NR) W23 the grant entry and its copy are removed, the workspace entry and its copy and the index stay', async () => {
        await seedBindings()
        seedJournal(true)
        const page = await load()
        const r = bootRig(page)

        expect(await r.run()).toEqual({ kind: 'finished', result: INSTALLED })

        expect(stored()).toEqual(EMPTY_V1)
        expectGrantPartGone()
    })
})
