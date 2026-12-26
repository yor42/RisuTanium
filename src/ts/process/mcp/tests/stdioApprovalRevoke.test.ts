/**
 * The engine side of "Remembered programs": the snapshot of the stored rows and the single-row revoke of
 * `stdioApproval.ts`.
 *
 * Invariants pinned here: a revoke is one step on the approvals file's write chain, writes before it drops the row from
 * memory, drops only the target hash (and its owner only when live memory holds no other hash for it), never writes a
 * file this build cannot read, leaves session grants, declines and the restore seal alone, writes a valid v1 file even
 * for the last row, is safe for `__proto__` keys and is logged once per success and never otherwise.
 *
 * Rows come from the real producers (`admitStdio` and `admitWorkspaceStdio`, answered Remember). The byte store is the
 * in-memory test store; nothing here says anything about the native store. Every test is an acceptance test; none is a
 * regression reproducer, because the revoke API does not exist before this change.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { consentViewOf, type StdioSpec } from '../stdioSpec'

type Choice = 'remember' | 'session' | 'once' | 'decline'

const h = vi.hoisted(() => ({
    choice: 'remember' as 'remember' | 'session' | 'once' | 'decline',
    prompts: 0,
    store: null as ByteStore | null,
    revoked: [] as Array<{ url: string | null, ws: string | null }>,
}))

vi.mock('../../../alert', () => ({
    alertStdioConsent: vi.fn(async () => {
        h.prompts++
        return h.choice
    }),
    alertError: vi.fn(),
    waitUnreadNotice: vi.fn(async () => {}),
}))
vi.mock('../toolAudit', () => ({
    auditSpawnDecision: vi.fn(),
    auditSpawnRevoked: vi.fn((input: { url: string | null, ws: string | null }) => { h.revoked.push({ url: input.url, ws: input.ws }) }),
}))
vi.mock('src/ts/storage/store/appStore', () => ({
    getAppStore: async () => h.store,
}))
vi.mock('src/lang', () => ({
    language: {
        alerts: {
            mcpStdioConsent: (name: string) => `consent ${name}`,
            mcpStdioConsentCommand: (command: string) => `command ${command}`,
            mcpStdioConsentArgument: (index: number, argument: string) => `argument ${index} ${argument}`,
            mcpStdioConsentEnvironment: (name: string, value: string) => `environment ${name} ${value}`,
            mcpStdioConsentQuestion: 'question',
            mcpWorkspaceStdioConsent: (server: string, workspace: string) => `ws-consent ${server} ${workspace}`,
            mcpStdioConsentSecretEnvironment: (name: string) => `secret-environment ${name}`,
            mcpWorkspaceStdioConsentQuestion: 'ws-question',
            mcpStdioApprovalsUnreadable: (location: string) => `unreadable ${location}`,
        },
    },
}))

const KEY = 'consent/mcp-stdio-approvals.json'
const SPEC1: StdioSpec = { command: 'npx', args: ['-y', '@x/one'], env: {} }
const SPEC2: StdioSpec = { command: 'npx', args: ['-y', '@x/two'], env: {} }
const URL1 = 'stdio:{"command":"npx","args":["-y","@x/one"]}'
const URL2 = 'stdio:{"command":"npx","args":["-y","@x/two"]}'
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

type Page = { approval: typeof import('../stdioApproval'), spec: typeof import('../stdioSpec'), store: MemoryByteStore }

async function newPage(store: MemoryByteStore): Promise<Page> {
    vi.resetModules()
    h.store = store
    return { approval: await import('../stdioApproval'), spec: await import('../stdioSpec'), store }
}

const stored = (page: Page) => {
    const bytes = page.store.files.get(KEY)
    return bytes === undefined ? null : JSON.parse(text(bytes)) as { v: number, approvals: Record<string, Record<string, { at: number }>> }
}

const rawStored = (page: Page) => {
    const bytes = page.store.files.get(KEY)
    return bytes === undefined ? null : text(bytes)
}

/** Answers the module prompt with `choice` for `spec` owned by `moduleId`. */
async function admit(page: Page, moduleId: string, spec: StdioSpec, url: string, choice: Choice = 'remember') {
    h.choice = choice
    return await page.approval.admitStdio(spec, [{ moduleId, moduleName: moduleId }], url)
}

