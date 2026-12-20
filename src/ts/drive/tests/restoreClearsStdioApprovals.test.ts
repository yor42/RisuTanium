/**
 * A `.rtb` restore clears the saved workspace stdio approvals (the `ws:` rows of the MCP program approvals file) right after
 * the tool grants and before it installs anything, on the page path (`installRtbRestore`) and the start-up path
 * (`runRtbBootRestore`), running the real stages with injected collaborators and the real approvals store over an in-memory
 * byte store. Module rows are kept. A write of a readable file that throws stops the restore with nothing replaced (MC-8560),
 * like the grants clear. Nothing here says anything about native stores.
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
import type { RtbInstallDeps, RtbInstallPlan } from 'src/ts/drive/rtbRestoreInstall'
import type { RtbBootDeps } from 'src/ts/drive/rtbBootRestore'
import { consentViewOf, type WorkspaceStdioSpec } from 'src/ts/process/mcp/stdioSpec'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    log: [] as string[],
    answer: true,
    /** When set, a prompt waits for it before answering. */
    gate: null as Promise<void> | null,
    prompts: 0,
    audits: [] as Array<{ dec: string, ws: string | null }>,
    notices: [] as string[],
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/alert', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/alert')>()),
    alertError: vi.fn(),
    alertWait: vi.fn(),
    waitUnreadNotice: vi.fn(async () => { }),
    alertStdioConsent: vi.fn(async () => {
        h.prompts += 1
        if (h.gate !== null) {
            await h.gate
        }
        return h.answer ? 'remember' : 'decline'
    }),
    alertConfirm: vi.fn(async () => {
        h.prompts += 1
        if (h.gate !== null) {
            await h.gate
        }
        return h.answer
    }),
}))
vi.mock('src/ts/process/mcp/toolAudit', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/mcp/toolAudit')>()),
    auditSpawnDecision: vi.fn((input: { dec: string, ws: string | null }) => { h.audits.push({ dec: input.dec, ws: input.ws }) }),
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

const KEY = 'consent/mcp-stdio-approvals.json'
const FACTS: RtbInstallFacts = { assetsWritten: 0, assetsPresent: 0, skippedAssets: [], inlays: { written: 0, skipped: [], changed: false } }
const SEEDED = '{"v":1,"approvals":{"m1":{"h1":{"at":1}},"ws:A":{"s1":{"at":2}},"ws:B":{"s2":{"at":3}}}}'
const WS_SPEC: WorkspaceStdioSpec = { command: 'node', args: ['s.js'], plainEnv: [], secretEnv: [] }
let store: MemoryByteStore

type Loaded = {
    approval: typeof import('src/ts/process/mcp/stdioApproval')
    install: typeof import('src/ts/drive/rtbRestoreInstall')
    boot: typeof import('src/ts/drive/rtbBootRestore')
    grants: typeof import('src/ts/process/mcp/toolGrants')
}

/** A fresh page over the same store: every module reloaded, so the approvals state is read again. */
async function load(): Promise<Loaded> {
    vi.resetModules()
    return {
        approval: await import('src/ts/process/mcp/stdioApproval'),
        install: await import('src/ts/drive/rtbRestoreInstall'),
        boot: await import('src/ts/drive/rtbBootRestore'),
        grants: await import('src/ts/process/mcp/toolGrants'),
    }
}

function seed(text: string): void {
    store.files.set(KEY, new TextEncoder().encode(text))
}

function stored(): { v: number, approvals: Record<string, Record<string, { at: number }>> } {
    return JSON.parse(new TextDecoder().decode(store.files.get(KEY)!))
}

const failApprovalsWrite = () => { store.failWrite = (key) => (key === KEY ? new Error('disk full') : null) }

function admit(page: Loaded, over: { workspaceId?: string, spawnHash?: string, signal?: AbortSignal } = {}) {
    return page.approval.admitWorkspaceStdio({
        workspaceId: over.workspaceId ?? 'A', workspaceName: 'Workspace A', entryId: 'e1', serverName: 'Srv',
        url: 'wsmcp:stdio/A/def', consent: consentViewOf(WS_SPEC), spawnHash: over.spawnHash ?? 's1', signal: over.signal ?? new AbortController().signal,
    })
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    h.log.length = 0
    h.answer = true
    h.gate = null
    h.prompts = 0
    h.audits.length = 0
    h.notices.length = 0
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('the clear itself (clearWorkspaceStdioApprovalsForRestore)', () => {
    test('T59: workspace rows go and module rows stay, in the file and in memory', async () => {
        seed(SEEDED)
        const page = await load()

        const clear = await page.approval.clearWorkspaceStdioApprovalsForRestore()

        expect(clear.ok).toBe(true)
        expect(stored()).toEqual({ v: 1, approvals: { m1: { h1: { at: 1 } } } })
        expect(await page.approval.isStdioApproved('m1', 'h1')).toBe(true)
        expect(await page.approval.isStdioApproved('ws:A', 's1')).toBe(false)
    })

    test('T59: no workspace row means no write, and an absent file stays absent', async () => {
        const page = await load()
        expect((await page.approval.clearWorkspaceStdioApprovalsForRestore()).ok).toBe(true)
        expect(store.writes).toEqual([])
        expect(store.files.has(KEY)).toBe(false)

        seed('{"v":1,"approvals":{"m1":{"h1":{"at":1}}}}')
        const second = await load()
        expect((await second.approval.clearWorkspaceStdioApprovalsForRestore()).ok).toBe(true)
        expect(store.writes).toEqual([])
    })

    test('T59: a file the build cannot read is kept byte for byte and its location is returned', async () => {
        seed('{"v":2,"approvals":{"ws:A":{"s1":{"at":1}}}}')
        const before = Array.from(store.files.get(KEY)!)
        const page = await load()

        const clear = await page.approval.clearWorkspaceStdioApprovalsForRestore()

        expect(clear.ok).toBe(true)
        expect(clear.ok && clear.kept).toContain(KEY)
        expect(Array.from(store.files.get(KEY)!)).toEqual(before)
        expect(store.writes).toEqual([])
    })

    test('T59: a module accept answered while the clear writes is still admitted and is in the next write', async () => {
        seed(SEEDED)
        const page = await load()
        let open: () => void = () => { }
        const writing = new Promise<void>((resolve) => { open = resolve })
        const inner = store.write.bind(store)
        store.write = async (key, bytes, condition) => {
            await writing
            return await inner(key, bytes, condition)
        }

        const clearing = page.approval.clearWorkspaceStdioApprovalsForRestore()
        const spec = { command: 'npx', args: ['x'], env: {} }
        const admission = page.approval.admitStdio(spec, [{ moduleId: 'm2', moduleName: 'Two' }], 'stdio:{"command":"npx","args":["x"]}')
        await vi.waitFor(() => { expect(h.prompts).toBe(1) })
        open()

        expect((await clearing).ok).toBe(true)
        expect(await admission).toBe(true)
        await vi.waitFor(() => { expect(Object.keys(stored().approvals).sort()).toEqual(['m1', 'm2']) })
    })

    test('MC-8560: a write that throws changes nothing, lifts the seal and reports the detail; stored rows still admit and a new accept stores', async () => {
        seed(SEEDED)
        const before = Array.from(store.files.get(KEY)!)
        const page = await load()
        failApprovalsWrite()

        const clear = await page.approval.clearWorkspaceStdioApprovalsForRestore()

        expect(clear).toEqual({ ok: false, detail: 'disk full' })
        expect(Array.from(store.files.get(KEY)!)).toEqual(before)
        expect(await admit(page)).toBe('admitted')
        expect(h.prompts).toBe(0)
        store.failWrite = null
        expect(await admit(page, { spawnHash: 's9' })).toBe('admitted')
        expect(h.prompts).toBe(1)
        await vi.waitFor(() => { expect(Object.keys(stored().approvals['ws:A']).sort()).toEqual(['s1', 's9']) })
    })

    test('the seal listeners run synchronously when the seal is set, also when the clear then fails', async () => {
        seed(SEEDED)
        const page = await load()
        failApprovalsWrite()
        const seen: boolean[] = []
        page.approval.onWorkspaceStdioSealed(() => { seen.push(page.approval.workspaceStdioSealed()) })

        const clearing = page.approval.clearWorkspaceStdioApprovalsForRestore()
        expect(seen).toEqual([true])
        await clearing
        expect(page.approval.workspaceStdioSealed()).toBe(false)
    })

    test('a throwing seal listener neither stops the others nor the clear', async () => {
        seed(SEEDED)
        const page = await load()
        vi.spyOn(console, 'warn').mockImplementation(() => { })
        const seen: string[] = []
        page.approval.onWorkspaceStdioSealed(() => { throw new Error('listener') })
        page.approval.onWorkspaceStdioSealed(() => { seen.push('second') })
        expect((await page.approval.clearWorkspaceStdioApprovalsForRestore()).ok).toBe(true)
        expect(seen).toEqual(['second'])
    })
})

describe('the seal (T59b-s)', () => {
    test('while sealed no row matches and nothing is asked, even for a row stored earlier on an unreadable file', async () => {
        seed('not json {')
        const page = await load()
        expect(await admit(page)).toBe('admitted')
        expect(h.prompts).toBe(1)

        const clear = await page.approval.clearWorkspaceStdioApprovalsForRestore()
        expect(clear.ok).toBe(true)

        h.prompts = 0
        expect(await admit(page)).toBe('sealed')
        expect(await admit(page, { workspaceId: 'B' })).toBe('sealed')
        expect(h.prompts).toBe(0)
    })

    test('a prompt opened before the seal and accepted after returns sealed, stores nothing and writes the entry', async () => {
        const page = await load()
        let open: () => void = () => { }
        h.gate = new Promise<void>((resolve) => { open = resolve })
        const admission = admit(page)
        await vi.waitFor(() => { expect(h.prompts).toBe(1) })

        const clear = await page.approval.clearWorkspaceStdioApprovalsForRestore()
        expect(clear.ok).toBe(true)
        open()

        expect(await admission).toBe('sealed')
        expect(h.audits).toEqual([{ dec: 'always', ws: 'A' }])
        expect(store.files.has(KEY)).toBe(false)
        expect(await page.approval.isStdioApproved('ws:A', 's1')).toBe(false)
    })

    test('a stopped restore releases the seal: the next admission asks', async () => {
        const page = await load()
        const clear = await page.approval.clearWorkspaceStdioApprovalsForRestore()
        if (!clear.ok) {
            throw new Error('the clear failed')
        }
        expect(await admit(page)).toBe('sealed')
        clear.release()
        expect(await admit(page)).toBe('admitted')
        expect(h.prompts).toBe(1)
    })

    test('a module accept is not sealed', async () => {
        const page = await load()
        await page.approval.clearWorkspaceStdioApprovalsForRestore()
        expect(await page.approval.admitStdio({ command: 'npx', args: ['x'], env: {} }, [{ moduleId: 'm1', moduleName: 'One' }], 'stdio:{"command":"npx","args":["x"]}')).toBe(true)
        await vi.waitFor(() => { expect(Object.keys(stored().approvals)).toEqual(['m1']) })
    })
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

    test('T59: the clear runs after the grants clear and before the plugin clear and the commit; a landed restore keeps the seal', async () => {
        seed(SEEDED)
        const page = await load()
        const r = rig(page)

        const end = await page.install.installRtbRestore(r.plan, r.hold, r.deps)

        expect(end.kind).toBe('landed')
        expect(h.log).toEqual(['copy', 'plan', 'clear-grants', 'clear-stdio', 'plugin-clear', 'commit'])
        expect(stored()).toEqual({ v: 1, approvals: { m1: { h1: { at: 1 } } } })
        expect(await admit(page)).toBe('sealed')
        expect(r.audits).toEqual(['restore'])
    })

    test('T59: an unreadable approvals file lets the restore land, untouched, and the landed end names the file', async () => {
        seed('not json {')
        const before = Array.from(store.files.get(KEY)!)
        const page = await load()
        const r = rig(page)

        const end = await page.install.installRtbRestore(r.plan, r.hold, r.deps)

        expect(end.kind).toBe('landed')
        expect(end.kind === 'landed' && end.stdioApprovalsKept).toContain(KEY)
        expect(Array.from(store.files.get(KEY)!)).toEqual(before)
    })

    test('T59: a restore with a readable file and no kept file carries no stdioApprovalsKept', async () => {
        seed(SEEDED)
        const page = await load()
        const r = rig(page)
        const end = await page.install.installRtbRestore(r.plan, r.hold, r.deps)
        expect(end.kind === 'landed' && 'stdioApprovalsKept' in end).toBe(false)
    })

    test('T59w: a write that throws stops with nothing replaced, names the stdio message, releases both seals and keeps every row', async () => {
        seed(SEEDED)
        const before = Array.from(store.files.get(KEY)!)
        const page = await load()
        failApprovalsWrite()
        const r = rig(page)

        const end = await page.install.installRtbRestore(r.plan, r.hold, r.deps)

        expect(end).toMatchObject({ kind: 'stopped', outcome: 'nothing-replaced', cause: 'stdio-approvals-unwritable' })
        expect(r.errors).toEqual([withCopiedKept(language.mcpStdioApprovalsClearFailed('disk full'))])
        expect(r.errors[0]).toContain('disk full')
        expect(r.commit).not.toHaveBeenCalled()
        expect(h.log).toEqual(['copy', 'plan', 'clear-grants', 'clear-stdio'])
        expect(r.releases).toEqual([false])
        expect(r.audits).toEqual(['restore-stopped'])
        expect(Array.from(store.files.get(KEY)!)).toEqual(before)
        expect(await admit(page)).toBe('admitted')
        expect(h.prompts).toBe(0)
        expect(await page.grants.addToolGrant('ws1', 'internal:workspace', 'write_file')).toBe(true)
        store.failWrite = null
        expect(await admit(page, { spawnHash: 's9' })).toBe('admitted')
        expect(h.prompts).toBe(1)
    })

    test('a restore that stops after the clear lifts the stdio seal; one whose commit is unconfirmed keeps it', async () => {
        const first = await load()
        const stopped = rig(first, { commit: async () => ({ status: 'refused', reason: 'too-new' }) as CommitResult })
        expect((await first.install.installRtbRestore(stopped.plan, stopped.hold, stopped.deps)).kind).toBe('stopped')
        expect(first.approval.workspaceStdioSealed()).toBe(false)

        const second = await load()
        const unconfirmed = rig(second, { commit: async () => ({ status: 'unknown' }) as CommitResult })
        expect((await second.install.installRtbRestore(unconfirmed.plan, unconfirmed.hold, unconfirmed.deps)).kind).toBe('unconfirmed')
        expect(second.approval.workspaceStdioSealed()).toBe(true)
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

    test('T59: the clear comes right after the grants clear and before the plugin clear and the staging, and the install proceeds', async () => {
        seed(SEEDED)
        const page = await load()
        const r = bootRig(page)

        const end = await r.run()

        expect(end).toEqual({ kind: 'finished', result: INSTALLED })
        expect(h.log).toEqual(['clear-grants', 'clear-stdio', 'plugin-clear', 'stage-keys'])
        expect(r.installerStarted()).toBe(true)
        expect(stored()).toEqual({ v: 1, approvals: { m1: { h1: { at: 1 } } } })
        expect(h.notices).toEqual([])
    })

    test('T59: an unreadable approvals file lets the restore land, untouched, with one notice naming the file', async () => {
        seed('not json {')
        const before = Array.from(store.files.get(KEY)!)
        const page = await load()
        const r = bootRig(page)

        expect(await r.run()).toEqual({ kind: 'finished', result: INSTALLED })

        expect(Array.from(store.files.get(KEY)!)).toEqual(before)
        expect(h.notices).toHaveLength(1)
        expect(h.notices[0]).toContain(KEY)
    })

    test('a restore that stops after the clear (the staging throws) lifts the stdio seal: the next admission asks', async () => {
        seed(SEEDED)
        const page = await load()
        const r = bootRig(page, { stageKeys: async () => { throw new Error('staging failed') } })

        expect(await r.run()).toEqual({ kind: 'cancelled' })

        expect(page.approval.workspaceStdioSealed()).toBe(false)
        expect(await admit(page, { workspaceId: 'C' })).toBe('admitted')
        expect(h.prompts).toBe(1)
    })
    test('T59w: a write that throws ends cancelled with the stdio message: no installer, no plugin clear, no staging, both seals released', async () => {
        seed(SEEDED)
        const before = Array.from(store.files.get(KEY)!)
        const page = await load()
        failApprovalsWrite()
        const r = bootRig(page)

        const end: BootImportEnd = await r.run()

        expect(end).toEqual({ kind: 'cancelled' })
        expect(r.errors).toEqual([withCopiedKept(language.mcpStdioApprovalsClearFailed('disk full'))])
        expect(r.installerStarted()).toBe(false)
        expect(h.log).toEqual(['clear-grants', 'clear-stdio'])
        expect(r.releases).toEqual([false])
        expect(r.audits).toEqual(['restore-stopped'])
        expect(Array.from(store.files.get(KEY)!)).toEqual(before)
        expect(page.approval.workspaceStdioSealed()).toBe(false)
        expect(await page.grants.addToolGrant('ws1', 'internal:workspace', 'write_file')).toBe(true)
    })
})
