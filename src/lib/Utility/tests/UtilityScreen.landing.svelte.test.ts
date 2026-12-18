// @vitest-environment jsdom

/**
 * The one-shot landing the Utility screen takes when it mounts (#1581 S5): 'history' opens the history panel,
 * nothing lands nowhere, and a landing is used by one mount only. The screen never carries a preset editor (the manager owns\n * editing): a create-preset entry opens the manager and leaves the screen and the conversation alone.
 * N = new-API specification (the landing does not exist on the base), G = compatibility guard.
 *
 * REAL: the screen, History, the manager's open flag, the conversation engine, the entry's landing store, the page-mode store.
 * MOCKED: the model request, the desktop-transport probe, the confirm dialog, `downloadFile`, `DBState` and the model picker.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    desktop: true,
    request: vi.fn(),
    confirm: vi.fn(async (_message: string) => true),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/globalApi.svelte'), async (importOriginal) => ({ ...(await importOriginal()), downloadFile: vi.fn() }) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => h.desktop,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }) }
})
vi.mock('../../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))

import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { newUtilityConversation, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { DBState } from 'src/ts/stores.svelte'
import UtilityScreen from '../UtilityScreen.svelte'
import { managerOpen, closeManager } from 'src/ts/manager/managerOpen'
import { utilityOpen } from '../utilityGate'
import { get } from 'svelte/store'
import { openPersonaPresetEditor, openUtilityHistory, openUtilityScreen, takeUtilityLanding } from '../hybridEntry'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(UtilityScreen, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    return target
}

const byId = (root: HTMLElement, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const presetCount = () => (DBState.db.taskPresets ?? []).length

beforeEach(async () => {
    h.desktop = true
    h.request.mockReset()
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    resetPageStorageModeForTests()
    resetConversationWriter()
    DBState.db = {
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Voice.' }],
        utilityWorkspaces: [],
        utilityConversations: [],
        customAPIFormat: 0,
        useInstructPrompt: false,
        visibleModes: ['rp', 'hybrid', 'utility'],
        hideUnusedModes: false,
    } as never
    setPageStorageMode({ kind: 'store2' })
    utilityConversation.mode = 'utility'
    await newUtilityConversation(async () => true)
    utilitySelection.presetId = ''
    takeUtilityLanding()
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    takeUtilityLanding()
    closeManager()
    utilityOpen.set(false)
    utilityConversation.mode = 'utility'
    resetPageStorageModeForTests()
})

describe('the screen landing', () => {
    test('G: with no landing the history panel and the editor are closed', () => {
        const root = open()

        expect(byId(root, 'conversation-history')).toBeNull()
        expect(byId(root, 'task-preset-editor')).toBeNull()
    })

    test("N: a 'history' landing opens the history panel at mount and leaves the editor closed", () => {
        openUtilityHistory()

        const root = open()

        expect(byId(root, 'conversation-history')).not.toBeNull()
        expect(byId(root, 'task-preset-editor')).toBeNull()
        expect(presetCount()).toBe(1)
    })

    test('T1.3 (R): create-preset opens the manager; no landing is left and no editor is on the screen', async () => {
        expect(await openPersonaPresetEditor()).toBe(true)

        expect(get(managerOpen)).toBe(true)
        expect(get(utilityOpen)).toBe(false)
        expect(takeUtilityLanding()).toBeNull()
        const root = open()

        expect(byId(root, 'task-preset-editor')).toBeNull()
        expect(byId(root, 'conversation-history')).toBeNull()
        expect(presetCount()).toBe(1)
    })

    test('N: the landing is taken once: a second mount lands nowhere', () => {
        openUtilityHistory()
        const first = open()
        expect(byId(first, 'conversation-history')).not.toBeNull()

        const second = open()

        expect(byId(second, 'conversation-history')).toBeNull()
        expect(byId(second, 'task-preset-editor')).toBeNull()
    })

    test('N: a landing left untaken does not reach a mount that follows a plain open', () => {
        openUtilityHistory()
        openUtilityScreen()

        const root = open()

        expect(byId(root, 'conversation-history')).toBeNull()
        expect(byId(root, 'task-preset-editor')).toBeNull()
    })
})