async function admitWs(page: Page, workspaceId: string, spawnHash: string, choice: Choice = 'remember') {
    h.choice = choice
    return await page.approval.admitWorkspaceStdio({
        workspaceId, workspaceName: workspaceId, entryId: 'srv', serverName: 'Server', url: 'wsmcp:stdio/srv/' + 'a'.repeat(64),
        consent: consentViewOf({ command: 'npx', args: [], plainEnv: [], secretEnv: [] }), spawnHash, signal: new AbortController().signal,
    })
}

/** A step behind everything already queued on the write chain: an absent row writes and logs nothing. */
async function barrier(page: Page) {
    await page.approval.revokeStdioApproval('no-such-owner', 'no-such-hash', { url: null })
}

/**
 * Holds the next `write` after its bytes are encoded: `started` resolves when it begins, `release()` lets it land.
 * Later writes pass straight through.
 */
function holdNextWrite(store: MemoryByteStore) {
    const original = store.write.bind(store)
    let release = () => {}
    let started = () => {}
    const startedPromise = new Promise<void>((resolve) => { started = resolve })
    const gate = new Promise<void>((resolve) => { release = resolve })
    let held = false
    store.write = async (key, bytes, condition) => {
        if (held) {
            return await original(key, bytes, condition)
        }
        held = true
        const encoded = bytes.slice()
        started()
        await gate
        return await original(key, encoded, condition)
    }
    return { started: startedPromise, release }
}

async function ticks(count = 10) {
    for (let i = 0; i < count; i++) {
        await Promise.resolve()
    }
}

async function isSettled(promise: Promise<unknown>): Promise<boolean> {
    let settled = false
    void promise.then(() => { settled = true }, () => { settled = true })
    await ticks()
    return settled
}

