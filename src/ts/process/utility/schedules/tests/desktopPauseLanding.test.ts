// @vitest-environment happy-dom
/**
 * The take-back of a paused run's message, a crash between each step, the claim that is on disk before the change, and the
 * auto-approve choice of a continuation. REAL and FAKE: see `desktopPauseRig.ts`.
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

import { setAutoApprove } from '../../../mcp/autoApprove.svelte'
import { getSavedConversation } from '../../conversations/conversationStore'
import { startUtilityRun } from '../../utilityRuns.svelte'
import { pageReplyRun } from '../scheduleToolReport'
import { scheduledPairOf } from '../scheduleIntake'
import { schedRunId } from '../schedTools'
import { CONVERSATION_ID, ITEM_ID, SLOT, SLOT_AT } from './scheduledRunHarness'
import { ASSISTANT, createDesktopRig, HOUR, KEY, MESSAGE_ID, PAIR_IDS, SCHEDULE_TEXT, TOOL_PAUSES_STORE_KEY, write, type DesktopRig } from './desktopPauseRig'

const desk: DesktopRig = createDesktopRig(h)

beforeAll(async () => {
    await import('../unattendedRun')
}, 120_000)

beforeEach(() => desk.beforeEach())
afterEach(() => desk.afterEach())

const last = () => desk.turns().at(-1)!
const messages = (n: number) => desk.userTurns(n).filter((text) => text.startsWith(SCHEDULE_TEXT))

/** A run whose question is stored while its message could not be taken back, as after an end of the app. */
async function leftOver(): Promise<void> {
    await desk.start()
    desk.setRound(async (loop, n) => {
        if (n === 1) {
            await write(loop)
            runRig.parked = true
        }
    })
    await desk.pause()
    runRig.parked = false
    expect(desk.turnIds()).toContain(MESSAGE_ID)
    desk.newRunner()
}

describe('T4: a landed reply is found for Undo', () => {
    test('a pair under the pause key answers the run of its slot', () => {
        const blob = { id: ITEM_ID, slot: SLOT, slotAt: SLOT_AT, conversationId: CONVERSATION_ID, stamp: 'stamp-1', text: SCHEDULE_TEXT, preset: null, format: null, readRule: null }
        const { user, assistant } = scheduledPairOf(KEY, blob, 'Done.', SLOT_AT + 1)

        expect(pageReplyRun([user, assistant], assistant.id)).toBe(schedRunId(ITEM_ID, SLOT, SLOT_AT))
    })
})

describe('T26: the app ends between the question and the take-back', () => {
    test('the first pass takes the message out and the question waits', async () => {
        await leftOver()

        await desk.runner.trigger()

        expect(desk.turns()).toHaveLength(2)
        expect(desk.entry()).toMatchObject({ state: 'waiting' })
    })

    test('a busy conversation is left alone and an answered call is not claimed until the chat run ends', async () => {
        await leftOver()
        expect((await desk.answer()).status).toBe(200)
        const chat = startUtilityRun(CONVERSATION_ID)!

        await desk.runner.trigger()

        expect(desk.turnIds()).toContain(MESSAGE_ID)
        expect(desk.entry()).toMatchObject({ state: 'answered' })
        expect(desk.writes()).toEqual([])
        chat.end()
        await desk.runner.trigger()
        expect(desk.writes()).toHaveLength(1)
        expect(desk.turnIds()).toEqual(['t1', 't2', ...PAIR_IDS])
    })

    test('a chat run that ends inside a pass does not let that pass claim', async () => {
        await leftOver()
        expect((await desk.answer()).status).toBe(200)
        const chat = startUtilityRun(CONVERSATION_ID)!
        const port = desk.seams.port
        const snapshot = port.snapshot.bind(port)
        let once = true
        port.snapshot = async (items) => {
            const result = await snapshot(items)
            if (once) {
                once = false
                chat.end()
            }
            return result
        }

        await desk.runner.trigger()
        port.snapshot = snapshot

        expect(desk.writes()).toEqual([])
        expect(desk.entry()).toMatchObject({ state: 'answered' })
        await desk.runner.trigger()

        expect(desk.providerRequests()).toBe(2)
        expect(messages(2)).toHaveLength(1)
        expect(desk.userTurns(2).at(-1)!.startsWith(SCHEDULE_TEXT)).toBe(true)
        expect(desk.turnIds()).toEqual(['t1', 't2', ...PAIR_IDS])
    })

    test('when the time is over there is one pair and no second message', async () => {
        await leftOver()
        desk.harness.clock.now += 6 * HOUR

        await desk.runner.trigger()

        expect(desk.turnIds()).toEqual(['t1', 't2', ...PAIR_IDS])
        expect(last().steps).toMatchObject([{ reason: 'expired' }])
        expect(desk.entry()).toBeUndefined()
    })
})

