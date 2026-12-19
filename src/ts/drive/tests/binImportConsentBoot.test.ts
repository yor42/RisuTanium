// @vitest-environment happy-dom

/**
 * A boot `.bin` import clears the device-local consent right before the boot installer runs, and settles each store's seal by
 * how the install ended: an installed profile releases the stores that cleared and keeps a failed one sealed for the page's
 * life, a cancelled import releases every seal, any other end or a throw keeps them all. The real stores run over an in-memory
 * byte store and the real alert runs on a writable alert store; the installer is a double that answers a configured result,
 * so a row proves the order and the inputs at the install boundary and says nothing about what the real installer lands.
 *
 * The module graph is static: each row starts from the five per-module resets in `beforeEach`.
 */import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { language } from 'src/lang'
import type { Database } from '../../storage/database.svelte'

const h = vi.hoisted(() => ({
    os: null as string | null,
    confirm: true,
    closeErrors: true,
    seen: [] as Array<{ type: string, msg: string }>,
    timeline: [] as string[],
}))

vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: vi.fn(async () => null),
            setItem: vi.fn(async () => {}),
            removeItem: vi.fn(async () => {}),
        }),
    },
}))

vi.mock(import('../../platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('../../platform'))

vi.mock('@tauri-apps/plugin-os', () => ({
    type: () => {
        if (h.os === null) {
            throw new Error('no os plugin')
        }
        return h.os
    },
}))

vi.mock('@tauri-apps/api/core', () => ({
    invoke: vi.fn(async () => { throw new Error('no native command in this rig') }),
}))

vi.mock('@tauri-apps/plugin-fs', () => ({
    writeFile: vi.fn(async () => {}),
    rename: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    exists: vi.fn(async () => false),
    mkdir: vi.fn(async () => {}),
    readFile: vi.fn(async () => new Uint8Array()),
    readDir: vi.fn(async () => []),
    BaseDirectory: { AppData: 0 },
}))

vi.mock('@tauri-apps/plugin-process', () => ({
    relaunch: vi.fn(async () => {}),
}))

vi.mock(import('../../storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({})),
    setDatabase: vi.fn(),
    presetTemplate: { name: 'test-preset' },
}) as unknown as typeof import('../../storage/database.svelte'))

vi.mock(import('../../globalApi.svelte'), () => ({
    LocalWriter: class {},
    forageStorage: {
        keys: vi.fn(async () => []),
        getItem: vi.fn(async () => null),
        setItem: vi.fn(async () => {}),
    },
    requiresFullEncoderReload: { state: false },
    noteAssetWrittenThisPage: vi.fn(),
    dbWriteLock: { acquire: vi.fn(async () => vi.fn()) },
    acquireExclusiveStorageMigrationLock: vi.fn(async () => (async () => {})),
    locksSupported: true,
    tabPresenceLockAcquired: Promise.resolve(),
    isSaveClean: () => true,
    afterNextSaveCommit: vi.fn(),
    requestSaveNow: vi.fn(),
}) as unknown as typeof import('../../globalApi.svelte'))

vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} as unknown as Database },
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

// The alert module is real; only the question the unsaved-edits guard asks is answered by the row.
vi.mock(import('src/ts/alert'), async (importOriginal) => ({
    ...(await importOriginal()),
    alertConfirm: vi.fn(async () => h.confirm),
}))

vi.mock(import('../../util'), () => ({
    sleep: vi.fn(async () => {}),
}) as unknown as typeof import('../../util'))

vi.mock(import('../../process/coldstorage.svelte'), () => ({
    collectColdStorageBackupPayloads: vi.fn(async () => ({ payloads: [], missingKeys: [], invalidKeys: [] })),
    readColdStorageItem: vi.fn(async () => ({ status: 'missing' })),
    confirmIncompleteColdStorageOperation: vi.fn(async () => true),
    getColdStorageBackupKey: () => null,
    getColdStorageItem: vi.fn(async () => null),
    isColdStorageBackupData: () => false,
    setColdStorageItem: vi.fn(async () => true),
}) as unknown as typeof import('../../process/coldstorage.svelte'))

const shell = vi.hoisted((): Store2ShellBox => ({ commits: [], events: [] }))

