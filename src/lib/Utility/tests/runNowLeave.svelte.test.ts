// @vitest-environment jsdom

/**
 * #2513: Run now while a reply is live in another conversation. (G) = guard: the leave question already existed (MC-14224 is
 * silent on it; MC-14220 gates the send), so these pass before and after this change; a scratch mutant of the engine's discard
 * predicate (`runId !== null` -> false) is what fails them.
 *
 * REAL: the conversation engine, the run registry, the saved-conversation store and `runNowAction` with its default open and
 * leave question. MOCKED: the model request (held, so a reply stays live), the confirm dialog, `DBState` and the engine's
 * transport probes, as in UtilityScreen.conversations.svelte.test.ts. `runNow` is a pass-through that sends the closure's result;
 * the ledger and claim port are not exercised here.
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    confirm: vi.fn(async (_message: string) => true),
    saveNow: vi.fn(),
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

import { language } from 'src/lang'
import type { Conversation, Turn } from 'src/ts/process/utility/conversations/conversationModel'
import { newConversationRecord, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { capResult, type ToolLoopState } from 'src/ts/process/request/toolLoop'
import { openUtilityConversation, newUtilityConversation, stopUtility, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import { formatWhen } from '../ConversationHistory.svelte'
import UtilityScreen from '../UtilityScreen.svelte'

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

function buttonWithText(root: HTMLElement, text: string): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === text)
    if (!found) {
        throw new Error(`no button "${text}"`)
    }
    return found
}

function type(root: HTMLElement, text: string) {
    const input = byId<HTMLTextAreaElement>(root, 'utility-input')
    input.value = text
    input.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
}

function send(root: HTMLElement, text: string) {
    type(root, text)
    buttonWithText(root, language.utility.send).click()
    flushSync()
}

interface Db { utilityConversations?: Conversation[], utilityHistoryLimits?: Record<string, number> }
const db = () => DBState.db as unknown as Db

const turn = (id: string, role: 'user' | 'assistant', content: string, extra: Partial<Turn> = {}): Turn =>
    ({ id, role, content, at: 1000, ...(role === 'assistant' ? { state: 'done' } : {}), ...extra })

function stored(id: string, turns: Turn[], updatedAt: number, record: Record<string, unknown> = {}): Conversation {
    return {
        id,
        record: { ...newConversationRecord({ workspaceId: null, preset: { id: 'p1', name: 'Fixer' }, firstText: `title ${id}`, at: 1 }), updatedAt, ...record },
        turns,
    }
}

function seedSaved(...list: Conversation[]) {
    db().utilityConversations = list
}

async function resume(id: string) {
    expect(await openUtilityConversation(id, async () => true)).toBe('opened')
    flushSync()
}

/** The send has finished: it is past its checks, no run is live and the last turn is no longer streaming. */
async function idle() {
    await vi.waitFor(() => {
        expect(utilityConversation.preparing).toBe(false)
        expect(utilityConversation.runId).toBeNull()
        expect(utilityConversation.turns.length).toBeGreaterThanOrEqual(2)
        expect(utilityConversation.turns[utilityConversation.turns.length - 1].state).not.toBe('streaming')
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    flushSync()
}

function heldRequest(): { release: (result: unknown) => void } {
    const held = { release: (_result: unknown) => {} }
    h.request.mockImplementation(() => new Promise((resolve) => { held.release = resolve }))
    return held
}

beforeEach(async () => {
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    h.saveNow.mockReset()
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
    } as never
    setPageStorageMode({ kind: 'store2' })
    await newUtilityConversation(async () => true)
    utilitySelection.presetId = 'p1'
})

afterEach(async () => {
    stopUtility()
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    resetPageStorageModeForTests()
})



const ENTRY = {
    view: { status: 'readable', raw: { id: 'r1' }, index: 1, envelope: { id: 'r1', paused: false } },
    fields: { id: 'r1', conversationId: 'cy', presetId: 'p1', text: 'say hi', h: 9, m: 30, repeat: { kind: 'daily' } },
    title: 'Y', conversationGone: false, presetName: 'Fixer', group: 'active', nextAt: null,
    last: { slot: 's1', slotAt: 1000, state: 'missed', at: 5, owner: null },
} as never

async function tapRunNow(answers: boolean[]) {
    const { runNowAction } = await import('src/ts/process/utility/schedules/runNowAction')
    h.confirm.mockReset()
    for (const answer of answers) {
        h.confirm.mockResolvedValueOnce(answer)
    }
    h.confirm.mockResolvedValue(false)
    return await runNowAction(ENTRY, {
        runNow: async (_target, send) => ({ ok: false, sent: false, reason: 'not-sent', send: await send() }),
    })
}

async function seedTwoAndOpenX() {
    seedSaved(
        stored('cx', [turn('t1', 'user', 'q'), turn('t2', 'assistant', 'a')], 9000),
        stored('cy', [turn('t3', 'user', 'q'), turn('t4', 'assistant', 'a')], 5000),
    )
    await resume('cx')
}

describe('Run now with a reply live in another conversation (#2346 D3)', () => {
    test('(G) the leave question is asked, and No keeps the live reply and sends nothing', async () => {
        await seedTwoAndOpenX()
        heldRequest()
        const root = open()
        send(root, 'go')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalledTimes(1))
        const outcome = await tapRunNow([true, false])
        expect(outcome).toEqual({ kind: 'none' })
        expect(h.confirm.mock.calls.map((call) => call[0])).toEqual([
            language.scheduledRuns.runNowConfirm('Y', 'Fixer'),
            language.utility.history.leaveConfirm,
        ])
        expect(utilityConversation.conversationId).toBe('cx')
        expect(utilityConversation.runId).not.toBeNull()
        expect(h.request).toHaveBeenCalledTimes(1)
    })

    test('(G) once the reply has ended there is nothing to leave: no leave question, the run opens and sends', async () => {
        await seedTwoAndOpenX()
        const root = open()
        send(root, 'go')
        await idle()
        await tapRunNow([true])
        expect(h.confirm.mock.calls.map((call) => call[0])).toEqual([language.scheduledRuns.runNowConfirm('Y', 'Fixer')])
        expect(utilityConversation.conversationId).toBe('cy')
        expect(h.request).toHaveBeenCalledTimes(2)
    })
})
