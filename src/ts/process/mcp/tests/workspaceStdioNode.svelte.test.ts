/**
 * The stdio servers of the library on a Node server page (`listWorkspaceServerTools`, `workspaceStdio.ts`,
 * `stdioApproval.ts`, `nodePrograms.ts`, `stdioSpawn.ts`): the server is asked for every yes, starts the program and
 * carries its messages.
 *
 * Real: the listing, the owner, the admission, the link, the spawn body, `MCPClient` and the record writers. MOCKED: the
 * platform, `nodeCaps` and the sign-in, the prompt, the key reader, the audit's store, `sleep` (timers are faked) and the
 * server itself, a global `fetch` stub that plays the `/api/mcp-programs/*` routes. Nothing here says anything about the
 * real server: `nodeProgramsLive.test.ts` does.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import type { Database } from '../../../storage/database.svelte'
import type { ByteStore } from '../../../storage/store/contract'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'
import '../../../polyfill'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    mcpPrograms: 'on' as string | undefined,
    /** Prompt texts of the stdio consent, in order. */
    prompts: [] as string[],
    /** The answer of every consent prompt. */
    choice: 'remember' as 'remember' | 'session' | 'once' | 'decline',
    values: new Map<string, string>(),
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../platform', () => ({ isTauri: false, isNodeServer: true }))
vi.mock('../../../storage/nodeStorage', () => ({
    nodeCaps: async () => ({ ok: true, workspace: true, libraryProxy: true, privateProxy: false, serverClockOffset: 0, mcpPrograms: h.mcpPrograms }),
    nodeServerAuthHeader: async () => 'auth',
}))
vi.mock('../../../storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('../../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../globalApi.svelte', () => ({
    fetchNative: vi.fn(), globalFetch: vi.fn(), openURL: vi.fn(),
    addFetchLog: vi.fn(() => ({ success: true, response: '' })), fetchLogRedactor: () => (_field: string, text: string) => text,
}))
vi.mock('../../../network/privateNetworkConsent', () => ({ getAllowPrivate: vi.fn(async () => false) }))
vi.mock('../../../network/mcpServerNetworkConsent', () => ({ hasServerLanConsent: vi.fn(async () => false) }))
vi.mock('../../modules', () => ({ getModuleMcpEntries: () => [], getModuleMcps: () => [] }))
vi.mock('../toolApproval', () => ({ TOOL_SUMMARY_LIMIT: 800, askToolApproval: vi.fn(async () => 'once') }))
vi.mock('../../../storage/database.svelte', () => ({ getDatabase: () => ({}) }))
vi.mock('../../../stores.svelte', async () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})
vi.mock('../../../alert', () => ({
    alertError: vi.fn(), alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(),
    alertStdioConsent: vi.fn(async (view: { details: string, question: string }) => {
        h.prompts.push(`${view.details}\n\n${view.question}`)
        return h.choice
    }),
    alertConfirm: vi.fn(async () => true),
    alertClear: vi.fn(), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(), waitUnreadNotice: vi.fn(async () => {}),
}))
vi.mock('../../../util', () => ({ sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)) }))

type Sent = { route: string, body: Record<string, unknown> }

type FakeProgram = { n: number, queue: Array<{ n: number, text: string }>, over: boolean, wake: Array<() => void> }