describe('a read-only conversation is never edited (checklist 9)', () => {
    test('the message stays, no step is taken and nothing is changed', async () => {
        await leftOver()
        getSavedConversation(CONVERSATION_ID)!.record.req = ['a-newer-need']
        const before = JSON.stringify(desk.turns())
        desk.harness.clock.now += 6 * HOUR

        await desk.runner.trigger()

        expect(JSON.stringify(desk.turns())).toBe(before)
        expect(desk.entry()).toMatchObject({ state: 'waiting' })
    })

    test('a landing answers 423 before it changes anything', async () => {
        await leftOver()
        const pauses = await desk.seams.pagePause!.pauses!()
        getSavedConversation(CONVERSATION_ID)!.record.req = ['a-newer-need']
        const entry = desk.entry()!
        const header = JSON.stringify({ v: 1, kind: 'reply', key: KEY, needs: ['paused-call'], bodyBytes: 0, blob: { ...entry.pause.blob, stamp: 'stamp-1', call: { name: 'folder_write', summary: 'a.txt', outcome: 'denied', reason: 'expired' } } })
        const before = JSON.stringify(desk.turns())

        const answer = await pauses!.finish(KEY, null, header)

        expect(answer.status).toBe(423)
        expect(JSON.stringify(desk.turns())).toBe(before)
        expect(desk.entry()).toBeDefined()
    })
})

describe('T11: the app ends between the answer and the change', () => {
    test('an answered call runs once', async () => {
        await desk.start()
        await desk.pause()
        expect((await desk.answer()).status).toBe(200)
        desk.newRunner()

        await desk.runner.trigger()
        await desk.runner.trigger()

        expect(desk.writes()).toHaveLength(1)
        expect(desk.entry()).toBeUndefined()
    })

    test('a claimed one is never run again', async () => {
        await desk.start()
        await desk.pause()
        expect((await desk.answer()).status).toBe(200)
        desk.editEntry((entry) => { Object.assign(entry, { state: 'resuming', claim: { id: 'gone-claim', at: desk.now } }) })
        desk.newRunner()

        await desk.runner.trigger()

        expect(desk.writes()).toEqual([])
        expect(desk.fileText()).toBe('old\n')
        expect(last().steps?.at(-1)).toMatchObject({ outcome: 'error', reason: 'interrupted' })
        expect(desk.entry()).toBeUndefined()
    })
})

