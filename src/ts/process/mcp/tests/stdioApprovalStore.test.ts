/**
 * The persisted approvals of stdio MCP programs: where they live, how a file the build cannot read is
 * treated, and the order in which the user sees the "unreadable" notice.
 *
 * Invariants pinned here: approvals are one fork-only byte-store key outside every listed or swept prefix;
 * v1 bytes keep reading; a file that cannot be read (it throws, does not parse, is empty or is a newer
 * format) is never written for the rest of the page, its approvals hold in memory only, and one notice
 * naming the key follows the answered prompt so that the prompt cannot replace it unseen.
 *
 * The byte store is the in-memory test store; nothing here touches a file system or says anything about
 * the native store.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore, ReadResult } from 'src/ts/storage/store/contract'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'
import { nodeCreatableViolation, tauriCreatableViolation } from 'src/ts/storage/store/keyRules'
import { consentViewOf, type StdioSpec, type WorkspaceStdioSpec } from '../stdioSpec'

const h = vi.hoisted(() => ({
    events: [] as string[],
    answer: true,
    views: [] as Array<{ details: string, question: string }>,
    errors: [] as string[],
    store: null as ByteStore | null,
    /** A notice is up until `waitUnreadNotice` is awaited, as in the real alert store. */
    noticeUp: false,
    audits: [] as Array<{ url: string, dec: string, ws: string | null }>,
    prompts: [] as string[],
    /** When set, a prompt waits for it before answering. */
    gate: null as Promise<void> | null,
}))

vi.mock('../../../alert', () => ({
    alertConfirm: vi.fn(async (message: string) => {
        h.events.push('prompt')
        h.prompts.push(message)
        if (h.gate !== null) {
            await h.gate
        }
        return h.answer
    }),
    alertStdioConsent: vi.fn(async (view: { details: string, question: string }) => {
        h.events.push('prompt')
        h.prompts.push(`${view.details}

${view.question}`)
        h.views.push(view)
        if (h.gate !== null) {
            await h.gate
        }
        return h.answer ? 'remember' : 'decline'
    }),
    alertError: vi.fn((msg: string) => { h.events.push('error'); h.errors.push(String(msg)); h.noticeUp = true }),
    waitUnreadNotice: vi.fn(async () => {
        if (h.noticeUp) {
            h.noticeUp = false
            h.events.push('notice-read')
        }
    }),
}))
vi.mock('../toolAudit', () => ({
    auditSpawnDecision: vi.fn((input: { url: string, dec: string, ws: string | null }) => { h.audits.push({ url: input.url, dec: input.dec, ws: input.ws }) }),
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
            mcpStdioConsentRemember: 'Remember',
            mcpStdioConsentSession: 'This session',
            mcpStdioConsentOnce: 'Once',
            mcpStdioConsentDecline: 'Decline',
            mcpWorkspaceStdioConsent: (server: string, workspace: string) => `ws-consent ${server} ${workspace}`,
            mcpStdioConsentSecretEnvironment: (name: string) => `secret-environment ${name}`,
            mcpWorkspaceStdioConsentQuestion: 'ws-question',
            mcpStdioApprovalsUnreadable: (location: string) => `unreadable ${location}`,
        },
    },
}))

const SPEC: StdioSpec = { command: 'npx', args: ['-y', '@x/server'], env: {} }
const MODULE_URL = 'stdio:{"command":"npx","args":["-y","@x/server"]}'
const KEY = 'consent/mcp-stdio-approvals.json'
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

type Page = {
    approval: typeof import('../stdioApproval')
    spec: typeof import('../stdioSpec')
}

async function newPage(store: ByteStore): Promise<Page> {
    vi.resetModules()
    h.store = store
    return { approval: await import('../stdioApproval'), spec: await import('../stdioSpec') }
}

beforeEach(() => {
    h.events.length = 0
    h.errors.length = 0
    h.audits.length = 0
    h.prompts.length = 0
    h.gate = null
    h.noticeUp = false
    h.answer = true
    h.views.length = 0
})