/** The server: every yes it holds, the programs it started and what it was asked. */
function fakeServer() {
    const calls: Sent[] = []
    const granted = new Set<string>()
    const programs = new Map<string, FakeProgram>()
    const server = {
        calls,
        granted,
        programs,
        /** A route answers this status and code instead. */
        refuse: new Map<string, { status: number, code: string }>(),
        unreachable: false,
        /** Whether a started program answers pings, and whether it answers `initialize`. */
        pong: true,
        initialize: true,
        of: (route: string) => calls.filter((call) => call.route === route).map((call) => call.body),
        push(program: FakeProgram, message: object) {
            program.queue.push({ n: ++program.n, text: JSON.stringify(message) })
            for (const wake of program.wake.splice(0)) {
                wake()
            }
        },
        fetch: async (url: string, init: RequestInit): Promise<Response> => {
            const route = url.slice(url.lastIndexOf('/') + 1)
            if (server.unreachable) {
                throw new TypeError('unreachable')
            }
            const body = JSON.parse(init.body as string) as Record<string, unknown>
            calls.push({ route, body })
            const reply = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })
            const refused = server.refuse.get(route)
            if (refused !== undefined) {
                return reply({ ok: false, code: refused.code }, refused.status)
            }
            if (route === 'approved') {
                return reply({ approved: (body.owners as string[]).some((owner) => granted.has(`${owner} ${body.hash as string}`)) })
            }
            if (route === 'approve') {
                if (body.choice !== 'once') {
                    granted.add(`${body.owner as string} ${body.hash as string}`)
                }
                return reply({ ok: true })
            }
            if (route === 'start') {
                const id = `program-${programs.size + 1}`
                programs.set(id, { n: 0, queue: [], over: false, wake: [] })
                return reply({ program: id })
            }
            const program = programs.get(body.program as string)
            if (route === 'stop') {
                return reply({ ok: true })
            }
            if (program === undefined || program.over) {
                return reply({ ok: false, code: 'gone' }, 404)
            }
            if (route === 'send') {
                const message = body.message as { id?: string, method?: string }
                if (message.id !== undefined) {
                    const id = message.id
                    if (message.method === 'ping' && server.pong) {
                        server.push(program, { jsonrpc: '2.0', id, result: {} })
                    }
                    else if (message.method === 'initialize' && server.initialize) {
                        server.push(program, { jsonrpc: '2.0', id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'f', version: '1' } } })
                    }
                    else if (message.method === 'tools/list') {
                        server.push(program, { jsonrpc: '2.0', id, result: { tools: [{ name: 'echo', description: 'e', inputSchema: { type: 'object' } }] } })
                    }
                }
                return reply({ ok: true })
            }
            const after = body.after as number
            if ((body.waitMs as number) > 0 && !program.queue.some((item) => item.n > after)) {
                await new Promise<void>((resolve, reject) => {
                    program.wake.push(resolve)
                    setTimeout(resolve, body.waitMs as number)
                    init.signal?.addEventListener('abort', () => reject(new Error('aborted')))
                })
            }
            return reply({ messages: program.queue.filter((item) => item.n > after) })
        },
    }
    return server
}

let server: ReturnType<typeof fakeServer>

type Modules = {
    stores: typeof import('../../../stores.svelte')
    model: typeof import('../library/mcpServerModel.svelte')
    hash: typeof import('../library/mcpServerHash')
    config: typeof import('../../utility/workspace/workspaceConfig')
    workspaceModel: typeof import('../../utility/workspace/workspaceModel.svelte')
    clients: typeof import('../runServerClients')
    loop: typeof import('../../request/toolLoop')
    owner: typeof import('../workspaceStdio')
    tools: typeof import('../../utility/runServerTools')
    approval: typeof import('../stdioApproval')
}

let M: Modules
let seq = 0
const realTimeout = globalThis.setTimeout

async function boot() {
    vi.resetModules()
    // Loaded before two requests can ask for it at once, so both get the mock.
    await import('../../../storage/nodeStorage')
    M = {
        stores: await import('../../../stores.svelte'),
        model: await import('../library/mcpServerModel.svelte'),
        hash: await import('../library/mcpServerHash'),
        config: await import('../../utility/workspace/workspaceConfig'),
        workspaceModel: await import('../../utility/workspace/workspaceModel.svelte'),
        clients: await import('../runServerClients'),
        loop: await import('../../request/toolLoop'),
        owner: await import('../workspaceStdio'),
        tools: await import('../../utility/runServerTools'),
        approval: await import('../stdioApproval'),
    }
    ;(M.stores.DBState as unknown as { db: Database }).db = {
        utilityWorkspaces: [{ id: 'w', name: 'WS A', createdAt: 1, files: [] }],
    } as unknown as Database
}

/** Lets a promise of the page end: faked timers move a little after each real turn. */
async function drive<T>(promise: Promise<T>, stepMs = 100): Promise<T> {
    let done = false
    void promise.then(() => { done = true }, () => { done = true })
    for (let turn = 0; !done; turn++) {
        if (turn > 3000) {
            throw new Error('the promise did not settle')
        }
        await new Promise((resolve) => realTimeout(resolve, 0))
        await vi.advanceTimersByTimeAsync(stepMs)
    }
    return await promise
}

