// @vitest-environment jsdom

/**
 * T3b-36 the denial report of a record: the member reader's table, the toast, the notification and the malformed rows, and one
 * row whose header is built by the real runner (`deliverNode`) so the reader is checked against the real producer's bytes.
 * REAL: the runner, the member builder, the reader. FAKE: the toast host, the notification permission, the model request.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { change, cleanupTempDirs, createOutboxRig, type OutboxRig } from 'src/ts/storage/tests/scheduleTestHarness'
import { rig } from './scheduledRunRig'

const posted = vi.hoisted(() => ({ toasts: [] as Array<Record<string, unknown>>, tasks: [] as Array<Record<string, unknown>>, fail: false }))
const notifier = vi.hoisted(() => ({ android: false, can: { ok: true } as { ok: boolean, denied?: true }, made: [] as Array<{ title: string, body?: string }>, throws: false, marked: 0, instances: [] as Array<{ onclick: (() => void) | null }> }))

vi.mock('src/ts/toast/toastHost.svelte', () => ({
    postToast: (init: Record<string, unknown>) => {
        if (posted.fail) {
            throw new Error('no toast')
        }
        posted.toasts.push(init)
        return 1
    },
    postUndoToast: (init: Record<string, unknown>) => { posted.toasts.push(init); return 1 },
    toastHost: {
        postTask: (init: Record<string, unknown>) => { posted.tasks.push(init); return 7 },
        updateTask: (_id: number, content: Record<string, unknown>) => { posted.tasks.push(content) },
        endTask: () => { },
    },
}))
vi.mock('../pageCanNotify', () => ({
    canNotify: () => notifier.can,
    markNotificationThrew: () => { notifier.marked += 1 },
    pagePostsHere: () => !notifier.android && notifier.can.ok,
}))
const entry = vi.hoisted(() => ({ open: vi.fn(async () => true), leave: vi.fn(async () => {}) }))
vi.mock('src/lib/Utility/hybridEntry', () => ({ openHomeConversation: entry.open, openWaitingQuestions: entry.leave }))
vi.mock('src/lib/Utility/utilityGate', () => ({ utilityVisible: () => true }))
vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('../../../request/request', () => ({ requestChatDataMain: rig.request, requestChatData: rig.outer }))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../../../globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../globalApi.svelte')>()),
    afterNextSaveCommit: vi.fn(),
    getCommittedSaveMarkCount: vi.fn(() => 0),
    getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => {}),
    requestSaveNow: vi.fn(),
}))
vi.mock('../../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../storage/store2/saveLoop')>()),
    isSaveLoopStopped: () => rig.stopped,
    isSaveLoopParked: () => rig.parked,
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))

import { language } from 'src/lang'
import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { advertisedFor } from '../../advertisedFor'
import { newToolLoop } from '../../../request/toolLoop'
import { toolReasonText } from '../runCopy'
import { createScheduledRunner, type NodeRunnerSeams, type ScheduledRunSeams } from '../scheduledRun'
import { exceptionReportHeader, schedRunId, toolsMember, type ToolsMember, type ToolsReport } from '../schedTools'
import type { ExternalMember } from '../schedExternal'
import { HELD_SERVICES_MAX, heldServices, holdServices, resetHeldServicesForTests } from '../heldRunServices.svelte'
import { nodeIntakeSeams } from '../nodeIntakeHost'
import type { IntakeBlob } from '../scheduleIntake'
import { readToolsMember, reportRecord } from '../scheduleToolReport'
import { setup, streamOf, type Harness } from './scheduledRunHarness'

let h: Harness
let outbox: OutboxRig

beforeEach(() => {
    globalThis.safeStructuredClone ??= structuredClone
    setPageStorageMode({ kind: 'store2' })
    outbox = createOutboxRig({})
    expect(outbox.state.put(change(0, { a: 1 })).status).toBe(200)
    posted.toasts = []
    posted.tasks = []
    posted.fail = false
    resetHeldServicesForTests()
    notifier.can = { ok: true }
    notifier.made = []
    notifier.throws = false
    notifier.marked = 0
    notifier.android = false
    notifier.instances = []
    entry.open.mockClear()
    entry.leave.mockClear()
    vi.stubGlobal('Notification', class {
        onclick: (() => void) | null = null
        constructor(title: string, options?: { body?: string }) {
            if (notifier.throws) {
                throw new Error('no notification')
            }
            notifier.made.push({ title, ...(options?.body === undefined ? {} : { body: options.body }) })
            notifier.instances.push(this)
        }
    })
})

afterEach(() => {
    h?.runner.stop()
    abortAllUtilityRuns()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    cleanupTempDirs()
})

const row = (tool: string, reason: string, n = 1, outcome: string = 'denied'): Record<string, unknown> => ({ tool, cap: 'folder-write', outcome, reason, n })
const member = (policy: string, rows: unknown[], over: Record<string, unknown> = {}): Record<string, unknown> => ({ ran: 1, policy, exceptions: rows, ...over })
const blobOf = (tools: unknown | undefined, text = 'water the plants'): IntakeBlob => ({
    id: 'r1', slot: '2026-12-22T08:00', slotAt: 1, conversationId: 'c1', stamp: 's', text, preset: null, format: null, readRule: null,
    ...(tools === undefined ? {} : { tools }),
})

describe('readToolsMember', () => {
    test('accepts exactly the producer shape, with cap null, more, undo and end', () => {
        const value = member('notify', [row('a', 'class'), { tool: 'b', cap: null, outcome: 'skipped', reason: 'no-row', n: 3 }], { more: 2, undo: { ws: 'assistant:x', run: 'sched-1' }, end: 'day-tokens' })
        expect(readToolsMember(value)).toEqual(value)
    })

    test('keeps no extra keys', () => {
        expect(readToolsMember(member('deny', [row('a', 'class')], { surprise: true }))).toEqual({ ran: 1, policy: 'deny', exceptions: [row('a', 'class')] })
    })

    test.each([
        ['not an object', 'x'],
        ['an array', []],
        ['null', null],
        ['unknown policy', member('explode', [])],
        ['exceptions not an array', { policy: 'deny', exceptions: 'no' }],
        ['a row that is not an object', member('deny', ['row'])],
        ['unknown reason', member('deny', [row('a', 'from-the-future')])],
        ['negative n', member('deny', [row('a', 'class', -1)])],
        ['zero n', member('deny', [row('a', 'class', 0)])],
        ['fractional n', member('deny', [row('a', 'class', 1.5)])],
        ['a tool that is not a string', member('deny', [{ ...row('a', 'class'), tool: 3 }])],
        ['an unknown outcome', member('deny', [row('a', 'class', 1, 'exploded')])],
        ['negative ran', member('deny', [], { ran: -1 })],
        ['undo with no run', member('deny', [], { undo: { ws: 'x' } })],
        ['an unknown end', member('deny', [], { end: 'later' })],
    ])('reads %s as no member', (_name, value) => {
        expect(readToolsMember(value)).toBeNull()
    })
})

describe('reportRecord', () => {
    test('deny posts one toast naming the run and at most three distinct reasons, once per record', async () => {
        const rows = [row('a', 'class'), row('b', 'class'), row('c', 'no-row'), row('d', 'workspace-full'), row('e', 'refused')]
        await reportRecord('k', blobOf(member('deny', rows)))
        expect(posted.toasts).toEqual([{
            kind: 'warning', text: language.scheduledRuns.toolsBlocked,
            sub: `water the plants: ${[toolReasonText('class'), toolReasonText('no-row'), toolReasonText('workspace-full')].join('; ')}`,
        }])
        expect(notifier.made).toEqual([])
    })

    test('notify adds one notification when the page may notify, and none without permission', async () => {
        await reportRecord('k', blobOf(member('notify', [row('a', 'class')])))
        expect(posted.toasts).toHaveLength(1)
        expect(notifier.made).toEqual([{ title: language.scheduledRuns.toolsBlocked, body: `water the plants: ${toolReasonText('class')}` }])
        notifier.made = []
        notifier.can = { ok: false }
        await reportRecord('k', blobOf(member('notify', [row('a', 'class')])))
        notifier.can = { ok: true, denied: true }
        await reportRecord('k', blobOf(member('notify', [row('a', 'class')])))
        expect(notifier.made).toEqual([])
        expect(posted.toasts).toHaveLength(3)
    })

    test('a click on the notification focuses the window and opens the run\'s conversation', async () => {
        const focus = vi.spyOn(window, 'focus').mockImplementation(() => {})
        await reportRecord('k', blobOf(member('notify', [row('a', 'class')])))
        expect(notifier.instances).toHaveLength(1)

        notifier.instances[0].onclick?.()

        expect(focus).toHaveBeenCalledTimes(1)
        await vi.waitFor(() => expect(entry.leave).toHaveBeenCalledTimes(1))
        expect(entry.open).toHaveBeenCalledWith('c1')
    })

    test('in the Android app no notification is made, only the toast', async () => {
        notifier.android = true
        await reportRecord('k', blobOf(member('notify', [row('a', 'class')])))
        expect(posted.toasts).toHaveLength(1)
        expect(notifier.made).toEqual([])
    })

    test('a notification that throws marks the page and does not fail the report', async () => {
        notifier.throws = true
        await expect(reportRecord('k', blobOf(member('notify', [row('a', 'class')])))).resolves.toBeUndefined()
        expect(notifier.marked).toBe(1)
    })

    test('skip, a member with no refused call and a record with no member show nothing', async () => {
        await reportRecord('k', blobOf(member('skip', [row('a', 'class', 1, 'skipped')])))
        await reportRecord('k', blobOf(member('deny', [])))
        await reportRecord('k', blobOf(undefined))
        expect(posted.toasts).toEqual([])
        expect(notifier.made).toEqual([])
    })

    test.each([
        ['a non-object member', 'text'],
        ['exceptions that are not an array', { policy: 'deny', exceptions: {} }],
        ['an unknown reason', member('deny', [row('a', 'nonsense')])],
        ['a negative count', member('deny', [row('a', 'class', -2)])],
    ])('a malformed member (%s) shows nothing and resolves, so the record is consumed', async (_name, tools) => {
        await expect(reportRecord('k', blobOf(tools))).resolves.toBeUndefined()
        expect(posted.toasts).toEqual([])
        expect(notifier.made).toEqual([])
    })

    test('a toast that cannot be posted rejects, so the intake holds the record', async () => {
        posted.fail = true
        await expect(reportRecord('k', blobOf(member('deny', [row('a', 'class')])))).rejects.toThrow('no toast')
    })

    test('a run with no readable name gives the reasons alone', async () => {
        await reportRecord('k', blobOf(member('deny', [row('a', 'class')]), '   '))
        expect(posted.toasts[0].sub).toBe(toolReasonText('class'))
    })
})

describe('the reader against the real producer', () => {
    const PURE_TOOLS = advertisedFor({ mode: 'utility', workspace: null, pure: true }).tools

    async function realHeader(report: ToolsReport): Promise<{ blob: IntakeBlob & { tools?: unknown }, member: ToolsMember, needs: unknown }> {
        h = await setup({ presetExtra: { name: 'Fixer' }, itemExtra: { text: 'good morning', tools: true }, auth: { tools: true, files: false } })
        const sent: string[] = []
        rig.request.mockImplementation(async (_copy: unknown, rest: { previewBody?: boolean }) => {
            if (rest.previewBody === true) {
                return { type: 'success', result: JSON.stringify({ url: 'https://api.example.test/v1/chat', headers: {}, body: {} }) }
            }
            return streamOf(['Good morning!'])
        })
        const node: NodeRunnerSeams = {
            append: async (headerLine) => { sent.push(headerLine); return { status: 200, code: null } },
            outboxFull: async () => false,
            restoreGen: async () => 0,
            plugins: async () => 'go',
            baselineStamp: () => ({ known: true, stamp: 'stamp-1' }),
        }
        const seams: ScheduledRunSeams = {
            ...h.seams, nodeRunner: node, storeKind: async () => 'node', sleep: async () => { },
            loopFor: async (run) => ({ state: newToolLoop(run.signal), executedTool: () => false, tools: PURE_TOOLS, report: () => report }),
        }
        const runner = createScheduledRunner(seams)
        await runner.trigger()
        runner.stop()
        const header = JSON.parse(sent[0]) as { blob: IntakeBlob & { tools?: unknown }, needs?: unknown }
        return { blob: header.blob, member: toolsMember(report), needs: header.needs }
    }

    test('a deny run with two refusals: the member of the real header reads back unchanged and the toast names both reasons', async () => {
        const report: ToolsReport = {
            ran: 2, policy: 'deny', overflow: 0, undo: null,
            rows: [{ tool: 'folder_delete', cap: 'folder-delete', outcome: 'denied', reason: 'class', n: 1 }, { tool: 'folder_write', cap: 'folder-write', outcome: 'denied', reason: 'no-row', n: 2 }],
        }
        const { blob, member: expected } = await realHeader(report)
        expect(readToolsMember(blob.tools)).toEqual(expected)
        await reportRecord('k', blob)
        expect(posted.toasts).toHaveLength(1)
        expect(String(posted.toasts[0].sub)).toContain(toolReasonText('class'))
        expect(String(posted.toasts[0].sub)).toContain(toolReasonText('no-row'))
    })

    test('a run that lost its folder and called no tool: the one start row reads back unchanged and the toast says the folder is not available', async () => {
        const report: ToolsReport = {
            ran: 0, policy: 'deny', overflow: 0, undo: null,
            rows: [{ tool: 'folder', cap: null, outcome: 'denied', reason: 'folder-missing', n: 1 }],
        }
        const { blob, member: expected, needs } = await realHeader(report)
        expect(readToolsMember(blob.tools)).toEqual(expected)
        expect(expected).toEqual({ ran: 0, policy: 'deny', exceptions: report.rows })
        expect(needs).toEqual(['tool-outcomes'])
        await reportRecord('k', blob)
        expect(posted.toasts).toHaveLength(1)
        expect(posted.toasts[0].sub).toBe("good morning: the folder isn't available")
    })
})

describe('T33 the report of a run without a reply holds its servers', () => {
    const external: ExternalMember = { v: 1, servers: [{ name: 'Search', calls: 1, failed: 0, bytes: 100 }] }
    const run = schedRunId('r1', '2026-12-22T08:00', 1)

    /** The blob of the record the runner posts, parsed as the intake parses it. */
    function reportBlob(policy: 'deny' | 'skip', servers: ExternalMember = external): IntakeBlob {
        const tools = toolsMember({ ran: 1, policy, rows: [{ tool: 'delete_all', cap: 'free', outcome: 'denied', reason: 'class', n: 1 }], overflow: 0, undo: null })
        const line = exceptionReportHeader({ ...blobOf(undefined) }, 'key', 0, 1, tools, servers)
        const header = JSON.parse(line) as { blob: IntakeBlob }
        return header.blob
    }

    const show = async (blob: IntakeBlob): Promise<void> => { await nodeIntakeSeams().onRecordReport!('key', blob) }

    test('a skip report holds one notice with the summary and shows no refused calls, and the same run once', async () => {
        await show(reportBlob('skip'))
        await show(reportBlob('skip'))
        expect(heldServices.runs).toEqual([{ run, name: 'water the plants', summary: external }])
        expect(posted.tasks).toHaveLength(1)
        expect(posted.tasks[0]).toMatchObject({ title: language.scheduledRuns.servicesNotice(1), phase: 'stays', openLabel: language.scheduledRuns.servicesReview })
        expect(posted.toasts).toEqual([])
    })

    test('a deny report holds the summary and still shows the refusal toast', async () => {
        await show(reportBlob('deny'))
        expect(heldServices.runs).toHaveLength(1)
        expect(posted.toasts).toHaveLength(1)
    })

    test('a member the page cannot read says so and holds nothing', async () => {
        await show({ ...reportBlob('skip'), external: { v: 9 } })
        expect(heldServices.runs).toEqual([])
        expect(posted.toasts).toEqual([{ kind: 'warning', text: language.scheduledRuns.servicesUnreadable }])
    })

    test('a record with no servers holds nothing', async () => {
        await show(blobOf(undefined))
        expect(heldServices.runs).toEqual([])
        expect(posted.tasks).toEqual([])
    })

    test('a full summary replaces what the log said of a run, and a log entry never replaces a summary', () => {
        holdServices({ run, name: 'a', log: [{ name: 'Search', tools: ['find'] }] })
        holdServices({ run, name: 'a', summary: external })
        holdServices({ run, name: 'a', log: [{ name: 'Search', tools: ['find'] }] })
        expect(heldServices.runs).toEqual([{ run, name: 'a', summary: external }])
    })

    test('at most twenty are held and each further run is counted once', () => {
        for (let i = 0; i < HELD_SERVICES_MAX + 2; i++) {
            holdServices({ run: `run-${i}`, name: '', summary: external })
        }
        holdServices({ run: `run-${HELD_SERVICES_MAX}`, name: '', summary: external })
        expect(heldServices.runs).toHaveLength(HELD_SERVICES_MAX)
        expect(heldServices.unlisted).toBe(2)
        expect(posted.tasks.at(-1)).toMatchObject({ title: language.scheduledRuns.servicesNotice(HELD_SERVICES_MAX + 2) })
    })

    test('closing the notice empties the list, so the next notice counts only what came after', () => {
        holdServices({ run: 'first', name: '', summary: external })
        const notice = posted.tasks[0] as { onEnd: (why: 'dismissed' | 'hidden') => void }

        notice.onEnd('dismissed')
        holdServices({ run: 'second', name: '', summary: external })

        expect(heldServices.runs.map((held) => held.run)).toEqual(['second'])
        expect(posted.tasks).toHaveLength(2)
        expect(posted.tasks[1]).toMatchObject({ title: language.scheduledRuns.servicesNotice(1) })
    })
})

