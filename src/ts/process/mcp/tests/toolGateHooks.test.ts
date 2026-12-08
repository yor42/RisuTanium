// @vitest-environment happy-dom
/**
 * Workspace hook rules at the tool gate (#1270 H2a): the real `authorizeToolCall`, grants, allowance and approval log over
 * an in-memory byte store with a stub approver that answers `once`. Every `config.hooks` is written by the real H1 mutators
 * (`addHookRule`, `addDenyEntry`, `setHookRuleOff`) on a plain workspace record, so the stored shape is the producer's.
 *
 * (R) = regression reproducer: its first assertion is the base observable, so it fails by assertion before the hook exists.
 * (G) = compatibility guard: it passes with and without the hook evaluation. Expected texts and keys are literals on
 * purpose; nothing here imports the hook engine.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database, UtilityWorkspace } from 'src/ts/storage/database.svelte'
import type { UtilityWorkspaceConfig } from '../../utility/workspace/workspaceConfig'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, advertisedToolKey, denyListedToolContent, refusedToolContent, type ToolLoopState } from '../../request/toolLoop'
import type { RPCToolCallContent } from '../mcplib'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as ToolApprovalRequest[],
    answer: 'once' as ToolDecision,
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
        return h.answer
    }),
}))
// The capability table has no folder client yet, so the class of the synthetic `folder_read` tool is a stand-in.
vi.mock('../toolCapability', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../toolCapability')>()
    const folderRead = (url: string, name: string) => url === 'internal:folder' && name === 'folder_read'
    return {
        ...actual,
        baseCapability: (url: string, name: string) => folderRead(url, name) ? 'folder-read' : actual.baseCapability(url, name),
        classifyCapability: (url: string, name: string, args: unknown) => folderRead(url, name) ? 'folder-read' : actual.classifyCapability(url, name, args),
    }
})

import { DBState } from 'src/ts/stores.svelte'
import { authorizeToolCall } from '../toolAuthorize'
import { resetToolGrantsForTests } from '../toolGrants'
import { resetServerChatGrantsForTests } from '../serverChatGrants.svelte'
import { bindFolder, resetFolderConsentForTests } from '../folder/folderConsent'
import { installFolderWire } from '../folder/tests/folderWire'
import { flushAudit, listAudit, resetToolAuditForTests, type AuditEntry } from '../toolAudit'
import { addDenyEntry, addHookRule, setHookRuleOff, type ConfigMutationResult, type HookRuleInput } from '../../utility/workspace/workspaceConfig'

type Obj = Record<string, unknown>

const WS = 'internal:workspace'
const THIRD = 'https://srv.example/mcp'
const WRITE = { path: 'notes.md', text: 'x' }
const BASE_KEYS = ['t', 'seq', 'launch', 'run', 'conv', 'mode', 'ws', 'cap', 'tool', 'srv', 'dec', 'src', 'why', 'tgt', 'n']

const DENY_NOTE = 'Tool write_file is not allowed by a workspace rule.\nNote from the user: Ask me first.'
const DENY_PLAIN = (name: string) => `Tool ${name} is not allowed by a workspace rule.`
const LOCKED = (name: string) => `Tool ${name} is not allowed: this workspace's rules can't be read.`

let store: MemoryByteStore

function isObj(value: unknown): value is Obj {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function seedWorkspaces(...ids: string[]): void {
    const list = ids.map((id) => ({ id, name: id, createdAt: 1, files: [] }))
    DBState.db = { utilityWorkspaces: list } as unknown as Database
}

function recordOf(id: string): UtilityWorkspace {
    const found = (DBState.db.utilityWorkspaces ?? []).find((workspace) => workspace.id === id)
    if (found === undefined) {
        throw new Error(`no workspace ${id}`)
    }
    return found
}

function rulesOf(id: string): Obj[] {
    const config: unknown = recordOf(id).config
    const hooks = isObj(config) ? config.hooks : undefined
    const rules = isObj(hooks) ? hooks.rules : undefined
    return Array.isArray(rules) ? rules.filter(isObj) : []
}

function ok(result: ConfigMutationResult): void {
    expect(result).toEqual({ ok: true })
}

/** Writes a rule with the real mutator and returns the id it stored (the mutator does not return it). */
function addRule(id: string, input: HookRuleInput): string {
    ok(addHookRule(id, input))
    const rules = rulesOf(id)
    const stored = rules[rules.length - 1].id
    if (typeof stored !== 'string') {
        throw new Error('the stored rule has no id')
    }
    return stored
}

function denyTool(tool: string, text?: string): HookRuleInput {
    return { label: 'Rule', on: 'before-tool-call', do: 'deny', when: { tools: [tool] }, ...(text === undefined ? {} : { text }) }
}

