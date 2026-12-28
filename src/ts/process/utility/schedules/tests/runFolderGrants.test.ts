// @vitest-environment happy-dom
/**
 * The folders of a scheduled run in the desktop app (#2679): which grants a run opens, what the loop offers and decides with them,
 * what the run reports, and that the native run and the count end with it.
 *
 * REAL: `openRunFolders`, the loop, the scope, the gate, the folder client, the grant module and the journal over the write fakes at
 * the invoke wire. MOCKED: the byte store and the database holder. Synthetic data only.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: { utilityAssistants: [{ v: 1, id: 'a1', presetId: 'p1' }, { v: 1, id: 'a2', presetId: 'p1' }] } }, selIdState: { selId: -1 } }))

import { FolderClient } from '../../../mcp/folderclient'
import { folderGrantRunCount, folderGrantRunEnded, type GrantSubject } from '../../../mcp/folder/folderGrants'
import { callMCPTool } from '../../../mcp/mcp'
import { authorizeToolCall } from '../../../mcp/toolAuthorize'
import type { PresetCopy } from '../../utilityConversation.svelte'
import { createRig, type Rig } from '../../../mcp/folder/tests/folderUndoRig'
import { defaultFolderReply, RejectWith } from '../../../mcp/folder/tests/folderWire'
import { grantRunChanges } from '../../../mcp/folder/folderUndo'
import { openRunFolders, permanentFoldersOf } from '../runFolderGrants'
import type { LoopRun } from '../scheduledRun'
import { schedRunId } from '../schedTools'
import type { ScheduleArmAuth } from '../scheduleState'
import { unattendedLoopFor, type RecordingRunLoop } from '../unattendedRun'

const SUB: GrantSubject = { kind: 'assistant', id: 'a1' }
const ALL = ['discover', 'read', 'create', 'modify', 'move', 'delete']
const COPY = { id: 'p1', name: 'Fixer', instructions: 'Do it.', model: 'gpt4o', persona: '', connectionPin: null, parameterOverrides: {}, thinkingOverrides: {} } as unknown as PresetCopy
const id = (n: number): string => String(n).repeat(32)
const HANDLE = 'a'.repeat(32)
const RUN_ID = schedRunId('r1', '2026-12-19T11:55', 1797681300000)

let rig: Rig
let rows: Array<Record<string, unknown>>
let openAnswer: ((grants: string[]) => unknown) | null

const row = (n: number, label: string, over: Record<string, unknown> = {}) => ({
    id: id(n), subject: SUB, label, canon: n === 1 ? rig.canon : `C:\\work\\${label}`, rights: ALL, duration: 'remembered', state: 'ok', at: n, name: null, auto: null,
    always: { changes: false, delete: null }, ...over,
})
const opens = () => rig.fw.callsOf('folder_run_open').map((call) => (call.args as { grants: string[] }).grants)
const closes = () => rig.fw.callsOf('folder_run_close').length
const grantCalls = () => rig.fw.calls.filter((call) => call.cmd.startsWith('folder_grants') || call.cmd.startsWith('folder_run')).length

function runWith(over: Partial<LoopRun> = {}, auth: ScheduleArmAuth = { tools: true, files: true }): LoopRun {
    return {
        id: 'r1', slot: '2026-12-19T11:55', slotAt: 1797681300000, mode: 'utility', conversationId: 'c1', assistantId: 'a1', tokensLeft: null, policy: 'deny',
        signal: new AbortController().signal, copy: COPY, request: async () => ({ type: 'fail', result: 'x' }), readAuth: async () => auth,
        usage: () => { }, end: () => { }, ...over,
    }
}

const loopOf = async (over: Partial<LoopRun> = {}, auth?: ScheduleArmAuth): Promise<RecordingRunLoop> => (await unattendedLoopFor(runWith(over, auth), openRunFolders))!
const folderTools = (loop: RecordingRunLoop) => loop.tools!.filter((tool) => tool.mcpURL === 'internal:folder')
const reasons = (loop: RecordingRunLoop) => loop.report!().rows.map((entry) => [entry.tool, entry.reason, entry.outcome])

/** Runs the gate and then the client on the very arguments object, as the dispatcher does; answers whether the gate let it go. */
async function call(loop: RecordingRunLoop, name: string, args: Record<string, unknown>): Promise<boolean> {
    if (await authorizeToolCall(name, args, { mcpURL: 'internal:folder', toolLoop: loop.state }) !== null) {
        return false
    }
    await new FolderClient().callTool(name, args, { toolLoop: loop.state })
    return true
}

beforeAll(async () => {
    await unattendedLoopFor(runWith({}, { tools: true, files: false }))
}, 120_000)

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    setPageStorageMode({ kind: 'store2' })
    rig = createRig(h)
    rig.fake.grant(HANDLE, { rights: ALL as never })
    rows = [row(1, 'docs')]
    openAnswer = null
    const prior = rig.fw.reply
    rig.fw.reply = (cmd, args, options) => {
        switch (cmd) {
            case 'folder_grants_list': return { grants: rows, store: 'loaded' }
            case 'folder_run_open': {
                const { grants } = args as { grants: string[] }
                return openAnswer !== null ? openAnswer(grants)
                    : { run: 'run-1', handles: grants.map((grant) => ({ grant, handle: grant === id(1) ? HANDLE : `f${grant.slice(1)}`, rights: ALL, auto: (rows.find((candidate) => candidate.id === grant)?.auto as { create: number } | null)?.create ?? null })), refused: [] }
            }
            case 'folder_run_close':
            case 'folder_page_reset': return defaultFolderReply(cmd)
            default: return prior(cmd, args, options)
        }
    }
})

