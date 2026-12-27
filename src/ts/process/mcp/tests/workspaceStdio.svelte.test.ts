/**
 * The programs of the workspaces' stdio servers (`workspaceStdio.ts`, `stdioSpawn.ts`, the stdio branch of `callMCPTool`):
 * one process per workspace and server definition, consent per workspace and spawn hash, one ending rule for every way a
 * program or a start ends, and no path from the module registry to any of it.
 *
 * Real: the owner, the spawn body (ping loop, abort listener, kill), the admission and approval store, the audit, the
 * run clients, the record and ref writers (`addServerRecord`, `writeServerRecord`, `enableMcpServer`, `removeMcpServer`),
 * `resolveWorkspaceStdio`, `mcp.ts`. MOCKED: the shell plugin (a newline framed recording child that answers each ping, with deferrable
 * `spawn()`, `close` events and rejecting `kill`), the MCP client (a recording fake whose handshake, listing and call can
 * be held), the prompt, the key reader, the approvals' byte store (in memory), platform and alerts. Nothing here says
 * anything about a native process: a mocked `kill` count proves only that `kill()` was called.
 *
 * Tests whose title starts with `guard:` pass with or without the change and pin behaviour that must be preserved.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../storage/database.svelte'
import type { ByteStore } from '../../../storage/store/contract'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import type { ToolStep } from '../../request/toolLoop'
import type { ShellModule } from '../stdioSpawn'
import '../../../polyfill'

//#region module mocks

type Gate = { promise: Promise<void>, resolve: () => void }

const h = vi.hoisted(() => ({
    /** Prompt texts of the stdio consent, in order. */
    prompts: [] as string[],
    /** The answer of every consent prompt; `null` leaves a prompt open until `open` is answered. */
    auto: true as boolean | null,
    open: [] as Array<(answer: boolean) => void>,
    /** Runs when a prompt opens. */
    onPrompt: null as null | (() => void),
    /** Runs when the approval log is written. */
    onAudit: null as null | (() => void),
    store: null as ByteStore | null,
    /** Values of the secret slots by carrier id; the key reader returns them. */
    values: new Map<string, string>(),
    keyReads: [] as string[],
}))

const gate = (): Gate => {
    let resolve = () => {}
    const promise = new Promise<void>((done) => { resolve = done })
    return { promise, resolve }
}

type Child = {
    command: string
    args: string[]
    env: Record<string, string> | undefined
    writes: string[]
    /** Writes that were not one message plus `\n`. */
    violations: string[]
    killed: number
    closeHandlers: Array<() => void>
    onLine: ((line: string) => void) | null
}

const rig = vi.hoisted(() => ({
    children: [] as Child[],
    /** Whether a new child answers its pings. */
    pong: true,
    /** `spawn()` waits for this gate. */
    spawnGate: null as null | { promise: Promise<void>, resolve: () => void },
    /** `spawn()` never returns. */
    spawnNever: false,
    /** `kill()` returns a rejected promise. */
    killRejects: false,
    /** A `write` after a kill rejects. */
    writeRejectsAfterKill: false,
    created: 0,
}))

const fc = vi.hoisted(() => ({
    made: [] as Array<{ url: string, index: number, destroyed: number }>,
    holdHandshake: false,
    holdCalls: false,
    holdList: false,
    handshakeGates: [] as Array<{ promise: Promise<void>, resolve: () => void }>,
    callGates: [] as Array<{ promise: Promise<void>, resolve: () => void }>,
    listGates: [] as Array<{ promise: Promise<void>, resolve: () => void }>,
    calls: [] as Array<{ client: number, name: string }>,
    newGate: (): { promise: Promise<void>, resolve: () => void } => {
        let resolve = () => {}
        const promise = new Promise<void>((done) => { resolve = done })
        return { promise, resolve }
    },
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../platform', () => ({ isTauri: true, isNodeServer: false }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()),
    isAndroidTransport: () => false,
}))
vi.mock('../../../storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('../../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../globalApi.svelte', () => ({ fetchNative: vi.fn(), globalFetch: vi.fn(), openURL: vi.fn() }))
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
        const display = `${view.details}

${view.question}`
        h.prompts.push(display ?? '')
        h.onPrompt?.()
        const yes = h.auto !== null ? h.auto : await new Promise<boolean>((resolve) => { h.open.push(resolve) })
        return yes ? 'remember' : 'decline'
    }),
    alertConfirm: vi.fn(async (message: string) => {
        h.prompts.push(message)
        h.onPrompt?.()
        if (h.auto !== null) {
            return h.auto
        }
        return await new Promise<boolean>((resolve) => { h.open.push(resolve) })
    }),
    alertClear: vi.fn(), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(), waitUnreadNotice: vi.fn(async () => {}),
}))

vi.mock('../../../util', () => ({ sleep: async () => {} }))

vi.mock('../../../connections/keyAccess', () => ({
    connectionKey: async (carrier: { id: string }) => {
        h.keyReads.push(carrier.id)
        return h.values.get(carrier.id) ?? ''
    },
}))

vi.mock('../toolAudit', async (importOriginal) => {
    const original = await importOriginal<typeof import('../toolAudit')>()
    return {
        ...original,
        auditSpawnDecision: (...args: Parameters<typeof original.auditSpawnDecision>) => {
            const result = original.auditSpawnDecision(...args)
            h.onAudit?.()
            return result
        },
    }
})

vi.mock('@tauri-apps/plugin-shell', async () => {
    const { createSdkStdin, stdoutEvents } = await import('./stdioFraming')
    return {
        Command: {
            create: (command: string, args: string[], options?: { env?: Record<string, string> }) => {
                const child: Child = { command, args, env: options?.env, writes: [], violations: [], killed: 0, closeHandlers: [], onLine: null }
                rig.children.push(child)
                rig.created++
                // The program reads its input like the SDK server: newline framed; its pong is a stdout line.
                const stdin = createSdkStdin((message) => {
                    if (message.method === 'ping' && rig.pong) {
                        for (const event of stdoutEvents({ jsonrpc: '2.0', id: message.id, result: {} }, '\n')) {
                            child.onLine?.(event)
                        }
                    }
                }, (data) => { child.violations.push(data) })
                return {
                    stdout: { on: (_event: string, callback: (line: string) => void) => { child.onLine = callback } },
                    on: (event: string, callback: () => void) => { if (event === 'close') { child.closeHandlers.push(callback) } },
                    spawn: async () => {
                        if (rig.spawnNever) {
                            await new Promise<void>(() => {})
                        }
                        if (rig.spawnGate) {
                            await rig.spawnGate.promise
                        }
                        return {
                            write: async (data: string) => {
                                child.writes.push(data)
                                if (rig.writeRejectsAfterKill && child.killed > 0) {
                                    throw new Error('write after kill')
                                }
                                stdin.write(data)
                            },
                            kill: () => {
                                child.killed++
                                return rig.killRejects ? Promise.reject(new Error('kill failed')) : Promise.resolve()
                            },
                        }
                    },
                }
            },
        },
    }
})

