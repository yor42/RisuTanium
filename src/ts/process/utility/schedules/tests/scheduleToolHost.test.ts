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

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { fileOperationsAvailable, libraryPrivateAllowed, libraryServersAvailable, scheduleToolHost } from '../scheduleToolHost'
import { resetNodeRunnerGateForTests, setNodeRunnerGateForTests } from '../nodeRunnerGate'
import { resetNodeScheduleForTests, setNodeCommandsOpenForTests } from '../scheduleStateNode'

beforeEach(() => {
    store.kind = 'node'
    store.fail = false
    workspace.available = false
    workspace.fail = false
    library.caps = null
    library.fail = false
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

    test('is false on a Tauri page', async () => {
        store.kind = 'tauri'
        expect(await scheduleToolHost()).toBe(false)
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
})
