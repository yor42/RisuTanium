// @vitest-environment happy-dom
/**
 * The `.bin` import's device-consent clear (`deviceConsentClear.ts`): the six real stores over an in-memory byte store, run
 * through the module's injectable clear list. Covers the order and the never-stops rule, the keep-sealed option of each
 * store's own clear (the seal outlives a failed write and the caller gets `release`), the `removed` answer read from the byte
 * store, and the settle table (which seals lift and which notices follow). The default option of each clear stays what the
 * `.rtb` restore relies on. Nothing here says anything about native stores.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { consentViewOf, type WorkspaceStdioSpec } from 'src/ts/process/mcp/stdioSpec'
import { encodeIndex, FOLDER_UNDO_INDEX_KEY, type FolderUndoEntry } from 'src/ts/process/mcp/folder/folderUndoPlan'
import type { ConsentStore, ImportClearStep, ImportConsentClear, ImportConsentOutcome, StoreClear } from 'src/ts/drive/deviceConsentClear'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/alert', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/alert')>()),
    alertError: vi.fn(),
    alertWait: vi.fn(),
    waitUnreadNotice: vi.fn(async () => { }),
    alertStdioConsent: vi.fn(async () => 'remember'),
    alertConfirm: vi.fn(async () => true),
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

const TOOL_KEY = 'consent/workspace-tool-grants.json'
const STDIO_KEY = 'consent/mcp-stdio-approvals.json'
const FOLDER_KEY = 'consent/folder-bindings.json'
const SCRIPTS_KEY = 'consent/script-approvals.json'
const READS_KEY = 'consent/appdata-read-grants.json'
const KEYS: Record<ConsentStore, string> = {
    'tool-approvals': TOOL_KEY,
    'program-approvals': STDIO_KEY,
    'folder-links': FOLDER_KEY,
    'grant-history': FOLDER_UNDO_INDEX_KEY,
    'script-approvals': SCRIPTS_KEY,
    'read-permissions': READS_KEY,
}
const ALL_STORES: readonly ConsentStore[] = ['tool-approvals', 'program-approvals', 'folder-links', 'grant-history', 'script-approvals', 'read-permissions']
/** The stores with a seal. The grant history has none: a failed clear returns a no-op `release` and nothing reads as sealed. */
const STORES: readonly ConsentStore[] = ['tool-approvals', 'program-approvals', 'folder-links', 'script-approvals', 'read-permissions']
const GRANT_ENTRY: FolderUndoEntry = {
    id: 'g1', at: 1_700_000_000_000, state: 'done', run: 'r1', conv: 'c1', ws: null, owner: { kind: 'grant', sub: { kind: 'assistant', id: 'x' } },
    rootKey: 'rk', op: 'replace', rel: 'a.txt', preKey: null, preHash: 'b'.repeat(64), postHash: 'c'.repeat(64), mode: null, tmp: null, size: 0,
}
const HASH = 'a'.repeat(64)
const SCRIPT_ENTRIES = JSON.stringify({ v: 1, approvals: { ws1: { abcd1234: { hash: HASH, at: 1 } } } })
const WS_SPEC: WorkspaceStdioSpec = { command: 'node', args: ['s.js'], plainEnv: [], secretEnv: [] }
const READ_ENTRIES = JSON.stringify({ v: 1, assistants: { a1: { c1: { at: 1, epoch: 'e1' } } } })
const encode = (text: string) => new TextEncoder().encode(text)
let store: MemoryByteStore

type Page = {
    clear: typeof import('src/ts/drive/deviceConsentClear')
    tool: typeof import('src/ts/process/mcp/toolGrants')
    stdio: typeof import('src/ts/process/mcp/stdioApproval')
    folder: typeof import('src/ts/process/mcp/folder/folderConsent')
    history: typeof import('src/ts/process/mcp/folder/folderGrantHistory')
    scripts: typeof import('src/ts/process/mcp/scriptApprovals')
    reads: typeof import('src/ts/process/mcp/appdata/appDataReadGrants')
}

