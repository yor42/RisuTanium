// @vitest-environment jsdom

/**
 * #2553: the open conversation shows a "Scheduled reply being written" line with Stop while the host is writing a scheduled run
 * into it. T7 (reproducer for the missing line: on a screen without it the text is not found), T8, T9 and T10 (guards).
 *
 * REAL: the conversation engine, the run registry, the native run watcher and the screen. MOCKED: the host's `liveRuns` answer and
 * the probe (open), `stopRun`, the model request (held, so an own send stays live), and the screen fixture's stores and dialogs as
 * in runNowLeave.svelte.test.ts.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    confirm: vi.fn(async (_message: string) => true),
    saveNow: vi.fn(),
    liveRuns: vi.fn(),
    stopRun: vi.fn(),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({
        db: { hideRealm: true, realmDirectOpen: false, hideAllImages: false } as unknown as Database,
    })
    return {
        DBState: state,
        selIdState: { selId: -1 },
        OpenRealmStore: writable(false),
        RealmInitialOpenChar: writable(null),
        alertStore: writable({ type: 'none', msg: '' }),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/characterCards'), () => ({
    hubURL: 'https://hub.test',
    getRisuHub: vi.fn(async () => ({ ok: true, cards: [], additionalHTML: '' })),
}) as unknown as typeof import('src/ts/characterCards'))
vi.mock('../../UI/Realm/RealmMain.svelte', () => ({
    default: (_target: unknown) => ({ destroy: () => {} }),
}))
vi.mock('../../UI/ModelList.svelte', () => ({
    default: (_anchor: unknown) => {},
}))
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({
    ...(await importOriginal()),
    getVersionString: vi.fn(() => 'test-version'),
    openURL: vi.fn(),
    downloadFile: vi.fn(),
    requestSaveNow: h.saveNow,
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return {
        LLMFormat: types.LLMFormat,
        getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }),
        isResolvedModelId: () => true,
    }
})
vi.mock('src/ts/android/schedHost', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/android/schedHost')>()),
    peekNativeSyncState: () => 'open',
    schedLiveRuns: () => h.liveRuns(),
}))
vi.mock('src/ts/process/utility/schedules/runCommands', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/process/utility/schedules/runCommands')>()),
    stopRun: (id: string) => h.stopRun(id),
}))

import { language } from 'src/lang'
import type { Conversation, Turn } from 'src/ts/process/utility/conversations/conversationModel'
import { newConversationRecord, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { failureText } from 'src/ts/process/utility/schedules/runCopy'
import { resetNativeRunWatchForTests, startNativeRunWatch } from 'src/ts/process/utility/schedules/scheduleNativeRunWatch.svelte'
import { openUtilityConversation, newUtilityConversation, stopUtility, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import UtilityScreen from '../UtilityScreen.svelte'

const LINE = 'Scheduled reply being written'
const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(UtilityScreen, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    return target
}

function byId<T extends HTMLElement>(root: HTMLElement, testId: string): T {
    const found = root.querySelector<T>(`[data-testid="${testId}"]`)
    if (!found) {
        throw new Error(`no element ${testId}`)
    }
    return found
}

function has(root: HTMLElement, testId: string): boolean {
    return root.querySelector(`[data-testid="${testId}"]`) !== null
}

function lineStop(root: HTMLElement): HTMLButtonElement {
    const found = byId(root, 'utility-scheduled-writing').parentElement?.querySelector('button')
    if (!found) {
        throw new Error('no line Stop')
    }
    return found
}

function stopButtons(root: HTMLElement): HTMLButtonElement[] {
    return Array.from(root.querySelectorAll('button')).filter((button) => button.textContent?.trim() === language.utility.stop)
}

interface Db { utilityConversations?: Conversation[], utilitySchedules?: unknown[] }
const db = () => DBState.db as unknown as Db

const turn = (id: string, role: 'user' | 'assistant', content: string): Turn =>
    ({ id, role, content, at: 1000, ...(role === 'assistant' ? { state: 'done' } : {}) })

function stored(id: string, updatedAt: number): Conversation {
    return {
        id,
        record: { ...newConversationRecord({ workspaceId: null, preset: { id: 'p1', name: 'Fixer' }, firstText: `title ${id}`, at: 1 }), updatedAt },
        turns: [turn(`${id}-1`, 'user', 'q'), turn(`${id}-2`, 'assistant', 'a')],
    }
}

/** A run item as the app stores it: writes into `conversationId`. */
const runItem = (id: string, conversationId: string) => ({
    v: 1, id, action: 'run', target: { kind: 'utility', conversationId },
    trigger: { kind: 'wall', time: { h: 9, m: 30 }, repeat: { kind: 'daily' } }, run: { presetId: 'p1' }, text: 'say hi', createdAt: 1, updatedAt: 1,
})

