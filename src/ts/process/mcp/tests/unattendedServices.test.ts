// @vitest-environment happy-dom
/**
 * A call of a picked server in a run nobody watches, through the real `callMCPTool`, authorization, log and the run's own
 * server object. New rule, no pre-fix base: the port and its branch do not exist there.
 *
 * Real: `mcp.ts`, the authorization, the gate, the log, `createRunServices`, `MCPClient`, the transport, the record writers.
 * MOCKED: the scripted `fetch` that stands in for the server route, the capability read, the platform, the byte store (in
 * memory), the approval dialog (a spy that must stay unused) and alerts.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../storage/database.svelte'
import type { ByteStore } from '../../../storage/store/contract'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    state: { db: {} as unknown },
    asked: 0,
    logFails: false,
    logged: [] as string[],
    afterLog: null as ((dec: string) => void | Promise<void>) | null,
    /** The desktop app instead of a Node page. */
    desktop: false,
    /** Calls that reached a workspace's program. */
    workspaceCalls: 0,
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../stores.svelte', () => ({
    DBState: h.state, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
    CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
    HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
}))
vi.mock('../../../platform', () => ({ get isTauri() { return h.desktop }, get isNodeServer() { return !h.desktop } }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...await importOriginal<typeof import('../../../storage/tauriByteTransport')>(), isAndroidTransport: () => false }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => {}) }))
vi.mock('@tauri-apps/plugin-shell')
vi.mock('../workspaceStdio', async (importOriginal) => ({
    ...await importOriginal<typeof import('../workspaceStdio')>(),
    callWorkspaceStdio: vi.fn(async () => { h.workspaceCalls += 1; return { ok: false, why: 'failed' } }),
}))
// The real capability read imports the platform and the node storage modules on every request.
vi.mock(import('../../../network/untrustedFetch'), async (importOriginal) => ({
    ...await importOriginal(),
    nodeLibraryCaps: async () => (h.desktop ? null : { ok: true, workspace: true, libraryProxy: true, privateProxy: false, scheduleRunner: false, serverClockOffset: 0, workspaceUndo: 'default' }),
    nodeLibraryAvailable: async () => !h.desktop,
}))
vi.mock('../../../storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('../../../storage/database.svelte', () => ({ getDatabase: () => ({}) }))
vi.mock('../../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../alert', () => ({ alertError: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn(), alertConfirm: vi.fn(async () => false), waitUnreadNotice: vi.fn(async () => {}) }))
vi.mock('../../../alertPrompts', () => ({ queueNotice: vi.fn() }))
vi.mock('../../../util', () => ({ sleep: async () => {} }))
vi.mock('../../../globalApi.svelte', () => ({ fetchNative: vi.fn(), globalFetch: vi.fn(), openURL: vi.fn(), addFetchLog: vi.fn(() => ({ success: true, response: '' })), fetchLogRedactor: () => (_field: string, text: string) => text }))
vi.mock('../../../network/privateNetworkConsent', () => ({ getAllowPrivate: vi.fn(async () => false) }))
vi.mock('../../modules', () => ({ getModuleMcpEntries: () => [], getModuleMcps: () => [] }))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async () => { h.asked += 1; return 'deny' }),
}))
vi.mock('../toolAudit', async (importOriginal) => {
    const original = await importOriginal<typeof import('../toolAudit')>()
    return {
        ...original,
        appendAuditAwaited: async (...args: Parameters<typeof original.appendAuditAwaited>) => {
            if (h.logFails) {
                return false
            }
            const written = await original.appendAuditAwaited(...args)
            h.logged.push(args[0].dec)
            await h.afterLog?.(args[0].dec)
            return written
        },
    }
})

