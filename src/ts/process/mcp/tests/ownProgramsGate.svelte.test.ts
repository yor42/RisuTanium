/**
 * A program outside the five built-in names starts only when it is on this device's own list: refused before any question
 * on both desktop paths (a module's program and a workspace server's), and granted natively right before it starts.
 *
 * Drives the real `mcp.ts`, `workspaceStdio.ts`, the approval gates and `stdioSpawn.ts`. The shell plugin, the native
 * command and the MCP client are recording fakes and the byte store is the in-memory test store, so nothing here says
 * anything about a native grant.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../storage/database.svelte'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { language } from '../../../../lang'
import '../../../polyfill'

//#region module mocks

const h = vi.hoisted(() => ({
    store: null as MemoryByteStore | null,
    /** `prompt`, `allow:<program>` and `spawn:<command>` in order. */
    events: [] as string[],
    /** The answer of every consent prompt. */
    yes: true,
    typedUrl: '',
    errors: [] as string[],
    toasts: [] as string[],
    /** The programs of the enabled modules. */
    entries: [] as Array<{ url: string, moduleId: string, moduleName: string }>,
    allowFails: false,
}))

vi.mock('@tauri-apps/api/core', () => ({
    invoke: vi.fn(async (command: string, payload: { program: string }) => {
        if (command !== 'mcp_own_program_allow') {
            throw new Error(`unexpected command ${command}`)
        }
        h.events.push(`allow:${payload.program}`)
        if (h.allowFails) {
            throw 'the program is not on the list'
        }
    }),
}))
vi.mock('@tauri-apps/plugin-os', () => ({ type: () => 'linux' }))
vi.mock('@tauri-apps/plugin-shell', async () => {
    const { createSdkStdin, stdoutEvents } = await import('./stdioFraming')
    return {
        Command: {
            create: (command: string) => {
                h.events.push(`spawn:${command}`)
                let onLine: ((line: string) => void) | null = null
                const stdin = createSdkStdin((message) => {
                    if (message.method === 'ping') {
                        for (const event of stdoutEvents({ jsonrpc: '2.0', id: message.id, result: {} }, '\n')) {
                            onLine?.(event)
                        }
                    }
                }, () => {})
                return {
                    stdout: { on: (_event: string, callback: (line: string) => void) => { onLine = callback } },
                    on: () => {},
                    spawn: async () => ({ write: async (data: string) => { stdin.write(data) }, kill: async () => {} }),
                }
            },
        },
    }
})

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
vi.mock('../../../storage/characterSaveMarks', () => ({ markCharacterForSave: () => {} }))
vi.mock('../../../skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../../../globalApi.svelte', () => ({ fetchNative: vi.fn(), globalFetch: vi.fn(), openURL: vi.fn() }))
vi.mock('../../../network/privateNetworkConsent', () => ({ getAllowPrivate: vi.fn(async () => false) }))
vi.mock('../../../network/mcpServerNetworkConsent', () => ({ hasServerLanConsent: vi.fn(async () => false) }))
vi.mock('../../modules', () => ({ getModuleMcpEntries: () => h.entries, getModuleMcps: () => h.entries.map((entry) => entry.url) }))
vi.mock('../toolApproval', () => ({ TOOL_SUMMARY_LIMIT: 800, askToolApproval: vi.fn(async () => 'once') }))
vi.mock('../../../storage/database.svelte', async () => {
    const stores = await import('../../../stores.svelte')
    return { getDatabase: () => (stores.DBState as unknown as { db: Database }).db }
})
vi.mock('../../../stores.svelte', async () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})
vi.mock('../../../alert', () => ({
    alertError: vi.fn((error: unknown) => { h.errors.push(String(error)) }),
    alertToast: vi.fn((message: string) => { h.toasts.push(message) }), alertInput: vi.fn(async () => h.typedUrl), alertNormal: vi.fn(),
    alertStdioConsent: vi.fn(async () => {
        h.events.push('prompt')
        return h.yes ? 'remember' : 'decline'
    }),
    alertConfirm: vi.fn(async () => {
        h.events.push('prompt')
        return h.yes
    }),
    alertClear: vi.fn(), alertStore: writable({ type: '', msg: '' }), alertWait: vi.fn(), waitUnreadNotice: vi.fn(async () => {}),
}))
vi.mock('../../../util', () => ({ sleep: async () => {} }))
vi.mock('../../../connections/keyAccess', () => ({ connectionKey: async () => '' }))
vi.mock('../mcplib', async (importOriginal) => {
    const original = await importOriginal<Record<string, unknown>>()
    class FakeMCPClient {
        serverInfo = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1' } }
        onDestroy: (() => void) | null = null
        customTransport: unknown = null
        async checkHandshake() { return this.serverInfo }
        async getToolList() { return [{ name: 'echo', description: '', inputSchema: { type: 'object', properties: {} } }] }
        async callTool() { return [{ type: 'text', text: 'ok' }] }
        destroy() { this.onDestroy?.() }
    }
    return { ...original, MCPClient: FakeMCPClient }
})