describe('key placement', () => {
    test('guard: the key is creatable on every store and outside every listed or swept prefix', () => {
        expect(tauriCreatableViolation(KEY)).toBeNull()
        expect(nodeCreatableViolation(KEY)).toBeNull()
        for (const prefix of ['assets/', 'remotes/', 'blocks/', 'database/', 'coldstorage/', 'inlays/', 'store2/']) {
            expect(KEY.startsWith(prefix)).toBe(false)
        }
    })

    test('guard: the module exports the key it uses', async () => {
        const page = await newPage(createMemoryByteStore())
        expect(page.approval.MCP_STDIO_APPROVALS_KEY).toBe(KEY)
    })
})

describe('a readable store', () => {
    test('an accepted approval is written as v1 and a fresh page reads it without a prompt', async () => {
        const store = createMemoryByteStore()
        const first = await newPage(store)
        expect(await first.approval.admitStdio(SPEC, [{ moduleId: 'm1', moduleName: 'One' }], MODULE_URL)).toBe(true)
        await vi.waitFor(() => { expect(store.files.has(KEY)).toBe(true) })

        const written = JSON.parse(text(store.files.get(KEY)!)) as { v: number, approvals: Record<string, Record<string, { at: number }>> }
        const hash = await first.spec.stdioSpecHash(SPEC)
        expect(written.v).toBe(1)
        expect(Object.keys(written.approvals.m1)).toEqual([hash])

        h.events.length = 0
        const second = await newPage(store)
        expect(await second.approval.admitStdio(SPEC, [{ moduleId: 'm1', moduleName: 'One' }], MODULE_URL)).toBe(true)
        expect(h.events).toEqual([])
    })

    test('a decline writes nothing', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        h.answer = false
        expect(await page.approval.admitStdio(SPEC, [{ moduleId: 'm1', moduleName: 'One' }], MODULE_URL)).toBe(false)
        expect(store.writes).toEqual([])
    })

    test('committed v1 bytes read as approved with no prompt', async () => {
        const store = createMemoryByteStore()
        store.files.set(KEY, new TextEncoder().encode('{"v":1,"approvals":{"m1":{"abc123":{"at":1}}}}'))
        const page = await newPage(store)
        expect(await page.approval.isStdioApproved('m1', 'abc123')).toBe(true)
        expect(await page.approval.isStdioApproved('m1', 'other')).toBe(false)
        expect(await page.approval.isStdioApproved('m2', 'abc123')).toBe(false)
        expect(h.events).toEqual([])
    })

    test('a spec with no owner is never admitted and asks nothing', async () => {
        const page = await newPage(createMemoryByteStore())
        expect(await page.approval.admitStdio(SPEC, [], MODULE_URL)).toBe(false)
        expect(h.events).toEqual([])
    })
})