vi.mock('../mcplib', async (importOriginal) => {
    const orig = await importOriginal<Record<string, unknown>>()
    class FakeMCPClient {
        url: string
        index: number
        destroyed = 0
        serverInfo = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1' } }
        onDestroy: (() => void) | null = null
        customTransport: { send: (message: unknown) => void | Promise<void> } | null = null
        constructor(url: string) {
            this.url = url
            this.index = fc.made.length
            fc.made.push(this)
        }
        async checkHandshake() {
            if (fc.holdHandshake) {
                const held = fc.newGate()
                fc.handshakeGates.push(held)
                await held.promise
            }
            return this.serverInfo
        }
        async getToolList() {
            if (fc.holdList) {
                const held = fc.newGate()
                fc.listGates.push(held)
                await held.promise
            }
            return [{ name: 'echo', description: '', inputSchema: { type: 'object', properties: {} } }]
        }
        async callTool(name: string, args: unknown) {
            fc.calls.push({ client: this.index, name })
            if (fc.holdCalls) {
                const held = fc.newGate()
                fc.callGates.push(held)
                await held.promise
            }
            await this.customTransport?.send({ jsonrpc: '2.0', id: 'call', method: 'tools/call', params: { name, arguments: args } })
            return [{ type: 'text', text: 'ok' }]
        }
        destroy() {
            this.destroyed++
            this.onDestroy?.()
        }
    }
    return { ...orig, MCPClient: FakeMCPClient }
})

//#endregion

//#region fixtures

const CANARY = 'canary-secret-s1'
const KEY = 'consent/mcp-stdio-approvals.json'

type Modules = {
    stores: typeof import('../../../stores.svelte')
    model: typeof import('../library/mcpServerModel.svelte')
    hash: typeof import('../library/mcpServerHash')
    config: typeof import('../../utility/workspace/workspaceConfig')
    workspaceModel: typeof import('../../utility/workspace/workspaceModel.svelte')
    clients: typeof import('../runServerClients')
    loop: typeof import('../../request/toolLoop')
    owner: typeof import('../workspaceStdio')
    mcp: typeof import('../mcp')
    approval: typeof import('../stdioApproval')
    audit: typeof import('../toolAudit')
    shell: ShellModule
}

let M: Modules
let seq = 0
const runs: Run[] = []

type Run = { ctl: AbortController, toolLoop: import('../../request/toolLoop').ToolLoopState, ws: string }

async function boot() {
    vi.resetModules()
    const stores = await import('../../../stores.svelte')
    const model = await import('../library/mcpServerModel.svelte')
    const hash = await import('../library/mcpServerHash')
    const config = await import('../../utility/workspace/workspaceConfig')
    // Imported after the reset, in the generation of `runServerClients`, so its invalidations move the counters the owner reads.
    const workspaceModel = await import('../../utility/workspace/workspaceModel.svelte')
    const clients = await import('../runServerClients')
    const loop = await import('../../request/toolLoop')
    const owner = await import('../workspaceStdio')
    await import('../../utility/runServerTools')
    const mcp = await import('../mcp')
    const approval = await import('../stdioApproval')
    const audit = await import('../toolAudit')
    const shell = await import('@tauri-apps/plugin-shell') as unknown as ShellModule
    M = { stores, model, hash, config, workspaceModel, clients, loop, owner, mcp, approval, audit, shell }
    ;(stores.DBState as unknown as { db: Database }).db = {
        utilityWorkspaces: [
            { id: 'w', name: 'WS A', createdAt: 1, files: [] },
            { id: 'x', name: 'WS B', createdAt: 1, files: [] },
        ],
    } as unknown as Database
}

function db(): Database {
    return (M.stores.DBState as unknown as { db: Database }).db
}

function recordOf(id: string) {
    const found = (db().utilityMcpServers as unknown as Array<import('../library/mcpServerRecord').McpServerRecord>).find((record) => record.id === id)
    if (found === undefined) {
        throw new Error(`no record ${id}`)
    }
    return found
}

/** A stdio record with one plain env entry and one secret env slot, enabled in both workspaces. */
function addStdio(id = 'srv', workspaces: string[] = ['w', 'x']) {
    const result = M.model.addServerRecord(
        { kind: 'stdio', name: 'Local', command: 'npx', args: ['-y', 'pkg'], env: [['MODE', 'fast']], slots: [{ slot: 'API_TOKEN', use: 'env' }] },
        { newId: () => id, newRev: () => (++seq).toString(16).padStart(32, '0'), now: () => 1 },
    )
    if (result.ok === false) {
        throw new Error(`fixture refused: ${result.reason}`)
    }
    h.values.set(`mcp:${id}:API_TOKEN`, CANARY)
    for (const ws of workspaces) {
        const enabled = M.config.enableMcpServer(ws, id, 1)
        if (enabled.ok === false) {
            throw new Error(`enable refused: ${enabled.reason}`)
        }
    }
}

const urlOf = (id = 'srv') => `wsmcp:stdio/${id}/${M.hash.defHash(recordOf(id))}`

/** A run bound to workspace `ws`: its loop state advertises `method` of the server, and its client set exists. */
function startRun(ws = 'w', id = 'srv', method = 'echo'): Run {
    const ctl = new AbortController()
    const toolLoop = M.loop.newToolLoop(ctl.signal)
    toolLoop.workspace = { id: ws }
    toolLoop.advertised = new Set([M.loop.advertisedToolKey(method, urlOf(id))])
    M.clients.beginRunServerClients(toolLoop, ws)
    const run = { ctl, toolLoop, ws }
    runs.push(run)
    return run
}

const keySeam = async (carrier: { id: string }) => {
    h.keyReads.push(carrier.id)
    return h.values.get(carrier.id) ?? ''
}

function seams(over: Partial<import('../workspaceStdio').WorkspaceStdioSeams> = {}) {
    return { desktop: true, connectionKey: keySeam, ...over }
}