afterEach(() => {
    const open = folderGrantRunCount(SUB)
    for (let left = open; left > 0; left--) {
        folderGrantRunEnded(SUB)
    }
    expect(open, 'runs still counted').toBe(0)
    rig.dispose()
    resetPageStorageModeForTests()
    vi.restoreAllMocks()
})

describe('F1, F2: which folders a run opens', () => {
    test('the remembered folders of its own assistant, newest first, and no other', async () => {
        rows = [
            row(1, 'docs'), row(2, 'session', { duration: 'session' }), row(3, 'once', { duration: 'once' }),
            row(4, 'theirs', { subject: { kind: 'assistant', id: 'a2' } }), row(5, 'notes', { name: 'Notes' }),
        ]
        const loop = await loopOf()

        expect(opens()).toEqual([[id(5), id(1)]])
        expect(loop.state.grants?.entries.map((entry) => entry.alias)).toEqual(['Notes', 'docs'])
        const names = folderTools(loop).map((tool) => tool.name)
        expect(names).toEqual(expect.arrayContaining(['folder_read', 'folder_write', 'folder_edit']))
        expect(names).not.toContain('folder_delete')
        const schema = folderTools(loop)[0].inputSchema as { properties: { folder: { enum: string[] } } }
        expect(schema.properties.folder.enum).toEqual(['Notes', 'docs'])
        expect(loop.report!().rows).toEqual([])
        loop.close!()
    })

    test('a call naming a folder allowed until the app closes is refused and reported', async () => {
        rows = [row(1, 'docs'), row(2, 'session', { duration: 'session' })]
        const loop = await loopOf()

        expect(await call(loop, 'folder_read', { folder: 'session', path: 'a.md' })).toBe(false)
        expect(reasons(loop)).toEqual([['folder_read', 'folder-access', 'denied']])
        loop.close!()
    })

    test.each([['none is remembered', () => { rows = [row(2, 'session', { duration: 'session' })] }, 'folder-access'],
        ['the list fails', () => { rows = [{ broken: true }] }, null],
        ['none opens', () => { openAnswer = () => ({ run: 'run-1', handles: [], refused: [{ grant: id(1), code: 'root-missing' }] }) }, 'folder-missing'],
        ['the open fails', () => { openAnswer = () => new RejectWith('busy') }, 'folder-missing'],
    ] as const)('when %s the run goes on without folder tools and reports it', async (_label, setup, reason) => {
        setup()
        const loop = await loopOf({ policy: 'skip' })

        expect(folderTools(loop)).toEqual([])
        expect(loop.tools!.length).toBeGreaterThan(0)
        const reported = reasons(loop)
        expect(reported).toHaveLength(1)
        expect(reported[0][2]).toBe('skipped')
        if (reason !== null) {
            expect(reported[0][1]).toBe(reason)
        }
        loop.close!()
    })
})

describe('F3: runs that never reach the grants', () => {
    test.each([
        ['a server run, which passes no opener', () => unattendedLoopFor(runWith())],
        ['a run without File operations', () => loopOf({}, { tools: true, files: false })],
        ['a run without an assistant', () => loopOf({ assistantId: null })],
        ['a run without tools', () => unattendedLoopFor(runWith({}, { tools: false, files: false }), openRunFolders)],
    ] as const)('%s', async (_label, make) => {
        const loop = await make()

        expect(grantCalls()).toBe(0)
        expect(loop?.state.grants).toBeUndefined()
        expect(loop?.close).toBeUndefined()
    })
})

describe('F4: a change needs what is saved for the folder', () => {
    test('a saved approval lets a change run, and the journal keeps it for Undo', async () => {
        rows = [row(1, 'docs', { always: { changes: true, delete: null } })]
        rig.fake.file('a.md', 'v0')
        const loop = await loopOf()

        expect(await call(loop, 'folder_read', { folder: 'docs', path: 'a.md' })).toBe(true)
        expect(await call(loop, 'folder_edit', { folder: 'docs', path: 'a.md', old_text: 'v0', new_text: 'v1' })).toBe(true)
        expect(rig.fake.dump().files['a.md']?.text).toBe('v1')
        expect(loop.report!().rows).toEqual([])
        expect(await grantRunChanges(SUB, RUN_ID)).toMatchObject([{ alias: 'docs', state: 'available', done: 1, pending: 0 }])
        loop.close!()
    })

    test('without one the change is refused and reported, and the file stays', async () => {
        rig.fake.file('a.md', 'v0')
        const loop = await loopOf()

        expect(await call(loop, 'folder_read', { folder: 'docs', path: 'a.md' })).toBe(true)
        expect(await call(loop, 'folder_edit', { folder: 'docs', path: 'a.md', old_text: 'v0', new_text: 'v1' })).toBe(false)
        expect(rig.fake.dump().files['a.md']?.text).toBe('v0')
        expect(reasons(loop)).toEqual([['folder_edit', 'no-row', 'denied']])
        loop.close!()
    })

    test('new files run within the folder\'s allowance and no further', async () => {
        rows = [row(1, 'docs', { auto: { create: 2 } })]
        rig.fake.grant(HANDLE, { rights: ALL as never, auto: 2 })
        const loop = await loopOf()

        const ran = []
        for (const name of ['n1.md', 'n2.md', 'n3.md']) {
            ran.push(await call(loop, 'folder_write', { folder: 'docs', path: name, text: 'new' }))
        }
        expect(ran).toEqual([true, true, false])
        expect(Object.keys(rig.fake.dump().files).sort()).toEqual(['n1.md', 'n2.md'])
        loop.close!()
    })
})

