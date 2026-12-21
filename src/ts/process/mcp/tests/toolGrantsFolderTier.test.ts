/**
 * The saved row of the file-changes tier (#2411) in the grants file: its shape as the real writer produces it, what an older
 * build reads of it, which rows can never be active, and the clears that remove it. Each "page" is a fresh copy of the module
 * over one in-memory byte store. (CG) = compatibility guard: it may pass before and after the tier exists.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { baseCapability, capabilityFlags } from '../toolCapability'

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
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))

type Page = typeof import('../toolGrants')
type Stored = { v: number, grants: Record<string, Record<string, Record<string, Record<string, unknown>>>> }

async function page(): Promise<Page> {
    vi.resetModules()
    return await import('../toolGrants')
}

let store: MemoryByteStore

function storedFile(): Stored {
    return JSON.parse(text(store.files.get(KEY)!))
}

/** Rewrites the stored file after the real writer made it, so a variant row keeps every other byte the writer produced. */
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

describe('T14 the row as the real writer produces it', () => {
    test('(CG) it has a key an older build does not know, sits in a slot no tool is named by, and is read as not honoured there', async () => {
        const a = await page()
        expect(await a.addFolderTierGrant('ws1', ROOT)).toBe(true)

        const entry = storedFile().grants.ws1[FOLDER]['folder-write']
        expect(Object.keys(entry).sort()).toEqual(['at', 'cap', 'exp', 'root'])
        // An older build honours an entry only with keys inside at, cap and exp whose cap is the tool's own base class and allows always.
        expect(Object.keys(entry).every((key) => ['at', 'cap', 'exp'].includes(key))).toBe(false)
        expect(baseCapability(FOLDER, 'folder-write')).toBe('unknown')
        expect(capabilityFlags(baseCapability(FOLDER, 'folder-write')).always).toBe(false)
    })

    test('(CG) a rewrite for another grant keeps the row byte for byte', async () => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT)
        const row = JSON.stringify(storedFile().grants.ws1[FOLDER]['folder-write'])

        await a.addToolGrant('ws1', 'internal:workspace', 'write_file')

        expect(JSON.stringify(storedFile().grants.ws1[FOLDER]['folder-write'])).toBe(row)
    })
})

describe('T15 which rows are never active', () => {
    test('(CG) the row is active for its own folder and stale for another', async () => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT)

        expect(await a.lookupFolderTierGrant('ws1', ROOT)).toBe('active')
        expect(await a.lookupFolderTierGrant('ws1', OTHER_ROOT)).toBe('stale')
        expect(await a.lookupFolderTierGrant('ws2', ROOT)).toBe('none')
        expect((await a.listToolGrants()).find((row) => row.url === FOLDER)).toMatchObject({ status: 'active', root: ROOT, cap: 'folder-write' })
    })

    test.each([
        ['no root', (entry: Record<string, unknown>) => { delete entry.root }],
        ['a root that is not hex', (entry: Record<string, unknown>) => { entry.root = 'z'.repeat(64) }],
        ['a root of the wrong length', (entry: Record<string, unknown>) => { entry.root = 'a'.repeat(63) }],
        ['a root that is not text', (entry: Record<string, unknown>) => { entry.root = 7 }],
        ['an unknown key', (entry: Record<string, unknown>) => { entry.extra = true }],
        ['another class', (entry: Record<string, unknown>) => { entry.cap = 'workspace-write' }],
        ['an expiry in the past', (entry: Record<string, unknown>) => { entry.exp = 1 }],
    ])('(CG) a tier row with %s is stale and never honoured', async (_label, edit) => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT)
        editStored((file) => edit(file.grants.ws1[FOLDER]['folder-write']))
        const b = await page()

        expect(await b.lookupFolderTierGrant('ws1', ROOT)).toBe('stale')
        expect((await b.listToolGrants()).find((row) => row.url === FOLDER)?.status).toBe('stale')
    })

    test('(CG) a per-tool row under internal:folder with the tier class and no root is stale', async () => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT)
        editStored((file) => {
            file.grants.ws1[FOLDER].folder_write = { at: 5, cap: 'folder-write', exp: null }
        })
        const b = await page()

        const rows = await b.listToolGrants()
        expect(rows.find((row) => row.tool === 'folder_write')?.status).toBe('stale')
        expect(await b.hasToolGrant('ws1', FOLDER, 'folder_write', 'folder-write')).toBe(false)
    })

    test('(CG) a per-tool row that carries a root is stale', async () => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT)
        editStored((file) => {
            file.grants.ws1[FOLDER].folder_write = { at: 5, cap: 'folder-write', exp: null, root: ROOT }
        })
        const b = await page()

        expect((await b.listToolGrants()).find((row) => row.tool === 'folder_write')?.status).toBe('stale')
    })

    test('(CG) an ordinary workspace row with a root key is stale', async () => {
        const a = await page()
        await a.addToolGrant('ws1', 'internal:workspace', 'write_file')
        editStored((file) => {
            file.grants.ws1['internal:workspace'].write_file.root = ROOT
        })
        const b = await page()

        expect(await b.hasToolGrant('ws1', 'internal:workspace', 'write_file', 'workspace-write')).toBe(false)
        expect((await b.listToolGrants())[0].status).toBe('stale')
    })

    test('(CG) addToolGrant refuses the folder client and writes nothing', async () => {
        const a = await page()

        expect(await a.addToolGrant('ws1', FOLDER, 'folder_write')).toBe(false)
        expect(await a.addToolGrant('ws1', FOLDER, 'folder-write')).toBe(false)
        expect(store.files.has(KEY)).toBe(false)
    })

    test('(CG) addFolderTierGrant refuses a root that is not 64 hex digits and an empty workspace', async () => {
        const a = await page()

        expect(await a.addFolderTierGrant('ws1', 'abc')).toBe(false)
        expect(await a.addFolderTierGrant('ws1', 'Z'.repeat(64))).toBe(false)
        expect(await a.addFolderTierGrant('', ROOT)).toBe(false)
        expect(store.files.has(KEY)).toBe(false)
    })
})

