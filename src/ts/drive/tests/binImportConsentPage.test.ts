// @vitest-environment happy-dom

/**
 * A page `.bin` import clears the device-local consent (tool approvals, workspace server program approvals, folder links and
 * script approvals) right before its commit, and settles each store's seal by how the commit ended: a landed import keeps
 * every seal until the reload, a refusal releases them all, an unconfirmed or thrown end keeps them all. The notices follow
 * the end's own message. The real stores run over an in-memory byte store and the real alert runs on a writable alert store;
 * only the commit is the stub (`store2ShellStub.ts`), so a row proves the order and the inputs at the commit boundary and
 * says nothing about what the real commit lands.
 *
 * The module graph is static: each row starts from the five per-module resets in `beforeEach`, and `rig_rows_start_unsealed`
 * pins that no row inherits a seal or a memo from the row before it.
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { language } from 'src/lang'
import type { Database } from '../../storage/database.svelte'

const h = vi.hoisted(() => ({
    os: null as string | null,
    clean: true,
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
    isSaveClean: () => h.clean,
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

vi.mock(import('src/ts/drive/restoreReload'), () => ({
    reloadAfterRestore: vi.fn(async () => { h.timeline.push('reload') }),
}) as unknown as typeof import('src/ts/drive/restoreReload'))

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

import { resetStore2ShellBox, store2ShellMock, useStore2RestorePage, type Store2ShellBox } from './store2ShellStub'
import { LoadLocalBackup, LoadPickedLocalBackup } from '../backuplocal'
import { alertError } from 'src/ts/alert'
import { alertStore } from 'src/ts/stores.svelte'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { importSourceOfBytes, type ImportSource } from 'src/ts/importSource'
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
const encode = (text: string) => new TextEncoder().encode(text)
const text = (key: string) => new TextDecoder().decode(store.files.get(key) ?? new Uint8Array())

let store: MemoryByteStore
let unsubscribe: (() => void) | null = null
const produced: { tool: Uint8Array | null } = { tool: null }

beforeEach(() => {
    resetStore2ShellBox(shell)
    store = createMemoryByteStore()
    useStore2RestorePage(store, 'tauri')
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
    h.clean = true
    h.confirm = true
    h.closeErrors = true
    h.seen.length = 0
    h.timeline.length = 0
    shell.onCommit = () => { h.timeline.push('commit') }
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

function importPicked() {
    return LoadPickedLocalBackup(golden())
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

/** The folder grants seal: a desktop store2 page's boot reconcile answers `sealed` while it is set, else it reaches the (rejecting) list. */
async function folderGrantsProbe(): Promise<unknown> {
    h.os = 'linux'
    try {
        return await folderGrants.reconcileFolderGrantsAtBoot(new Set(), true)
    } finally {
        h.os = null
    }
}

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

