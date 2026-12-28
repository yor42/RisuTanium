/**
 * T3b-34: the seam that says whether a page may offer tools to a scheduled run. REAL: the seam, the page storage mode and the Node
 * backend's command gate. MOCKED: the app store module (its kind, or a throw). The mutants "the seam ignores the command gate",
 * "the seam ignores the store kind" and "the seam value-imports the Node backend" turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const store = vi.hoisted(() => ({ kind: 'node' as string, fail: false }))

vi.mock('src/ts/storage/store/appStore', () => ({
    getAppStoreKind: async (): Promise<string> => {
        if (store.fail) {
            throw new Error('store')
        }
        return store.kind
    },
}))

const transport = vi.hoisted(() => ({ kind: 'desktop' as string }))

vi.mock('src/ts/storage/tauriByteTransport', () => ({ transportKind: (): string => transport.kind }))

const workspace = vi.hoisted(() => ({ available: false, fail: false }))

vi.mock('src/ts/process/mcp/folder/folderBackendNode', () => ({
    nodeWorkspaceAvailable: async (): Promise<boolean> => {
        if (workspace.fail) {
            throw new Error('workspace')
        }
        return workspace.available
    },
}))

const library = vi.hoisted(() => ({ caps: null as { privateProxy: boolean } | null, fail: false }))

vi.mock('../../../../network/untrustedFetch', () => ({
    nodeLibraryCaps: async (): Promise<{ privateProxy: boolean } | null> => {
        if (library.fail) {
            throw new Error('caps')
        }
        return library.caps
    },
}))

const undo = vi.hoisted(() => ({ limits: null as { changes: number, bytes: number, days: number } | 'default' | null, fail: false }))

vi.mock('../../../../storage/nodeStorage', () => ({
    nodeCaps: async (): Promise<{ workspaceUndo: typeof undo.limits }> => {
        if (undo.fail) {
            throw new Error('caps')
        }
        return { workspaceUndo: undo.limits }
    },
}))

const waiting = vi.hoisted(() => ({ capable: false, fail: false, asked: 0 }))

vi.mock('../nodeRunnerTransport', () => ({
    schedulePauseCapable: async (): Promise<boolean> => {
        waiting.asked += 1
        if (waiting.fail) {
            throw new Error('caps')
        }
        return waiting.capable
    },
}))

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { fileOperationsAvailable, libraryPrivateAllowed, libraryServersAvailable, pauseAvailable, scheduleHostKind, scheduleToolHost, serverUndoLimits } from '../scheduleToolHost'
import { resetNodeRunnerGateForTests, setNodeRunnerGateForTests } from '../nodeRunnerGate'
import { resetNodeScheduleForTests, setNodeCommandsOpenForTests } from '../scheduleStateNode'

beforeEach(() => {
    store.kind = 'node'
    store.fail = false
    transport.kind = 'desktop'
    workspace.available = false
    workspace.fail = false
    library.caps = null
    library.fail = false
    undo.limits = null
    undo.fail = false
    waiting.capable = false
    waiting.fail = false
    waiting.asked = 0
    setPageStorageMode({ kind: 'store2' })
    setNodeCommandsOpenForTests(true)
})

afterEach(() => {
    resetNodeScheduleForTests()
    resetNodeRunnerGateForTests()
    setPageStorageMode({ kind: 'unset' })
})

describe('scheduleToolHost', () => {
    test('is true only on a Node page in store2 mode with the commands open', async () => {
        expect(await scheduleToolHost()).toBe(true)
    })

    test('is true on the desktop app, also with the Node commands closed, and offers servers there', async () => {
        store.kind = 'tauri'
        setNodeCommandsOpenForTests(false)
        expect(await scheduleHostKind()).toBe('desktop')
        expect(await scheduleToolHost()).toBe(true)
        expect(await libraryServersAvailable()).toBe(true)
        expect(await libraryPrivateAllowed()).toBe(false)
        expect(await fileOperationsAvailable()).toBe(true)
        expect(await pauseAvailable()).toBe(true)
    })

    test('is false on Android, a web page and a read-only desktop page', async () => {
        store.kind = 'tauri'
        transport.kind = 'android'
        expect(await scheduleHostKind()).toBeNull()
        expect(await scheduleToolHost()).toBe(false)
        expect(await libraryServersAvailable()).toBe(false)
        transport.kind = 'other'
        store.kind = 'web'
        expect(await scheduleHostKind()).toBeNull()
        expect(await scheduleToolHost()).toBe(false)
        expect(await libraryServersAvailable()).toBe(false)
        transport.kind = 'desktop'
        store.kind = 'tauri'
        setPageStorageMode({ kind: 'read-only', reason: 'backend-unavailable' })
        expect(await scheduleHostKind()).toBeNull()
        expect(await scheduleToolHost()).toBe(false)
        expect(await libraryServersAvailable()).toBe(false)
    })

    test('names a Node page, and nothing when the store cannot answer', async () => {
        expect(await scheduleHostKind()).toBe('node')
        store.fail = true
        expect(await scheduleHostKind()).toBeNull()
    })

    test('is false on a read-only or undecided page', async () => {
        setPageStorageMode({ kind: 'read-only', reason: 'backend-unavailable' })
        expect(await scheduleToolHost()).toBe(false)
        setPageStorageMode({ kind: 'unset' })
        expect(await scheduleToolHost()).toBe(false)
    })

    test('T4-15 follows the settled runner gate: false while it is closed, true once it is open', async () => {
        setNodeCommandsOpenForTests(null)
        expect(await scheduleToolHost()).toBe(false)
        setNodeRunnerGateForTests(true)
        expect(await scheduleToolHost()).toBe(true)
    })

    test('is false when the store cannot answer', async () => {
        store.fail = true
        expect(await scheduleToolHost()).toBe(false)
    })

    test('T3b-34 (NR) file operations follow the Node workspace seam: true when it is available, false when it is not or fails', async () => {
        workspace.available = true
        expect(await fileOperationsAvailable()).toBe(true)
        workspace.available = false
        expect(await fileOperationsAvailable()).toBe(false)
        workspace.fail = true
        expect(await fileOperationsAvailable()).toBe(false)
    })

    test('the pause check follows the server capability on a Node page, is true on the desktop app and asks nothing there', async () => {
        waiting.capable = true
        expect(await pauseAvailable()).toBe(true)
        waiting.capable = false
        expect(await pauseAvailable()).toBe(false)
        waiting.fail = true
        expect(await pauseAvailable()).toBe(false)
        waiting.fail = false
        waiting.capable = true
        waiting.asked = 0
        store.kind = 'tauri'
        expect(await pauseAvailable()).toBe(true)
        transport.kind = 'android'
        expect(await pauseAvailable()).toBe(false)
        transport.kind = 'desktop'
        store.kind = 'web'
        expect(await pauseAvailable()).toBe(false)
        store.kind = 'tauri'
        store.fail = true
        expect(await pauseAvailable()).toBe(false)
        expect(waiting.asked).toBe(0)
    })

    test('the library route check is true when the capability read answers, false when it does not or fails', async () => {
        library.caps = { privateProxy: false }
        expect(await libraryServersAvailable()).toBe(true)
        expect(await libraryPrivateAllowed()).toBe(false)
        library.caps = { privateProxy: true }
        expect(await libraryPrivateAllowed()).toBe(true)
        library.caps = null
        expect(await libraryServersAvailable()).toBe(false)
        expect(await libraryPrivateAllowed()).toBe(false)
        library.fail = true
        expect(await libraryServersAvailable()).toBe(false)
        expect(await libraryPrivateAllowed()).toBe(false)
    })

    test('the Undo limits for the card are the server\'s own numbers in whole megabytes, and none when unknown', async () => {
        undo.limits = { changes: 7, bytes: 80 * 2 ** 20 + 5, days: 3 }
        expect(await serverUndoLimits()).toEqual({ changes: 7, megabytes: 80, days: 3 })
        undo.limits = 'default'
        expect(await serverUndoLimits()).toEqual({ changes: 50, megabytes: 50, days: 30 })
        undo.limits = null
        expect(await serverUndoLimits()).toBeNull()
        undo.limits = 'default'
        undo.fail = true
        expect(await serverUndoLimits()).toBeNull()
    })
})
