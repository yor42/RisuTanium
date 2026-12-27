/**
 * Where the workspace-server listing sits in a Utility or Hybrid send (`runSend`): after the run's loop state exists, before
 * any workspace text is read, in both modes alike, with its notices on the conversation and its clients closed on every way
 * the run ends. The listing itself is covered by runServerTools.svelte.test.ts.
 *
 * Real: the conversation engine, `runSend`, the run clients, the library transport, `MCPClient` (constructed, never used).
 * MOCKED: the model request, `listWorkspaceServerTools` (a recording stand-in that keeps real run clients), the app-wide
 * modules `MCPClient` imports.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    listing: vi.fn(),
    folderChecked: vi.fn(),
    limited: vi.fn(),
    store: null as null | import('../../files/tests/memoryByteStore').MemoryByteStore,
}))

vi.mock('../../../storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('../../request/interceptorSuppression', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../request/interceptorSuppression')>()
    return { ...actual, limitInterceptorsFor: (signal: AbortSignal) => { h.limited(); actual.limitInterceptorsFor(signal) } }
})
vi.mock('../../../skills/registry', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../../skills/registry')>()
    return { ...actual, bundledFor: (audience: Parameters<typeof actual.bundledFor>[0]) => audience === 'workspace' ? [{ name: 'notes', description: 'Takes notes', body: 'NOTE WELL', audience: ['workspace'], hash: 'c'.repeat(64) }] : actual.bundledFor(audience) }
})

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../mcp/folder/folderConsent', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../mcp/folder/folderConsent')>()
    return { ...actual, folderAvailable: () => { h.folderChecked(); return actual.folderAvailable() } }
})
vi.mock('../runServerTools', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../runServerTools')>()),
    listWorkspaceServerTools: h.listing,
}))

import { language } from '../../../../lang'
import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { createLibraryTransport, type LibraryTransport } from '../../mcp/libraryTransport'
import { MCPClient } from '../../mcp/mcplib'
import { beginRunServerClients, createRunServerClient, getRunServerClient, readServerStamp } from '../../mcp/runServerClients'
import { WORKSPACE_TOOLS } from '../../mcp/workspaceclient'
import { advertisedToolKey, type ToolLoopState } from '../../request/toolLoop'
import type { ServerListing } from '../runServerTools'
import {
    newUtilityConversation, sendUtility, setUtilityWorkspace, stopUtility, utilityConversation,
} from '../utilityConversation.svelte'
import { expectScopedRequests } from './requestScopeCheck'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'
import { LOOSE_SCOPE } from '../library/looseRun'
import { LOOSE_TOOLS_KEY, refreshLooseTools, resetLooseToolsForTests } from '../library/looseTools.svelte'
import { compactUtilityNow, pinUtilitySkill } from '../utilityConversation.svelte'

type Sent = {
    formated: Array<{ role: string, content: string }>
    tools: Array<{ name: string, mcpURL?: string }>
    toolLoop?: ToolLoopState
}

const SERVER_URL = `wsmcp:http/srv-1/${'a'.repeat(64)}`
const SERVER_TOOL = { name: 'srv_tool', description: 'd', inputSchema: { type: 'object' }, mcpURL: SERVER_URL }

function seedDb(): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'A persona.' }],
        utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [{ id: 'f0', path: 'AGENTS.md', text: 'Be brief.', size: 9, mtime: 1 }] }],
    }
}

const sent = (call = 0) => h.request.mock.calls[call][0] as Sent

type Seen = { toolLoop: ToolLoopState, advertisedThen: ReadonlySet<string> | undefined, instructionsThen: unknown, conversationThen: unknown, mode: string }
let seen: Seen[] = []
let transports: LibraryTransport[] = []

/** A listing that keeps one real run client, so the closing of it is observable. */
function realisticListing(listing: ServerListing, gate?: Promise<void>) {
    return async (input: { mode: string, workspaceId: string, toolLoop: ToolLoopState }): Promise<ServerListing> => {
        seen.push({
            toolLoop: input.toolLoop,
            advertisedThen: input.toolLoop.advertised,
            instructionsThen: utilityConversation.instructions,
            conversationThen: input.toolLoop.conversation,
            mode: input.mode,
        })
        beginRunServerClients(input.toolLoop, input.workspaceId)
        const created = await createRunServerClient(input.toolLoop, {
            url: SERVER_URL,
            entryId: 'srv-1',
            stamp: readServerStamp('srv-1', input.workspaceId),
            build: () => {
                const transport = createLibraryTransport({ origin: 'https://mcp.example.invalid', slots: [], allowPrivate: async () => false }, { isTauri: true })
                transports.push(transport)
                return { transport, client: new MCPClient('https://mcp.example.invalid/mcp', { send: transport.send, oauth: 'off' }) }
            },
            connect: async () => 'listed',
            budget: new AbortController().signal,
        })
        if (gate !== undefined) {
            await gate
        }
        return created !== null && 'ok' in created && created.ok ? listing : { tools: [], notices: [] }
    }
}