describe('rig', () => {
    // Two rows of one graph, in order: the second starts from `beforeEach` alone, so it fails when any one of the five resets is gone.
    test('T-ISO rig_rows_start_unsealed_on_one_graph, row 1: a landed import leaves every store sealed', async () => {
        await seedAll()
        produced.tool = store.files.get(TOOL_KEY)!.slice()
        expect(await importPicked().then((end) => end.outcome)).toBe('committed')
        expect.soft(stdio.workspaceStdioSealed(), 'stdio sealed after a landed import').toBe(true)
        expect.soft(await scripts.readScriptApprovalsStatus(), 'scripts sealed after a landed import').toBe('sealed')
        expect.soft(await tool.listToolGrants(), 'tool grants sealed after a landed import').toEqual([])
        expect.soft(await folder.getFolderConsent('ws1'), 'folder sealed after a landed import').toBeNull()
        expect.soft(await folderGrantsProbe(), 'folder grants sealed after a landed import').toEqual({ skipped: 'sealed' })
    })

    test('T-ISO rig_rows_start_unsealed_on_one_graph, row 2: starts unsealed, reads its own fixtures', async () => {
        expect(produced.tool).not.toBeNull()
        store.files.set(TOOL_KEY, produced.tool!)
        store.files.set(STDIO_KEY, encode(UNREADABLE_STDIO))

        expect.soft(stdio.workspaceStdioSealed(), 'stdio sealed at row start').toBe(false)
        expect.soft(await scripts.readScriptApprovalsStatus(), 'scripts status at row start').toBe('absent')
        expect.soft((await tool.listToolGrants()).map((grant) => grant.workspaceId), 'tool grants read from row 2 fixture').toEqual(['ws1'])
        expect.soft(await folderGrantsProbe(), 'folder grants seal at row start').toEqual({ skipped: 'list-failed' })
        expect.soft(await folder.bindFolder('ws2', 'C:\\work\\y'), 'folder bind at row start').toEqual({ ok: true, persisted: true })
        const cleared = await stdio.clearWorkspaceStdioApprovalsForRestore()
        expect.soft(cleared, 'stdio clear on an unreadable fixture').toEqual({ ok: true, release: expect.any(Function), kept: STDIO_KEY })
    })
})

describe('the page .bin import clears device consent before its commit', () => {
    test('A1 every clear succeeds: cleared, sealed through the reload, no consent notice', async () => {
        await seedAll()

        const end = await importPicked()

        expect(end.outcome).toBe('committed')
        expect(shell.events).toEqual([...FULL_EVENTS, 'commit'])
        expect(text(STDIO_KEY)).toBe('{"v":1,"approvals":{"m1":{"h1":{"at":1}}}}')
        expect(text(SCRIPTS_KEY)).toBe(EMPTY_SCRIPTS)
        expect(text(FOLDER_KEY)).toBe('{"v":1,"bindings":{}}')
        expect(JSON.parse(text(TOOL_KEY))).toEqual({ v: 2, grants: {} })
        expect(JSON.parse(text(FOLDER_UNDO_INDEX_KEY))).toEqual({ v: 1, entries: [] })
        expect(await seals()).toEqual(SEALED)
        expect(normals()).toEqual([])
    })

    test('T4i a failed grant history gets its own notice, is never listed in the approvals notice, and the later store is still cleared', async () => {
        await seedAll()
        const journal = text(FOLDER_UNDO_INDEX_KEY)
        failKey(FOLDER_UNDO_INDEX_KEY)

        const end = await importPicked()

        expect(end.outcome).toBe('committed')
        expect(shell.events).toEqual([...FULL_EVENTS, 'commit'])
        expect(text(SCRIPTS_KEY)).toBe(EMPTY_SCRIPTS)
        expect(text(FOLDER_UNDO_INDEX_KEY)).toBe(journal)
        expect(normals()).toEqual([N.historyNotCleared])
        expect(h.timeline.indexOf(`alert:normal:${N.historyNotCleared}`)).toBeGreaterThan(h.timeline.indexOf('commit'))
        expect(h.timeline.indexOf(`alert:normal:${N.historyNotCleared}`)).toBeLessThan(h.timeline.indexOf('reload'))
    })

    test('T4j a journal written by a newer build is kept as it is and named in the history notice', async () => {
        await seedAll()
        const newer = '{"v":3,"entries":[]}'
        store.files.set(FOLDER_UNDO_INDEX_KEY, encode(newer))

        const end = await importPicked()

        expect(end.outcome).toBe('committed')
        expect(text(FOLDER_UNDO_INDEX_KEY)).toBe(newer)
        expect(normals()).toEqual([N.historyNotCleared])
    })

    test('T4a bin_import_continues_when_a_clear_fails_and_names_it', async () => {
        await seedAll()
        failKey(FOLDER_KEY)

        const end = await importPicked()

        expect(end.outcome).toBe('committed')
        expect(shell.events).toEqual([...FULL_EVENTS, 'commit'])
        // The store after the failed one was cleared all the same.
        expect(text(SCRIPTS_KEY)).toBe(EMPTY_SCRIPTS)
        expect(normals()).toEqual([N.notClearedPage(`- ${N.folderLinks}`)])
        const notice = h.timeline.indexOf(`alert:normal:${N.notClearedPage(`- ${N.folderLinks}`)}`)
        expect(notice).toBeGreaterThan(h.timeline.indexOf('commit'))
        expect(notice).toBeLessThan(h.timeline.indexOf('reload'))
    })

    test('T4d page_landed_keeps_seals_until_reload (one failed store)', async () => {
        await seedAll()
        failKey(SCRIPTS_KEY)

        const end = await importPicked()

        expect(end.outcome).toBe('committed')
        expect(h.timeline).toContain('reload')
        expect(normals()).toEqual([N.notClearedPage(`- ${N.scriptApprovals}`)])
        expect(await seals()).toEqual(SEALED)
    })

    test('T4h page_landed_stdio_kept_shows_location', async () => {
        await seedAll()
        store.files.set(STDIO_KEY, encode(UNREADABLE_STDIO))

        const end = await importPicked()

        expect(end.outcome).toBe('committed')
        expect(normals()).toEqual([language.alerts.mcpStdioApprovalsNotCleared(STDIO_KEY)])
        expect(h.timeline.indexOf(`alert:normal:${language.alerts.mcpStdioApprovalsNotCleared(STDIO_KEY)}`)).toBeLessThan(h.timeline.indexOf('reload'))
        expect(text(STDIO_KEY)).toBe(UNREADABLE_STDIO)
    })
})