describe('a file the build cannot read is kept', () => {
    test.each([
        ['bytes that do not parse', 'not json {'],
        ['a newer format', '{"v":2,"approvals":{}}'],
        ['a wrong shape', '{"v":1,"approvals":{"m1":5}}'],
        ['a zero-length file', ''],
    ])('%s: unchanged after an accept, held for the page, one notice naming the key', async (_label, seed) => {
        const store = createMemoryByteStore()
        const seeded = new TextEncoder().encode(seed)
        store.files.set(KEY, seeded.slice())
        const page = await newPage(store)
        const owner = [{ moduleId: 'm1', moduleName: 'One' }]

        expect(await page.approval.admitStdio(SPEC, owner, MODULE_URL)).toBe(true)
        expect(await page.approval.admitStdio(SPEC, owner, MODULE_URL)).toBe(true)

        expect(Array.from(store.files.get(KEY)!)).toEqual(Array.from(seeded))
        expect(store.writes).toEqual([])
        expect(h.events.filter((e) => e === 'prompt')).toHaveLength(1)
        expect(h.errors).toHaveLength(1)
        expect(h.errors[0]).toContain(KEY)
    })

    test('a read that throws: nothing is written, one notice, and a fresh page with a working read sees only the stored approval', async () => {
        const inner = createMemoryByteStore()
        const stored = new TextEncoder().encode('{"v":1,"approvals":{"m1":{"seeded":{"at":1}}}}')
        inner.files.set(KEY, stored.slice())
        let failuresLeft = 1
        let writeCalls = 0
        const flaky: ByteStore = {
            ...inner,
            async read(key: string): Promise<ReadResult> {
                if (failuresLeft > 0) {
                    failuresLeft--
                    throw new Error('read refused')
                }
                return await inner.read(key)
            },
            async write(key, bytes, condition) {
                writeCalls++
                return await inner.write(key, bytes, condition)
            },
        }
        const page = await newPage(flaky)
        const owner = [{ moduleId: 'm1', moduleName: 'One' }]

        expect(await page.approval.admitStdio(SPEC, owner, MODULE_URL)).toBe(true)
        expect(await page.approval.admitStdio(SPEC, owner, MODULE_URL)).toBe(true)

        expect(Array.from(inner.files.get(KEY)!)).toEqual(Array.from(stored))
        expect(writeCalls).toBe(0)
        expect(h.events.filter((e) => e === 'prompt')).toHaveLength(1)
        expect(h.errors).toHaveLength(1)
        expect(h.errors[0]).toContain(KEY)

        const fresh = await newPage(flaky)
        expect(await fresh.approval.isStdioApproved('m1', 'seeded')).toBe(true)
        expect(await fresh.approval.isStdioApproved('m1', await fresh.spec.stdioSpecHash(SPEC))).toBe(false)
    })

    test('the notice follows the answered prompt, so the prompt cannot replace it unseen', async () => {
        const store = createMemoryByteStore()
        store.files.set(KEY, new TextEncoder().encode('not json {'))
        const page = await newPage(store)

        await page.approval.admitStdio(SPEC, [{ moduleId: 'm1', moduleName: 'One' }], MODULE_URL)

        expect(h.events).toEqual(['prompt', 'error'])
    })

    test('a later owner\'s prompt waits until the notice is read, so a sequential ask never covers it', async () => {
        const store = createMemoryByteStore()
        store.files.set(KEY, new TextEncoder().encode('not json {'))
        const page = await newPage(store)

        expect(await page.approval.admitStdio(SPEC, [{ moduleId: 'm1', moduleName: 'One' }], MODULE_URL)).toBe(true)
        expect(await page.approval.admitStdio(SPEC, [{ moduleId: 'm2', moduleName: 'Two' }], MODULE_URL)).toBe(true)

        expect(h.events).toEqual(['prompt', 'error', 'notice-read', 'prompt'])
        expect(h.errors).toHaveLength(1)
    })
})
describe('the approval log entry of a module consent (T16m, module half)', () => {
    test('an answered prompt writes one entry naming the url and no workspace; a stored approval writes none', async () => {
        const page = await newPage(createMemoryByteStore())
        const owner = [{ moduleId: 'm1', moduleName: 'One' }]
        expect(await page.approval.admitStdio(SPEC, owner, MODULE_URL)).toBe(true)
        expect(h.audits).toEqual([{ url: MODULE_URL, dec: 'always', ws: null }])
        expect(await page.approval.admitStdio(SPEC, owner, MODULE_URL)).toBe(true)
        expect(h.audits).toHaveLength(1)
    })

    test('a decline writes a deny entry, and the page\'s decline memory writes nothing more', async () => {
        const page = await newPage(createMemoryByteStore())
        h.answer = false
        const owner = [{ moduleId: 'm1', moduleName: 'One' }]
        expect(await page.approval.admitStdio(SPEC, owner, MODULE_URL)).toBe(false)
        expect(await page.approval.admitStdio(SPEC, owner, MODULE_URL)).toBe(false)
        expect(h.audits).toEqual([{ url: MODULE_URL, dec: 'deny', ws: null }])
    })
})

