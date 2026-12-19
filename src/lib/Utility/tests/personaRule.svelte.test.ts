// @vitest-environment jsdom

/**
 * M3, the one persona rule: a Hybrid start from an assistant needs a persona on the assistant's preset (`canStartHybrid`).
 * T3.10 (regression reproducer): `homeStartTargetExists('hybrid', { assistantId })` is false for a persona-less preset; the
 * base accepted any assistant whose preset existed.
 * T3.11 (regression reproducer): `planStartupResume(productionStartupResumeDeps())` with the preference on and a persona-less
 * default is null, with and without a saved eligible chat; the base returned `fresh` or `open`.
 * T3.12 (regression reproducer): `enterQuickChatConversation` with a persona-less default leaves the chat unbound; the base
 * bound it. T4.12-style guard: a default whose preset has a persona still binds.
 *
 * REAL: the assistant store, the conversation engine and writer, the Home entries, the plan and its production deps.
 * MOCKED: the model request, the desktop-transport probe, the confirm dialog and `DBState`.
 */
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    confirm: vi.fn(async (_message: string) => true),
    saveNow: vi.fn(),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }), isResolvedModelId: () => true }
})

import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { canStartHybrid } from 'src/ts/process/utility/assistants/hybridPersona'
import { clearAssistantDeleting, markAssistantDeleting } from 'src/ts/process/utility/assistants/assistantModel'
import { createAssistant, setAssistantPersona, setDefaultAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import { resetConversationWriter, setConversationHooks } from 'src/ts/process/utility/conversations/conversationStore'
import {
    newUtilityConversation, sendUtility, setUtilityAssistant, setUtilityMode, utilityConversation, utilitySelection,
} from 'src/ts/process/utility/utilityConversation.svelte'
import { DBState } from 'src/ts/stores.svelte'
import type { HomeIdleDeps } from 'src/ts/lastCharacterRestore'
import { enterQuickChatConversation, takeUtilityLanding } from '../hybridEntry'
import { planStartupResume, productionStartupResumeDeps, type StartupResumeDeps } from '../startupResume'
import { utilityOpen } from '../utilityGate'
import { homeStartTargetExists } from '../workspacePick'

const WITH_PERSONA = { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Voice.' }
const NO_PERSONA = { id: 'p2', name: 'Plain', instructions: 'Plain.', model: 'gpt4o' }
const BLANK_PERSONA = { id: 'p3', name: 'Blank', instructions: 'Blank.', model: 'gpt4o', persona: '   ' }

function idleHome(): HomeIdleDeps {
    return {
        didFirstSetup: () => true,
        botSettingAtStart: () => false,
        botMakerMode: writable(false),
        selectedCharID: writable(-1),
        settingsOpen: writable(false),
        studioOpen: writable(false),
        customGuiMenu: writable(false),
        playground: writable(0),
        utilityOpen,
        realmStore: writable(false),
        charGrid: writable(false),
        library: { isOpen: () => false, watch: () => writable(false) },
        restoreInProgress: () => false,
        busyKinds: () => [],
        alertType: () => 'none',
        taskShown: () => false,
        bootNoticeShowing: () => false,
        realmLinkInUrl: () => false,
    }
}

/** The production seam over the real engine and stores, with only the app-shell reads replaced. */
function deps(): StartupResumeDeps {
    return { ...productionStartupResumeDeps(), preference: () => true, home: idleHome(), hybridVisible: () => true }
}

function makeAssistant(presetId: string): string {
    const made = createAssistant({ presetId })
    expect(made.ok).toBe(true)
    return (made as { id: string }).id
}

beforeEach(async () => {
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    resetPageStorageModeForTests()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: h.saveNow, fetchLogRedactor: () => (_field, text) => text })
    DBState.db = { customAPIFormat: 0, useInstructPrompt: false, taskPresets: [{ ...WITH_PERSONA }, { ...NO_PERSONA }, { ...BLANK_PERSONA }], utilityWorkspaces: [] } as never
    setPageStorageMode({ kind: 'store2' })
    utilityConversation.preparing = false
    await newUtilityConversation(async () => true)
    utilityConversation.mode = 'utility'
    utilityConversation.assistantId = null
    utilitySelection.presetId = ''
    utilityOpen.set(false)
    takeUtilityLanding()
})

afterEach(() => {
    setConversationHooks(null)
    resetConversationWriter()
    utilityConversation.mode = 'utility'
    utilityConversation.preparing = false
    utilityOpen.set(false)
    takeUtilityLanding()
    resetPageStorageModeForTests()
})

