// @vitest-environment happy-dom
/**
 * A scheduled run of the desktop app that summarizes a long chat and then stops at a file change. REAL and FAKE: see
 * `desktopPauseRig.ts`; the model request is a seam that answers the summary itself, and the token count is the length.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig as runRig } from './scheduledRunRig'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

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
vi.mock('src/ts/alert', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/alert')>()), alertToast: () => { } }))
vi.mock('src/ts/toast/toastHost.svelte', () => ({
    postToast: () => 1,
    postUndoToast: () => 1,
    toastHost: { postTask: () => 7, updateTask: () => { }, endTask: () => { } },
}))
vi.mock('../pageCanNotify', () => ({ canNotify: () => ({ ok: true }), markNotificationThrew: () => { }, pagePostsHere: () => true }))
vi.mock('../conversationNotice', () => ({ postConversationNotice: () => { } }))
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
    getModelContextLimit: () => 10_000,
}))

import { afterNextSaveCommit, getCommittedSaveMarkCount, getSaveMarkCount, requestSaveNow } from '../../../../globalApi.svelte'
import { readCompaction } from '../../conversations/conversationModel'
import { appendUserTurn, getSavedConversation, settleAssistantTurn } from '../../conversations/conversationStore'
import { COMPACTION_INSTRUCTIONS } from '../../utilityPrompt'
import type { ScheduledRunSeams } from '../scheduledRun'
import { createDesktopRig, write, type DesktopRig, type Sent } from './desktopPauseRig'
import { CONVERSATION_ID, NOW } from './scheduledRunHarness'

const desk: DesktopRig = createDesktopRig(h)

beforeAll(async () => {
    await import('../unattendedRun')
}, 120_000)

beforeEach(() => {
    vi.mocked(getSaveMarkCount).mockReturnValue(0)
    vi.mocked(getCommittedSaveMarkCount).mockReturnValue(0)
    vi.mocked(afterNextSaveCommit).mockClear()
    vi.mocked(requestSaveNow).mockClear()
    desk.beforeEach()
})

afterEach(() => {
    desk.afterEach()
})

describe('T19 a long chat whose run pauses', () => {
    test('the message is taken out again and the summary stays usable', async () => {
        const request = vi.fn(async (_copy: unknown, sent: Sent) => {
            if (sent.formated[0].content === COMPACTION_INSTRUCTIONS) {
                return { type: 'success', result: 'SUMMARY of the old talk' }
            }
            await write(sent.toolLoop)
            return sent.toolLoop.signal?.aborted === true ? { type: 'fail', result: 'stopped' } : { type: 'success', result: 'Done.' }
        })
        await desk.start({
            seams: {
                request: request as unknown as ScheduledRunSeams['request'],
                estimate: async (messages) => messages.reduce((sum, message) => sum + message.content.length, 0),
            },
        })
        appendUserTurn(CONVERSATION_ID, { id: 't3', role: 'user', content: 'u'.repeat(4_000), at: NOW - 80_000_000 }, null)
        settleAssistantTurn(CONVERSATION_ID, { id: 't4', role: 'assistant', content: 'a'.repeat(4_500), at: NOW - 79_000_000, state: 'done' }, 100_000)

        await desk.runner.trigger()

        expect(desk.harness.ledger()).toMatchObject({ state: 'failed', reason: 'paused' })
        expect(desk.turnIds()).toEqual(['t1', 't2', 't3', 't4'])
        expect(readCompaction(getSavedConversation(CONVERSATION_ID)!)).toMatchObject({ summary: 'SUMMARY of the old talk', through: 't4' })
    })
})