beforeEach(() => {
    h.choice = 'remember'
    h.prompts = 0
    h.revoked.length = 0
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('listStdioApprovals', () => {
    test('E1: the snapshot lists every stored row with its time; an absent file is loaded with no rows and no write', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        expect(await page.approval.listStdioApprovals()).toEqual({ mode: 'loaded', rows: [] })
        expect(store.writes).toEqual([])

        await admit(page, 'm1', SPEC1, URL1)
        await admit(page, 'm2', SPEC2, URL2)
        await barrier(page)
        const hash1 = await page.spec.stdioSpecHash(SPEC1)
        const hash2 = await page.spec.stdioSpecHash(SPEC2)
        const snapshot = await page.approval.listStdioApprovals()
        expect(snapshot.mode).toBe('loaded')
        if (snapshot.mode !== 'loaded') {
            return
        }
        expect(snapshot.rows.map((row) => `${row.ownerKey}/${row.hash}`)).toEqual([`m1/${hash1}`, `m2/${hash2}`])
        for (const row of snapshot.rows) {
            expect(row.at).toBe(stored(page)!.approvals[row.ownerKey][row.hash].at)
            expect(row.at).toBeGreaterThan(0)
        }
    })
})

describe('revokeStdioApproval', () => {
    test('E2: the row is gone from the file and from memory, the others stay, and the next use asks again', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        await admit(page, 'm1', SPEC1, URL1)
        await admit(page, 'm2', SPEC1, URL1)
        await barrier(page)
        const hash = await page.spec.stdioSpecHash(SPEC1)
        const before = stored(page)!
        expect(h.prompts).toBe(2)

        expect(await page.approval.revokeStdioApproval('m1', hash, { url: URL1 })).toEqual({ ok: true })

        expect(stored(page)).toEqual({ v: 1, approvals: { m2: before.approvals.m2 } })
        expect(await page.approval.isStdioApproved('m1', hash)).toBe(false)
        expect(await page.approval.isStdioApproved('m2', hash)).toBe(true)
        await admit(page, 'm1', SPEC1, URL1)
        expect(h.prompts).toBe(3)
    })

    test('E3: a Remember queued before the revoke lands first and is then overwritten without the row; the revoke waits for it', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        await admit(page, 'm1', SPEC1, URL1)
        await barrier(page)
        const hash1 = await page.spec.stdioSpecHash(SPEC1)
        const hash2 = await page.spec.stdioSpecHash(SPEC2)

        const hold = holdNextWrite(store)
        await admit(page, 'm2', SPEC2, URL2)
        await hold.started
        const revoking = page.approval.revokeStdioApproval('m1', hash1, { url: URL1 })
        expect(await isSettled(revoking)).toBe(false)
        hold.release()
        expect(await revoking).toEqual({ ok: true })
        await barrier(page)

        const file = stored(page)!
        expect(Object.keys(file.approvals)).toEqual(['m2'])
        expect(Object.keys(file.approvals.m2)).toEqual([hash2])
    })

    test('E4: a Remember for another owner while the revoke writes survives in memory and in the final file', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        await admit(page, 'm1', SPEC1, URL1)
        await barrier(page)
        const hash1 = await page.spec.stdioSpecHash(SPEC1)
        const hash2 = await page.spec.stdioSpecHash(SPEC2)

        const hold = holdNextWrite(store)
        const revoking = page.approval.revokeStdioApproval('m1', hash1, { url: URL1 })
        await hold.started
        await admit(page, 'm2', SPEC2, URL2)
        hold.release()
        await revoking
        await barrier(page)

        const file = stored(page)!
        expect(Object.keys(file.approvals)).toEqual(['m2'])
        expect(Object.keys(file.approvals.m2)).toEqual([hash2])
        expect(await page.approval.isStdioApproved('m1', hash1)).toBe(false)
    })

    test('E4b: a Remember of another hash for the same owner while the revoke writes keeps that owner and that hash', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        await admit(page, 'm1', SPEC1, URL1)
        await barrier(page)
        const hash1 = await page.spec.stdioSpecHash(SPEC1)
        const hash2 = await page.spec.stdioSpecHash(SPEC2)

        const hold = holdNextWrite(store)
        const revoking = page.approval.revokeStdioApproval('m1', hash1, { url: URL1 })
        await hold.started
        await admit(page, 'm1', SPEC2, URL2)
        hold.release()
        await revoking
        await barrier(page)

        const file = stored(page)!
        expect(Object.keys(file.approvals)).toEqual(['m1'])
        expect(Object.keys(file.approvals.m1)).toEqual([hash2])
        expect(await page.approval.isStdioApproved('m1', hash2)).toBe(true)
        expect(await page.approval.isStdioApproved('m1', hash1)).toBe(false)

        const reloaded = await newPage(store)
        const prompts = h.prompts
        expect(await admit(reloaded, 'm1', SPEC2, URL2)).toBe(true)
        expect(h.prompts).toBe(prompts)
    })

    test.each([
        ['a newer format', new TextEncoder().encode('{"v":2,"approvals":{}}')],
        ['bytes that do not parse', new TextEncoder().encode('not json')],
    ])('E5: for %s a memory-only row is refused with no write, the bytes stay, the row still admits and the snapshot lists nothing', async (_name, seed) => {
        const store = createMemoryByteStore()
        store.files.set(KEY, seed.slice())
        const page = await newPage(store)
        await admit(page, 'm1', SPEC1, URL1)
        const hash = await page.spec.stdioSpecHash(SPEC1)
        const prompts = h.prompts

        expect(await page.approval.revokeStdioApproval('m1', hash, { url: URL1 })).toEqual({ ok: false, reason: 'unwritable' })

        expect(store.writes).toEqual([])
        expect(store.files.get(KEY)).toEqual(seed)
        expect(await admit(page, 'm1', SPEC1, URL1)).toBe(true)
        expect(h.prompts).toBe(prompts)
        expect(await page.approval.listStdioApprovals()).toEqual({ mode: 'unwritable' })
        expect(h.revoked).toEqual([])
    })

    test('E6: a write that fails changes nothing: the bytes, the memory and the listing stay, and a later revoke works', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        await admit(page, 'm1', SPEC1, URL1)
        await barrier(page)
        const hash = await page.spec.stdioSpecHash(SPEC1)
        const before = rawStored(page)
        const prompts = h.prompts

        store.failWrite = () => new Error('disk full')
        expect(await page.approval.revokeStdioApproval('m1', hash, { url: URL1 })).toEqual({ ok: false, reason: 'failed' })

        expect(rawStored(page)).toBe(before)
        expect(await page.approval.isStdioApproved('m1', hash)).toBe(true)
        expect(await admit(page, 'm1', SPEC1, URL1)).toBe(true)
        expect(h.prompts).toBe(prompts)
        const snapshot = await page.approval.listStdioApprovals()
        expect(snapshot.mode === 'loaded' && snapshot.rows.length).toBe(1)
        expect(h.revoked).toEqual([])

        store.failWrite = null
        expect(await page.approval.revokeStdioApproval('m1', hash, { url: URL1 })).toEqual({ ok: true })
        expect(rawStored(page)).toBe('{"v":1,"approvals":{}}')
    })

    test('E7: session grants, declines and the restore seal are untouched, also while sealed', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        await admit(page, 'm1', SPEC1, URL1)
        await admit(page, 'm4', SPEC1, URL1)
        await admit(page, 'm2', SPEC2, URL2, 'session')
        expect(await admit(page, 'm3', { command: 'node', args: [], env: {} }, 'stdio:{"command":"node","args":["x"]}', 'decline')).toBe(false)
        await barrier(page)
        const hash1 = await page.spec.stdioSpecHash(SPEC1)
        const prompts = h.prompts

        expect(await page.approval.revokeStdioApproval('m1', hash1, { url: URL1 })).toEqual({ ok: true })
        expect(await admit(page, 'm2', SPEC2, URL2)).toBe(true)
        expect(await admit(page, 'm3', { command: 'node', args: [], env: {} }, 'stdio:{"command":"node","args":["x"]}')).toBe(false)
        expect(h.prompts).toBe(prompts)
        expect(page.approval.workspaceStdioSealed()).toBe(false)

        const cleared = await page.approval.clearWorkspaceStdioApprovalsForRestore()
        expect(cleared.ok).toBe(true)
        expect(page.approval.workspaceStdioSealed()).toBe(true)
        expect(await page.approval.revokeStdioApproval('m4', hash1, { url: URL1 })).toEqual({ ok: true })
        expect(page.approval.workspaceStdioSealed()).toBe(true)
        expect(await admit(page, 'm2', SPEC2, URL2)).toBe(true)
        expect(h.prompts).toBe(prompts)
    })

    test('E8: the last row leaves exactly the v1 empty file, which reloads as loaded; an emptied owner key is absent', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        await admit(page, 'm1', SPEC1, URL1)
        await admit(page, 'm2', SPEC1, URL1)
        await barrier(page)
        const hash = await page.spec.stdioSpecHash(SPEC1)

        await page.approval.revokeStdioApproval('m1', hash, { url: URL1 })
        expect(Object.keys(stored(page)!.approvals)).toEqual(['m2'])
        await page.approval.revokeStdioApproval('m2', hash, { url: URL1 })
        expect(rawStored(page)).toBe('{"v":1,"approvals":{}}')

        const reloaded = await newPage(store)
        expect(await reloaded.approval.listStdioApprovals()).toEqual({ mode: 'loaded', rows: [] })
        await admit(reloaded, 'm3', SPEC1, URL1)
        await barrier(reloaded)
        expect(Object.keys(stored(reloaded)!.approvals)).toEqual(['m3'])
    })

    test('E9: a __proto__ owner survives the revoke of another row across a reload and can itself be revoked; an unknown row is ok with no write', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        await admit(page, 'm1', SPEC1, URL1)
        await admit(page, '__proto__', SPEC1, URL1)
        await barrier(page)
        const hash = await page.spec.stdioSpecHash(SPEC1)

        await page.approval.revokeStdioApproval('m1', hash, { url: URL1 })
        const reloaded = await newPage(store)
        const snapshot = await reloaded.approval.listStdioApprovals()
        expect(snapshot.mode === 'loaded' && snapshot.rows.map((row) => row.ownerKey)).toEqual(['__proto__'])

        const writes = store.writes.length
        expect(await reloaded.approval.revokeStdioApproval('constructor', 'x', { url: null })).toEqual({ ok: true })
        expect(store.writes.length).toBe(writes)
        expect(await reloaded.approval.revokeStdioApproval('__proto__', hash, { url: URL1 })).toEqual({ ok: true })
        expect(rawStored(reloaded)).toBe('{"v":1,"approvals":{}}')
    })

    test('E10: one log call per successful revoke, naming the workspace of a workspace row, and none for unwritable, failed or absent', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        await admit(page, 'm1', SPEC1, URL1)
        const hash = await page.spec.stdioSpecHash(SPEC1)
        const spawnHash = 'b'.repeat(64)
        await admitWs(page, 'w1', spawnHash)
        await barrier(page)

        await page.approval.revokeStdioApproval('absent', hash, { url: URL1 })
        expect(h.revoked).toEqual([])
        store.failWrite = () => new Error('disk full')
        await page.approval.revokeStdioApproval('m1', hash, { url: URL1 })
        store.failWrite = null
        expect(h.revoked).toEqual([])

        await page.approval.revokeStdioApproval('m1', hash, { url: URL1 })
        await page.approval.revokeStdioApproval('ws:w1', spawnHash, { url: null })
        expect(h.revoked).toEqual([{ url: URL1, ws: null }, { url: null, ws: 'w1' }])
    })
})

