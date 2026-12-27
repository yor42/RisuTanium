// @vitest-environment jsdom

/**
 * A run of a tools item on the desktop page: the claim, the tool loop, the saved reply's servers and steps, the usage of its
 * sub-tasks, plugin models and what the page is told. REAL: the runner, the claim port over the state chain, the conversation
 * writer, the production tool loop, the gate, the picked servers and the page's report module. FAKE: the model request (the
 * scripted provider calls the tools itself), the server route, the toast host, the notification permission, the save loop and
 * the clock.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { ToolLoopState } from '../../../request/toolLoop'
import { rig } from './scheduledRunRig'

const posted = vi.hoisted(() => ({ toasts: [] as Array<{ kind: string, text: string, sub?: string }>, notified: [] as string[] }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
// Off while the modules load: the app modules touch the Tauri window at import when the flag is on.
const platform = vi.hoisted(() => ({ tauri: false }))
vi.mock('src/ts/platform', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/platform')>()), get isTauri() { return platform.tauri }, isNodeServer: false }))
vi.mock('src/ts/toast/toastHost.svelte', () => ({
    postToast: (init: { kind: string, text: string, sub?: string }) => { posted.toasts.push(init); return 1 },
    postUndoToast: () => 1,
    toastHost: { postTask: () => 7, updateTask: () => { }, endTask: () => { } },
}))
vi.mock('../pageCanNotify', () => ({
    canNotify: () => ({ ok: true }),
    markNotificationThrew: () => { },
    pagePostsHere: () => true,
}))
vi.mock('../conversationNotice', () => ({ postConversationNotice: (title: string) => { posted.notified.push(title) } }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../request/request', () => ({ requestChatDataMain: rig.request, requestChatData: rig.outer }))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true, transportKind: () => 'desktop' }))
vi.mock('../../../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} }, CharEmotion: writable({}), selectedCharID: writable(-1), selIdState: { selId: -1 },
        CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}), ReloadGUIPointer: writable(0),
        HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})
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
vi.mock('../../../../network/untrustedFetch', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../network/untrustedFetch')>()),
    libraryNativeFetch: (await import('./runServicesRig')).fetchSeam,
}))
vi.mock('../../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: () => 128_000,
}))

import { language } from 'src/lang'
import { LLMFormat, LLMProvider, LLMTokenizer } from '../../../../model/modellist'
import { customV3ProviderMetaStore } from '../../../../plugins/apiV3/v3.svelte'
import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { DBState } from '../../../../stores.svelte'
import { callMCPTool } from '../../../mcp/mcp'
import { newToolLoop } from '../../../request/toolLoop'
import { getSavedConversation } from '../../conversations/conversationStore'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { heldServices, resetHeldServicesForTests } from '../heldRunServices.svelte'
import { makeArm, scheduleArmHash } from '../scheduleArmHash'
import { scheduleRunModel } from '../scheduleRunTarget'
import { reportPageRun, pageReplyRun } from '../scheduleToolReport'
import { pageReplyId, schedRunId } from '../schedTools'
import { createScheduledRunner, type LoopRun, type PageRunReport, type ScheduledRunSeams } from '../scheduledRun'
import { unattendedLoopFor } from '../unattendedRun'
import { addHttp, armOf, originOf, resetWire, streamable, textResult, tool, urlOf, wire } from './runServicesRig'
import { CONVERSATION_ID, ITEM_ID, SLOT_AT, setup, streamOf, type Harness, type SetupOptions } from './scheduledRunHarness'

let h: Harness
let runner: ReturnType<typeof createScheduledRunner> | null = null

beforeEach(() => {
    platform.tauri = true
    setPageStorageMode({ kind: 'store2' })
    posted.toasts = []
    posted.notified = []
    resetWire()
    resetHeldServicesForTests()
    customV3ProviderMetaStore.length = 0
    customV3ProviderMetaStore.push({
        id: 'pluginmodel:::fake', name: 'Fake', shortName: 'Fake', fullName: 'Fake', internalID: 'pluginmodel:::fake', provider: LLMProvider.AsIs,
        format: LLMFormat.Plugin, flags: [], parameters: [], tokenizer: LLMTokenizer.Unknown,
    })
})

afterEach(() => {
    runner?.stop()
    runner = null
    abortAllUtilityRuns()
    vi.restoreAllMocks()
})

type Sent = { tools?: Array<{ name: string }>, toolLoop: ToolLoopState, usageSink?: (entry: { modelKey: string, reported: { input: number, output: number, cacheRead: number, cacheWrite: number } | null, estimated: null }) => void }

/** The production runner as the desktop boot supplies it, with a picked server `one` in the item's arm. */
async function desktop(options: SetupOptions = {}, seams: Partial<ScheduledRunSeams> = {}, picked = true): Promise<ScheduledRunSeams> {
    h = await setup({ itemExtra: { tools: true }, auth: { tools: true, files: false }, ...options })
    if (picked) {
        addHttp('one', 'First')
        wire.handlers.set(originOf('one'), streamable({ tools: [tool('echo')], call: (call) => new Response(JSON.stringify({ jsonrpc: '2.0', id: call.id, result: textResult('pong') }), { headers: { 'Content-Type': 'application/json' } }) }))
        const db = DBState.db
        const item = (db.utilitySchedules as unknown[])[0]
        const hash = await scheduleArmHash(item, scheduleRunModel(db, db.taskPresets[0])) as string
        h.put({ v: 1, runs: { on: true }, arms: { [ITEM_ID]: makeArm(hash, SLOT_AT - 3_600_000, armOf('one')) } })
    }
    const all: ScheduledRunSeams = { ...h.seams, loopFor: unattendedLoopFor, pageReport: reportPageRun, ...seams }
    runner = createScheduledRunner(all)
    return all
}

