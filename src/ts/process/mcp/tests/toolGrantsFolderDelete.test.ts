/**
 * The saved row of the delete tier (#2465) in the grants file: its shape as the real writer produces it, which rows can never
 * be active, what each end of a row does to the permission held for a reply, and what an older build reads. Each "page" is a
 * fresh copy of the modules over one in-memory byte store. (CG) = compatibility guard: it may pass before and after the tier exists.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { baseCapability, capabilityFlags } from '../toolCapability'
import { newToolLoop } from '../../request/toolLoop'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    notices: [] as string[],
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: (text: string) => { h.notices.push(text) } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))

const KEY = 'consent/workspace-tool-grants.json'
const FOLDER = 'internal:folder'
const ROOT = 'a'.repeat(64)
const OTHER_ROOT = 'b'.repeat(64)
const EP = 'c'.repeat(32)
const OTHER_EP = 'd'.repeat(32)
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))

type Page = typeof import('../toolGrants') & { allowance: typeof import('../toolAllowance.svelte') }
type Stored = { v: number, grants: Record<string, Record<string, Record<string, Record<string, unknown>>>> }

async function page(): Promise<Page> {
    vi.resetModules()
    const grants = await import('../toolGrants')
    const allowance = await import('../toolAllowance.svelte')
    return { ...grants, allowance }
}

let store: MemoryByteStore

function storedFile(): Stored {
    return JSON.parse(text(store.files.get(KEY)!))
}

function editStored(edit: (file: Stored) => void): void {
    const file = storedFile()
    edit(file)
    store.files.set(KEY, encode(file))
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    h.notices.length = 0
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(async () => {
    const { flushAudit } = await import('../toolAudit')
    await flushAudit()
})

describe('T12 the row as the real writer produces it', () => {
    test('(RR) the delete row has its own slot and class, a root, and a key an older build does not know', async () => {
        const a = await page()
        expect(await a.addFolderTierGrant('ws1', ROOT, 'folder-delete', EP)).toBe(true)

        const entry = storedFile().grants.ws1[FOLDER]['folder-delete']
        expect(entry).toMatchObject({ cap: 'folder-delete', exp: null, root: ROOT })
        expect(entry).toMatchObject({ epoch: EP })
        expect(Object.keys(entry).sort()).toEqual(['at', 'cap', 'epoch', 'exp', 'root'])
        expect(storedFile().grants.ws1[FOLDER]['folder-write']).toBeUndefined()
        expect(baseCapability(FOLDER, 'folder-delete')).toBe('unknown')
    })

    test('(CG) the folder client delete tool is never grantable per tool: its class has no always, and the per-tool writer refuses the folder client', async () => {
        const a = await page()

        expect(capabilityFlags('folder-delete')).toMatchObject({ always: false, elevate: false })
        expect(baseCapability(FOLDER, 'folder_delete')).toBe('folder-delete')
        expect(await a.addToolGrant('ws1', FOLDER, 'folder_delete')).toBe(false)
        expect(await a.addToolGrant('ws1', FOLDER, 'folder-delete')).toBe(false)
        expect(store.files.has(KEY)).toBe(false)
    })

    test('(RR) the row is active for its own folder and stale for another, and the write slot is not read for it', async () => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT, 'folder-delete', EP)

        expect(await a.lookupFolderTierGrant('ws1', ROOT, 'folder-delete', EP)).toBe('active')
        expect(await a.lookupFolderTierGrant('ws1', OTHER_ROOT, 'folder-delete', EP)).toBe('stale')
        expect(await a.lookupFolderTierGrant('ws1', ROOT)).toBe('none')
        expect(await a.lookupFolderTierGrant('ws2', ROOT, 'folder-delete', EP)).toBe('none')
        expect((await a.listToolGrants()).find((row) => row.url === FOLDER)).toMatchObject({ tool: 'folder-delete', status: 'active', root: ROOT, cap: 'folder-delete' })
    })

    test('(RR) a delete row is active only under the epoch it was given under', async () => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT, 'folder-delete', EP)

        expect(await a.lookupFolderTierGrant('ws1', ROOT, 'folder-delete', EP)).toBe('active')
        expect(await a.lookupFolderTierGrant('ws1', ROOT, 'folder-delete', OTHER_EP)).toBe('stale')
        expect(await a.lookupFolderTierGrant('ws1', ROOT, 'folder-delete')).toBe('stale')
        expect(await a.lookupFolderTierGrant('ws1', ROOT, 'folder-delete', 'short')).toBe('stale')
    })

    test('(RR) a delete row cannot be saved without a well-formed epoch', async () => {
        const a = await page()

        expect(await a.addFolderTierGrant('ws1', ROOT, 'folder-delete')).toBe(false)
        expect(await a.addFolderTierGrant('ws1', ROOT, 'folder-delete', 'XYZ')).toBe(false)
        expect(store.files.has(KEY)).toBe(false)
    })

    test('(CG) a file-changes row is not read for the delete slot', async () => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT)

        expect(await a.lookupFolderTierGrant('ws1', ROOT, 'folder-delete', EP)).toBe('none')
        expect(await a.lookupFolderTierGrant('ws1', ROOT)).toBe('active')
    })

    test.each([
        ['no epoch', (entry: Record<string, unknown>) => { delete entry.epoch }],
        ['an epoch that is not hex', (entry: Record<string, unknown>) => { entry.epoch = 'z'.repeat(32) }],
        ['an epoch of the wrong length', (entry: Record<string, unknown>) => { entry.epoch = 'c'.repeat(31) }],
        ['an epoch that is not a string', (entry: Record<string, unknown>) => { entry.epoch = 5 }],
        ['no root', (entry: Record<string, unknown>) => { delete entry.root }],
        ['a root that is not hex', (entry: Record<string, unknown>) => { entry.root = 'z'.repeat(64) }],
        ['the file-changes class in the delete slot', (entry: Record<string, unknown>) => { entry.cap = 'folder-write' }],
        ['another class', (entry: Record<string, unknown>) => { entry.cap = 'workspace-delete' }],
        ['an unknown key', (entry: Record<string, unknown>) => { entry.extra = true }],
        ['an expiry in the past', (entry: Record<string, unknown>) => { entry.exp = 1 }],
    ])('(CG) a delete row with %s is stale and never honoured', async (_label, edit) => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT, 'folder-delete', EP)
        editStored((file) => edit(file.grants.ws1[FOLDER]['folder-delete']))
        const b = await page()

        expect(await b.lookupFolderTierGrant('ws1', ROOT, 'folder-delete', EP)).toBe('stale')
        expect((await b.listToolGrants()).find((row) => row.url === FOLDER)?.status).toBe('stale')
    })

    test('(RR) a file-changes row carrying an epoch key is stale and never honoured', async () => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT)
        editStored((file) => { file.grants.ws1[FOLDER]['folder-write'].epoch = EP })
        const b = await page()

        expect(await b.lookupFolderTierGrant('ws1', ROOT)).toBe('stale')
        expect((await b.listToolGrants()).find((row) => row.url === FOLDER)?.status).toBe('stale')
    })

    test('(CG) a rewrite for another grant keeps the delete row byte for byte', async () => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT, 'folder-delete', EP)
        const row = JSON.stringify(storedFile().grants.ws1[FOLDER]['folder-delete'])

        await a.addToolGrant('ws1', 'internal:workspace', 'write_file')

        expect(JSON.stringify(storedFile().grants.ws1[FOLDER]['folder-delete'])).toBe(row)
    })
})

describe('T15 the ends of a row end the permission held for a reply', () => {
    const KEY_OF = (a: Page, cap: 'folder-write' | 'folder-delete') => a.allowance.allowanceKey('ws1', cap, FOLDER)

    async function held(a: Page) {
        const loop = newToolLoop(null)
        a.allowance.grantAllowance(loop, KEY_OF(a, 'folder-write'))
        a.allowance.grantAllowance(loop, KEY_OF(a, 'folder-delete'))
        expect(a.allowance.allowanceClasses(loop)).toEqual(['folder-delete', 'folder-write'])
        return loop
    }

    test('(CG) revoking the delete row ends the delete permission only', async () => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT, 'folder-delete', EP)
        const loop = await held(a)

        expect(await a.revokeToolGrant('ws1', FOLDER, 'folder-delete')).toBe(true)

        expect(a.allowance.allowanceClasses(loop)).toEqual(['folder-write'])
        expect(storedFile().grants.ws1?.[FOLDER]?.['folder-delete']).toBeUndefined()
    })

    test('(CG) revoke all ends both permissions', async () => {
        const a = await page()
        const loop = await held(a)

        await a.revokeAllToolGrants()

        expect(a.allowance.allowanceClasses(loop)).toEqual([])
    })

    test('(CG) removing the workspace ends both permissions and drops both rows', async () => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT)
        await a.addFolderTierGrant('ws1', ROOT, 'folder-delete', EP)
        const loop = await held(a)

        expect(await a.removeWorkspaceToolGrants('ws1')).toBe(true)

        expect(a.allowance.allowanceClasses(loop)).toEqual([])
        expect(storedFile().grants.ws1).toBeUndefined()
    })

    test('(CG) removing the folder tier rows takes both slots and ends both permissions, whatever else the workspace has', async () => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT)
        await a.addFolderTierGrant('ws1', ROOT, 'folder-delete', EP)
        await a.addToolGrant('ws1', 'internal:workspace', 'write_file')
        const loop = await held(a)

        expect(await a.removeFolderTierGrant('ws1')).toBe(true)

        expect(a.allowance.allowanceClasses(loop)).toEqual([])
        expect(storedFile().grants.ws1[FOLDER]).toBeUndefined()
        expect(storedFile().grants.ws1['internal:workspace'].write_file).toBeDefined()
    })

    test('(CG) a workspace with only a delete row is cleaned by the folder tier removal', async () => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT, 'folder-delete', EP)

        expect(await a.removeFolderTierGrant('ws1')).toBe(true)

        expect(storedFile().grants.ws1).toBeUndefined()
    })
})

describe('T16 the delete rows of every workspace', () => {
    test('(CG) removeFolderDeleteGrants takes delete rows only and writes nothing when there are none', async () => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT)
        await a.addFolderTierGrant('ws1', ROOT, 'folder-delete', EP)
        await a.addFolderTierGrant('ws2', OTHER_ROOT, 'folder-delete', EP)

        expect(await a.removeFolderDeleteGrants()).toBe(true)

        const file = storedFile()
        expect(file.grants.ws1[FOLDER]['folder-write']).toBeDefined()
        expect(file.grants.ws1[FOLDER]['folder-delete']).toBeUndefined()
        expect(file.grants.ws2).toBeUndefined()
        const writes = store.writes.length
        expect(await a.removeFolderDeleteGrants()).toBe(true)
        expect(store.writes).toHaveLength(writes)
    })

    test('(RR) removing all but the rows of one epoch keeps those and takes the others', async () => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT, 'folder-delete', EP)
        await a.addFolderTierGrant('ws2', OTHER_ROOT, 'folder-delete', OTHER_EP)

        expect(await a.removeFolderDeleteGrants(OTHER_EP)).toBe(true)

        const file = storedFile()
        expect(file.grants.ws1).toBeUndefined()
        expect(file.grants.ws2[FOLDER]['folder-delete']).toMatchObject({ epoch: OTHER_EP })
    })

    test('(CG) a removal that cannot be written reports false and keeps the row', async () => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT, 'folder-delete', EP)
        store.failWrite = () => new Error('disk full')

        expect(await a.removeFolderDeleteGrants()).toBe(false)

        store.failWrite = null
        expect(storedFile().grants.ws1[FOLDER]['folder-delete']).toBeDefined()
    })
})