function call(run: Run, over: Partial<import('../workspaceStdio').WorkspaceStdioSeams> = {}, id = 'srv') {
    return M.owner.callWorkspaceStdio(urlOf(id), 'echo', { a: 1 }, run.toolLoop, seams(over))
}

function list(run: Run, over: Partial<import('../workspaceStdio').WorkspaceStdioSeams> = {}, budgetMs = 20_000, id = 'srv') {
    return M.owner.listWorkspaceStdio(urlOf(id), {
        toolLoop: run.toolLoop, workspaceId: run.ws, stamp: M.clients.readServerStamp(id, run.ws), budgetMs,
    }, seams(over))
}

async function flush() {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await new Promise((resolve) => setTimeout(resolve, 0))
}

/** Lets the pending microtasks of a fake-clock test run without moving the clock. */
async function settle() {
    await vi.advanceTimersByTimeAsync(0)
}

const closeChild = (index: number) => { for (const handler of rig.children[index].closeHandlers) { handler() } }
const textOf = (content: Array<{ type: string, text?: string }>) => content.map((part) => part.text ?? '').join('|')
const approvalsText = () => {
    const bytes = (h.store as MemoryByteStore).files.get(KEY)
    return bytes === undefined ? null : new TextDecoder().decode(bytes)
}

async function spawnEntries() {
    await M.audit.flushAudit()
    const all = await M.audit.listAudit()
    return all.filter((entry) => entry.tool === null && entry.ws !== null)
}

beforeEach(async () => {
    h.prompts.length = 0
    h.auto = true
    h.open.length = 0
    h.onPrompt = null
    h.onAudit = null
    h.values.clear()
    h.keyReads.length = 0
    h.store = createMemoryByteStore()
    rig.children.length = 0
    rig.pong = true
    rig.spawnGate = null
    rig.spawnNever = false
    rig.killRejects = false
    rig.writeRejectsAfterKill = false
    rig.created = 0
    fc.made.length = 0
    fc.holdHandshake = false
    fc.holdCalls = false
    fc.holdList = false
    fc.handshakeGates.length = 0
    fc.callGates.length = 0
    fc.listGates.length = 0
    fc.calls.length = 0
    runs.length = 0
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await boot()
    addStdio()
})

afterEach(async () => {
    vi.useRealTimers()
    for (const child of rig.children) {
        expect(child.violations).toEqual([])
    }
    for (const run of runs) {
        run.ctl.abort()
        M.clients.endRunServerClients(run.toolLoop)
    }
    M.owner.resetWorkspaceStdioForTests()
    await M.audit.flushAudit()
    vi.restoreAllMocks()
})

//#endregion

describe('a call starts the workspace program under consent', () => {
    test('T13c an advertised call starts the exact admitted spec, caps the result and is a ran step', async () => {
        const run = startRun()
        const steps: ToolStep[] = []
        run.toolLoop.onStep = (step) => { steps.push(step) }

        const answer = await M.mcp.callMCPTool('echo', { a: 1 }, { mcpURL: urlOf(), toolLoop: run.toolLoop })

        expect(textOf(answer)).toBe('ok')
        expect(rig.children).toHaveLength(1)
        expect(rig.children[0]).toMatchObject({ command: 'npx', args: ['-y', 'pkg'], env: { MODE: 'fast', API_TOKEN: CANARY } })
        expect(h.prompts).toHaveLength(1)
        expect(steps.map((step) => step.outcome)).toEqual(['ran'])
        expect(Object.keys(M.mcp.MCPs).filter((key) => key.startsWith('wsmcp:'))).toEqual([])
    })

    test('T13d a declined call says so, is a denied step that keeps the error counter, starts nothing and is not asked again', async () => {
        h.auto = false
        const run = startRun()
        run.toolLoop.consecutiveErrors = 1
        const steps: ToolStep[] = []
        run.toolLoop.onStep = (step) => { steps.push(step) }

        const first = await M.mcp.callMCPTool('echo', {}, { mcpURL: urlOf(), toolLoop: run.toolLoop })
        const second = await M.mcp.callMCPTool('echo', {}, { mcpURL: urlOf(), toolLoop: run.toolLoop })

        const declined = "echo was not run: the user declined to start this server's program. Do not retry it."
        expect(textOf(first)).toBe(declined)
        expect(textOf(second)).toBe(declined)
        expect(steps.map((step) => step.outcome)).toEqual(['denied', 'denied'])
        expect(run.toolLoop.consecutiveErrors).toBe(1)
        expect(rig.children).toHaveLength(0)
        expect(h.prompts).toHaveLength(1)
        expect(await spawnEntries()).toMatchObject([{ dec: 'deny', ws: 'w' }])
    })

    test('T13s a call while the approvals are sealed says so, is a refused step, asks and logs nothing; after the release it asks', async () => {
        const cleared = await M.approval.clearWorkspaceStdioApprovalsForRestore()
        if (!cleared.ok) { throw new Error('the clear failed') }
        const run = startRun()
        const steps: ToolStep[] = []
        run.toolLoop.onStep = (step) => { steps.push(step) }

        const answer = await M.mcp.callMCPTool('echo', {}, { mcpURL: urlOf(), toolLoop: run.toolLoop })

        expect(textOf(answer)).toBe("echo was not run: this server's program can't be started because the saved approvals can't be read on this page. Do not retry it.")
        expect(steps.map((step) => step.outcome)).toEqual(['refused'])
        expect(h.prompts).toHaveLength(0)
        expect(rig.children).toHaveLength(0)
        expect(await spawnEntries()).toEqual([])

        cleared.release()
        await call(run)
        expect(h.prompts).toHaveLength(1)
    })

    test('T13g a call whose program never answers its ping says the program did not start, is an error step, and logs the failure once without the secret', async () => {
        rig.pong = false
        const run = startRun()
        const steps: ToolStep[] = []
        run.toolLoop.onStep = (step) => { steps.push(step) }

        const answer = await M.mcp.callMCPTool('echo', {}, { mcpURL: urlOf(), toolLoop: run.toolLoop })

        expect(textOf(answer)).toBe('Error calling echo: the server program did not start.')
        expect(steps.map((step) => step.outcome)).toEqual(['error'])
        const warned = vi.mocked(console.warn).mock.calls.filter((args) => args[0] === 'MCP: a workspace server program did not start:')
        expect(warned).toHaveLength(1)
        expect(JSON.stringify(warned)).not.toContain(CANARY)
        expect(rig.children[0].killed).toBe(1)
    })

    test('T13e no prompt, no key read and no start for an unadvertised URL, a run without a workspace, another workspace, or an unbound listing', async () => {
        const run = startRun()
        const noWorkspace = startRun()
        noWorkspace.toolLoop.workspace = undefined
        const other = startRun('zz')
        const unbound = { ctl: new AbortController(), toolLoop: M.loop.newToolLoop(null), ws: 'w' }
        const unadvertised = await M.owner.callWorkspaceStdio(urlOf(), 'other_tool', {}, run.toolLoop, seams())

        expect(unadvertised).toEqual({ ok: false, why: 'changed' })
        expect(await call(noWorkspace)).toEqual({ ok: false, why: 'changed' })
        expect(await call(other)).toEqual({ ok: false, why: 'changed' })
        expect(await list(unbound)).toEqual({ kind: 'changed' })
        expect(h.prompts).toHaveLength(0)
        expect(h.keyReads).toEqual([])
        expect(rig.children).toHaveLength(0)
    })

    test('T13e live variant: with the workspace program live, an unadvertised call writes no tools/call to it', async () => {
        const run = startRun()
        expect(await call(run)).toMatchObject({ ok: true })
        const before = fc.calls.length
        const writes = rig.children[0].writes.length

        const answer = await M.owner.callWorkspaceStdio(urlOf(), 'other_tool', {}, run.toolLoop, seams())

        expect(answer).toEqual({ ok: false, why: 'changed' })
        expect(fc.calls).toHaveLength(before)
        expect(rig.children[0].writes).toHaveLength(writes)
    })

    test('T13e guard: the Playground and the module registry find no workspace stdio client; passes before and after', async () => {
        const run = startRun()
        await call(run)

        const answer = await M.mcp.callMCPToolByUser(urlOf(), 'echo', {})
        const meta = await M.mcp.getMCPMeta([urlOf()])

        expect(textOf(answer)).toBe('Tool echo not found on any MCP')
        expect(meta).toEqual({})
        expect(Object.keys(M.mcp.MCPs)).toEqual([])
    })

    test('T13f guard: a wsmcp:http URL gets no registry client; passes before and after', async () => {
        const meta = await M.mcp.getMCPMeta([`wsmcp:http/srv/${'a'.repeat(64)}`])

        expect(meta).toEqual({})
        expect(Object.keys(M.mcp.MCPs)).toEqual([])
    })
})

