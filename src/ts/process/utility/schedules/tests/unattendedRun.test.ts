/**
 * The tool loop of a Node scheduled run (`unattendedRun.ts`), over the real loop state, the real scope assembly and the real
 * delegate sink registry. Only the assistant folder's resolution is a seam (it needs the server's workspace).
 */
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ToolLoopFolder } from '../../../request/toolLoop'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

const resolved = vi.hoisted(() => ({ folder: null as ToolLoopFolder | null, calls: [] as Array<{ files: boolean, assistantId: string | null }> }))
const files = vi.hoisted(() => ({ map: new Map<string, Uint8Array>() }))
vi.mock('../../../../storage/store/appStore', () => ({
    getAppStore: async () => ({ read: async (key: string) => ({ bytes: files.map.get(key) ?? null, version: null }), write: async (key: string, bytes: Uint8Array) => { files.map.set(key, bytes) } }),
}))
vi.mock('../../../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../runScope', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../runScope')>()),
    resolveRunScopeFolders: async (input: { files: boolean, assistantId: string | null }) => {
        resolved.calls.push({ files: input.files, assistantId: input.assistantId })
        return { folder: null, folderState: null, assistantFolder: input.files ? resolved.folder : null, assistantState: null, missing: false }
    },
}))

import { delegateSinkOf } from '../../../mcp/delegateSink'
import { auditRunId } from '../../../mcp/toolAudit'
import { roundLimitOf, unattendedOf } from '../../../request/toolLoop'
import type { UsageSinkEntry } from '../../../../usage/usageCapture'
import type { PresetCopy } from '../../utilityConversation.svelte'
import type { LoopRun } from '../scheduledRun'
import { schedRunId } from '../schedTools'
import { unattendedLoopFor } from '../unattendedRun'
import type { ScheduleArmAuth } from '../scheduleState'

const FOLDER: ToolLoopFolder = { workspaceId: 'assistant:a1', canon: '/srv/a1', policyWorkspaceId: null }
const COPY = { id: 'p1', name: 'Fixer', instructions: 'Do it.', model: 'gpt4o', persona: '', connectionPin: null, parameterOverrides: {}, thinkingOverrides: {} } as unknown as PresetCopy

function runWith(over: Partial<LoopRun> = {}, auth: { value: ScheduleArmAuth | null } = { value: { tools: true, files: true } }): { run: LoopRun, usage: UsageSinkEntry[], ended: string[], controller: AbortController, auth: { value: ScheduleArmAuth | null } } {
    const usage: UsageSinkEntry[] = []
    const ended: string[] = []
    const controller = new AbortController()
    const run: LoopRun = {
        id: 'r1', slot: '2026-12-19T11:55', slotAt: 1797681300000, mode: 'utility', conversationId: 'c1', assistantId: 'a1', tokensLeft: null, policy: 'deny',
        signal: controller.signal, copy: COPY, request: async () => ({ type: 'fail', result: 'x' }), readAuth: async () => auth.value,
        usage: (entry) => { usage.push(entry) }, end: (cause) => { ended.push(cause) }, ...over,
    }
    return { run, usage, ended, controller, auth }
}

// The first run loads the tool modules; that load is not what the rows measure.
beforeAll(async () => {
    await runWith().run.readAuth()
    await unattendedLoopFor(runWith().run)
}, 120_000)

beforeEach(() => {
    resolved.folder = FOLDER
    resolved.calls.length = 0
})

describe('the user\'s own skills and servers for chats without a workspace (#3057 L16)', () => {
    test.each(['utility', 'hybrid'] as const)('a scheduled %s run gets none of them, however many are ticked', async (mode) => {
        const { DBState } = await import('../../../../stores.svelte')
        const { defHash } = await import('../../../mcp/library/mcpServerHash')
        const { addServerRecord } = await import('../../../mcp/library/mcpServerModel.svelte')
        const { libraryScopeOf, LOOSE_SCOPE } = await import('../../library/looseRun')
        const { setLooseServer, looseToolsTicked } = await import('../../library/looseTools.svelte')
        const { isServerOffered } = await import('../../runServerTools')
        expect(addServerRecord({ kind: 'http', name: 'S', url: 'https://mcp.example.invalid/s' }, { newId: () => `s-${mode}`, newRev: () => 'a'.repeat(32), now: () => 1 }).ok).toBe(true)
        const record = (DBState.db.utilityMcpServers as unknown as Array<Parameters<typeof defHash>[0]>).at(-1)!
        expect(await setLooseServer(`s-${mode}`, true)).toEqual({ ok: true })
        expect(looseToolsTicked()).toBe(true)
        expect(isServerOffered(LOOSE_SCOPE, `wsmcp:http/s-${mode}/${defHash(record)}`)).toBe(true)

        const loop = (await unattendedLoopFor(runWith({ mode }).run))!

        expect(loop.tools!.some((tool) => tool.name === 'read_skill' || tool.mcpURL.startsWith('wsmcp:'))).toBe(false)
        expect(libraryScopeOf(loop.state)).toBeUndefined()
    })
})