describe('workspace stdio approvals', () => {
    const CANARY = 'CANARY-SECRET-VALUE-9f3a'
    const WS_SPEC: WorkspaceStdioSpec = {
        command: 'node', args: ['s.js'], plainEnv: [['NODE_OPTIONS', '--x']], secretEnv: [['API_TOKEN', CANARY]],
    }
    const input = (over: Partial<Parameters<Page['approval']['admitWorkspaceStdio']>[0]> = {}) => ({
        workspaceId: 'A', workspaceName: 'Workspace A', entryId: 'e1', serverName: 'Srv', url: 'wsmcp:stdio/A/def',
        consent: consentViewOf(WS_SPEC), spawnHash: 'sh1', signal: new AbortController().signal, ...over,
    })
    const json = (store: ReturnType<typeof createMemoryByteStore>) => JSON.parse(text(store.files.get(KEY)!)) as { v: number, approvals: Record<string, Record<string, { at: number }>> }

    test('T14: an approval in one workspace does not admit another; module and workspace rows do not cross-admit', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        expect(await page.approval.admitWorkspaceStdio(input())).toBe('admitted')
        expect(h.prompts).toHaveLength(1)
        expect(await page.approval.admitWorkspaceStdio(input())).toBe('admitted')
        expect(h.prompts).toHaveLength(1)

        expect(await page.approval.admitWorkspaceStdio(input({ workspaceId: 'B', workspaceName: 'Workspace B' }))).toBe('admitted')
        expect(h.prompts).toHaveLength(2)

        // A module row with the same id and hash does not admit the workspace, and a workspace row does not admit the module.
        const hash = await page.spec.stdioSpecHash(SPEC)
        expect(await page.approval.admitStdio(SPEC, [{ moduleId: 'A', moduleName: 'Mod A' }], MODULE_URL)).toBe(true)
        expect(h.prompts).toHaveLength(3)
        expect(await page.approval.admitWorkspaceStdio(input({ workspaceId: 'C', spawnHash: hash }))).toBe('admitted')
        expect(h.prompts).toHaveLength(4)
        expect(Object.keys(json(store).approvals).sort()).toEqual(['A', 'ws:A', 'ws:B', 'ws:C'])
    })

    test('T14: a decline in A is remembered for A only; B is still asked; the file is untouched by a decline', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        h.answer = false
        expect(await page.approval.admitWorkspaceStdio(input())).toBe('declined')
        expect(await page.approval.admitWorkspaceStdio(input())).toBe('declinedEarlier')
        expect(h.prompts).toHaveLength(1)
        expect(await page.approval.admitWorkspaceStdio(input({ workspaceId: 'B' }))).toBe('declined')
        expect(h.prompts).toHaveLength(2)
        expect(store.writes).toEqual([])

        page.approval.resetWorkspaceStdioDecline({ workspaceId: 'A', entryId: 'e1' })
        h.answer = true
        expect(await page.approval.admitWorkspaceStdio(input())).toBe('admitted')
        expect(h.prompts).toHaveLength(3)
    })

    test('U16: workspaceStdioDeclined is true only for the declined workspace and entry, and false again after the reset', async () => {
        const page = await newPage(createMemoryByteStore())
        const pairA = { workspaceId: 'A', entryId: 'e1' }
        expect(page.approval.workspaceStdioDeclined(pairA)).toBe(false)
        h.answer = false
        expect(await page.approval.admitWorkspaceStdio(input())).toBe('declined')
        expect(page.approval.workspaceStdioDeclined(pairA)).toBe(true)
        expect(page.approval.workspaceStdioDeclined({ workspaceId: 'B', entryId: 'e1' })).toBe(false)
        expect(page.approval.workspaceStdioDeclined({ workspaceId: 'A', entryId: 'e2' })).toBe(false)
        page.approval.resetWorkspaceStdioDecline(pairA)
        expect(page.approval.workspaceStdioDeclined(pairA)).toBe(false)
    })

    test('T14: a changed spawn hash (a changed secret) asks again', async () => {
        const page = await newPage(createMemoryByteStore())
        expect(await page.approval.admitWorkspaceStdio(input())).toBe('admitted')
        expect(await page.approval.admitWorkspaceStdio(input({ spawnHash: 'sh2' }))).toBe('admitted')
        expect(h.prompts).toHaveLength(2)
    })

    test('T15: the file stays v1, and the workspace row decodes under the module reader of the same page and a fresh one', async () => {
        const store = createMemoryByteStore()
        const first = await newPage(store)
        expect(await first.approval.admitWorkspaceStdio(input())).toBe('admitted')
        await vi.waitFor(() => { expect(store.files.has(KEY)).toBe(true) })
        const written = json(store)
        expect(written.v).toBe(1)
        expect(Object.keys(written.approvals)).toEqual(['ws:A'])
        expect(Object.keys(written.approvals['ws:A'])).toEqual(['sh1'])

        const second = await newPage(store)
        h.prompts.length = 0
        expect(await second.approval.isStdioApproved('ws:A', 'sh1')).toBe(true)
        expect(await second.approval.admitWorkspaceStdio(input())).toBe('admitted')
        expect(h.prompts).toEqual([])
    })

    test('T47c-f: the prompt names the workspace and the server, shows plain values, masks the secret and never carries it', async () => {
        const page = await newPage(createMemoryByteStore())
        await page.approval.admitWorkspaceStdio(input())
        expect(h.prompts).toHaveLength(1)
        expect(h.prompts[0]).toContain('"Srv"')
        expect(h.prompts[0]).toContain('"Workspace A"')
        expect(h.prompts[0]).toContain('"NODE_OPTIONS"')
        expect(h.prompts[0]).toContain('"--x"')
        expect(h.prompts[0]).toContain('secret-environment "API_TOKEN"')
        expect(h.prompts[0]).not.toContain(CANARY)
        expect(JSON.stringify(h.audits)).not.toContain(CANARY)
    })

    test('T16w store half: an answered prompt writes one entry with the workspace, the url and no secret; a stored row or decline memory writes none (T16b-s)', async () => {
        const page = await newPage(createMemoryByteStore())
        expect(await page.approval.admitWorkspaceStdio(input())).toBe('admitted')
        expect(h.audits).toEqual([{ url: 'wsmcp:stdio/A/def', dec: 'always', ws: 'A' }])
        expect(await page.approval.admitWorkspaceStdio(input())).toBe('admitted')
        expect(h.audits).toHaveLength(1)

        h.answer = false
        expect(await page.approval.admitWorkspaceStdio(input({ workspaceId: 'B' }))).toBe('declined')
        expect(h.audits[1]).toEqual({ url: 'wsmcp:stdio/A/def', dec: 'deny', ws: 'B' })
        expect(await page.approval.admitWorkspaceStdio(input({ workspaceId: 'B' }))).toBe('declinedEarlier')
        expect(h.audits).toHaveLength(2)
    })

    test('T16b-s / T27b: Stop before the answer returns stopped with no entry; the answer then stores the row and writes the entry', async () => {
        const store = createMemoryByteStore()
        const page = await newPage(store)
        let open: () => void = () => { }
        h.gate = new Promise<void>((resolve) => { open = resolve })
        const stop = new AbortController()
        const admission = page.approval.admitWorkspaceStdio(input({ signal: stop.signal }))
        await vi.waitFor(() => { expect(h.prompts).toHaveLength(1) })
        stop.abort()
        expect(await admission).toBe('stopped')
        expect(h.audits).toEqual([])

        open()
        await vi.waitFor(() => { expect(h.audits).toEqual([{ url: 'wsmcp:stdio/A/def', dec: 'always', ws: 'A' }]) })
        await vi.waitFor(() => { expect(store.files.has(KEY)).toBe(true) })
        expect(Object.keys(json(store).approvals)).toEqual(['ws:A'])
        h.gate = null
        h.prompts.length = 0
        expect(await page.approval.admitWorkspaceStdio(input())).toBe('admitted')
        expect(h.prompts).toEqual([])
    })

    test('concurrent asks of one workspace and spawn share one prompt', async () => {
        const page = await newPage(createMemoryByteStore())
        const [a, b] = await Promise.all([page.approval.admitWorkspaceStdio(input()), page.approval.admitWorkspaceStdio(input())])
        expect([a, b]).toEqual(['admitted', 'admitted'])
        expect(h.prompts).toHaveLength(1)
    })

    test('a decline reaches every waiter of the shared prompt', async () => {
        const page = await newPage(createMemoryByteStore())
        h.answer = false
        const [a, b] = await Promise.all([page.approval.admitWorkspaceStdio(input()), page.approval.admitWorkspaceStdio(input())])
        expect([a, b]).toEqual(['declined', 'declined'])
        expect(h.prompts).toHaveLength(1)
    })

    test('a file the build cannot read: the workspace approval holds in memory only, the bytes stay, one notice', async () => {
        const store = createMemoryByteStore()
        store.files.set(KEY, new TextEncoder().encode('not json {'))
        const page = await newPage(store)
        expect(await page.approval.admitWorkspaceStdio(input())).toBe('admitted')
        expect(await page.approval.admitWorkspaceStdio(input())).toBe('admitted')
        expect(h.prompts).toHaveLength(1)
        expect(store.writes).toEqual([])
        expect(h.errors).toHaveLength(1)
    })
})

