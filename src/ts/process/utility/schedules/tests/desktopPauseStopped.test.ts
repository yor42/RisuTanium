// @vitest-environment happy-dom
/**
 * A create without a clear answer or met by a Stop, a schedule or conversation that is gone when its question ends, a file
 * of waiting calls this build cannot read, and the folder member of an entry. REAL and FAKE: see `desktopPauseRig.ts`.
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

/** Set, the builder of a waiting call gets the target of a server folder, which is no grant. */
const asServerFolder = vi.hoisted(() => ({ value: false, asked: 0 }))
vi.mock('../../../mcp/folder/folderApproval', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../../../mcp/folder/folderApproval')>()
    return {
        ...actual,
        folderTargetOf: (...args: Parameters<typeof actual.folderTargetOf>) => {
            // Only the direct call of the runner: the gate's own reads keep the real target.
            if (asServerFolder.value && new Error().stack?.split('\n')[2]?.includes('scheduledRun.ts') === true) {
                asServerFolder.asked += 1
                return { kind: 'root', folder: {} } as unknown as ReturnType<typeof actual.folderTargetOf>
            }
            return actual.folderTargetOf(...args)
        },
    }
})

import { language } from 'src/lang'
import type { RunCommitDeps } from 'src/ts/storage/commitWait'
import { deleteConversation, getSavedConversation } from '../../conversations/conversationStore'
import { abortAllUtilityRuns, utilityRunLive } from '../../utilityRuns.svelte'
import { DBState } from '../../../../stores.svelte'
import { disarmSchedulesForRestore } from '../scheduleRestoreClear'
import { deleteSchedule } from '../scheduleStore'
import { readSchedules } from '../scheduleList'
import type { PauseCreateBody } from '../pausedCall'
import { CONVERSATION_ID } from './scheduledRunHarness'
import { createDesktopRig, HOUR, KEY, MESSAGE_ID, PAIR_IDS, REPLY_ID, TOOL_PAUSES_STORE_KEY, write, type DesktopRig } from './desktopPauseRig'

const desk: DesktopRig = createDesktopRig(h)

beforeAll(async () => {
    await import('../unattendedRun')
}, 120_000)

beforeEach(() => {
    posted.alerts = []
    asServerFolder.value = false
    asServerFolder.asked = 0
    desk.beforeEach()
})
afterEach(() => desk.afterEach())

const failures = () => desk.harness.reports().filter((report) => report.state === 'failed')

describe('T27: a create without a clear answer', () => {
    /** Every write of the waiting calls is reported as failed; with `stored`, the first one is made and reads fail after it. */
    function failingCreate(stored: boolean): () => void {
        const store = h.store!
        const write = store.write.bind(store)
        const read = store.read.bind(store)
        let written = false
        store.write = async (key, bytes, condition) => {
            if (key !== TOOL_PAUSES_STORE_KEY) {
                return await write(key, bytes, condition)
            }
            if (stored) {
                await write(key, bytes, condition)
                written = true
            }
            throw new Error('disk')
        }
        store.read = async (key) => {
            if (key === TOOL_PAUSES_STORE_KEY && written) {
                throw new Error('disk')
            }
            return await read(key)
        }
        return () => {
            store.write = write
            store.read = read
        }
    }

    test('the entry was stored: the message stays until a pass finds the question, and then it is taken back', async () => {
        await desk.start()
        const restore = failingCreate(true)

        await desk.runner.trigger()
        restore()

        expect(desk.harness.ledger()).toMatchObject({ state: 'failed', reason: 'not-delivered' })
        expect(desk.turnIds()).toContain(MESSAGE_ID)
        expect(desk.entry()).toMatchObject({ state: 'waiting' })
        await desk.runner.trigger()
        expect(desk.turnIds()).toEqual(['t1', 't2'])
        expect(desk.entry()).toMatchObject({ state: 'waiting' })
    })

    test('the entry was not stored: the message stays, with the usual failure notice', async () => {
        await desk.start()
        const restore = failingCreate(false)

        await desk.runner.trigger()
        restore()
        await desk.runner.trigger()

        expect(desk.harness.ledger()).toMatchObject({ state: 'failed', reason: 'not-delivered' })
        expect(desk.turnIds()).toEqual(['t1', 't2', MESSAGE_ID])
        expect(desk.entry()).toBeUndefined()
        expect(failures()).toHaveLength(1)
    })
})

describe('T27: a run stopped while its question is being stored', () => {
    test('one pair, and the run has ended and closed its folders before the landing waits for the save', async () => {
        const atSave: Array<{ open: number, live: boolean }> = []
        const commitDeps: RunCommitDeps = {
            getMarkCount: () => desk.harness.loop.deps.getMarkCount(),
            getCommittedMarkCount: () => desk.harness.loop.deps.getCommittedMarkCount(),
            afterNextCommit: (callback) => desk.harness.loop.deps.afterNextCommit(callback),
            requestSaveNow: () => {
                atSave.push({ open: desk.openRuns(), live: utilityRunLive(CONVERSATION_ID) })
                desk.harness.loop.deps.requestSaveNow()
            },
            isStopped: () => desk.harness.loop.deps.isStopped(),
            onStopped: (callback) => desk.harness.loop.deps.onStopped(callback),
            setTimer: (fn, ms) => desk.harness.loop.deps.setTimer(fn, ms),
            clearTimer: (handle) => desk.harness.loop.deps.clearTimer(handle),
            now: () => desk.harness.loop.deps.now(),
        }
        await desk.start({ deps: { commitDeps } })
        const store = h.store!
        const original = store.write.bind(store)
        let stopped = false
        store.write = async (key, bytes, condition) => {
            if (key === TOOL_PAUSES_STORE_KEY && !stopped) {
                stopped = true
                abortAllUtilityRuns()
            }
            return await original(key, bytes, condition)
        }

        await desk.runner.trigger()

        expect(stopped).toBe(true)
        expect(desk.turnIds()).toEqual(['t1', 't2', ...PAIR_IDS])
        expect(desk.turns().at(-1)!.steps).toMatchObject([{ name: 'folder_write', outcome: 'stopped' }])
        expect(desk.entry()).toBeUndefined()
        expect(desk.writes()).toEqual([])
        expect(atSave.length).toBeGreaterThan(0)
        expect(atSave.every((seen) => seen.open === 0 && !seen.live)).toBe(true)
    })
})