describe('the loop of a tool run', () => {
    test('no authority, or an authority that cannot be read, is the tool-free run', async () => {
        expect(await unattendedLoopFor(runWith({}, { value: { tools: false, files: false } }).run)).toBeNull()
        expect(await unattendedLoopFor(runWith({}, { value: null }).run)).toBeNull()
        expect(resolved.calls).toEqual([])
    })

    test('tools without files advertise the pure and delegation tools and no folder tool, and offer no undo', async () => {
        const made = runWith({}, { value: { tools: true, files: false } })
        const loop = (await unattendedLoopFor(made.run))!
        const names = loop.tools!.map((tool) => tool.name)
        expect(names).toContain('calculate')
        expect(names).toContain('delegate_task')
        expect(names.some((name) => name.startsWith('folder_'))).toBe(false)
        expect(loop.report!().undo).toBeNull()
        expect(resolved.calls).toEqual([{ files: false, assistantId: 'a1' }])
    })

    test('files add the assistant folder\'s read and write tools without folder_delete, and the report names the undo scope', async () => {
        const made = runWith()
        const loop = (await unattendedLoopFor(made.run))!
        const names = loop.tools!.map((tool) => tool.name)
        expect(names).toContain('folder_read')
        expect(names).toContain('folder_write')
        expect(names).not.toContain('folder_delete')
        expect(loop.report!().undo).toEqual({ ws: 'assistant:a1', run: schedRunId('r1', '2026-12-19T11:55', 1797681300000) })
    })

    test('folder_delete is offered only with the delete switch and files on, and the switch is read again for each call', async () => {
        const offered = async (value: ScheduleArmAuth): Promise<boolean> => (await unattendedLoopFor(runWith({}, { value }).run))!.tools!.some((tool) => tool.name === 'folder_delete')
        expect(await offered({ tools: true, files: true, deletes: true })).toBe(true)
        expect(await offered({ tools: true, files: false, deletes: true })).toBe(false)

        const made = runWith({}, { value: { tools: true, files: true, deletes: true } })
        const unattended = unattendedOf((await unattendedLoopFor(made.run))!.state)!
        expect(await unattended.snapshot()).toMatchObject({ ok: true, files: true, deletes: true })
        made.auth.value = { tools: true, files: true }
        expect(await unattended.snapshot()).not.toHaveProperty('deletes')
    })

    test.each(['reverse_proxy', 'xcustom:::https://example.invalid/v1', 'no-such-model-id'])('model %s gets no pure or delegation tools, and the folder tools still follow the files authority', async (model) => {
        const made = runWith({ copy: { ...COPY, model } as PresetCopy })
        const names = (await unattendedLoopFor(made.run))!.tools!.map((tool) => tool.name)
        expect(names).not.toContain('calculate')
        expect(names).not.toContain('current_time')
        expect(names).not.toContain('delegate_task')
        expect(names).toContain('folder_read')
        expect(names).toContain('folder_write')
        expect(names).not.toContain('folder_delete')
    })

    test('the loop is unattended, delegation is registered and the audit run id is the derived one', async () => {
        const made = runWith()
        const loop = (await unattendedLoopFor(made.run))!
        expect(unattendedOf(loop.state)?.policy).toBe('deny')
        expect(delegateSinkOf(loop.state)).toBeDefined()
        expect(auditRunId(loop.state)).toBe(schedRunId('r1', '2026-12-19T11:55', 1797681300000))
        expect(loop.state.conversation).toMatchObject({ key: 'utility:c1', mode: 'utility', assistantId: 'a1' })
    })

    test('a run may spend the user\'s own number of tool rounds', async () => {
        const { DBState } = await import('../../../../stores.svelte')
        DBState.db.utilityToolRounds = 40
        try {
            expect(roundLimitOf((await unattendedLoopFor(runWith().run))!.state)).toBe(40)
        } finally {
            delete DBState.db.utilityToolRounds
        }
        expect(roundLimitOf((await unattendedLoopFor(runWith().run))!.state)).toBe(25)
    })

    test('a sub-task\'s settled usage reaches the run\'s own', async () => {
        const made = runWith()
        const loop = (await unattendedLoopFor(made.run))!
        const entry = { reported: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 }, estimated: null } as unknown as UsageSinkEntry
        delegateSinkOf(loop.state)!.usage(entry)
        expect(made.usage).toEqual([entry])
    })
})

