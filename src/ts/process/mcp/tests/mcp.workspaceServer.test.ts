// @vitest-environment node
/**
 * The `wsmcp:http/` branch of the dispatcher (`callMCPTool` in the real `mcp.ts`): a call reaches only the client the run
 * itself holds, never creates one, is capped, is raced against the closing of the client, and finds nothing after the
 * server's definition changed. Module clients keep their results uncapped.
 *
 * Real: `mcp.ts`, the authorization gate, `MCPClient`, the library transport, the run clients. MOCKED: the native fetch
 * (the recording `fetch` seam, scripted replies shaped like a streamable and a legacy SSE server), the approval dialog
 * (answers once), platform, storage and alerts.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { newToolLoop, type ToolLoopState } from '../../request/toolLoop'

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('../../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../storage/database.svelte', () => ({ getDatabase: () => ({}) }))
vi.mock('../../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} }, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})
vi.mock('../../../alert', () => ({ alertError: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertConfirm: vi.fn(async () => true) }))
vi.mock('../../../util', () => ({ sleep: async () => {} }))
vi.mock('../../../globalApi.svelte', () => ({ fetchNative: vi.fn(), globalFetch: vi.fn(), openURL: vi.fn() }))
vi.mock('../../../network/privateNetworkConsent', () => ({ getAllowPrivate: vi.fn(async () => false) }))
vi.mock('../../modules', () => ({ getModuleMcpEntries: () => [], getModuleMcps: () => [] }))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async () => 'once'),
}))

import type { libraryNativeFetch } from '../../../network/untrustedFetch'
import { createLibraryTransport } from '../libraryTransport'
import type { MCPClient as MCPClientType } from '../mcplib'

const ORIGIN = 'https://mcp.example.invalid'
const ENTRY = 'srv-1'
const WS = 'w'
const WS2 = 'w2'
/** The URL of the live record's current definition; set by the fixture once the record exists. */
let WS_URL = ''

type Call = { url: string, method: string, body: string | undefined }
type Reply = (call: Call) => Response | Promise<Response>

let mcp: typeof import('../mcp')
let runClients: typeof import('../runServerClients')
let deleteWorkspace: typeof import('../../utility/workspace/workspaceModel.svelte').deleteWorkspace
let MCPClient: typeof MCPClientType
let toolLoop: ToolLoopState
let controller: AbortController
let calls: Call[]

const json = (value: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'Content-Type': 'application/json', ...headers },
})
const parse = (call: Call): { id?: string, method?: string } => (call.body ? JSON.parse(call.body) : {})

function result(method: string | undefined, id: string | undefined, content: unknown[]) {
    if (method === 'initialize') {
        return { jsonrpc: '2.0', id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 's', version: '1' } } }
    }
    if (method === 'tools/list') {
        return { jsonrpc: '2.0', id, result: { tools: [{ name: 'echo', description: 'd', inputSchema: { type: 'object' } }] } }
    }
    return { jsonrpc: '2.0', id, result: { content } }
}

function streamable(content: unknown[]): Reply {
    return (call) => {
        const { id, method } = parse(call)
        if (id === undefined) {
            return new Response('', { status: 202 })
        }
        return json(result(method, id, content), method === 'initialize' ? { 'Mcp-Session-Id': 's1' } : {})
    }
}

/** A legacy SSE server whose tools/call is never answered on the stream. */
function silentSse(): Reply {
    let stream: ReadableStreamDefaultController<Uint8Array> | null = null
    const encoder = new TextEncoder()
    const frame = (event: string, data: string) => stream?.enqueue(encoder.encode(`event: ${event}\ndata: ${data}\n\n`))
    return (call) => {
        if (call.method === 'GET') {
            return new Response(new ReadableStream<Uint8Array>({
                start(c) {
                    stream = c
                    frame('endpoint', '/messages?session=1')
                },
            }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
        }
        if (call.url === `${ORIGIN}/mcp`) {
            return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } })
        }
        const { id, method } = parse(call)
        if (id !== undefined && method !== 'tools/call') {
            frame('message', JSON.stringify(result(method, id, [])))
        }
        return new Response('Accepted', { status: 202 })
    }
}