/** A fresh page over the same store: every consent module reloaded, so each state is read again. */
async function load(): Promise<Page> {
    vi.resetModules()
    const page: Page = {
        clear: await import('src/ts/drive/deviceConsentClear'),
        tool: await import('src/ts/process/mcp/toolGrants'),
        stdio: await import('src/ts/process/mcp/stdioApproval'),
        folder: await import('src/ts/process/mcp/folder/folderConsent'),
        history: await import('src/ts/process/mcp/folder/folderGrantHistory'),
        scripts: await import('src/ts/process/mcp/scriptApprovals'),
        reads: await import('src/ts/process/mcp/appdata/appDataReadGrants'),
    }
    const mode = await import('src/ts/storage/pageStorageMode')
    mode.setPageStorageMode({ kind: 'store2' })
    return page
}

/** Seeds one approval of `which` through the store's own writer, or its bytes where the writer needs a prompt. */
async function seedEntry(page: Page, which: ConsentStore): Promise<void> {
    switch (which) {
        case 'tool-approvals':
            expect(await page.tool.addToolGrant('ws1', 'internal:workspace', 'write_file')).toBe(true)
            return
        case 'program-approvals':
            expect(await page.stdio.admitWorkspaceStdio({
                workspaceId: 'A', workspaceName: 'Workspace A', entryId: 'e1', serverName: 'Srv',
                url: 'wsmcp:stdio/A/def', consent: consentViewOf(WS_SPEC), spawnHash: 's1', signal: new AbortController().signal,
            })).toBe('admitted')
            return
        case 'folder-links':
            expect(await page.folder.bindFolder('ws1', 'C:\\work\\x')).toEqual({ ok: true, persisted: true })
            return
        case 'grant-history':
            store.files.set(FOLDER_UNDO_INDEX_KEY, encodeIndex([GRANT_ENTRY]))
            return
        case 'script-approvals':
            store.files.set(SCRIPTS_KEY, encode(SCRIPT_ENTRIES))
            return
        case 'read-permissions':
            store.files.set(READS_KEY, encode(READ_ENTRIES))
            return
    }
}

/** Whether the store's seal is up, seen through the store's own reader (seeded first, so an open store would answer otherwise). */
async function sealed(page: Page, which: ConsentStore): Promise<boolean> {
    switch (which) {
        case 'tool-approvals':
            return (await page.tool.listToolGrants()).length === 0
        case 'program-approvals':
            return page.stdio.workspaceStdioSealed()
        case 'folder-links':
            return (await page.folder.getFolderConsent('ws1')) === null
        case 'grant-history':
            return false
        case 'script-approvals':
            return (await page.scripts.readScriptApprovalsStatus()) === 'sealed'
        case 'read-permissions':
            return (await page.reads.readGrantsOf('a1', 'e1')).state === 'unreadable'
    }
}

const failKey = (which: ConsentStore) => { store.failWrite = (key) => (key === KEYS[which] ? new Error('disk full') : null) }

function keepSealedCall(page: Page, which: ConsentStore) {
    const options = { onFailure: 'keep-sealed' } as const
    switch (which) {
        case 'tool-approvals':
            return page.tool.clearToolGrantsForRestore(options)
        case 'program-approvals':
            return page.stdio.clearWorkspaceStdioApprovalsForRestore(options)
        case 'folder-links':
            return page.folder.clearFolderConsentForRestore(options)
        case 'grant-history':
            return page.history.clearGrantHistoryForRestore(options)
        case 'script-approvals':
            return page.scripts.clearScriptApprovalsForRestore(options)
        case 'read-permissions':
            return page.reads.clearReadGrantsForRestore(options)
    }
}