describe('T3b-26: the authority is read for every call', () => {
    test('the snapshot is read each time it is asked: a revoked arm refuses the next call, an unreadable one is not ok', async () => {
        const made = runWith()
        const loop = (await unattendedLoopFor(made.run))!
        const snapshot = unattendedOf(loop.state)!.snapshot
        expect(await snapshot()).toEqual({ ok: true, tools: true, files: true })
        made.auth.value = { tools: false, files: false }
        expect(await snapshot()).toEqual({ ok: true, tools: false, files: false })
        made.auth.value = null
        expect(await snapshot()).toEqual({ ok: false })
    })
})

describe('T3b-28: dispatch, budget and the collector', () => {
    test('every call handed over counts, and after an abort the gate answers stop and counts nothing', async () => {
        const made = runWith()
        const loop = (await unattendedLoopFor(made.run))!
        expect(loop.executedTool()).toBe(false)
        expect(loop.state.dispatchGate!()).toBe('go')
        expect(loop.state.dispatchGate!()).toBe('go')
        expect(loop.executedTool()).toBe(true)
        expect(loop.report!().ran).toBe(2)
        made.controller.abort()
        expect(loop.state.dispatchGate!()).toBe('stop')
        expect(loop.report!().ran).toBe(2)
        expect(await loop.state.budget!()).toBe('stop')
    })

    test('the budget goes on below the day\'s remaining tokens and ends the run at it, keeping the work', async () => {
        const made = runWith({ tokensLeft: 100 })
        const loop = (await unattendedLoopFor(made.run))!
        loop.usageProgress!({ input: 40, output: 10, cacheRead: 0, cacheWrite: 0 })
        expect(await loop.state.budget!()).toBe('go')
        expect(made.ended).toEqual([])
        loop.usageProgress!({ input: 80, output: 20, cacheRead: 0, cacheWrite: 0 })
        expect(await loop.state.budget!()).toBe('stop')
        expect(made.ended).toEqual(['day-tokens'])
    })

    test('a sub-task\'s tokens count toward the day limit too', async () => {
        const made = runWith({ tokensLeft: 100 })
        const loop = (await unattendedLoopFor(made.run))!
        delegateSinkOf(loop.state)!.progress(120)
        expect(await loop.state.budget!()).toBe('stop')
    })

    test('with no figure for the day there is no day limit', async () => {
        const made = runWith({ tokensLeft: null })
        const loop = (await unattendedLoopFor(made.run))!
        loop.usageProgress!({ input: 10_000_000, output: 0, cacheRead: 0, cacheWrite: 0 })
        expect(await loop.state.budget!()).toBe('go')
    })

    test('refused calls aggregate by tool, class, outcome and reason; names are clipped; rows past 16 are counted', async () => {
        const made = runWith()
        const loop = (await unattendedLoopFor(made.run))!
        const raise = unattendedOf(loop.state)!.onException
        raise({ tool: 'rm', cap: 'folder-delete', outcome: 'denied', reason: 'class' })
        raise({ tool: 'rm', cap: 'folder-delete', outcome: 'denied', reason: 'class' })
        raise({ tool: 'rm', cap: 'folder-delete', outcome: 'denied', reason: 'refused' })
        expect(loop.report!().rows).toEqual([
            { tool: 'rm', cap: 'folder-delete', outcome: 'denied', reason: 'class', n: 2 },
            { tool: 'rm', cap: 'folder-delete', outcome: 'denied', reason: 'refused', n: 1 },
        ])
        for (let i = 0; i < 20; i++) {
            raise({ tool: `t${i}`, cap: null, outcome: 'skipped', reason: 'class' })
        }
        const report = loop.report!()
        expect(report.rows).toHaveLength(16)
        expect(report.overflow).toBe(6)
        raise({ tool: 'x'.repeat(10_000), cap: null, outcome: 'skipped', reason: 'class' })
        expect(loop.report!().overflow).toBe(7)
    })

    test('a long tool name is clipped where it is counted', async () => {
        const made = runWith()
        const loop = (await unattendedLoopFor(made.run))!
        unattendedOf(loop.state)!.onException({ tool: `a‮${'x'.repeat(10_000)}`, cap: null, outcome: 'denied', reason: 'class' })
        expect(Array.from(loop.report!().rows[0].tool).length).toBeLessThanOrEqual(64)
        expect(loop.report!().rows[0].tool).toContain('\\u202e')
    })
})
