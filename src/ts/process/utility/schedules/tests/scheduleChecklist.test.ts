// @vitest-environment happy-dom
/**
 * A schedule with tools in the desktop app may replace the checklist of its chat. The new list is stored with the reply or not at
 * all, a list that changed meanwhile stays, and a run that stops to ask drops its list and says so. (RR) = the run did not get
 * the tool before; (G) = a guard. REAL and FAKE: see `desktopPauseRig.ts`.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig as runRig } from './scheduledRunRig'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))
const posted = vi.hoisted(() => ({ toasts: [] as Array<{ kind: string, text: string, sub?: string }>, notified: [] as string[], alerts: [] as string[] }))

/** The schedule state lives in the run harness's store, everything else (pauses, consent, journal, log) in the folder rig's. */
vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    const pick = (key: unknown): ByteStore => (key === 'consent/schedule-state.json' ? runRig.store : h.store) as ByteStore
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => new Proxy({} as ByteStore, {
            get: (_target, name) => {
                if (name === 'then') {
                    return undefined
                }
                return (...args: unknown[]) => {
                    const store = pick(args[0]) as unknown as Record<string, (...rest: unknown[]) => unknown>
                    return store[name as string](...args)
                }
            },
        }),
        getAppStoreKind: async () => runRig.kind,
    }
})
vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false }))
vi.mock('src/ts/alertPrompts', () => ({ queueNotice: () => { } }))
vi.mock('src/ts/alert', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/alert')>()), alertToast: (text: string) => { posted.alerts.push(text) } }))
vi.mock('src/ts/toast/toastHost.svelte', () => ({
    postToast: (init: { kind: string, text: string, sub?: string }) => { posted.toasts.push(init); return 1 },
    postUndoToast: () => 1,
    toastHost: { postTask: () => 7, updateTask: () => { }, endTask: () => { } },
}))
vi.mock('../pageCanNotify', () => ({ canNotify: () => ({ ok: true }), markNotificationThrew: () => { }, pagePostsHere: () => true }))
vi.mock('../conversationNotice', () => ({ postConversationNotice: (title: string) => { posted.notified.push(title) } }))
vi.mock('dompurify', () => ({ default: { addHook: vi.fn(), sanitize: (html: string) => html } }))
vi.mock('../../../request/request', () => ({ requestChatDataMain: runRig.request, requestChatData: runRig.outer }))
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
    isSaveLoopStopped: () => runRig.stopped,
    isSaveLoopParked: () => runRig.parked,
}))
vi.mock('../../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: () => 128_000,
}))

import { language } from 'src/lang'
import { callMCPTool } from '../../../mcp/mcp'
import { unattendedOf, type ToolLoopState } from '../../../request/toolLoop'
import { CHECKLIST_PREFIX, CHECKLIST_READ_ONLY_PREFIX, type ChecklistItem } from '../../conversations/checklist'
import { getSavedConversation, writeChecklist } from '../../conversations/conversationStore'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import type { LoopRun } from '../scheduledRun'
import { unattendedLoopFor } from '../unattendedRun'
import { CONVERSATION_ID } from './scheduledRunHarness'
import { createDesktopRig, write, type DesktopRig } from './desktopPauseRig'

const desk: DesktopRig = createDesktopRig(h)

const OLD: ChecklistItem[] = [{ text: 'water the plants', status: 'todo' }]
const NEW: ChecklistItem[] = [{ text: 'water the plants', status: 'done' }, { text: 'call home', status: 'todo' }]
const USERS: ChecklistItem[] = [{ text: 'buy milk', status: 'todo' }]

const update = (loop: ToolLoopState, items: ChecklistItem[] = NEW) =>
    callMCPTool('update_checklist', { items }, { mcpURL: 'internal:checklist', toolLoop: loop })
const stored = () => getSavedConversation(CONVERSATION_ID)!.record.checklist
const listOf = (items: ChecklistItem[]) => ({ v: 1, items })
const prompt = (n: number) => desk.prompts()[n - 1].map((message) => message.content).join('\n')
const offered = (loop: ToolLoopState) => [...loop.advertised ?? []].some((key) => key.includes('update_checklist'))
const stepsOf = () => desk.turns().at(-1)!.steps?.map((step) => [step.name, step.outcome])

beforeAll(async () => {
    await import('../unattendedRun')
}, 120_000)

beforeEach(() => {
    posted.toasts = []
    desk.beforeEach()
})
afterEach(() => {
    runRig.parked = false
    desk.afterEach()
})