import { createMemoryByteStore } from '../../files/tests/memoryByteStore'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { advertisedToolKey, newToolLoop, type ToolLoopState, type ToolStep, type UnattendedException } from '../../request/toolLoop'
import { createRunServices, type RunServices } from '../../utility/schedules/runServices'
import type { ScheduleArmAuth } from '../../utility/schedules/scheduleState'
import {
    addHttp, addStdio, armOf, callsTo, connectionKey, fakeShell, fetchSeam, gate, json, originOf, recordOf, resetShell, resetWire, resultOf,
    sentMethods, shell, stdioUrlOf, streamable, textResult, tool, urlOf, wire, type Handler, type ScriptedServer,
} from '../../utility/schedules/tests/runServicesRig'
import { Command } from '@tauri-apps/plugin-shell'
import { callMCPTool } from '../mcp'
import { resetToolAuditForTests } from '../toolAudit'
import { SERVER_TOOL_LIMITS } from '../serverToolText'
import type { RPCToolCallContent } from '../mcplib'
import { addToolGrant, resetToolGrantsForTests } from '../toolGrants'
import { createRunServerClient, beginRunServerClients, endRunServerClients, readServerStamp } from '../runServerClients'
import { createLibraryTransport } from '../libraryTransport'
import { MCPClient } from '../mcplib'
import { enableMcpServer } from '../../utility/workspace/workspaceConfig'
import { unattendedLoopFor } from '../../utility/schedules/unattendedRun'
import type { LoopRun } from '../../utility/schedules/scheduledRun'

type Harness = { loop: ToolLoopState, services: RunServices, rows: UnattendedException[], steps: ToolStep[] }

let controller: AbortController
let current: ScheduleArmAuth | null
let made: RunServices[]

/** A run as the runner builds it: the picked servers opened, their tools advertised and the port on the unattended member. */
async function run(ids: string[], options: { workspace?: boolean } = {}): Promise<Harness> {
    const services = createRunServices(controller.signal, { fetch: fetchSeam, connectionKey })
    made.push(services)
    services.sync(current)
    const offered = await services.open(async () => current)
    const rows: UnattendedException[] = []
    const steps: ToolStep[] = []
    const loop = newToolLoop(controller.signal)
    if (options.workspace === true) {
        loop.workspace = { id: 'ws1' }
    }
    loop.advertised = new Set(offered.map((entry) => advertisedToolKey(entry.name, entry.mcpURL)))
    loop.onStep = (step) => { steps.push(step) }
    loop.maxConsecutiveErrors = 100
    loop.unattended = {
        snapshot: async () => current === null ? { ok: false } : { ok: true, tools: current.tools, files: current.files, services: current.services },
        policy: 'deny',
        onException: (row) => { rows.push(row) },
        services,
    }
    return { loop, services, rows, steps }
}

const textOf = (content: RPCToolCallContent[]): string => content.map((part) => part.type === 'text' ? part.text : '').join('')
const call = async (harness: Harness, id: string, name = 'a_tool'): Promise<string> => textOf(await callMCPTool(name, {}, { mcpURL: urlOf(id), toolLoop: harness.loop }))
const toolSends = (id: string): number => sentMethods(id).filter((method) => method === 'tools/call').length
const rowOf = (harness: Harness) => harness.services.report()?.servers[0]

function serve(id: string, script: ScriptedServer = {}): void {
    addHttp(id, id, { slots: [{ slot: 'k', use: 'bearer' }] })
    wire.keys.set(`mcp:${id}:k`, 'own-key')
    wire.handlers.set(originOf(id), streamable(script))
}