//#endregion

//#region fixtures

type Modules = {
    stores: typeof import('../../../stores.svelte')
    model: typeof import('../library/mcpServerModel.svelte')
    hash: typeof import('../library/mcpServerHash')
    config: typeof import('../../utility/workspace/workspaceConfig')
    clients: typeof import('../runServerClients')
    loop: typeof import('../../request/toolLoop')
    owner: typeof import('../workspaceStdio')
    mcp: typeof import('../mcp')
    own: typeof import('../ownPrograms')
}

let M: Modules

const LIST = 'consent/mcp-own-programs.json'
const URL_OF_MODULE = (command: string) => `stdio:${JSON.stringify({ command, args: ['-m', 'server'] })}`

async function boot() {
    vi.resetModules()
    const stores = await import('../../../stores.svelte')
    const model = await import('../library/mcpServerModel.svelte')
    const hash = await import('../library/mcpServerHash')
    const config = await import('../../utility/workspace/workspaceConfig')
    await import('../../utility/workspace/workspaceModel.svelte')
    const clients = await import('../runServerClients')
    const loop = await import('../../request/toolLoop')
    const owner = await import('../workspaceStdio')
    await import('../../utility/runServerTools')
    const mcp = await import('../mcp')
    const own = await import('../ownPrograms')
    M = { stores, model, hash, config, clients, loop, owner, mcp, own }
    ;(stores.DBState as unknown as { db: Database }).db = {
        utilityWorkspaces: [{ id: 'w', name: 'WS', createdAt: 1, files: [] }], modules: [], authRefreshes: [],
    } as unknown as Database
}

const listProgram = async (program: string) => {
    expect(await M.own.addOwnProgram(program)).toEqual({ ok: true, program })
}

const moduleRuns = (command: string) => {
    h.entries = [{ url: URL_OF_MODULE(command), moduleId: 'm1', moduleName: 'Mod One' }]
}

const refusedByName = language.utility.servers.notAllowed('Mod One')

function addServer(command: string) {
    const added = M.model.addServerRecord(
        { kind: 'stdio', name: 'Local', command, args: ['-m', 'server'], env: [], slots: [] },
        { newId: () => 'srv', newRev: () => '1'.repeat(32), now: () => 1 },
    )
    expect(added.ok).toBe(true)
    expect(M.config.enableMcpServer('w', 'srv', 1).ok).toBe(true)
}

const serverUrl = () => {
    const db = (M.stores.DBState as unknown as { db: Database }).db
    const records = db.utilityMcpServers as unknown as Array<import('../library/mcpServerRecord').McpServerRecord>
    return `wsmcp:stdio/srv/${M.hash.defHash(records[0])}`
}

const runs: Array<{ ctl: AbortController, toolLoop: import('../../request/toolLoop').ToolLoopState }> = []

function startRun() {
    const ctl = new AbortController()
    const toolLoop = M.loop.newToolLoop(ctl.signal)
    toolLoop.workspace = { id: 'w' }
    toolLoop.advertised = new Set([M.loop.advertisedToolKey('echo', serverUrl())])
    M.clients.beginRunServerClients(toolLoop, 'w')
    const run = { ctl, toolLoop }
    runs.push(run)
    return run
}

const callServer = () => M.owner.callWorkspaceStdio(serverUrl(), 'echo', {}, startRun().toolLoop, { desktop: true })

const listServer = () => {
    const run = startRun()
    return M.owner.listWorkspaceStdio(serverUrl(), {
        toolLoop: run.toolLoop, workspaceId: 'w', stamp: M.clients.readServerStamp('srv', 'w'), budgetMs: 20_000,
    }, { desktop: true })
}

const approvals = () => [...h.store!.files.keys()].filter((key) => key.includes('stdio-approvals'))

beforeEach(async () => {
    h.store = createMemoryByteStore()
    h.events.length = 0
    h.errors.length = 0
    h.toasts.length = 0
    h.yes = true
    h.typedUrl = ''
    h.entries = []
    h.allowFails = false
    runs.length = 0
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await boot()
})

afterEach(() => {
    for (const run of runs) {
        run.ctl.abort()
        M.clients.endRunServerClients(run.toolLoop)
    }
    M.owner.resetWorkspaceStdioForTests()
    vi.restoreAllMocks()
})

//#endregion