vi.mock(import('src/ts/drive/storeImport'), (importOriginal) => store2ShellMock(shell)(importOriginal))

// The four consent wrappers: every argument forwarded, `x:start` before and `x:end` after the awaited real result.
vi.mock('src/ts/process/mcp/toolGrants', async (importOriginal) => {
    const real = await importOriginal<typeof import('src/ts/process/mcp/toolGrants')>()
    return { ...real, clearToolGrantsForRestore: async (...args: Parameters<typeof real.clearToolGrantsForRestore>) => {
        shell.events.push('tool:start'); const r = await real.clearToolGrantsForRestore(...args); shell.events.push('tool:end'); return r
    } }
})
vi.mock('src/ts/process/mcp/stdioApproval', async (importOriginal) => {
    const real = await importOriginal<typeof import('src/ts/process/mcp/stdioApproval')>()
    return { ...real, clearWorkspaceStdioApprovalsForRestore: async (...args: Parameters<typeof real.clearWorkspaceStdioApprovalsForRestore>) => {
        shell.events.push('stdio:start'); const r = await real.clearWorkspaceStdioApprovalsForRestore(...args); shell.events.push('stdio:end'); return r
    } }
})
vi.mock('src/ts/process/mcp/folder/folderConsent', async (importOriginal) => {
    const real = await importOriginal<typeof import('src/ts/process/mcp/folder/folderConsent')>()
    return { ...real, clearFolderConsentForRestore: async (...args: Parameters<typeof real.clearFolderConsentForRestore>) => {
        shell.events.push('folder:start'); const r = await real.clearFolderConsentForRestore(...args); shell.events.push('folder:end'); return r
    } }
})
vi.mock('src/ts/process/mcp/folder/folderGrantHistory', async (importOriginal) => {
    const real = await importOriginal<typeof import('src/ts/process/mcp/folder/folderGrantHistory')>()
    return { ...real, clearGrantHistoryForRestore: async (...args: Parameters<typeof real.clearGrantHistoryForRestore>) => {
        shell.events.push('history:start'); const r = await (real.clearGrantHistoryForRestore as (...a: typeof args) => Promise<unknown>)(...args); shell.events.push('history:end'); return r
    } }
})
vi.mock('src/ts/process/mcp/scriptApprovals', async (importOriginal) => {
    const real = await importOriginal<typeof import('src/ts/process/mcp/scriptApprovals')>()
    return { ...real, clearScriptApprovalsForRestore: async (...args: Parameters<typeof real.clearScriptApprovalsForRestore>) => {
        shell.events.push('scripts:start'); const r = await real.clearScriptApprovalsForRestore(...args); shell.events.push('scripts:end'); return r
    } }
})

import { resetStore2ShellBox, store2ShellMock, type Store2ShellBox } from './store2ShellStub'
import { injectRestoreStore } from './restoreSupport'
import { loadPickedBackupAtBoot } from '../backuplocal'
import { alertConfirm } from 'src/ts/alert'
import { alertStore } from 'src/ts/stores.svelte'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { firstCommitKey } from 'src/ts/storage/store2/commitKey'
import { LegacyReadError } from 'src/ts/storage/store2/legacy/resolve'
import type { BootImportResult, BootImportTarget } from 'src/ts/storage/store2/legacy/bootImport'
import type { ImportHooks } from 'src/ts/storage/store2/legacy/importTree'
import * as tool from 'src/ts/process/mcp/toolGrants'
import * as stdio from 'src/ts/process/mcp/stdioApproval'
import * as folder from 'src/ts/process/mcp/folder/folderConsent'
import * as folderGrants from 'src/ts/process/mcp/folder/folderGrants'
import * as scripts from 'src/ts/process/mcp/scriptApprovals'
import { resetFolderUndoForTests } from 'src/ts/process/mcp/folder/folderUndo'
import { encodeIndex, FOLDER_UNDO_INDEX_KEY, type FolderUndoEntry } from 'src/ts/process/mcp/folder/folderUndoPlan'
import { resetToolAuditForTests } from 'src/ts/process/mcp/toolAudit'
import { resetScheduleStateForTests, scheduleStateSealed, SCHEDULE_STATE_KEY } from 'src/ts/process/utility/schedules/scheduleState'

