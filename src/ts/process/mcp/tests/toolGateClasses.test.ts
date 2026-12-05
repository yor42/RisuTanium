/**
 * The tool gate decides a call by its capability class (#1265 S2a): the real `authorizeToolCall` with the real grants store
 * over an in-memory byte store, a stub approver and a run state built like the Utility run owner builds it. Classes that
 * never allow "always" are never covered by a grant and never offered it; refusals (unadvertised, no workspace, no folder,
 * deny list) come before any dialog and apply to reads too; only an answer the dialog offered is honoured.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { createMemoryByteStore, type MemoryByteStore } from '../../files/tests/memoryByteStore'
import { newToolLoop, advertisedToolKey, type ToolStep } from '../../request/toolLoop'
import type { ToolApprovalRequest, ToolDecision } from '../toolApproval'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    asked: [] as Array<{ tool: string, url: string, kind: string, summary: string, view?: { action: Array<{ text: string, path?: boolean }>, instructionTarget: boolean, replacement: string | null, offerAlways: boolean, offerServer?: boolean } }>,
    answer: 'once' as ToolDecision,
}))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} } }))
vi.mock('../toolApproval', () => ({
    TOOL_SUMMARY_LIMIT: 800,
    askToolApproval: vi.fn(async (request: ToolApprovalRequest): Promise<ToolDecision> => {
        h.asked.push(request)
        return h.answer
    }),
}))

import { DBState } from 'src/ts/stores.svelte'
import { authorizeToolCall } from '../toolAuthorize'
import { addToolGrant as addGrant, hasToolGrant as hasGrant, resetToolGrantsForTests } from '../toolGrants'
import { baseCapability, capabilityFlags, classifyCapability } from '../toolCapability'

const WS = 'internal:workspace'
const addToolGrant = (workspaceId: string, tool: string) => addGrant(workspaceId, WS, tool)
const hasToolGrant = (workspaceId: string, tool: string) => hasGrant(workspaceId, WS, tool, baseCapability(WS, tool))
let store: MemoryByteStore

type Record = { id: string, config?: unknown }

function setRecords(...records: Record[]) {
    DBState.db = { utilityWorkspaces: records } as unknown as Database
}

function loopFor(workspaceId: string | null, names: string[], steps?: ToolStep[]) {
    const loop = newToolLoop(null)
    if (workspaceId !== null) {
        loop.workspace = { id: workspaceId }
    }
    loop.advertised = new Set(names.map(name => advertisedToolKey(name, WS)))
    if (steps) {
        loop.onStep = step => { steps.push(step) }
    }
    return loop
}

const ALL = ['list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'delete_file', 'move_file', 'read_skill', 'new_tool']

const call = (name: string, args: unknown, workspaceId: string | null = 'ws1', steps?: ToolStep[]) =>
    authorizeToolCall(name, args, { mcpURL: WS, toolLoop: loopFor(workspaceId, ALL, steps) })

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    h.asked.length = 0
    h.answer = 'once'
    resetToolGrantsForTests()
    setRecords({ id: 'ws1' })
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('an instruction-file write is never covered by a grant (TS-1, TS-2)', () => {
    test.each([
        ['write_file', { path: 'AGENTS.md', text: 'x' }],
        ['write_file', { path: 'sub/skill.md', text: 'x' }],
        ['write_file', { path: 'Agents.MD', text: 'x' }],
        ['write_file', { path: './AGENTS.md', text: 'x' }],
        ['write_file', { path: 'a\\AGENTS.md', text: 'x' }],
        ['write_file', { path: '.cursorrules', text: 'x' }],
        ['write_file', { path: '.claude/x', text: 'x' }],
        ['write_file', { path: '.cursor/r', text: 'x' }],
        ['write_file', { path: 'CLAUDE.md', text: 'x' }],
        ['write_file', { path: 'GEMINI.md', text: 'x' }],
        ['write_file', { path: '.mcp.json', text: 'x' }],
        ['write_file', { path: '.github/copilot-instructions.md', text: 'x' }],
        ['move_file', { from: 'notes.md', to: 'AGENTS.md' }],
        ['move_file', { from: 'AGENTS.md', to: 'notes.md' }],
        ['edit_file', { path: 'SKILL.md', old_text: 'a', new_text: 'b' }],
        ['delete_file', { path: 'AGENTS.md' }],
    ])('%s %j prompts, with a banner and without always, even after a saved always', async (name, args) => {
        await addToolGrant('ws1', name)
        h.answer = 'once'

        expect(await call(name, args)).toBeNull()

        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].view?.instructionTarget).toBe(true)
        expect(h.asked[0].view?.offerAlways).toBe(false)
    })

    test('an ordinary file stays covered by the same grant', async () => {
        await addToolGrant('ws1', 'write_file')
        h.answer = 'deny'

        expect(await call('write_file', { path: 'notes.md', text: 'x' })).toBeNull()

        expect(h.asked).toEqual([])
    })

    test('an always answer to an instruction-file write saves nothing and denies the call', async () => {
        h.answer = 'always'

        const result = await call('write_file', { path: 'AGENTS.md', text: 'x' })

        expect(result?.[0]).toMatchObject({ text: 'Denied by the user: write_file' })
        expect(await hasToolGrant('ws1', 'write_file')).toBe(false)
        expect(store.writes).toEqual([])
    })

    test.each([
        ['an overwrite move', 'move_file', { from: 'a.md', to: 'b.md', overwrite: true }, WS],
        ['an unlisted workspace tool', 'new_tool', { path: 'a.md' }, WS],
        ['an fs write', 'fs_write_file', { path: 'a', content: 'x' }, 'internal:fs'],
    ])('%s is offered no always', async (_label, name, args, url) => {
        const loop = loopFor('ws1', [])
        loop.advertised = new Set([advertisedToolKey(name, url)])

        await authorizeToolCall(name, args, { mcpURL: url, toolLoop: loop })

        expect(h.asked).toHaveLength(1)
        expect(h.asked[0].view?.offerAlways ?? false).toBe(false)
    })
})

describe('an unlisted workspace tool is never grantable (TS-3)', () => {
    test('an existing grant for it is ignored and an always answer is a denial', async () => {
        await addToolGrant('ws1', 'new_tool')
        h.answer = 'always'

        const result = await call('new_tool', { path: 'a.md' })

        expect(h.asked).toHaveLength(1)
        expect(result?.[0]).toMatchObject({ text: 'Denied by the user: new_tool' })
    })
})

describe('classification ignores what a server says about itself (TS-12)', () => {
    test('annotations in the arguments or the tool never make a third-party tool read-only', async () => {
        const args = { annotations: { readOnlyHint: true }, path: 'a' }
        expect(classifyCapability('https://x.test/mcp', 'read_file', args)).toBe('network-mcp')
        expect(capabilityFlags('network-mcp').prompt).toBe(true)

        expect(await authorizeToolCall('read_file', args, { mcpURL: 'https://x.test/mcp', toolLoop: newToolLoop(null) })).toBeNull()

        expect(h.asked).toHaveLength(1)
    })
})

describe('refusals come before any dialog and carry a truthful reason (TS-21, TS-25)', () => {
    test('a call without a server is refused no-server', async () => {
        const steps: ToolStep[] = []
        const result = await authorizeToolCall('write_file', {}, { toolLoop: loopFor('ws1', ALL, steps) })

        expect(result).not.toBeNull()
        expect(steps).toEqual([{ name: 'write_file', summary: '{}', redacted: '', outcome: 'refused', reason: 'no-server' }])
    })

    test('a workspace call of a run that advertised nothing and has no workspace is refused unadvertised', async () => {
        const steps: ToolStep[] = []
        const loop = loopFor(null, [], steps)

        const result = await authorizeToolCall('write_file', { path: 'a.md', text: 'x' }, { mcpURL: WS, toolLoop: loop })

        expect(result?.[0]).toMatchObject({ text: 'Tool write_file is not available.' })
        expect(h.asked).toEqual([])
        expect(steps.map(step => step.reason)).toEqual(['unadvertised'])
    })

    test('an advertised workspace call without a bound workspace is refused no-workspace', async () => {
        const steps: ToolStep[] = []

        await call('read_file', { path: 'a.md' }, null, steps)

        expect(steps.map(step => step.reason)).toEqual(['no-workspace'])
        expect(h.asked).toEqual([])
    })

    test('a folder call with no folder binding on the run is refused no-folder, reads included', async () => {
        const steps: ToolStep[] = []
        const loop = newToolLoop(null)
        loop.workspace = { id: 'ws1' }
        loop.advertised = new Set([advertisedToolKey('folder_read', 'internal:folder')])
        loop.onStep = step => { steps.push(step) }

        const result = await authorizeToolCall('folder_read', { path: 'a' }, { mcpURL: 'internal:folder', toolLoop: loop })

        expect(result).not.toBeNull()
        expect(steps.map(step => step.reason)).toEqual(['no-folder'])
        expect(h.asked).toEqual([])
    })

    describe('deny list', () => {
        const DENIED_TEXT = (name: string) => `Tool ${name} is not allowed in this workspace.`
        const withConfig = (config: unknown) => setRecords({ id: 'ws1', config })

        test.each([
            ['a tool name', { v: 1, denyTools: ['delete_file'] }, 'delete_file', { path: 'a.md' }],
            ['a class id of the tool', { v: 1, denyTools: ['workspace-delete'] }, 'delete_file', { path: 'a.md' }],
            ['the base class of an instruction write', { v: 1, denyTools: ['workspace-write'] }, 'write_file', { path: 'AGENTS.md', text: 'x' }],
            ['the class of an instruction write', { v: 1, denyTools: ['instruction-write'] }, 'write_file', { path: 'AGENTS.md', text: 'x' }],
            ['a read class tool name', { v: 1, denyTools: ['read_file'] }, 'read_file', { path: 'a.md' }],
            ['a read class by class id', { v: 1, denyTools: ['read'] }, 'list_files', {}],
            ['read_skill by name', { v: 1, denyTools: ['read_skill'] }, 'read_skill', { name: 's' }],
            ['read_skill by the read class', { v: 1, denyTools: ['read'] }, 'read_skill', { name: 's' }],
            ['a deny path on a read', { v: 1, denyPaths: ['secret/**'] }, 'read_file', { path: 'secret/k.txt' }],
            ['a deny path on a write', { v: 1, denyPaths: ['secret/**'] }, 'write_file', { path: 'Secret/k.txt', text: 'x' }],
            ['a deny path on a move target', { v: 1, denyPaths: ['secret/**'] }, 'move_file', { from: 'a.md', to: 'secret/a.md' }],
            ['a deny path on a listed directory', { v: 1, denyPaths: ['secret'] }, 'list_files', { dir: 'secret/' }],
            ['a deny path on a search prefix', { v: 1, denyPaths: ['secret'] }, 'search_files', { query: 'x', path_prefix: 'secret' }],
        ])('%s refuses with the constant text, no dialog and a deny-list step', async (_label, config, name, args) => {
            withConfig(config)
            const steps: ToolStep[] = []

            const result = await call(name, args, 'ws1', steps)

            expect(result).toEqual([{ type: 'text', text: DENIED_TEXT(name) }])
            expect(h.asked).toEqual([])
            expect(steps.map(step => [step.outcome, step.reason])).toEqual([['refused', 'deny-list']])
        })

        test.each([
            ['a deny path on a write', { v: 1, denyPaths: ['secret/**'] }, 'write_file', { path: 'secret/a.md', text: 'x' }],
            ['a denied tool name', { v: 1, denyTools: ['write_file'] }, 'write_file', { path: 'a.md', text: 'x' }],
            ['a denied class of a delete', { v: 1, denyTools: ['workspace-delete'] }, 'delete_file', { path: 'a.md' }],
            ['a move out of a denied path', { v: 1, denyPaths: ['secret/**'] }, 'move_file', { from: 'secret/a.md', to: 'b.md' }],
            ['a write with no path under a path rule', { v: 1, denyPaths: ['secret/**'] }, 'write_file', { text: 'x' }],
            ['an unreadable deny entry', { v: 1, denyPaths: [5] }, 'write_file', { path: 'a.md', text: 'x' }],
        ])('%s refuses even when a saved always covers the tool, no dialog', async (_label, config, name, args) => {
            withConfig(config)
            await addToolGrant('ws1', name)

            const result = await call(name, args)

            expect(result).toEqual([{ type: 'text', text: DENIED_TEXT(name) }])
            expect(h.asked).toEqual([])
        })
        test('an advertised read_skill call runs with no dialog, and a path argument is not a deny-path argument', async () => {
            withConfig({ v: 1, denyPaths: ['secret/**'] })

            expect(await call('read_skill', { name: 's', path: 'secret/k.txt' })).toBeNull()
            expect(await call('read_skill', { name: 's' })).toBeNull()
            expect(h.asked).toEqual([])
        })

        test('a call the rules do not cover is decided as before', async () => {
            withConfig({ v: 1, denyTools: ['delete_file'], denyPaths: ['secret/**'] })

            expect(await call('read_file', { path: 'a.md' })).toBeNull()
            expect(await call('write_file', { path: 'notes.md', text: 'x' })).toBeNull()
            expect(await call('list_files', {})).toBeNull()
            expect(h.asked).toHaveLength(1)
        })

        test('the model text never names the rule, the class or the path', async () => {
            withConfig({ v: 1, denyTools: ['workspace-write'], denyPaths: ['secret/**'] })

            const [byClass, byPath] = [
                await call('write_file', { path: 'notes.md', text: 'x' }),
                await call('read_file', { path: 'secret/k.txt' }),
            ]

            expect(JSON.stringify(byClass)).not.toMatch(/workspace-write|secret|rule/)
            expect(JSON.stringify(byPath)).not.toMatch(/workspace-write|secret|rule/)
        })

        test('an unknown denied name is honoured as denied (TS-26)', async () => {
            withConfig({ v: 1, denyTools: ['future_tool', 'future-class'] })
            const loop = loopFor('ws1', ['future_tool'])

            const result = await authorizeToolCall('future_tool', {}, { mcpURL: WS, toolLoop: loop })

            expect(result).toEqual([{ type: 'text', text: DENIED_TEXT('future_tool') }])
        })

        test.each([
            ['a workspace with no record', undefined],
            ['a config that is not an object', 5],
            ['a config of another version', { v: 2 }],
            ['a deny list that is not an array', { v: 1, denyTools: 'delete_file' }],
            ['a deny entry out of grammar', { v: 1, denyTools: [5] }],
        ])('%s refuses every call, never treated as empty rules (TS-26)', async (_label, config) => {
            if (config === undefined) {
                setRecords({ id: 'other' })
            } else {
                withConfig(config)
            }

            const result = await call('read_file', { path: 'a.md' })

            expect(result).toEqual([{ type: 'text', text: DENIED_TEXT('read_file') }])
            expect(h.asked).toEqual([])
        })
    })
})

describe('only an answer the dialog offered is honoured (TS-29)', () => {
    test('a server answer to a workspace call is a denial and creates no grant', async () => {
        h.answer = 'server'

        const result = await call('write_file', { path: 'a.md', text: 'x' })

        expect(result?.[0]).toMatchObject({ text: 'Denied by the user: write_file' })
        expect(await hasToolGrant('ws1', 'write_file')).toBe(false)
    })

    test('a server answer to a third-party call with no chat key to hold it is a denial', async () => {
        h.answer = 'server'

        const result = await authorizeToolCall('t', {}, { mcpURL: 'https://x.test/mcp', toolLoop: newToolLoop(null) })

        expect(result?.[0]).toMatchObject({ text: 'Denied by the user: t' })
    })

    test('an always answer where always is offered still saves the grant', async () => {
        h.answer = 'always'

        expect(await call('write_file', { path: 'a.md', text: 'x' })).toBeNull()

        expect(h.asked[0].view?.offerAlways).toBe(true)
        expect(await hasToolGrant('ws1', 'write_file')).toBe(true)
    })
})