describe('the approval log and the secret', () => {
    test('T16w consent at call time writes the spawn entry of the workspace, accepted and declined, and never the secret', async () => {
        const run = startRun()
        await M.mcp.callMCPTool('echo', {}, { mcpURL: urlOf(), toolLoop: run.toolLoop })
        expect(await spawnEntries()).toMatchObject([{ dec: 'always', src: 'dialog', cap: 'stdio-call', srv: urlOf(), ws: 'w', tool: null }])

        await boot()
        addStdio()
        h.store = createMemoryByteStore()
        h.auto = false
        const again = startRun()
        await M.mcp.callMCPTool('echo', {}, { mcpURL: urlOf(), toolLoop: again.toolLoop })
        expect(await spawnEntries()).toMatchObject([{ dec: 'deny', ws: 'w', srv: urlOf() }])
    })

    test('T47c-r the secret reaches only the child environment: not the prompt, the audit, the result, the URL or the console', async () => {
        const run = startRun()
        const answer = await M.mcp.callMCPTool('echo', {}, { mcpURL: urlOf(), toolLoop: run.toolLoop })

        expect(rig.children[0].env?.API_TOKEN).toBe(CANARY)
        expect(h.prompts[0]).toContain('API_TOKEN')
        expect(h.prompts[0]).toContain('WS A')
        expect(h.prompts[0]).toContain('Local')
        expect(h.prompts[0]).not.toContain(CANARY)
        await M.audit.flushAudit()
        expect(JSON.stringify(await M.audit.listAudit())).not.toContain(CANARY)
        expect(JSON.stringify(answer)).not.toContain(CANARY)
        expect(urlOf()).not.toContain(CANARY)
        for (const spy of [console.log, console.warn, console.error]) {
            expect(JSON.stringify(vi.mocked(spy).mock.calls)).not.toContain(CANARY)
        }
    })

    test('T27b a Stop during the consent returns stopped before the answer; the answer after it stores the row, writes the entry and starts nothing', async () => {
        h.auto = null
        const run = startRun()
        const pending = call(run)
        await vi.waitFor(() => { expect(h.open).toHaveLength(1) })

        run.ctl.abort()
        expect(await pending).toEqual({ ok: false, why: 'stopped' })
        h.open[0](true)
        await flush()

        expect(approvalsText()).toContain('ws:w')
        expect(await spawnEntries()).toMatchObject([{ dec: 'always', ws: 'w' }])
        expect(rig.children).toHaveLength(0)
    })

    test('T27b a listing stopped during the consent returns stopped and starts nothing', async () => {
        h.auto = null
        const run = startRun()
        const pending = list(run)
        await vi.waitFor(() => { expect(h.open).toHaveLength(1) })

        run.ctl.abort()
        expect(await pending).toEqual({ kind: 'stopped' })
        h.open[0](true)
        await flush()

        expect(rig.children).toHaveLength(0)
        expect(await spawnEntries()).toMatchObject([{ dec: 'always', ws: 'w' }])
    })

    test('T-A8d off the desktop a bound listing returns desktop and asks, reads and starts nothing', async () => {
        const run = startRun()

        expect(await list(run, { desktop: false })).toEqual({ kind: 'desktop' })
        expect(h.prompts).toHaveLength(0)
        expect(h.keyReads).toEqual([])
        expect(rig.children).toHaveLength(0)
    })

    test('a listing returns the tools of the program', async () => {
        const run = startRun()

        const listing = await list(run)

        expect(listing).toMatchObject({ kind: 'tools', tools: [{ name: 'echo' }] })
        expect(rig.children).toHaveLength(1)
    })
})

