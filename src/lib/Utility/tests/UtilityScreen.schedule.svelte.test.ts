// @vitest-environment jsdom

/**
 * The Schedule entry of the Utility screen: present only where scheduled runs are supported, enabled only for a saved
 * conversation, opens the run card for that conversation's id, toggles closed, and the card goes away when the open
 * conversation changes. (G) = guard for a new rule.
 *
 * REAL: the screen, the conversation engine and its saved list, the page-mode store. MOCKED: the model request, the desktop
 * probe, the confirm dialog, `downloadFile`, `requestSaveNow`, `DBState` (a `$state` object), `runsSupported` (a switch) and the
 * run card (a recording stub, so the id it is given is observable; the card has its own tests).
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    confirm: vi.fn(async (_message: string) => true),
    cardIds: [] as string[],
    supported: true,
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
vi.mock('../ReminderEditor.svelte', () => ({
    default: (_anchor: unknown) => {},
}))
vi.mock('../ScheduleRunCard.svelte', () => ({
    default: (_anchor: unknown, props: { conversationId: string }) => { h.cardIds.push(props.conversationId) },
}))
vi.mock('src/ts/process/utility/schedules/runCommands', () => ({
    runsSupported: async () => h.supported,
}))
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({
    ...(await importOriginal()),
    getVersionString: vi.fn(() => 'test-version'),
    openURL: vi.fn(),
    downloadFile: vi.fn(),
    requestSaveNow: vi.fn(),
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
import { newUtilityConversation, openUtilityConversation, stopUtility, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import UtilityScreen from '../UtilityScreen.svelte'
import { landCall, landedRunItem } from './fixtures/pausedLanding'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

async function open(): Promise<HTMLElement> {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(UtilityScreen, { target, props: {} }), target })
    flushSync()
    // The support probe answers asynchronously.
    await Promise.resolve()
    await Promise.resolve()
    flushSync()
    return target
}

function scheduleButton(root: HTMLElement): HTMLButtonElement | undefined {
    return Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === language.scheduledRuns.schedule)
}

function need(root: HTMLElement): HTMLButtonElement {
    const found = scheduleButton(root)
    if (!found) {
        throw new Error('no Schedule button')
    }
    return found
}

const turn = (id: string, role: 'user' | 'assistant', content: string): Turn =>
    ({ id, role, content, at: 1000, ...(role === 'assistant' ? { state: 'done' } : {}) } as Turn)

function stored(id: string, mode?: string): Conversation {
    return {
        id,
        record: { ...newConversationRecord({ mode, workspaceId: null, preset: { id: 'p1', name: 'Fixer' }, firstText: `title ${id}`, at: 1 }), updatedAt: 5000 },
        turns: [turn('t1', 'user', 'hi'), turn('t2', 'assistant', 'hello')],
    }
}

async function resume(id: string): Promise<void> {
    expect(await openUtilityConversation(id, async () => true)).toBe('opened')
    flushSync()
}

beforeEach(async () => {
    h.request.mockReset()
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    h.cardIds.length = 0
    h.supported = true
    resetConversationWriter()
    resetPageStorageModeForTests()
    DBState.db = {
        hideRealm: true,
        realmDirectOpen: false,
        hideAllImages: false,
        customAPIFormat: 0,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [],
        utilityConversations: [stored('saved-a'), stored('saved-b'), stored('saved-hybrid', 'hybrid')],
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

describe('the reply of a run that stopped to ask', () => {
    test('shows the file and what became of the change, and no empty text block', async () => {
        const db = DBState.db as unknown as { utilitySchedules: unknown[] }
        db.utilitySchedules = [landedRunItem('saved-a')]
        await landCall({ conversationId: 'saved-a', attempt: 6, path: 'note.txt', outcome: 'ran' })
        const root = await open()
        await resume('saved-a')

        expect(root.textContent).toContain('note.txt')
        expect(root.textContent).toContain(language.scheduledRuns.pauseStepRan)
        // 'hi', 'hello' and the scheduled message; the landed reply has no text block.
        expect(Array.from(root.querySelectorAll('[data-testid="utility-turn-text"]')).map((block) => block.textContent)).toEqual(['hi', 'hello', 'ping'])
    })
})

describe('the Schedule entry', () => {
    test('T-U1 a saved conversation on a supported page opens the run card for its id and shows the entry pressed', async () => {
        const root = await open()
        await resume('saved-a')
        expect(need(root).disabled).toBe(false)
        need(root).click()
        flushSync()
        expect(h.cardIds).toEqual(['saved-a'])
        expect(need(root).getAttribute('aria-pressed')).toBe('true')
    })

    test('T-U1 (MC-13678) a saved Hybrid-mode conversation shows the enabled entry and opens the card for its id', async () => {
        const root = await open()
        await resume('saved-hybrid')
        expect(need(root).disabled).toBe(false)
        need(root).click()
        flushSync()
        expect(h.cardIds).toEqual(['saved-hybrid'])
    })

    test('T-U1 a page without the arm store has no Schedule entry at all', async () => {
        h.supported = false
        const root = await open()
        await resume('saved-a')
        expect(scheduleButton(root)).toBeUndefined()
        expect(h.cardIds).toEqual([])
    })

    test('T-U1 a conversation that is not saved leaves the entry disabled and opens nothing', async () => {
        const root = await open()
        expect(need(root).disabled).toBe(true)
        need(root).click()
        flushSync()
        expect(h.cardIds).toEqual([])
    })

    test('(G) pressing the entry again closes the card, and opening another saved conversation closes it too', async () => {
        const root = await open()
        await resume('saved-a')
        need(root).click()
        flushSync()
        need(root).click()
        flushSync()
        expect(need(root).getAttribute('aria-pressed')).toBe('false')
        need(root).click()
        flushSync()
        await resume('saved-b')
        expect(need(root).getAttribute('aria-pressed')).toBe('false')
    })
})