describe('canStartHybrid', () => {
    test('true only for an assistant that accepts work on an existing preset with a persona', () => {
        const withPersona = makeAssistant('p1')
        const plain = makeAssistant('p2')
        const blank = makeAssistant('p3')
        const dangling = makeAssistant('p1')
        ;(DBState.db.utilityAssistants as Array<{ id: string, presetId: string }>).find((record) => record.id === dangling)!.presetId = 'gone'

        expect(canStartHybrid(withPersona)).toBe(true)
        expect(canStartHybrid(plain)).toBe(false)
        expect(canStartHybrid(blank)).toBe(false)
        expect(canStartHybrid(dangling)).toBe(false)
        expect(canStartHybrid('absent')).toBe(false)

        markAssistantDeleting(withPersona)
        expect(canStartHybrid(withPersona)).toBe(false)
        clearAssistantDeleting(withPersona)
    })
})

describe('T3.10: the Home start of an assistant', () => {
    test('a persona-less preset refuses the Hybrid target; a persona preset accepts it', () => {
        const plain = makeAssistant('p2')
        const voiced = makeAssistant('p1')

        expect(homeStartTargetExists('hybrid', { assistantId: plain })).toBe(false)
        expect(homeStartTargetExists('hybrid', { assistantId: voiced })).toBe(true)
        expect(setAssistantPersona(plain, 'ASSISTANT-VOICE').ok).toBe(true)
        expect(homeStartTargetExists('hybrid', { assistantId: plain })).toBe(true)
        expect(setAssistantPersona(plain, '').ok).toBe(true)
        expect(homeStartTargetExists('utility', { assistantId: voiced })).toBe(true)
        expect(homeStartTargetExists('utility', { assistantId: plain })).toBe(true)
        expect(homeStartTargetExists('utility', { assistantId: 'absent' })).toBe(false)
    })
})

describe('T3.11: the startup resume plan', () => {
    test('a persona-less default makes no plan with no saved chat (the fresh plan)', () => {
        const plain = makeAssistant('p2')
        expect(setDefaultAssistant(plain).ok).toBe(true)

        expect(planStartupResume(deps())).toBeNull()
    })

    test('a persona-less default makes no plan with a saved eligible chat (the open plan)', async () => {
        const assistant = makeAssistant('p1')
        expect(setDefaultAssistant(assistant).ok).toBe(true)
        await newUtilityConversation(async () => true)
        expect(setUtilityMode('hybrid')).toBe(true)
        expect(setUtilityAssistant(assistant)).toBe(true)
        expect((await sendUtility('p1', 'hello')).status).toBe('sent')
        const saved = utilityConversation.conversationId
        await newUtilityConversation(async () => true)
        utilityConversation.mode = 'utility'
        utilityConversation.assistantId = null
        expect(planStartupResume(deps())).toEqual({ kind: 'open', id: saved })

        // The persona is removed from the preset afterwards: the same default and chat now give no plan.
        delete (DBState.db.taskPresets![0] as { persona?: string }).persona

        expect(planStartupResume(deps())).toBeNull()
    })

    test('T4.14: a default whose persona is on the assistant only plans a fresh chat; a blank assistant persona does not', () => {
        const plain = makeAssistant('p2')
        expect(setDefaultAssistant(plain).ok).toBe(true)
        expect(setAssistantPersona(plain, 'ASSISTANT-VOICE').ok).toBe(true)

        expect(planStartupResume(deps())).toEqual({ kind: 'fresh', assistantId: plain })

        expect(setAssistantPersona(plain, '   ').ok).toBe(true)
        expect(planStartupResume(deps())).toBeNull()
    })

    test('a default with a persona still plans a fresh chat (compatibility guard)', () => {
        const voiced = makeAssistant('p1')
        expect(setDefaultAssistant(voiced).ok).toBe(true)

        expect(planStartupResume(deps())).toEqual({ kind: 'fresh', assistantId: voiced })
    })
})

describe('T3.12: Quick Chat', () => {
    test('a persona-less default is not bound: the chat opens unbound', async () => {
        const plain = makeAssistant('p2')
        expect(setDefaultAssistant(plain).ok).toBe(true)

        expect(await enterQuickChatConversation()).toBe(true)

        expect(utilityConversation.mode).toBe('hybrid')
        expect(utilityConversation.assistantId).toBeNull()
    })

    test('T4.12b (reproducer): a default whose persona is on the assistant only is bound', async () => {
        const plain = makeAssistant('p2')
        expect(setDefaultAssistant(plain).ok).toBe(true)
        expect(setAssistantPersona(plain, 'ASSISTANT-VOICE').ok).toBe(true)

        expect(await enterQuickChatConversation()).toBe(true)

        expect(utilityConversation.mode).toBe('hybrid')
        expect(utilityConversation.assistantId).toBe(plain)
    })

    test('a default with a persona is bound (compatibility guard)', async () => {
        const voiced = makeAssistant('p1')
        expect(setDefaultAssistant(voiced).ok).toBe(true)

        expect(await enterQuickChatConversation()).toBe(true)

        expect(utilityConversation.assistantId).toBe(voiced)
    })
})