describe('T16 and the clears', () => {
    test('(CG) a restore clear empties the row', async () => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT)

        const cleared = await a.clearToolGrantsForRestore()

        expect(cleared.ok).toBe(true)
        expect(storedFile().grants).toEqual({})
        expect(await a.lookupFolderTierGrant('ws1', ROOT)).toBe('none')
    })

    test('(CG) removing the row of a workspace leaves its other rows and the other workspaces', async () => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT)
        await a.addFolderTierGrant('ws2', ROOT)
        await a.addToolGrant('ws1', 'internal:workspace', 'write_file')

        expect(await a.removeFolderTierGrant('ws1')).toBe(true)

        const grants = storedFile().grants
        expect(grants.ws1[FOLDER]).toBeUndefined()
        expect(grants.ws1['internal:workspace'].write_file).toBeDefined()
        expect(grants.ws2[FOLDER]['folder-write']).toBeDefined()
    })

    test('(CG) removing a row that is not there writes nothing', async () => {
        const a = await page()
        await a.addToolGrant('ws1', 'internal:workspace', 'write_file')
        const before = store.writes.length

        expect(await a.removeFolderTierGrant('ws1')).toBe(true)

        expect(store.writes).toHaveLength(before)
    })

    test('(CG) a single revoke and a workspace delete end the allowance held for a reply', async () => {
        const a = await page()
        const allowance = await import('../toolAllowance.svelte')
        const { newToolLoop } = await import('../../request/toolLoop')
        const key = allowance.allowanceKey('ws1', 'folder-write', FOLDER)
        const loop = newToolLoop(null)
        allowance.grantAllowance(loop, key)
        expect(allowance.hasAllowance(loop, key)).toBe(true)

        await a.revokeToolGrant('ws1', FOLDER, 'folder-write')
        expect(allowance.hasAllowance(loop, key)).toBe(false)

        allowance.grantAllowance(loop, key)
        expect(allowance.hasAllowance(loop, key)).toBe(true)
        await a.removeWorkspaceToolGrants('ws1')
        expect(allowance.hasAllowance(loop, key)).toBe(false)

        allowance.grantAllowance(loop, key)
        expect(allowance.hasAllowance(loop, key)).toBe(true)
    })
})
