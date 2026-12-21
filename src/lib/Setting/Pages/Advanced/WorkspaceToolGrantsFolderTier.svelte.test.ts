// @vitest-environment jsdom

/**
 * The saved file-changes row of a workspace folder in the revoke list, and the per-reply limit field (#2411). REAL: the
 * component, the language table, the limit's store code over an in-memory byte store. MOCKED: `DBState`, the grant list
 * (an in-memory list), and the two lookups that name a workspace's folder now. (RR) = regression reproducer; (CG) = guard.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

type Row = { workspaceId: string, url: string, tool: string, at: number, cap: string | null, exp: number | null, status: 'active' | 'stale', root?: string }
const h = vi.hoisted(() => ({
    rows: [] as Row[],
    canons: {} as Record<string, string | null>,
    store: null as ByteStore | null,
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/process/mcp/toolGrants', () => ({
    listToolGrants: vi.fn(async () => h.rows.map((row) => ({ ...row }))),
    revokeToolGrant: vi.fn(async (workspaceId: string, url: string, tool: string) => {
        h.rows = h.rows.filter((row) => !(row.workspaceId === workspaceId && row.url === url && row.tool === tool))
        return true
    }),
    revokeAllToolGrants: vi.fn(async () => true),
}))
vi.mock('src/ts/process/mcp/folder/folderConsent', () => ({ getFolderConsent: async (workspaceId: string) => h.canons[workspaceId] ?? null }))
vi.mock('src/ts/process/mcp/folder/folderUndo', () => ({ folderRootKey: async (canon: string) => `key:${canon}` }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true) }))
vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})

import { language } from 'src/lang'
import { FOLDER_CHANGE_LIMIT_KEY } from 'src/ts/process/mcp/folder/folderTier'
import { revokeToolGrant } from 'src/ts/process/mcp/toolGrants'
import { DBState } from 'src/ts/stores.svelte'
import WorkspaceToolGrants from './WorkspaceToolGrants.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []
let store: MemoryByteStore

const tierRow = (root: string): Row => ({ workspaceId: 'ws1', url: 'internal:folder', tool: 'folder-write', at: 0, cap: 'folder-write', exp: null, status: 'active', root })

async function settle() {
    for (let i = 0; i < 12; i++) {
        await Promise.resolve()
        flushSync()
    }
}

async function open(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(WorkspaceToolGrants, { target }), target })
    await settle()
    return target
}

const one = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`)

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    h.rows = []
    h.canons = { ws1: 'C:\\work\\a' }
    DBState.db = { utilityWorkspaces: [{ id: 'ws1', name: 'Notes', createdAt: 0, files: [] }] } as unknown as Database
    vi.mocked(revokeToolGrant).mockClear()
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    for (const { instance, target } of mounted.splice(0)) {
        void unmount(instance)
        target.remove()
    }
    h.store = null
})

describe('T18 the tier row', () => {
    test('(RR) a row for the folder the workspace has now is listed with its scope and no "No longer applies"', async () => {
        h.rows = [tierRow('key:C:\\work\\a')]
        const root = await open()

        expect(one(root, 'tool-grants-tool')?.textContent).toBe(language.utility.toolGrants.classFolderChanges)
        expect(one(root, 'tool-grants-folder-scope')?.textContent).toBe(language.utility.toolGrants.folderScope)
        expect(one(root, 'tool-grants-no-longer')).toBeNull()
    })

    test('(RR) a row given for another folder says it no longer applies, and so does one whose workspace has no folder', async () => {
        h.rows = [tierRow('key:C:\\work\\old')]
        const other = await open()
        expect(one(other, 'tool-grants-no-longer')?.textContent).toBe(language.utility.toolGrants.noLongerApplies)

        h.canons = { ws1: null }
        const none = await open()
        expect(one(none, 'tool-grants-no-longer')?.textContent).toBe(language.utility.toolGrants.noLongerApplies)
    })

    test('(RR) Revoke removes the folder slot of that workspace', async () => {
        h.rows = [tierRow('key:C:\\work\\a')]
        const root = await open()

        const button = [...root.querySelectorAll<HTMLButtonElement>('button')].find((node) => node.textContent?.includes(language.utility.toolGrants.revoke))
        button?.click()
        await settle()

        expect(revokeToolGrant).toHaveBeenCalledWith('ws1', 'internal:folder', 'folder-write')
        expect(one(root, 'tool-grants-row')).toBeNull()
    })
})

describe('T18 the limit field', () => {
    const input = (root: HTMLElement) => one(root, 'tool-grants-change-limit-input') as HTMLInputElement

    async function enter(root: HTMLElement, value: string): Promise<void> {
        input(root).value = value
        input(root).dispatchEvent(new Event('change', { bubbles: true }))
        await settle()
    }

    const stored = () => JSON.parse(new TextDecoder().decode(store.files.get(FOLDER_CHANGE_LIMIT_KEY)!))

    test('(RR) it shows the default, its label and help, and the bounds 1 to 50', async () => {
        const root = await open()

        expect(input(root).value).toBe('20')
        expect(input(root).min).toBe('1')
        expect(input(root).max).toBe('50')
        expect(root.querySelector('label')?.textContent).toBe(language.utility.toolGrants.changeLimitLabel)
        expect(root.textContent).toContain(language.utility.toolGrants.changeLimitHelp)
    })

    test('(RR) it shows the stored value, and a new value is saved as {v:1, limit}', async () => {
        store.files.set(FOLDER_CHANGE_LIMIT_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, limit: 9 })))
        const root = await open()
        expect(input(root).value).toBe('9')

        await enter(root, '33')

        expect(stored()).toEqual({ v: 1, limit: 33 })
        expect(input(root).value).toBe('33')
    })

    test.each([['99', 50], ['0', 1], ['-3', 1], ['7.8', 7]])('(RR) %s is saved as %i', async (typed, saved) => {
        const root = await open()

        await enter(root, typed)

        expect(stored()).toEqual({ v: 1, limit: saved })
        expect(input(root).value).toBe(String(saved))
    })

    test('(CG) a limit that cannot be saved leaves the value that still applies', async () => {
        const root = await open()
        store.write = async () => { throw new Error('disk full') }

        await enter(root, '33')

        expect(input(root).value).toBe('20')
    })
})