describe('auditSpawnRevoked', () => {
    test('E10: the entry is a revoked decision from settings, naming the program by its hash and the workspace', async () => {
        const store = createMemoryByteStore()
        h.store = store
        vi.resetModules()
        const real = await vi.importActual<typeof import('../toolAudit')>('../toolAudit')
        real.resetToolAuditForTests()
        real.auditSpawnRevoked({ url: URL1, ws: null })
        real.auditSpawnRevoked({ url: null, ws: 'w1' })
        await real.flushAudit()
        const entries = await real.listAudit()
        const spec = await import('../stdioSpec')
        expect(entries.map((entry) => [entry.dec, entry.src, entry.cap, entry.ws, entry.srv]).reverse()).toEqual([
            ['revoked', 'settings', 'stdio-call', null, `stdio:${await spec.stdioSpecHash(SPEC1)}`],
            ['revoked', 'settings', 'stdio-call', 'w1', null],
        ])
    })
})

describe('revokeStdioApproval on a Node server page', () => {
    afterEach(() => {
        Reflect.deleteProperty(globalThis, '__NODE__')
    })

    /** A Node page whose server answers `revoke` with `answer`; `sent` holds the bodies. */
    async function nodePage(answer: () => Response) {
        const page = await newPage(createMemoryByteStore())
        Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
        const sent: unknown[] = []
        const programs = await import('../nodePrograms')
        programs.setNodeProgramsSourceForTests({
            authHeader: async () => 'auth',
            fetch: async (url, init) => {
                expect(url.endsWith('/revoke')).toBe(true)
                sent.push(JSON.parse(init.body as string))
                return answer()
            },
        })
        return { page, sent }
    }
    const reply = (body: object, status = 200) => new Response(JSON.stringify(body), { status })

    test('asks the server and logs once it confirmed, with no workspace for a module; the page file is not written', async () => {
        const { page, sent } = await nodePage(() => reply({ ok: true }))

        expect(await page.approval.revokeStdioApproval('mod:m1', 'h1', { url: URL1 })).toEqual({ ok: true })
        expect(await page.approval.revokeStdioApproval('ws:w1', 'h2', { url: null })).toEqual({ ok: true })

        expect(sent).toEqual([{ owner: 'mod:m1', hash: 'h1' }, { owner: 'ws:w1', hash: 'h2' }])
        expect(h.revoked).toEqual([{ url: URL1, ws: null }, { url: null, ws: 'w1' }])
        expect(page.store.writes).toEqual([])
    })

    test.each<[string, number, string, 'failed' | 'unwritable']>([
        ['a failed write', 500, 'io', 'failed'],
        ['an unreadable file', 409, 'unreadable', 'unwritable'],
    ])('%s logs nothing', async (_label, status, code, reason) => {
        const { page } = await nodePage(() => reply({ ok: false, code }, status))

        expect(await page.approval.revokeStdioApproval('mod:m1', 'h1', { url: null })).toEqual({ ok: false, reason })
        expect(h.revoked).toEqual([])
    })
})
