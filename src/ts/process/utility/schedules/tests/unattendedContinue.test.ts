// @vitest-environment happy-dom
/**
 * A scheduled run that goes on, at the gate: the real loop of `unattendedRun.ts` over the real gate, grants store, journal,
 * folder client, approval log and `callMCPTool`, on the stateful write fake. Only the assistant folder's resolution and the
 * dialog are stand-ins. What an earlier part did is given as its rows.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { Database } from 'src/ts/storage/database.svelte'
import { unattendedOf, type LoopAsk, type ToolLoopFolder, type ToolStep, type UnattendedFolderChange } from '../../../request/toolLoop'
import type { RPCToolCallContent } from '../../../mcp/mcplib'

const h = vi.hoisted(() => ({
    store: null as ByteStore | null,
    folder: null as ToolLoopFolder | null,
}))

vi.mock('localforage', () => ({ default: { createInstance: () => ({ getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) }) } }))
vi.mock('@tauri-apps/plugin-fs', () => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/path', () => ({ basename: vi.fn(async (p: string) => p.split('/').pop()) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('src/lib/UI/PopupList.svelte', () => ({ default: class {} }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => {} }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertInput: vi.fn(async () => ''), alertNormal: vi.fn() }))
vi.mock('src/ts/util', () => ({ sleep: async () => {} }))
vi.mock('src/ts/process/modules', () => ({ getModuleMcpEntries: () => [], getModuleMcps: () => [] }))
vi.mock('../../../mcp/mcplib', () => ({ MCPClient: class {} }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} }, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: 0 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})
vi.mock('../../../mcp/toolApproval', () => ({ TOOL_SUMMARY_LIMIT: 800, askToolApproval: vi.fn(async () => 'deny') }))
vi.mock('../../runScope', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../runScope')>()),
    resolveRunScopeFolders: async () => ({ folder: null, folderState: null, assistantFolder: h.folder, assistantState: null, missing: false }),
}))

import { DBState } from 'src/ts/stores.svelte'
import { callMCPTool } from '../../../mcp/mcp'
import { addFolderTierGrant, resetToolGrantsForTests } from '../../../mcp/toolGrants'
import { resetServerChatGrantsForTests } from '../../../mcp/serverChatGrants.svelte'
import { resetToolAuditForTests } from '../../../mcp/toolAudit'
import { folderRootKey, settleFolderJournalForTests } from '../../../mcp/folder/folderUndo'
import { folderCoversUsed, readFolderChangeLimit, seedFolderCovers } from '../../../mcp/folder/folderTier'
import { createRig, type Rig } from '../../../mcp/folder/tests/folderUndoRig'
import type { PresetCopy } from '../../utilityConversation.svelte'
import type { LoopRun } from '../scheduledRun'
import type { RunServices } from '../runServices'
import { argsHashOf, continuedCreateNeedsYes, type RunRow } from '../runContinuation'
import { unattendedLoopFor, type ContinuedLoopRun, type RecordingRunLoop } from '../unattendedRun'

const FOLDER = 'internal:folder'
const SERVER_ID = '22222222-3333-4444-8555-666666666666'
const SERVER_URL = `wsmcp:http/${SERVER_ID}/${'b'.repeat(64)}`
const COPY = { id: 'p1', name: 'Fixer', instructions: 'Do it.', model: 'gpt4o', persona: '', connectionPin: null, parameterOverrides: {}, thinkingOverrides: {} } as unknown as PresetCopy

let rig: Rig

type Part = {
    loop: RecordingRunLoop
    asks: LoopAsk[]
    steps: ToolStep[]
    call: (name: string, args: unknown) => Promise<string>
}

/** One part of a run whose approver records each question and lets nothing go, as a pause approver does. */
async function part(over: Partial<ContinuedLoopRun> = {}): Promise<Part> {
    const asks: LoopAsk[] = []
    const steps: ToolStep[] = []
    const run: LoopRun & { earlier?: readonly RunRow[] } = {
        id: 'r1', slot: '2026-12-19T11:55', slotAt: 1797681300000, mode: 'utility', conversationId: 'c1', assistantId: 'a1', tokensLeft: null, policy: 'deny',
        signal: new AbortController().signal, copy: COPY, request: async () => ({ type: 'fail', result: 'x' }),
        readAuth: async () => ({ tools: true, files: true }), usage: () => {}, end: () => {},
        approve: async (ask) => {
            asks.push(ask)
            return { decision: 'deny', by: 'policy' }
        },
        ...over,
    }
    const loop = (await unattendedLoopFor(run))!
    loop.state.onStep = (step) => { steps.push(step) }
    const call = async (name: string, args: unknown): Promise<string> => {
        const content: RPCToolCallContent[] = await callMCPTool(name, args, { mcpURL: FOLDER, toolLoop: loop.state })
        return content.map((each) => each.type === 'text' ? each.text : '').join('')
    }
    return { loop, asks, steps, call }
}