beforeEach(() => {
    resetWire()
    h.state.db = {} as unknown as Database
    h.store = createMemoryByteStore()
    h.asked = 0
    h.logFails = false
    h.logged.length = 0
    h.afterLog = null
    h.desktop = false
    h.workspaceCalls = 0
    resetShell()
    vi.mocked(Command.create).mockImplementation(((command: string, args: string[], options?: { env?: Record<string, string>, processGroup?: boolean }) => fakeShell.Command.create(command, args, options)) as unknown as typeof Command.create)
    setPageStorageMode({ kind: 'store2' })
    resetToolAuditForTests()
    resetToolGrantsForTests()
    controller = new AbortController()
    current = null
    made = []
    vi.stubGlobal('document', new EventTarget())
    vi.stubGlobal('safeStructuredClone', structuredClone)
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    for (const services of made) {
        services.close()
    }
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('T13 the entry comes before the send', () => {
    test('the covered entry is stored before the request leaves, with no dialog', async () => {
        const loggedAtSend: string[] = []
        serve('one', { call: (request) => { loggedAtSend.push(...h.logged); return resultOf(request, textResult('done')) } })
        current = armOf('one')
        const harness = await run(['one'])
        let held = false
        h.afterLog = async () => {
            await new Promise((resolve) => setTimeout(resolve, 10))
            held = toolSends('one') === 0
        }

        expect(await call(harness, 'one')).toBe('done')

        expect(loggedAtSend).toEqual(['covered'])
        expect(held).toBe(true)
        expect(toolSends('one')).toBe(1)
        expect(harness.steps.map((step) => step.outcome)).toEqual(['ran'])
        expect(harness.rows).toEqual([])
        expect(h.asked).toBe(0)
    })

    test('a log that cannot be written sends nothing and is reported', async () => {
        serve('one')
        current = armOf('one')
        const harness = await run(['one'])
        h.logFails = true

        expect(await call(harness, 'one')).toBe('Not allowed in this scheduled run: a_tool')

        expect(toolSends('one')).toBe(0)
        expect(harness.rows).toEqual([{ tool: 'a_tool', cap: expect.any(String), outcome: 'denied', reason: 'log-unwritable' }])
        expect(h.asked).toBe(0)
    })
})

describe('T6 a picked local program', () => {
    test('(RR) it is called through callMCPTool by the run\'s own program, with no dialog and no workspace program', async () => {
        h.desktop = true
        addStdio('one', 'Prog')
        current = armOf('one')
        const harness = await run(['one'])
        const url = stdioUrlOf('one')

        const answer = textOf(await callMCPTool('a_tool', {}, { mcpURL: url, toolLoop: harness.loop }))

        expect(answer).toBe('ok')
        expect(shell.created).toHaveLength(1)
        expect(shell.created[0].received.map((message) => message.method)).toContain('tools/call')
        expect(h.asked).toBe(0)
        expect(h.workspaceCalls).toBe(0)
        expect(harness.rows).toEqual([])
        expect(harness.steps.map((step) => step.outcome)).toEqual(['ran'])
    })
})

describe('T12 a change while the entry is written', () => {
    test('a pick removed: nothing is sent and the log has covered then revoked', async () => {
        serve('one')
        current = armOf('one')
        const harness = await run(['one'])
        h.afterLog = (dec) => {
            if (dec === 'covered') {
                current = { tools: true, files: false }
            }
        }

        await call(harness, 'one')

        expect(toolSends('one')).toBe(0)
        expect(h.logged).toEqual(['covered', 'revoked'])
        expect(harness.rows.map((row) => row.reason)).toEqual(['services-off'])
    })

    test('a record edited, the arm unchanged: nothing is sent and the log has covered then revoked', async () => {
        serve('one')
        current = armOf('one')
        const harness = await run(['one'])
        const url = urlOf('one')
        h.afterLog = (dec) => {
            if (dec === 'covered') {
                recordOf('one').http = { url: `${originOf('one')}/other` }
            }
        }

        await callMCPTool('a_tool', {}, { mcpURL: url, toolLoop: harness.loop })

        expect(toolSends('one')).toBe(0)
        expect(h.logged).toEqual(['covered', 'revoked'])
        expect(rowOf(harness)?.why).toBe('changed')
    })

    test('a Stop: nothing is sent and the entry is revoked', async () => {
        serve('one')
        current = armOf('one')
        const harness = await run(['one'])
        h.afterLog = (dec) => {
            if (dec === 'covered') {
                controller.abort()
            }
        }

        await call(harness, 'one')

        expect(toolSends('one')).toBe(0)
        expect(h.logged).toEqual(['covered', 'revoked'])
    })
})

describe('T14 what else refuses a picked server', () => {
    test('a record edited after the listing is refused as changed, with nothing sent', async () => {
        serve('one')
        current = armOf('one')
        const harness = await run(['one'])
        const url = urlOf('one')
        recordOf('one').http = { url: `${originOf('one')}/other` }

        const answer = textOf(await callMCPTool('a_tool', {}, { mcpURL: url, toolLoop: harness.loop }))

        expect(answer).toBe('Tool a_tool was not run: its server is not available for the rest of this run.')
        expect(toolSends('one')).toBe(0)
        expect(rowOf(harness)?.why).toBe('changed')
        expect(harness.rows).toEqual([])
    })

    test('a loop whose workspace offers the server and holds a saved "always" is refused class, with nothing sent and no dialog', async () => {
        serve('one')
        h.state.db = { ...h.state.db as Database, utilityWorkspaces: [{ id: 'ws1', name: 'WS', createdAt: 1, files: [] }] }
        expect(enableMcpServer('ws1', 'one', 1).ok).toBe(true)
        current = armOf('one')
        const harness = await run(['one'], { workspace: true })
        const url = urlOf('one')
        beginRunServerClients(harness.loop, 'ws1')
        try {
            const created = await createRunServerClient(harness.loop, {
                url,
                entryId: 'one',
                stamp: readServerStamp('one', 'ws1'),
                build: () => {
                    const transport = createLibraryTransport({ origin: originOf('one'), slots: [], allowPrivate: async () => false }, { fetch: fetchSeam, isTauri: true })
                    return { transport, client: new MCPClient(`${originOf('one')}/mcp`, { send: transport.send, oauth: 'off' }) }
                },
                connect: async ({ client }) => {
                    await client.checkHandshake()
                    return await client.getToolList()
                },
                budget: new AbortController().signal,
            })
            expect(created).toMatchObject({ ok: true })
            expect(await addToolGrant('ws1', url, 'a_tool')).toBe(true)

            await call(harness, 'one')

            expect(toolSends('one')).toBe(0)
            expect(harness.rows.map((row) => row.reason)).toEqual(['class'])
            expect(h.asked).toBe(0)
        } finally {
            endRunServerClients(harness.loop)
        }
    })

    test('a tool the offer left out is refused when called, with nothing sent', async () => {
        serve('one', { tools: [tool('a_tool'), tool('calculate')] })
        current = armOf('one')
        const harness = await run(['one'])
        const url = urlOf('one')
        expect(harness.loop.advertised!.has(advertisedToolKey('a_tool', url))).toBe(true)
        expect(harness.loop.advertised!.has(advertisedToolKey('calculate', url))).toBe(false)
        expect(harness.services.ready(url)).toBe(true)

        const answer = await call(harness, 'one', 'calculate')

        expect(answer).not.toBe('ok')
        expect(toolSends('one')).toBe(0)
        expect(h.logged).toEqual([])
        expect(harness.steps.map((step) => step.outcome)).toEqual(['denied'])
    })
})

describe('T15 a server that fails leaves the run', () => {
    const CASES: Array<[string, Handler, string]> = [
        ['a throw', () => { throw new TypeError('down') }, 'unreachable'],
        ['401 as text', () => new Response('denied', { status: 401 }), 'key-rejected'],
        ['401 JSON without error', () => json({ message: 'denied' }, 401), 'key-rejected'],
        ['403 JSON', () => json({ message: 'denied' }, 403), 'key-rejected'],
    ]

    test.each(CASES)('%s: one send over six calls, the right reason, never counted as an error', async (_label, answer, why) => {
        serve('one', { call: answer })
        current = armOf('one')
        const harness = await run(['one'])

        for (let i = 0; i < 6; i++) {
            await call(harness, 'one')
        }

        expect(toolSends('one')).toBe(1)
        expect(rowOf(harness)).toMatchObject({ why, calls: 1, failed: 1 })
        expect(harness.steps.map((step) => step.outcome)).toEqual(Array(6).fill('refused'))
        expect(harness.loop.consecutiveErrors ?? 0).toBe(0)
        expect(h.asked).toBe(0)
    })
})

describe('T16 a server that answers an error stays', () => {
    const CASES: Array<[string, Handler]> = [
        ['500 with a numeric code body', () => json({ code: 500, message: 'Internal Error' }, 500)],
        ['a JSON-RPC error', (request) => json({ jsonrpc: '2.0', id: request.id, error: { code: 500, message: 'Internal Error' } })],
        ['a JSON answer without result', (request) => json({ jsonrpc: '2.0', id: request.id })],
        ['a cut JSON body', () => new Response('{"jsonrpc":', { status: 200, headers: { 'Content-Type': 'application/json' } })],
    ]

    test.each(CASES)('%s: an error, a failed call, and the server is called again', async (_label, answer) => {
        serve('one', { call: answer })
        current = armOf('one')
        const harness = await run(['one'])

        await call(harness, 'one')
        await call(harness, 'one')

        expect(toolSends('one')).toBe(2)
        expect(harness.steps.map((step) => step.outcome)).toEqual(['error', 'error'])
        expect(rowOf(harness)).toMatchObject({ calls: 2, failed: 2 })
        expect(rowOf(harness)?.why).toBeUndefined()
    })
})

describe('T39 a lost session', () => {
    const LOSSES: Array<[string, () => void, string | undefined]> = [
        ['a pick removed', () => { current = { tools: true, files: false } }, 'turned-off'],
        ['an arm that cannot be read', () => { current = null }, undefined],
        ['a record edited', () => { recordOf('one').http = { url: `${originOf('one')}/other` } }, 'changed'],
    ]

    test.each(LOSSES)('%s while the new handshake is held: no tools/call is sent', async (_label, lose, why) => {
        const held = gate()
        let handshakes = 0
        serve('one', {
            session: 's1',
            init: (request) => {
                handshakes += 1
                const reply = resultOf(request, { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 's', version: '1' } }, { 'Mcp-Session-Id': 's1' })
                return handshakes === 1 ? reply : held.wait.then(() => reply)
            },
            call: (request) => request.headers['Mcp-Session-Id'] === undefined
                ? resultOf(request, textResult('done'))
                : new Response('', { status: 404 }),
        })
        current = armOf('one')
        const harness = await run(['one'])
        await call(harness, 'one')
        const before = toolSends('one')

        const second = call(harness, 'one')
        await vi.waitFor(() => expect(handshakes).toBe(2))
        lose()
        held.open()
        const answer = await second

        expect(toolSends('one')).toBe(before)
        expect(answer).toBe('Tool a_tool was not run: its server is not available for the rest of this run.')
        expect(harness.steps.at(-1)?.outcome).toBe('refused')
        expect(h.logged.slice(-2)).toEqual(['covered', 'revoked'])
        expect(rowOf(harness)?.why).toBe(why)
    })
})

describe('the loop the runner builds for a tool run', () => {
    /** The run as the runner hands it to `unattendedLoopFor`: every authority read is also taken in by the run's servers. */
    async function runnerLoop() {
        const services = createRunServices(controller.signal, { fetch: fetchSeam, connectionKey })
        made.push(services)
        const loopRun: LoopRun = {
            id: 'r1', slot: '2026-12-19T11:55', slotAt: 1797681300000, mode: 'utility', conversationId: 'c1', assistantId: null, tokensLeft: null, policy: 'deny',
            signal: controller.signal,
            copy: { id: 'p1', name: 'Fixer', instructions: 'Do it.', model: 'gpt4o', persona: '', connectionPin: null, parameterOverrides: {}, thinkingOverrides: {} },
            request: async () => ({ type: 'fail', result: 'x' }),
            readAuth: async () => {
                if (current !== null) {
                    services.sync(current)
                }
                return current
            },
            usage: () => {}, end: () => {}, services,
        }
        const loop = await unattendedLoopFor(loopRun)
        if (loop === null) {
            throw new Error('no loop')
        }
        return { loop, services }
    }

    test('a pick removed while tools/list is held offers no tool', async () => {
        const held = gate()
        let listed = 0
        serve('one', { list: (request) => { listed += 1; return held.wait.then(() => resultOf(request, { tools: [tool('a_tool')] })) } })
        current = armOf('one')
        const url = urlOf('one')
        const building = runnerLoop()
        await vi.waitFor(() => expect(listed).toBe(1), { timeout: 30_000 })
        current = { tools: true, files: false }
        held.open()
        const { loop, services } = await building
        expect(loop.tools?.some((entry) => entry.mcpURL === url)).toBe(false)
        expect(services.report()?.servers[0].why).toBe('turned-off')
    }, 60_000)

    test('a pick removed during the new handshake sends no call', async () => {
        const held = gate()
        let handshakes = 0
        serve('one', {
            init: (request) => {
                handshakes += 1
                const reply = resultOf(request, { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 's', version: '1' } }, { 'Mcp-Session-Id': 's1' })
                return handshakes === 1 ? reply : held.wait.then(() => reply)
            },
            call: (request) => request.headers['Mcp-Session-Id'] === undefined ? resultOf(request, textResult('done')) : new Response('', { status: 404 }),
        })
        current = armOf('one')
        const { loop } = await runnerLoop()
        const url = urlOf('one')
        await callMCPTool('a_tool', {}, { mcpURL: url, toolLoop: loop.state })
        const before = toolSends('one')
        const second = callMCPTool('a_tool', {}, { mcpURL: url, toolLoop: loop.state })
        await vi.waitFor(() => expect(handshakes).toBe(2))
        current = { tools: true, files: false }
        held.open()
        await second
        expect(toolSends('one')).toBe(before)
    }, 60_000)

    test('offers the picked server\'s tool, sends its call once without a dialog, and sends nothing after the pick is removed', async () => {
        serve('one')
        current = armOf('one')
        const { loop, services } = await runnerLoop()
        const url = urlOf('one')

        expect(loop.tools?.some((entry) => entry.mcpURL === url && entry.name === 'a_tool')).toBe(true)

        expect(textOf(await callMCPTool('a_tool', {}, { mcpURL: url, toolLoop: loop.state }))).toBe('ok')
        expect(toolSends('one')).toBe(1)
        expect(h.asked).toBe(0)
        expect(services.report()?.servers[0]).toMatchObject({ calls: 1, failed: 0 })

        current = { tools: true, files: false }
        await callMCPTool('a_tool', {}, { mcpURL: url, toolLoop: loop.state })

        expect(toolSends('one')).toBe(1)
        expect(loop.report?.().rows.map((row) => row.reason)).toEqual(['services-off'])
        expect(h.asked).toBe(0)
    }, 60_000)
})

describe('a result through the port is capped', () => {
    test('an oversized result is clipped to the result limit', async () => {
        serve('one', { call: (request) => resultOf(request, textResult('x'.repeat(SERVER_TOOL_LIMITS.resultBytes + 5_000))) })
        current = armOf('one')
        const harness = await run(['one'])

        const answer = await call(harness, 'one')

        expect(callsTo('one').length).toBeGreaterThan(0)
        expect(new TextEncoder().encode(answer).length).toBeLessThanOrEqual(SERVER_TOOL_LIMITS.resultBytes)
        expect(answer.startsWith('xxxx')).toBe(true)
    })
})