describe('T29: the claim is on disk before the change', () => {
    async function answered(): Promise<void> {
        await desk.start()
        await desk.pause()
        expect((await desk.answer()).status).toBe(200)
    }

    test('the file holds resuming with this run\'s claim when the change is sent', async () => {
        await answered()
        const seen: Array<{ state: string, claim?: { id: string } }> = []
        const reply = desk.folder.fw.reply
        desk.folder.fw.reply = (cmd, args, options) => {
            if (cmd === 'folder_write') {
                seen.push({ ...desk.entry()! })
            }
            return reply(cmd, args, options)
        }

        await desk.runner.trigger()

        expect(seen).toHaveLength(1)
        expect(seen[0].state).toBe('resuming')
        expect(seen[0].claim?.id).toMatch(/./)
    })

    test('while the claim is being written nothing is sent', async () => {
        await answered()
        const store = h.store!
        const original = store.write.bind(store)
        let release = () => { }
        const gate = new Promise<void>((resolve) => { release = resolve })
        let held = false
        store.write = async (key, bytes, condition) => {
            if (key === TOOL_PAUSES_STORE_KEY && !held) {
                held = true
                await gate
            }
            return await original(key, bytes, condition)
        }

        const pass = desk.runner.trigger()
        await vi.waitFor(() => expect(held).toBe(true))
        await new Promise((resolve) => setTimeout(resolve, 100))
        expect(desk.writes()).toEqual([])
        release()
        await pass

        expect(desk.writes()).toHaveLength(1)
    })

    test('a rejected claim write sends nothing and the next pass makes the change once', async () => {
        await answered()
        const store = h.store!
        const original = store.write.bind(store)
        store.write = async (key, bytes, condition) => {
            if (key === TOOL_PAUSES_STORE_KEY) {
                throw new Error('disk full')
            }
            return await original(key, bytes, condition)
        }

        await desk.runner.trigger()

        expect(desk.writes()).toEqual([])
        expect(desk.entry()).toMatchObject({ state: 'answered' })
        store.write = original
        await desk.runner.trigger()
        expect(desk.writes()).toHaveLength(1)
        expect(desk.entry()).toBeUndefined()
    })
})

describe('T18: auto-approve and the desktop', () => {
    const own = (kind: 'chat' | 'assistant', mode: 'ask' | 'files') => setAutoApprove({ kind, id: kind === 'chat' ? `utility:${CONVERSATION_ID}` : ASSISTANT }, mode)

    test('a choice in effect at the start pauses nothing', async () => {
        await desk.start()
        expect(await own('assistant', 'files')).toBe('saved')

        await desk.runner.trigger()

        expect(desk.writes()).toHaveLength(1)
        expect(desk.entry()).toBeUndefined()
        expect(desk.harness.ledger()).toMatchObject({ state: 'done' })
    })

    /** The first write makes a new file, the continuation makes a further one, under the folder's "always". */
    async function furtherNewFile(choose: () => Promise<unknown>): Promise<void> {
        await desk.start({ round: async (loop, n) => { await write(loop, `n${n}.txt`) } })
        await desk.pause()
        desk.rows = [desk.row(1, 'docs', { always: { changes: true, delete: null } })]
        expect((await desk.answer()).status).toBe(200)
        await choose()

        await desk.runner.trigger()
    }

    test('a further new file asks again when nothing is chosen', async () => {
        await furtherNewFile(async () => { })
        expect(desk.entry()).toMatchObject({ state: 'waiting', question: 2 })
    })

    test('a choice turned on before the continuation answers the further new file', async () => {
        await furtherNewFile(() => own('assistant', 'files'))
        expect(desk.entry()).toBeUndefined()
        expect(Object.keys(desk.folder.fake.dump().files).sort()).toEqual(['a.txt', 'n1.txt', 'n2.txt'])
    })

    test('a chat on Ask under an auto-approving assistant asks', async () => {
        await furtherNewFile(async () => { await own('assistant', 'files'); await own('chat', 'ask') })
        expect(desk.entry()).toMatchObject({ state: 'waiting', question: 2 })
    })

    test('a chat on auto-approve under an asking assistant does not', async () => {
        await furtherNewFile(async () => { await own('assistant', 'ask'); await own('chat', 'files') })
        expect(desk.entry()).toBeUndefined()
        expect(Object.keys(desk.folder.fake.dump().files)).toContain('n2.txt')
    })
})