describe('one process per workspace', () => {
    test('T55 B is asked on its own; a decline leaves A alone and an accept starts a second process of B', async () => {
        const a = startRun('w')
        expect(await call(a)).toMatchObject({ ok: true })
        h.auto = false
        const b = startRun('x')

        expect(await call(b)).toEqual({ ok: false, why: 'declined' })
        expect(rig.children).toHaveLength(1)
        expect(rig.children[0].killed).toBe(0)

        h.auto = true
        h.values.set('mcp:srv:API_TOKEN', 'secret-two')
        const second = startRun('x')
        expect(await call(second)).toMatchObject({ ok: true })
        expect(rig.children).toHaveLength(2)
        expect(rig.children[1].env?.API_TOKEN).toBe('secret-two')
        expect(rig.children[0].env?.API_TOKEN).toBe(CANARY)
        expect(rig.children[0].killed).toBe(0)
    })

    test('T55p an unapproved B listing while A starts is asked and never joins A; its calls and A\'s write to their own child', async () => {
        const a = startRun('w')
        await call(a)
        await boot()
        addStdio()
        h.store = createMemoryByteStore()
        rig.children.length = 0
        fc.made.length = 0
        fc.calls.length = 0
        const first = startRun('w')
        h.auto = true
        fc.holdHandshake = true
        const aCall = call(first)
        await vi.waitFor(() => { expect(fc.handshakeGates).toHaveLength(1) })
        h.auto = null
        const b = startRun('x')
        const bCall = call(b)
        await vi.waitFor(() => { expect(h.open).toHaveLength(1) })

        fc.holdHandshake = false
        fc.handshakeGates[0].resolve()
        expect(await aCall).toMatchObject({ ok: true })
        expect(rig.children).toHaveLength(1)

        h.open[0](true)
        expect(await bCall).toMatchObject({ ok: true })
        expect(rig.children).toHaveLength(2)
        const toolCalls = (child: Child) => child.writes.filter((write) => write.includes('tools/call')).length
        expect(toolCalls(rig.children[0])).toBe(1)
        expect(toolCalls(rig.children[1])).toBe(1)
    })

    test('T60k a disable in B ends only B: B\'s in-flight call gets the stopped-program result, A\'s completes and A stays live; an unscoped edit then ends A', async () => {
        const a = startRun('w')
        const b = startRun('x')
        expect(await call(a)).toMatchObject({ ok: true })
        expect(await call(b)).toMatchObject({ ok: true })
        fc.holdCalls = true
        const aCall = call(a)
        const bCall = call(b)
        await vi.waitFor(() => { expect(fc.callGates).toHaveLength(2) })

        const workspace = (db().utilityWorkspaces ?? []).find((item) => item.id === 'x')
        const refs = (workspace?.config as unknown as { enabledMcp: unknown[] }).enabledMcp
        expect(M.config.removeMcpServer('x', 0, refs[0]).ok).toBe(true)

        expect(await bCall).toEqual({ ok: false, why: 'ended' })
        expect(rig.children[1].killed).toBe(1)
        expect(rig.children[0].killed).toBe(0)
        fc.holdCalls = false
        fc.callGates[0].resolve()
        expect(await aCall).toMatchObject({ ok: true })

        M.clients.invalidateServerClients('srv')
        expect(rig.children[0].killed).toBe(1)
    })
})

describe('joining one start', () => {
    test('T27d a joined run keeps the program when the run that started it stops after the program started', async () => {
        rig.spawnGate = gate()
        const a1 = startRun()
        const a2 = startRun()
        const first = call(a1)
        await vi.waitFor(() => { expect(rig.children).toHaveLength(1) })
        const second = call(a2)
        await flush()

        a1.ctl.abort()
        rig.spawnGate.resolve()

        expect(await first).toEqual({ ok: false, why: 'stopped' })
        expect(await second).toMatchObject({ ok: true })
        expect(rig.children).toHaveLength(1)
        expect(rig.children[0].killed).toBe(0)
    })

    test('T27f a joined run still gets the program when the run that started it stops inside the shell loading', async () => {
        const loading = gate()
        const a1 = startRun()
        const a2 = startRun()
        const first = call(a1, { loadShell: async () => { await loading.promise; return M.shell } })
        await vi.waitFor(() => { expect(h.prompts).toHaveLength(1) })
        await flush()
        const second = call(a2)
        await flush()

        a1.ctl.abort()
        loading.resolve()

        expect(await first).toEqual({ ok: false, why: 'stopped' })
        expect(await second).toMatchObject({ ok: true })
        expect(rig.children).toHaveLength(1)
    })

    test('T66c the sole waiter stopping inside the shell loading starts nothing and leaves no entry', async () => {
        const run = startRun()

        const result = await call(run, { loadShell: async () => { run.ctl.abort(); return M.shell } })

        expect(result).toEqual({ ok: false, why: 'stopped' })
        expect(rig.children).toHaveLength(0)
        const next = startRun()
        expect(await call(next)).toMatchObject({ ok: true })
        expect(rig.children).toHaveLength(1)
    })
})