const fileText = (path: string): string | undefined => rig.fake.dump().files[path]?.text
const mutations = () => rig.sent.filter((sent) => sent.cmd === 'folder_write' || sent.cmd === 'folder_delete' || sent.cmd === 'folder_move')

async function always(): Promise<void> {
    expect(await addFolderTierGrant('ws1', await folderRootKey(rig.canon))).toBe(true)
}

const ran = (tool: string, path: string, args: unknown, extra: Partial<RunRow> = {}): RunRow => ({ tool, path, outcome: 'ran', args: argsHashOf(args)!, ...extra } as RunRow)

beforeEach(async () => {
    setPageStorageMode({ kind: 'store2' })
    resetToolGrantsForTests()
    resetToolAuditForTests()
    resetServerChatGrantsForTests()
    DBState.db = { utilityWorkspaces: [{ id: 'ws1', name: 'A', createdAt: 1, files: [] }], utilityMcpServers: [{ id: SERVER_ID, name: 'Mail' }] } as unknown as Database
    rig = createRig(h)
    await rig.bind()
    h.folder = { workspaceId: 'ws1', canon: rig.canon, policyWorkspaceId: null }
    rig.fw.calls.length = 0
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
}, 60_000)

afterEach(async () => {
    await settleFolderJournalForTests()
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

describe('a first part refuses no repeat', () => {
    test('X, Y and X again under "Always" all run', async () => {
        await always()
        const first = await part()

        await first.call('folder_write', { path: 'x.txt', text: 'one\n' })
        await first.call('folder_write', { path: 'y.txt', text: 'two\n' })
        await first.call('folder_write', { path: 'x.txt', text: 'one\n' })

        expect(mutations()).toHaveLength(3)
        expect(first.asks).toEqual([])
        expect(first.steps.map((step) => step.outcome)).toEqual(['ran', 'ran', 'ran'])
    })
})

describe('a change already done by an earlier part (T4)', () => {
    test('equal arguments in another key order are refused without a question or an exception row', async () => {
        rig.fake.file('a.txt', 'new\n')
        await always()
        const next = await part({ earlier: [ran('folder_write', 'a.txt', { path: 'a.txt', text: 'new\n' })] })

        const answer = await next.call('folder_write', { text: 'new\n', path: 'a.txt' })

        expect(answer).toContain('was already done earlier in this task')
        expect(mutations()).toEqual([])
        expect(next.asks).toEqual([])
        expect(next.loop.report!().rows).toEqual([])
        expect(next.steps.map((step) => step.outcome)).toEqual(['refused'])
    })

    test('other arguments are a new change and reach the approver', async () => {
        rig.fake.file('a.txt', 'new\n')
        const next = await part({ earlier: [ran('folder_write', 'a.txt', { path: 'a.txt', text: 'new\n' })] })

        await next.call('folder_write', { path: 'a.txt', text: 'newer\n' })

        expect(next.asks).toHaveLength(1)
        expect(mutations()).toEqual([])
    })
})

describe('a change the person did not allow (T3)', () => {
    const DENIED: RunRow = { tool: 'folder_write', path: 'a.txt', outcome: 'denied' }

    test.each<[string, string, unknown]>([
        ['a write', 'folder_write', { path: 'a.txt', text: 'x\n' }],
        ['an edit', 'folder_edit', { path: 'a.txt', old_text: 'old', new_text: 'x' }],
        ['a move from it', 'folder_move', { from: 'a.txt', to: 'c.txt' }],
        ['a move onto it', 'folder_move', { from: 'b.txt', to: 'a.txt' }],
        ['another letter case', 'folder_write', { path: 'A.TXT', text: 'x\n' }],
    ])('%s is refused without a question, also under "Always"', async (_label, name, args) => {
        rig.fake.file('b.txt', 'b\n')
        if (name !== 'folder_move' || (args as { from: string }).from === 'a.txt') {
            rig.fake.file('a.txt', 'old\n')
        }
        await always()
        const next = await part({ earlier: [DENIED] })

        const answer = await next.call(name, args)

        expect(answer).toContain('was not allowed earlier in this task')
        expect(mutations()).toEqual([])
        expect(next.asks).toEqual([])
        expect(next.loop.report!().rows).toEqual([])
    })

    test('a denied move covers both names, and another file is judged as usual', async () => {
        rig.fake.file('a.txt', 'a\n')
        const next = await part({ earlier: [{ tool: 'folder_move', path: 'a.txt', to: 'b.txt', outcome: 'denied' }] })

        for (const path of ['a.txt', 'b.txt']) {
            expect(await next.call('folder_write', { path, text: 'x\n' })).toContain('was not allowed')
        }
        expect(next.asks).toEqual([])

        await next.call('folder_write', { path: 'c.txt', text: 'x\n' })
        expect(next.asks).toHaveLength(1)
    })

    test('a check that throws refuses the call', async () => {
        await always()
        const next = await part()
        const seam = unattendedOf(next.loop.state)!
        next.loop.state.unattended = { ...seam, already: () => { throw new Error('boom') } }

        await next.call('folder_write', { path: 'a.txt', text: 'x\n' })

        expect(mutations()).toEqual([])
        expect(next.asks).toEqual([])
    })
})

describe('the ceiling gets the change (MC-16910)', () => {
    const MESSAGE = 'write report.md'
    const OWN: RunRow = { tool: 'folder_write', path: 'own.md', outcome: 'ran', made: true }

    async function continued(earlier: readonly RunRow[]): Promise<Part> {
        let made: Part
        made = await part({
            earlier,
            authorityCeiling: ({ change }) => change === undefined || !continuedCreateNeedsYes(change, MESSAGE, made.loop.rows!()),
        })
        return made
    }

    test('a further new file of the model\'s own name is asked about under "Always", a named one and an edit are not', async () => {
        await always()
        rig.fake.file('old.md', 'old\n')
        const next = await continued([OWN])

        await next.call('folder_write', { path: 'another.md', text: 'x\n' })
        expect(next.asks).toHaveLength(1)
        expect(mutations()).toEqual([])

        await next.call('folder_write', { path: 'report.md', text: 'x\n' })
        await next.call('folder_write', { path: 'old.md', text: 'y\n' })
        expect(next.asks).toHaveLength(1)
        expect(mutations()).toHaveLength(2)
    })

    test('the files this part made count too', async () => {
        await always()
        const next = await continued([])

        await next.call('folder_write', { path: 'first.md', text: 'x\n' })
        expect(next.asks).toEqual([])
        await next.call('folder_write', { path: 'second.md', text: 'x\n' })

        expect(next.asks).toHaveLength(1)
        expect(fileText('second.md')).toBeUndefined()
    })

    test('the ceiling is given the operation and the normalized paths', async () => {
        await always()
        rig.fake.file('a.txt', 'a\n')
        const seen: (UnattendedFolderChange | undefined)[] = []
        const next = await part({ authorityCeiling: ({ change }) => { seen.push(change); return true } })

        await next.call('folder_move', { from: 'a.txt', to: 'b.txt' })

        expect(seen.length).toBeGreaterThan(0)
        for (const change of seen) {
            expect(change).toMatchObject({ op: 'move', rels: ['a.txt', 'b.txt'] })
        }
    })
})

describe('without the new seams the gate decides as before (T44)', () => {
    test('a run that cannot pause and does not go on has no new seam and no rows', async () => {
        await always()
        const plain = await part({ approve: undefined })

        expect(plain.loop.rows).toBeUndefined()
        expect(unattendedOf(plain.loop.state)).not.toHaveProperty('already')
        expect(unattendedOf(plain.loop.state)).not.toHaveProperty('onDone')
        await plain.call('folder_write', { path: 'a.txt', text: 'x\n' })
        expect(mutations()).toHaveLength(1)
    })

    test.each<[boolean, number, number]>([[true, 1, 0], [false, 0, 1]])('a ceiling that ignores the change and answers %s', async (answer, written, asked) => {
        await always()
        const next = await part({ authorityCeiling: () => answer })

        await next.call('folder_write', { path: 'a.txt', text: 'x\n' })

        expect(mutations()).toHaveLength(written)
        expect(next.asks).toHaveLength(asked)
    })
})

describe('the covers of earlier parts', () => {
    test('seeded covers count against the limit, and a seed never lowers the count', async () => {
        await always()
        const next = await part()
        const limit = await readFolderChangeLimit()
        seedFolderCovers(next.loop.state, limit - 1)

        await next.call('folder_write', { path: 'a.txt', text: 'x\n' })
        expect(folderCoversUsed(next.loop.state)).toBe(limit)
        seedFolderCovers(next.loop.state, 0)
        await next.call('folder_write', { path: 'b.txt', text: 'x\n' })

        expect(mutations()).toHaveLength(1)
        expect(next.asks).toHaveLength(1)
    })
})

describe('what a part records', () => {
    function services(sent: string[]): RunServices {
        return {
            sync: () => {},
            open: async () => [],
            report: () => null,
            close: () => {},
            ready: () => true,
            call: async (_url, name) => {
                sent.push(name)
                return name === 'unsent'
                    ? { content: [{ type: 'text', text: 'x' }], outcome: 'refused', notSent: true }
                    : { content: [{ type: 'text', text: 'SECRET-OUTPUT' }] }
            },
        }
    }

    test('changes that ran and calls that were sent, grouped, with names, paths and hashes only', async () => {
        rig.fake.file('old.txt', 'old\n')
        await always()
        const earlier: RunRow[] = [{ tool: 'send', server: 'Mail', outcome: 'called', count: 2 }]
        const sent: string[] = []
        const next = await part({ earlier, services: services(sent) })
        const written = { path: 'new.txt', text: 'SECRET-CONTENT\n' }
        const replaced = { path: 'old.txt', text: 'SECRET-CONTENT\n' }
        const moved = { from: 'new.txt', to: 'moved.txt' }

        await next.call('folder_write', written)
        await next.call('folder_write', replaced)
        await next.call('folder_move', moved)
        const wrapped = unattendedOf(next.loop.state)!.services!
        for (const name of ['send', 'send', 'unsent', 'read']) {
            await wrapped.call(SERVER_URL, name, { token: 'SECRET-ARGUMENT' })
        }

        expect(sent).toEqual(['send', 'send', 'unsent', 'read'])
        const rows = next.loop.rows!()
        expect(rows).toEqual([
            { tool: 'send', server: 'Mail', outcome: 'called', count: 4 },
            { tool: 'folder_write', path: 'new.txt', outcome: 'ran', args: argsHashOf(written), made: true },
            { tool: 'folder_write', path: 'old.txt', outcome: 'ran', args: argsHashOf(replaced) },
            { tool: 'folder_move', path: 'new.txt', to: 'moved.txt', outcome: 'ran', args: argsHashOf(moved) },
            { tool: 'read', server: 'Mail', outcome: 'called' },
        ])
        const text = JSON.stringify(rows)
        for (const secret of ['SECRET', 'wsmcp:', SERVER_ID, rig.canon]) {
            expect(text).not.toContain(secret)
        }
        expect(earlier).toEqual([{ tool: 'send', server: 'Mail', outcome: 'called', count: 2 }])
    })

    test('a change that did not run is not recorded', async () => {
        const next = await part()

        await next.call('folder_write', { path: 'a.txt', text: 'x\n' })

        expect(next.asks).toHaveLength(1)
        expect(next.loop.rows!()).toEqual([])
    })

    test('a change that failed is not recorded, and the same change may be made after it', async () => {
        await always()
        const next = await part()
        const change = { path: 'a.txt', text: 'x\n' }

        rig.failNext('folder_write', 'io')
        await next.call('folder_write', change)
        expect(next.steps.map((step) => step.outcome)).toEqual(['error'])
        expect(next.loop.rows!()).toEqual([])

        await next.call('folder_write', change)
        expect(fileText('a.txt')).toBe('x\n')
        expect(next.loop.rows!()).toEqual([ran('folder_write', 'a.txt', change, { made: true })])
    })
})
