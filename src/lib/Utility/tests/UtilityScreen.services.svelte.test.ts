// @vitest-environment jsdom

/**
 * The summary of the MCP servers a scheduled reply used is shown on the Utility screen under that reply and no other. New rule:
 * the summary component does not exist at the pre-change base.
 *
 * REAL: the screen, the summary component, the conversation engine and its saved list, the page-mode store. MOCKED: the model
 * request, the desktop probe, the confirm dialog, `downloadFile`, `requestSaveNow`, `DBState` (a `$state` object).
 */
import { flushSync, mount, unmount } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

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
    requestSaveNow: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: vi.fn() }))
vi.mock('src/ts/alert', () => ({ alertConfirm: vi.fn(async () => true) }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return {
        LLMFormat: types.LLMFormat,
        getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }),
        isResolvedModelId: () => true,
    }
})

import type { Conversation, Turn } from 'src/ts/process/utility/conversations/conversationModel'
import { newConversationRecord, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import type { ExternalMember } from 'src/ts/process/utility/schedules/schedExternal'
import { newUtilityConversation, openUtilityConversation, stopUtility, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState } from 'src/ts/stores.svelte'
import UtilityScreen from '../UtilityScreen.svelte'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

const EXTERNAL: ExternalMember = { v: 1, servers: [{ name: 'Search', calls: 1, failed: 0, bytes: 100 }] }

const turn = (id: string, role: 'user' | 'assistant', content: string, external?: ExternalMember): Turn =>
    ({ id, role, content, at: 1000, ...(role === 'assistant' ? { state: 'done' } : {}), ...(external === undefined ? {} : { external }) } as Turn)

function stored(id: string): Conversation {
    return {
        id,
        record: { ...newConversationRecord({ workspaceId: null, preset: { id: 'p1', name: 'Fixer' }, firstText: 'title', at: 1 }), updatedAt: 5000 },
        turns: [
            turn('t1', 'user', 'first ask'), turn('t2', 'assistant', 'plain reply one'),
            turn('t3', 'user', 'second ask'), turn('t4', 'assistant', 'reply with servers', EXTERNAL),
            turn('t5', 'user', 'third ask'), turn('t6', 'assistant', 'plain reply two'),
        ],
    }
}

beforeEach(async () => {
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
        utilityConversations: [stored('saved-a')],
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

describe('the server summary of a scheduled reply on the screen', () => {
    test('is shown once, under the reply that carries it', async () => {
        const target = document.createElement('div')
        document.body.appendChild(target)
        mounted.push({ instance: mount(UtilityScreen, { target, props: {} }), target })
        flushSync()
        expect(await openUtilityConversation('saved-a', async () => true)).toBe('opened')
        flushSync()

        const bubbles = [...target.querySelectorAll('[data-testid="utility-turns"] [data-testid="utility-turn-text"]')]
        expect(bubbles.map((bubble) => bubble.textContent)).toEqual(['first ask', 'plain reply one', 'second ask', 'reply with servers', 'third ask', 'plain reply two'])
        expect(target.querySelectorAll('[data-testid="scheduled-reply-services"]')).toHaveLength(1)
        expect(bubbles.map((bubble) => bubble.parentElement?.querySelector('[data-testid="scheduled-reply-services"]') !== null))
            .toEqual([false, false, false, true, false, false])
        expect(bubbles[3].parentElement?.querySelector('[data-testid="scheduled-service-name"]')?.textContent).toBe('Search')
    })
})
