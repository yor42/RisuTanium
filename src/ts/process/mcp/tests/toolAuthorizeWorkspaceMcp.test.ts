/**
 * The gate for workspace server tools (`wsmcp:` URLs, #1268 S4): the real `authorizeToolCall`, the grants store, the
 * allowance module, the approval log, the run's client set and the record and ref writers, over an in-memory byte store with a
 * stub approver. Records come from `addServerRecord` and `writeServerRecord`, refs from `enableMcpServer` and
 * `removeMcpServer`, workspaces from `deleteWorkspace`; a run is `newToolLoop` + `beginRunServerClients` + `advertised`,
 * built like the Utility run owner builds it.
 *
 * (R) = regression reproducer: fails on the pre-change source through these exports; (G) = compatibility guard, passes before
 * and after; (N) = new behaviour, falsified by mutants. Nothing here proves a send: a decision that lets a call run is `null`
 * here and the dispatch checks that follow it are covered by `mcp.workspaceServer.test.ts` and `workspaceStdio.svelte.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, advertisedToolKey, type ToolLoopState, type ToolStep, type ToolStepVia } from '../../request/toolLoop'
import type { RPCToolCallContent } from '../mcplib'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    answer: 'once' as ToolDecision,
    /** Runs while the dialog is open, before it answers. */
    onAsk: null as null | ((request: ToolApprovalRequest) => void | Promise<void>),
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))
vi.mock('src/ts/drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('src/ts/storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('src/ts/skills/registry', () => ({ bundledFor: () => [] }))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest): Promise<ToolDecision> => {
        h.asked.push(request)
        await h.onAsk?.(request)
        return h.answer
    }),
}))