async function turns(ms = 0) {
    for (let i = 0; i < 20; i++) {
        await new Promise((resolve) => realTimeout(resolve, 0))
        await vi.advanceTimersByTimeAsync(i === 0 ? ms : 0)
    }
}

function addStdio(id = 'srv', slots: Array<{ slot: string, use: 'env' }> = []) {
    const added = M.model.addServerRecord(
        { kind: 'stdio', name: 'Local', command: 'npx', args: ['-y', 'pkg'], env: [['MODE', 'fast']], slots },
        { newId: () => id, newRev: () => (++seq).toString(16).padStart(32, '0'), now: () => 1 },
    )
    expect(added.ok).toBe(true)
    expect(M.config.enableMcpServer('w', id, 1).ok).toBe(true)
}

function recordOf(id = 'srv') {
    const records = (M.stores.DBState as unknown as { db: Database }).db.utilityMcpServers as unknown as Array<import('../library/mcpServerRecord').McpServerRecord>
    return records.find((record) => record.id === id)!
}

const urlOf = (id = 'srv') => `wsmcp:stdio/${id}/${M.hash.defHash(recordOf(id))}`
const connectionKey = async (carrier: { id: string }) => h.values.get(carrier.id) ?? ''

function startRun() {
    const toolLoop = M.loop.newToolLoop(new AbortController().signal)
    toolLoop.workspace = { id: 'w' }
    toolLoop.advertised = new Set([M.loop.advertisedToolKey('echo', urlOf())])
    M.clients.beginRunServerClients(toolLoop, 'w')
    return toolLoop
}

const list = (toolLoop = startRun()) => drive(M.owner.listWorkspaceStdio(urlOf(), {
    toolLoop, workspaceId: 'w', stamp: M.clients.readServerStamp('srv', 'w'), budgetMs: 120_000,
}, { connectionKey }))

const listTools = () => drive(M.tools.listWorkspaceServerTools({ mode: 'utility', workspaceId: 'w', toolLoop: startRun() }, { connectionKey }))

const stops = () => server.of('stop').map((body) => body.now)

beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    Object.defineProperty(globalThis, '__NODE__', { value: true, configurable: true, writable: true })
    h.store = createMemoryByteStore()
    h.mcpPrograms = 'on'
    h.choice = 'remember'
    h.prompts.length = 0
    h.values.clear()
    server = fakeServer()
    vi.stubGlobal('fetch', server.fetch)
    vi.stubGlobal('document', new EventTarget())
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await boot()
})

afterEach(async () => {
    M.owner.resetWorkspaceStdioForTests()
    await turns()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    Reflect.deleteProperty(globalThis, '__NODE__')
})

describe('N1: the listing on a Node page with programs on', () => {
    test('offers the tools of a program server', async () => {
        addStdio()

        const listing = await listTools()

        expect(listing.tools.map((tool) => tool.name)).toEqual(['echo'])
        expect(listing.notices).toEqual([])
    })
})