function defaultCall(page: Page, which: ConsentStore) {
    switch (which) {
        case 'tool-approvals':
            return page.tool.clearToolGrantsForRestore()
        case 'program-approvals':
            return page.stdio.clearWorkspaceStdioApprovalsForRestore()
        case 'folder-links':
            return page.folder.clearFolderConsentForRestore()
        case 'grant-history':
            return page.history.clearGrantHistoryForRestore()
        case 'script-approvals':
            return page.scripts.clearScriptApprovalsForRestore()
        case 'read-permissions':
            return page.reads.clearReadGrantsForRestore()
    }
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('the import clear list', () => {
    test('U1 import_clear_runs_every_store_in_rtb_order_and_never_stops', async () => {
        const page = await load()
        const events: string[] = []
        const recorded: ImportClearStep[] = page.clear.DEFAULT_IMPORT_CLEARS.map((step) => ({
            store: step.store,
            clear: async () => {
                events.push(`${step.store}:start`)
                const result = await step.clear()
                events.push(`${step.store}:end`)
                return result
            },
        }))
        // The tool store's write fails: the later stores still run, each after the one before it has finished.
        await seedEntry(page, 'tool-approvals')
        failKey('tool-approvals')

        const result = await page.clear.clearDeviceConsentForImport(recorded)

        expect(events).toEqual([
            'tool-approvals:start', 'tool-approvals:end', 'program-approvals:start', 'program-approvals:end',
            'folder-links:start', 'folder-links:end', 'grant-history:start', 'grant-history:end', 'script-approvals:start', 'script-approvals:end',
            'read-permissions:start', 'read-permissions:end',
        ])
        expect(result.stores.map((entry) => [entry.store, entry.state])).toEqual([
            ['tool-approvals', 'failed'], ['program-approvals', 'cleared'], ['folder-links', 'cleared'], ['grant-history', 'cleared'], ['script-approvals', 'cleared'], ['read-permissions', 'cleared'],
        ])
    })

    test('U1c a failed grant history is listed failed with a no-op release, and the later store still runs', async () => {
        const page = await load()
        await seedEntry(page, 'grant-history')
        failKey('grant-history')

        const result = await page.clear.clearDeviceConsentForImport()

        expect(result.stores.map((entry) => [entry.store, entry.state])).toEqual([
            ['tool-approvals', 'cleared'], ['program-approvals', 'cleared'], ['folder-links', 'cleared'], ['grant-history', 'failed'], ['script-approvals', 'cleared'], ['read-permissions', 'cleared'],
        ])
        expect(() => result.stores[3].release()).not.toThrow()
    })

    test.each(STORES)('U1b default_clear_list_keeps_failed_stores_sealed (%s)', async (which) => {
        const page = await load()
        await seedEntry(page, which)
        expect(await sealed(page, which)).toBe(false)
        failKey(which)

        const result = await page.clear.clearDeviceConsentForImport()

        const failed = result.stores.find((entry) => entry.store === which)
        expect(failed?.state).toBe('failed')
        expect(typeof failed?.release).toBe('function')
        expect(await sealed(page, which)).toBe(true)
        failed?.release()
        expect(await sealed(page, which)).toBe(false)
    })

    test('U3 a_rejecting_clear_is_failed_and_the_rest_still_run', async () => {
        const page = await load()
        const ran: string[] = []
        const stub = (which: ConsentStore): ImportClearStep => ({
            store: which,
            clear: async () => { ran.push(which); return { ok: true, release: () => { }, removed: false } },
        })
        const steps: ImportClearStep[] = [
            stub('tool-approvals'),
            { store: 'program-approvals', clear: async () => { ran.push('program-approvals'); throw new Error('boom') } },
            stub('folder-links'),
            stub('grant-history'),
            stub('script-approvals'),
            stub('read-permissions'),
        ]

        const result = await page.clear.clearDeviceConsentForImport(steps)

        expect(ran).toEqual(['tool-approvals', 'program-approvals', 'folder-links', 'grant-history', 'script-approvals', 'read-permissions'])
        const second = result.stores[1]
        expect(second.state).toBe('failed')
        expect(() => second.release()).not.toThrow()
        expect(result.stores.map((entry) => entry.state)).toEqual(['cleared', 'failed', 'cleared', 'cleared', 'cleared', 'cleared'])
    })
})

describe('the keep-sealed option of each clear', () => {
    test.each(STORES)('U2 keep_sealed_failure_keeps_seal_and_returns_release (%s)', async (which) => {
        const page = await load()
        await seedEntry(page, which)
        failKey(which)

        const result = await keepSealedCall(page, which)

        expect(result.ok).toBe(false)
        expect(result).toEqual({ ok: false, detail: expect.any(String), release: expect.any(Function) })
        expect(await sealed(page, which)).toBe(true)
        if (!result.ok) {
            result.release()
        }
        expect(await sealed(page, which)).toBe(false)
    })

    test('U2b a failed grant history clear returns a release and keeps the journal bytes', async () => {
        const page = await load()
        await seedEntry(page, 'grant-history')
        const before = store.files.get(FOLDER_UNDO_INDEX_KEY)
        failKey('grant-history')

        const result = await keepSealedCall(page, 'grant-history')

        expect(result).toEqual({ ok: false, detail: expect.any(String), release: expect.any(Function) })
        expect(store.files.get(FOLDER_UNDO_INDEX_KEY)).toEqual(before)
    })

    test.each(STORES)('T10 default_clear_option_is_release (%s)', async (which) => {
        const page = await load()
        await seedEntry(page, which)
        // Load each memo first, so a read after this point would be the clear's own.
        await sealed(page, which)
        store.reads.length = 0
        failKey(which)

        const result = await defaultCall(page, which)

        // A default-mode clear adds no read of its own key: the `removed` read belongs to the keep-sealed option only.
        expect(store.reads.filter((key) => key === KEYS[which])).toHaveLength(0)
        expect(result).toEqual({ ok: false, detail: expect.any(String) })
        expect(await sealed(page, which)).toBe(false)
    })
})

describe('keep_sealed_reports_removed', () => {
    test.each(ALL_STORES)('U5a empty or absent gives false and entries give true (%s)', async (which) => {
        const page = await load()
        const absent = await keepSealedCall(page, which)
        expect(absent.ok && absent.removed).toBe(false)
        // The writer's own empty file, not zero bytes.
        const again = await keepSealedCall(page, which)
        expect(again.ok && again.removed).toBe(false)

        const second = await load()
        await seedEntry(second, which)
        const result = await keepSealedCall(second, which)
        expect(result.ok && result.removed).toBe(true)
    })

    test.each(['tool-approvals', 'folder-links', 'script-approvals', 'read-permissions'] as const)('U5b unreadable bytes give true (%s)', async (which) => {
        store.files.set(KEYS[which], encode('{not json'))
        const page = await load()

        const result = await keepSealedCall(page, which)

        expect(result.ok && result.removed).toBe(true)
        expect(store.files.get(KEYS[which])).not.toEqual(encode('{not json'))
    })

    test('U5c an unreadable stdio file is kept and not removed', async () => {
        store.files.set(STDIO_KEY, encode('{"v":2,"approvals":{}}'))
        const page = await load()

        const result = await keepSealedCall(page, 'program-approvals')

        expect(result).toEqual({ ok: true, release: expect.any(Function), removed: false, kept: STDIO_KEY })
        expect(store.files.get(STDIO_KEY)).toEqual(encode('{"v":2,"approvals":{}}'))
    })

    test('U5d a failed scripts read gives true and the write still runs', async () => {
        store.files.set(SCRIPTS_KEY, encode(SCRIPT_ENTRIES))
        store.failRead = (key) => (key === SCRIPTS_KEY ? new Error('read failed') : null)
        const page = await load()

        const result = await keepSealedCall(page, 'script-approvals')

        expect(result.ok && result.removed).toBe(true)
        expect(store.writes).toContain(SCRIPTS_KEY)
    })

    test.each(['tool-approvals', 'folder-links'] as const)('U5e a stale empty memo follows what the byte store holds now (%s)', async (which) => {
        const a = await load()
        // A loads its memo while the store is empty.
        await sealed(a, which)
        const b = await load()
        await seedEntry(b, which)

        const result = await keepSealedCall(a, which)

        expect(result.ok && result.removed).toBe(true)
    })

    test.each(['tool-approvals', 'folder-links'] as const)('U5f a stale full memo follows what the byte store holds now (%s)', async (which) => {
        const a = await load()
        await seedEntry(a, which)
        const b = await load()
        if (which === 'tool-approvals') {
            expect(await b.tool.revokeAllToolGrants()).toBe(true)
        } else {
            expect(await b.folder.unbindFolder('ws1')).toBeTruthy()
        }

        const result = await keepSealedCall(a, which)

        expect(result.ok && result.removed).toBe(false)
    })

    test.each(['tool-approvals', 'folder-links'] as const)('U5g a store this page could not read counts as removed (%s)', async (which) => {
        store.files.set(KEYS[which], encode('not a consent file'))
        const page = await load()
        // The load-time read leaves the store `unwritable`.
        await sealed(page, which)

        const result = await keepSealedCall(page, which)

        expect(result.ok && result.removed).toBe(true)
    })
})

type Handle = { entry: StoreClear, release: ReturnType<typeof vi.fn> }

function handle(store: ConsentStore, over: { state: 'cleared', removed: boolean, kept?: string } | { state: 'failed' }): Handle {
    const release = vi.fn()
    const entry: StoreClear = over.state === 'cleared'
        ? { store, state: 'cleared', release, removed: over.removed, kept: over.kept ?? null }
        : { store, state: 'failed', detail: 'disk full', release }
    return { entry, release }
}

/** Tool removed something; stdio was unreadable and kept; folder had nothing; scripts failed. */
function mixed(): { clear: ImportConsentClear, handles: Handle[] } {
    const handles = [
        handle('tool-approvals', { state: 'cleared', removed: true }),
        handle('program-approvals', { state: 'cleared', removed: false, kept: STDIO_KEY }),
        handle('folder-links', { state: 'cleared', removed: false }),
        handle('grant-history', { state: 'cleared', removed: false }),
        handle('script-approvals', { state: 'failed' }),
    ]
    return { clear: { stores: handles.map((entry) => entry.entry), settled: false }, handles }
}

const N = language.binImportConsent
const KEPT = language.alerts.mcpStdioApprovalsNotCleared(STDIO_KEY)

describe('settleDeviceConsent', () => {
    // Which of [tool, stdio, folder, history, scripts] release, and the notices in order, per outcome.
    const TABLE: Array<[ImportConsentOutcome, boolean[], string[]]> = [
        ['page-landed', [false, false, false, false, false], [N.notClearedPage(`- ${N.scriptApprovals}`), KEPT]],
        ['page-unconfirmed', [false, false, false, false, false], [N.notClearedBoot(`- ${N.scriptApprovals}`)]],
        ['page-refused', [true, true, true, true, true], [N.clearedNotImported(`- ${N.toolApprovals}`)]],
        ['page-threw', [false, false, false, false, false], [N.offUntilRestart]],
        ['boot-installed', [true, true, true, true, false], [N.notClearedBoot(`- ${N.scriptApprovals}`), KEPT]],
        ['boot-cancelled', [true, true, true, true, true], [N.clearedNotImported(`- ${N.toolApprovals}`)]],
        ['boot-kept', [false, false, false, false, false], []],
        ['boot-threw', [false, false, false, false, false], [N.offUntilRestart]],
    ]

    test.each(TABLE)('U4 settle_table %s', async (outcome, released, notices) => {
        const page = await load()
        const { clear, handles } = mixed()

        const result = page.clear.settleDeviceConsent(clear, outcome)

        expect(result.notices).toEqual(notices)
        const counts = handles.map((entry) => entry.release.mock.calls.length)
        expect(counts).toEqual(released.map((lifted) => (lifted ? 1 : 0)))
        // A second settle for the same clear releases nothing more and returns no notice.
        const again = page.clear.settleDeviceConsent(clear, outcome === 'boot-kept' ? 'page-refused' : 'boot-cancelled')
        expect(again.notices).toEqual([])
        expect(handles.map((entry) => entry.release.mock.calls.length)).toEqual(counts)
    })

    test('U4 the cleared-stores list names only stores that removed something, never a failed or kept one', async () => {
        const page = await load()
        const handles = [
            handle('tool-approvals', { state: 'cleared', removed: false }),
            handle('program-approvals', { state: 'cleared', removed: false, kept: STDIO_KEY }),
            handle('folder-links', { state: 'cleared', removed: false }),
            handle('grant-history', { state: 'cleared', removed: false }),
            handle('script-approvals', { state: 'failed' }),
        ]
        const empty: ImportConsentClear = { stores: handles.map((entry) => entry.entry), settled: false }

        expect(page.clear.settleDeviceConsent(empty, 'page-refused').notices).toEqual([])

        const both = [
            handle('tool-approvals', { state: 'cleared', removed: true }),
            handle('program-approvals', { state: 'cleared', removed: true }),
            handle('folder-links', { state: 'failed' }),
            handle('grant-history', { state: 'cleared', removed: true }),
            handle('script-approvals', { state: 'cleared', removed: true }),
        ]
        const clear: ImportConsentClear = { stores: both.map((entry) => entry.entry), settled: false }
        expect(page.clear.settleDeviceConsent(clear, 'boot-cancelled').notices)
            .toEqual([N.clearedNotImported([N.toolApprovals, N.programApprovals, N.grantHistory, N.scriptApprovals].map((name) => `- ${name}`).join('\n'))])
    })

    // A failed grant history is not an approval and has no seal: the wrappers that say "off until the app restarts" never list it.
    const HISTORY_ROWS: Array<[ImportConsentOutcome, string[]]> = [
        ['page-landed', [N.notClearedPage(`- ${N.scriptApprovals}`), N.historyNotCleared, KEPT]],
        ['page-unconfirmed', [N.notClearedBoot(`- ${N.scriptApprovals}`), N.historyNotCleared]],
        ['boot-installed', [N.notClearedBoot(`- ${N.scriptApprovals}`), N.historyNotCleared, KEPT]],
        ['page-refused', [N.clearedNotImported(`- ${N.toolApprovals}`)]],
        ['boot-cancelled', [N.clearedNotImported(`- ${N.toolApprovals}`)]],
        ['page-threw', [N.offUntilRestart]],
        ['boot-kept', []],
    ]

    test.each(HISTORY_ROWS)('U6 a failed grant history gets its own notice, never the shared list (%s)', async (outcome, notices) => {
        const page = await load()
        const handles = [
            handle('tool-approvals', { state: 'cleared', removed: true }),
            handle('program-approvals', { state: 'cleared', removed: false, kept: STDIO_KEY }),
            handle('folder-links', { state: 'cleared', removed: false }),
            handle('grant-history', { state: 'failed' }),
            handle('script-approvals', { state: 'failed' }),
        ]

        const result = page.clear.settleDeviceConsent({ stores: handles.map((entry) => entry.entry), settled: false }, outcome)

        expect(result.notices).toEqual(notices)
        expect(result.notices.join('\n')).not.toContain(`- ${N.grantHistory}`)
    })

    test('P1 a removed or failed read-permissions store is named after the others', async () => {
        const page = await load()
        const removed = [
            handle('script-approvals', { state: 'cleared', removed: true }),
            handle('read-permissions', { state: 'cleared', removed: true }),
        ]
        expect(page.clear.settleDeviceConsent({ stores: removed.map((entry) => entry.entry), settled: false }, 'page-refused').notices)
            .toEqual([N.clearedNotImported([N.scriptApprovals, N.readPermissions].map((name) => `- ${name}`).join('\n'))])
        expect(removed.map((entry) => entry.release.mock.calls.length)).toEqual([1, 1])

        const failed = [handle('read-permissions', { state: 'failed' })]
        expect(page.clear.settleDeviceConsent({ stores: failed.map((entry) => entry.entry), settled: false }, 'page-landed').notices)
            .toEqual([N.notClearedPage(`- ${N.readPermissions}`)])
        expect(failed[0].release).not.toHaveBeenCalled()
    })

    test('U6b only the history failed: no approvals notice, only the history notice', async () => {
        const page = await load()
        const handles = [
            handle('tool-approvals', { state: 'cleared', removed: true }),
            handle('grant-history', { state: 'failed' }),
            handle('script-approvals', { state: 'cleared', removed: false }),
        ]

        const result = page.clear.settleDeviceConsent({ stores: handles.map((entry) => entry.entry), settled: false }, 'page-landed')

        expect(result.notices).toEqual([N.historyNotCleared])
    })

    test('U4 an unconfirmed page shows the boot wording and no unreadable-file notice', async () => {
        const page = await load()
        const { clear } = mixed()

        const notices = page.clear.settleDeviceConsent(clear, 'page-unconfirmed').notices

        expect(notices).toEqual([N.notClearedBoot(`- ${N.scriptApprovals}`)])
        expect(notices).not.toContain(KEPT)
    })
})