const GOLDEN = path.join(process.cwd(), 'src/ts/drive/tests/binGoldens/upstream-full.bin')
const STDIO_KEY = stdio.MCP_STDIO_APPROVALS_KEY
const SCRIPTS_KEY = scripts.SCRIPT_APPROVALS_KEY
const FOLDER_KEY = folder.FOLDER_CONSENT_KEY
const TOOL_KEY = tool.WORKSPACE_TOOL_GRANTS_KEY
/** The writer's own v1 encoding of one module row and one workspace row. */
const SEEDED_STDIO = '{"v":1,"approvals":{"m1":{"h1":{"at":1}},"ws:A":{"s1":{"at":2}}}}'
/** The same file as a newer build would write it. */
const UNREADABLE_STDIO = '{"v":2,"approvals":{"m1":{"h1":{"at":1}},"ws:A":{"s1":{"at":2}}}}'
const SEEDED_SCRIPTS = JSON.stringify({ v: 1, approvals: { ws1: { abcd1234: { hash: 'a'.repeat(64), at: 1 } } } })
const EMPTY_SCRIPTS = '{"v":1,"approvals":{}}'
const N = language.binImportConsent
const ALL_NAMES = [N.toolApprovals, N.programApprovals, N.folderLinks, N.grantHistory, N.scriptApprovals].map((name) => `- ${name}`).join('\n')
const FULL_EVENTS = ['tool:start', 'tool:end', 'stdio:start', 'stdio:end', 'folder:start', 'folder:end', 'history:start', 'history:end', 'scripts:start', 'scripts:end']
/** One grant-owned journal entry: the history store's removable content. */
const GRANT_ENTRY: FolderUndoEntry = {
    id: 'g1', at: 1_700_000_000_000, state: 'done', run: 'r1', conv: 'c1', ws: null, owner: { kind: 'grant', sub: { kind: 'assistant', id: 'x' } },
    rootKey: 'rk', op: 'replace', rel: 'a.txt', preKey: null, preHash: 'b'.repeat(64), postHash: 'c'.repeat(64), mode: null, tmp: null, size: 0,
}
const INSTALLED: BootImportResult = { status: 'installed', manifestKey: 'm', value: firstCommitKey({ current: { key: 'm', at: 0 }, staging: null }), flushed: true, repair: { dropped: 0, changed: 0, recovered: 0 } }
const BLOCKED: BootImportResult = { status: 'blocked', reason: 'install-failed', detail: 'recorded' }
const encode = (text: string) => new TextEncoder().encode(text)
const text = (key: string) => new TextDecoder().decode(store.files.get(key) ?? new Uint8Array())

let store: MemoryByteStore
let unsubscribe: (() => void) | null = null

beforeEach(() => {
    resetStore2ShellBox(shell)
    store = createMemoryByteStore()
    // A boot page: the store is the page's, and the page mode stays unset.
    injectRestoreStore(store, 'tauri')
    alertStore.set({ type: 'none', msg: '' })
    tool.resetToolGrantsForTests()
    stdio.resetStdioApprovalsForTests()
    folder.resetFolderConsentForTests()
    folderGrants.resetFolderGrantsForTests()
    scripts.resetScriptApprovalsForTests()
    resetFolderUndoForTests()
    resetToolAuditForTests()
    resetScheduleStateForTests()
    h.os = null
    h.confirm = true
    h.closeErrors = true
    h.seen.length = 0
    h.timeline.length = 0
    // Records every alert and closes the ones a person would read, one turn later; an error stays when a row holds it.
    unsubscribe = alertStore.subscribe((value) => {
        if (value.type === 'none') {
            return
        }
        h.seen.push({ type: value.type, msg: value.msg })
        h.timeline.push(`alert:${value.type}:${value.msg}`)
        if (value.type === 'normal' || (value.type === 'error' && h.closeErrors)) {
            setTimeout(() => { alertStore.set({ type: 'none', msg: '' }) }, 0)
        }
    })
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'log').mockImplementation(() => { })
})

afterEach(() => {
    unsubscribe?.()
    unsubscribe = null
    vi.restoreAllMocks()
})