/** Appends a stored element to the workspace's rule list by plain assignment, as an older or newer build would have left it. */
function putRawRule(id: string, rule: Obj): void {
    const workspace = recordOf(id)
    const config: unknown = workspace.config
    const base = isObj(config) ? config : {}
    const hooks = isObj(base.hooks) ? base.hooks : { v: 1 }
    // Stored data from another build need not match this build's config type; the reader judges it as found.
    workspace.config = { ...base, hooks: { ...hooks, rules: [...rulesOf(id), rule] } } as unknown as UtilityWorkspaceConfig
}

function loopFor(workspaceId: string, advertise: Array<[string, string]> = []): ToolLoopState {
    const loop = newToolLoop(null)
    loop.workspace = { id: workspaceId }
    loop.advertised = new Set([
        ...['list_files', 'read_file', 'write_file', 'edit_file', 'delete_file', 'move_file'].map((name) => advertisedToolKey(name, WS)),
        advertisedToolKey('remote_tool', THIRD),
        ...advertise.map(([name, url]) => advertisedToolKey(name, url)),
    ])
    return loop
}

const call = (loop: ToolLoopState, name: string, args: unknown, url = WS) => authorizeToolCall(name, args, { mcpURL: url, toolLoop: loop })

const textOf = (content: RPCToolCallContent[] | null): string | null =>
    content === null ? null : content.map((part) => part.type === 'text' ? part.text : '').join('|')

async function logged(): Promise<AuditEntry[]> {
    await flushAudit()
    return (await listAudit()).reverse()
}