describe('N2: the four answers', () => {
    const ENV = [['MODE', 'fast']]

    test.each(['once', 'session', 'remember'] as const)('%s is sent to the server, which then starts the program', async (choice) => {
        addStdio()
        h.choice = choice

        expect((await list()).kind).toBe('tools')

        const approve = server.of('approve')
        const start = server.of('start')
        expect(approve).toHaveLength(1)
        expect(approve[0]).toMatchObject({ owner: 'ws:w', choice })
        expect(start[0]).toMatchObject({ owners: ['ws:w'], command: 'npx', args: ['-y', 'pkg'], env: ENV })
        // The yes and the start name the same page, and the yes is for what is started.
        expect(start[0].page).toBe(approve[0].page)
        const { stdioSpecHash } = await import('../stdioSpec')
        expect(approve[0].hash).toBe(await stdioSpecHash({ command: 'npx', args: ['-y', 'pkg'], env: { MODE: 'fast' } }))
        expect(h.prompts).toHaveLength(1)
        expect(h.prompts[0]).toContain(language.alerts.mcpHostStdioConsentQuestion)
        expect(h.prompts[0]).toContain(language.alerts.mcpHostStdioConsent('"Local"', '"WS A"'))
    })

    test('a remembered yes on the server starts without a prompt, and the page file is not written', async () => {
        addStdio()
        await list()
        M.owner.resetWorkspaceStdioForTests()
        await turns()
        h.prompts.length = 0

        expect((await list()).kind).toBe('tools')

        expect(h.prompts).toHaveLength(0)
        expect(server.of('approve')).toHaveLength(1)
        expect((await h.store!.read('consent/mcp-stdio-approvals.json')).bytes).toBeNull()
    })

    test('Decline sends neither a yes nor a start', async () => {
        addStdio()
        h.choice = 'decline'

        expect((await list()).kind).toBe('declined')

        expect(server.of('approve')).toHaveLength(0)
        expect(server.of('start')).toHaveLength(0)
    })

    test('a server that cannot be asked shows no prompt and the server is unreachable for the reply', async () => {
        addStdio()
        server.unreachable = true

        const listing = await listTools()

        expect(listing.tools).toEqual([])
        expect(listing.notices.map((notice) => notice.key)).toEqual(['unreachable:srv'])
        expect(h.prompts).toHaveLength(0)
    })

    test('a yes the server does not take starts nothing', async () => {
        addStdio()
        server.refuse.set('approve', { status: 500, code: 'io' })

        expect((await list()).kind).toBe('failed')

        expect(server.of('start')).toHaveLength(0)
    })

    test('a prompt answered after the restore seal sends nothing', async () => {
        addStdio()
        let release: (value: undefined) => void = () => {}
        const { waitUnreadNotice } = await import('../../../alert')
        vi.mocked(waitUnreadNotice).mockImplementationOnce(() => new Promise<undefined>((resolve) => { release = resolve }))
        const toolLoop = startRun()
        const running = M.owner.listWorkspaceStdio(urlOf(), { toolLoop, workspaceId: 'w', stamp: M.clients.readServerStamp('srv', 'w'), budgetMs: 20_000 }, { connectionKey })
        await turns()
        const cleared = M.approval.clearWorkspaceStdioApprovalsForRestore()
        await turns()
        release(undefined)

        expect((await drive(running)).kind).toBe('sealed')
        await drive(cleared)

        expect(server.of('approve')).toHaveLength(0)
        expect(server.of('restore-clear')).toHaveLength(1)
    })
})

describe('N2: a module program (`admitStdio`)', () => {
    const SPEC = { command: 'npx', args: ['-y', '@x/mod'], env: { KEY: 'v' } }
    const URL = 'stdio:{"command":"npx","args":["-y","@x/mod"],"env":{"KEY":"v"}}'
    const OWNERS = [{ moduleId: 'm1', moduleName: 'First' }, { moduleId: 'm2', moduleName: 'Second' }]

    test('asks the server for every owner, asks the person through the first and sends a `mod:` yes', async () => {
        expect(await drive(M.approval.admitStdio(SPEC, OWNERS, URL))).toBe(true)

        expect(server.of('approved')[0].owners).toEqual(['mod:m1', 'mod:m2'])
        expect(server.of('approve')[0]).toMatchObject({ owner: 'mod:m1', choice: 'remember' })
        expect(h.prompts[0]).toContain(language.alerts.mcpHostStdioModuleConsentQuestion)
        expect(h.prompts[0]).toContain('Environment "KEY": "v"')

        expect(await drive(M.approval.admitStdio(SPEC, OWNERS, URL))).toBe(true)
        expect(h.prompts).toHaveLength(1)
    })

    test('a server that cannot be asked throws with no prompt; a declined answer is remembered for the page', async () => {
        server.unreachable = true
        await expect(drive(M.approval.admitStdio(SPEC, OWNERS, URL))).rejects.toThrow()
        expect(h.prompts).toHaveLength(0)

        server.unreachable = false
        h.choice = 'decline'
        expect(await drive(M.approval.admitStdio(SPEC, OWNERS, URL))).toBe(false)
        expect(await drive(M.approval.admitStdio(SPEC, OWNERS, URL))).toBe(false)
        expect(h.prompts).toHaveLength(1)
        expect(server.of('approve')).toHaveLength(0)
    })

    test('an answer after the restore seal stores nothing and is not a decline', async () => {
        let release: (value: undefined) => void = () => {}
        const { waitUnreadNotice } = await import('../../../alert')
        vi.mocked(waitUnreadNotice).mockImplementationOnce(() => new Promise<undefined>((resolve) => { release = resolve }))
        const asking = M.approval.admitStdio(SPEC, OWNERS, URL)
        await turns()
        const cleared = await drive(M.approval.clearWorkspaceStdioApprovalsForRestore())
        release(undefined)

        expect(await drive(asking)).toBe(false)
        expect(server.of('approve')).toHaveLength(0)

        if (cleared.ok) {
            cleared.release()
        }
        expect(await drive(M.approval.admitStdio(SPEC, OWNERS, URL))).toBe(true)
    })
})