describe('every end', () => {
    test('T60 an edit, a removal and a scoped disable each end the program once; a disable then re-enable starts it again from the stored row', async () => {
        const run = startRun()
        await call(run)

        const refsOf = () => (((db().utilityWorkspaces ?? []).find((item) => item.id === 'w')?.config) as unknown as { enabledMcp: unknown[] }).enabledMcp
        expect(M.config.removeMcpServer('w', 0, refsOf()[0]).ok).toBe(true)
        expect(rig.children[0].killed).toBe(1)
        expect(M.config.enableMcpServer('w', 'srv', 1).ok).toBe(true)
        const again = startRun()
        expect(await call(again)).toMatchObject({ ok: true })
        expect(rig.children).toHaveLength(2)
        expect(h.prompts).toHaveLength(1)

        expect(M.model.writeServerRecord('srv', { args: ['-y', 'other'] }, 'user-edit').ok).toBe(true)
        expect(rig.children[1].killed).toBe(1)

        const cleared = await M.approval.clearWorkspaceStdioApprovalsForRestore()
        if (!cleared.ok) { throw new Error('the clear failed') }
        cleared.release()
        M.config.enableMcpServer('w', 'srv', 1)
        const refresh = startRun()
        await call(refresh).catch(() => undefined)
        expect(h.prompts).toHaveLength(2)
    })

    test('T60 a re-enable during a doomed start is a new start; the doomed child\'s late close removes nothing of the second entry', async () => {
        fc.holdHandshake = true
        const first = startRun()
        const doomed = call(first)
        await vi.waitFor(() => { expect(fc.handshakeGates).toHaveLength(1) })
        const refs = (((db().utilityWorkspaces ?? []).find((item) => item.id === 'w')?.config) as unknown as { enabledMcp: unknown[] }).enabledMcp
        M.config.removeMcpServer('w', 0, refs[0])
        expect(await doomed).toEqual({ ok: false, why: 'changed' })
        M.config.enableMcpServer('w', 'srv', 1)

        const second = startRun()
        const relist = call(second)
        await vi.waitFor(() => { expect(fc.handshakeGates).toHaveLength(2) })
        fc.holdHandshake = false
        fc.handshakeGates[1].resolve()
        expect(await relist).toMatchObject({ ok: true })
        expect(rig.children).toHaveLength(2)
        expect(rig.children[0].killed).toBe(1)

        closeChild(0)
        const third = startRun()
        expect(await call(third)).toMatchObject({ ok: true })
        expect(rig.children).toHaveLength(2)
    })

    test('T60b an in-flight call when the program is killed returns the stopped-program result before any Stop', async () => {
        const run = startRun()
        await call(run)
        fc.holdCalls = true
        const pending = M.mcp.callMCPTool('echo', {}, { mcpURL: urlOf(), toolLoop: run.toolLoop })
        await vi.waitFor(() => { expect(fc.callGates).toHaveLength(1) })

        M.clients.invalidateServerClients('srv')

        expect(textOf(await pending)).toBe('Error calling echo: the server program stopped.')
    })

    test('T60c a program that exits on its own leaves no entry, settles the in-flight call and restarts without a prompt', async () => {
        const run = startRun()
        await call(run)
        fc.holdCalls = true
        const pending = call(run)
        await vi.waitFor(() => { expect(fc.callGates).toHaveLength(1) })

        closeChild(0)
        expect(await pending).toEqual({ ok: false, why: 'ended' })
        fc.holdCalls = false
        expect(await call(run)).toMatchObject({ ok: true })
        expect(rig.children).toHaveLength(2)
        expect(h.prompts).toHaveLength(1)
    })

    test('T60e an exit in the same tick as the handshake reply registers nothing and kills the program once', async () => {
        fc.holdHandshake = true
        const run = startRun()
        const pending = call(run)
        await vi.waitFor(() => { expect(fc.handshakeGates).toHaveLength(1) })

        fc.holdHandshake = false
        fc.handshakeGates[0].resolve()
        closeChild(0)

        expect(await pending).toEqual({ ok: false, why: 'failed' })
        expect(rig.children[0].killed).toBe(1)
        expect(await call(startRun())).toMatchObject({ ok: true })
        expect(rig.children).toHaveLength(2)
    })

    test.each(Array.from({ length: 14 }, (_unused, depth) => depth))('T66 an invalidation landing %i microtasks after the handshake reply leaves no live entry and no reuse of a dead client', async (depth) => {
        fc.holdHandshake = true
        const run = startRun()
        const pending = call(run)
        await vi.waitFor(() => { expect(fc.handshakeGates).toHaveLength(1) })

        const hop = (left: number) => {
            if (left === 0) {
                M.clients.invalidateServerClients('srv')
            }
            else {
                queueMicrotask(() => hop(left - 1))
            }
        }
        fc.holdHandshake = false
        fc.handshakeGates[0].resolve()
        queueMicrotask(() => hop(depth))
        await pending
        await flush()

        expect(rig.children[0].killed).toBe(1)
        expect(await call(startRun())).toMatchObject({ ok: true })
        expect(rig.children).toHaveLength(2)
    })

    test('T66 an invalidation scoped to another workspace leaves the start alone', async () => {
        fc.holdHandshake = true
        const run = startRun()
        const pending = call(run)
        await vi.waitFor(() => { expect(fc.handshakeGates).toHaveLength(1) })

        M.clients.invalidateServerClients('srv', { workspaceId: 'x' })
        fc.holdHandshake = false
        fc.handshakeGates[0].resolve()

        expect(await pending).toMatchObject({ ok: true })
        expect(rig.children[0].killed).toBe(0)
    })

    test('T83a a workspace deleted while a call waits for a secret read: the live program is killed and no tools/call reaches it', async () => {
        const run = startRun()
        expect(await call(run)).toMatchObject({ ok: true })
        const callsBefore = fc.calls.length
        let reached = false
        let release = () => { }
        const gate = new Promise<void>((resolve) => { release = resolve })

        const pending = call(run, { connectionKey: async (carrier) => { reached = true; await gate; return await keySeam(carrier) } })
        // The deletion lands inside the window: a call that never reached it cannot pass by accident.
        await vi.waitFor(() => { expect(reached).toBe(true) })
        expect(M.workspaceModel.deleteWorkspace('w')).toBe(true)
        release()

        expect(await pending).toEqual({ ok: false, why: 'changed' })
        expect(fc.calls).toHaveLength(callsBefore)
        expect(rig.children[0].killed).toBe(1)
        // No second program was started.
        expect(rig.children).toHaveLength(1)
    })

    test('T83b a workspace deleted while the consent is open: the accepted consent starts nothing and sends no tools/call', async () => {
        const run = startRun()
        h.onPrompt = () => { M.workspaceModel.deleteWorkspace('w') }

        const result = await call(run)

        expect(h.prompts).toHaveLength(1)
        expect(result).toEqual({ ok: false, why: 'changed' })
        expect(rig.children).toHaveLength(0)
        expect(fc.calls).toEqual([])
    })

    test('T54c a server disabled and enabled again within the reply is refused at the gate: no consent, no program', async () => {
        const run = startRun()
        const refs = (((db().utilityWorkspaces ?? []).find((item) => item.id === 'w')?.config) as unknown as { enabledMcp: unknown[] }).enabledMcp
        expect(M.config.removeMcpServer('w', 0, refs[0]).ok).toBe(true)
        expect(M.config.enableMcpServer('w', 'srv', 1).ok).toBe(true)

        const answer = await M.mcp.callMCPTool('echo', {}, { mcpURL: urlOf(), toolLoop: run.toolLoop })

        expect(textOf(answer)).toBe('Tool echo was not run: its server was changed or removed during this reply. Start a new reply to use it.')
        expect(rig.created).toBe(0)
        expect(h.prompts).toHaveLength(0)
        expect(fc.calls).toEqual([])
    })

    test('T66b (i) an edit inside the shell loading, or inside the consent, starts nothing', async () => {
        const run = startRun()
        const viaShell = await call(run, { loadShell: async () => { M.model.writeServerRecord('srv', { args: ['-y', 'edited'] }, 'user-edit'); return M.shell } })
        expect(viaShell.ok).toBe(false)
        expect(rig.children).toHaveLength(0)

        await boot()
        addStdio()
        h.store = createMemoryByteStore()
        h.prompts.length = 0
        const other = startRun()
        h.onPrompt = () => { M.model.writeServerRecord('srv', { args: ['-y', 'edited'] }, 'user-edit') }
        const viaPrompt = await call(other)
        expect(viaPrompt).toEqual({ ok: false, why: 'changed' })
        expect(rig.children).toHaveLength(0)
    })

    test('T66b (ii) a record replaced by one with a new rev and no invalidation inside the shell loading starts nothing', async () => {
        const run = startRun()
        const result = await call(run, {
            loadShell: async () => {
                const list = db().utilityMcpServers as unknown as Array<Record<string, unknown>>
                list[0] = { ...list[0], rev: 'f'.repeat(32) }
                return M.shell
            },
        })

        expect(result.ok).toBe(false)
        expect(rig.children).toHaveLength(0)
    })

    test('T66d a record replaced with no invalidation while a new consent is open leaves the live program alone and starts nothing', async () => {
        const run = startRun()
        await call(run)
        h.values.set('mcp:srv:API_TOKEN', 'secret-two')
        h.auto = null
        const pending = call(run)
        await vi.waitFor(() => { expect(h.open).toHaveLength(1) })

        const list = db().utilityMcpServers as unknown as Array<Record<string, unknown>>
        list[0] = { ...list[0], rev: 'f'.repeat(32) }
        h.open[0](true)

        expect(await pending).toEqual({ ok: false, why: 'changed' })
        expect(rig.children).toHaveLength(1)
        expect(rig.children[0].killed).toBe(0)
    })

    test('T66h a changed secret with no invalidation asks again, ends the old process and starts the new one with the new value', async () => {
        const run = startRun()
        await call(run)
        h.values.set('mcp:srv:API_TOKEN', 'secret-two')

        expect(await call(run)).toMatchObject({ ok: true })

        expect(h.prompts).toHaveLength(2)
        expect(rig.children).toHaveLength(2)
        expect(rig.children[0].killed).toBe(1)
        expect(rig.children[1].env?.API_TOKEN).toBe('secret-two')
    })
})

