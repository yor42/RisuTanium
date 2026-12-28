// @vitest-environment jsdom

/**
 * What the report module does for a run on the desktop page: its own report of a run, the notice built from the approval log
 * after a cut-off run, and the reason lines in Settings. REAL: the module, the held-servers list and the copy. MOCKED: the
 * platform, the transport kind, the approval log, the database, the toast host and the notification probe.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    tauri: true,
    node: false,
    kind: 'desktop',
    logReads: 0,
    log: [] as Array<Record<string, unknown>>,
    db: {} as Record<string, unknown>,
    toasts: [] as Array<{ kind: string, text: string, sub?: string }>,
    tasks: 0,
    notified: [] as string[],
    changes: null as null | Array<Record<string, unknown>>,
    asked: [] as unknown[],
    wrote: false,
    record: {} as Record<string, unknown>,
}))

vi.mock('src/ts/platform', () => ({ get isTauri() { return h.tauri }, get isNodeServer() { return h.node } }))
vi.mock('src/ts/storage/tauriByteTransport', () => ({ transportKind: () => h.kind }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { get db() { return h.db } }, selIdState: { selId: -1 } }))
vi.mock('../../../mcp/toolAudit', () => ({
    listAudit: async () => {
        h.logReads += 1
        return [...h.log]
    },
    auditShowsRunWrite: async () => h.wrote,
}))
vi.mock('../../conversations/conversationStore', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../conversations/conversationStore')>()), getSavedConversation: (id: string) => ({ id, record: h.record, turns: [] }),
}))
vi.mock('../../../mcp/folder/folderUndo', () => ({
    grantRunChanges: async (sub: unknown, run: string) => {
        h.asked.push([sub, run])
        return h.changes
    },
}))
vi.mock('src/ts/toast/toastHost.svelte', () => ({
    postToast: (init: { kind: string, text: string, sub?: string }) => { h.toasts.push(init); return 1 },
    toastHost: { postTask: () => { h.tasks += 1; return 9 }, updateTask: () => { }, endTask: () => { } },
}))
vi.mock('../pageCanNotify', () => ({ canNotify: () => ({ ok: true }), markNotificationThrew: () => { }, pagePostsHere: () => true }))
vi.mock('../conversationNotice', () => ({ postConversationNotice: (title: string) => { h.notified.push(title) } }))

import { language } from 'src/lang'
import type { Turn } from '../../conversations/conversationModel'
import { heldRuns, resetHeldRunsForTests } from '../heldRunChanges.svelte'
import { heldServices, resetHeldServicesForTests } from '../heldRunServices.svelte'
import { lastReasonText } from '../runCopy'
import type { ScheduleOutcomeReport } from '../scheduleLedger'
import type { PageRunReport } from '../scheduledRun'
import { pageReplyRun, reportPageRun, reportRunChanges, reportRunServers, scheduledReplyFolders } from '../scheduleToolReport'
import { pageReplyId, runOfPageReply, schedRunId, type ToolsMember } from '../schedTools'

const SLOT = '2026-12-22T08:00'
const RUN = schedRunId('r1', SLOT, 1)
const interrupted: ScheduleOutcomeReport = { id: 'r1', slot: SLOT, slotAt: 1, state: 'failed', reason: 'interrupted', at: 2 }
const member = (policy: ToolsMember['policy']): ToolsMember => ({ ran: 1, policy, exceptions: [{ tool: 'folder_write', cap: null, outcome: 'denied', reason: 'no-row', n: 1 }] })
const pageReport = (over: Partial<PageRunReport>): PageRunReport => ({
    run: RUN, id: 'r1', name: 'water the plants', conversationId: 'c1', tools: null, external: null, replied: true, ...over,
})

beforeEach(() => {
    resetHeldServicesForTests()
    resetHeldRunsForTests()
    Object.assign(h, { tauri: true, node: false, kind: 'desktop', logReads: 0, toasts: [], tasks: 0, notified: [], changes: null, asked: [], wrote: false })
    h.log = [{ run: RUN, srv: `wsmcp:http/one/${'a'.repeat(64)}`, tool: 'echo', dec: 'covered' }]
    h.db = {
        utilityMcpServers: [{ id: 'one', name: 'First' }],
        utilitySchedules: [{ v: 1, id: 'r1', action: 'run', target: { kind: 'utility', conversationId: 'c1' }, trigger: { kind: 'wall', time: { h: 8, m: 0 }, repeat: { kind: 'daily' } }, run: { presetId: 'p1' }, createdAt: 1, updatedAt: 1, text: 'water the plants', tools: true }],
    }
})

afterEach(() => {
    vi.restoreAllMocks()
})

describe('T8: the report of a run on the page', () => {
    test.each([
        ['deny', 1, 0],
        ['notify', 1, 1],
        ['skip', 0, 0],
    ] as const)('under %s shows %i warning and %i notification', async (policy, toasts, notifications) => {
        await reportPageRun(pageReport({ tools: member(policy) }))

        expect(h.toasts).toHaveLength(toasts)
        expect(h.toasts.every((toast) => toast.kind === 'warning' && toast.text === language.scheduledRuns.toolsBlocked)).toBe(true)
        expect(h.notified).toHaveLength(notifications)
    })
})

describe('T9: a run without a reply', () => {
    test('holds the servers once in the staying notice', async () => {
        const external = { v: 1 as const, servers: [{ name: 'First', calls: 1, failed: 0, bytes: 2 }] }

        await reportPageRun(pageReport({ external, replied: false }))

        expect(h.tasks).toBe(1)
        expect(heldServices.runs).toEqual([{ run: RUN, name: 'water the plants', summary: external }])
    })

    test('a stored reply with its servers holds nothing', async () => {
        await reportPageRun(pageReport({}))

        expect(heldServices.runs).toEqual([])
        expect(h.toasts).toEqual([])
    })
})

describe('T10: a run cut off before it could tell anything', () => {
    test('the desktop names servers and tools from the approval log', async () => {
        await reportRunServers(interrupted)

        expect(heldServices.runs).toEqual([{ run: RUN, name: 'water the plants', log: [{ name: 'First', tools: ['echo'] }] }])
    })

    test('(RR T18) a call of a local program is named too', async () => {
        h.log = [{ run: RUN, srv: `wsmcp:stdio/two/${'c'.repeat(64)}`, tool: 'echo', dec: 'covered' }]
        h.db.utilityMcpServers = [{ id: 'two', name: 'Second' }]

        await reportRunServers(interrupted)

        expect(heldServices.runs).toEqual([{ run: RUN, name: 'water the plants', log: [{ name: 'Second', tools: ['echo'] }] }])
    })

    test.each([
        ['Android', { kind: 'android' }],
        ['a plain page', { tauri: false }],
    ] as const)('%s does nothing and reads no log', async (_label, over) => {
        Object.assign(h, over)

        await reportRunServers(interrupted)

        expect(h.logReads).toBe(0)
        expect(heldServices.runs).toEqual([])
    })
})

describe('F8: what a failed run changed in the granted folders', () => {
    const failed: ScheduleOutcomeReport = { ...interrupted, reason: 'timeout' }
    const folder = (over: Record<string, unknown>) => ({ rootKey: 'k1', alias: 'docs', state: 'available', done: 1, pending: 0, ...over })
    const bind = () => { h.record = { assistantId: 'a1' } }

    test('the changes of all folders are held together for Undo', async () => {
        bind()
        h.changes = [folder({ done: 2 }), folder({ rootKey: 'k2', alias: null, state: 'gone', done: 1 })]

        expect(await reportRunChanges(failed)).toBeNull()

        expect(h.asked).toEqual([[{ kind: 'assistant', id: 'a1' }, RUN]])
        expect(heldRuns.runs).toEqual([{ run: RUN, assistantId: 'a1', text: language.scheduledRuns.runChangedFiles(3), name: 'water the plants' }])
    })

    test('with nothing left to restore it is a warning', async () => {
        bind()
        h.changes = [folder({ state: 'gone' })]

        ;(await reportRunChanges(failed))!()

        expect(heldRuns.runs).toEqual([])
        expect(h.toasts).toEqual([{ kind: 'warning', text: language.scheduledRuns.runChangedFiles(1), sub: language.scheduledRuns.runUndoGoneSub('water the plants') }])
    })

    test.each([['Android', { kind: 'android' }], ['a plain page', { tauri: false }]] as const)('%s reads no journal', async (_label, over) => {
        bind()
        h.changes = [folder({})]
        Object.assign(h, over)

        expect(await reportRunChanges(failed)).toBeNull()
        expect(h.asked).toEqual([])
    })
})

describe('the folders of a stored reply', () => {
    const turns = (id: string, sched = true): Turn[] => [
        { id: 'u', role: 'user', content: 'go', at: 1, ...(sched ? { sched: { id: 'r1', slot: SLOT } } : {}) },
        { id, role: 'assistant', content: 'done', at: 2, state: 'done' },
    ] as Turn[]

    test('the run is found from the reply\'s own id, and only under a scheduled message', () => {
        const id = pageReplyId('r1', SLOT, 1)
        expect(runOfPageReply(id)).toBe(RUN)
        expect(pageReplyRun(turns(id), id)).toBe(RUN)
        expect(pageReplyRun(turns(id, false), id)).toBeNull()
        expect(pageReplyRun(turns('5c0c2a0e-1111-4111-8111-111111111111'), '5c0c2a0e-1111-4111-8111-111111111111')).toBeNull()
    })

    test('undo, gone and undone folders, a journal without the run, and one that cannot be read', async () => {
        h.changes = [
            { rootKey: 'k1', alias: 'docs', state: 'available', done: 1, pending: 0 },
            { rootKey: 'k2', alias: null, state: 'gone', done: 1, pending: 0 },
            { rootKey: 'k3', alias: 'x', state: 'reversed', done: 0, pending: 0 },
        ]
        expect(await scheduledReplyFolders('a1', RUN)).toEqual([{ rootKey: 'k1', alias: 'docs', control: 'undo' }, { rootKey: 'k2', alias: null, control: 'gone' }])
        h.changes = []
        expect(await scheduledReplyFolders('a1', RUN)).toEqual([])
        h.wrote = true
        expect(await scheduledReplyFolders('a1', RUN)).toEqual([{ rootKey: '', alias: null, control: 'gone' }])
        h.changes = null
        expect(await scheduledReplyFolders('a1', RUN)).toEqual([])
    })
})

describe('the reason line in Settings', () => {
    test.each([
        ['skipped', 'tools-marked', 'lastReasonTools'],
        ['failed', 'rounds', 'lastReasonRounds'],
        ['failed', 'tool errors', 'lastReasonToolErrors'],
        ['failed', 'cap-tokens', 'lastReasonDayLimit'],
        ['failed', 'interrupted', 'lastReasonInterrupted'],
        ['failed', 'timeout', 'lastReasonTimeout'],
    ] as const)('%s: %s', (state, reason, key) => {
        expect(lastReasonText({ state, reason })).toBe(language.scheduledRuns[key])
    })

    test('the tools line names the switch a device that cannot run tools shows', () => {
        expect(lastReasonText({ state: 'skipped', reason: 'tools-marked' })).toContain(language.scheduledRuns.cardToolsOffLabel)
    })

    test.each([['failed', 'tools-marked'], ['skipped', 'timeout'], ['failed', 'provider error'], ['done', 'rounds']] as const)('%s: %s has no line', (state, reason) => {
        expect(lastReasonText({ state, reason })).toBeNull()
    })
})