beforeEach(() => {
    vi.useRealTimers()
    store = createMemoryByteStore()
    h.store = store
    h.asked.length = 0
    h.answer = 'once'
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetServerChatGrantsForTests()
    seedWorkspaces('ws1', 'ws2')
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('a hook deny at the gate', () => {
    test('(R) W1 a matching deny rule refuses a write before the dialog, with its note, and logs the rule', async () => {
        const id = addRule('ws1', denyTool('write_file', 'Ask me first.'))

        const result = await call(loopFor('ws1'), 'write_file', WRITE)

        expect(h.asked).toHaveLength(0)
        expect(textOf(result)).toBe(DENY_NOTE)
        const [entry] = await logged()
        expect(entry).toMatchObject({ dec: 'refused', src: null, why: 'hook', ws: 'ws1', tool: 'write_file', cap: 'workspace-write', hook: `before-tool-call:${id}` })
    })

    test('(R) W2 a read class is refused too: the hook runs before the no-prompt read GO', async () => {
        addRule('ws1', { label: 'No reads', on: 'before-tool-call', do: 'deny', when: { classes: ['read'] } })

        const result = await call(loopFor('ws1'), 'read_file', { path: 'a.md' })

        expect(textOf(result)).toBe(DENY_PLAIN('read_file'))
        expect(h.asked).toHaveLength(0)
    })

    test('(G) W3 the deny list answers first: its text, its reason and no hook key', async () => {
        ok(addDenyEntry('ws1', 'tools', 'write_file'))
        addRule('ws1', denyTool('write_file', 'Ask me first.'))

        const result = await call(loopFor('ws1'), 'write_file', WRITE)

        expect(result).toEqual(denyListedToolContent('write_file'))
        expect(textOf(result)).not.toContain('Ask me first.')
        const [entry] = await logged()
        expect(entry).toMatchObject({ dec: 'refused', why: 'deny-list' })
        expect(entry).not.toHaveProperty('hook')
    })

    test('(G) W3b an unadvertised call is refused as unadvertised, never by the hook', async () => {
        addRule('ws1', denyTool('write_file', 'Ask me first.'))
        const loop = loopFor('ws1')
        loop.advertised = new Set([advertisedToolKey('read_file', WS)])

        const result = await call(loop, 'write_file', WRITE)

        expect(result).toEqual(refusedToolContent('write_file'))
        const [entry] = await logged()
        expect(entry).toMatchObject({ dec: 'refused', why: 'unadvertised' })
        expect(entry).not.toHaveProperty('hook')
    })

    test('(R) W8 a folder tool takes its hooks from the folder workspace, not from the run workspace', async () => {
        addRule('ws2', denyTool('folder_read'))
        const loop = loopFor('ws1', [['folder_read', 'internal:folder']])
        loop.folder = { workspaceId: 'ws2', canon: 'C:\\work\\hook-root' }
        resetFolderConsentForTests()
        const fw = installFolderWire('windows')
        try {
            await bindFolder('ws2', 'C:\\work\\hook-root')

            const result = await call(loop, 'folder_read', { path: 'a.txt' }, 'internal:folder')

            expect(textOf(result)).toBe('Tool folder_read is not allowed by a workspace rule.')
            expect(h.asked).toHaveLength(0)
            const [entry] = await logged()
            expect(entry).toMatchObject({ why: 'hook', ws: 'ws2' })
        } finally {
            fw.uninstall()
        }
    })

    test('(R) W12 leg 2: a third-party tool with a hook deny and no deny entry is refused and logged with the rule and workspace', async () => {
        const id = addRule('ws1', denyTool('remote_tool'))

        const result = await call(loopFor('ws1'), 'remote_tool', { a: 1 }, THIRD)

        expect(textOf(result)).toBe(DENY_PLAIN('remote_tool'))
        expect(h.asked).toHaveLength(0)
        const [entry] = await logged()
        expect(entry).toMatchObject({ dec: 'refused', why: 'hook', ws: 'ws1', srv: 'https://srv.example', hook: `before-tool-call:${id}` })
    })

    test('(G) W12 leg 1: a deny-list refusal of a third-party tool keeps ws null, no hook key and the 15 base keys', async () => {
        addRule('ws1', denyTool('other_tool'))
        ok(addDenyEntry('ws1', 'tools', 'remote_tool'))

        const result = await call(loopFor('ws1'), 'remote_tool', { a: 1 }, THIRD)

        expect(result).toEqual(denyListedToolContent('remote_tool'))
        const [entry] = await logged()
        expect(entry).toMatchObject({ dec: 'refused', why: 'deny-list', ws: null })
        expect(Object.keys(entry)).toEqual(BASE_KEYS)
    })
})

describe('a workspace whose rules cannot be read', () => {
    test('(R) W4a a newer rule locks every tool call: refused before the dialog, with no rule note', async () => {
        addRule('ws1', denyTool('write_file', 'Ask me first.'))
        // A mutator-written rule copied with only `on` changed: an event this build does not know, so the read says newer.
        putRawRule('ws1', { ...rulesOf('ws1')[0], on: 'before-compaction' })

        const result = await call(loopFor('ws1'), 'write_file', WRITE)

        expect(h.asked).toHaveLength(0)
        expect(textOf(result)).toBe(LOCKED('write_file'))
        expect(textOf(result)).not.toContain('Ask me first.')
        const [entry] = await logged()
        expect(entry).toMatchObject({ dec: 'refused', why: 'hook', ws: 'ws1', hook: 'before-tool-call:locked' })
    })
})

describe('what a workspace without a blocking hook keeps', () => {
    async function decisionsOf(): Promise<{ answers: number, entries: AuditEntry[] }> {
        const loop = loopFor('ws1')
        expect(await call(loop, 'write_file', WRITE)).toBeNull()
        expect(await call(loop, 'read_file', { path: 'a.md' })).toBeNull()
        await call(loopFor('ws1'), 'unlisted_tool', {})
        return { answers: h.asked.length, entries: await logged() }
    }

    test('(G) W6 a workspace with no hooks and one with only an off rule decide and log alike, with the 15 base keys', async () => {
        const none = await decisionsOf()

        h.asked.length = 0
        h.store = createMemoryByteStore()
        resetToolAuditForTests()
        seedWorkspaces('ws1', 'ws2')
        addRule('ws1', denyTool('write_file', 'Ask me first.'))
        ok(setHookRuleOff('ws1', 0, rulesOf('ws1')[0], true))
        const off = await decisionsOf()

        expect(none.answers).toBe(1)
        expect(off.answers).toBe(1)
        expect(none.entries.map((entry) => `${entry.dec}:${entry.why}`)).toEqual(['once:null', 'refused:unadvertised'])
        expect(off.entries.map((entry) => `${entry.dec}:${entry.why}`)).toEqual(['once:null', 'refused:unadvertised'])
        for (const entry of [...none.entries, ...off.entries]) {
            expect(Object.keys(entry)).toEqual(BASE_KEYS)
        }
    })

    test('(G) W6 the gate reads the workspace list once per decision, so the deny list and the hook judge one snapshot', async () => {
        addRule('ws1', denyTool('other_tool'))
        const list = DBState.db.utilityWorkspaces
        let reads = 0
        DBState.db = { get utilityWorkspaces() { reads++; return list } } as unknown as Database

        await call(loopFor('ws1'), 'write_file', WRITE)
        const afterWrite = reads
        await call(loopFor('ws1'), 'read_file', { path: 'a.md' })

        expect(afterWrite).toBe(1)
        expect(reads - afterWrite).toBe(1)
    })
})
