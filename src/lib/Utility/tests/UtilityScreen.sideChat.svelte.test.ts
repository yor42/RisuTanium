// @vitest-environment jsdom

/**
 * The Utility screen over an open side chat (#2647, MC-15487): no composer, Send, Continue, Remind or Schedule, a notice and a
 * way to the side chat's own layer; an ordinary conversation keeps the composer. R = regression reproducer (the base screen
 * continues any open conversation), C = compatibility guard.
 *
 * REAL: the screen, the conversation engine, the assistant store, the page-mode store, the layer state. MOCKED: the model
 * request, the desktop-transport probe, the confirm dialog, downloadFile, DBState and the model picker.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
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
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }) }
})
vi.mock('../../UI/ModelList.svelte', () => ({ default: (_anchor: unknown) => {} }))

import { language } from 'src/lang'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import { createAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import { clearAppDataReading } from 'src/ts/process/utility/appDataReading.svelte'
import { newUtilityConversation, setUtilityAssistant, startFreshSideChat, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { hideSideChatLayer, sideChatLayer } from '../../SideChat/sideChatLayerState.svelte'
import UtilityScreen from '../UtilityScreen.svelte'
import { takeUtilityLanding } from '../hybridEntry'
import { utilityOpen } from '../utilityGate'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(): HTMLElement {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(UtilityScreen, { target, props: {} })
    mounted.push({ instance, target })
    flushSync()
    return target
}

const byTestId = (root: ParentNode, id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const buttonWithText = (root: ParentNode, text: string) => Array.from(root.querySelectorAll('button')).find((button) => button.textContent?.trim() === text)

let assistantId = ''

beforeEach(async () => {
    h.request.mockReset()
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    resetPageStorageModeForTests()
    resetConversationWriter()
    DBState.db = {
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Voice.' }],
        utilityWorkspaces: [],
        utilityConversations: [],
        utilityAssistants: [],
        characters: [],
        customAPIFormat: 0,
        useInstructPrompt: false,
        visibleModes: ['rp', 'hybrid', 'utility'],
        hideUnusedModes: false,
    } as never
    setPageStorageMode({ kind: 'store2' })
    utilityConversation.mode = 'hybrid'
    await newUtilityConversation(async () => true)
    utilitySelection.presetId = ''
    takeUtilityLanding()
    hideSideChatLayer()
    const made = createAssistant({ presetId: 'p1' })
    if (!made.ok) {
        throw new Error('the assistant fixture was not created')
    }
    assistantId = made.id
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    takeUtilityLanding()
    clearAppDataReading()
    hideSideChatLayer()
    utilityOpen.set(false)
    utilityConversation.mode = 'utility'
    resetPageStorageModeForTests()
})

describe('T19: the screen never continues a side chat', () => {
    // First half R: the base renders the composer for any open conversation.
    test('R: an open side chat has no composer, Send, Remind or Schedule, and shows the notice with a way to the layer', async () => {
        expect(await startFreshSideChat({ k: 'general' }, assistantId, async () => true)).toBe('opened')
        const root = open()

        expect(byTestId(root, 'utility-input')).toBeNull()
        expect(buttonWithText(root, language.utility.send)).toBeUndefined()
        expect(buttonWithText(root, language.reminders.remindMe)).toBeUndefined()
        expect(buttonWithText(root, language.scheduledRuns.schedule)).toBeUndefined()
        expect(byTestId(root, 'utility-side-chat-notice')?.textContent).toContain(language.utility.sideChatElsewhere)
        expect(buttonWithText(root, language.utility.newConversation)).toBeDefined()
    })

    test('R: the "Open side chat" button shows the layer', async () => {
        await startFreshSideChat({ k: 'general' }, assistantId, async () => true)
        const root = open()
        expect(sideChatLayer.shown).toBe(false)

        buttonWithText(root, language.utility.sideChatOpen)!.click()
        flushSync()

        expect(sideChatLayer.shown).toBe(true)
    })

    test('C: an ordinary Hybrid conversation keeps the composer and shows no notice', () => {
        expect(setUtilityAssistant(assistantId)).toBe(true)
        const root = open()

        expect(byTestId(root, 'utility-input')).not.toBeNull()
        expect(buttonWithText(root, language.utility.send)).toBeDefined()
        expect(byTestId(root, 'utility-side-chat-notice')).toBeNull()
    })

    test('New leaves the side chat and brings the composer back', async () => {
        await startFreshSideChat({ k: 'general' }, assistantId, async () => true)
        const root = open()

        buttonWithText(root, language.utility.newConversation)!.click()
        await vi.waitFor(() => {
            flushSync()
            expect(byTestId(root, 'utility-input')).not.toBeNull()
        })
        expect(byTestId(root, 'utility-side-chat-notice')).toBeNull()
    })
})