async function resume(id: string) {
    expect(await openUtilityConversation(id, async () => true)).toBe('opened')
    flushSync()
}

async function openCx(live: string[], target = 'cx'): Promise<HTMLElement> {
    db().utilityConversations = [stored('cx', 9000), stored('cy', 5000)]
    db().utilitySchedules = [runItem('s1', target)]
    h.liveRuns.mockResolvedValue({ kind: 'ok', value: live })
    await resume('cx')
    startNativeRunWatch()
    return open()
}

beforeEach(async () => {
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    h.saveNow.mockReset()
    h.liveRuns.mockReset()
    h.stopRun.mockReset()
    h.stopRun.mockResolvedValue({ ok: true })
    resetNativeRunWatchForTests()
    resetConversationWriter()
    resetPageStorageModeForTests()
    DBState.db = {
        hideRealm: true,
        realmDirectOpen: false,
        hideAllImages: false,
        customAPIFormat: 0,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [] }],
        utilityConversations: [],
        utilitySchedules: [],
    } as never
    setPageStorageMode({ kind: 'store2' })
    await newUtilityConversation(async () => true)
    utilitySelection.presetId = 'p1'
})

afterEach(async () => {
    stopUtility()
    resetNativeRunWatchForTests()
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    resetPageStorageModeForTests()
})

describe('the open conversation follows a native scheduled run (#2553)', () => {
    test('T7 a run the host is writing into the shown conversation shows the line with Stop', async () => {
        const root = await openCx(['s1'])
        await vi.waitFor(() => {
            flushSync()
            expect(has(root, 'utility-scheduled-writing')).toBe(true)
        })
        expect(byId(root, 'utility-scheduled-writing').textContent).toBe(LINE)
        expect(lineStop(root).textContent?.trim()).toBe('Stop')
        expect(lineStop(root).disabled).toBe(false)
    })

    test('T8 (G) a run writing into another conversation shows no line', async () => {
        const root = await openCx(['s1'], 'cy')
        await vi.waitFor(() => expect(h.liveRuns).toHaveBeenCalled())
        await new Promise((resolve) => setTimeout(resolve, 0))
        flushSync()
        expect(has(root, 'utility-scheduled-writing')).toBe(false)
        expect(root.textContent).not.toContain(LINE)
    })

    test('T9 (G) Stop calls stopRun once with the id and is disabled meanwhile; a refusal shows the notice and frees the button', async () => {
        const root = await openCx(['s1'])
        await vi.waitFor(() => {
            flushSync()
            expect(has(root, 'utility-scheduled-writing')).toBe(true)
        })
        let answer: (value: unknown) => void = () => {}
        h.stopRun.mockImplementation(() => new Promise((resolve) => { answer = resolve }))

        lineStop(root).click()
        flushSync()
        expect(h.stopRun.mock.calls).toEqual([['s1']])
        expect(lineStop(root).disabled).toBe(true)
        lineStop(root).click()
        flushSync()
        expect(h.stopRun).toHaveBeenCalledTimes(1)

        answer({ ok: false, reason: 'native-refused' })
        await vi.waitFor(() => {
            flushSync()
            expect(root.textContent).toContain(failureText({ reason: 'native-refused' }))
        })
        expect(lineStop(root).disabled).toBe(false)
    })

    test('T10 (G) during the own send both Stops render and the line stays', async () => {
        const root = await openCx(['s1'])
        h.request.mockImplementation(() => new Promise(() => {}))
        const input = byId<HTMLTextAreaElement>(root, 'utility-input')
        input.value = 'go'
        input.dispatchEvent(new Event('input', { bubbles: true }))
        flushSync()
        Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === language.utility.send)?.click()
        flushSync()
        await vi.waitFor(() => {
            flushSync()
            expect(utilityConversation.runId).not.toBeNull()
            expect(has(root, 'utility-scheduled-writing')).toBe(true)
        })
        expect(stopButtons(root)).toHaveLength(2)
    })
})
