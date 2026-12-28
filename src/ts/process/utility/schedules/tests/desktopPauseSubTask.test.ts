// @vitest-environment happy-dom
/**
 * A sub-task of a desktop schedule that changes a file: the change waits for the answer as the run's own does, and changes of
 * several sub-tasks count and land as the run's (#2679). REAL and FAKE: see `desktopPauseRig.ts`.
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

import { callMCPTool } from '../../../mcp/mcp'
import { folderCoversUsed } from '../../../mcp/folder/folderTier'
import { grantRunChanges } from '../../../mcp/folder/folderUndo'
import { auditRunId } from '../../../mcp/toolAudit'
import type { ToolLoopState } from '../../../request/toolLoop'
import { ASSISTANT, createDesktopRig, write, type DesktopRig } from './desktopPauseRig'

const desk: DesktopRig = createDesktopRig(h)
const textOf = (content: Awaited<ReturnType<typeof callMCPTool>>): string => content.map((part) => part.type === 'text' ? part.text : '').join('')
const delegate = async (loop: ToolLoopState): Promise<string> => textOf(await callMCPTool('delegate_task', { task: 'do it' }, { mcpURL: 'internal:delegate', toolLoop: loop }))

beforeAll(async () => { await import('../unattendedRun') }, 120_000)
beforeEach(() => desk.beforeEach())
afterEach(() => desk.afterEach())

describe('a sub-task of a desktop schedule', () => {
    test.each(['once', 'deny'] as const)('its change waits for the answer; after "%s" the run goes on', async (decision) => {
        await desk.start()
        let repeated = ''
        desk.setRound(async (loop, n) => {
            if (n === 1) {
                await delegate(loop)
            }
            if (n === 2) {
                expect(loop.parent).toBeDefined()
                await write(loop)
            }
            if (n === 3 && decision === 'once') {
                repeated = textOf(await write(loop))
            }
        })
        const entry = await desk.pause()

        expect(entry.pause.ask.tool).toBe('folder_write')
        expect(entry.pause.folderKey).toBeDefined()
        expect(desk.fileText()).toBe('old\n')

        desk.newRunner()
        expect((await desk.answer(decision)).status).toBe(200)
        await desk.runner.trigger()

        expect(desk.fileText()).toBe(decision === 'once' ? 'new\n' : 'old\n')
        expect(repeated).toBe(decision === 'once' ? 'Tool folder_write was not run: this change was already done earlier in this task.' : '')
        expect(desk.entry()).toBeUndefined()
        expect(desk.openRuns()).toBe(0)
    })

    test('covered changes of two sub-tasks count together and land under the one run', async () => {
        await desk.start({ itemExtra: { onException: 'deny' } })
        desk.rows[0] = desk.row(1, 'docs', { always: { changes: true, delete: null } })
        desk.folder.fake.file('b.txt', 'old\n')
        let root: ToolLoopState | null = null
        desk.setRound(async (loop, n) => {
            if (n === 1) {
                root = loop
                await delegate(loop)
                await delegate(loop)
            }
            if (n === 2) {
                await write(loop, 'a.txt')
            }
            if (n === 3) {
                await write(loop, 'b.txt')
            }
        })
        await desk.runner.trigger()

        expect([desk.fileText('a.txt'), desk.fileText('b.txt')]).toEqual(['new\n', 'new\n'])
        expect(folderCoversUsed(root!)).toBe(2)
        const changes = await grantRunChanges({ kind: 'assistant', id: ASSISTANT }, auditRunId(root!)!)
        expect(changes).toHaveLength(1)
        expect(changes![0]).toMatchObject({ done: 2 })
    })
})