describe('a refusal after the clears', () => {
    test('T4b page_refused_commit_releases_seals', async () => {
        await seedAll()
        shell.decide = async () => ({ kind: 'refused', cause: 'declined' })

        const end = await importPicked()

        expect(end.outcome).toBe('nothing-replaced')
        expect(shell.events).toEqual([...FULL_EVENTS, 'commit'])
        expect(await seals()).toEqual(OPEN)
        expect(normals()).toEqual([N.clearedNotImported(ALL_NAMES)])
    })

    test('T4b2 page_busy_refusal_settles_and_lists_cleared', async () => {
        await seedAll()
        shell.end = { kind: 'refused', cause: 'busy' }

        const end = await Promise.race([
            importPicked(),
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error('the run did not settle')), 3000)),
        ])

        expect(end.outcome).toBe('nothing-replaced')
        expect(normals()).toEqual([N.clearedNotImported(ALL_NAMES)])
    })

    test('T4b3 page_write_failed_refusal_lists_after_message', async () => {
        await seedAll()
        shell.decide = async () => {
            alertError(language.store2ImportRefused)
            return { kind: 'refused', cause: 'commit-read-failed' }
        }

        const { done } = await runUntilError(() => importPicked(), language.store2ImportRefused)

        // F-N3 (i): the refusal message is still the alert, and no notice has replaced it.
        expectFailureMessageHeld(language.store2ImportRefused)
        // (ii): the notice appears only once the person closes the message.
        alertStore.set({ type: 'none', msg: '' })
        const end = await done
        expect(end.outcome).toBe('nothing-replaced')
        expect(normals()).toEqual([N.clearedNotImported(ALL_NAMES)])
    })

    test('T4c2 page_refused_never_lists_a_failed_grant_history', async () => {
        await seedAll()
        failKey(FOLDER_UNDO_INDEX_KEY)
        shell.decide = async () => ({ kind: 'refused', cause: 'declined' })

        const end = await importPicked()

        expect(end.outcome).toBe('nothing-replaced')
        expect(normals()).toEqual([N.clearedNotImported([N.toolApprovals, N.programApprovals, N.folderLinks, N.scriptApprovals].map((name) => `- ${name}`).join('\n'))])
    })

    test('T4c page_refused_releases_failed_store_seal', async () => {
        await seedAll()
        failKey(SCRIPTS_KEY)
        shell.decide = async () => ({ kind: 'refused', cause: 'declined' })

        const end = await importPicked()

        expect(end.outcome).toBe('nothing-replaced')
        // The failed store's old approvals stay; its seal is released with the others, and it is never listed.
        expect(text(SCRIPTS_KEY)).toBe(SEEDED_SCRIPTS)
        expect(await seals()).toEqual(OPEN)
        expect(normals()).toEqual([N.clearedNotImported([N.toolApprovals, N.programApprovals, N.folderLinks, N.grantHistory].map((name) => `- ${name}`).join('\n'))])
    })

    test('T19 incomplete_decline_after_clear_leaves_stores_cleared', async () => {
        await seedAll()
        // The commit asks the incomplete-items question after its decode, and a decline ends the import `declined`.
        shell.decide = async () => ({ kind: 'refused', cause: 'declined' })

        const end = await importPicked()

        expect(end.outcome).toBe('nothing-replaced')
        expect(text(STDIO_KEY)).toBe('{"v":1,"approvals":{"m1":{"h1":{"at":1}}}}')
        expect(text(SCRIPTS_KEY)).toBe(EMPTY_SCRIPTS)
        expect(text(FOLDER_KEY)).toBe('{"v":1,"bindings":{}}')
        expect(JSON.parse(text(TOOL_KEY))).toEqual({ v: 2, grants: {} })
        expect(JSON.parse(text(FOLDER_UNDO_INDEX_KEY))).toEqual({ v: 1, entries: [] })
        expect(normals()).toEqual([N.clearedNotImported(ALL_NAMES)])
    })

    test('T19b declined_import_with_empty_consent_shows_no_cleared_notice', async () => {
        shell.decide = async () => ({ kind: 'refused', cause: 'declined' })

        const end = await importPicked()

        expect(end.outcome).toBe('nothing-replaced')
        expect(shell.events).toEqual([...FULL_EVENTS, 'commit'])
        expect(normals()).toEqual([])
    })
})