const normals = () => h.seen.filter((entry) => entry.type === 'normal').map((entry) => entry.msg)

function golden(): File {
    return new File([new Uint8Array(fs.readFileSync(GOLDEN))], 'backup.bin')
}

/** An installer double: it answers `result`, or throws, after an optional step that may ask the incomplete-items question. */
function fakeTarget(result: BootImportResult | Error, step?: (hooks: ImportHooks) => Promise<void>): BootImportTarget {
    return {
        readColdStorageItem: async () => ({ status: 'missing' }),
        async install(_source, _reader, hooks) {
            if (step !== undefined) {
                await step(hooks)
            }
            if (result instanceof Error) {
                throw result
            }
            return result
        },
    }
}

function importAtBoot(target: BootImportTarget) {
    return loadPickedBackupAtBoot(golden(), target)
}

/** One approval in each of the five stores, through each store's own writer or its own encoding. */
async function seedAll(): Promise<void> {
    expect(await tool.addToolGrant('ws1', 'internal:workspace', 'write_file')).toBe(true)
    store.files.set(STDIO_KEY, encode(SEEDED_STDIO))
    expect(await folder.bindFolder('ws1', 'C:\\work\\x')).toEqual({ ok: true, persisted: true })
    store.files.set(SCRIPTS_KEY, encode(SEEDED_SCRIPTS))
    store.files.set(FOLDER_UNDO_INDEX_KEY, encodeIndex([GRANT_ENTRY]))
}

const failKey = (key: string) => { store.failWrite = (written) => (written === key ? new Error('disk full') : null) }

/**
 * Whether each store's seal is up, through each store's own refusal. A write made through a store that is not sealed lands, so
 * this is the last thing a row does.
 */
async function seals(): Promise<{ tool: boolean, stdio: boolean, folder: boolean, scripts: boolean }> {
    store.failWrite = null
    return {
        tool: !(await tool.addToolGrant('wsx', 'internal:workspace', 'write_file')),
        stdio: stdio.workspaceStdioSealed(),
        folder: (await folder.bindFolder('wsx', 'C:\\work\\probe')).ok === false,
        scripts: (await scripts.readScriptApprovalsStatus()) === 'sealed',
    }
}

const SEALED = { tool: true, stdio: true, folder: true, scripts: true }
const OPEN = { tool: false, stdio: false, folder: false, scripts: false }

/** Starts a run and waits for the error it leaves on screen, which the row then holds. */
async function runUntilError<T>(start: () => Promise<T>, message: string): Promise<{ done: Promise<T> }> {
    h.closeErrors = false
    const done = start()
    await vi.waitFor(() => { expect(h.seen.some((entry) => entry.type === 'error' && entry.msg === message)).toBe(true) })
    // Pending work flushes first: the failure message is still the alert, and no notice has replaced it.
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    return { done }
}

function expectFailureMessageHeld(message: string): void {
    let current: { type: string, msg: string } | null = null
    const stop = alertStore.subscribe((value) => { current = value })
    stop()
    expect(current).toMatchObject({ type: 'error', msg: message })
    expect(normals()).toEqual([])
}

