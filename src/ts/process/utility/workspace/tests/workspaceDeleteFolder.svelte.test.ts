// @vitest-environment happy-dom
/**
 * Deleting a workspace drops its folder binding and its native root through the real consent store, with the folder
 * commands answered at the invoke wire. The consent file is in the in-memory byte store.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../../storage/database.svelte'
import type { ByteStore } from '../../../../storage/store/contract'
import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import type { WireOs } from '../../../../storage/tests/tauriWireFake'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'
import { installFolderWire, type FolderWire } from '../../../mcp/folder/tests/folderWire'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock(import('../../../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selectedCharID: writable(-1) } as typeof import('../../../../stores.svelte')
})
vi.mock('../../../mcp/toolGrants', () => ({ removeWorkspaceToolGrants: async () => undefined }))

import { DBState } from '../../../../stores.svelte'
import { bindFolder, FOLDER_CONSENT_KEY, getFolderConsent, resetFolderConsentForTests } from '../../../mcp/folder/folderConsent'
import { deleteWorkspace, deleteWorkspaceSettled } from '../workspaceModel.svelte'

const X = 'C:\\work\\x'
const Y = 'C:\\work\\y'
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))

let store: MemoryByteStore
let fw: FolderWire

function useOs(os: WireOs): void {
    fw.uninstall()
    fw = installFolderWire(os)
    setPageStorageMode({ kind: 'store2' })
}

function workspaces(): void {
    DBState.db = {
        utilityWorkspaces: [
            { id: 'w1', name: 'One', createdAt: 1, files: [] },
            { id: 'w2', name: 'Two', createdAt: 1, files: [] },
        ],
    } as unknown as Database
}

/** The wire calls that narrow the native set, with the canon or the kept list they carry. */
function narrowing(): unknown[] {
    return fw.calls.map((call) => {
        const args = call.args as { canon?: string, keep?: string[] } | undefined
        return call.cmd === 'folder_forget' ? ['forget', args?.canon] : call.cmd === 'folder_retain' ? ['retain', args?.keep] : [call.cmd]
    })
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    resetFolderConsentForTests()
    fw = installFolderWire('windows')
    setPageStorageMode({ kind: 'store2' })
    workspaces()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    fw.uninstall()
    vi.restoreAllMocks()
})

describe('F15 / F39 delete', () => {
    test('M24 a delete with loaded consent drops the binding, forgets its canon, then retains the remaining ones', async () => {
        await bindFolder('w1', X)
        await bindFolder('w2', Y)

        expect(await deleteWorkspaceSettled('w1')).toBe(true)

        expect(await getFolderConsent('w1')).toBeNull()
        expect(await getFolderConsent('w2')).toBe(Y)
        // The first bind loads an absent file, so the page's first-load reconcile retains an empty set before anything else.
        expect(narrowing()).toEqual([['retain', []], ['forget', X], ['retain', [Y]]])
    })

    test('M118 with unwritable consent and an in-memory bind, the canon is still forgotten and nothing is retained', async () => {
        store.files.set(FOLDER_CONSENT_KEY, encode({ v: 2, bindings: {} }))
        expect(await bindFolder('w1', X)).toEqual({ ok: true, persisted: false })

        await deleteWorkspaceSettled('w1')

        expect(narrowing()).toEqual([['forget', X]])
        expect(await getFolderConsent('w1')).toBeNull()
    })

    test('the plain delete also reaches the consent removal', async () => {
        await bindFolder('w1', X)

        expect(deleteWorkspace('w1')).toBe(true)
        await vi.waitFor(() => expect(narrowing()).toEqual([['retain', []], ['forget', X], ['retain', []]]))
    })

    test('linux: a delete with no binding removes the workspace', async () => {
        useOs('linux')

        await deleteWorkspaceSettled('w1')

        expect(DBState.db.utilityWorkspaces?.map((workspace) => workspace.id)).toEqual(['w2'])
    })

    test('android (S2): a delete drops the saf binding, forgets its key, then retains the remaining ones', async () => {
        const SAF_A = `saf:${'a1'.repeat(16)}`
        const SAF_B = `saf:${'b2'.repeat(16)}`
        useOs('android')
        await bindFolder('w1', SAF_A)
        await bindFolder('w2', SAF_B)
        fw.calls.length = 0

        expect(await deleteWorkspaceSettled('w1')).toBe(true)

        expect(await getFolderConsent('w1')).toBeNull()
        expect(await getFolderConsent('w2')).toBe(SAF_B)
        expect(narrowing()).toEqual([['forget', SAF_A], ['retain', [SAF_B]]])
        expect(DBState.db.utilityWorkspaces?.map((workspace) => workspace.id)).toEqual(['w2'])
    })

    test('a workspace that does not exist is not deleted and touches no consent', async () => {
        expect(await deleteWorkspaceSettled('nope')).toBe(false)
        expect(fw.calls).toEqual([])
    })
})
