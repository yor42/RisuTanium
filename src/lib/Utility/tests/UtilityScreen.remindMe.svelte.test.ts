// @vitest-environment jsdom

/**
 * The Remind me entry of the Utility screen: enabled only for a saved conversation, opens the editor for that conversation's
 * id, toggles closed, and the editor goes away when the open conversation changes or stops being saved. (G) = guard for a new
 * rule.
 *
 * REAL: the screen, the conversation engine and its saved list, the page-mode store. MOCKED: the model request, the desktop
 * probe, the confirm dialog, `downloadFile`, `requestSaveNow`, `DBState` (a `$state` object) and the editor (a recording stub,
 * so the id it is given is observable; the editor has its own tests).
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    confirm: vi.fn(async (_message: string) => true),
    editorIds: [] as string[],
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
    default: (_anchor: unknown, props: { conversationId: string }) => { h.editorIds.push(props.conversationId) },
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

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    mounted.push({ instance: mount(UtilityScreen, { target, props: {} }), target })
    flushSync()
    return target
}

function remindButton(root: HTMLElement): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === language.reminders.remindMe)
    if (!found) {
        throw new Error('no Remind me button')
    }
    return found
}

interface Db { utilityConversations?: Conversation[] }
const db = () => DBState.db as unknown as Db

const turn = (id: string, role: 'user' | 'assistant', content: string): Turn =>
    ({ id, role, content, at: 1000, ...(role === 'assistant' ? { state: 'done' } : {}) } as Turn)

function stored(id: string): Conversation {
    return {
        id,
        record: { ...newConversationRecord({ workspaceId: null, preset: { id: 'p1', name: 'Fixer' }, firstText: `title ${id}`, at: 1 }), updatedAt: 5000 },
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
    h.editorIds.length = 0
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
        utilityConversations: [stored('saved-a'), stored('saved-b')],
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

describe('the Remind me entry', () => {
    test('(G) a conversation that is not saved leaves the entry off', () => {
        const root = open()
        expect(remindButton(root).disabled).toBe(true)
        remindButton(root).click()
        flushSync()
        expect(h.editorIds).toEqual([])
    })

    test('(G) a saved conversation turns the entry on, and it opens the editor for that conversation id', async () => {
        const root = open()
        await resume('saved-a')
        expect(remindButton(root).disabled).toBe(false)
        remindButton(root).click()
        flushSync()
        expect(h.editorIds).toEqual(['saved-a'])
        expect(remindButton(root).getAttribute('aria-pressed')).toBe('true')
    })

    test('(G) pressing the entry again closes the editor', async () => {
        const root = open()
        await resume('saved-a')
        remindButton(root).click()
        flushSync()
        remindButton(root).click()
        flushSync()
        expect(remindButton(root).getAttribute('aria-pressed')).toBe('false')
    })

    test('(G) opening another saved conversation closes the editor instead of carrying it over', async () => {
        const root = open()
        await resume('saved-a')
        remindButton(root).click()
        flushSync()
        await resume('saved-b')
        expect(remindButton(root).getAttribute('aria-pressed')).toBe('false')
        expect(h.editorIds).toEqual(['saved-a'])
    })

    test('(G) a conversation that stops being saved closes the editor and turns the entry off', async () => {
        const root = open()
        await resume('saved-a')
        remindButton(root).click()
        flushSync()
        db().utilityConversations = []
        flushSync()
        expect(remindButton(root).disabled).toBe(true)
        expect(remindButton(root).getAttribute('aria-pressed')).toBe('false')
    })
})
