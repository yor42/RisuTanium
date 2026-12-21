// @vitest-environment jsdom

/**
 * The reading binding on the Utility screen: it lives as long as the screen, the chip follows the assistant's Read app data switch
 * (the binding is kept while it is off), a binding whose card is gone is cleared whether or not the chip shows, and the chip
 * clears it. R = regression reproducer, C = compatibility guard.
 *
 * REAL: the screen, the chip, the conversation engine, the assistant store, the reading binding, the page-mode store.
 * MOCKED: the model request, the desktop-transport probe, the confirm dialog, downloadFile, DBState and the model picker.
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
import { createAssistant, setAssistantReadsAppData } from 'src/ts/process/utility/assistants/assistantStore'
import { bindAppDataReading, clearAppDataReading, readingChaId } from 'src/ts/process/utility/appDataReading.svelte'
import { newUtilityConversation, setUtilityAssistant, utilityConversation, utilitySelection } from 'src/ts/process/utility/utilityConversation.svelte'
import { makeCharacter } from 'src/ts/process/mcp/appdata/tests/fixtures'
import { DBState } from 'src/ts/stores.svelte'
import UtilityScreen from '../UtilityScreen.svelte'
import { takeUtilityLanding } from '../hybridEntry'
import { utilityOpen } from '../utilityGate'

const mounted: Array<{ instance: object, target: HTMLElement }> = []

function open(): { root: HTMLElement, close: () => Promise<void> } {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const instance = mount(UtilityScreen, { target, props: {} })
    const entry = { instance, target }
    mounted.push(entry)
    flushSync()
    return {
        root: target,
        close: async () => {
            mounted.splice(mounted.indexOf(entry), 1)
            await unmount(instance as never)
            target.remove()
        },
    }
}

const chip = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="utility-reading-chip"]')
const characters = () => DBState.db.characters as unknown as Array<ReturnType<typeof makeCharacter>>

let assistantId = ''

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
        utilityAssistants: [],
        characters: [makeCharacter({ name: 'Alice' })],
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
    const made = createAssistant({ presetId: 'p1' })
    if (!made.ok) {
        throw new Error('the assistant fixture was not created')
    }
    assistantId = made.id
    expect(setUtilityAssistant(assistantId)).toBe(true)
})

afterEach(async () => {
    for (const { instance, target } of mounted.splice(0)) {
        await unmount(instance as never).catch(() => {})
        target.remove()
    }
    takeUtilityLanding()
    clearAppDataReading()
    utilityOpen.set(false)
    utilityConversation.mode = 'utility'
    resetPageStorageModeForTests()
})

describe('the reading binding on the Utility screen', () => {
    test('C T-UI2: leaving the screen drops the binding; the chip shows while the assistant reads app data', async () => {
        expect(setAssistantReadsAppData(assistantId, true).ok).toBe(true)
        bindAppDataReading(characters()[0].chaId)
        const screen = open()
        expect(chip(screen.root)?.textContent).toContain('Alice')
        expect(readingChaId()).toBe(characters()[0].chaId)

        await screen.close()

        expect(readingChaId()).toBeNull()
    })

    test('C: the chip hides while the assistant has Read app data off, the binding is kept, and it returns when switched on', () => {
        expect(setAssistantReadsAppData(assistantId, false).ok).toBe(true)
        bindAppDataReading(characters()[0].chaId)
        const screen = open()
        expect(chip(screen.root)).toBeNull()
        expect(readingChaId()).toBe(characters()[0].chaId)

        expect(setAssistantReadsAppData(assistantId, true).ok).toBe(true)
        flushSync()

        expect(chip(screen.root)?.textContent).toContain('Alice')
    })

    test('R T-BIND9: a binding whose card is trashed is cleared even with the chip hidden, and a restore plus switching Read app data on shows no chip and no target', () => {
        expect(setAssistantReadsAppData(assistantId, false).ok).toBe(true)
        bindAppDataReading(characters()[0].chaId)
        const screen = open()

        characters()[0].trashTime = 1
        flushSync()
        expect(readingChaId()).toBeNull()

        characters()[0].trashTime = 0
        expect(setAssistantReadsAppData(assistantId, true).ok).toBe(true)
        flushSync()

        expect(chip(screen.root)).toBeNull()
        expect(readingChaId()).toBeNull()
    })

    test('C T-UI1: clearing from the chip removes the binding and the chip', () => {
        expect(setAssistantReadsAppData(assistantId, true).ok).toBe(true)
        bindAppDataReading(characters()[0].chaId)
        const screen = open()

        screen.root.querySelector<HTMLButtonElement>('[data-testid="utility-reading-chip-clear"]')!.click()
        flushSync()

        expect(readingChaId()).toBeNull()
        expect(chip(screen.root)).toBeNull()
    })
})