beforeEach(async () => {
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'done' })
    h.limited.mockReset()
    h.store = createMemoryByteStore()
    resetLooseToolsForTests()
    h.listing.mockReset()
    h.listing.mockImplementation(async () => ({ tools: [], notices: [] }))
    seen = []
    transports = []
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    utilityConversation.mode = 'utility'
    await newUtilityConversation(async () => true)
})

afterEach(() => {
    expectScopedRequests(h.request.mock.calls)
    utilityConversation.mode = 'utility'
})

describe('T31 order of the listing in a send', () => {
    test('it runs on the run\'s own loop state, after the loop state is bound and before instructions and the tool set exist', async () => {
        h.listing.mockImplementation(realisticListing({ tools: [SERVER_TOOL], notices: [{ key: 'unreachable:x', text: 'Could not connect to X. Its tools are unavailable in this reply.' }] }))
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(h.listing).toHaveBeenCalledTimes(1)
        const only = seen[0]
        expect(only.mode).toBe('utility')
        expect(only.toolLoop).toBe(sent().toolLoop)
        expect(only.conversationThen).toMatchObject({ mode: 'utility' })
        expect(only.advertisedThen).toBeUndefined()
        expect(only.instructionsThen).toBeNull()
        expect(utilityConversation.instructions).not.toBeNull()
        expect(sent().formated[0].content).toContain('AGENTS.md (AGENTS.md):\nBe brief.')
        expect(sent().tools.map((tool) => [tool.name, tool.mcpURL])).toEqual([
            ...WORKSPACE_TOOLS.map((tool) => [tool.name, 'internal:workspace']),
            ['update_checklist', 'internal:checklist'],
            ['srv_tool', SERVER_URL],
        ])
        expect(sent().toolLoop?.advertised?.has(advertisedToolKey('srv_tool', SERVER_URL))).toBe(true)
        expect(utilityConversation.serverNotices.map((notice) => notice.key)).toEqual(['unreachable:x'])
    })

    test('the notices belong to one send: the next send starts with none', async () => {
        h.listing.mockResolvedValueOnce({ tools: [], notices: [{ key: 'appOnly', text: 'Workspace servers work only in the app, not in a browser. Their tools are unavailable in this reply.' }] })
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'one')
        expect(utilityConversation.serverNotices).toHaveLength(1)
        await sendUtility('p1', 'two')

        expect(utilityConversation.serverNotices).toEqual([])
    })

    test('a conversation with no workspace lists no server and offers only the pure built-in tools', async () => {
        await sendUtility('p1', 'go')

        expect(h.listing).not.toHaveBeenCalled()
        expect(sent().tools.map((tool) => tool.name)).toEqual(['current_time', 'calculate', 'roll_dice', 'convert_units', 'update_checklist'])
    })
})