describe('a run that changes the checklist', () => {
    test('(RR) the new list is stored with the reply, not before it, and the request names the tool', async () => {
        const during: unknown[] = []
        await desk.start({
            round: async (loop) => {
                await update(loop, USERS)
                await update(loop)
                during.push(stored())
            },
        })
        writeChecklist(CONVERSATION_ID, OLD)

        await desk.runner.trigger()

        expect(during).toEqual([listOf(OLD)])
        expect(stored()).toEqual(listOf(NEW))
        expect(prompt(1)).toContain(CHECKLIST_PREFIX)
        expect(stepsOf()).toEqual([['update_checklist', 'ran'], ['update_checklist', 'ran']])
        expect(desk.reports).toMatchObject([{ replied: true, tools: null }])
    })

    test('(RR) an empty list clears it, and unknown members of the stored value stay', async () => {
        await desk.start({ round: (loop) => update(loop, []) })
        getSavedConversation(CONVERSATION_ID)!.record.checklist = { ...listOf(OLD), later: 1 }

        await desk.runner.trigger()

        expect(stored()).toEqual({ v: 1, items: [], later: 1 })
    })

    test.each([
        ['is stopped', async () => { abortAllUtilityRuns() }],
        ['cannot be saved', async () => { runRig.parked = true }],
        ['fails', async () => { throw new Error('down') }],
    ])('(G) a run that %s changes nothing', async (_name, end) => {
        await desk.start({ round: async (loop) => { await update(loop); await end() } })
        writeChecklist(CONVERSATION_ID, OLD)

        await desk.runner.trigger()

        expect(desk.harness.ledger()).toMatchObject({ state: 'failed' })
        expect(stored()).toEqual(listOf(OLD))
    })

    test('(G) a list changed during the run stays; the step and the report say so', async () => {
        await desk.start({ itemExtra: { onException: 'deny' }, round: async (loop) => { await update(loop); writeChecklist(CONVERSATION_ID, USERS) } })
        writeChecklist(CONVERSATION_ID, OLD)

        await desk.runner.trigger()

        expect(desk.harness.ledger()).toMatchObject({ state: 'done' })
        expect(stored()).toEqual(listOf(USERS))
        expect(stepsOf()).toEqual([['update_checklist', 'refused']])
        expect(desk.reports[0].tools?.exceptions).toMatchObject([{ tool: 'update_checklist', reason: 'checklist-changed', n: 1 }])
        expect(posted.toasts.map((toast) => toast.sub).join()).toContain(language.scheduledRuns.toolBlockedReason['checklist-changed'])
    })

    test('(G) a run that stops to ask drops its list, and the landed reply says so', async () => {
        const has: boolean[] = []
        await desk.start({
            round: async (loop, n) => {
                has.push(offered(loop))
                if (n === 1) {
                    await update(loop)
                    await write(loop)
                }
            },
        })
        writeChecklist(CONVERSATION_ID, OLD)
        await desk.pause()
        expect(stored()).toEqual(listOf(OLD))
        await desk.answer()

        await desk.runner.trigger()

        expect(has).toEqual([true, false])
        expect(prompt(2)).toContain(CHECKLIST_READ_ONLY_PREFIX)
        expect(prompt(2)).not.toContain('update_checklist')
        expect(stored()).toEqual(listOf(OLD))
        expect(desk.turns().at(-1)!.content).toBe('Done.')
        expect(stepsOf()).toContainEqual(['update_checklist', 'refused'])
    })
})

describe('who gets the tool', () => {
    test('(G) a schedule whose tools are not allowed does not, and its list stays', async () => {
        const has: boolean[] = []
        await desk.start({ setupExtra: { auth: { tools: false, files: false } }, round: async (loop) => { has.push(offered(loop)); await update(loop) } })
        writeChecklist(CONVERSATION_ID, OLD)

        await desk.runner.trigger()

        expect(has).toEqual([false])
        expect(prompt(1)).toContain(CHECKLIST_READ_ONLY_PREFIX)
        expect(stored()).toEqual(listOf(OLD))
    })

    test('(G) a list of a newer version is neither offered nor replaced', async () => {
        const has: boolean[] = []
        await desk.start({ round: async (loop) => { has.push(offered(loop)); await update(loop) } })
        getSavedConversation(CONVERSATION_ID)!.record.checklist = { v: 2, items: [] }

        await desk.runner.trigger()

        expect(has).toEqual([false])
        expect(stored()).toEqual({ v: 2, items: [] })
    })

    test('(G) the server runner does not, and its gate refuses the call', async () => {
        const loops: ToolLoopState[] = []
        const answers: unknown[] = []
        await desk.start({ seams: { loopFor: async (run: LoopRun) => {
            const loop = await unattendedLoopFor(run)
            loops.push(loop!.state)
            return loop
        } }, round: async (loop) => { answers.push(await update(loop)) } })
        writeChecklist(CONVERSATION_ID, OLD)

        await desk.runner.trigger()

        expect(JSON.stringify(answers)).toContain('Not allowed in this scheduled run: update_checklist')
        expect(offered(loops[0])).toBe(false)
        expect(await unattendedOf(loops[0])!.snapshot()).not.toHaveProperty('checklist')
        expect(stored()).toEqual(listOf(OLD))
    })
})
