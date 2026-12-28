// @vitest-environment jsdom

/**
 * The card's note about a pause follows the request format of the preset Save will store. REAL: the card, the preview of
 * the run commands, the preset resolution and the format rule over a synthetic database. MOCKED: the store, the model
 * request, the save loop and the host seams.
 */
import { flushSync, mount, tick, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from '../../../ts/storage/store/contract'
import type { Database } from '../../../ts/storage/database.svelte'
import type { RunFields } from '../../../ts/process/utility/schedules/runCommands'
import type { ScheduleView } from '../../../ts/process/utility/schedules/scheduleList'
import { rig } from '../../../ts/process/utility/schedules/tests/scheduledRunRig'

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('../../../ts/process/request/request', () => ({ requestChatDataMain: rig.request, requestChatData: rig.outer }))
vi.mock(import('../../../ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selectedCharID: writable(-1), selIdState: { selId: -1 } } as typeof import('../../../ts/stores.svelte')
})
vi.mock('../../../ts/globalApi.svelte', () => ({
    fetchNative: vi.fn(), globalFetch: vi.fn(), openURL: vi.fn(), addFetchLog: vi.fn(), fetchLogRedactor: () => (_field: string, value: string) => value,
    readImage: vi.fn(), saveAsset: vi.fn(), loadAsset: vi.fn(), getFileSrc: vi.fn(), downloadFile: vi.fn(),
    afterNextSaveCommit: vi.fn(), getCommittedSaveMarkCount: vi.fn(() => 0), getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false), onSavingStopped: vi.fn(() => () => { }), requestSaveNow: vi.fn(),
}))
vi.mock('../../../ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true, isAndroidTransport: () => false,
}))
vi.mock('../../../ts/process/utility/schedules/scheduleToolHost', () => ({
    scheduleToolHost: async () => true, fileOperationsAvailable: async () => true, fileOperationLimits: async () => ({ changes: 20, megabytes: 5 }),
    libraryServersAvailable: async () => false, libraryPrivateAllowed: async () => false, pauseAvailable: async () => true,
    scheduleHostKind: async () => 'node', serverUndoLimits: async () => null,
}))

import { language } from '../../../lang'
import { LLMFormat } from '../../../ts/model/modellist'
import { buildWorld } from '../../../ts/process/utility/schedules/tests/runCommandsFixture'
import { DBState } from '../../../ts/stores.svelte'
import ScheduleRunCard from '../ScheduleRunCard.svelte'

const text = language.scheduledRuns
/** A model the Utility screen can use whose request format a run does not go on with. */
const UNTESTED_MODEL = 'gemini-3.5-flash-vertex'
const mounted: Array<ReturnType<typeof mount>> = []

async function settle(): Promise<void> {
    for (let round = 0; round < 20; round++) {
        flushSync()
        await tick()
        await new Promise((done) => setTimeout(done, 0))
    }
}

/** Opens the card on a stored run that pauses, in conversation `c3`, whose assistant's preset is the second of the database. */
async function open(): Promise<HTMLElement> {
    const view = { status: 'readable', raw: {}, index: 0, envelope: {} } as unknown as ScheduleView
    const fields: RunFields = { id: 'r9', conversationId: 'c3', presetId: 'p2', text: 'Old', h: 7, m: 0, repeat: { kind: 'daily' }, tools: true, onException: 'pause', pauseHours: 24 }
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push(mount(ScheduleRunCard, { target, props: { conversationId: 'c3', onclose: () => { }, editing: { view, fields, auth: { tools: true, files: true } } } }))
    await settle()
    return target
}

const noteOf = (root: HTMLElement): string | undefined => root.querySelector('[data-testid="schedule-run-pause-note"]')?.textContent ?? undefined

/** Changes members of the preset the conversation runs on, as its editor would. */
async function setPreset(extra: Record<string, unknown>): Promise<void> {
    Object.assign((DBState.db as unknown as { taskPresets: Record<string, unknown>[] }).taskPresets[1], extra)
    await settle()
}

beforeEach(() => {
    buildWorld()
    Object.assign(DBState.db as unknown as Record<string, unknown>, {
        connections: [{ id: 'c-pin', name: 'Pinned', provider: 'reverse_proxy', key: '', url: 'https://pinned.example/v1' }],
    })
})

afterEach(() => {
    for (const component of mounted.splice(0)) {
        unmount(component)
    }
    document.body.replaceChildren()
})

describe('T31 the card note of a run that pauses', () => {
    test('a model whose format goes on: it says the run continues and replies', async () => {
        const root = await open()

        expect(noteOf(root)).toBe(text.cardPauseNote)
    })

    test('a model whose format does not: it says why there will be no reply, and follows another pick', async () => {
        await setPreset({ model: UNTESTED_MODEL })
        const root = await open()

        expect(noteOf(root)).toBe(text.cardPauseNoteNoReply)

        await setPreset({ model: 'gpt4o' })
        expect(noteOf(root)).toBe(text.cardPauseNote)

        await setPreset({ model: UNTESTED_MODEL })
        expect(noteOf(root)).toBe(text.cardPauseNoteNoReply)
    })

    test('a preset with its own connection is judged by the format of that connection, not the global one', async () => {
        Object.assign(DBState.db as unknown as Record<string, unknown>, { customAPIFormat: LLMFormat.VertexAIGemini })
        await setPreset({ model: 'reverse_proxy' })
        const root = await open()

        expect(noteOf(root)).toBe(text.cardPauseNoteNoReply)

        await setPreset({ connectionId: 'c-pin', proxyRequestModel: 'pin', proxyFormat: LLMFormat.Anthropic })
        expect(noteOf(root)).toBe(text.cardPauseNote)
    })
})
