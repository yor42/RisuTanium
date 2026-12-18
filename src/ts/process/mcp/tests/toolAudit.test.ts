/**
 * The tool approval log's entry builder, redaction, ring and notice rules (MC-7194, TS-7, TS-7b, TS-7c).
 * REAL: the module, the key rules and the language table. MOCKED: the page's byte store (in memory) and the alert queue.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { language } from 'src/lang'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    notices: [] as string[],
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: (text: string) => { h.notices.push(text) } }))

import {
    AUDIT_ENTRY_KEYS, AUDIT_ENTRY_MAX_BYTES, AUDIT_GRANT_KEYS, AUDIT_MAX_AGE_MS, AUDIT_MAX_ENTRIES, TOOL_AUDIT_KEY, appendAudit, auditClearAllowed, auditServer,
    auditSpawnDecision, auditWritable, buildAuditEntry, clearAudit, flushAudit, listAudit, mergeAuditEntries, resetToolAuditForTests,
    type AuditEntry,
} from '../toolAudit'
import { newToolLoop } from '../../request/toolLoop'
import { FOLDER_RIGHTS } from '../folder/folderRights'

const WS = 'internal:workspace'
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
let store: MemoryByteStore

function fileText(): string {
    return text(store.files.get(TOOL_AUDIT_KEY)!)
}

function fileEntries(): AuditEntry[] {
    return (JSON.parse(fileText()) as { entries: AuditEntry[] }).entries
}

beforeEach(() => {
    vi.useRealTimers()
    store = createMemoryByteStore()
    h.store = store
    h.notices.length = 0
    resetToolAuditForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('auditServer (never the raw URL)', () => {
    test.each([
        ['internal:workspace', 'internal:workspace'],
        ['internal:folder', 'internal:folder'],
        ['internal:risuai', 'internal:risuai'],
        ['internal:script', 'internal:script'],
        ['internal:something-new', 'internal:unknown'],
        ['https://u:CANARY@host.example:8443/path?k=CANARY#CANARY', 'https://host.example:8443'],
        ['http://host.example/mcp', 'http://host.example'],
        ['https://', 'invalid'],
        ['ftp://host.example', 'invalid'],
        ['plugin:', 'invalid'],
        ['plugin:my-plugin', 'plugin:my-plugin'],
        ['stdio:not json', 'invalid'],
        ['stdio:{"url":7}', 'invalid'],
        ['stdio:{"command":5,"args":[]}', 'invalid'],
    ])('%s', async (url, expected) => {
        expect(await auditServer(url)).toBe(expected)
    })

    test('T23 a workspace server is its kind, id and definition hash; a malformed URL is invalid', async () => {
        const hash = 'b'.repeat(64)
        const id = '0b6f2a9e-1c3d-4e5f-8a7b-9c0d1e2f3a4b'
        expect(await auditServer(`wsmcp:http/${id}/${hash}`)).toBe(`wsmcp:http/${id}/${hash}`)
        expect(await auditServer(`wsmcp:stdio/${id}/${hash}`)).toBe(`wsmcp:stdio/${id}/${hash}`)
        for(const bad of [`wsmcp:http/${id}`, `wsmcp:http/${id}/short`, `wsmcp:http/a\u202eb/${hash}`, `wsmcp:http/CANARY:pw@h/${hash}`, 'wsmcp:']) {
            expect(await auditServer(bad)).toBe('invalid')
        }
    })

    test('a stdio spawn is its spec hash, an inner url is the hash of its text, neither carries a secret', async () => {
        const spawn = await auditServer('stdio:{"command":"node","args":["CANARY-ARG"],"env":{"K":"CANARY-ENV"}}')
        expect(spawn).toMatch(/^stdio:[0-9a-f]{64}$/)
        const inner = await auditServer('stdio:{"url":"https://u:CANARY@h/?k=CANARY"}')
        expect(inner).toMatch(/^stdio-url:[0-9a-f]{64}$/)
        expect(await auditServer('stdio:{"url":"https://u:CANARY@h/?k=CANARY"}')).toBe(inner)
        expect(spawn + inner).not.toContain('CANARY')
    })

    test('a plugin id is escaped and cut to 64 code points', async () => {
        const id = `${'p'.repeat(70)}CANARY`
        expect(await auditServer(`plugin:${id}`)).toBe(`plugin:${'p'.repeat(64)}`)
        expect(await auditServer('plugin:a‮b')).toBe('plugin:a\\u202eb')
    })
})

describe('TS-7: nothing outside the whitelist reaches the file', () => {
    const CANARY = 'CANARY-SECRET'

    async function written(inputs: Array<Parameters<typeof appendAudit>[0]>): Promise<string> {
        for (const input of inputs) {
            appendAudit(input)
        }
        await flushAudit()
        return fileText()
    }

    test('size n reads the argument each write tool really carries and no other', () => {
        const FOLDER = 'internal:folder'
        const FS = 'internal:fs'
        const size = (tool: string, url: string, args: Record<string, unknown>) => buildAuditEntry({ dec: 'once', src: 'dialog', tool, url, args }, url).n
        expect(size('write_file', WS, { path: 'a.md', text: 'hé' })).toBe(3)
        expect(size('write_file', WS, { path: 'a.md', text: '' })).toBe(0)
        expect(size('write_file', WS, { path: 'a.md', content: 'abc' })).toBeNull()
        expect(size('write_file', WS, { path: 'a.md', text: 5 })).toBeNull()
        expect(size('fs_write_file', FS, { path: 'a.md', content: 'abcd' })).toBe(4)
        expect(size('fs_write_file', FS, { path: 'a.md', text: 'abcd' })).toBeNull()
        expect(size('folder_write', FOLDER, { path: 'a.md', text: 'abc' })).toBe(3)
        expect(size('folder_write', FOLDER, { path: 'a.md', content: 'abc' })).toBeNull()
        expect(size('write_file', FOLDER, { path: 'a.md', text: 'abc' })).toBeNull()
        expect(size('folder_edit', FOLDER, { path: 'a.md', old_text: 'a', new_text: 'bcd' })).toBeNull()
        expect(size('edit_file', WS, { path: 'a.md', old_text: 'a', new_text: 'bcd' })).toBeNull()
        expect(size('write_file', 'https://srv.example/mcp', { path: 'a.md', text: 'abc' })).toBeNull()
    })

    test('arguments, edit text, written content, third-party args and stdio secrets never appear', async () => {
        const toolLoop = newToolLoop(null)
        const bytes = await written([
            { dec: 'once', src: 'dialog', cap: 'workspace-write', tool: 'write_file', url: WS, toolLoop, args: { path: 'notes/a.md', text: CANARY, other: CANARY } },
            { dec: 'once', src: 'dialog', cap: 'workspace-write', tool: 'edit_file', url: WS, toolLoop, args: { path: 'notes/a.md', old_text: CANARY, new_text: CANARY } },
            { dec: 'once', src: 'dialog', cap: 'network-mcp', tool: 'search', url: 'https://u:CANARY-SECRET@host.example/p?k=CANARY-SECRET', args: { q: CANARY, key: CANARY } },
            { dec: 'once', src: 'dialog', cap: 'stdio-call', tool: 'run', url: `stdio:{"command":"node","args":["${CANARY}"],"env":{"K":"${CANARY}"}}`, args: { a: CANARY } },
            { dec: 'once', src: 'dialog', cap: 'stdio-call', tool: 'run', url: `stdio:{"url":"https://u:${CANARY}@h/?k=${CANARY}"}`, args: { a: CANARY } },
            { dec: 'once', src: 'dialog', cap: 'workspace-write', tool: 'write_file', url: WS, args: { path: `../${CANARY}`, text: CANARY } },
            { dec: 'refused', src: null, why: 'unadvertised', cap: 'unknown', tool: `${'t'.repeat(64)}${CANARY}`, url: WS, args: {} },
        ])

        expect(bytes).not.toContain(CANARY)
        const entries = fileEntries()
        expect(entries).toHaveLength(7)
        for (const entry of entries) {
            expect(Object.keys(entry).every((key) => AUDIT_ENTRY_KEYS.includes(key))).toBe(true)
            expect(new TextEncoder().encode(JSON.stringify(entry)).length).toBeLessThanOrEqual(AUDIT_ENTRY_MAX_BYTES)
        }
        const byTool = (tool: string, index = 0) => entries.filter((entry) => entry.tool === tool)[index]
        expect(byTool('write_file', 0).tgt).toBe('notes/a.md')
        expect(byTool('write_file', 0).n).toBe(new TextEncoder().encode(CANARY).length)
        expect(byTool('write_file', 1).tgt).toBe('<invalid path>')
        expect(byTool('edit_file').n).toBeNull()
        expect(byTool('search').srv).toBe('https://host.example')
        expect(byTool('search').tgt).toBeNull()
        expect(entries.filter((entry) => entry.tool === 'run').map((entry) => entry.tgt)).toEqual([null, null])
        expect(entries.find((entry) => entry.dec === 'refused')!.tool).toBe('t'.repeat(64))
    })

    test('a canary inside a valid path is present by design', async () => {
        const bytes = await written([{ dec: 'once', src: 'dialog', cap: 'workspace-write', tool: 'write_file', url: WS, args: { path: `notes/${CANARY}.md` } }])
        expect(bytes).toContain(`notes/${CANARY}.md`)
    })

    test('a move shows from -> to, an omitted optional path is no target and a long target keeps both ends', async () => {
        const long = `${'d/'.repeat(20)}${'x'.repeat(200)}END.md`
        const longEntry = buildAuditEntry({ dec: 'once', src: 'dialog', tool: 'read_file', url: WS, args: { path: long } }, WS)
        expect(Array.from(longEntry.tgt!).length).toBeLessThanOrEqual(120)
        expect(longEntry.tgt).toContain('...')
        expect(longEntry.tgt!.endsWith('END.md')).toBe(true)
        expect(buildAuditEntry({ dec: 'once', src: 'dialog', tool: 'move_file', url: WS, args: { from: 'a.md', to: './b.md' } }, WS).tgt).toBe('a.md -> b.md')
        expect(buildAuditEntry({ dec: 'refused', src: null, tool: 'list_files', url: WS, args: {} }, WS).tgt).toBeNull()
        expect(buildAuditEntry({ dec: 'refused', src: null, tool: 'delete_file', url: WS, args: {} }, WS).tgt).toBe('<invalid path>')
    })

    test('a folder_write entry carries only whitelisted keys and never the written text', () => {
        const entry = buildAuditEntry({ dec: 'once', src: 'dialog', tool: 'folder_write', url: 'internal:folder', args: { path: 'a.txt', text: CANARY } }, 'internal:folder')
        expect(Object.keys(entry).every((key) => AUDIT_ENTRY_KEYS.includes(key))).toBe(true)
        expect(JSON.stringify(entry)).not.toContain(CANARY)
        expect(entry.tgt).toBe('a.txt')
    })

    test('a bidi control in a tool name is escaped and counted before the cut', () => {
        const entry = buildAuditEntry({ dec: 'refused', src: null, tool: `a‮b`, url: WS }, WS)
        expect(entry.tool).toBe('a\\u202eb')
    })

    test('an oversized entry is clipped target first, then tool, then server, to 512 bytes', () => {
        const entry = buildAuditEntry({
            dec: 'once', src: 'dialog', cap: 'workspace-write', tool: 'z'.repeat(64), url: WS,
            args: { path: Array.from({ length: 30 }, () => 'q'.repeat(30)).join('/') },
        }, 'https://' + 'h'.repeat(300))
        expect(new TextEncoder().encode(JSON.stringify(entry)).length).toBeLessThanOrEqual(AUDIT_ENTRY_MAX_BYTES)
    })

    test('run and conversation come from the run state; without one they are null and the mode is rp', () => {
        const toolLoop = newToolLoop(null)
        toolLoop.conversation = { key: 'utility:c1', mode: 'utility' }
        toolLoop.workspace = { id: 'w1' }
        const a = buildAuditEntry({ dec: 'once', src: 'dialog', tool: 'write_file', url: WS, toolLoop }, WS)
        const b = buildAuditEntry({ dec: 'once', src: 'dialog', tool: 'write_file', url: WS, toolLoop }, WS)
        expect(a).toMatchObject({ conv: 'utility:c1', mode: 'utility', ws: 'w1' })
        expect(a.run).toMatch(/^[0-9a-f]{6}$/)
        expect(b.run).toBe(a.run)
        expect(b.seq).toBe(a.seq + 1)
        expect(buildAuditEntry({ dec: 'refused', src: null, why: 'no-server' }, null)).toMatchObject({ run: null, conv: null, mode: 'rp', srv: null, cap: null, src: null })
    })

    test('the spawn decision names the server by its spec hash and carries no spec text', async () => {
        auditSpawnDecision({ url: `stdio:{"command":"node","args":["${CANARY}"]}`, dec: 'always', ws: null })
        await flushAudit()
        const [entry] = fileEntries()
        expect(entry).toMatchObject({ dec: 'always', src: 'dialog', cap: 'stdio-call' })
        expect(entry.srv).toMatch(/^stdio:[0-9a-f]{64}$/)
        expect(fileText()).not.toContain(CANARY)
    })
})

describe('TS-7b: ring, age, unreadable bytes and the chain', () => {
    const base = (i: number, t: number) => ({ t, seq: i, launch: 'aaaaaaaa', dec: 'once', src: 'dialog' })

    test('the ring keeps the newest 1000 entries and drops entries older than 90 days', () => {
        const now = 10_000_000_000_000
        const stored = [
            { ...base(0, now - AUDIT_MAX_AGE_MS - 1) },
            ...Array.from({ length: AUDIT_MAX_ENTRIES + 5 }, (_, i) => base(i + 1, now - 1000 + i)),
        ]
        const merged = mergeAuditEntries(stored, [], now) as Array<{ seq: number }>
        expect(merged).toHaveLength(AUDIT_MAX_ENTRIES)
        expect(merged[0].seq).toBe(6)
        expect(merged.some((entry) => entry.seq === 0)).toBe(false)
    })

    test('an entry older than 90 days is dropped even when the ring has room, and one at the limit is kept', () => {
        const now = 10_000_000_000_000
        const merged = mergeAuditEntries([base(1, now - AUDIT_MAX_AGE_MS - 1), base(2, now - AUDIT_MAX_AGE_MS), base(3, now)], [], now) as Array<{ seq: number }>
        expect(merged.map((entry) => entry.seq)).toEqual([2, 3])
    })

    test('an element without a readable time is kept as parsed and is the first the ring drops', () => {
        const now = 10_000_000_000_000
        const odd = { launch: 7, extra: 'kept' }
        const merged = mergeAuditEntries([odd, ...Array.from({ length: AUDIT_MAX_ENTRIES }, (_, i) => base(i, now))], [], now)
        expect(merged).toHaveLength(AUDIT_MAX_ENTRIES)
        expect(merged).not.toContain(odd)
        expect(mergeAuditEntries([odd], [], now)).toEqual([odd])
    })

    test('(G) a stored hook refusal with its extra key survives a merge, a flush and a listing as parsed', async () => {
        const stored = {
            t: Date.now(), seq: 1, launch: 'aaaaaaaa', run: null, conv: null, mode: 'utility', ws: 'ws1', cap: 'workspace-write',
            tool: 'write_file', srv: WS, dec: 'refused', src: null, why: 'hook', tgt: null, n: null, hook: 'before-tool-call:abcd1234',
        }
        expect(mergeAuditEntries([stored], [], Date.now())).toEqual([stored])

        store.files.set(TOOL_AUDIT_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, entries: [stored] })))
        appendAudit({ dec: 'once', src: 'dialog', tool: 'a', url: WS })
        await flushAudit()

        expect(fileEntries().find((entry) => entry.launch === 'aaaaaaaa')).toEqual(stored)
        expect((await listAudit()).find((entry) => entry.launch === 'aaaaaaaa')).toEqual(stored)
    })

    test('a flush merges de-duplicated by launch and seq', async () => {
        appendAudit({ dec: 'once', src: 'dialog', tool: 'a', url: WS })
        await flushAudit()
        const once = fileText()
        await flushAudit()
        expect(fileText()).toBe(once)
        expect(fileEntries()).toHaveLength(1)
    })

    test.each([
        ['unparsable bytes', new TextEncoder().encode('{not json')],
        ['a newer version', new TextEncoder().encode('{"v":2,"entries":[{"x":1}]}')],
        ['entries that are not a list', new TextEncoder().encode('{"v":1,"entries":{}}')],
    ])('%s are kept byte for byte by appends and by a refused Clear log', async (_label, bytes) => {
        store.files.set(TOOL_AUDIT_KEY, bytes.slice())
        appendAudit({ dec: 'once', src: 'dialog', tool: 'a', url: WS })
        await flushAudit()
        expect(await clearAudit()).toBe(false)
        expect(await auditClearAllowed()).toBe(false)
        expect([...store.files.get(TOOL_AUDIT_KEY)!]).toEqual([...bytes])
        // The entry of this launch stays listed in memory.
        expect((await listAudit()).map((entry) => entry.tool)).toEqual(['a'])
        expect(auditWritable()).toBe(false)
    })

    test('Clear log empties a readable log and drops this launch pending entries', async () => {
        appendAudit({ dec: 'once', src: 'dialog', tool: 'a', url: WS })
        await flushAudit()
        expect(await clearAudit()).toBe(true)
        expect(fileEntries()).toEqual([])
        expect(await listAudit()).toEqual([])
    })

    test('flushes run in order on the chain: a clear queued after a flush leaves the file empty', async () => {
        appendAudit({ dec: 'once', src: 'dialog', tool: 'a', url: WS })
        const flushed = flushAudit()
        const cleared = clearAudit()
        await Promise.all([flushed, cleared])
        expect(fileEntries()).toEqual([])
    })

    test('ordinary entries are debounced to one flush a second', async () => {
        vi.useFakeTimers()
        const write = vi.spyOn(store, 'write')
        appendAudit({ dec: 'once', src: 'dialog', tool: 'a', url: WS })
        appendAudit({ dec: 'once', src: 'dialog', tool: 'b', url: WS })
        await vi.advanceTimersByTimeAsync(500)
        expect(write).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(600)
        expect(write).toHaveBeenCalledTimes(1)
        expect(fileEntries().map((entry) => entry.tool)).toEqual(['a', 'b'])
    })
})

describe('TS-7c: an unwritable log', () => {
    test('one plain notice per launch across several failures, and the entries stay listed', async () => {
        vi.spyOn(store, 'write').mockRejectedValue(new Error('disk full'))
        for (const tool of ['a', 'b', 'c']) {
            appendAudit({ dec: 'once', src: 'dialog', tool, url: WS })
            await flushAudit()
        }
        expect(h.notices).toEqual([language.alerts.toolAuditUnwritable])
        expect(auditWritable()).toBe(false)
        expect((await listAudit()).map((entry) => entry.tool).sort()).toEqual(['a', 'b', 'c'])
    })

    test('a success clears the failed-flush flag', async () => {
        const write = vi.spyOn(store, 'write').mockRejectedValueOnce(new Error('disk full'))
        appendAudit({ dec: 'once', src: 'dialog', tool: 'a', url: WS })
        await flushAudit()
        expect(auditWritable()).toBe(false)
        await flushAudit()
        expect(write).toHaveBeenCalledTimes(2)
        expect(auditWritable()).toBe(true)
        expect(fileEntries()).toHaveLength(1)
    })
})

describe('H2a: the hook key of an entry', () => {
    const HOOK = 'before-tool-call:abcd1234'

    test('(b) a hook decision carries the key last and an entry without one has none', () => {
        const toolLoop = newToolLoop(null)
        toolLoop.workspace = { id: 'ws1' }
        const hooked = buildAuditEntry({ dec: 'refused', src: null, why: 'hook', cap: 'workspace-write', tool: 'write_file', url: WS, toolLoop, ws: 'ws1', hook: HOOK }, WS)
        expect(Object.keys(hooked)).toEqual(AUDIT_ENTRY_KEYS.filter((key) => !AUDIT_GRANT_KEYS.includes(key)))
        expect(hooked.hook).toBe(HOOK)
        expect(hooked.ws).toBe('ws1')
        const plain = buildAuditEntry({ dec: 'refused', src: null, why: 'deny-list', cap: 'workspace-write', tool: 'write_file', url: WS, toolLoop }, WS)
        expect(Object.keys(plain)).toEqual(AUDIT_ENTRY_KEYS.filter((key) => key !== 'hook' && !AUDIT_GRANT_KEYS.includes(key)))
        expect('hook' in plain).toBe(false)
        expect(buildAuditEntry({ dec: 'refused', src: null, why: 'hook', tool: 'x', url: WS, hook: 5 as unknown as string }, WS)).not.toHaveProperty('hook')
    })

    test('(b2) the key counts toward the 512 byte limit because it is set before the shrink loop', () => {
        const toolLoop = newToolLoop(null)
        toolLoop.conversation = { key: 'utility:c1', mode: 'utility' }
        toolLoop.workspace = { id: 'w'.repeat(40) }
        const srv = 'https://' + 'h'.repeat(120)
        const bytes = (entry: AuditEntry) => new TextEncoder().encode(JSON.stringify(entry)).length
        const build = (length: number, hook?: string) => buildAuditEntry({
            dec: 'refused', src: null, why: 'hook', cap: 'workspace-write', tool: 'write_file', url: WS, toolLoop,
            args: { path: 'q'.repeat(length) }, ...(hook === undefined ? {} : { hook }),
        }, srv)
        let length = 1
        while (length < 120 && bytes(build(length)) < 490) {
            length++
        }
        const without = build(length)
        expect(bytes(without)).toBeGreaterThanOrEqual(490)
        expect(bytes(without)).toBeLessThanOrEqual(505)
        expect(without.tgt).toBe('q'.repeat(length))
        expect(without.tool).toBe('write_file')
        expect(without.srv).toBe(srv)
        const withHook = build(length, HOOK)
        expect(bytes(withHook)).toBeLessThanOrEqual(AUDIT_ENTRY_MAX_BYTES)
        expect(withHook.hook).toBe(HOOK)
        expect(Object.keys(withHook).pop()).toBe('hook')
    })
})

describe('H2b S15 (G): an entry built without mode or conv keeps the run-state defaults', () => {
    test('conv and mode come from the loop, and without a loop they are null and rp', () => {
        const toolLoop = newToolLoop(null)
        toolLoop.conversation = { key: 'utility:c1', mode: 'utility' }
        expect(buildAuditEntry({ dec: 'once', src: 'dialog', tool: 'write_file', url: WS, toolLoop }, WS)).toMatchObject({ conv: 'utility:c1', mode: 'utility' })
        expect(buildAuditEntry({ dec: 'refused', src: null, why: 'hook', tool: 'write_file', url: WS, hook: 'before-tool-call:abcd1234' }, WS)).toMatchObject({ conv: null, mode: 'rp' })
    })
})

describe('D1-3a: the folder grant fields of an entry', () => {
    const GR = 'a1'.repeat(16)
    const UUID = '123e4567-e89b-42d3-a456-426614174000'
    const ASSISTANT = { kind: 'assistant', id: UUID } as const
    const grantInput = (extra: Partial<Parameters<typeof buildAuditEntry>[0]> = {}) => ({
        dec: 'grant', src: 'settings', tool: null, url: null,
        folderGrant: { subject: ASSISTANT, grant: GR, rights: ['read', 'modify'], duration: 'session' },
        ...extra,
    }) as Parameters<typeof buildAuditEntry>[0]
    const bytes = (entry: AuditEntry) => new TextEncoder().encode(JSON.stringify(entry)).length

    test('A1 grant_audit_entries_carry_no_path_or_label', () => {
        const toolLoop = newToolLoop(null)
        toolLoop.folder = { workspaceId: 'ws1', canon: 'C:\\SECRETPATH\\root' }
        toolLoop.grants = { run: 'r1', entries: [{ alias: 'ALIASCANARY', grant: GR, handle: 'HANDLECANARY', rights: ['read'], rootKey: 'ROOTKEYCANARY', sub: ASSISTANT, duration: 'session' }] }
        const folderGrant = { subject: ASSISTANT, grant: GR, rights: ['read'], duration: 'session', canon: 'C:\\SECRETPATH', label: 'LABELCANARY', alias: 'ALIASCANARY', handle: 'HANDLECANARY' }
        const entry = buildAuditEntry(grantInput({ toolLoop, folderGrant }), null)
        const text = JSON.stringify(entry)
        for (const canary of ['SECRETPATH', 'LABELCANARY', 'ALIASCANARY', 'HANDLECANARY', 'ROOTKEYCANARY']) {
            expect(text, canary).not.toContain(canary)
        }
    })

    test('A2 audit_entry_keys_whitelist', () => {
        const entry = buildAuditEntry(grantInput(), null)
        expect(Object.keys(entry)).toEqual(AUDIT_ENTRY_KEYS.filter((key) => key !== 'hook'))
        const hooked = buildAuditEntry(grantInput({ hook: 'before-tool-call:abcd1234' }), null)
        expect(Object.keys(hooked)).toEqual([...AUDIT_ENTRY_KEYS])
        const plain = buildAuditEntry({ dec: 'once', src: 'dialog', tool: 'a', url: WS }, WS)
        for (const key of AUDIT_GRANT_KEYS) {
            expect(key in plain, key).toBe(false)
        }
        expect(entry).toMatchObject({ sub: 'a:' + UUID, gr: GR, rt: 'read,modify', dur: 'session', dec: 'grant' })
    })

    test('A3 grant_entry_ws_is_null_with_a_folder_on_the_loop_and_an_explicit_ws', () => {
        const toolLoop = newToolLoop(null)
        toolLoop.folder = { workspaceId: 'ws1', canon: 'C:\\x' }
        expect(buildAuditEntry(grantInput({ toolLoop, url: 'internal:folder' }), null).ws).toBeNull()
        expect(buildAuditEntry(grantInput({ ws: 'ws9' }), null).ws).toBeNull()
        expect(buildAuditEntry({ dec: 'once', src: 'dialog', url: 'internal:folder', toolLoop }, null).ws).toBe('ws1')
    })

    test('A4 grant_entry_fits_512_and_keeps_its_grant_fields', () => {
        const wide = 'c'.repeat(64)
        const input = (id: string, hook?: string) => grantInput({
            conv: wide, why: 'audit-unwritable', cap: 'instruction-write', dec: 'narrow',
            folderGrant: { subject: { kind: 'assistant', id }, grant: GR, rights: [...FOLDER_RIGHTS], duration: 'remembered' },
            ...(hook === undefined ? {} : { hook }),
        })
        const long = 'x'.repeat(64)
        const HOOKN = 40
        for (const hook of [undefined, 'é'.repeat(HOOKN)]) {
            const entry = buildAuditEntry(input(long, hook), 'https://' + 'h'.repeat(120))
            expect(bytes(entry), String(hook)).toBeLessThanOrEqual(AUDIT_ENTRY_MAX_BYTES)
            expect(typeof entry.sub).toBe('string')
            expect(entry.sub!.startsWith('a:')).toBe(true)
            expect(Array.from(entry.sub!).length).toBeGreaterThanOrEqual(8)
            expect(entry).toMatchObject({ gr: GR, rt: FOLDER_RIGHTS.join(','), dur: 'remembered' })
        }
        const clipped = buildAuditEntry(input(long, 'é'.repeat(HOOKN)), 'https://' + 'h'.repeat(120))
        expect(Array.from(clipped.sub!).length).toBeLessThan(66)
        const uuid = buildAuditEntry(input(UUID), null)
        expect(uuid.sub).toBe('a:' + UUID)
    })

    test('A5 grant_fields_are_validated', () => {
        const build = (folderGrant: NonNullable<Parameters<typeof buildAuditEntry>[0]['folderGrant']>) => buildAuditEntry(grantInput({ folderGrant }), null)
        const ok = { subject: ASSISTANT, grant: GR, rights: ['read'], duration: 'once' }
        for (const bad of ['G'.repeat(32), 'a'.repeat(33), 'a'.repeat(31), '../x', null]) {
            expect(build({ ...ok, grant: bad }).gr, String(bad)).toBeNull()
        }
        expect(build({ ...ok, rights: ['delete', 'bogus', 'read', 'discover'] }).rt).toBe('discover,read,delete')
        expect(build({ ...ok, rights: ['bogus'] }).rt).toBeNull()
        expect(build({ ...ok, rights: [] }).rt).toBeNull()
        expect(build({ ...ok, rights: null }).rt).toBeNull()
        expect(build({ ...ok, duration: 'forever' }).dur).toBeNull()
        expect(build({ ...ok, duration: null }).dur).toBeNull()
        expect(build(ok).sub).toBe('a:' + UUID)
        expect(build({ ...ok, subject: { kind: 'utility-task', id: 'task_1-x' } }).sub).toBe('u:task_1-x')
        for (const id of ['a/b', 'a:b', 'a b', 'x'.repeat(65), '']) {
            expect(build({ ...ok, subject: { kind: 'assistant', id } }).sub, id).toBe('invalid')
        }
        expect(build({ ...ok, subject: { kind: 'other', id: 'x' } as unknown as typeof ASSISTANT }).sub).toBe('invalid')
    })

    test('A6 a_log_with_grant_entries_is_kept_and_listed (compatibility guard: passes before and after)', async () => {
        const grant = buildAuditEntry(grantInput(), null)
        const plain = buildAuditEntry({ dec: 'once', src: 'dialog', tool: 'a', url: WS }, WS)
        store.files.set(TOOL_AUDIT_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, entries: [grant] })))
        expect(mergeAuditEntries([JSON.parse(JSON.stringify(grant))], [plain], Date.now())[0]).toEqual(grant)
        appendAudit({ dec: 'once', src: 'dialog', tool: 'b', url: WS })
        await flushAudit()
        expect(fileEntries().find((entry) => entry.dec === 'grant')).toEqual(grant)
        expect((await listAudit()).find((entry) => entry.dec === 'grant')).toEqual(grant)
        expect(JSON.parse(fileText())).toHaveProperty('v', 1)
    })
})
