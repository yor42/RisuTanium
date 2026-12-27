// @vitest-environment happy-dom
/**
 * What the person writes while a question waits stays as it is: the landed pair comes after it, once, and no turn but the
 * run's own unanswered message is ever removed. REAL and FAKE: see `desktopPauseRig.ts`.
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

import { appendUserTurn, settleAssistantTurn } from '../../conversations/conversationStore'
import { CONVERSATION_ID, ITEM_ID } from './scheduledRunHarness'
import { createDesktopRig, HOUR, KEY, MESSAGE_ID, PAIR_IDS, SCHEDULE_TEXT, write, type DesktopRig } from './desktopPauseRig'

const desk: DesktopRig = createDesktopRig(h)

beforeAll(async () => {
    await import('../unattendedRun')
}, 120_000)

beforeEach(() => desk.beforeEach())
afterEach(() => desk.afterEach())

/** A chat turn and its reply, then the unanswered message of a later slot of the same schedule. */
function chatInBetween(): void {
    appendUserTurn(CONVERSATION_ID, { id: 'u2', role: 'user', content: 'What is the weather?', at: desk.now }, null)
    settleAssistantTurn(CONVERSATION_ID, { id: 'a2', role: 'assistant', content: 'Sunny.', at: desk.now, state: 'done' }, 100_000)
    appendUserTurn(CONVERSATION_ID, { id: 'later/u', role: 'user', content: SCHEDULE_TEXT, at: desk.now, sched: { id: ITEM_ID, slot: '2026-12-20T11:55' } }, null)
}

/** Every turn that is not the run's own, as stored. */
const others = () => desk.turns().filter((turn) => turn.id !== MESSAGE_ID && !turn.id.startsWith(KEY)).map((turn) => JSON.stringify(turn))

describe('T9: turns written while the question waits', () => {
    test.each([
        ['the message was taken back at the pause', false, 'reply'],
        ['the message was taken back at the pause', false, 'no reply'],
        ['the message is still there, as after an end of the app', true, 'reply'],
        ['the message is still there, as after an end of the app', true, 'no reply'],
    ])('%s, with %s -> %s: every other turn stays and the pair comes last', async (_name, left, ending) => {
        await desk.start()
        desk.setRound(async (loop, n) => {
            if (n === 1) {
                await write(loop)
                runRig.parked = left
            }
        })
        await desk.pause()
        runRig.parked = false
        expect(desk.turnIds().includes(MESSAGE_ID)).toBe(left)
        desk.newRunner()
        chatInBetween()
        const before = others()
        if (ending === 'reply') {
            expect((await desk.answer()).status).toBe(200)
        } else {
            desk.harness.clock.now += 6 * HOUR
        }

        await desk.runner.trigger()

        expect(desk.turnIds()).toEqual(['t1', 't2', 'u2', 'a2', 'later/u', ...PAIR_IDS])
        expect(others()).toEqual(before)
        expect(desk.turns().at(-2)).toMatchObject({ role: 'user', content: SCHEDULE_TEXT })
        expect(desk.turns().at(-1)!.content).toBe(ending === 'reply' ? 'Done.' : '')
        expect(desk.entry()).toBeUndefined()
    })
})
