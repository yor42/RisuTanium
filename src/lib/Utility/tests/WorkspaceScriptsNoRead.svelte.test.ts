// @vitest-environment jsdom

/**
 * A workspace without scripts never touches the script approvals file (G-1, compatibility guard: it imports only modules that
 * exist without the Scripts section and holds before and after it). REAL: the manager and every section it hosts. MOCKED:
 * `DBState` (a `$state` object), the byte store (in memory, counting its reads), the dialogs, the file chooser,
 * `downloadFile` and the tool grant store.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database, UtilityWorkspace } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true), alertSelect: vi.fn(async () => '0') }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/globalApi.svelte', () => ({ downloadFile: vi.fn(async () => true), requestSaveNow: vi.fn() }))
vi.mock('src/ts/util', () => ({ selectMultipleFileObjects: vi.fn(async () => null), selectSingleFileObject: vi.fn(async () => null) }))
vi.mock('src/ts/process/mcp/toolGrants', () => ({ removeWorkspaceToolGrants: vi.fn() }))

import { SCRIPT_APPROVALS_KEY } from 'src/ts/process/mcp/scriptApprovals'
import { DBState } from 'src/ts/stores.svelte'
import WorkspaceManager from '../WorkspaceManager.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => { })
        target.remove()
    }
})

describe('no consent read without scripts', () => {
    test('G-1 a workspace with skills, deny rules and hooks but no scripts never reads the approvals file', async () => {
        const store = createMemoryByteStore()
        h.store = store
        const config = {
            v: 1,
            denyTools: ['write_file'],
            hooks: { v: 1, rules: [{ id: 'abcd1234', label: 'No writes', on: 'before-tool-call', do: 'deny', when: { tools: ['write_file'] }, at: 1 }] },
        }
        DBState.db = { utilityWorkspaces: [{ id: 'w1', name: 'Notes', createdAt: 1, files: [], config } as unknown as UtilityWorkspace] } as unknown as Database
        const target = document.createElement('div')
        document.body.appendChild(target)
        mounted.push({ instance: mount(WorkspaceManager, { target, props: {} }), target })
        flushSync()

        target.querySelector<HTMLElement>('[data-testid="workspace-row"]')!.click()
        for (let i = 0; i < 8; i++) {
            await Promise.resolve()
            flushSync()
        }
        await new Promise((resolve) => setTimeout(resolve, 20))
        flushSync()

        expect(target.querySelector('[data-testid="workspace-hooks"]')).not.toBeNull()
        expect(store.reads.filter((key) => key === SCRIPT_APPROVALS_KEY)).toEqual([])
        expect(store.writes.filter((key) => key === SCRIPT_APPROVALS_KEY)).toEqual([])
    })
})