describe('N4: refusals of a start', () => {
    test.each([
        ['not-installed', 409, 'notInstalled', () => language.utility.servers.notInstalled('Local', 'npx')],
        ['not-allowed', 403, 'notAllowed', () => language.utility.servers.notAllowed('Local')],
        ['too-many', 429, 'hostBusy', () => language.utility.servers.hostBusy('Local')],
        ['start-failed', 502, 'unreachable', () => language.utility.servers.unreachable('Local')],
    ])('%s gives its notice', async (code, status, key, text) => {
        addStdio()
        server.refuse.set('start', { status, code })

        const listing = await listTools()

        expect(listing.tools).toEqual([])
        expect(listing.notices).toEqual([{ key: `${key}:srv`, text: text() }])
    })
})

describe('N5: a program that ended while nothing was awaited', () => {
    test('an entry last heard from 3 minutes ago is asked about and replaced before use', async () => {
        addStdio()
        await list()
        const first = server.programs.get('program-1')!
        first.over = true
        // No beat runs: the clock jumps as it does for a frozen tab.
        vi.setSystemTime(Date.now() + 3 * 60 * 1000)

        expect((await list()).kind).toBe('tools')

        expect(server.of('start')).toHaveLength(2)
    })

    test('an entry whose program is still there is kept', async () => {
        addStdio()
        await list()
        vi.setSystemTime(Date.now() + 3 * 60 * 1000)

        expect((await list()).kind).toBe('tools')

        expect(server.of('start')).toHaveLength(1)
    })
})

describe('N10: what a stop says', () => {
    async function listed() {
        addStdio()
        expect((await list()).kind).toBe('tools')
    }

    test('an edited server ends the program for every page', async () => {
        await listed()

        M.owner.killWorkspaceStdio('srv')
        await turns()

        expect(stops()).toEqual([true])
    })

    test('a disabled server ends the program for every page', async () => {
        await listed()

        const workspaces = (M.stores.DBState as unknown as { db: Database }).db.utilityWorkspaces!
        const refs = (workspaces[0].config as unknown as { enabledMcp: unknown[] }).enabledMcp
        expect(M.config.removeMcpServer('w', 0, refs[0]).ok).toBe(true)
        await turns()

        expect(stops()).toEqual([true])
    })

    test('a changed secret ends the program for every page', async () => {
        addStdio('srv', [{ slot: 'TOKEN', use: 'env' }])
        h.values.set('mcp:srv:TOKEN', 'one')
        await list()
        h.values.set('mcp:srv:TOKEN', 'two')

        expect((await list()).kind).toBe('tools')

        expect(stops()).toEqual([true])
        expect(server.of('start')).toHaveLength(2)
    })

    test('an idle end only leaves the program', async () => {
        await listed()

        await turns(M.owner.WORKSPACE_STDIO_IDLE_MS + 1000)

        expect(stops()).toEqual([false])
    })

    test('a program that never answers is pinged once a second until the first-start bound, then only left', async () => {
        addStdio()
        server.pong = false

        expect((await list()).kind).toBe('timedOut')

        const pings = server.of('send').filter((body) => (body.message as { method?: string }).method === 'ping').length
        expect(pings).toBeGreaterThan(20)
        expect(pings).toBeLessThanOrEqual(120)
        expect(stops()).toEqual([false])
    })

    test('a handshake that hangs ends at the start bound and only leaves the program', async () => {
        addStdio()
        server.initialize = false

        expect((await list()).kind).toBe('timedOut')

        expect(stops()).toEqual([false])
    })
})