/** The provider calls the given tools, then answers. */
function provider(round: (loop: ToolLoopState) => Promise<unknown>, reply = 'Good morning!'): void {
    rig.request.mockImplementation(async (arg: Sent) => {
        await round(arg.toolLoop)
        return { type: 'success', result: reply }
    })
}

const echo = (loop: ToolLoopState) => callMCPTool('echo', { text: 'ping' }, { mcpURL: urlOf('one'), toolLoop: loop })
const writeFile = (loop: ToolLoopState) => callMCPTool('folder_write', { path: 'a.txt', text: 'x' }, { mcpURL: 'internal:folder', toolLoop: loop })
const turns = () => getSavedConversation(CONVERSATION_ID)!.turns
const external = () => turns().at(-1)!.external as { servers: Array<{ name: string, calls: number, why?: string }> } | undefined

describe('T1: a due tools item runs on the desktop', () => {
    test('it is claimed, the request offers the server tool, and the reply holds the steps and the servers', async () => {
        await desktop()
        const offered: string[][] = []
        rig.request.mockImplementation(async (arg: Sent) => {
            offered.push((arg.tools ?? []).map((entry) => entry.name))
            await echo(arg.toolLoop)
            return { type: 'success', result: 'Good morning!' }
        })

        await runner!.trigger()

        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(offered[0]).toContain('echo')
        const reply = turns().at(-1)!
        expect(reply).toMatchObject({ role: 'assistant', content: 'Good morning!' })
        expect(reply.steps?.map((step) => step.name)).toEqual(['echo'])
        expect(external()?.servers).toMatchObject([{ name: 'First', calls: 1 }])
        expect(heldServices.runs).toEqual([])
    })

    test('a schedule without tools keeps a plain reply and tells the page nothing', async () => {
        const told = vi.fn(async (_report: PageRunReport) => { })
        await desktop({ itemExtra: {} }, { pageReport: told }, false)
        rig.request.mockImplementation(async () => streamOf(['ok']))

        await runner!.trigger()

        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(Object.keys(turns().at(-1)!).sort()).toEqual(['at', 'content', 'id', 'role', 'state'])
        expect(told).not.toHaveBeenCalled()
    })

    test('the report is made once per claimed run, with the run id and name, and a run without a picked server has no servers', async () => {
        const told: PageRunReport[] = []
        await desktop({}, { pageReport: async (report) => { told.push(report) } }, false)
        provider(async () => { })

        await runner!.trigger()

        expect(told).toHaveLength(1)
        expect(told[0]).toMatchObject({ id: ITEM_ID, name: 'good morning', conversationId: CONVERSATION_ID, tools: null, external: null, replied: true })
        expect(told[0].run).toMatch(/^sched-/)
    })
})

describe('T4: the usage of a sub-task', () => {
    const usage = (input: number) => ({ modelKey: 'm', reported: { input, output: 0, cacheRead: 0, cacheWrite: 0 }, estimated: null })

    test('it reaches the conversation once, the main usage is not counted twice, and the run tokens are both', async () => {
        let childSink: LoopRun['usage'] | null = null
        await desktop({}, {
            loopFor: async (run) => {
                childSink = run.usage
                return { state: newToolLoop(run.signal), executedTool: () => false, tools: [] }
            },
        }, false)
        rig.request.mockImplementation(async (arg: Sent) => {
            arg.usageSink!(usage(100))
            childSink!(usage(7))
            return { type: 'success', result: 'ok' }
        })

        await runner!.trigger()

        const stored = getSavedConversation(CONVERSATION_ID)!.record.usage as { byModel: Array<{ modelKey: string, i: number }> }
        expect(stored.byModel.find((row) => row.modelKey === 'm')?.i).toBe(107)
        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect((h.file().day as { tokens: number }).tokens).toBe(107)
    })
})