describe('U3: a plugin model with a workspace runs tool-free', () => {
    test.each(['utility', 'hybrid'] as const)('%s: nothing is listed, no tool or folder is offered, the instructions stay in the prompt, and the notice is shown', async (mode) => {
        ;(DBState.db as unknown as { taskPresets: unknown[] }).taskPresets.push({ id: 'pp', name: 'Plug', instructions: 'Plug it.', model: 'custom' })
        utilityConversation.mode = mode
        h.listing.mockImplementation(realisticListing({ tools: [SERVER_TOOL], notices: [] }))
        setUtilityWorkspace('w1')
        h.folderChecked.mockClear()

        await sendUtility('pp', 'go')

        // A tool-free run never resolves the workspace folder.
        expect(h.folderChecked).not.toHaveBeenCalled()
        expect(h.listing).not.toHaveBeenCalled()
        expect(sent().tools).toEqual([])
        expect(sent().toolLoop?.advertised).toEqual(new Set())
        expect(sent().toolLoop?.folder).toBeUndefined()
        expect(sent().formated[0].content).toContain('AGENTS.md (AGENTS.md):\nBe brief.')
        expect(utilityConversation.serverNotices).toEqual([{ key: 'plugin-model-no-tools', text: language.pluginModelNoTools }])
    })
})

describe('T32 Hybrid is the same send', () => {
    test('a Hybrid send with a workspace lists on its own loop state and offers the server tools', async () => {
        utilityConversation.mode = 'hybrid'
        h.listing.mockImplementation(realisticListing({ tools: [SERVER_TOOL], notices: [] }))
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(seen).toHaveLength(1)
        expect(seen[0].mode).toBe('hybrid')
        expect(seen[0].toolLoop).toBe(sent().toolLoop)
        expect(sent().tools.map((tool) => tool.name)).toContain('srv_tool')
        expect(getRunServerClient(seen[0].toolLoop, SERVER_URL)).toBeNull()
        expect(transports.every((transport) => transport.closed)).toBe(true)
    })

    test('a Hybrid send without a workspace lists no server and offers only the pure built-in tools', async () => {
        utilityConversation.mode = 'hybrid'

        await sendUtility('p1', 'go')

        expect(h.listing).not.toHaveBeenCalled()
        expect(sent().tools.map((tool) => tool.name)).toEqual(['current_time', 'calculate', 'roll_dice', 'convert_units', 'update_checklist'])
    })
})

describe('T58 the run\'s clients close on every way the run ends', () => {
    test('after a reply', async () => {
        h.listing.mockImplementation(realisticListing({ tools: [SERVER_TOOL], notices: [] }))
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(transports).toHaveLength(1)
        expect(transports[0].closed).toBe(true)
        expect(getRunServerClient(seen[0].toolLoop, SERVER_URL)).toBeNull()
    })

    test('while a reply is being made (the client is still open then)', async () => {
        h.listing.mockImplementation(realisticListing({ tools: [SERVER_TOOL], notices: [] }))
        setUtilityWorkspace('w1')
        let openDuringRequest: boolean | null = null
        h.request.mockImplementation(async () => {
            openDuringRequest = getRunServerClient(seen[0].toolLoop, SERVER_URL) !== null
            return { type: 'success', result: 'done' }
        })

        await sendUtility('p1', 'go')

        expect(openDuringRequest).toBe(true)
        expect(transports[0].closed).toBe(true)
    })

    test('after the request threw', async () => {
        h.listing.mockImplementation(realisticListing({ tools: [SERVER_TOOL], notices: [] }))
        h.request.mockRejectedValue(new Error('boom'))
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'go')

        expect(transports[0].closed).toBe(true)
        expect(getRunServerClient(seen[0].toolLoop, SERVER_URL)).toBeNull()
    })

    test('after a Stop during the listing: the client closes at once, the send ends and no request is made', async () => {
        let release = () => {}
        const gate = new Promise<void>((resolve) => { release = resolve })
        h.listing.mockImplementation(realisticListing({ tools: [SERVER_TOOL], notices: [] }, gate))
        setUtilityWorkspace('w1')

        const pending = sendUtility('p1', 'go')
        await vi.waitFor(() => expect(transports).toHaveLength(1))
        await vi.waitFor(() => expect(getRunServerClient(seen[0].toolLoop, SERVER_URL)).not.toBeNull())
        stopUtility()
        expect(transports[0].closed).toBe(true)
        release()
        await pending

        expect(h.request).not.toHaveBeenCalled()
        expect(utilityConversation.runId).toBeNull()
    })
})

