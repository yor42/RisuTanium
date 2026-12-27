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
}))

vi.mock('src/ts/platform', () => ({ get isTauri() { return h.tauri }, get isNodeServer() { return h.node } }))
vi.mock('src/ts/storage/tauriByteTransport', () => ({ transportKind: () => h.kind }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { get db() { return h.db } }, selIdState: { selId: -1 } }))
vi.mock('../../../mcp/toolAudit', () => ({
    listAudit: async () => {
        h.logReads += 1
        return [...h.log]
    },
}))
vi.mock('src/ts/toast/toastHost.svelte', () => ({
    postToast: (init: { kind: string, text: string, sub?: string }) => { h.toasts.push(init); return 1 },
    toastHost: { postTask: () => { h.tasks += 1; return 9 }, updateTask: () => { }, endTask: () => { } },
}))
vi.mock('../pageCanNotify', () => ({ canNotify: () => ({ ok: true }), markNotificationThrew: () => { }, pagePostsHere: () => true }))
vi.mock('../conversationNotice', () => ({ postConversationNotice: (title: string) => { h.notified.push(title) } }))

import { language } from 'src/lang'
import { heldServices, resetHeldServicesForTests } from '../heldRunServices.svelte'
import { lastReasonText } from '../runCopy'
import type { ScheduleOutcomeReport } from '../scheduleLedger'
import type { PageRunReport } from '../scheduledRun'
import { reportPageRun, reportRunServers } from '../scheduleToolReport'
import { schedRunId, type ToolsMember } from '../schedTools'

const SLOT = '2026-12-22T08:00'
const RUN = schedRunId('r1', SLOT, 1)
const interrupted: ScheduleOutcomeReport = { id: 'r1', slot: SLOT, slotAt: 1, state: 'failed', reason: 'interrupted', at: 2 }
const member = (policy: ToolsMember['policy']): ToolsMember => ({ ran: 1, policy, exceptions: [{ tool: 'folder_write', cap: null, outcome: 'denied', reason: 'no-row', n: 1 }] })
const pageReport = (over: Partial<PageRunReport>): PageRunReport => ({
    run: RUN, id: 'r1', name: 'water the plants', conversationId: 'c1', tools: null, external: null, replied: true, ...over,
})

beforeEach(() => {
    resetHeldServicesForTests()
    Object.assign(h, { tauri: true, node: false, kind: 'desktop', logReads: 0, toasts: [], tasks: 0, notified: [] })
    h.log = [{ run: RUN, srv: 'wsmcp:http/one/abc', tool: 'echo', dec: 'covered' }]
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