describe('T5: a plugin model', () => {
    test('takes no tool loop and opens no server: the reply is stored and the server reads not tried', async () => {
        const loopFor = vi.fn(unattendedLoopFor)
        await desktop({ presetExtra: { model: 'pluginmodel:::fake' } }, { loopFor })
        const offered: unknown[] = []
        rig.request.mockImplementation(async (arg: Sent) => {
            offered.push(arg.tools)
            return streamOf(['plain'])
        })

        await runner!.trigger()

        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(turns().at(-1)).toMatchObject({ role: 'assistant', content: 'plain' })
        expect(loopFor).not.toHaveBeenCalled()
        expect(offered).toEqual([[]])
        expect(wire.calls).toEqual([])
        expect(external()?.servers).toMatchObject([{ name: 'First', calls: 0, why: 'not-tried' }])
    })
})

describe('T8 and T14: a refused call', () => {
    test.each([
        ['deny', 1, 0],
        ['notify', 1, 1],
        ['skip', 0, 0],
        // Pausing is not offered on the desktop: the stored choice refuses and reports as deny.
        ['pause', 1, 0],
    ] as const)('under %s: %i warning toast, %i notification, and the step stays on the reply', async (policy, toasts, notifications) => {
        await desktop({ itemExtra: { tools: true, onException: policy } })
        provider((loop) => writeFile(loop))

        await runner!.trigger()

        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(turns().at(-1)!.steps).toMatchObject([{ name: 'folder_write', outcome: policy === 'skip' ? 'refused' : 'denied' }])
        expect(posted.toasts.filter((toast) => toast.text === language.scheduledRuns.toolsBlocked && toast.kind === 'warning')).toHaveLength(toasts)
        expect(posted.notified).toHaveLength(notifications)
    })
})

describe('F6: what the loop holds open ends with the run (#2679)', () => {
    /** The production loop with a `close` that counts and says whether the run still had to be reported. */
    const holding = (order: string[]): Partial<ScheduledRunSeams> => ({
        loopFor: async (run) => ({ ...(await unattendedLoopFor(run))!, close: () => { order.push('close') } }),
        pageReport: async () => { order.push('report') },
    })

    test.each([
        ['a reply', async () => ({ type: 'success', result: 'ok' }), 'done'],
        ['a failure', async () => ({ type: 'fail', result: 'x' }), 'failed'],
        ['a request that throws', async () => { throw new Error('boom') }, 'failed'],
        ['a stop', async () => { abortAllUtilityRuns(); return { type: 'success', result: 'late' } }, 'failed'],
    ] as const)('after %s, before the page is told', async (_label, answer, state) => {
        const order: string[] = []
        await desktop({}, holding(order), false)
        rig.request.mockImplementation(answer)

        await runner!.trigger()

        expect(h.ledger()).toMatchObject({ state })
        expect(order).toContain('close')
        expect(order.indexOf('close')).toBeLessThan(order.includes('report') ? order.indexOf('report') : order.length)
    })

    test('the reply of a tools run names its run, and a plain reply does not', async () => {
        await desktop({}, {}, false)
        provider(async () => { })
        await runner!.trigger()

        const slot = turns().at(-2)!.sched as { id: string, slot: string }
        const reply = turns().at(-1)!
        expect(reply.id).toBe(pageReplyId(ITEM_ID, slot.slot, SLOT_AT))
        expect(pageReplyRun(turns(), reply.id)).toBe(schedRunId(ITEM_ID, slot.slot, SLOT_AT))

        runner!.stop()
        await desktop({ itemExtra: {} }, {}, false)
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await runner!.trigger()
        expect(pageReplyRun(turns(), turns().at(-1)!.id)).not.toBe(schedRunId(ITEM_ID, slot.slot, SLOT_AT))
    })
})

describe('T9: a run without a reply', () => {
    test('holds the server report in the staying notice and toasts the refusals', async () => {
        await desktop({ itemExtra: { tools: true, onException: 'deny' } })
        rig.request.mockImplementation(async (arg: Sent) => {
            await echo(arg.toolLoop)
            await writeFile(arg.toolLoop)
            return { type: 'fail', result: 'x' }
        })

        await runner!.trigger()

        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'provider error' })
        expect(turns().map((turn) => turn.role)).toEqual(['user', 'assistant', 'user'])
        expect(heldServices.runs).toMatchObject([{ name: 'good morning', summary: { servers: [{ name: 'First', calls: 1 }] } }])
        expect(posted.toasts.filter((toast) => toast.text === language.scheduledRuns.toolsBlocked)).toHaveLength(1)
    })

    test('a report that throws leaves the verdict as it was', async () => {
        await desktop({}, { pageReport: async () => { throw new Error('no page') } })
        provider(async () => { })

        await runner!.trigger()

        expect(h.ledger()).toMatchObject({ state: 'done' })
    })
})