describe('the boot .bin import clears device consent before its installer', () => {
    test('T4g boot_bin_import_clears_before_commitBootImport', async () => {
        await seedAll()

        const end = await importAtBoot(fakeTarget(INSTALLED))

        expect(end).toEqual({ kind: 'finished', result: INSTALLED })
        expect(shell.events).toEqual([...FULL_EVENTS, 'boot-commit'])
        expect(text(STDIO_KEY)).toBe('{"v":1,"approvals":{"m1":{"h1":{"at":1}}}}')
        expect(text(SCRIPTS_KEY)).toBe(EMPTY_SCRIPTS)
        expect(text(FOLDER_KEY)).toBe('{"v":1,"bindings":{}}')
        expect(JSON.parse(text(TOOL_KEY))).toEqual({ v: 2, grants: {} })
        expect(JSON.parse(text(FOLDER_UNDO_INDEX_KEY))).toEqual({ v: 1, entries: [] })
    })

    test('T17f a failed grant history gets its own notice, is never listed in the approvals notice, and the later store is still cleared', async () => {
        await seedAll()
        const journal = text(FOLDER_UNDO_INDEX_KEY)
        failKey(FOLDER_UNDO_INDEX_KEY)

        const end = await importAtBoot(fakeTarget(INSTALLED))

        expect(end.kind).toBe('finished')
        expect(shell.events).toEqual([...FULL_EVENTS, 'boot-commit'])
        expect(text(SCRIPTS_KEY)).toBe(EMPTY_SCRIPTS)
        expect(text(FOLDER_UNDO_INDEX_KEY)).toBe(journal)
        expect(normals()).toEqual([N.historyNotCleared])
    })

    test('T17g a journal written by a newer build is kept as it is and named in the history notice', async () => {
        await seedAll()
        const newer = '{"v":3,"entries":[]}'
        store.files.set(FOLDER_UNDO_INDEX_KEY, encode(newer))

        const end = await importAtBoot(fakeTarget(INSTALLED))

        expect(end.kind).toBe('finished')
        expect(text(FOLDER_UNDO_INDEX_KEY)).toBe(newer)
        expect(normals()).toEqual([N.historyNotCleared])
    })

    test('T17a boot_bin_import_landed_releases_cleared_seals', async () => {
        await seedAll()

        const end = await importAtBoot(fakeTarget(INSTALLED))

        expect(end.kind).toBe('finished')
        expect(await seals()).toEqual(OPEN)
        // A new approval on each cleared store succeeds: none of them is still sealed.
        expect(await tool.addToolGrant('ws2', 'internal:workspace', 'write_file')).toBe(true)
        expect(await folder.bindFolder('ws2', 'C:\\work\\y')).toEqual({ ok: true, persisted: true })
        expect(normals()).toEqual([])
    })

    test('T17b boot_landed_failed_clear_stays_sealed', async () => {
        await seedAll()
        failKey(STDIO_KEY)

        const end = await importAtBoot(fakeTarget(INSTALLED))

        expect(end.kind).toBe('finished')
        expect(normals()).toEqual([N.notClearedBoot(`- ${N.programApprovals}`)])
        expect(text(STDIO_KEY)).toBe(SEEDED_STDIO)
        expect(await seals()).toEqual({ ...OPEN, stdio: true })
    })

    test('T17e boot_installed_stdio_kept_shows_location', async () => {
        await seedAll()
        store.files.set(STDIO_KEY, encode(UNREADABLE_STDIO))

        const end = await importAtBoot(fakeTarget(INSTALLED))

        expect(end.kind).toBe('finished')
        expect(normals()).toEqual([language.alerts.mcpStdioApprovalsNotCleared(STDIO_KEY)])
        expect(text(STDIO_KEY)).toBe(UNREADABLE_STDIO)
    })
})

