// @vitest-environment jsdom

/**
 * T4, T5 and the A1/A2/A7 additions: the startup resume over the REAL conversation engine, writer, entries, assistant store
 * and gate store. MOCKED: the model request, the desktop-transport probe, the confirm dialog and `DBState`. Assistants come
 * from `createAssistant`/`setDefaultAssistant` and bound saved chats from the real `sendUtility`. Guard class (new code); the
 * mutants K10, K11, K14, K15 and the A1/A2 "ignores the result" mutants turn these red.
 */
import { get } from 'svelte/store'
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
import { createAssistant, setDefaultAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import { clearAssistantDeleting, markAssistantDeleting } from 'src/ts/process/utility/assistants/assistantModel'
import { getSavedConversation, resetConversationWriter, setConversationHooks } from 'src/ts/process/utility/conversations/conversationStore'
import {
    getUtilityAssistant, getUtilityMode, newUtilityConversation, sendUtility, setUtilityAssistant, setUtilityMode, utilityConversation, utilitySelection,
} from 'src/ts/process/utility/utilityConversation.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { utilityOpen } from '../utilityGate'
import { takeUtilityLanding } from '../hybridEntry'
import { applyStartupResume, NEVER_ASK, planStartupResume, productionStartupResumeDeps, type StartupResumeDeps } from '../startupResume'
import type { HomeIdleDeps } from 'src/ts/lastCharacterRestore'
import { writable } from 'svelte/store'

const PERSONA = { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Voice.' }
const OTHER = { id: 'p2', name: 'Editor', instructions: 'Edit it.', model: 'gpt4o', persona: 'Other voice.' }

let homeOpen = false

function idleHome(): HomeIdleDeps {
    return {
        didFirstSetup: () => true,
        botSettingAtStart: () => false,
        botMakerMode: writable(false),
        selectedCharID: writable(homeOpen ? 2 : -1),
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

/** The production seam over the real engine, with the page-level reads that need the app shell replaced. */
function deps(): StartupResumeDeps {
    return { ...productionStartupResumeDeps(), preference: () => true, home: idleHome(), hybridVisible: () => true }
}

function makeAssistant(presetId: string): string {
    const made = createAssistant({ presetId })
    expect(made.ok).toBe(true)
    return (made as { id: string }).id
}

/** A saved Hybrid chat bound to `assistantId`, made by the real send, then the engine is put back to a fresh boot. */
async function saveBoundChat(assistantId: string, text: string): Promise<string> {
    await newUtilityConversation(async () => true)
    expect(setUtilityMode('hybrid')).toBe(true)
    expect(setUtilityAssistant(assistantId)).toBe(true)
    expect((await sendUtility('p1', text)).status).toBe('sent')
    const id = utilityConversation.conversationId
    expect(getSavedConversation(id)).toBeDefined()
    return id
}

async function freshBoot(): Promise<void> {
    await newUtilityConversation(async () => true)
    utilityConversation.mode = 'utility'
    utilityConversation.assistantId = null
    utilitySelection.presetId = ''
    utilityOpen.set(false)
    takeUtilityLanding()
}

beforeEach(async () => {
    homeOpen = false
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    h.saveNow.mockReset()
    resetPageStorageModeForTests()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: h.saveNow, fetchLogRedactor: () => (_field, text) => text })
    DBState.db = { customAPIFormat: 0, useInstructPrompt: false, taskPresets: [{ ...PERSONA }, { ...OTHER }], utilityWorkspaces: [] } as never
    setPageStorageMode({ kind: 'store2' })
    utilityConversation.preparing = false
    await freshBoot()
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

describe('T4: the real engine under the resume', () => {
    test('open path: opens the newest bound chat in Hybrid, bound to the default, sends nothing and saves nothing', async () => {
        const assistant = makeAssistant('p1')
        expect(setDefaultAssistant(assistant).ok).toBe(true)
        const id = await saveBoundChat(assistant, 'hello')
        await freshBoot()
        h.request.mockClear()
        h.saveNow.mockClear()

        const plan = planStartupResume(deps())
        expect(plan).toEqual({ kind: 'open', id })
        expect(await applyStartupResume(plan!, deps())).toBe(true)

        expect(utilityConversation.conversationId).toBe(id)
        expect(getUtilityMode()).toBe('hybrid')
        expect(getUtilityAssistant()).toBe(assistant)
        expect(get(utilityOpen)).toBe(true)
        expect(h.request).not.toHaveBeenCalled()
        expect(h.saveNow).not.toHaveBeenCalled()
        expect(h.confirm).not.toHaveBeenCalled()
    })

    test('fresh path: a new Hybrid chat bound to the default with the assistant preset selected, nothing saved', async () => {
        const assistant = makeAssistant('p2')
        expect(setDefaultAssistant(assistant).ok).toBe(true)
        h.saveNow.mockClear()

        const plan = planStartupResume(deps())
        expect(plan).toEqual({ kind: 'fresh', assistantId: assistant })
        expect(await applyStartupResume(plan!, deps())).toBe(true)

        expect(getUtilityMode()).toBe('hybrid')
        expect(getUtilityAssistant()).toBe(assistant)
        expect(utilitySelection.presetId).toBe('p2')
        expect(utilityConversation.turns).toHaveLength(0)
        expect(get(utilityOpen)).toBe(true)
        expect(getSavedConversation(utilityConversation.conversationId)).toBeUndefined()
        expect(h.request).not.toHaveBeenCalled()
        expect(h.saveNow).not.toHaveBeenCalled()
    })
})

describe('T5: a non-idle engine', () => {
    test('K10: unsaved turns give no plan, and applying over them changes nothing and asks nothing', async () => {
        const assistant = makeAssistant('p1')
        setDefaultAssistant(assistant)
        utilityConversation.turns.push({ role: 'user', content: 'typed here' })
        const before = utilityConversation.conversationId

        expect(planStartupResume(deps())).toBeNull()
        expect(await applyStartupResume({ kind: 'fresh', assistantId: assistant }, deps())).toBe(false)

        expect(utilityConversation.conversationId).toBe(before)
        expect(utilityConversation.turns).toHaveLength(1)
        expect(get(utilityOpen)).toBe(false)
        expect(h.confirm).not.toHaveBeenCalled()
    })

    test('a live run, or a send being prepared, gives no plan', () => {
        setDefaultAssistant(makeAssistant('p1'))
        utilityConversation.runId = 'run-1'
        expect(planStartupResume(deps())).toBeNull()
        utilityConversation.runId = null
        utilityConversation.preparing = true
        expect(planStartupResume(deps())).toBeNull()
        utilityConversation.preparing = false
        expect(planStartupResume(deps())).not.toBeNull()
    })

    test('NEVER_ASK declines and shows nothing', async () => {
        expect(await NEVER_ASK()).toBe(false)
        expect(h.confirm).not.toHaveBeenCalled()
    })
})

describe('A1, A2: refusals after the claim open nothing', () => {
    test('a bind that is refused (the assistant began deleting after the plan) opens no screen', async () => {
        const assistant = makeAssistant('p1')
        setDefaultAssistant(assistant)
        const plan = planStartupResume(deps())!
        markAssistantDeleting(assistant)
        try {
            expect(await applyStartupResume(plan, deps())).toBe(false)
        } finally {
            clearAssistantDeleting(assistant)
        }
        expect(get(utilityOpen)).toBe(false)
        expect(h.request).not.toHaveBeenCalled()
    })

    test('stillIdle false (the user moved to a character while the entry awaited) opens no screen, on both paths', async () => {
        const assistant = makeAssistant('p1')
        setDefaultAssistant(assistant)
        const id = await saveBoundChat(assistant, 'hello')
        await freshBoot()
        const seam = deps()
        const movedHome: StartupResumeDeps = { ...seam, home: { ...idleHome(), selectedCharID: writable(2) } }

        expect(await applyStartupResume({ kind: 'open', id }, movedHome)).toBe(false)
        expect(await applyStartupResume({ kind: 'fresh', assistantId: assistant }, movedHome)).toBe(false)

        expect(get(utilityOpen)).toBe(false)
    })

    test('the engine becoming non-idle between the plan and the screen opens no screen', async () => {
        const assistant = makeAssistant('p1')
        setDefaultAssistant(assistant)
        const seam: StartupResumeDeps = { ...deps(), engineIdle: vi.fn().mockReturnValueOnce(true).mockReturnValue(false) }
        expect(planStartupResume(seam)).not.toBeNull()
        expect(await applyStartupResume({ kind: 'fresh', assistantId: assistant }, seam)).toBe(false)
        expect(get(utilityOpen)).toBe(false)
    })
})

describe('A7 (iii): the real deleting set', () => {
    test('a default assistant in the deleting set gives no plan', () => {
        const assistant = makeAssistant('p1')
        setDefaultAssistant(assistant)
        expect(planStartupResume(deps())).not.toBeNull()
        markAssistantDeleting(assistant)
        try {
            expect(planStartupResume(deps())).toBeNull()
        } finally {
            clearAssistantDeleting(assistant)
        }
    })

    test('a default id that names no assistant, and a missing preset, give no plan', () => {
        const assistant = makeAssistant('p1')
        setDefaultAssistant(assistant)
        ;(DBState.db as unknown as { defaultUtilityAssistantId: string }).defaultUtilityAssistantId = 'nope'
        expect(planStartupResume(deps())).toBeNull()
        ;(DBState.db as unknown as { defaultUtilityAssistantId: string }).defaultUtilityAssistantId = assistant
        ;(DBState.db as unknown as { taskPresets: unknown[] }).taskPresets = []
        expect(planStartupResume(deps())).toBeNull()
    })
})
