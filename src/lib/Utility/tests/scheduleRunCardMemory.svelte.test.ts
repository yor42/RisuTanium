// @vitest-environment jsdom

/**
 * The card's lines about remembered notes: shown where memory is on for a run, what the Android app adds, and the warning
 * beside a ticked server. MOCKED as in scheduleRunCardPrograms.svelte.test.ts.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../../../ts/storage/database.svelte'
import type { RunFields } from '../../../ts/process/utility/schedules/runCommands'
import type { ScheduleView } from '../../../ts/process/utility/schedules/scheduleList'

const mocks = vi.hoisted(() => ({
    createRun: vi.fn(), editRun: vi.fn(), prepareRun: vi.fn(), scheduleToolHost: vi.fn(), scheduleHostKind: vi.fn(),
    fileOperationsAvailable: vi.fn(), libraryServersAvailable: vi.fn(), programListed: vi.fn(), android: { value: false },
}))
vi.mock('../../../ts/process/utility/schedules/nodeRunnerNote', () => ({
    readNodeRunnerNote: vi.fn(async () => ({ kind: 'not-node' })), lastNodeRunnerNote: () => null, lastNodeRunnerZone: () => null,
}))
vi.mock('../../../ts/alert', () => ({
    alertToast: vi.fn(), alertInput: vi.fn(async () => ''), alertError: vi.fn(), alertConfirm: vi.fn(async () => false),
    waitUnreadNotice: vi.fn(async () => {}),
}))
vi.mock(import('../../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selectedCharID: writable(-1), selIdState: { selId: -1 } } as typeof import('../../../ts/stores.svelte')
})
vi.mock('../../../ts/storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../ts/globalApi.svelte', () => ({
    fetchNative: vi.fn(), globalFetch: vi.fn(), openURL: vi.fn(), addFetchLog: vi.fn(), fetchLogRedactor: () => (_field: string, value: string) => value,
    readImage: vi.fn(), saveAsset: vi.fn(), loadAsset: vi.fn(), getFileSrc: vi.fn(), downloadFile: vi.fn(),
}))
vi.mock('../../../ts/platform', () => ({ isTauri: false, isNodeServer: true, isMobile: false }))
vi.mock('../../../ts/process/utility/schedules/pageCanNotify', () => ({ pagePostsHere: () => false, markNotificationThrew: vi.fn() }))
vi.mock('../../../ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../ts/storage/tauriByteTransport')>()), isAndroidTransport: () => mocks.android.value,
}))
vi.mock('../../../ts/process/utility/schedules/scheduleToolHost', () => ({
    scheduleToolHost: mocks.scheduleToolHost, scheduleHostKind: mocks.scheduleHostKind,
    fileOperationsAvailable: mocks.fileOperationsAvailable, libraryServersAvailable: mocks.libraryServersAvailable,
    fileOperationLimits: vi.fn(async () => ({ changes: 20, megabytes: 5 })), fileOperationFolders: vi.fn(async () => null),
    libraryPrivateAllowed: vi.fn(async () => false), pauseAvailable: vi.fn(async () => false), serverUndoLimits: vi.fn(async () => null),
}))
vi.mock('../../../ts/process/mcp/ownPrograms', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../ts/process/mcp/ownPrograms')>()), programListed: mocks.programListed,
}))
vi.mock('../../../ts/process/utility/schedules/runCommands', () => ({ createRun: mocks.createRun, editRun: mocks.editRun, prepareRun: mocks.prepareRun }))

import { language } from '../../../lang'
import { resetVaultStoreForTest } from '../../../ts/connections/keyVaultStore.svelte'
import { addHttp, pickOf } from '../../../ts/process/utility/schedules/tests/runServicesRig'
import { DBState } from '../../../ts/stores.svelte'
import ScheduleRunCard from '../ScheduleRunCard.svelte'

const text = language.scheduledRuns
const caps = { replyTokens: 1000, minutes: 5, runsPerDay: 10, tokensPerDay: 100000, maxSchedules: 3, lateMinutes: 15 }
const view = { status: 'readable', raw: {}, index: 4, envelope: {} } as unknown as ScheduleView
const fields: RunFields = { id: 'r9', conversationId: 'conv-1', presetId: 'p1', text: 'Old text', h: 7, m: 0, repeat: { kind: 'daily' }, tools: true, onException: 'deny' }
const mounted: Array<ReturnType<typeof mount>> = []

type Pick = { id: string, hash: string }

async function settle(): Promise<void> {
    for (let round = 0; round < 6; round++) {
        flushSync()
        await tick()
        await Promise.resolve()
    }
}

const byId = (root: HTMLElement, testid: string): HTMLElement | null => root.querySelector<HTMLElement>(`[data-testid="${testid}"]`)

async function open(picks?: Pick[]): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const editing = picks === undefined ? undefined : { view, fields, auth: { tools: true as const, files: false, services: picks } }
    mounted.push(mount(ScheduleRunCard, { target, props: { conversationId: 'conv-1', onclose: () => {}, ...(editing === undefined ? {} : { editing }) } }))
    await vi.waitFor(async () => {
        await settle()
        expect(byId(target, 'schedule-run-tools')).not.toBeNull()
    })
    return target
}

const prepared = (over: Record<string, unknown>) => ({ ok: true, presetName: 'Alpha', caps, assistantName: 'Ada', assistantId: 'a1', goesOn: false, usesMemory: true, ...over })

beforeEach(() => {
    vi.clearAllMocks()
    mocks.android.value = false
    mocks.prepareRun.mockResolvedValue(prepared({}))
    mocks.scheduleToolHost.mockResolvedValue(true)
    mocks.scheduleHostKind.mockResolvedValue('desktop')
    mocks.fileOperationsAvailable.mockResolvedValue(false)
    mocks.libraryServersAvailable.mockResolvedValue(true)
    mocks.programListed.mockResolvedValue(true)
    resetVaultStoreForTest()
    DBState.db = {} as unknown as Database
})

afterEach(() => {
    for (const component of mounted.splice(0)) unmount(component)
    document.body.replaceChildren()
})

describe('the memory lines of the card', () => {
    test('memory off shows none of them', async () => {
        mocks.prepareRun.mockResolvedValue(prepared({ usesMemory: false }))
        mocks.android.value = true
        addHttp('web', 'Online')
        const root = await open([pickOf('web')])
        for (const id of ['schedule-run-memory', 'schedule-run-memory-android', 'schedule-run-memory-online']) {
            expect(byId(root, id)).toBeNull()
        }
    })

    test('an assistant with memory: the note, without the Android line or the warning', async () => {
        const root = await open()
        expect(byId(root, 'schedule-run-memory')!.textContent).toBe(text.cardMemoryNote)
        expect(byId(root, 'schedule-run-memory-android')).toBeNull()
        expect(byId(root, 'schedule-run-memory-online')).toBeNull()
    })

    test('without an assistant there are no notes, and the text says messages only', async () => {
        mocks.prepareRun.mockResolvedValue(prepared({ assistantName: null, assistantId: undefined }))
        const target = document.createElement('div')
        document.body.appendChild(target)
        mounted.push(mount(ScheduleRunCard, { target, props: { conversationId: 'conv-1', onclose: () => {} } }))
        await vi.waitFor(async () => {
            await settle()
            expect(byId(target, 'schedule-run-memory')).not.toBeNull()
        })
        expect(byId(target, 'schedule-run-memory')!.textContent).toBe(text.cardMemoryNoteCasual)
    })

    test('the Android app says which notes a background run uses', async () => {
        mocks.android.value = true
        const root = await open()
        expect(byId(root, 'schedule-run-memory-android')!.textContent).toBe(text.cardMemoryNoteAndroid)
    })

    test('a ticked server adds the warning, and turning tools off removes it', async () => {
        addHttp('web', 'Online')
        const root = await open([pickOf('web')])
        await vi.waitFor(async () => {
            await settle()
            expect(byId(root, 'schedule-run-memory-online')).not.toBeNull()
        })
        const warning = byId(root, 'schedule-run-memory-online')!
        expect(warning.textContent).toBe(text.cardMemoryOnlineWarning)
        expect(warning.className).toContain('text-draculared')
        root.querySelector<HTMLInputElement>(`input[type="checkbox"][aria-label="${text.cardToolsLabel}"]`)!.click()
        await settle()
        expect(byId(root, 'schedule-run-memory-online')).toBeNull()
    })

    test('memory on with tools and nothing ticked has no warning', async () => {
        const root = await open([])
        expect(byId(root, 'schedule-run-memory')).not.toBeNull()
        expect(byId(root, 'schedule-run-memory-online')).toBeNull()
    })
})