describe('an end the page cannot tell', () => {
    test('T4e page_unconfirmed_keeps_seals_and_restores_wait_text (one failed store)', async () => {
        await seedAll()
        failKey(FOLDER_KEY)
        shell.end = { kind: 'unconfirmed' }

        const end = await importPicked()

        expect(end.outcome).toBe('unknown')
        expect(normals()).toEqual([N.notClearedBoot(`- ${N.folderLinks}`)])
        let current: { type: string, msg: string } | null = null
        alertStore.subscribe((value) => { current = value })()
        expect(current).toMatchObject({ type: 'wait', msg: language.store2ImportUnconfirmed })
        expect(await seals()).toEqual(SEALED)
    })

    test('T4f page_commit_throw_keeps_seals', async () => {
        await seedAll()
        shell.decide = async () => { throw new Error('commit threw') }

        const { done } = await runUntilError(() => importPicked(), language.backupRestoreFailed)

        expectFailureMessageHeld(language.backupRestoreFailed)
        alertStore.set({ type: 'none', msg: '' })
        const end = await done
        expect(end.outcome).toBe('failed')
        expect(normals()).toEqual([N.offUntilRestart])
        expect(await seals()).toEqual(SEALED)
    })
})

describe('a question the person declines', () => {
    test('T16 declined_bin_import_keeps_consent_stores', async () => {
        await seedAll()
        h.clean = false
        h.confirm = false
        const before = [TOOL_KEY, STDIO_KEY, FOLDER_KEY, FOLDER_UNDO_INDEX_KEY, SCRIPTS_KEY].map((key) => text(key))

        const end = await importPicked()

        expect(end.outcome).toBe('canceled')
        expect(shell.events).toEqual([])
        expect([TOOL_KEY, STDIO_KEY, FOLDER_KEY, FOLDER_UNDO_INDEX_KEY, SCRIPTS_KEY].map((key) => text(key))).toEqual(before)
        expect(await seals()).toEqual(OPEN)
        expect(normals()).toEqual([])
    })

    test('T16 a file that changed before the commit stops the import before any clear', async () => {
        await seedAll()
        const bytes = new Uint8Array(fs.readFileSync(GOLDEN))
        const source = (flipFrom: number): ImportSource => {
            let calls = 0
            return { ...importSourceOfBytes('backup.bin', bytes), stat: async () => ({ size: bytes.length, modified: calls++ >= flipFrom ? 9 : 7 }) }
        }
        // An unchanged run counts how many times the file is asked; the last ask is the one right before the commit.
        let asks = 0
        const counting: ImportSource = { ...importSourceOfBytes('backup.bin', bytes), stat: async () => { asks++; return { size: bytes.length, modified: 7 } } }
        expect((await LoadLocalBackup(undefined, { source: counting, name: 'backup.bin', lastModified: 0 })).outcome).toBe('committed')
        expect(asks).toBeGreaterThan(1)
        // A fresh page for the second run.
        resetStore2ShellBox(shell)
        shell.onCommit = () => { h.timeline.push('commit') }
        store = createMemoryByteStore()
        useStore2RestorePage(store, 'tauri')
        tool.resetToolGrantsForTests()
        stdio.resetStdioApprovalsForTests()
        folder.resetFolderConsentForTests()
        folderGrants.resetFolderGrantsForTests()
        scripts.resetScriptApprovalsForTests()
        await seedAll()

        const end = await LoadLocalBackup(undefined, { source: source(asks - 1), name: 'backup.bin', lastModified: 0 })

        expect(end.outcome).toBe('nothing-replaced')
        expect(shell.events).toEqual([])
        expect(await seals()).toEqual(OPEN)
    })
})