describe('the notification while push is on', () => {
    const shows: Array<{ title: string, options: Record<string, unknown> }> = []
    let mode: 'ok' | 'fails' | 'hangs' = 'ok'
    let hasRegistration = true
    const getRegistration = vi.fn(async () => hasRegistration ? {
        showNotification: async (title: string, options: Record<string, unknown>) => {
            if (mode === 'fails') {
                throw new Error('refused')
            }
            if (mode === 'hangs') {
                await new Promise<void>(() => { })
            }
            shows.push({ title, options })
        },
    } : undefined)
    const notified = () => member('notify', [row('a', 'class')])

    beforeEach(() => {
        shows.length = 0
        mode = 'ok'
        hasRegistration = true
        getRegistration.mockClear()
        Object.defineProperty(navigator, 'serviceWorker', { value: { getRegistration }, configurable: true })
        localStorage.setItem('risu-push', JSON.stringify({ v: 1, id: 'a', key: 'b' }))
        vi.spyOn(console, 'error').mockImplementation(() => { })
    })

    afterEach(() => {
        localStorage.clear()
        Reflect.deleteProperty(navigator, 'serviceWorker')
    })

    test('goes through the registration once, with the push\'s tag and target, and the toast as before', async () => {
        await reportRecord('rec', blobOf(notified()))
        await vi.waitFor(() => expect(shows).toHaveLength(1))

        expect(shows[0].title).toBe(language.scheduledRuns.toolsBlocked)
        expect(shows[0].options).toMatchObject({ body: `water the plants: ${toolReasonText('class')}`, tag: 'risu-tools-rec', data: { open: 'blocked:c1' } })
        expect(notifier.made).toEqual([])
        expect(posted.toasts).toHaveLength(1)
    })

    test.each([
        ['no registration', () => { hasRegistration = false }],
        ['a refused notice', () => { mode = 'fails' }],
    ])('with %s it is posted as without push', async (_name, arrange) => {
        arrange()
        await reportRecord('rec', blobOf(notified()))
        await vi.waitFor(() => expect(notifier.made).toHaveLength(1))
        expect(shows).toEqual([])
    })

    test('a notification that never ends does not hold the record', async () => {
        mode = 'hangs'
        await expect(reportRecord('rec', blobOf(notified()))).resolves.toBeUndefined()
    })

    test('guard: without a mark it is posted by new Notification without a tag and no service worker is asked', async () => {
        localStorage.clear()
        const made: Array<Record<string, unknown>> = []
        vi.stubGlobal('Notification', class { constructor(_title: string, options: Record<string, unknown>) { made.push(options) } })
        await reportRecord('rec', blobOf(notified()))
        expect(made).toHaveLength(1)
        expect(made[0]).not.toHaveProperty('tag')
        expect(getRegistration).not.toHaveBeenCalled()
    })
})