describe('the restore seal ends the programs', () => {
    test('T59s a restore seal kills the live program; a call afterwards is the sealed result and writes no tools/call', async () => {
        const run = startRun()
        await call(run)
        const writes = rig.children[0].writes.length

        const cleared = await M.approval.clearWorkspaceStdioApprovalsForRestore()
        expect(cleared.ok).toBe(true)

        expect(rig.children[0].killed).toBe(1)
        expect(await call(run)).toEqual({ ok: false, why: 'sealed' })
        expect(rig.children[0].writes).toHaveLength(writes)
        expect(fc.calls).toHaveLength(1)
    })

    test('T59k (i) a seal inside the shell loading starts nothing and every joined waiter is sealed', async () => {
        const loading = gate()
        const a1 = startRun()
        const a2 = startRun()
        const first = call(a1, { loadShell: async () => { await loading.promise; void M.approval.clearWorkspaceStdioApprovalsForRestore(); return M.shell } })
        await vi.waitFor(() => { expect(h.prompts).toHaveLength(1) })
        await flush()
        const second = list(a2)
        await flush()

        loading.resolve()

        expect(await first).toEqual({ ok: false, why: 'sealed' })
        expect(await second).toEqual({ kind: 'sealed' })
        expect(rig.children).toHaveLength(0)
    })

    test('T59k (ii) a seal during the handshake kills the program once, leaves no entry and the waiter is sealed', async () => {
        fc.holdHandshake = true
        const run = startRun()
        const pending = call(run)
        await vi.waitFor(() => { expect(fc.handshakeGates).toHaveLength(1) })

        await M.approval.clearWorkspaceStdioApprovalsForRestore()

        expect(await pending).toEqual({ ok: false, why: 'sealed' })
        expect(rig.children[0].killed).toBe(1)
    })

    test('T59k (iii) a seal with an in-flight call kills the program once and the call is sealed', async () => {
        const run = startRun()
        await call(run)
        fc.holdCalls = true
        const pending = call(run)
        await vi.waitFor(() => { expect(fc.callGates).toHaveLength(1) })

        await M.approval.clearWorkspaceStdioApprovalsForRestore()

        expect(await pending).toEqual({ ok: false, why: 'sealed' })
        expect(rig.children[0].killed).toBe(1)
    })

    test('T59k (iv) a clear whose write throws lifts the seal: the next call restarts under the unchanged row with no prompt', async () => {
        const run = startRun()
        await call(run)
        await vi.waitFor(() => { expect(approvalsText()).toContain('ws:w') })
        ;(h.store as MemoryByteStore).failWrite = (key) => (key === KEY ? new Error('disk full') : null)

        const cleared = await M.approval.clearWorkspaceStdioApprovalsForRestore()

        expect(cleared).toMatchObject({ ok: false })
        expect(rig.children[0].killed).toBe(1)
        expect(await call(run)).toMatchObject({ ok: true })
        expect(rig.children).toHaveLength(2)
        expect(h.prompts).toHaveLength(1)
    })

    test('T59e a seal between the admission and the start (the log write seals) starts nothing', async () => {
        h.onAudit = () => { void M.approval.clearWorkspaceStdioApprovalsForRestore() }
        const run = startRun()

        const result = await call(run)

        expect(result).toEqual({ ok: false, why: 'sealed' })
        expect(rig.children).toHaveLength(0)
    })
})