import { DBState } from 'src/ts/stores.svelte'
import { authorizeToolCall } from '../toolAuthorize'
import { addToolGrant, listToolGrants, resetToolGrantsForTests, revokeToolGrant, WORKSPACE_TOOL_GRANTS_KEY } from '../toolGrants'
import { allowanceClasses, allowanceKey, endAllowance, grantAllowance, hasAllowance } from '../toolAllowance.svelte'
import { addServerConversationGrant, hasServerConversationGrant, noteActiveConversation, resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { TOOL_AUDIT_KEY, flushAudit, listAudit, resetToolAuditForTests, type AuditEntry } from '../toolAudit'
import { addServerRecord, removeServerRecord, writeServerRecord } from '../library/mcpServerModel.svelte'
import { defHash } from '../library/mcpServerHash'
import type { McpServerRecord } from '../library/mcpServerRecord'
import { addDenyEntry, addHookRule, enableMcpServer, removeMcpServer } from '../../utility/workspace/workspaceConfig'
import { deleteWorkspace } from '../../utility/workspace/workspaceModel.svelte'
import { beginRunServerClients, endRunServerClients } from '../runServerClients'
import { LOOSE_SCOPE, markLooseRun } from '../../utility/library/looseRun'
import { resetLooseToolsForTests, setLooseServer } from '../../utility/library/looseTools.svelte'
import { resetAutoApproveForTests, setAutoApprove, type AutoApproveMode } from '../autoApprove.svelte'

const WS = 'internal:workspace'
const THIRD = 'https://srv.example/mcp'
const STDIO_MODULE = 'stdio:{"command":"x"}'
const PLUGIN = 'plugin:thing'
const TOOLS = ['echo', 'echo2', 'write_file', 'edit_file']
const CLASS_OF = { http: 'network-mcp', stdio: 'stdio-call' } as const
const SERVER_CHANGED = (name: string) => `Tool ${name} was not run: its server was changed or removed during this reply. Start a new reply to use it.`
const NOT_AVAILABLE = (name: string) => `Tool ${name} is not available.`
const NOT_ALLOWED = (name: string) => `Tool ${name} is not allowed in this workspace.`

let store: MemoryByteStore
let seq = 0
let runs: ToolLoopState[] = []
let steps: ToolStep[] = []
const vias: ToolStepVia[] = []

const nextRev = () => (++seq).toString(16).padStart(32, '0')

function recordOf(id: string): McpServerRecord {
    const found = (DBState.db.utilityMcpServers as unknown as McpServerRecord[]).find((record) => record.id === id)
    if (found === undefined) {
        throw new Error(`no record ${id}`)
    }
    return found
}

/** A record written by the real writer and enabled by the real ref writer in each workspace of `workspaces`. */
function addRecord(id = 'srv', kind: 'http' | 'stdio' = 'http', workspaces: string[] = ['ws1']): void {
    const input = kind === 'http'
        ? { kind, name: `Server ${id}`, url: `https://mcp.example.invalid/${id}` }
        : { kind, name: `Server ${id}`, command: 'npx', args: ['-y', 'pkg'], env: [] as [string, string][] }
    const added = addServerRecord(input, { newId: () => id, newRev: nextRev, now: () => 1 })
    expect(added.ok, JSON.stringify(added)).toBe(true)
    for (const ws of workspaces) {
        expect(enableMcpServer(ws, id, 1).ok).toBe(true)
    }
}

const urlOf = (id = 'srv'): string => {
    const record = recordOf(id)
    return `wsmcp:${record.kind}/${id}/${defHash(record)}`
}

/** Edits the stored definition (a new `rev` and a new definition hash); `url` sets an http server's address. */
function editServer(id = 'srv', url?: string): void {
    const record = recordOf(id)
    const result = record.kind === 'http'
        ? writeServerRecord(id, { url: url ?? `https://mcp.example.invalid/${id}/${nextRev()}` }, 'user-edit', { newRev: nextRev, now: () => 2 })
        : writeServerRecord(id, { args: ['-y', `pkg-${nextRev()}`] }, 'user-edit', { newRev: nextRev, now: () => 2 })
    expect(result.ok, JSON.stringify(result)).toBe(true)
}

/** The index of the reference to `id` in the workspace's `enabledMcp`, with the stored reference. */
function refOf(ws: string, id: string): { index: number, ref: unknown } {
    const workspace = (DBState.db.utilityWorkspaces ?? []).find((candidate) => candidate.id === ws)
    const list = ((workspace?.config as { enabledMcp?: unknown[] } | undefined)?.enabledMcp ?? [])
    const index = list.findIndex((entry) => (entry as { id?: string }).id === id)
    return { index, ref: list[index] }
}

function disableServer(ws: string, id = 'srv'): void {
    const { index, ref } = refOf(ws, id)
    expect(removeMcpServer(ws, index, ref).ok).toBe(true)
}

async function removeRecord(id = 'srv'): Promise<void> {
    const entry = (DBState.db.utilityMcpServers as unknown as unknown[]).find((raw) => (raw as { id?: string }).id === id)
    expect((await removeServerRecord(entry, async () => true)).ok).toBe(true)
}

/** A run bound to `ws` that advertises the tools of each listed server (and of the module clients) and holds a client set. */
function startRun(ws = 'ws1', ids: string[] = ['srv'], extra: Array<[string, string]> = []): ToolLoopState {
    const loop = newToolLoop(null)
    loop.workspace = { id: ws }
    loop.advertised = new Set([
        ...ids.flatMap((id) => TOOLS.map((tool) => advertisedToolKey(tool, urlOf(id)))),
        ...['write_file', 'edit_file'].map((tool) => advertisedToolKey(tool, WS)),
        advertisedToolKey('remote_tool', THIRD),
        advertisedToolKey('remote_tool', STDIO_MODULE),
        advertisedToolKey('remote_tool', PLUGIN),
        ...extra.map(([tool, url]) => advertisedToolKey(tool, url)),
    ])
    loop.onStep = (step) => { steps.push(step) }
    beginRunServerClients(loop, ws)
    runs.push(loop)
    return loop
}

const call = (loop: ToolLoopState, name: string, args: unknown, url: string) =>
    authorizeToolCall(name, args, { mcpURL: url, toolLoop: loop, onVia: (via) => { vias.push(via) } })

const textOf = (content: RPCToolCallContent[] | null): string | null =>
    content === null ? null : content.map((part) => part.type === 'text' ? part.text : '').join('|')

/** The log in the order it was written. */
async function logged(): Promise<AuditEntry[]> {
    await flushAudit()
    return (await listAudit()).reverse()
}

const decisions = (entries: AuditEntry[]) => entries.map((entry) => `${entry.dec}:${entry.src ?? '-'}:${entry.why ?? '-'}`)

function storedGrants(): { grants: Record<string, Record<string, Record<string, unknown>>> } | null {
    const bytes = store.files.get(WORKSPACE_TOOL_GRANTS_KEY)
    return bytes === undefined ? null : JSON.parse(new TextDecoder().decode(bytes))
}

function breakAuditWrites(): void {
    store.failWrite = (key) => key === TOOL_AUDIT_KEY ? new Error('disk full') : null
}

/** Holds the next write of `key` until the returned function is called; `onHeld` runs when the write starts. */
function holdWrite(key: string, onHeld: () => void): () => void {
    const original = store.write.bind(store)
    let release = () => { }
    const gate = new Promise<void>((resolve) => { release = resolve })
    let held = false
    vi.spyOn(store, 'write').mockImplementation(async (writtenKey, bytes, condition) => {
        if (writtenKey === key && !held) {
            held = true
            onHeld()
            await gate
        }
        return original(writtenKey, bytes, condition)
    })
    return release
}

beforeEach(() => {
    vi.useRealTimers()
    store = createMemoryByteStore()
    h.store = store
    h.asked.length = 0
    h.answer = 'once'
    h.onAsk = null
    resetAutoApproveForTests()
    vias.length = 0
    steps = []
    runs = []
    seq = 0
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetServerChatGrantsForTests()
    DBState.db = {
        utilityWorkspaces: [
            { id: 'ws1', name: 'One', createdAt: 1, files: [] },
            { id: 'ws2', name: 'Two', createdAt: 1, files: [] },
        ],
    } as unknown as Database
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

afterEach(async () => {
    for (const loop of runs) {
        endRunServerClients(loop)
    }
    await flushAudit()
    vi.restoreAllMocks()
})

describe('the dialog of a workspace server call (T17)', () => {
    test.each(['http', 'stdio'] as const)('(R) %s: once, this reply, always and deny; no server offer, no action line, no replacement, also for write_file and edit_file', async (kind) => {
        addRecord('srv', kind)
        const loop = startRun()
        loop.conversation = { key: 'utility:c1', mode: 'utility' }
        noteActiveConversation('utility:c1')

        for (const tool of ['echo', 'write_file', 'edit_file']) {
            h.asked.length = 0
            expect(await call(loop, tool, { path: 'a.md', text: 'x', old_text: 'a', new_text: 'b' }, urlOf())).toBeNull()

            expect(h.asked).toHaveLength(1)
            expect(h.asked[0].view).toMatchObject({
                offerAlways: true, offerRun: true, runClass: CLASS_OF[kind], action: [], replacement: null, instructionTarget: false,
            })
            expect(h.asked[0].view?.offerServer).not.toBe(true)
        }
    })

    test('(R) a server answer for a workspace server is denied and creates no conversation grant', async () => {
        addRecord('srv')
        const loop = startRun()
        loop.conversation = { key: 'utility:c1', mode: 'utility' }
        noteActiveConversation('utility:c1')
        h.answer = 'server'

        const result = await call(loop, 'echo', {}, urlOf())

        expect(textOf(result)).toBe('Denied by the user: echo')
        expect(hasServerConversationGrant('utility:c1', urlOf())).toBe(false)
    })

    test('(R) a conversation server grant seeded for a workspace server url does not cover its call', async () => {
        addRecord('srv')
        const loop = startRun()
        loop.conversation = { key: 'utility:c1', mode: 'utility' }
        noteActiveConversation('utility:c1')
        addServerConversationGrant('utility:c1', urlOf())

        expect(await call(loop, 'echo', {}, urlOf())).toBeNull()

        expect(h.asked).toHaveLength(1)
        expect(vias).toEqual(['dialog'])
    })

    test.each([
        ['a module http server', THIRD],
        ['a module stdio server', STDIO_MODULE],
        ['a plugin server', PLUGIN],
    ])('(G) %s keeps today\'s dialog: a server offer, no always, no run, and its conversation grant still covers', async (_label, url) => {
        addRecord('srv')
        const loop = startRun()
        loop.conversation = { key: 'utility:c1', mode: 'utility' }
        noteActiveConversation('utility:c1')

        await call(loop, 'remote_tool', {}, url)
        expect(h.asked[0].view).toMatchObject({ offerServer: true, offerAlways: false })
        expect(h.asked[0].view?.offerRun).not.toBe(true)

        h.asked.length = 0
        h.answer = 'server'
        await call(loop, 'remote_tool', {}, url)
        h.answer = 'deny'
        expect(await call(loop, 'remote_tool', {}, url)).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(await lookupAlways(url)).toBe('none')
    })
})

async function lookupAlways(url: string): Promise<string> {
    const { lookupToolGrant } = await import('../toolGrants')
    return await lookupToolGrant('ws1', url, 'remote_tool', 'network-mcp')
}

describe('"always" for a workspace server (T18)', () => {
    test.each(['http', 'stdio'] as const)('(R) %s: always saves under the definition-hash url, the next call is covered, an edit asks again', async (kind) => {
        addRecord('srv', kind)
        const first = urlOf()
        h.answer = 'always'
        expect(await call(startRun(), 'echo', {}, first)).toBeNull()
        expect(storedGrants()?.grants.ws1[first].echo).toMatchObject({ cap: CLASS_OF[kind], exp: null })
        expect(h.asked).toHaveLength(1)

        h.answer = 'deny'
        expect(await call(startRun(), 'echo', {}, first)).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(vias.at(-1)).toBe('grant')

        editServer()
        const second = urlOf()
        expect(second).not.toBe(first)
        expect(textOf(await call(startRun(), 'echo', {}, second))).toBe('Denied by the user: echo')
        expect(h.asked).toHaveLength(2)
    })

    test('(R) a server edited from A to B and back to A asks again: the url carries the revision', async () => {
        addRecord('srv')
        const original = recordOf('srv').http?.url ?? ''
        const first = urlOf()
        h.answer = 'always'
        await call(startRun(), 'echo', {}, first)
        editServer('srv', 'https://mcp.example.invalid/other')
        editServer('srv', original)
        expect(urlOf()).not.toBe(first)

        h.answer = 'deny'
        expect(textOf(await call(startRun(), 'echo', {}, urlOf()))).toBe('Denied by the user: echo')
        expect(h.asked).toHaveLength(2)
    })

    test('(N) a grant of workspace ws1 does not cover the same server in a run of ws2', async () => {
        addRecord('srv', 'http', ['ws1', 'ws2'])
        h.answer = 'always'
        await call(startRun('ws1'), 'echo', {}, urlOf())
        h.answer = 'deny'

        expect(textOf(await call(startRun('ws2'), 'echo', {}, urlOf()))).toBe('Denied by the user: echo')
        expect(h.asked).toHaveLength(2)
    })

    test('(N) the dialog does not offer always while a restore holds the grants, and an always answer then is a denial', async () => {
        addRecord('srv')
        const { clearToolGrantsForRestore } = await import('../toolGrants')
        const cleared = await clearToolGrantsForRestore()
        h.answer = 'always'

        const result = await call(startRun(), 'echo', {}, urlOf())

        expect(h.asked[0].view?.offerAlways).toBe(false)
        expect(textOf(result)).toBe('Denied by the user: echo')
        if (cleared.ok) {
            cleared.release()
        }
    })
})

describe('"allow for this reply" for a workspace server (T20)', () => {
    test('(R) run covers that server and class for the run, via run, and logs the covered call first', async () => {
        addRecord('srv')
        addRecord('other')
        const loop = startRun('ws1', ['srv', 'other'])
        h.answer = 'run'
        expect(await call(loop, 'echo', {}, urlOf())).toBeNull()
        h.answer = 'deny'

        expect(await call(loop, 'echo2', {}, urlOf())).toBeNull()
        expect(vias.at(-1)).toBe('run')
        expect(h.asked).toHaveLength(1)
        expect(allowanceClasses(loop)).toEqual(['network-mcp'])
        // Another server of the same class in the same workspace is not covered by it.
        expect(textOf(await call(loop, 'echo', {}, urlOf('other')))).toBe('Denied by the user: echo')
        // The run's own workspace-file classes are not covered either.
        expect(hasAllowance(loop, allowanceKey('ws1', 'workspace-write'))).toBe(false)
        expect(decisions(await logged()).slice(0, 2)).toEqual(['run:dialog:-', 'covered:run:-'])
    })

    test('(N) the end of the allowance writes revoked with the workspace server url', async () => {
        addRecord('srv')
        const loop = startRun()
        h.answer = 'run'
        await call(loop, 'echo', {}, urlOf())

        endAllowance(loop)

        await vi.waitFor(async () => {
            const entry = (await logged()).find((candidate) => candidate.dec === 'revoked')
            expect(entry).toMatchObject({ dec: 'revoked', src: 'run', cap: 'network-mcp', srv: urlOf() })
        })
    })

    test('(N) an allowance given for ws1 does not cover the same server in ws2', async () => {
        addRecord('srv', 'http', ['ws1', 'ws2'])
        const loop = startRun('ws2')
        grantAllowance(loop, allowanceKey('ws1', 'network-mcp', urlOf()))
        h.answer = 'deny'

        expect(textOf(await call(loop, 'echo', {}, urlOf()))).toBe('Denied by the user: echo')
        expect(h.asked).toHaveLength(1)
    })

    test('(N) a stdio server is its own class: a network allowance does not cover it', async () => {
        addRecord('srv')
        addRecord('prog', 'stdio')
        const loop = startRun('ws1', ['srv', 'prog'])
        h.answer = 'run'
        await call(loop, 'echo', {}, urlOf())
        h.answer = 'deny'

        expect(textOf(await call(loop, 'echo', {}, urlOf('prog')))).toBe('Denied by the user: echo')
    })
})

describe('refusals before any question (T21, T22)', () => {
    test('(R) T21 a workspace server call outside the advertised set, or with none, is unadvertised, also with a deny rule', async () => {
        addRecord('srv')
        expect(addDenyEntry('ws1', 'tools', 'echo').ok).toBe(true)
        const unlisted = startRun()
        unlisted.advertised = new Set([advertisedToolKey('other', urlOf())])
        const none = startRun()
        none.advertised = undefined

        expect(textOf(await call(unlisted, 'echo', {}, urlOf()))).toBe(NOT_AVAILABLE('echo'))
        expect(textOf(await call(none, 'echo', {}, urlOf()))).toBe(NOT_AVAILABLE('echo'))

        expect(h.asked).toEqual([])
        expect(steps.map((step) => step.reason)).toEqual(['unadvertised', 'unadvertised'])
        expect((await logged()).map((entry) => entry.why)).toEqual(['unadvertised', 'unadvertised'])
    })

    test('(R) T21 a workspace server call with no bound workspace is no-workspace, with no dialog', async () => {
        addRecord('srv')
        const loop = startRun()
        loop.workspace = undefined

        expect(textOf(await call(loop, 'echo', {}, urlOf()))).toBe(NOT_AVAILABLE('echo'))

        expect(h.asked).toEqual([])
        expect(steps.map((step) => step.reason)).toEqual(['no-workspace'])
    })

    test.each([
        ['the tool name', 'echo', 'http'],
        ['the network class', 'network-mcp', 'http'],
        ['the stdio class', 'stdio-call', 'stdio'],
    ] as const)('(N) T22 a deny entry for %s refuses with no cover and no dialog, also while a grant and an allowance are held', async (_label, entry, kind) => {
        addRecord('srv', kind)
        const url = urlOf()
        expect(await addToolGrant('ws1', url, 'echo')).toBe(true)
        const loop = startRun()
        grantAllowance(loop, allowanceKey('ws1', CLASS_OF[kind], url))
        expect(addDenyEntry('ws1', 'tools', entry).ok).toBe(true)

        expect(textOf(await call(loop, 'echo', {}, url))).toBe(NOT_ALLOWED('echo'))

        expect(h.asked).toEqual([])
        expect(vias).toEqual([])
        expect(decisions(await logged())).toEqual(['refused:-:deny-list'])
    })

    test('(N) T22 a hook deny rule refuses a covered workspace server call before any cover or dialog', async () => {
        addRecord('srv')
        const url = urlOf()
        await addToolGrant('ws1', url, 'echo')
        const loop = startRun()
        grantAllowance(loop, allowanceKey('ws1', 'network-mcp', url))
        expect(addHookRule('ws1', { label: 'No echo', on: 'before-tool-call', do: 'deny', when: { tools: ['echo'] } }).ok).toBe(true)

        expect(textOf(await call(loop, 'echo', {}, url))).toBe('Tool echo is not allowed by a workspace rule.')

        expect(h.asked).toEqual([])
        expect(decisions(await logged())).toEqual(['refused:-:hook'])
    })
})

describe('the audit comes first for a covered workspace server call (T50)', () => {
    test('(N) a grant-covered call whose entry cannot be written asks again with audit-unwritable', async () => {
        addRecord('srv')
        await addToolGrant('ws1', urlOf(), 'echo')
        breakAuditWrites()

        expect(await call(startRun(), 'echo', {}, urlOf())).toBeNull()

        expect(h.asked).toHaveLength(1)
        expect((await listAudit())[0]).toMatchObject({ dec: 'once', src: 'dialog', why: 'audit-unwritable' })
    })

    test('(N) a run-covered call whose entry cannot be written asks again with audit-unwritable', async () => {
        addRecord('srv')
        const loop = startRun()
        grantAllowance(loop, allowanceKey('ws1', 'network-mcp', urlOf()))
        breakAuditWrites()

        expect(await call(loop, 'echo', {}, urlOf())).toBeNull()

        expect(h.asked).toHaveLength(1)
        expect((await listAudit())[0]).toMatchObject({ dec: 'once', src: 'dialog', why: 'audit-unwritable' })
    })

    test('(N) a covered call is already in the file when the gate lets it through', async () => {
        addRecord('srv')
        await addToolGrant('ws1', urlOf(), 'echo')

        expect(await call(startRun(), 'echo', {}, urlOf())).toBeNull()

        const written = JSON.parse(new TextDecoder().decode(store.files.get(TOOL_AUDIT_KEY)!)).entries
        expect(written.map((entry: AuditEntry) => `${entry.dec}:${entry.src}`)).toEqual(['covered:grant'])
    })
})

describe('a changed server is refused (T54, T76)', () => {
    const changes: Array<[string, (kind: 'http' | 'stdio') => void | Promise<void>]> = [
        ['edited', () => editServer()],
        ['removed', () => removeRecord()],
        ['disabled in the workspace', () => disableServer('ws1')],
    ]

    test.each([
        ...changes.flatMap(([label, change]) => (['http', 'stdio'] as const).map((kind) => [label, kind, change] as const)),
    ])('(R) %s (%s) before the call: server-changed, audit refused/unadvertised, the changed text and no dialog', async (_label, kind, change) => {
        addRecord('srv', kind)
        const url = urlOf()
        const loop = startRun()
        await change(kind)

        expect(textOf(await call(loop, 'echo', {}, url))).toBe(SERVER_CHANGED('echo'))

        expect(h.asked).toEqual([])
        expect(steps.map((step) => `${step.outcome}:${step.reason}`)).toEqual(['refused:server-changed'])
        expect(decisions(await logged())).toEqual(['refused:-:unadvertised'])
    })

    test.each([
        ['edited', () => editServer()],
        ['disabled in the workspace', () => disableServer('ws1')],
    ] as Array<[string, () => void]>)('(N) %s: a held grant and a held allowance do not cover the old url', async (_label, change) => {
        addRecord('srv')
        const url = urlOf()
        await addToolGrant('ws1', url, 'echo')
        const loop = startRun()
        grantAllowance(loop, allowanceKey('ws1', 'network-mcp', url))
        await change()

        expect(textOf(await call(loop, 'echo', {}, url))).toBe(SERVER_CHANGED('echo'))

        expect(vias).toEqual([])
        expect(decisions(await logged())).toEqual(['refused:-:unadvertised'])
    })

    test.each(['http', 'stdio'] as const)('(R) T54c %s: disabled and enabled again within the reply is still refused; the next reply lists it normally', async (kind) => {
        addRecord('srv', kind)
        const url = urlOf()
        const loop = startRun()
        disableServer('ws1')
        expect(enableMcpServer('ws1', 'srv', 3).ok).toBe(true)
        expect(urlOf()).toBe(url)

        expect(textOf(await call(loop, 'echo', {}, url))).toBe(SERVER_CHANGED('echo'))
        expect(h.asked).toEqual([])

        expect(await call(startRun(), 'echo', {}, url)).toBeNull()
    })

    test('(R) T76 a changed server alone is server-changed with the log reason unadvertised and no dialog', async () => {
        addRecord('srv')
        const loop = startRun()
        const url = urlOf()
        editServer()

        const result = await call(loop, 'echo', {}, url)

        expect(textOf(result)).toBe(SERVER_CHANGED('echo'))
        expect(steps).toHaveLength(1)
        expect(steps[0]).toMatchObject({ outcome: 'refused', reason: 'server-changed' })
        expect(h.asked).toEqual([])
    })

    test('(N) a url of an old definition is refused in a run begun after the edit, and so is a server not enabled in the workspace', async () => {
        addRecord('srv')
        addRecord('away', 'http', ['ws2'])
        const old = urlOf()
        const away = urlOf('away')
        editServer()
        const late = startRun('ws1', ['srv'], [['echo', old], ['echo', away]])

        expect(textOf(await call(late, 'echo', {}, old))).toBe(SERVER_CHANGED('echo'))
        expect(textOf(await call(late, 'echo', {}, away))).toBe(SERVER_CHANGED('echo'))

        expect(h.asked).toEqual([])
        expect(vias).toEqual([])
        expect(await call(late, 'echo', {}, urlOf())).toBeNull()
    })

    test('(G) a call to a server that is unchanged still reaches the dialog and runs', async () => {
        addRecord('srv')
        expect(await call(startRun(), 'echo', {}, urlOf())).toBeNull()
        expect(h.asked).toHaveLength(1)
    })

    test('(N) another workspace\'s run keeps its server when one workspace disables it', async () => {
        addRecord('srv', 'http', ['ws1', 'ws2'])
        const other = startRun('ws2')
        disableServer('ws1')

        expect(await call(other, 'echo', {}, urlOf())).toBeNull()
    })
})

describe('a deleted workspace (T67, T78)', () => {
    test('(R) T67a before the call: server-changed, not the deny list', async () => {
        addRecord('srv')
        const loop = startRun()
        const url = urlOf()
        expect(deleteWorkspace('ws1')).toBe(true)

        expect(textOf(await call(loop, 'echo', {}, url))).toBe(SERVER_CHANGED('echo'))
        expect(steps.map((step) => step.reason)).toEqual(['server-changed'])
        expect(h.asked).toEqual([])
    })

    test('(R) T67b while the dialog is open: server-changed after the answer', async () => {
        addRecord('srv')
        const loop = startRun()
        h.onAsk = () => { deleteWorkspace('ws1') }

        expect(textOf(await call(loop, 'echo', {}, urlOf()))).toBe(SERVER_CHANGED('echo'))
        expect(steps.map((step) => step.reason)).toEqual(['server-changed'])
    })

    test('(N) T67c while the covered entry is being written: server-changed, after the covered entry', async () => {
        addRecord('srv')
        const url = urlOf()
        await addToolGrant('ws1', url, 'echo')
        const loop = startRun()
        const release = holdWrite(TOOL_AUDIT_KEY, () => { deleteWorkspace('ws1') })

        const pending = call(loop, 'echo', {}, url)
        await vi.waitFor(() => expect(refOf('ws1', 'srv').index).toBe(-1))
        release()

        expect(textOf(await pending)).toBe(SERVER_CHANGED('echo'))
        expect(steps.map((step) => step.reason)).toEqual(['server-changed'])
        // The deletion's own `revoked` entry (its grants go with it) is not a decision of this call.
        expect(decisions((await logged()).filter((entry) => entry.dec !== 'revoked'))).toEqual(['covered:grant:-', 'refused:-:unadvertised'])
    })

    test('(R) T78 a deleted workspace gives a workspace server call server-changed and keeps deny-list for the built-in client', async () => {
        addRecord('srv')
        const loop = startRun()
        const url = urlOf()
        deleteWorkspace('ws1')

        expect(textOf(await call(loop, 'echo', {}, url))).toBe(SERVER_CHANGED('echo'))
        // `missing` also covers a workspace list that is not an array or an empty id; each is a refusal.
        expect(textOf(await call(loop, 'write_file', { path: 'a.md', text: 'x' }, WS))).toBe(NOT_ALLOWED('write_file'))
        expect(steps.map((step) => step.reason)).toEqual(['server-changed', 'deny-list'])
    })

    test('(R) T78 a workspace list that is not an array refuses a workspace server call as server-changed', async () => {
        addRecord('srv')
        const loop = startRun()
        const url = urlOf()
        ;(DBState.db as unknown as { utilityWorkspaces: unknown }).utilityWorkspaces = 'broken'

        expect(textOf(await call(loop, 'echo', {}, url))).toBe(SERVER_CHANGED('echo'))
    })
})

describe('the deny list and hook rules judge first (T74, T75)', () => {
    test('(G) T74 a deny-listed tool of a changed server is refused as deny-list', async () => {
        addRecord('srv')
        const url = urlOf()
        const loop = startRun()
        addDenyEntry('ws1', 'tools', 'echo')
        editServer()

        expect(await call(loop, 'echo', {}, url)).toEqual([{ type: 'text', text: NOT_ALLOWED('echo') }])

        expect(steps.map((step) => step.reason)).toEqual(['deny-list'])
        expect(decisions(await logged())).toEqual(['refused:-:deny-list'])
        expect(h.asked).toEqual([])
    })

    test('(G) T74 a deny-listed class of a changed server is refused as deny-list', async () => {
        addRecord('srv')
        const url = urlOf()
        const loop = startRun()
        addDenyEntry('ws1', 'tools', 'network-mcp')
        editServer()

        expect(textOf(await call(loop, 'echo', {}, url))).toBe(NOT_ALLOWED('echo'))
        expect(steps.map((step) => step.reason)).toEqual(['deny-list'])
    })

    test('(G) T75 a hook-denied tool of a changed server is refused by the hook, with its key', async () => {
        addRecord('srv')
        const url = urlOf()
        const loop = startRun()
        addHookRule('ws1', { label: 'No echo', on: 'before-tool-call', do: 'deny', when: { tools: ['echo'] } })
        editServer()

        expect(textOf(await call(loop, 'echo', {}, url))).toBe('Tool echo is not allowed by a workspace rule.')

        expect(steps.map((step) => step.reason)).toEqual(['hook'])
        const [entry] = await logged()
        expect(entry).toMatchObject({ dec: 'refused', why: 'hook', ws: 'ws1' })
        expect(entry.hook).toMatch(/^before-tool-call:/)
    })

    test('(N) T77 the workspace list is read with no await between the policy view read and the changed-server check', async () => {
        addRecord('srv')
        const url = urlOf()
        const loop = startRun()
        editServer()
        const real = DBState.db
        let flushed = false
        const seen: boolean[] = []
        DBState.db = {
            get utilityWorkspaces() {
                seen.push(flushed)
                if (seen.length === 1) {
                    queueMicrotask(() => { flushed = true })
                }
                return real.utilityWorkspaces
            },
            utilityMcpServers: real.utilityMcpServers,
        } as unknown as Database
        loop.onStep = (step) => { seen.push(flushed); steps.push(step) }

        expect(textOf(await call(loop, 'echo', {}, url))).toBe(SERVER_CHANGED('echo'))

        // The view read and the offered-check read both happened before the queued microtask could run; the step hook is the first look after.
        expect(seen.length).toBeGreaterThanOrEqual(3)
        expect(seen.slice(0, -1).every((value) => value === false)).toBe(true)
        expect(steps.map((step) => step.reason)).toEqual(['server-changed'])
    })
})

describe('stale rows are never removed by the app (T81)', () => {
    test('(G) a grant of an old definition survives an edit, a decision on it, a new always under the new url and a record removal; revoke removes it', async () => {
        addRecord('srv')
        const oldUrl = urlOf()
        expect(await addToolGrant('ws1', oldUrl, 'echo')).toBe(true)
        const oldRun = startRun()
        editServer()
        const newUrl = urlOf()

        expect(textOf(await call(oldRun, 'echo', {}, oldUrl))).toBe(SERVER_CHANGED('echo'))
        h.answer = 'always'
        expect(await call(startRun(), 'echo', {}, newUrl)).toBeNull()
        await removeRecord()
        await listToolGrants()

        const rows = await listToolGrants()
        // The list judges the row's own shape; whether its server still exists is for the settings page to show.
        expect(rows.map((row) => row.url).sort()).toEqual([newUrl, oldUrl].sort())
        expect(await revokeToolGrant('ws1', oldUrl, 'echo')).toBe(true)
        expect((await listToolGrants()).map((row) => row.url)).toEqual([newUrl])
    })
})

describe('a server changed while a question or a save is pending (T85)', () => {
    test('(N) T85a an edit while the dialog is open: always saves no row and run grants no allowance', async () => {
        addRecord('srv')
        const url = urlOf()
        h.onAsk = () => { editServer() }
        h.answer = 'always'

        expect(textOf(await call(startRun(), 'echo', {}, url))).toBe(SERVER_CHANGED('echo'))
        expect(storedGrants()?.grants?.ws1?.[url]).toBeUndefined()

        const loop = startRun('ws1', ['srv'], [['echo', url]])
        h.answer = 'run'
        h.onAsk = () => { editServer() }
        expect(textOf(await call(loop, 'echo', {}, url))).toBe(SERVER_CHANGED('echo'))
        expect(allowanceClasses(loop)).toEqual([])
    })

    test('(N) T85a the user\'s deny while the server changed is still logged as a dialog deny', async () => {
        addRecord('srv')
        const url = urlOf()
        h.onAsk = () => { editServer() }
        h.answer = 'deny'

        expect(textOf(await call(startRun(), 'echo', {}, url))).toBe('Denied by the user: echo')

        expect(decisions(await logged())).toEqual(['deny:dialog:-'])
    })

    test('(N) T85b an edit while the always row is being saved: server-changed, the answer logged first, the old row kept', async () => {
        addRecord('srv')
        const url = urlOf()
        h.answer = 'always'
        const loop = startRun()
        const release = holdWrite(WORKSPACE_TOOL_GRANTS_KEY, () => { editServer() })

        const pending = call(loop, 'echo', {}, url)
        await vi.waitFor(() => expect(urlOf()).not.toBe(url))
        release()

        expect(textOf(await pending)).toBe(SERVER_CHANGED('echo'))
        expect(decisions(await logged())).toEqual(['always:dialog:-', 'refused:-:unadvertised'])
        expect(storedGrants()?.grants.ws1[url].echo).toBeDefined()
    })
})

describe('the auto-approve choice and a workspace server (T69)', () => {
    test.each<[AutoApproveMode, number, string]>([['ask', 1, 'dialog'], ['files', 1, 'dialog'], ['everything', 0, 'auto']])('with %s a server call asks %i time(s)', async (mode, asked, via) => {
        addRecord('srv')
        const loop = startRun()
        loop.conversation = { key: 'utility:c1', mode: 'utility' }
        await setAutoApprove({ kind: 'chat', id: 'utility:c1' }, mode)

        expect(await call(loop, 'echo', {}, urlOf())).toBeNull()

        expect(h.asked).toHaveLength(asked)
        expect(vias).toEqual([via])
    })

    test('a server edited while the choice is being read is not run', async () => {
        addRecord('srv')
        const url = urlOf()
        const loop = startRun()
        loop.conversation = { key: 'utility:c1', mode: 'utility' }
        await setAutoApprove({ kind: 'chat', id: 'utility:c1' }, 'everything')
        const store = h.store!
        const read = store.read.bind(store)
        vi.spyOn(store, 'read').mockImplementation(async (key) => {
            if (key === 'consent/auto-approve.json') {
                editServer()
            }
            return await read(key)
        })

        expect(textOf(await call(loop, 'echo', {}, url))).toBe(SERVER_CHANGED('echo'))
        expect(h.asked).toHaveLength(0)
        expect(vias).toEqual([])
    })
})

describe('what a stored or shown value carries (T68)', () => {
    test('(G) the canary in the server record never reaches the dialog request, the log or the grants file', async () => {
        const canary = 'CANARY-SERVER-SECRET'
        const added = addServerRecord(
            { kind: 'http', name: 'Docs', url: `https://mcp.example.invalid/${canary}` },
            { newId: () => 'srv', newRev: nextRev, now: () => 1 },
        )
        expect(added.ok).toBe(true)
        enableMcpServer('ws1', 'srv', 1)
        const url = urlOf()
        h.answer = 'always'
        const loop = startRun()

        await call(loop, 'echo', {}, url)
        h.answer = 'run'
        await call(startRun(), 'echo2', {}, url)
        endAllowance(loop)
        await flushAudit()

        const audit = new TextDecoder().decode(store.files.get(TOOL_AUDIT_KEY)!)
        const grants = new TextDecoder().decode(store.files.get(WORKSPACE_TOOL_GRANTS_KEY)!)
        expect(JSON.stringify(h.asked)).not.toContain(canary)
        expect(audit).not.toContain(canary)
        expect(grants).not.toContain(canary)
        expect(url).not.toContain(canary)
    })
})

describe('a run without a workspace and the user\'s own list (#3057 L16)', () => {
    /** Built like the run owner builds it: no workspace, the scope marked, the clients begun under the list's scope. */
    function looseRun(marked = true): ToolLoopState {
        const loop = newToolLoop(null)
        loop.advertised = new Set([
            advertisedToolKey('echo', urlOf()),
            ...['read_file', 'write_file', 'read_skill'].map((tool) => advertisedToolKey(tool, WS)),
        ])
        if (marked) {
            markLooseRun(loop)
        }
        beginRunServerClients(loop, LOOSE_SCOPE)
        runs.push(loop)
        return loop
    }

    beforeEach(async () => {
        resetLooseToolsForTests()
        addRecord('srv', 'http', [])
        expect(await setLooseServer('srv', true)).toEqual({ ok: true })
    })

    test('a ticked server is asked about like a workspace server, with "always" worded for these chats', async () => {
        expect(await call(looseRun(), 'echo', {}, urlOf())).toBeNull()
        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].view).toMatchObject({ offerAlways: true, offerRun: true, noWorkspace: true })
    })

    test('"always" is saved for these chats and asks no more there, and still asks in a workspace', async () => {
        h.answer = 'always'
        await call(looseRun(), 'echo', {}, urlOf())
        expect((await listToolGrants()).map((row) => row.workspaceId)).toEqual([LOOSE_SCOPE])
        expect(await call(looseRun(), 'echo', {}, urlOf())).toBeNull()
        expect(h.asked).toHaveLength(1)
        enableMcpServer('ws1', 'srv', 1)
        await call(startRun(), 'echo', {}, urlOf())
        expect(h.asked).toHaveLength(2)
        expect(h.asked[1].view?.noWorkspace).toBeUndefined()
    })

    test('a run nobody marked, as a scheduled run is, is refused with no question', async () => {
        expect(textOf(await call(looseRun(false), 'echo', {}, urlOf()))).toBe(NOT_AVAILABLE('echo'))
        expect(h.asked).toEqual([])
    })

    test('an untick, and an untick followed by a new tick, end the server for the running reply', async () => {
        const loop = looseRun()
        await setLooseServer('srv', false)
        expect(textOf(await call(loop, 'echo', {}, urlOf()))).toBe(SERVER_CHANGED('echo'))
        await setLooseServer('srv', true)
        expect(textOf(await call(loop, 'echo', {}, urlOf()))).toBe(SERVER_CHANGED('echo'))
        expect(h.asked).toEqual([])
    })

    test('a server whose definition changed during the reply without an untick, as a sync can do it, is refused', async () => {
        const loop = looseRun()
        const list = DBState.db.utilityMcpServers as unknown as Array<{ http: { url: string } }>
        list[0] = { ...list[0], http: { url: 'https://other.example.invalid/x' } }
        loop.advertised = new Set([...loop.advertised!, advertisedToolKey('echo', urlOf())])
        expect(textOf(await call(loop, 'echo', {}, urlOf()))).toBe(SERVER_CHANGED('echo'))
        expect(h.asked).toEqual([])
    })

    test('the workspace file tools stay refused, and only read_skill passes', async () => {
        const loop = looseRun()
        expect(textOf(await call(loop, 'read_file', { path: 'a' }, WS))).toBe(NOT_AVAILABLE('read_file'))
        expect(textOf(await call(loop, 'write_file', { path: 'a', text: 'b' }, WS))).toBe(NOT_AVAILABLE('write_file'))
        expect(await call(loop, 'read_skill', { name: 'x' }, WS)).toBeNull()
        expect(textOf(await call(looseRun(false), 'read_skill', { name: 'x' }, WS))).toBe(NOT_AVAILABLE('read_skill'))
        expect(h.asked).toEqual([])
    })
})
