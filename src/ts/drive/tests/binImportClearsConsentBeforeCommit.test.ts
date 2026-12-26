// @vitest-environment happy-dom

/**
 * RR3 bin_import_clears_device_consent_before_commit: a page `.bin` import awaits the device-consent clears, one after
 * the other in the `.rtb` order, before its commit starts. The wrappers record `x:start` before and `x:end` after each real
 * clear (every argument forwarded), so a clear that runs after the commit, runs in parallel or is not awaited changes the
 * events. This file holds this row alone and never resets a consent module: its own module graph starts fresh.
 */
import { test, expect, vi, beforeEach, afterEach } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'
import type { Database } from '../../storage/database.svelte'

const h = vi.hoisted(() => ({
    os: null as string | null,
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

// The six consent wrappers: every argument forwarded, `x:start` before and `x:end` after the awaited real result.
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
vi.mock('src/ts/process/mcp/appdata/appDataReadGrants', async (importOriginal) => {
    const real = await importOriginal<typeof import('src/ts/process/mcp/appdata/appDataReadGrants')>()
    return { ...real, clearReadGrantsForRestore: async (...args: Parameters<typeof real.clearReadGrantsForRestore>) => {
        shell.events.push('reads:start'); const r = await real.clearReadGrantsForRestore(...args); shell.events.push('reads:end'); return r
    } }
})

import { resetStore2ShellBox, store2ShellMock, useStore2RestorePage, type Store2ShellBox } from './store2ShellStub'
import { LoadPickedLocalBackup } from '../backuplocal'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

const GOLDEN = path.join(process.cwd(), 'src/ts/drive/tests/binGoldens/upstream-full.bin')

beforeEach(() => {
    resetStore2ShellBox(shell)
    useStore2RestorePage(createMemoryByteStore(), 'tauri')
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'log').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
})

test('RR3 bin_import_clears_device_consent_before_commit', async () => {
    const file = new File([new Uint8Array(fs.readFileSync(GOLDEN))], 'backup.bin')

    const end = await LoadPickedLocalBackup(file)

    expect(end.outcome).toBe('committed')
    expect(shell.events).toEqual([
        'tool:start', 'tool:end', 'stdio:start', 'stdio:end', 'folder:start', 'folder:end', 'history:start', 'history:end', 'scripts:start', 'scripts:end', 'reads:start', 'reads:end', 'commit',
    ])
})