describe('the page .bin import disarms the reminders and scheduled runs before every other clear', () => {
    const ARMED = JSON.stringify({ v: 1, arms: { a: { hv: 1, hash: 'h', at: 1 } }, ledger: { slot: 7 }, extra: { deep: [1, 2] } })
    const stateWrites = () => store.writes.filter((key) => key === SCHEDULE_STATE_KEY)
    const consentWrites = () => store.writes.filter((key) => key.startsWith('consent/'))
    const seedArmed = () => { store.files.set(SCHEDULE_STATE_KEY, encode(ARMED)) }
    const failState = () => { store.failWrite = (written) => (written === SCHEDULE_STATE_KEY ? new Error('disk full') : null) }

    test('S1 the state-file write precedes the first write of every other consent clear and the commit; the arms are emptied and the rest kept', async () => {
        await seedAll()
        seedArmed()
        store.writes.length = 0
        let writesAtCommit: string[] = []
        shell.onCommit = () => { writesAtCommit = [...store.writes]; h.timeline.push('commit') }

        const end = await importPicked()

        expect(end.outcome).toBe('committed')
        expect(consentWrites()[0]).toBe(SCHEDULE_STATE_KEY)
        expect(writesAtCommit).toContain(SCHEDULE_STATE_KEY)
        expect(writesAtCommit.indexOf(SCHEDULE_STATE_KEY)).toBeLessThan(writesAtCommit.indexOf(TOOL_KEY))
        expect(JSON.parse(text(SCHEDULE_STATE_KEY))).toEqual({ v: 1, arms: {}, ledger: { slot: 7 }, extra: { deep: [1, 2] } })
    })

    test('S2 dormancy: with no state file nothing is written or created', async () => {
        await seedAll()
        store.writes.length = 0

        const end = await importPicked()

        expect(end.outcome).toBe('committed')
        expect(stateWrites()).toEqual([])
        expect(store.files.has(SCHEDULE_STATE_KEY)).toBe(false)
    })

    test('S3 a failed disarm refuses with the schedules message: no consent clear, no commit, no other write, the seal released', async () => {
        await seedAll()
        seedArmed()
        failState()
        const consentBefore = [TOOL_KEY, STDIO_KEY, FOLDER_KEY, FOLDER_UNDO_INDEX_KEY, SCRIPTS_KEY].map((key) => text(key))
        store.writes.length = 0

        const end = await importPicked()

        expect(end.outcome).toBe('nothing-replaced')
        expect(end.cause).toBe('schedule-arms-unwritable')
        expect(h.seen.filter((entry) => entry.type === 'error').map((entry) => entry.msg)).toEqual([language.restoreSchedulesClearFailed('disk full')])
        expect(shell.events).toEqual([])
        expect(consentWrites()).toEqual([])
        expect([TOOL_KEY, STDIO_KEY, FOLDER_KEY, FOLDER_UNDO_INDEX_KEY, SCRIPTS_KEY].map((key) => text(key))).toEqual(consentBefore)
        expect(text(SCHEDULE_STATE_KEY)).toBe(ARMED)
        expect(scheduleStateSealed()).toBe(false)
        expect(normals()).toEqual([])
    })

    test('S4 settlement: landed, unconfirmed and a throw keep the schedule seal; a refusal releases it', async () => {
        seedArmed()
        expect((await importPicked()).outcome).toBe('committed')
        expect(scheduleStateSealed()).toBe(true)

        resetScheduleStateForTests()
        shell.end = { kind: 'unconfirmed' }
        expect((await importPicked()).outcome).toBe('unknown')
        expect(scheduleStateSealed()).toBe(true)

        resetScheduleStateForTests()
        shell.end = { kind: 'refused', cause: 'declined' }
        expect((await importPicked()).outcome).toBe('nothing-replaced')
        expect(scheduleStateSealed()).toBe(false)

        resetScheduleStateForTests()
        delete shell.end
        shell.decide = async () => { throw new Error('commit threw') }
        expect((await importPicked()).outcome).toBe('failed')
        expect(scheduleStateSealed()).toBe(true)
    })

    test('S5 lower bound: the unsaved-edits decline writes nothing to the state file and leaves it unsealed', async () => {
        seedArmed()
        h.clean = false
        h.confirm = false
        store.writes.length = 0

        const end = await importPicked()

        expect(end.outcome).toBe('canceled')
        expect(stateWrites()).toEqual([])
        expect(text(SCHEDULE_STATE_KEY)).toBe(ARMED)
        expect(scheduleStateSealed()).toBe(false)
    })

    test('S6 lower bound: a file that changed at the last check before the commit writes nothing to the state file and leaves it unsealed', async () => {
        seedArmed()
        const bytes = new Uint8Array(fs.readFileSync(GOLDEN))
        let asks = 0
        const counting: ImportSource = { ...importSourceOfBytes('backup.bin', bytes), stat: async () => { asks++; return { size: bytes.length, modified: 7 } } }
        expect((await LoadLocalBackup(undefined, { source: counting, name: 'backup.bin', lastModified: 0 })).outcome).toBe('committed')
        expect(asks).toBeGreaterThan(1)
        resetScheduleStateForTests()
        store.files.set(SCHEDULE_STATE_KEY, encode(ARMED))
        store.writes.length = 0
        let calls = 0
        const flipping: ImportSource = { ...importSourceOfBytes('backup.bin', bytes), stat: async () => ({ size: bytes.length, modified: calls++ >= asks - 1 ? 9 : 7 }) }

        const end = await LoadLocalBackup(undefined, { source: flipping, name: 'backup.bin', lastModified: 0 })

        expect(end.outcome).toBe('nothing-replaced')
        expect(stateWrites()).toEqual([])
        expect(text(SCHEDULE_STATE_KEY)).toBe(ARMED)
        expect(scheduleStateSealed()).toBe(false)
    })
})