describe('bounded starts and idle', () => {
    test('T60f a program that never answers its ping is killed once, nothing is registered and the call fails', async () => {
        rig.pong = false
        const run = startRun()

        expect(await call(run)).toEqual({ ok: false, why: 'failed' })
        expect(rig.children[0].killed).toBe(1)
        rig.pong = true
        expect(await call(startRun())).toMatchObject({ ok: true })
        expect(rig.children).toHaveLength(2)
    })

    test('T61a a program that exits before the handshake reply fails the joined call before any Stop; the next call starts again', async () => {
        fc.holdHandshake = true
        const run = startRun()
        const pending = call(run)
        await vi.waitFor(() => { expect(fc.handshakeGates).toHaveLength(1) })

        closeChild(0)

        expect(await pending).toEqual({ ok: false, why: 'failed' })
        const didNotStart = vi.mocked(console.warn).mock.calls.filter((args) => String(args[0]).includes('did not start'))
        expect(didNotStart).toHaveLength(0)
        fc.holdHandshake = false
        expect(await call(startRun())).toMatchObject({ ok: true })
        expect(rig.children).toHaveLength(2)
    })

    test('T61b an invalidation during a hung handshake kills the program inside the invalidation and the waiter is changed', async () => {
        fc.holdHandshake = true
        const run = startRun()
        const pending = call(run)
        await vi.waitFor(() => { expect(fc.handshakeGates).toHaveLength(1) })

        M.clients.invalidateServerClients('srv')

        expect(rig.children[0].killed).toBe(1)
        expect(await pending).toEqual({ ok: false, why: 'changed' })
    })

    test('T61c a hung handshake with no exit ends at the first-start bound of 120 s: the joined call fails before Stop and the program is killed once', async () => {
        vi.useFakeTimers()
        fc.holdHandshake = true
        const run = startRun()
        const pending = call(run)
        await settle()
        await settle()
        expect(fc.handshakeGates).toHaveLength(1)
        let result: unknown = null
        void pending.then((value) => { result = value })

        await vi.advanceTimersByTimeAsync(119_999)
        expect(result).toBeNull()
        await vi.advanceTimersByTimeAsync(1)

        expect(await pending).toEqual({ ok: false, why: 'failed' })
        expect(rig.children[0].killed).toBe(1)
    })

    test('T61d a spawn that never returns ends at the first-start bound of 120 s: the joined call fails and a listing is timed out, before any Stop', async () => {
        vi.useFakeTimers()
        rig.spawnNever = true
        const a = startRun()
        const b = startRun()
        const callResult = call(a)
        await vi.waitFor(() => { expect(rig.children).toHaveLength(1) })
        const listResult = list(b, {}, 120_000)
        await settle()

        await vi.advanceTimersByTimeAsync(120_000)

        expect(await callResult).toEqual({ ok: false, why: 'failed' })
        expect(await listResult).toEqual({ kind: 'timedOut' })
        rig.spawnNever = false
        expect(await call(startRun())).toMatchObject({ ok: true })
        expect(rig.children).toHaveLength(2)
    })

    test('T61e an invalidation while spawn() is pending kills the child when spawn() returns, before any write', async () => {
        rig.spawnGate = gate()
        const run = startRun()
        const pending = call(run)
        await vi.waitFor(() => { expect(rig.children).toHaveLength(1) })

        M.clients.invalidateServerClients('srv')
        rig.spawnGate.resolve()
        await flush()

        expect(rig.children[0].killed).toBe(1)
        expect(rig.children[0].writes).toEqual([])
        expect(await pending).toEqual({ ok: false, why: 'changed' })
    })

    test('T60i idle: live at 29:59, ended at 30:00 with nothing in flight, restarted without a prompt; a call in flight across the mark is not ended', async () => {
        vi.useFakeTimers()
        const run = startRun()
        await call(run)
        const idle = M.owner.WORKSPACE_STDIO_IDLE_MS
        expect(idle).toBe(30 * 60 * 1000)

        await vi.advanceTimersByTimeAsync(idle - 1000)
        expect(rig.children[0].killed).toBe(0)
        await vi.advanceTimersByTimeAsync(1000)
        expect(rig.children[0].killed).toBe(1)

        expect(await call(run)).toMatchObject({ ok: true })
        expect(rig.children).toHaveLength(2)
        expect(h.prompts).toHaveLength(1)

        fc.holdCalls = true
        const pending = call(run)
        await vi.waitFor(() => { expect(fc.callGates).toHaveLength(1) })
        await vi.advanceTimersByTimeAsync(idle + 60_000)
        expect(rig.children[1].killed).toBe(0)
        fc.holdCalls = false
        fc.callGates[0].resolve()
        expect(await pending).toMatchObject({ ok: true })
        await vi.advanceTimersByTimeAsync(idle - 1000)
        expect(rig.children[1].killed).toBe(0)
        await vi.advanceTimersByTimeAsync(1000)
        expect(rig.children[1].killed).toBe(1)
    })
})

describe('no failure of a stop is left unobserved', () => {
    async function withUnhandled(body: () => Promise<void>) {
        const seen: unknown[] = []
        const onRejection = (reason: unknown) => { seen.push(reason) }
        process.on('unhandledRejection', onRejection)
        try {
            await body()
            await flush()
        }
        finally {
            process.off('unhandledRejection', onRejection)
        }
        expect(seen).toEqual([])
    }

    test('T-UR a rejecting kill and a rejecting late write end live, pending and closed programs with one warning each and no unhandled rejection', async () => {
        rig.killRejects = true
        rig.writeRejectsAfterKill = true
        await withUnhandled(async () => {
            const run = startRun()
            await call(run)
            fc.holdCalls = true
            const pending = call(run)
            await vi.waitFor(() => { expect(fc.callGates).toHaveLength(1) })
            M.clients.invalidateServerClients('srv')
            await pending
            fc.holdCalls = false

            fc.holdHandshake = true
            const second = startRun()
            const starting = call(second)
            await vi.waitFor(() => { expect(fc.handshakeGates).toHaveLength(1) })
            M.clients.invalidateServerClients('srv')
            await starting
            fc.holdHandshake = false

            const third = startRun()
            await call(third)
            closeChild(rig.children.length - 1)
        })
        const stopFailures = vi.mocked(console.warn).mock.calls.filter((args) => args[0] === 'MCP: a workspace server program could not be stopped')
        expect(stopFailures).toHaveLength(3)
    })
})

describe('a dispatch gate that turns to stop during the spawn consent', () => {
    test('(R) a call starts no program, sends no call and is a stopped step', async () => {
        let parked = false
        h.onPrompt = () => { parked = true }
        const run = startRun()
        run.toolLoop.dispatchGate = () => parked ? 'stop' : 'go'
        const steps: ToolStep[] = []
        run.toolLoop.onStep = (step) => { steps.push(step) }

        await M.mcp.callMCPTool('echo', { a: 1 }, { mcpURL: urlOf(), toolLoop: run.toolLoop })

        expect(h.prompts).toHaveLength(1)
        expect(rig.children).toHaveLength(0)
        expect(fc.calls).toEqual([])
        expect(steps.map((step) => step.outcome)).toEqual(['stopped'])
    })

    test('(G) a listing under the same gate still starts its program', async () => {
        let parked = false
        h.onPrompt = () => { parked = true }
        const run = startRun()
        run.toolLoop.dispatchGate = () => parked ? 'stop' : 'go'

        await list(run)

        expect(h.prompts).toHaveLength(1)
        expect(rig.children).toHaveLength(1)
    })
})