/** Builds the run's client; `allowPrivate` is the transport's private-network read, which a test may defer, and `run` another run of the same server. */
async function store(reply: Reply, allowPrivate: () => Promise<boolean> = async () => false, run: { loop: ToolLoopState, ws: string } = { loop: toolLoop, ws: WS }) {
    const seam = (async (url: string, arg: Parameters<typeof libraryNativeFetch>[1]) => {
        const call: Call = { url, method: arg.method, body: arg.body }
        calls.push(call)
        return reply(call)
    }) as typeof libraryNativeFetch
    const created = await runClients.createRunServerClient(run.loop, {
        url: WS_URL,
        entryId: ENTRY,
        stamp: runClients.readServerStamp(ENTRY, run.ws),
        build: () => {
            const transport = createLibraryTransport({ origin: ORIGIN, slots: [], allowPrivate }, { fetch: seam, isTauri: true })
            return { transport, client: new MCPClient(`${ORIGIN}/mcp`, { send: transport.send, oauth: 'off' }) }
        },
        connect: async ({ client }) => {
            await client.checkHandshake()
            return await client.getToolList()
        },
        budget: new AbortController().signal,
    })
    expect(created, JSON.stringify(created, (_key, value) => (value instanceof Error ? value.message : value))).toMatchObject({ ok: true })
}

const textOf = (content: Array<{ type: string, text?: string }>) => content.map((part) => part.text ?? '').join('|')

beforeEach(async () => {
    vi.resetModules()
    mcp = await import('../mcp')
    runClients = await import('../runServerClients')
    MCPClient = (await import('../mcplib')).MCPClient
    // The records and refs are written by the real writers, in this module generation, so the gate's "still offered" test sees them.
    const stores = await import('../../../stores.svelte')
    const model = await import('../library/mcpServerModel.svelte')
    const config = await import('../../utility/workspace/workspaceConfig')
    const hash = await import('../library/mcpServerHash')
    const toolLoopModule = await import('../../request/toolLoop')
    // Imported after the reset, in the generation of `runServerClients`, so its invalidations move the counters the transport reads.
    deleteWorkspace = (await import('../../utility/workspace/workspaceModel.svelte')).deleteWorkspace
    ;(stores.DBState as unknown as { db: unknown }).db = { utilityWorkspaces: [{ id: WS, name: 'WS', createdAt: 1, files: [] }, { id: WS2, name: 'WS2', createdAt: 1, files: [] }] }
    const added = model.addServerRecord({ kind: 'http', name: 'Docs', url: `${ORIGIN}/mcp` }, { newId: () => ENTRY, newRev: () => 'b'.repeat(32), now: () => 1 })
    expect(added.ok).toBe(true)
    expect(config.enableMcpServer(WS, ENTRY, 1).ok).toBe(true)
    expect(config.enableMcpServer(WS2, ENTRY, 1).ok).toBe(true)
    const record = (stores.DBState.db as unknown as { utilityMcpServers: Array<import('../library/mcpServerRecord').McpServerRecord> }).utilityMcpServers[0]
    WS_URL = `wsmcp:http/${ENTRY}/${hash.defHash(record)}`
    controller = new AbortController()
    toolLoop = newToolLoop(controller.signal)
    toolLoop.workspace = { id: WS }
    toolLoop.advertised = new Set([
        toolLoopModule.advertisedToolKey('echo', WS_URL),
        toolLoopModule.advertisedToolKey('big', 'plugin:big'),
    ])
    runClients.beginRunServerClients(toolLoop, WS)
    calls = []
    vi.stubGlobal('document', new EventTarget())
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
}, 60_000)