describe('the delete switch (MC-17491)', () => {
    const DELETES: ScheduleArmAuth = { tools: true, files: true, deletes: true }

    test('deletes a file of a remembered folder, and the journal keeps it for Undo', async () => {
        rig.fake.file('a.md', 'v0')
        const loop = await loopOf({}, DELETES)

        expect(await call(loop, 'folder_delete', { folder: 'docs', path: 'a.md' })).toBe(true)
        expect(rig.fake.dump().files['a.md']).toBeUndefined()
        expect(loop.report!().rows).toEqual([])
        expect(await grantRunChanges(SUB, RUN_ID)).toMatchObject([{ alias: 'docs', state: 'available', done: 1, pending: 0 }])
        loop.close!()
    })

    test('a folder without the delete right keeps its files', async () => {
        const rights = ALL.filter((right) => right !== 'delete')
        rows = [row(1, 'docs', { rights })]
        rig.fake.grant(HANDLE, { rights: rights as never })
        openAnswer = (grants) => ({ run: 'run-1', handles: grants.map((grant) => ({ grant, handle: HANDLE, rights, auto: null })), refused: [] })
        rig.fake.file('a.md', 'v0')
        const loop = await loopOf({}, DELETES)

        expect(await call(loop, 'folder_delete', { folder: 'docs', path: 'a.md' })).toBe(false)
        expect(rig.fake.dump().files['a.md']?.text).toBe('v0')
        expect(reasons(loop)).toEqual([['folder_delete', 'refused', 'denied']])
        loop.close!()
    })
})

describe('F5: access that ends during a run', () => {
    test('the next change is refused and reported', async () => {
        rows = [row(1, 'docs', { always: { changes: true, delete: null } })]
        const loop = await loopOf()
        expect(await call(loop, 'folder_write', { folder: 'docs', path: 'n1.md', text: 'new' })).toBe(true)

        rows = []
        expect(await call(loop, 'folder_write', { folder: 'docs', path: 'n2.md', text: 'new' })).toBe(false)
        expect(Object.keys(rig.fake.dump().files)).toEqual(['n1.md'])
        expect(reasons(loop)).toEqual([['folder_write', 'no-row', 'denied']])
        loop.close!()
    })

    test('a call after the access itself ended is refused once with its own reason', async () => {
        const loop = await loopOf()
        rig.fake.expire(HANDLE)

        await callMCPTool('folder_read', { folder: 'docs', path: 'a.md' }, { mcpURL: 'internal:folder', toolLoop: loop.state })

        expect(reasons(loop)).toEqual([['folder_read', 'folder-access', 'denied']])
        expect(loop.steps!().rows).toMatchObject([{ name: 'folder_read', outcome: 'refused' }])
        loop.close!()
    })
})

describe('F6: the end of a run', () => {
    test('close drops the native run once and ends the count', async () => {
        const loop = await loopOf()
        expect(folderGrantRunCount(SUB)).toBe(1)
        loop.close!()
        loop.close!()
        expect(folderGrantRunCount(SUB)).toBe(0)
        await vi.waitFor(() => expect(closes()).toBe(1))
    })

    test('a loop that cannot be built closes what it opened', async () => {
        const services = { open: async () => { throw new Error('no servers') } } as unknown as LoopRun['services']
        await expect(loopOf({ services })).rejects.toThrow('no servers')
        await vi.waitFor(() => expect(closes()).toBe(1))
    })
})

describe('what the card reads', () => {
    test('the names of the remembered folders and the sum of their allowances', async () => {
        rows = [row(1, 'docs', { auto: { create: 5 } }), row(2, 'session', { duration: 'session', auto: { create: 9 } }), row(3, 'notes', { name: 'Notes', auto: { create: 20 } })]
        expect(await permanentFoldersOf('a1')).toEqual({ names: ['Notes', 'docs'], newFiles: 25, deletable: true })
        expect(await permanentFoldersOf('a2')).toEqual({ names: [], newFiles: 0, deletable: false })
        rows = [row(1, 'docs', { rights: ['discover', 'read'] })]
        expect((await permanentFoldersOf('a1'))?.deletable).toBe(false)
    })
})
