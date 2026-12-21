// @vitest-environment jsdom

/**
 * The delete switch and the saved delete row in the workspace tool approvals list (#2465). REAL: the component, the language
 * table, the switch's store code over an in-memory byte store. MOCKED: `DBState`, the grant list (an in-memory list) and the two
 * lookups that name a workspace's folder now. (RR) = regression reproducer; (CG) = guard.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore, type MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'

type Row = { workspaceId: string, url: string, tool: string, at: number, cap: string | null, exp: number | null, status: 'active' | 'stale', root?: string, epoch?: string }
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
    removeFolderDeleteGrants: vi.fn(async () => {
        h.rows = h.rows.filter((row) => row.tool !== 'folder-delete')
        return true
    }),
}))
vi.mock('src/ts/process/mcp/folder/folderConsent', () => ({ getFolderConsent: async (workspaceId: string) => h.canons[workspaceId] ?? null }))
vi.mock('src/ts/process/mcp/folder/folderUndo', () => ({ folderRootKey: async (canon: string) => `key:${canon}` }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true) }))
vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})

import { language } from 'src/lang'
import { FOLDER_DELETE_SWITCH_KEY, noteFolderDeleteSwitchOff, resetFolderDeleteSwitchForTests } from 'src/ts/process/mcp/folder/folderDeleteSwitch'
import { removeFolderDeleteGrants, revokeToolGrant } from 'src/ts/process/mcp/toolGrants'
import { DBState } from 'src/ts/stores.svelte'
import WorkspaceToolGrants from './WorkspaceToolGrants.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []
let store: MemoryByteStore

const EPOCH = '0123456789abcdef0123456789abcdef'
const ON_BYTES = JSON.stringify({ v: 1, on: true, epoch: EPOCH })
const encode = (value: string) => new TextEncoder().encode(value)
const deleteRow = (root: string, epoch: string = EPOCH): Row => ({ workspaceId: 'ws1', url: 'internal:folder', tool: 'folder-delete', at: 0, cap: 'folder-delete', exp: null, status: 'active', root, epoch })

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
const box = (root: HTMLElement) => root.querySelector<HTMLInputElement>('[data-testid="tool-grants-delete-switch"] input[type="checkbox"]')!
const stored = () => new TextDecoder().decode(store.files.get(FOLDER_DELETE_SWITCH_KEY))

async function toggle(root: HTMLElement): Promise<void> {
    box(root).click()
    // The setter loads the grants store on demand, which takes more than microtask turns.
    await new Promise((done) => setTimeout(done, 30))
    await settle()
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    h.rows = []
    h.canons = { ws1: 'C:\\work\\a' }
    resetFolderDeleteSwitchForTests()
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

describe('T17 the switch', () => {
    test('(RR) it is off by default, with its label and help, and the limit help names deletes', async () => {
        const root = await open()

        expect(box(root).checked).toBe(false)
        expect(box(root).getAttribute('aria-label')).toBe(language.utility.toolGrants.deleteSwitchLabel)
        expect(one(root, 'tool-grants-delete-switch-help')?.textContent).toBe(language.utility.toolGrants.deleteSwitchHelp)
        expect(root.textContent).toContain(language.utility.toolGrants.changeLimitHelp)
        expect(language.utility.toolGrants.changeLimitHelp).toContain('deletes')
        expect(one(root, 'tool-grants-delete-switch-failed')).toBeNull()
    })

    test('(RR) it shows the stored value, and turning it on and off saves {v:1, on}', async () => {
        store.files.set(FOLDER_DELETE_SWITCH_KEY, encode(ON_BYTES))
        const root = await open()
        expect(box(root).checked).toBe(true)

        await toggle(root)
        expect(stored()).toBe('{"v":1,"on":false}')
        expect(box(root).checked).toBe(false)

        await toggle(root)
        expect(stored()).toMatch(/^{"v":1,"on":true,"epoch":"[0-9a-f]{32}"}$/)
        expect(box(root).checked).toBe(true)
    })

    test('(RR) turning it off takes the saved delete rows out of the list', async () => {
        store.files.set(FOLDER_DELETE_SWITCH_KEY, encode(ON_BYTES))
        h.rows = [deleteRow('key:C:\\work\\a')]
        const root = await open()
        expect(one(root, 'tool-grants-row')).not.toBeNull()

        await toggle(root)

        await vi.waitFor(async () => { await settle(); expect(one(root, 'tool-grants-row')).toBeNull() })
    })

    test('(CG) a switch that cannot be saved shows the failure text and stays off', async () => {
        const root = await open()
        store.failWrite = () => new Error('disk full')

        await toggle(root)

        expect(one(root, 'tool-grants-delete-switch-failed')?.textContent).toBe(language.utility.toolGrants.deleteSwitchNotSaved)
        expect(box(root).checked).toBe(false)
        expect(store.files.has(FOLDER_DELETE_SWITCH_KEY)).toBe(false)
    })
})

describe('T17 turning the switch on', () => {
    test('(RR) it holds and shows on although the stored delete rows cannot be taken back', async () => {
        const root = await open()
        vi.mocked(removeFolderDeleteGrants).mockResolvedValueOnce(false)

        await toggle(root)

        expect(one(root, 'tool-grants-delete-switch-failed')).toBeNull()
        expect(box(root).checked).toBe(true)
        expect(stored()).toMatch(/"on":true/)
    })

    test('(RR) a turn-on that held but was reset by a restore meanwhile shows off, as the store reads', async () => {
        const root = await open()
        let finishCleanup = (_removed: boolean) => { }
        vi.mocked(removeFolderDeleteGrants).mockImplementationOnce(() => new Promise<boolean>((done) => { finishCleanup = done }))

        box(root).click()
        await new Promise((done) => setTimeout(done, 30))
        await settle()
        noteFolderDeleteSwitchOff()
        finishCleanup(true)
        await new Promise((done) => setTimeout(done, 30))
        await settle()

        expect(box(root).checked).toBe(false)
    })

    test('(RR) an off whose cleanup settles after a later on does not turn the display off or show its failure', async () => {
        store.files.set(FOLDER_DELETE_SWITCH_KEY, encode(ON_BYTES))
        const root = await open()
        let finishOffCleanup = (_removed: boolean) => { }
        vi.mocked(removeFolderDeleteGrants).mockImplementationOnce(() => new Promise<boolean>((done) => { finishOffCleanup = done }))

        box(root).click()
        await new Promise((done) => setTimeout(done, 30))
        await settle()
        box(root).click()
        await new Promise((done) => setTimeout(done, 30))
        await settle()
        expect(stored()).toMatch(/"on":true/)

        finishOffCleanup(false)
        await new Promise((done) => setTimeout(done, 30))
        await settle()

        expect(box(root).checked).toBe(true)
        expect(one(root, 'tool-grants-delete-switch-failed')).toBeNull()
    })
})

describe('T17 the delete row', () => {
    test('(RR) a row for the folder the workspace has now is listed with its delete name, scope and the off note while the switch is off', async () => {
        h.rows = [deleteRow('key:C:\\work\\a')]
        const root = await open()

        expect(one(root, 'tool-grants-tool')?.textContent).toBe(language.utility.toolGrants.classFolderDeletes)
        expect(one(root, 'tool-grants-folder-scope')?.textContent).toBe(language.utility.toolGrants.folderScope)
        expect(one(root, 'tool-grants-no-longer')).toBeNull()
        expect(one(root, 'tool-grants-deletes-off')?.textContent).toBe(language.utility.toolGrants.deletesOff)
    })

    test('(RR) with the switch on the off note is gone', async () => {
        store.files.set(FOLDER_DELETE_SWITCH_KEY, encode(ON_BYTES))
        h.rows = [deleteRow('key:C:\\work\\a')]
        const root = await open()

        expect(one(root, 'tool-grants-deletes-off')).toBeNull()
        expect(one(root, 'tool-grants-no-longer')).toBeNull()
    })

    test('(RR) with the switch on, a row given under an earlier epoch says it no longer applies', async () => {
        store.files.set(FOLDER_DELETE_SWITCH_KEY, encode(ON_BYTES))
        h.rows = [deleteRow('key:C:\\work\\a', 'f'.repeat(32))]
        const root = await open()

        expect(one(root, 'tool-grants-no-longer')?.textContent).toBe(language.utility.toolGrants.noLongerApplies)
        expect(one(root, 'tool-grants-deletes-off')).toBeNull()
    })

    test('(RR) a row with no epoch says it no longer applies once the switch is on', async () => {
        store.files.set(FOLDER_DELETE_SWITCH_KEY, encode(ON_BYTES))
        h.rows = [{ ...deleteRow('key:C:\\work\\a'), epoch: undefined }]
        const root = await open()

        expect(one(root, 'tool-grants-no-longer')?.textContent).toBe(language.utility.toolGrants.noLongerApplies)
    })

    test('(RR) a row given for another folder says it no longer applies', async () => {
        h.rows = [deleteRow('key:C:\\work\\old')]
        const root = await open()

        expect(one(root, 'tool-grants-no-longer')?.textContent).toBe(language.utility.toolGrants.noLongerApplies)
    })

    test('(RR) Revoke removes the delete slot of that workspace', async () => {
        h.rows = [deleteRow('key:C:\\work\\a')]
        const root = await open()

        const button = [...root.querySelectorAll<HTMLButtonElement>('button')].find((node) => node.textContent?.includes(language.utility.toolGrants.revoke))
        button?.click()
        await settle()

        expect(revokeToolGrant).toHaveBeenCalledWith('ws1', 'internal:folder', 'folder-delete')
    })
})