describe('a module program that is not built in', () => {
    test('unlisted: skipped and named, nothing asked, granted or started', async () => {
        moduleRuns('python')

        expect(await M.mcp.getMCPTools()).toEqual([])

        expect(h.toasts).toEqual([refusedByName])
        expect(h.events).toEqual([])
        expect(approvals()).toEqual([])
    })

    test('unlisted beside another server: the other tools come back, and the program is named once per page', async () => {
        moduleRuns('python')
        h.entries.push({ url: URL_OF_MODULE('npx'), moduleId: 'm2', moduleName: 'Mod Two' })

        expect((await M.mcp.getMCPTools()).map((tool) => tool.mcpURL)).toEqual([URL_OF_MODULE('npx')])
        expect((await M.mcp.getMCPTools()).map((tool) => tool.mcpURL)).toEqual([URL_OF_MODULE('npx')])
        await M.mcp.initializeMCPs()
        expect(Object.keys(await M.mcp.getMCPMeta())).toEqual([URL_OF_MODULE('npx')])

        expect(h.toasts).toEqual([refusedByName])
        expect(h.events).toEqual(['prompt', 'spawn:npx'])
    })

    test('unlisted: a tool call is refused the same way', async () => {
        moduleRuns('python')

        await expect(M.mcp.callMCPToolByUser(URL_OF_MODULE('python'), 'echo', {})).rejects.toThrow(refusedByName)

        expect(h.events).toEqual([])
    })

    test('listed: still asks, then is granted and started in that order', async () => {
        await listProgram('python')
        moduleRuns('python')

        const tools = await M.mcp.getMCPTools()

        expect(h.events).toEqual(['prompt', 'allow:python', 'spawn:python'])
        expect(tools.map((tool) => tool.name)).toEqual(['echo'])
    })

    test('guard: listed but declined starts and grants nothing', async () => {
        await listProgram('python')
        moduleRuns('python')
        h.yes = false

        expect(await M.mcp.getMCPTools()).toEqual([])

        expect(h.events).toEqual(['prompt'])
    })

    test('taken off the list: the running client is not used by the next activity', async () => {
        await listProgram('python')
        moduleRuns('python')
        await M.mcp.getMCPTools()
        expect(await M.own.removeOwnProgram('python')).toEqual({ ok: true })
        h.events.length = 0

        expect(await M.mcp.getMCPTools()).toEqual([])

        expect(h.toasts).toEqual([refusedByName])
        expect(h.events).toEqual([])
    })

    test('an unreadable list admits nothing and keeps its bytes', async () => {
        const bytes = new TextEncoder().encode('{"v":2,"programs":["python"]}')
        h.store!.files.set(LIST, bytes)
        moduleRuns('python')

        expect(await M.mcp.getMCPTools()).toEqual([])

        expect(h.toasts).toEqual([refusedByName])
        expect(h.events).toEqual([])
        expect(h.store!.files.get(LIST)).toEqual(bytes)
    })

    test('a refused native grant starts nothing', async () => {
        await listProgram('python')
        moduleRuns('python')
        h.allowFails = true

        await expect(M.mcp.getMCPTools()).rejects.toThrow('the program is not on the list')

        expect(h.events).toEqual(['prompt', 'allow:python'])
    })

    test('guard: a built-in name asks and starts as before, with no list and no grant', async () => {
        moduleRuns('npx')

        await M.mcp.getMCPTools()

        expect(h.events).toEqual(['prompt', 'spawn:npx'])
        expect(h.store!.reads).not.toContain(LIST)
    })

    test('an imported module address does not add to the list', async () => {
        h.typedUrl = URL_OF_MODULE('python')

        await M.mcp.importMCPModule()

        expect(h.events).toEqual([])
        expect(h.errors).toHaveLength(1)
        expect(h.store!.files.has(LIST)).toBe(false)
    })
})

describe('a workspace server program that is not built in', () => {
    test('unlisted: a listing and a call are refused, nothing asked, granted or started', async () => {
        addServer('python')

        expect(await listServer()).toEqual({ kind: 'notAllowed' })
        expect(await callServer()).toEqual({ ok: false, why: 'failed' })

        expect(h.events).toEqual([])
    })

    test('listed: still asks, then is granted and started in that order', async () => {
        await listProgram('python')
        addServer('python')

        expect((await callServer()).ok).toBe(true)

        expect(h.events).toEqual(['prompt', 'allow:python', 'spawn:python'])
    })

    test('taken off the list: the running program is not used by a later call', async () => {
        await listProgram('python')
        addServer('python')
        expect((await callServer()).ok).toBe(true)
        expect(await M.own.removeOwnProgram('python')).toEqual({ ok: true })
        h.events.length = 0

        expect(await callServer()).toEqual({ ok: false, why: 'failed' })
        expect(await listServer()).toEqual({ kind: 'notAllowed' })

        expect(h.events).toEqual([])
    })

    test('a refused native grant starts nothing', async () => {
        await listProgram('python')
        addServer('python')
        h.allowFails = true

        expect(await callServer()).toEqual({ ok: false, why: 'failed' })

        expect(h.events).toEqual(['prompt', 'allow:python'])
    })

    test('guard: a built-in name asks and starts as before, with no list and no grant', async () => {
        addServer('npx')

        expect((await callServer()).ok).toBe(true)

        expect(h.events).toEqual(['prompt', 'spawn:npx'])
        expect(h.store!.reads).not.toContain(LIST)
    })
})
