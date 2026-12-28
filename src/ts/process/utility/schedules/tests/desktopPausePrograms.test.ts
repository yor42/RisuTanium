// @vitest-environment happy-dom
/**
 * A scheduled run of the desktop app with a picked local program that stops at a file change, asks, goes on and lands.
 * REAL and FAKE: see `desktopPauseRig.ts`. Also faked: the shell plugin (the fake of `runServicesRig`); nothing here says
 * anything about a native process.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig as runRig } from './scheduledRunRig'

const h = vi.hoisted(() => ({ store: null as ByteStore | null }))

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
vi.mock('src/ts/platform', () => ({ isTauri: true, isNodeServer: false }))
vi.mock('@tauri-apps/plugin-shell')
// Loaded by the app's modules once the platform says desktop.
vi.mock('@tauri-apps/api/webviewWindow', () => ({ getCurrentWebviewWindow: vi.fn(() => ({ listen: vi.fn(), setTitle: vi.fn() })) }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}), emit: vi.fn(async () => {}) }))
vi.mock('@tauri-apps/plugin-fs',() => ({ writeFile: vi.fn(), exists: vi.fn(async () => false), mkdir: vi.fn(), readFile: vi.fn(), BaseDirectory: { AppData: 0 } }))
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
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true, isAndroidTransport: () => false, transportKind: () => 'desktop' }))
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

import { Command } from '@tauri-apps/plugin-shell'
import { ITEM_ID } from './scheduledRunHarness'
import { createDesktopRig, type DesktopRig } from './desktopPauseRig'
import { addStdio, fakeShell, pickOf, resetShell, shell } from './runServicesRig'

const desk: DesktopRig = createDesktopRig(h)

beforeAll(async () => {
    await Promise.all([import('../unattendedRun'), import('@tauri-apps/plugin-shell'), import('../../../mcp/stdioSpawn'), import('../../../mcp/stdioSpec')])
}, 120_000)

beforeEach(() => {
    resetShell()
    vi.mocked(Command.create).mockImplementation(((command: string, args: string[], options?: { env?: Record<string, string>, processGroup?: boolean }) => fakeShell.Command.create(command, args, options)) as unknown as typeof Command.create)
    desk.beforeEach()
})

afterEach(() => {
    desk.afterEach()
})

/** The arm of the item holds (or no longer holds) the program's tick. */
function tick(on: boolean): void {
    const doc = desk.harness.file() as { arms: Record<string, { auth: { services?: unknown[] } }> }
    if (on) {
        doc.arms[ITEM_ID].auth.services = [pickOf('one')]
    } else {
        delete doc.arms[ITEM_ID].auth.services
    }
    desk.harness.put(doc)
}

/** What was already written when each program was spawned. */
let writesAtSpawn: number[]

async function startWithProgram(): Promise<void> {
    await desk.start()
    writesAtSpawn = []
    addStdio('one', 'Prog')
    shell.scripts.set('one', { spawn: () => { writesAtSpawn.push(desk.writes().length) } })
    tick(true)
}

describe('T14 a run with a program that pauses and goes on', () => {
    test('(RR) the pause kills it, the approved change starts nothing, and the part that goes on starts it again', async () => {
        await startWithProgram()

        await desk.pause()

        expect(shell.created).toHaveLength(1)
        expect(shell.created[0].killed).toBe(1)

        expect((await desk.answer('once')).status).toBe(200)
        await desk.runner.trigger()

        expect(desk.writes()).toHaveLength(1)
        expect(shell.created).toHaveLength(2)
        expect(writesAtSpawn).toEqual([0, 1])
        expect(shell.created[1].killed).toBe(1)
        expect(desk.providerRequests()).toBe(2)
    })

    test('a tick removed while it waits is judged again: the part that goes on starts nothing', async () => {
        await startWithProgram()
        await desk.pause()
        tick(false)

        expect((await desk.answer('once')).status).toBe(200)
        await desk.runner.trigger()

        expect(desk.providerRequests()).toBe(2)
        expect(shell.created).toHaveLength(1)
    })
})