describe('the yes of a schedule on a Node server (T13)', () => {
    const HASHES = ['a'.repeat(64)]
    const nodeGlobal = globalThis as typeof globalThis & { __NODE__?: boolean }

    afterEach(() => {
        delete nodeGlobal.__NODE__
    })

    /** A Node page whose server answers `status`, holding the first request of `hold` until it is opened. */
    async function nodePage(status: () => number = () => 200, hold?: { route: string, open: Promise<void> }) {
        const page = await newPage(createMemoryByteStore())
        const programs = await import('../nodePrograms')
        const requests: Array<{ route: string, body: unknown }> = []
        let held = false
        programs.setNodeProgramsSourceForTests({
            url: 'http://server',
            authHeader: async () => 'auth',
            fetch: async (url, init) => {
                const route = url.slice('http://server/'.length)
                requests.push({ route, body: JSON.parse(String(init.body)) })
                if (hold !== undefined && route === hold.route && !held) {
                    held = true
                    await hold.open
                }
                return new Response(JSON.stringify({ ok: true, removed: 0 }), { status: status() })
            },
        })
        return { approval: page.approval, requests }
    }

    test('a page without a Node server sends nothing and answers true', async () => {
        const { approval, requests } = await nodePage()
        expect(await approval.setRunPrograms('s1', HASHES, true)).toBe(true)
        expect(await approval.setRunPrograms('s1', [], false)).toBe(true)
        expect(requests).toEqual([])
    })

    test('the request names the schedule as its owner; 404 counts as done and any other failure does not', async () => {
        nodeGlobal.__NODE__ = true
        let status = 200
        const { approval, requests } = await nodePage(() => status)
        expect(await approval.setRunPrograms('s1', HASHES, true)).toBe(true)
        expect(requests).toEqual([{ route: 'run-approvals', body: { owner: 'run:s1', hashes: HASHES, add: true } }])
        status = 404
        expect(await approval.setRunPrograms('s1', [], false)).toBe(true)
        status = 500
        expect(await approval.setRunPrograms('s1', [], false)).toBe(false)
        status = 403
        expect(await approval.setRunPrograms('s1', HASHES, true)).toBe(false)
    })

    test('while the restore seal is set nothing is added and a removal is still sent', async () => {
        nodeGlobal.__NODE__ = true
        const { approval, requests } = await nodePage()
        const cleared = await approval.clearWorkspaceStdioApprovalsForRestore()
        expect(cleared.ok).toBe(true)
        requests.length = 0

        expect(await approval.setRunPrograms('s1', HASHES, true)).toBe(false)
        expect(requests).toEqual([])
        expect(await approval.setRunPrograms('s1', [], false)).toBe(true)
        expect(requests.map((request) => request.route)).toEqual(['run-approvals'])

        if (cleared.ok) {
            cleared.release()
        }
        expect(await approval.setRunPrograms('s1', HASHES, true)).toBe(true)
        expect(requests).toHaveLength(2)
    })

    test('a restore\'s clear is sent after a pending step', async () => {
        nodeGlobal.__NODE__ = true
        let open: () => void = () => { }
        const gate = new Promise<void>((resolve) => { open = resolve })
        const { approval, requests } = await nodePage(undefined, { route: 'run-approvals', open: gate })
        const stored = approval.setRunPrograms('s1', HASHES, true)
        const cleared = approval.clearWorkspaceStdioApprovalsForRestore()
        await vi.waitFor(() => { expect(requests).toHaveLength(1) })
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(requests.map((request) => request.route)).toEqual(['run-approvals'])

        open()
        expect(await stored).toBe(true)
        expect((await cleared).ok).toBe(true)
        expect(requests.map((request) => request.route)).toEqual(['run-approvals', 'restore-clear'])
    })
})
