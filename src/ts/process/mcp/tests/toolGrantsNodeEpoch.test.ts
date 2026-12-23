/**
 * The file-changes row of an assistant's server folder (`assistant:<uuid>`) in the grants file: it carries the epoch of the
 * folder switch's turn-on, is honoured only under that very epoch, and an older build reads it as a stale row and keeps it.
 * Rows come from the real writer; "an older build" is the strict-key reader this feature replaced. Each "page" is a fresh copy
 * of the module over one in-memory byte store. (RR) = regression reproducer: it fails on the base, whose writer drops the epoch
 * and whose lookup ignores it. (NR) = new rule. (CG) = compatibility guard: it may pass before and after.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: vi.fn() }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))

const KEY = 'consent/workspace-tool-grants.json'
const FOLDER = 'internal:folder'
const SCOPE = 'assistant:0b6f4f3e-1c1d-4f6e-9d51-3c8d2f6a7b10'
const ROOT = 'a'.repeat(64)
const E1 = '1'.repeat(32)
const E2 = '2'.repeat(32)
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

function editStored(edit: (file: Stored) => void): void {
    const file = storedFile()
    edit(file)
    store.files.set(KEY, encode(file))
}

/** The reader of a build before this feature: a folder-write row is honoured only with the four keys at, cap, exp, root. */
function strictKeyStatus(entry: Record<string, unknown>): 'active' | 'stale' {
    return Object.keys(entry).every((key) => ['at', 'cap', 'exp', 'root'].includes(key)) && entry.cap === 'folder-write' ? 'active' : 'stale'
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('T3b-7a the row of an assistant folder', () => {
    test('(RR) a row given under E1 is honoured under E1 and under no other epoch', async () => {
        const a = await page()
        expect(await a.addFolderTierGrant(SCOPE, ROOT, 'folder-write', E1)).toBe(true)

        expect(await a.lookupFolderTierGrant(SCOPE, ROOT, 'folder-write', E1)).toBe('active')
        expect(await a.lookupFolderTierGrant(SCOPE, ROOT, 'folder-write', E2)).toBe('stale')
    })

    test('(RR) the stored row carries the epoch beside the four keys of the desktop row', async () => {
        const a = await page()
        await a.addFolderTierGrant(SCOPE, ROOT, 'folder-write', E1)

        const entry = storedFile().grants[SCOPE][FOLDER]['folder-write']
        expect(Object.keys(entry).sort()).toEqual(['at', 'cap', 'epoch', 'exp', 'root'])
        expect(entry.epoch).toBe(E1)
    })

    test.each([
        ['no caller epoch', undefined],
        ['an uppercase caller epoch', 'A'.repeat(32)],
        ['a 31-digit caller epoch', '1'.repeat(31)],
        ['a 33-digit caller epoch', '1'.repeat(33)],
    ])('(RR) %s never reads a row as active', async (_label, caller) => {
        const a = await page()
        await a.addFolderTierGrant(SCOPE, ROOT, 'folder-write', E1)

        expect(await a.lookupFolderTierGrant(SCOPE, ROOT, 'folder-write', caller)).not.toBe('active')
    })

    test.each([
        ['no epoch', undefined],
        ['an uppercase epoch', 'A'.repeat(32)],
        ['a 31-digit epoch', '1'.repeat(31)],
        ['a non-string epoch', 7],
    ])('(RR) a stored row with %s is never active, whatever epoch the caller holds', async (_label, stored) => {
        const a = await page()
        await a.addFolderTierGrant(SCOPE, ROOT, 'folder-write', E1)
        editStored((file) => {
            const entry = file.grants[SCOPE][FOLDER]['folder-write']
            if (stored === undefined) {
                delete entry.epoch
            } else {
                entry.epoch = stored
            }
        })

        expect(await a.lookupFolderTierGrant(SCOPE, ROOT, 'folder-write', E1)).not.toBe('active')
        expect((await a.listToolGrants()).find((row) => row.workspaceId === SCOPE)?.status).toBe('stale')
    })

    test('(RR) the writer refuses an assistant file row without a well-formed epoch and writes nothing', async () => {
        const a = await page()

        expect(await a.addFolderTierGrant(SCOPE, ROOT)).toBe(false)
        expect(await a.addFolderTierGrant(SCOPE, ROOT, 'folder-write', 'A'.repeat(32))).toBe(false)
        expect(await a.addFolderTierGrant(SCOPE, ROOT, 'folder-write', '1'.repeat(31))).toBe(false)

        expect(store.writes).toEqual([])
        expect(store.files.has(KEY)).toBe(false)
    })

    test('(NR) the root key still binds the row: another folder under the right epoch is stale', async () => {
        const a = await page()
        await a.addFolderTierGrant(SCOPE, ROOT, 'folder-write', E1)

        expect(await a.lookupFolderTierGrant(SCOPE, 'b'.repeat(64), 'folder-write', E1)).toBe('stale')
    })

    test('(NR) the list shows the epoch of the row so a caller can compare it to the live one', async () => {
        const a = await page()
        await a.addFolderTierGrant(SCOPE, ROOT, 'folder-write', E1)

        const row = (await a.listToolGrants()).find((entry) => entry.workspaceId === SCOPE)
        expect(row).toMatchObject({ tool: 'folder-write', status: 'active', epoch: E1, root: ROOT })
    })

    test('(CG) a desktop folder-write row is written without an epoch and reads active with no caller epoch (passes before and after)', async () => {
        const a = await page()
        expect(await a.addFolderTierGrant('ws1', ROOT)).toBe(true)

        expect(Object.keys(storedFile().grants.ws1[FOLDER]['folder-write']).sort()).toEqual(['at', 'cap', 'exp', 'root'])
        expect(await a.lookupFolderTierGrant('ws1', ROOT)).toBe('active')
        // The desktop row ignores a caller's epoch: it has none to compare.
        expect(await a.lookupFolderTierGrant('ws1', ROOT, 'folder-write', E1)).toBe('active')
    })

    test('(CG) an epoch given for a desktop scope is not stored: the row keeps the four keys (passes before and after)', async () => {
        const a = await page()
        expect(await a.addFolderTierGrant('ws1', ROOT, 'folder-write', E1)).toBe(true)

        expect(Object.keys(storedFile().grants.ws1[FOLDER]['folder-write']).sort()).toEqual(['at', 'cap', 'exp', 'root'])
        expect(await a.lookupFolderTierGrant('ws1', ROOT)).toBe('active')
    })

    test('(CG) a stray epoch on a desktop folder-write row keeps it stale (passes before and after)', async () => {
        const a = await page()
        await a.addFolderTierGrant('ws1', ROOT)
        editStored((file) => { file.grants.ws1[FOLDER]['folder-write'].epoch = E1 })

        expect(await a.lookupFolderTierGrant('ws1', ROOT, 'folder-write', E1)).toBe('stale')
        expect((await a.listToolGrants()).find((row) => row.workspaceId === 'ws1')?.status).toBe('stale')
    })

    test('(CG) a scope that merely starts with assistant: is a desktop id and keeps the desktop row (passes before and after)', async () => {
        const a = await page()
        expect(await a.addFolderTierGrant('assistant:not-a-uuid', ROOT)).toBe(true)

        expect(await a.lookupFolderTierGrant('assistant:not-a-uuid', ROOT)).toBe('active')
    })

    test('(CG) the delete row keeps its own epoch rule for every scope (passes before and after)', async () => {
        const a = await page()
        expect(await a.addFolderTierGrant(SCOPE, ROOT, 'folder-delete', E1)).toBe(true)
        expect(await a.addFolderTierGrant('ws1', ROOT, 'folder-delete', E1)).toBe(true)

        expect(await a.lookupFolderTierGrant(SCOPE, ROOT, 'folder-delete', E1)).toBe('active')
        expect(await a.lookupFolderTierGrant(SCOPE, ROOT, 'folder-delete', E2)).toBe('stale')
        expect(await a.lookupFolderTierGrant('ws1', ROOT, 'folder-delete', E1)).toBe('active')
    })
})

describe('T3b-7e an older build', () => {
    test('(CG) reads the epoch row as not honoured and keeps it byte for byte across its own rewrite (the row comes from the epoch writer, so it needs this build)', async () => {
        const a = await page()
        await a.addFolderTierGrant(SCOPE, ROOT, 'folder-write', E1)
        const written = storedFile().grants[SCOPE][FOLDER]['folder-write']

        // The older build's reader judges the row stale.
        expect(strictKeyStatus(written)).toBe('stale')

        // The older build rewrites the file for another grant: its decode keeps entries as parsed and its clone copies them.
        const rewritten = await page()
        expect(await rewritten.addToolGrant('ws2', 'internal:workspace', 'write_file')).toBe(true)

        expect(storedFile().grants[SCOPE][FOLDER]['folder-write']).toEqual(written)
        expect(await rewritten.lookupFolderTierGrant(SCOPE, ROOT, 'folder-write', E1)).toBe('active')
    })
})