afterEach(() => {
    runClients.endRunServerClients(toolLoop)
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('a call to a workspace server tool', () => {
    test('reaches the run\'s client and returns one capped text part', async () => {
        await store(streamable([{ type: 'text', text: 'pong' }, { type: 'image', data: 'x', mimeType: 'image/png' }]))

        const answer = await mcp.callMCPTool('echo', {}, { mcpURL: WS_URL, toolLoop })

        expect(answer).toEqual([{ type: 'text', text: 'pong\n[1 non-text part was left out.]' }])
    })

    test('T26 a result over 64 KiB is cut; a module client\'s result of the same size is not', async () => {
        await store(streamable([{ type: 'text', text: 'x'.repeat(70_000) }]))
        const pluginMcp = await import('../pluginmcp')
        await pluginMcp.registerMCPModule({ identifier: 'plugin:big', name: 'big', version: '1', description: 'd' }, async () => [], async () => [{ type: 'text', text: 'y'.repeat(70_000) }])

        const capped = await mcp.callMCPTool('echo', {}, { mcpURL: WS_URL, toolLoop })
        const uncapped = await mcp.callMCPTool('big', {}, { mcpURL: 'plugin:big', toolLoop })

        expect(capped).toHaveLength(1)
        expect(new TextEncoder().encode(capped[0].type === 'text' ? capped[0].text : '').length).toBeLessThanOrEqual(64 * 1024)
        expect(uncapped).toEqual([{ type: 'text', text: 'y'.repeat(70_000) }])
    })

    test('the user\'s own result size decides where a result is cut', async () => {
        const { MCP_LIMIT_DEFAULTS, resetMcpLimitsForTests, setMcpLimit } = await import('../mcpLimits')
        await setMcpLimit('resultKiB', 2)
        try {
            await store(streamable([{ type: 'text', text: 'x'.repeat(70_000) }]))
            const cut = textOf(await mcp.callMCPTool('echo', {}, { mcpURL: WS_URL, toolLoop }))
            expect(new TextEncoder().encode(cut).length).toBeLessThanOrEqual(2 * 1024)
            expect(cut.length).toBeGreaterThan(1024)
        } finally {
            await setMcpLimit('resultKiB', MCP_LIMIT_DEFAULTS.resultKiB)
            resetMcpLimitsForTests()
        }
    })

    test('T54 after an edit or removal the old URL is found nowhere: zero sends, and no client is created in its place', async () => {
        await store(streamable([{ type: 'text', text: 'pong' }]))
        const before = calls.length
        runClients.invalidateServerClients(ENTRY)

        const answer = await mcp.callMCPTool('echo', {}, { mcpURL: WS_URL, toolLoop })

        expect(textOf(answer)).toBe('Tool echo was not run: its server was changed or removed during this reply. Start a new reply to use it.')
        expect(calls).toHaveLength(before)
        expect(Object.keys(mcp.MCPs)).toEqual([])
    })

    test('a call with no run (the Playground) finds nothing even while the run holds the client', async () => {
        await store(streamable([{ type: 'text', text: 'pong' }]))
        const before = calls.length

        const answer = await mcp.callMCPToolByUser(WS_URL, 'echo', {})

        expect(textOf(answer)).toBe('Tool echo not found on any MCP')
        expect(calls).toHaveLength(before)
    })

    test('a stdio URL and a malformed one find nothing', async () => {
        await store(streamable([{ type: 'text', text: 'pong' }]))
        const before = calls.length

        const stdio = await mcp.callMCPTool('echo', {}, { mcpURL: `wsmcp:stdio/${ENTRY}/${'a'.repeat(64)}`, toolLoop })
        const bad = await mcp.callMCPTool('echo', {}, { mcpURL: 'wsmcp:http/srv-1/short', toolLoop })

        // Neither URL is in the run's advertised set, so the gate refuses both before any dispatch.
        expect(textOf(stdio)).toBe('Tool echo is not available.')
        expect(textOf(bad)).toBe('Tool echo is not available.')
        expect(calls).toHaveLength(before)
    })

    test('T64e a call waiting for its SSE event ends when the client closes, and nothing is sent afterwards', async () => {
        await store(silentSse())
        const pending = mcp.callMCPTool('echo', {}, { mcpURL: WS_URL, toolLoop })
        await vi.waitFor(() => expect(calls.some((call) => call.body?.includes('tools/call'))).toBe(true))
        const sent = calls.length

        runClients.invalidateServerClients(ENTRY)
        const answer = await pending

        expect(textOf(answer)).toBe('Error calling echo: the server connection was closed.')
        expect(calls).toHaveLength(sent)
    })

    test('T82 a workspace deleted while the call waits for the private-network read: nothing is sent and the call ends as closed; another workspace\'s run still sends', async () => {
        const other = newToolLoop(new AbortController().signal)
        other.workspace = { id: WS2 }
        other.advertised = toolLoop.advertised
        runClients.beginRunServerClients(other, WS2)
        let held = false
        let reached = false
        let release = () => { }
        const gate = new Promise<void>((resolve) => { release = resolve })
        await store(streamable([{ type: 'text', text: 'pong' }]), async () => {
            if (held) {
                reached = true
                await gate
            }
            return false
        })
        await store(streamable([{ type: 'text', text: 'pong' }]), async () => false, { loop: other, ws: WS2 })
        const toolCalls = () => calls.filter((call) => call.body?.includes('tools/call')).length
        held = true

        const pending = mcp.callMCPTool('echo', {}, { mcpURL: WS_URL, toolLoop })
        // The window is reached before the deletion: a call that never got here cannot pass this test by accident.
        await vi.waitFor(() => expect(reached).toBe(true))
        expect(toolCalls()).toBe(0)
        expect(deleteWorkspace(WS)).toBe(true)
        release()
        const answer = await pending

        expect(textOf(answer)).toBe('Error calling echo: the server connection was closed.')
        expect(toolCalls()).toBe(0)
        const survivor = await mcp.callMCPTool('echo', {}, { mcpURL: WS_URL, toolLoop: other })
        expect(textOf(survivor)).toBe('pong')
        expect(toolCalls()).toBe(1)
        runClients.endRunServerClients(other)
    })

    test('a Stop while the call waits ends it as stopped', async () => {
        await store(silentSse())
        const pending = mcp.callMCPTool('echo', {}, { mcpURL: WS_URL, toolLoop })
        await vi.waitFor(() => expect(calls.some((call) => call.body?.includes('tools/call'))).toBe(true))

        controller.abort()
        const answer = await pending

        expect(textOf(answer)).toBe('Stopped before echo ran.')
        expect(runClients.getRunServerClient(toolLoop, WS_URL)).toBeNull()
    })
})

describe('T38 (CG) an attended call keeps its own text and outcome', () => {
    const reply = (onCall: (call: Call, id: string | undefined) => Response | Promise<Response>): Reply => (call) => {
        const { id, method } = parse(call)
        if (id !== undefined && method === 'tools/call') {
            return onCall(call, id)
        }
        return streamable([])(call)
    }

    async function run(server: Reply) {
        await store(server)
        const steps: string[] = []
        toolLoop.onStep = (step) => { steps.push(step.outcome) }
        const answer = await mcp.callMCPTool('echo', {}, { mcpURL: WS_URL, toolLoop })
        return { text: textOf(answer), steps }
    }

    test('an isError result is its content, counted as ran', async () => {
        const got = await run(reply((_call, id) => json({ jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: 'broke' }] } })))

        expect(got).toEqual({ text: 'broke', steps: ['ran'] })
    })

    test('a throw is the client\'s own error text and an error step', async () => {
        const got = await run(reply(() => { throw new TypeError('down') }))

        expect(got).toEqual({ text: 'Error calling echo: {"code":500,"message":"Internal Error"}', steps: ['error'] })
    })

    test('a 401 JSON body without an error member is an empty result counted as ran', async () => {
        const got = await run(reply(() => new Response(JSON.stringify({ message: 'denied' }), { status: 401, headers: { 'Content-Type': 'application/json' } })))

        expect(got).toEqual({ text: '', steps: ['ran'] })
    })

    test('a call slower than the unattended limit is still waited for', async () => {
        let release: () => void = () => { }
        const held = new Promise<void>((resolve) => { release = resolve })
        await store(reply(async (_call, id) => {
            await held
            return json({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'late' }] } })
        }))
        vi.useFakeTimers()
        try {
            let answer: string | null = null
            const pending = mcp.callMCPTool('echo', {}, { mcpURL: WS_URL, toolLoop }).then((value) => { answer = textOf(value) })
            await vi.advanceTimersByTimeAsync(600_000)
            expect(answer).toBeNull()
            release()
            await vi.advanceTimersByTimeAsync(1)
            await pending
            expect(answer).toBe('late')
        } finally {
            vi.useRealTimers()
        }
    })
})
