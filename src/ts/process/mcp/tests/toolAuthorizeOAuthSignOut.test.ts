/**
 * R10: a sign-out while a reply runs. The real gate (`authorizeToolCall`), the grants store, the run's client set, the record
 * writers and the OAuth owner over an in-memory byte store with a stub approver. The next call of the running reply is refused
 * as a changed server; the definition hash does not change, so a saved "always" grant still covers the server in the next run,
 * which gets no bearer source.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, advertisedToolKey, type ToolLoopState, type ToolStep, type ToolStepVia } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('src/ts/skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('src/ts/android/keyVault', () => ({
    wrapKey: vi.fn(() => new Promise(() => { })),
    unwrapKey: vi.fn(async () => ({ ok: true, value: '' })),
    watchdogFired: () => false,
}))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest): Promise<ToolDecision> => {
        h.asked.push(request)
        return 'once'
    }),
}))

import { DBState } from 'src/ts/stores.svelte'
import { authorizeToolCall } from '../toolAuthorize'
import { addToolGrant, resetToolGrantsForTests } from '../toolGrants'
import { flushAudit, resetToolAuditForTests } from '../toolAudit'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { addServerRecord, writeServerRecord } from '../library/mcpServerModel.svelte'
import { defHash } from '../library/mcpServerHash'
import { bearerFor, resetOAuthStoreForTests, signOutServer } from '../library/mcpOAuthStore'
import type { McpServerRecord } from '../library/mcpServerRecord'
import { enableMcpServer } from '../../utility/workspace/workspaceConfig'
import { beginRunServerClients, endRunServerClients } from '../runServerClients'

const ID = '0b9c1d2e-3f40-4a51-8b62-73c84d95e6f7'
const URL_S = 'https://mcp.example.invalid/srv'
const TOOLS = ['echo']
const SERVER_CHANGED = (name: string) => `Tool ${name} was not run: its server was changed or removed during this reply. Start a new reply to use it.`

let runs: ToolLoopState[] = []
let steps: ToolStep[] = []
const vias: ToolStepVia[] = []

const recordOf = (): McpServerRecord => {
    const found = (DBState.db.utilityMcpServers as unknown as McpServerRecord[]).find((record) => record.id === ID)
    if (found === undefined) {
        throw new Error('no record')
    }
    return found
}

const urlOf = (): string => `wsmcp:http/${ID}/${defHash(recordOf())}`

function startRun(): ToolLoopState {
    const loop = newToolLoop(null)
    loop.workspace = { id: 'ws1' }
    loop.advertised = new Set(TOOLS.map((tool) => advertisedToolKey(tool, urlOf())))
    loop.onStep = (step) => { steps.push(step) }
    beginRunServerClients(loop, 'ws1')
    runs.push(loop)
    return loop
}

const call = (loop: ToolLoopState) =>
    authorizeToolCall('echo', {}, { mcpURL: urlOf(), toolLoop: loop, onVia: (via) => { vias.push(via) } })

const textOf = (content: Awaited<ReturnType<typeof call>>): string | null =>
    content === null ? null : content.map((part) => part.type === 'text' ? part.text : '').join('|')

beforeEach(() => {
    h.store = createMemoryByteStore()
    h.asked.length = 0
    vias.length = 0
    steps = []
    runs = []
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetServerChatGrantsForTests()
    resetOAuthStoreForTests()
    DBState.db = { utilityWorkspaces: [{ id: 'ws1', name: 'One', createdAt: 1, files: [] }] } as unknown as Database
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(async () => {
    for (const loop of runs) {
        endRunServerClients(loop)
    }
    await flushAudit()
    resetOAuthStoreForTests()
    vi.restoreAllMocks()
})

describe('R10 sign-out while a reply runs', () => {
    test('the next call is refused as changed, the always grant still covers the unchanged hash in the next run, which has no bearer source', async () => {
        expect(addServerRecord({ kind: 'http', name: 'Server srv', url: URL_S }, { newId: () => ID, newRev: () => 'a'.repeat(32), now: () => 1 }).ok).toBe(true)
        expect(writeServerRecord(ID, { oauth: { url: URL_S, clientId: 'c', tokenUrl: 'https://auth.invalid/token', at: 5 }, values: { refresh: 'R', clientSecret: '' } }, 'oauth-write').ok).toBe(true)
        expect(enableMcpServer('ws1', ID, 1).ok).toBe(true)
        const hash = defHash(recordOf())
        const url = urlOf()
        await addToolGrant('ws1', url, 'echo')
        const loop = startRun()
        expect(bearerFor(ID, URL_S)).not.toBeNull()

        expect(signOutServer(ID).ok).toBe(true)

        expect(textOf(await call(loop))).toBe(SERVER_CHANGED('echo'))
        expect(steps.map((step) => `${step.outcome}:${step.reason}`)).toEqual(['refused:server-changed'])
        expect(h.asked).toEqual([])
        expect(defHash(recordOf())).toBe(hash)
        expect(urlOf()).toBe(url)

        expect(await call(startRun())).toBeNull()
        expect(vias.at(-1)).toBe('grant')
        expect(h.asked).toEqual([])
        expect(bearerFor(ID, URL_S)).toBeNull()
    })
})