describe('T28: the schedule or the conversation was deleted while the question waited', () => {
    async function twoPasses(): Promise<void> {
        await desk.runner.trigger()
        await desk.runner.trigger()
    }

    test('the schedule: one notice, nothing written, the question is gone', async () => {
        await desk.start()
        await desk.pause()
        const list = readSchedules(DBState.db.utilitySchedules)
        if (list.kind !== 'list') {
            throw new Error('no schedule list')
        }
        expect(deleteSchedule(list.items[0]).ok).toBe(true)
        const before = JSON.stringify(desk.turns())

        await twoPasses()

        expect(posted.alerts).toEqual([language.scheduledRuns.replyDiscardedGone])
        expect(JSON.stringify(desk.turns())).toBe(before)
        expect(desk.entry()).toBeUndefined()
    })

    test('the conversation: one notice, nothing written, the question is gone', async () => {
        await desk.start()
        await desk.pause()
        expect(deleteConversation(CONVERSATION_ID)).toBe(true)

        await twoPasses()

        expect(posted.alerts).toEqual([language.scheduledRuns.replyDiscardedGone])
        expect(getSavedConversation(CONVERSATION_ID)).toBeUndefined()
        expect(desk.entry()).toBeUndefined()
    })

    test('a schedule list that cannot be read: nothing written and the question is kept', async () => {
        await desk.start()
        await desk.pause()
        ;(DBState.db as unknown as { utilitySchedules: unknown }).utilitySchedules = { v: 99 }
        desk.harness.clock.now += 6 * HOUR
        const before = JSON.stringify(desk.turns())

        await twoPasses()

        expect(posted.alerts).toEqual([])
        expect(JSON.stringify(desk.turns())).toBe(before)
        expect(desk.entry()).toMatchObject({ state: 'waiting' })
    })
})

describe('T17: a run meets waiting calls this build cannot read', () => {
    const FILES: Array<[string, string]> = [
        ['another version', '{"v":2,"items":{}}'],
        ['broken JSON', '{"v":1,"items":['],
        ['one unreadable entry under the run\'s key', JSON.stringify({ v: 1, items: { [KEY]: { v: 2, note: 'from a newer build' } } })],
    ]
    const bytesOf = () => Array.from((h.store as unknown as { files: Map<string, Uint8Array> }).files.get(TOOL_PAUSES_STORE_KEY)!)
    const plant = (text: string) => (h.store as unknown as { files: Map<string, Uint8Array> }).files.set(TOOL_PAUSES_STORE_KEY, new TextEncoder().encode(text))

    test.each(FILES)('%s: the run goes on as a denial and reports it, the message and reply stay, and the bytes are untouched', async (_name, file) => {
        await desk.start()
        plant(file)
        const before = bytesOf()

        await desk.runner.trigger()

        expect(desk.harness.ledger()).toMatchObject({ state: 'done' })
        expect(desk.turnIds()).toEqual(['t1', 't2', MESSAGE_ID, REPLY_ID])
        expect(desk.writes()).toEqual([])
        expect(desk.reports).toHaveLength(1)
        expect(desk.reports[0].tools?.exceptions).toHaveLength(1)
        expect((await desk.pauses().answer(KEY, { question: 1, d: 'deny' })).status).toBe(409)
        const disarmed = await disarmSchedulesForRestore()
        expect(disarmed.ok).toBe(true)
        if (disarmed.ok === true) {
            disarmed.release()
        }
        expect(bytesOf()).toEqual(before)
    })

    test('a refused create with no reply leaves the message in place', async () => {
        // Stopped, so the run no longer holds its conversation while it ends and nothing answers the message.
        await desk.start({ round: async (loop) => { await write(loop); abortAllUtilityRuns() } })
        plant(FILES[0][1])

        await desk.runner.trigger()

        expect(desk.harness.ledger()).toMatchObject({ state: 'failed' })
        expect(desk.turnIds()).toEqual(['t1', 't2', MESSAGE_ID])
    })
})

describe('the folder member of an entry (checklist 8)', () => {
    /** The entry the runner hands to `create`, before any store copies it. */
    async function built(): Promise<PauseCreateBody['pause']> {
        await desk.start()
        const seam = desk.seams.pagePause!
        const make = seam.pauses!
        const bodies: PauseCreateBody[] = []
        seam.pauses = async () => {
            const pauses = (await make())!
            return { ...pauses, create: async (body) => { bodies.push(body); return await pauses.create(body) } }
        }
        await desk.runner.trigger()
        expect(bodies).toHaveLength(1)
        return bodies[0].pause
    }

    test('a granted folder adds the member', async () => {
        const pause = await built()

        expect(Object.hasOwn(pause, 'folderKey')).toBe(true)
    })

    test('a folder that is no grant, as on the Node server, adds no member at all', async () => {
        asServerFolder.value = true

        const pause = await built()

        expect(asServerFolder.asked).toBeGreaterThan(0)
        expect(Object.hasOwn(pause, 'folderKey')).toBe(false)
    })
})
