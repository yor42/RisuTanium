// @vitest-environment jsdom

/**
 * The Home seams of the Utility Home (#1581 S6): `startUtilityConversation`, `openTaskPresetEditor`,
 * `homeStartTargetExists`, `openHomeConversation`. NA = new-API specification (no pre-change base: the exports do not
 * exist, so its value is the mutants it kills), CG = compatibility guard.
 *
 * REAL: the entry, the workspace pick, the conversation engine and writer, the workspace config writer, the run registry,
 * the page-mode store, the gate store. MOCKED: the model request, the desktop-transport probe, the confirm dialog (the
 * entry loads it with `import()`, so the mock is registered by module) and `DBState`.
 */
import { get } from 'svelte/store'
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

import { language } from 'src/lang'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { createAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import { resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import {
    getUtilityMode, getUtilityWorkspace, newUtilityConversation, sendUtility, setUtilityMode, utilityConversation, utilitySelection,
} from 'src/ts/process/utility/utilityConversation.svelte'
import { setWorkspacePresetId } from 'src/ts/process/utility/workspace/workspaceConfig'
import { createWorkspace } from 'src/ts/process/utility/workspace/workspaceModel.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { openTaskPresetEditor, openHomeConversation, startUtilityConversation, takeUtilityLanding } from '../hybridEntry'
import { closeManager, managerOpen } from 'src/ts/manager/managerOpen'
import { homeStartTargetExists } from '../workspacePick'
import { utilityOpen } from '../utilityGate'

const VOICE = { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Voice.' }
const PLAIN = { id: 'p3', name: 'Plain', instructions: 'Plain.', model: 'gpt4o' }
const OTHER = { id: 'p4', name: 'Other', instructions: 'Other.', model: 'gpt4o' }

beforeEach(async () => {
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    resetPageStorageModeForTests()
    resetConversationWriter()
    DBState.db = {
        customAPIFormat: 0,
        useInstructPrompt: false,
        taskPresets: [{ ...VOICE }, { ...PLAIN }, { ...OTHER }],
        utilityWorkspaces: [],
    } as never
    setPageStorageMode({ kind: 'store2' })
    utilityConversation.mode = 'utility'
    utilityConversation.preparing = false
    await newUtilityConversation(async () => true)
    utilitySelection.presetId = 'p1'
    utilityOpen.set(false)
    takeUtilityLanding()
})

afterEach(() => {
    utilityConversation.mode = 'utility'
    utilityConversation.preparing = false
    utilityOpen.set(false)
    closeManager()
    takeUtilityLanding()
    resetPageStorageModeForTests()
})

describe('startUtilityConversation', () => {
    test('S1 NA: while a send is being prepared, or when the target vanished, it returns false, asks nothing and clears nothing', async () => {
        utilityConversation.preparing = true
        expect(await startUtilityConversation({})).toBe(false)
        utilityConversation.preparing = false

        utilityConversation.turns.push({ role: 'user', content: 'typed here' })
        const before = utilityConversation.conversationId
        expect(await startUtilityConversation({ presetId: 'gone' })).toBe(false)
        expect(await startUtilityConversation({ workspaceId: 'gone' })).toBe(false)

        expect(h.confirm).not.toHaveBeenCalled()
        expect(utilityConversation.conversationId).toBe(before)
        expect(utilityConversation.turns).toHaveLength(1)
        expect(get(utilityOpen)).toBe(false)
    })

    test('S2 NA: a non-persona preset chip starts a fresh Utility conversation with that preset and opens the screen', async () => {
        setUtilityMode('hybrid')

        expect(await startUtilityConversation({ presetId: 'p3' })).toBe(true)

        expect(getUtilityMode()).toBe('utility')
        expect(utilitySelection.presetId).toBe('p3')
        expect(utilityConversation.turns).toHaveLength(0)
        expect(get(utilityOpen)).toBe(true)
        expect(takeUtilityLanding()).toBeNull()
    })

    test('T4.9 (reproducer): an assistant chip with no persona starts a bound Utility conversation on the assistant preset; a vanished assistant starts nothing', async () => {
        const made = createAssistant({ presetId: 'p3' })
        expect(made.ok).toBe(true)
        const id = (made as { id: string }).id
        setUtilityMode('hybrid')

        expect(await startUtilityConversation({ assistantId: 'gone' })).toBe(false)
        expect(await startUtilityConversation({ assistantId: id })).toBe(true)

        expect(getUtilityMode()).toBe('utility')
        expect(utilityConversation.assistantId).toBe(id)
        expect(utilitySelection.presetId).toBe('p3')
        expect(get(utilityOpen)).toBe(true)
    })

    test('S3 NA: a workspace chip binds the workspace and applies its remembered preset in Utility mode, persona or not', async () => {
        const id = createWorkspace('Notes')
        expect(setWorkspacePresetId(id, 'p1')).toEqual({ ok: true })
        utilitySelection.presetId = 'p3'

        expect(await startUtilityConversation({ workspaceId: id })).toBe(true)

        expect(getUtilityWorkspace()).toBe(id)
        expect(getUtilityMode()).toBe('utility')
        expect(utilitySelection.presetId).toBe('p1')
        expect(get(utilityOpen)).toBe(true)
    })

    test('S4 NA: a declined discard ask returns false and changes nothing', async () => {
        utilityConversation.turns.push({ role: 'user', content: 'typed here' })
        const before = utilityConversation.conversationId
        h.confirm.mockResolvedValueOnce(false)

        expect(await startUtilityConversation({ presetId: 'p3' })).toBe(false)

        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(h.confirm.mock.calls[0][0]).toBe(language.utility.newConversationConfirm)
        expect(utilityConversation.conversationId).toBe(before)
        expect(utilitySelection.presetId).toBe('p1')
        expect(get(utilityOpen)).toBe(false)
    })
})

describe('openTaskPresetEditor', () => {
    test('T1.1 (R): it opens the manager and leaves the Utility screen, the mode and the landing alone', async () => {
        setUtilityMode('hybrid')

        expect(await openTaskPresetEditor()).toBe(true)

        expect(get(managerOpen)).toBe(true)
        expect(get(utilityOpen)).toBe(false)
        expect(getUtilityMode()).toBe('hybrid')
        expect(takeUtilityLanding()).toBeNull()
    })
})

describe('homeStartTargetExists', () => {
    test('S6 NA: Utility accepts a non-persona preset, Hybrid does not; a missing preset or workspace fails in both', () => {
        expect(homeStartTargetExists('utility', { presetId: 'p3' })).toBe(true)
        expect(homeStartTargetExists('hybrid', { presetId: 'p3' })).toBe(false)
        expect(homeStartTargetExists('utility', { presetId: 'p1' })).toBe(true)
        expect(homeStartTargetExists('hybrid', { presetId: 'p1' })).toBe(true)
        expect(homeStartTargetExists('utility', { presetId: 'gone' })).toBe(false)
        expect(homeStartTargetExists('utility', { workspaceId: 'gone' })).toBe(false)
        const id = createWorkspace('Notes')
        expect(homeStartTargetExists('utility', { workspaceId: id })).toBe(true)
    })
})

describe('openHomeConversation', () => {
    test('S7 CG: a saved conversation opens on the screen in its own mode', async () => {
        setUtilityMode('hybrid')
        expect((await sendUtility('p1', 'hello')).status).toBe('sent')
        const id = utilityConversation.conversationId
        await newUtilityConversation(async () => true)
        setUtilityMode('utility')
        utilityOpen.set(false)

        expect(await openHomeConversation(id)).toBe(true)

        expect(utilityConversation.conversationId).toBe(id)
        expect(getUtilityMode()).toBe('hybrid')
        expect(get(utilityOpen)).toBe(true)
    })
})