describe('a boot import that does not install', () => {
    test('T17c boot_cancelled_releases_all_seals (decline)', async () => {
        await seedAll()
        failKey(SCRIPTS_KEY)

        const end = await importAtBoot(fakeTarget({ status: 'declined' }))

        expect(end).toEqual({ kind: 'cancelled' })
        expect(await seals()).toEqual(OPEN)
        // The failed store is never listed, and the stores that did clear are.
        expect(normals()).toEqual([N.clearedNotImported([N.toolApprovals, N.programApprovals, N.folderLinks, N.grantHistory].map((name) => `- ${name}`).join('\n'))])
    })

    test('T17c3 boot_cancelled_never_lists_a_failed_grant_history', async () => {
        await seedAll()
        failKey(FOLDER_UNDO_INDEX_KEY)

        const end = await importAtBoot(fakeTarget({ status: 'declined' }))

        expect(end).toEqual({ kind: 'cancelled' })
        expect(normals()).toEqual([N.clearedNotImported([N.toolApprovals, N.programApprovals, N.folderLinks, N.scriptApprovals].map((name) => `- ${name}`).join('\n'))])
    })

    test('T17c2 boot_read_failed_cancel_lists_after_message', async () => {
        await seedAll()
        const target = fakeTarget({ status: 'read-failed', error: new LegacyReadError('unit/x', 'unit', new Error('gone')) })

        const { done } = await runUntilError(() => importAtBoot(target), language.store2ImportReadFailed)

        // F-N3 (i): the read-failure message is still the alert, and no notice has replaced it.
        expectFailureMessageHeld(language.store2ImportReadFailed)
        // (ii): the notice appears only once the person closes the message.
        alertStore.set({ type: 'none', msg: '' })
        expect(await done).toEqual({ kind: 'cancelled' })
        expect(normals()).toEqual([N.clearedNotImported(ALL_NAMES)])
        expect(await seals()).toEqual(OPEN)
    })

    test.each<[string, BootImportResult]>([
        ['reclassify', { status: 'reclassify' } satisfies BootImportResult],
        ['blocked', BLOCKED],
        ['exit', { status: 'exit', exit: { status: 'refused', reason: 'too-new', detail: 'x' } } satisfies BootImportResult],
    ])('T17d boot_%s_keeps_seals', async (_name, result) => {
        await seedAll()

        const end = await importAtBoot(fakeTarget(result))

        expect(end).toEqual({ kind: 'finished', result })
        expect(await seals()).toEqual(SEALED)
        expect(normals()).toEqual([])
    })

    test('T17d boot_install_throw_keeps_seals_and_notifies', async () => {
        await seedAll()

        const { done } = await runUntilError(() => importAtBoot(fakeTarget(new Error('the installer failed'))), language.backupRestoreFailed)

        expectFailureMessageHeld(language.backupRestoreFailed)
        alertStore.set({ type: 'none', msg: '' })
        expect(await done).toEqual({ kind: 'cancelled' })
        expect(normals()).toEqual([N.offUntilRestart])
        expect(await seals()).toEqual(SEALED)
    })

    test('T19 incomplete_decline_after_clear_leaves_stores_cleared (boot)', async () => {
        await seedAll()
        h.confirm = false
        const asked: boolean[] = []
        const target = fakeTarget({ status: 'declined' }, async (hooks) => {
            asked.push(await hooks.confirmIncomplete([]))
        })

        const end = await importAtBoot(target)

        expect(asked).toEqual([false])
        expect(end).toEqual({ kind: 'cancelled' })
        expect(text(STDIO_KEY)).toBe('{"v":1,"approvals":{"m1":{"h1":{"at":1}}}}')
        expect(text(SCRIPTS_KEY)).toBe(EMPTY_SCRIPTS)
        expect(text(FOLDER_KEY)).toBe('{"v":1,"bindings":{}}')
        expect(JSON.parse(text(TOOL_KEY))).toEqual({ v: 2, grants: {} })
        expect(normals()).toEqual([N.clearedNotImported(ALL_NAMES)])
    })

    test('T19b declined_import_with_empty_consent_shows_no_cleared_notice (boot)', async () => {
        const end = await importAtBoot(fakeTarget({ status: 'declined' }))

        expect(end).toEqual({ kind: 'cancelled' })
        expect(shell.events).toEqual([...FULL_EVENTS, 'boot-commit'])
        expect(normals()).toEqual([])
    })
})
describe('the boot .bin import disarms the reminders and scheduled runs before every other clear', () => {
    const ARMED = JSON.stringify({ v: 1, arms: { a: { hv: 1, hash: 'h', at: 1 } }, ledger: { slot: 7 }, extra: { deep: [1, 2] } })
    const seedArmed = () => { store.files.set(SCHEDULE_STATE_KEY, encode(ARMED)) }
    const stateWrites = () => store.writes.filter((key) => key === SCHEDULE_STATE_KEY)
    const consentWrites = () => store.writes.filter((key) => key.startsWith('consent/'))

    test('B1 the state-file write follows the last write of any other profile file and precedes every other consent clear; the arms are emptied and the rest kept', async () => {
        await seedAll()
        seedArmed()
        store.writes.length = 0

        const end = await importAtBoot(fakeTarget(INSTALLED))

        expect(end.kind).toBe('finished')
        const at = store.writes.indexOf(SCHEDULE_STATE_KEY)
        expect(at).toBeGreaterThanOrEqual(0)
        // The golden carries an asset: the additive copy ran, and it is entirely before the disarm.
        const copied = store.writes.filter((key) => !key.startsWith('consent/'))
        expect(copied.length).toBeGreaterThan(0)
        expect(store.writes.lastIndexOf(copied[copied.length - 1])).toBeLessThan(at)
        expect(consentWrites()[0]).toBe(SCHEDULE_STATE_KEY)
        expect(shell.events).toEqual([...FULL_EVENTS, 'boot-commit'])
        expect(JSON.parse(text(SCHEDULE_STATE_KEY))).toEqual({ v: 1, arms: {}, ledger: { slot: 7 }, extra: { deep: [1, 2] } })
    })

    test('B2 dormancy: with no state file nothing is written or created', async () => {
        await seedAll()

        const end = await importAtBoot(fakeTarget(INSTALLED))

        expect(end.kind).toBe('finished')
        expect(stateWrites()).toEqual([])
        expect(store.files.has(SCHEDULE_STATE_KEY)).toBe(false)
    })

    test('B3 a failed disarm refuses with the schedules message: no consent clear, no installer, the import ends cancelled, the seal released', async () => {
        await seedAll()
        seedArmed()
        store.failWrite = (written) => (written === SCHEDULE_STATE_KEY ? new Error('disk full') : null)
        let installed = false
        const target: BootImportTarget = { ...fakeTarget(INSTALLED), install: async () => { installed = true; return INSTALLED } }
        const consentBefore = [TOOL_KEY, STDIO_KEY, FOLDER_KEY, SCRIPTS_KEY].map((key) => text(key))
        store.writes.length = 0

        const { done } = await runUntilError(() => importAtBoot(target), language.restoreSchedulesClearFailed('disk full'))
        alertStore.set({ type: 'none', msg: '' })

        expect(await done).toEqual({ kind: 'cancelled' })
        expect(installed).toBe(false)
        expect(shell.events).toEqual([])
        expect(consentWrites()).toEqual([])
        expect([TOOL_KEY, STDIO_KEY, FOLDER_KEY, SCRIPTS_KEY].map((key) => text(key))).toEqual(consentBefore)
        expect(text(SCHEDULE_STATE_KEY)).toBe(ARMED)
        expect(scheduleStateSealed()).toBe(false)
        expect(normals()).toEqual([])
    })

    test.each<[string, BootImportResult, boolean]>([
        ['installed', INSTALLED, false],
        ['declined', { status: 'declined' }, false],
        ['reclassify', { status: 'reclassify' }, true],
        ['blocked', BLOCKED, true],
        ['exit', { status: 'exit', exit: { status: 'refused', reason: 'too-new', detail: 'x' } }, true],
    ])('B4 settlement: a boot end %s leaves the schedule seal %s', async (_name, result, sealed) => {
        seedArmed()

        await importAtBoot(fakeTarget(result))

        expect(scheduleStateSealed()).toBe(sealed)
    })

    test('B4 settlement: an installer that throws keeps the schedule seal', async () => {
        seedArmed()

        const { done } = await runUntilError(() => importAtBoot(fakeTarget(new Error('the installer failed'))), language.backupRestoreFailed)
        alertStore.set({ type: 'none', msg: '' })
        await done

        expect(scheduleStateSealed()).toBe(true)
    })

    test('B5 lower bound: the left-out question declined before the disarm writes nothing to the state file and leaves it unsealed', async () => {
        seedArmed()
        h.confirm = false
        store.writes.length = 0
        const bytes = new Uint8Array(fs.readFileSync(path.join(process.cwd(), 'src/ts/drive/tests/binGoldens/upstream-kv-unreadable.bin')))
        vi.mocked(alertConfirm).mockClear()

        const end = await loadPickedBackupAtBoot(new File([bytes], 'backup.bin'), fakeTarget(INSTALLED))

        // The question was asked and declined; the same file with the question accepted reaches the disarm.
        expect(vi.mocked(alertConfirm)).toHaveBeenCalled()
        expect(end).toEqual({ kind: 'cancelled' })
        expect(stateWrites()).toEqual([])
        expect(text(SCHEDULE_STATE_KEY)).toBe(ARMED)
        expect(scheduleStateSealed()).toBe(false)

        h.confirm = true
        expect((await loadPickedBackupAtBoot(new File([bytes], 'backup.bin'), fakeTarget(INSTALLED))).kind).toBe('finished')
        expect(stateWrites()).toHaveLength(1)
    })
})