describe('the user\'s own list in a chat without a workspace (#3057 L16)', () => {
    const tick = (list: { enabledSkills?: unknown[], enabledMcp?: unknown[] }) => h.store!.write(LOOSE_TOOLS_KEY, new TextEncoder().encode(JSON.stringify({ v: 1, ...list })), 'unconditional')
    const SKILL = { src: 'bundled', id: 'notes', hash: 'c'.repeat(64), at: 1 }
    const SERVER = { id: 'srv-1', hash: 'a'.repeat(64), at: 1 }
    const names = () => sent().tools.map((tool) => tool.name)

    test.each(['utility', 'hybrid'] as const)('%s: the ticked skill and server join the built-in tools, no workspace is bound, and plugins the user did not allow are kept out', async (mode) => {
        await tick({ enabledSkills: [SKILL], enabledMcp: [SERVER] })
        utilityConversation.mode = mode
        h.listing.mockImplementation(realisticListing({ tools: [SERVER_TOOL], notices: [{ key: 'unreachable:x', text: 'x' }] }))

        await sendUtility('p1', 'go')

        expect(h.listing.mock.calls[0][0].workspaceId).toBe(LOOSE_SCOPE)
        const reserved = h.listing.mock.calls[0][0].reservedNames as ReadonlySet<string>
        expect([reserved.has('calculate'), reserved.has('read_file')]).toEqual([true, false])
        expect(names()).toEqual(['current_time', 'calculate', 'roll_dice', 'convert_units', 'update_checklist', 'read_skill', 'srv_tool'])
        expect(sent().toolLoop?.workspace).toBeUndefined()
        expect(sent().formated[0].content).toContain('Library skills enabled for this chat.')
        expect(sent().formated[0].content).toContain('- notes: Takes notes')
        expect(sent().formated[0].content).not.toContain('NOTE WELL')
        expect(h.limited).toHaveBeenCalled()
        expect(utilityConversation.serverNotices.map((notice) => notice.key)).toEqual(['unreachable:x'])
        expect(transports.every((transport) => transport.closed)).toBe(true)
    })

    test('with nothing ticked an unbound Utility chat keeps its request plugins', async () => {
        await sendUtility('p1', 'go')
        expect(h.limited).not.toHaveBeenCalled()
        expect(sent().formated[0].content).not.toContain('Library skills')
    })

    test('a chat with a workspace takes nothing from the list', async () => {
        await tick({ enabledSkills: [SKILL], enabledMcp: [SERVER] })
        setUtilityWorkspace('w1')
        await sendUtility('p1', 'go')
        expect(h.listing.mock.calls.map((args) => args[0].workspaceId)).toEqual(['w1'])
        expect(names()).not.toContain('read_skill')
    })

    test('a model that is offered no tool gets none, and nothing is listed', async () => {
        await tick({ enabledSkills: [SKILL], enabledMcp: [SERVER] })
        ;(DBState.db as unknown as { taskPresets: unknown[] }).taskPresets.push({ id: 'pp', name: 'Plug', instructions: 'Plug it.', model: 'custom' })
        await sendUtility('pp', 'go')
        expect(h.listing).not.toHaveBeenCalled()
        expect(sent().tools).toEqual([])
        expect(sent().formated[0].content).not.toContain('Library skills')
    })

    test('compacting such a chat keeps out the plugins the user did not allow, once something is ticked', async () => {
        await sendUtility('p1', 'one')
        await sendUtility('p1', 'two')
        await sendUtility('p1', 'three')
        await refreshLooseTools()
        expect(await compactUtilityNow('p1')).not.toBe('refused')
        expect(h.limited).not.toHaveBeenCalled()
        await sendUtility('p1', 'four')
        await sendUtility('p1', 'five')
        await sendUtility('p1', 'six')
        await tick({ enabledSkills: [SKILL] })
        await refreshLooseTools()
        expect(await compactUtilityNow('p1')).not.toBe('refused')
        expect(h.limited).toHaveBeenCalledTimes(1)
    })

    test('a skill pinned with /skill is read from the list', async () => {
        await tick({ enabledSkills: [SKILL] })
        await refreshLooseTools()
        expect(pinUtilitySkill('notes')).toBe(true)
        await sendUtility('p1', 'go')
        expect(sent().formated[0].content).toContain('NOTE WELL')
    })
})
