/**
 * The v2 grants file (MC-7195): the key `(workspaceId, url, tool)`, entry validity and status, stale entries kept as they
 * are, v1 stamping, the url refusal of `addToolGrant`, and revoke-all. Each "page" is a fresh copy of the module over one
 * in-memory byte store. (N) = new-rule test, proven by mutants rather than a pre-change failure; (G) = compatibility guard.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    notices: [] as string[],
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: (text: string) => { h.notices.push(text) } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))

const KEY = 'consent/workspace-tool-grants.json'
const WS = 'internal:workspace'
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))

type Page = typeof import('../toolGrants')

async function page(): Promise<Page> {
    vi.resetModules()
    return await import('../toolGrants')
}

let store: MemoryByteStore

/** The stored file as the real v2 encoder writes it: `{v:2, grants:{ws:{url:{tool:entry}}}}`. */
function putV2(grants: unknown): void {
    store.files.set(KEY, encode({ v: 2, grants }))
}

function storedFile(): { v: number, grants: Record<string, Record<string, Record<string, unknown>>> } {
    return JSON.parse(text(store.files.get(KEY)!))
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    h.notices.length = 0
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

// A revoke logs to the approval log without being awaited, and that log writes after a debounce to whatever `h.store` is
// then, so an unflushed entry would land in the next test's store. Flushing here ends each test's writes inside it.
afterEach(async () => {
    const { flushAudit } = await import('../toolAudit')
    await flushAudit()
})

const ACTIVE = { at: 5, cap: 'workspace-write', exp: null }

describe('validity of a stored entry (TS-4, TS-22)', () => {
    test('(N) an entry with the base class, no expiry and no unknown key is active and honoured only for its own class', async () => {
        putV2({ ws1: { [WS]: { write_file: ACTIVE } } })
        const a = await page()

        expect(await a.hasToolGrant('ws1', WS, 'write_file', 'workspace-write')).toBe(true)
        expect(await a.hasToolGrant('ws1', WS, 'write_file', 'instruction-write')).toBe(false)
        expect(await a.hasToolGrant('ws1', WS, 'write_file', 'overwrite-move')).toBe(false)
        expect((await a.listToolGrants())[0]).toMatchObject({ workspaceId: 'ws1', url: WS, tool: 'write_file', at: 5, cap: 'workspace-write', exp: null, status: 'active' })
    })

    test('(N) an expiry in the future is active and listed with its date', async () => {
        const exp = Date.now() + 3_600_000
        putV2({ ws1: { [WS]: { write_file: { ...ACTIVE, exp } } } })
        const a = await page()

        expect(await a.hasToolGrant('ws1', WS, 'write_file', 'workspace-write')).toBe(true)
        expect((await a.listToolGrants())[0]).toMatchObject({ status: 'active', exp })
    })

    const STALE: Array<[string, unknown]> = [
        ['a cap that differs from the base class now', { at: 1, cap: 'workspace-delete', exp: null }],
        ['an expiry that has passed', { at: 1, cap: 'workspace-write', exp: Date.now() - 1000 }],
        ['no cap', { at: 1, exp: null }],
        ['an unknown cap', { at: 1, cap: 'nonsense', exp: null }],
        ['a cap that is not a string', { at: 1, cap: 5, exp: null }],
        ['an unknown entry key', { at: 1, cap: 'workspace-write', exp: null, narrowed: true }],
        ['an expiry that is not a number', { at: 1, cap: 'workspace-write', exp: 'soon' }],
        ['no expiry key', { at: 1, cap: 'workspace-write' }],
        ['an entry that is not an object', 'granted'],
    ]

    test.each(STALE)('(N) %s: not honoured, listed as stale, kept byte for byte across an unrelated add', async (_label, entry) => {
        putV2({ ws1: { [WS]: { write_file: entry, delete_file: { at: 9, cap: 'workspace-delete', exp: null } } } })
        const a = await page()

        expect(await a.hasToolGrant('ws1', WS, 'write_file', 'workspace-write')).toBe(false)
        const row = (await a.listToolGrants()).find(grant => grant.tool === 'write_file')
        expect(row).toMatchObject({ status: 'stale', url: WS, workspaceId: 'ws1' })

        expect(await a.addToolGrant('ws1', WS, 'edit_file')).toBe(true)

        // C2: the stale entry is rewritten exactly as it was read: no cap added, nothing normalized.
        expect(JSON.stringify(storedFile().grants.ws1[WS].write_file)).toBe(JSON.stringify(entry))
        expect(await a.hasToolGrant('ws1', WS, 'write_file', 'workspace-write')).toBe(false)
        expect(await a.hasToolGrant('ws1', WS, 'edit_file', 'workspace-write')).toBe(true)
        expect(await a.hasToolGrant('ws1', WS, 'delete_file', 'workspace-delete')).toBe(true)
    })

    test('(N) a class that no longer allows always is stale even when the stored cap equals the base class', async () => {
        putV2({ ws1: { 'internal:fs': { fs_write_file: { at: 1, cap: 'fs-write', exp: null } } } })
        const a = await page()

        expect(await a.hasToolGrant('ws1', 'internal:fs', 'fs_write_file', 'fs-write')).toBe(false)
        expect((await a.listToolGrants())[0]).toMatchObject({ status: 'stale', cap: 'fs-write' })
    })

    test('(N) the list shows the raw cap text of a stale row and null for a cap that is not a string', async () => {
        putV2({ ws1: { [WS]: { write_file: { at: 1, cap: 'nonsense', exp: null }, edit_file: { at: 1, cap: 5, exp: 'soon' } } } })
        const rows = await (await page()).listToolGrants()

        expect(rows.find(row => row.tool === 'write_file')).toMatchObject({ cap: 'nonsense', exp: null, status: 'stale' })
        expect(rows.find(row => row.tool === 'edit_file')).toMatchObject({ cap: null, exp: null, status: 'stale' })
    })

    test('(N) a grant is keyed by url: an internal:workspace write_file grant does not cover the same tool name at another url', async () => {
        const a = await page()
        expect(await a.addToolGrant('ws1', WS, 'write_file')).toBe(true)

        expect(await a.hasToolGrant('ws1', WS, 'write_file', 'workspace-write')).toBe(true)
        expect(await a.hasToolGrant('ws1', 'internal:folder', 'write_file', 'workspace-write')).toBe(false)
        expect(await a.hasToolGrant('ws1', 'internal:fs', 'write_file', 'workspace-write')).toBe(false)
    })

    test('(N) a new always replaces a stale row; a revoke removes it', async () => {
        putV2({ ws1: { [WS]: { write_file: { at: 1, cap: 'workspace-delete', exp: null }, edit_file: { at: 1, cap: 'zzz', exp: null } } } })
        const a = await page()

        expect(await a.addToolGrant('ws1', WS, 'write_file')).toBe(true)
        expect(storedFile().grants.ws1[WS].write_file).toMatchObject({ cap: 'workspace-write', exp: null })
        expect((await a.listToolGrants()).find(row => row.tool === 'write_file')?.status).toBe('active')

        expect(await a.revokeToolGrant('ws1', WS, 'edit_file')).toBe(true)
        expect((await a.listToolGrants()).map(row => row.tool)).toEqual(['write_file'])
    })

    test('(N) a revoke names the url: another url\'s row of the same tool stays', async () => {
        putV2({ ws1: { [WS]: { write_file: ACTIVE }, 'internal:other': { write_file: ACTIVE } } })
        const a = await page()

        expect(await a.revokeToolGrant('ws1', WS, 'write_file')).toBe(true)

        expect(Object.keys(storedFile().grants.ws1)).toEqual(['internal:other'])
    })

    test('(N) removing a workspace drops its rows at every url', async () => {
        putV2({ ws1: { [WS]: { write_file: ACTIVE }, 'internal:other': { write_file: ACTIVE } }, ws2: { [WS]: { write_file: ACTIVE } } })
        const a = await page()

        expect(await a.removeWorkspaceToolGrants('ws1')).toBe(true)

        expect(Object.keys(storedFile().grants)).toEqual(['ws2'])
    })

    test('(N) held grants in memory carry cap and exp and are validated the same way', async () => {
        store.files.set(KEY, new TextEncoder().encode('not json'))
        const a = await page()
        expect(await a.addToolGrant('ws1', WS, 'write_file')).toBe(true)

        expect(await a.hasToolGrant('ws1', WS, 'write_file', 'workspace-write')).toBe(true)
        expect(await a.hasToolGrant('ws1', WS, 'write_file', 'instruction-write')).toBe(false)
        expect((await a.listToolGrants())[0]).toMatchObject({ cap: 'workspace-write', exp: null, status: 'active' })
    })
})

describe('v1 files (TS-4, TS-10)', () => {
    /** v1 as the shipped encoder wrote it. */
    const v1 = () => encode({ v: 1, grants: { ws1: { write_file: { at: 7 }, delete_file: { at: 8 }, new_tool: { at: 9 } } } })

    test('(G) v1 entries read as internal:workspace with the current base class and no expiry', async () => {
        store.files.set(KEY, v1())
        const a = await page()

        expect(await a.hasToolGrant('ws1', WS, 'write_file', 'workspace-write')).toBe(true)
        expect(await a.hasToolGrant('ws1', WS, 'delete_file', 'workspace-delete')).toBe(true)
        const rows = await a.listToolGrants()
        expect(rows.find(row => row.tool === 'write_file')).toMatchObject({ url: WS, cap: 'workspace-write', exp: null, at: 7, status: 'active' })
        // An unlisted tool reads as `unknown`, which never allows always.
        expect(rows.find(row => row.tool === 'new_tool')).toMatchObject({ cap: 'unknown', status: 'stale' })
    })

    test('(N) the first rewrite stamps every v1 entry with its own base class and writes v2; reading alone writes nothing', async () => {
        store.files.set(KEY, v1())
        const a = await page()
        await a.listToolGrants()
        expect(store.writes).toEqual([])

        expect(await a.addToolGrant('ws1', WS, 'edit_file')).toBe(true)

        const file = storedFile()
        expect(file.v).toBe(2)
        expect(file.grants.ws1[WS].write_file).toEqual({ at: 7, cap: 'workspace-write', exp: null })
        expect(file.grants.ws1[WS].delete_file).toEqual({ at: 8, cap: 'workspace-delete', exp: null })
        expect(file.grants.ws1[WS].new_tool).toEqual({ at: 9, cap: 'unknown', exp: null })
    })

    test('(G) a v1 file whose entry is not an object stays unreadable: bytes kept, held in memory, one notice', async () => {
        const original = encode({ v: 1, grants: { ws1: { write_file: 'x' } } })
        store.files.set(KEY, original.slice())
        const a = await page()

        expect(await a.addToolGrant('ws1', WS, 'write_file')).toBe(true)
        expect(store.files.get(KEY)).toEqual(original)
        expect(h.notices).toHaveLength(1)
    })
})

describe('what addToolGrant refuses (C4)', () => {
    test.each([
        ['a third-party http url', 'https://mcp.example.invalid/x', 'any_tool'],
        ['a stdio url', 'stdio:{"command":"x"}', 'any_tool'],
        ['an internal url with no class table', 'internal:nonexistent', 'write_file'],
        ['an internal url without a bound class table (folder)', 'internal:folder', 'folder_write'],
        ['an internal tool whose class never allows always', 'internal:fs', 'fs_write_file'],
        ['an unlisted tool of a known client', WS, 'new_tool'],
        ['a read tool', WS, 'read_file'],
    ])('(N) %s: false and nothing written', async (_label, url, tool) => {
        const a = await page()

        expect(await a.addToolGrant('ws1', url, tool)).toBe(false)

        expect(store.writes).toEqual([])
        expect(h.notices).toEqual([])
    })

    test('(N) an empty url is refused', async () => {
        const a = await page()
        expect(await a.addToolGrant('ws1', '', 'write_file')).toBe(false)
        expect(store.writes).toEqual([])
    })

    test('(N) an allowed grant is stamped with the base class and no expiry', async () => {
        const a = await page()
        expect(await a.addToolGrant('ws1', WS, 'delete_file')).toBe(true)
        expect(storedFile().grants.ws1[WS].delete_file).toMatchObject({ cap: 'workspace-delete', exp: null })
    })
})

const HASH_A = 'a'.repeat(64)
const HASH_B = 'b'.repeat(64)
const HTTP_A = `wsmcp:http/srv-1/${HASH_A}`
const HTTP_B = `wsmcp:http/srv-1/${HASH_B}`
const STDIO_A = `wsmcp:stdio/srv-2/${HASH_A}`

describe('grants for workspace servers (T44, T45, T81)', () => {
    test.each([
        ['a module http url', 'https://mcp.example.invalid/x'],
        ['a module stdio url', 'stdio:{"command":"x"}'],
        ['a plugin url', 'plugin:thing'],
        ['a wsmcp url with a short hash', 'wsmcp:http/srv-1/short'],
        ['a wsmcp url of an unknown kind', `wsmcp:sse/srv-1/${HASH_A}`],
        ['a wsmcp url with an extra segment', `wsmcp:http/srv-1/${HASH_A}/x`],
    ])('(T44 G) addToolGrant refuses %s and writes nothing', async (_label, url) => {
        const a = await page()

        expect(await a.addToolGrant('ws1', url, 'echo')).toBe(false)

        expect(store.writes).toEqual([])
    })

    test('(T44 RR) addToolGrant accepts a well-formed wsmcp url of each kind, stamped with the server class, and the built-in client still', async () => {
        const a = await page()

        expect(await a.addToolGrant('ws1', HTTP_A, 'echo')).toBe(true)
        expect(await a.addToolGrant('ws1', STDIO_A, 'echo')).toBe(true)
        expect(await a.addToolGrant('ws1', WS, 'write_file')).toBe(true)

        const stored = storedFile().grants.ws1
        expect(stored[HTTP_A].echo).toMatchObject({ cap: 'network-mcp', exp: null })
        expect(stored[STDIO_A].echo).toMatchObject({ cap: 'stdio-call', exp: null })
        expect(await a.hasToolGrant('ws1', HTTP_A, 'echo', 'network-mcp')).toBe(true)
        expect(await a.hasToolGrant('ws1', STDIO_A, 'echo', 'stdio-call')).toBe(true)
    })

    test('(T44) mayHoldAlwaysGrant is true only for a built-in client with a table and a well-formed wsmcp url', async () => {
        const a = await page()

        expect(a.mayHoldAlwaysGrant(WS)).toBe(true)
        expect(a.mayHoldAlwaysGrant(HTTP_A)).toBe(true)
        expect(a.mayHoldAlwaysGrant(STDIO_A)).toBe(true)
        for (const url of ['https://mcp.example.invalid/x', 'stdio:{"command":"x"}', 'plugin:thing', 'wsmcp:http/srv-1/short', '', 'internal:nonexistent']) {
            expect(a.mayHoldAlwaysGrant(url), url).toBe(false)
        }
    })

    test('(T45 G) rows hand-encoded in the stored v2 shape stay stale for a module http, a module stdio and a plugin url, even with a server class', async () => {
        // The stored shape the v2 encoder writes; a build that allowed "always" for these classes could have left such rows.
        putV2({ ws1: {
            'https://mcp.example.invalid/x': { echo: { at: 1, cap: 'network-mcp', exp: null } },
            'stdio:{"command":"x"}': { echo: { at: 1, cap: 'stdio-call', exp: null } },
            'plugin:thing': { echo: { at: 1, cap: 'network-mcp', exp: null } },
        } })
        const a = await page()

        const rows = await a.listToolGrants()

        expect(rows.map(row => row.status)).toEqual(['stale', 'stale', 'stale'])
        expect(await a.hasToolGrant('ws1', 'https://mcp.example.invalid/x', 'echo', 'network-mcp')).toBe(false)
        expect(await a.lookupToolGrant('ws1', 'plugin:thing', 'echo', 'network-mcp')).toBe('stale')
    })

    test('(T45 N) a wsmcp row of the matching class is active; one stamped with the other server class is stale', async () => {
        putV2({ ws1: {
            [HTTP_A]: { echo: { at: 1, cap: 'network-mcp', exp: null } },
            [STDIO_A]: { echo: { at: 1, cap: 'network-mcp', exp: null } },
        } })
        const a = await page()

        const rows = await a.listToolGrants()

        expect(rows.find(row => row.url === HTTP_A)?.status).toBe('active')
        expect(rows.find(row => row.url === STDIO_A)?.status).toBe('stale')
    })

    test('(T81 G) a stale row of an old definition survives listing, a lookup, a grant under the new definition and a grant on another url; only revokeToolGrant removes it', async () => {
        const a = await page()
        expect(await a.addToolGrant('ws1', HTTP_A, 'echo')).toBe(true)
        const before = JSON.stringify(storedFile().grants.ws1[HTTP_A])

        await a.listToolGrants()
        expect(await a.lookupToolGrant('ws1', HTTP_B, 'echo', 'network-mcp')).toBe('none')
        expect(await a.addToolGrant('ws1', HTTP_B, 'echo')).toBe(true)

        const stored = storedFile().grants.ws1
        expect(JSON.stringify(stored[HTTP_A])).toBe(before)
        expect(stored[HTTP_B].echo).toBeDefined()
        expect(await a.revokeToolGrant('ws1', HTTP_A, 'echo')).toBe(true)
        expect(storedFile().grants.ws1[HTTP_A]).toBeUndefined()
        expect(storedFile().grants.ws1[HTTP_B].echo).toBeDefined()
    })
})

describe('revoke all', () => {
    test('(N) loaded mode writes an empty v2 file and nothing matches or lists afterwards', async () => {
        putV2({ ws1: { [WS]: { write_file: ACTIVE, edit_file: { at: 1, cap: 'zzz', exp: null } } }, ws2: { [WS]: { write_file: ACTIVE } } })
        const a = await page()

        expect(await a.revokeAllToolGrants()).toBe(true)

        expect(storedFile()).toEqual({ v: 2, grants: {} })
        expect(await a.hasToolGrant('ws1', WS, 'write_file', 'workspace-write')).toBe(false)
        expect(await a.listToolGrants()).toEqual([])
    })

    test('(N) with unreadable bytes it empties the in-memory hold only and keeps the bytes', async () => {
        const original = new TextEncoder().encode('{"v":3,"grants":{}}')
        store.files.set(KEY, original.slice())
        const a = await page()
        await a.addToolGrant('ws1', WS, 'write_file')

        expect(await a.revokeAllToolGrants()).toBe(true)

        expect(await a.hasToolGrant('ws1', WS, 'write_file', 'workspace-write')).toBe(false)
        expect(store.files.get(KEY)).toEqual(original)
        expect(store.writes).toEqual([])
    })

    test('(N) a failing write answers false and keeps the grants', async () => {
        putV2({ ws1: { [WS]: { write_file: ACTIVE } } })
        const a = await page()
        store.failWrite = () => new Error('disk full')

        expect(await a.revokeAllToolGrants()).toBe(false)

        store.failWrite = null
        expect(await a.hasToolGrant('ws1', WS, 'write_file', 'workspace-write')).toBe(true)
    })

    test('(N) while a restore holds the seal it is refused', async () => {
        const a = await page()
        await a.clearToolGrantsForRestore()
        expect(await a.revokeAllToolGrants()).toBe(false)
    })
})

describe('v2 reader shape (C2)', () => {
    test.each([
        ['grants is not an object', { v: 2, grants: [] }],
        ['a workspace map is not an object', { v: 2, grants: { ws1: [] } }],
        ['a url map is not an object', { v: 2, grants: { ws1: { [WS]: 'x' } } }],
    ])('(G) %s: the whole file is unreadable and its bytes are kept', async (_label, file) => {
        const original = encode(file)
        store.files.set(KEY, original.slice())
        const a = await page()

        expect(await a.addToolGrant('ws1', WS, 'write_file')).toBe(true)

        expect(store.files.get(KEY)).toEqual(original)
        expect(store.writes).toEqual([])
        expect(h.notices).toHaveLength(1)
    })
})
