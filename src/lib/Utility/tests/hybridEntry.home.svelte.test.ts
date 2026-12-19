// @vitest-environment jsdom

/**
 * The Home seams of the Hybrid entry (#1581 S5): `startHybridConversation`, `openHybridConversation`,
 * `openUtilityHistory`, `openPersonaPresetEditor`, `openUtilityScreen` and the one-shot landing. N = new-API
 * specification (no pre-change base: the exports do not exist, so its value is the mutants it kills), G = compatibility
 * guard.
 *
 * REAL: the entry, the workspace pick, the conversation engine and writer, the workspace config writer, the run registry,
 * the page-mode store, the gate store. MOCKED: the model request, the desktop-transport probe, the confirm dialog (the
 * entry loads it with `import()`, so the mock is registered by module) and `DBState`.
 */
import { get } from 'svelte/store'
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
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => h.desktop,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }), isResolvedModelId: () => true }
})

import { language } from 'src/lang'
import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { getSavedConversation, newConversationRecord, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import type { Conversation } from 'src/ts/process/utility/conversations/conversationModel'
import {
    getUtilityAssistant, getUtilityMode, getUtilityWorkspace, newUtilityConversation, sendUtility, setUtilityMode, setUtilityWorkspace, utilityConversation, utilitySelection,
} from 'src/ts/process/utility/utilityConversation.svelte'
import { createAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import { clearAssistantDeleting, markAssistantDeleting } from 'src/ts/process/utility/assistants/assistantModel'
import { setWorkspacePresetId } from 'src/ts/process/utility/workspace/workspaceConfig'
import { createWorkspace, deleteWorkspace } from 'src/ts/process/utility/workspace/workspaceModel.svelte'
import { DBState } from 'src/ts/stores.svelte'
import {
    openHomeConversation, openHybridConversation, openPersonaPresetEditor, openUtilityEntry, openUtilityHistory, openUtilityScreen, startHybridConversation,
    startHomeConversation, takeUtilityLanding,
} from '../hybridEntry'
import { utilityOpen } from '../utilityGate'
import { closeManager, managerOpen } from 'src/ts/manager/managerOpen'

const VOICE = { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Voice.' }
const OTHER_VOICE = { id: 'p2', name: 'Editor', instructions: 'Edit it.', model: 'gpt4o', persona: 'Other voice.' }
const PLAIN = { id: 'p3', name: 'Plain', instructions: 'Plain.', model: 'gpt4o' }

interface Db { taskPresets?: Array<Record<string, unknown>>, utilityWorkspaces?: unknown[], utilityConversations?: Conversation[] }
const db = () => DBState.db as unknown as Db

beforeEach(async () => {
    h.desktop = true
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    resetPageStorageModeForTests()
    resetConversationWriter()
    DBState.db = {
        customAPIFormat: 0,
        useInstructPrompt: false,
        taskPresets: [{ ...VOICE }, { ...OTHER_VOICE }, { ...PLAIN }],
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
    closeManager()
    utilityOpen.set(false)
    takeUtilityLanding()
    resetPageStorageModeForTests()
})

describe('startHybridConversation', () => {
    test('N: a saved Hybrid conversation with turns is kept and a fresh empty one opens with no ask; the selected preset stays', async () => {
        expect(setUtilityMode('hybrid')).toBe(true)
        expect((await sendUtility('p1', 'hello')).status).toBe('sent')
        const oldId = utilityConversation.conversationId
        expect(getSavedConversation(oldId)).toBeDefined()

        expect(await startHybridConversation({})).toBe(true)

        expect(h.confirm).not.toHaveBeenCalled()
        expect(utilityConversation.conversationId).not.toBe(oldId)
        expect(utilityConversation.turns).toHaveLength(0)
        expect(getUtilityMode()).toBe('hybrid')
        expect(utilitySelection.presetId).toBe('p1')
        expect(get(utilityOpen)).toBe(true)
        expect(takeUtilityLanding()).toBeNull()
        expect(getSavedConversation(oldId)!.turns.map((turn) => turn.content)).toEqual(['hello', 'reply'])
    })

    test('N: an unsaved conversation with turns asks with the new-conversation text; No changes nothing, Yes starts fresh', async () => {
        utilityConversation.turns.push({ role: 'user', content: 'typed here' })
        const before = utilityConversation.conversationId
        h.confirm.mockResolvedValueOnce(false)

        expect(await startHybridConversation({})).toBe(false)

        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(h.confirm.mock.calls[0][0]).toBe(language.utility.newConversationConfirm)
        expect(utilityConversation.conversationId).toBe(before)
        expect(utilityConversation.turns).toHaveLength(1)
        expect(getUtilityMode()).toBe('utility')
        expect(get(utilityOpen)).toBe(false)

        expect(await startHybridConversation({})).toBe(true)

        expect(h.confirm).toHaveBeenCalledTimes(2)
        expect(utilityConversation.turns).toHaveLength(0)
        expect(getUtilityMode()).toBe('hybrid')
        expect(get(utilityOpen)).toBe(true)
    })

    test('N: a live run asks; Yes stops it and its late text cannot reach the fresh conversation', async () => {
        let release!: () => void
        h.request.mockImplementation(() => new Promise((resolve) => { release = () => resolve({ type: 'success', result: 'late' }) }))
        const sending = sendUtility('p1', 'long job')
        await vi.waitFor(() => expect(h.request).toHaveBeenCalledTimes(1))

        expect(await startHybridConversation({})).toBe(true)

        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(utilityConversation.runId).toBeNull()
        expect(getUtilityMode()).toBe('hybrid')
        release()
        await sending
        expect(utilityConversation.turns).toHaveLength(0)
    })

    test('N: while a first send is being prepared start changes nothing, asks nothing and leaves the screen closed', async () => {
        utilityConversation.preparing = true
        const before = utilityConversation.conversationId

        expect(await startHybridConversation({})).toBe(false)

        expect(h.confirm).not.toHaveBeenCalled()
        expect(utilityConversation.conversationId).toBe(before)
        expect(getUtilityMode()).toBe('utility')
        expect(get(utilityOpen)).toBe(false)
    })

    test('N: a workspace chip binds the workspace and applies its remembered preset when no persona preset is selected', async () => {
        const id = createWorkspace('Notes')
        expect(setWorkspacePresetId(id, 'p2')).toEqual({ ok: true })
        utilitySelection.presetId = 'p3'

        expect(await startHybridConversation({ workspaceId: id })).toBe(true)

        expect(getUtilityWorkspace()).toBe(id)
        expect(utilitySelection.presetId).toBe('p2')
        expect(getUtilityMode()).toBe('hybrid')
        expect(get(utilityOpen)).toBe(true)
    })

    test('N: a workspace chip keeps a selected persona preset over the remembered one', async () => {
        const id = createWorkspace('Notes')
        expect(setWorkspacePresetId(id, 'p2')).toEqual({ ok: true })
        utilitySelection.presetId = 'p1'

        expect(await startHybridConversation({ workspaceId: id })).toBe(true)

        expect(getUtilityWorkspace()).toBe(id)
        expect(utilitySelection.presetId).toBe('p1')
    })

    test('N: a workspace chip whose remembered preset is gone starts anyway, with the selection unchanged', async () => {
        const id = createWorkspace('Notes')
        expect(setWorkspacePresetId(id, 'deleted-preset')).toEqual({ ok: true })
        utilitySelection.presetId = 'p3'

        expect(await startHybridConversation({ workspaceId: id })).toBe(true)

        expect(getUtilityWorkspace()).toBe(id)
        expect(utilitySelection.presetId).toBe('p3')
        expect(get(utilityOpen)).toBe(true)
    })

    test('N: a persona chip after a conversation bound to a workspace gives no workspace and that preset', async () => {
        const id = createWorkspace('Notes')
        expect(setUtilityWorkspace(id)).toBe(true)

        expect(await startHybridConversation({ presetId: 'p2' })).toBe(true)

        expect(getUtilityWorkspace()).toBeNull()
        expect(utilitySelection.presetId).toBe('p2')
        expect(get(utilityOpen)).toBe(true)
    })

    test('N: a persona chip for a deleted preset returns false, asks nothing and leaves the open conversation and its turns', async () => {
        const id = createWorkspace('Notes')
        expect(setUtilityWorkspace(id)).toBe(true)
        utilityConversation.turns.push({ role: 'user', content: 'unsaved turn' })
        const before = utilityConversation.conversationId
        db().taskPresets = db().taskPresets!.filter((preset) => preset.id !== 'p2')

        expect(await startHybridConversation({ presetId: 'p2' })).toBe(false)

        expect(h.confirm).not.toHaveBeenCalled()
        expect(utilityConversation.conversationId).toBe(before)
        expect(utilityConversation.turns).toHaveLength(1)
        expect(getUtilityWorkspace()).toBe(id)
        expect(utilitySelection.presetId).toBe('p1')
        expect(get(utilityOpen)).toBe(false)
    })

    test('N: a persona chip for a preset without a persona returns false and changes nothing', async () => {
        utilityConversation.turns.push({ role: 'user', content: 'unsaved turn' })

        expect(await startHybridConversation({ presetId: 'p3' })).toBe(false)

        expect(h.confirm).not.toHaveBeenCalled()
        expect(utilityConversation.turns).toHaveLength(1)
        expect(get(utilityOpen)).toBe(false)
    })

    test('N: a workspace chip for an id missing from the workspace list returns false: no ask, conversation and binding unchanged, screen closed', async () => {
        const bound = createWorkspace('Bound')
        const gone = createWorkspace('Gone')
        expect(deleteWorkspace(gone)).toBe(true)
        expect(setUtilityWorkspace(bound)).toBe(true)
        utilityConversation.turns.push({ role: 'user', content: 'unsaved turn' })
        const before = utilityConversation.conversationId

        expect(await startHybridConversation({ workspaceId: gone })).toBe(false)

        expect(h.confirm).not.toHaveBeenCalled()
        expect(utilityConversation.conversationId).toBe(before)
        expect(utilityConversation.turns).toHaveLength(1)
        expect(getUtilityWorkspace()).toBe(bound)
        expect(getUtilityMode()).toBe('utility')
        expect(get(utilityOpen)).toBe(false)
    })

    test('G: absent preset and workspace lists read as empty, so a chip target is missing and nothing throws', async () => {
        DBState.db = { customAPIFormat: 0, useInstructPrompt: false } as never

        expect(await startHybridConversation({ presetId: 'p1' })).toBe(false)
        expect(await startHybridConversation({ workspaceId: 'w1' })).toBe(false)

        expect(h.confirm).not.toHaveBeenCalled()
        expect(get(utilityOpen)).toBe(false)
    })
})

describe('openHybridConversation', () => {
    async function saveHybrid(text: string): Promise<string> {
        expect(setUtilityMode('hybrid')).toBe(true)
        expect((await sendUtility('p1', text)).status).toBe('sent')
        const id = utilityConversation.conversationId
        expect(await newUtilityConversation(async () => true)).toBe(true)
        return id
    }

    test('N: an opened conversation opens the screen in Hybrid with its turns', async () => {
        const id = await saveHybrid('hello')
        expect(utilityConversation.turns).toHaveLength(0)

        expect(await openHybridConversation(id)).toBe(true)

        expect(utilityConversation.conversationId).toBe(id)
        expect(utilityConversation.turns).toHaveLength(2)
        expect(getUtilityMode()).toBe('hybrid')
        expect(utilityConversation.readOnly).toBeNull()
        expect(get(utilityOpen)).toBe(true)
        expect(takeUtilityLanding()).toBeNull()
    })

    test('N: a declined ask changes nothing, asks with the leave text and leaves the screen closed', async () => {
        const id = await saveHybrid('hello')
        utilityConversation.turns.push({ role: 'user', content: 'typed here' })
        const before = utilityConversation.conversationId
        h.confirm.mockResolvedValueOnce(false)

        expect(await openHybridConversation(id)).toBe(false)

        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(h.confirm.mock.calls[0][0]).toBe(language.utility.history.leaveConfirm)
        expect(utilityConversation.conversationId).toBe(before)
        expect(utilityConversation.turns).toHaveLength(1)
        expect(get(utilityOpen)).toBe(false)
    })

    test('N: an unknown id leaves the screen closed', async () => {
        expect(await openHybridConversation('no-such-conversation')).toBe(false)

        expect(get(utilityOpen)).toBe(false)
    })

    test('N: a record this build cannot run opens read-only and the screen opens', async () => {
        const record = newConversationRecord({ workspaceId: null, preset: null, firstText: 'future one', at: 1 })
        db().utilityConversations = [{
            id: 'future',
            record: { ...record, mode: 'future-mode' },
            turns: [{ id: 'fu', role: 'user', content: 'q', at: 1 }, { id: 'fa', role: 'assistant', content: 'a', at: 2, state: 'done' }],
        }]

        expect(await openHybridConversation('future')).toBe(true)

        expect(utilityConversation.readOnly).toBe('mode')
        expect(get(utilityOpen)).toBe(true)
    })

    test('N: while a first send is being prepared nothing is opened, asked or cleared', async () => {
        const id = await saveHybrid('hello')
        utilityConversation.preparing = true
        const before = utilityConversation.conversationId

        expect(await openHybridConversation(id)).toBe(false)

        expect(h.confirm).not.toHaveBeenCalled()
        expect(utilityConversation.conversationId).toBe(before)
        expect(get(utilityOpen)).toBe(false)
    })
})

describe('the one-shot landing', () => {
    test('N: openUtilityHistory opens the screen on history once and changes no mode', () => {
        openUtilityHistory()

        expect(get(utilityOpen)).toBe(true)
        expect(getUtilityMode()).toBe('utility')
        expect(takeUtilityLanding()).toBe('history')
        expect(takeUtilityLanding()).toBeNull()
    })

    test('T1.2 (R): openPersonaPresetEditor opens the manager and leaves the Utility screen, the mode and the landing alone', async () => {
        expect(await openPersonaPresetEditor()).toBe(true)

        expect(get(managerOpen)).toBe(true)
        expect(get(utilityOpen)).toBe(false)
        expect(getUtilityMode()).toBe('utility')
        expect(takeUtilityLanding()).toBeNull()
    })

    test('N: openUtilityEntry without a landing leaves none, and replaces a stale one', async () => {
        openUtilityHistory()

        expect(await openUtilityEntry('hybrid')).toBe(true)

        expect(takeUtilityLanding()).toBeNull()
    })

    test('N: a declined entry sets no landing', async () => {
        utilityConversation.turns.push({ role: 'user', content: 'typed here' })
        h.confirm.mockResolvedValueOnce(false)

        expect(await openUtilityEntry('hybrid', 'history')).toBe(false)

        expect(takeUtilityLanding()).toBeNull()
        expect(get(utilityOpen)).toBe(false)
    })

    test('N: openUtilityHistory left untaken, then openUtilityScreen: no landing and the screen opens', () => {
        openUtilityHistory()
        utilityOpen.set(false)

        openUtilityScreen()

        expect(get(utilityOpen)).toBe(true)
        expect(takeUtilityLanding()).toBeNull()
    })
})

describe('launch options (startup resume)', () => {
    test('K11: a passed ask replaces the confirm dialog; declining keeps the screen closed and the conversation', async () => {
        utilityConversation.turns.push({ role: 'user', content: 'typed here' })
        const before = utilityConversation.conversationId
        const ask = vi.fn(() => Promise.resolve(false))

        expect(await startHybridConversation({}, { ask })).toBe(false)

        expect(ask).toHaveBeenCalledTimes(1)
        expect(h.confirm).not.toHaveBeenCalled()
        expect(utilityConversation.conversationId).toBe(before)
        expect(utilityConversation.turns).toHaveLength(1)
        expect(get(utilityOpen)).toBe(false)
    })

    test('K11: a passed ask replaces the leave confirm when opening a saved conversation', async () => {
        expect(setUtilityMode('hybrid')).toBe(true)
        expect((await sendUtility('p1', 'hello')).status).toBe('sent')
        const saved = utilityConversation.conversationId
        await newUtilityConversation(async () => true)
        utilityConversation.turns.push({ role: 'user', content: 'typed here' })
        const ask = vi.fn(() => Promise.resolve(false))

        expect(await openHomeConversation(saved, { ask })).toBe(false)

        expect(ask).toHaveBeenCalledTimes(1)
        expect(h.confirm).not.toHaveBeenCalled()
        expect(get(utilityOpen)).toBe(false)
    })

    test('an assistant target binds the Hybrid chat and selects the assistant preset', async () => {
        const made = createAssistant({ presetId: 'p2' })
        expect(made.ok).toBe(true)
        const id = (made as { id: string }).id

        expect(await startHybridConversation({ assistantId: id })).toBe(true)

        expect(getUtilityAssistant()).toBe(id)
        expect(utilitySelection.presetId).toBe('p2')
        expect(getUtilityMode()).toBe('hybrid')
        expect(get(utilityOpen)).toBe(true)
    })

    test('a vanished or deleting assistant target changes nothing, asks nothing and opens nothing', async () => {
        const made = createAssistant({ presetId: 'p2' })
        const id = (made as { id: string }).id
        utilityConversation.turns.push({ role: 'user', content: 'typed here' })
        const before = utilityConversation.conversationId

        expect(await startHybridConversation({ assistantId: 'nope' })).toBe(false)
        markAssistantDeleting(id)
        try {
            expect(await startHybridConversation({ assistantId: id })).toBe(false)
        } finally {
            clearAssistantDeleting(id)
        }

        expect(h.confirm).not.toHaveBeenCalled()
        expect(utilityConversation.conversationId).toBe(before)
        expect(utilityConversation.turns).toHaveLength(1)
        expect(get(utilityOpen)).toBe(false)
    })

    test('an assistant target on a Utility start binds the assistant, selects its preset and opens the screen', async () => {
        const id = (createAssistant({ presetId: 'p2' }) as { id: string }).id

        expect(await startHomeConversation('utility', { assistantId: id })).toBe(true)

        expect(utilityConversation.mode).toBe('utility')
        expect(utilityConversation.assistantId).toBe(id)
        expect(utilitySelection.presetId).toBe('p2')
        expect(get(utilityOpen)).toBe(true)
    })

    test('A1: a refused bind (the mode setter or the assistant binder returns false) opens no screen', async () => {
        const id = (createAssistant({ presetId: 'p2' }) as { id: string }).id
        // The ask resolves after the target check, so the assistant can go away in between, exactly as a delete would.
        const ask = vi.fn(async () => {
            markAssistantDeleting(id)
            return true
        })
        utilityConversation.turns.push({ role: 'user', content: 'typed here' })
        try {
            expect(await startHybridConversation({ assistantId: id }, { ask })).toBe(false)
        } finally {
            clearAssistantDeleting(id)
        }

        expect(getUtilityAssistant()).toBeNull()
        expect(get(utilityOpen)).toBe(false)
    })

    test('A1: a refused mode change (a send began while the ask was open) opens no screen', async () => {
        const id = (createAssistant({ presetId: 'p2' }) as { id: string }).id
        const ask = vi.fn(async () => {
            utilityConversation.preparing = true
            return true
        })
        utilityConversation.turns.push({ role: 'user', content: 'typed here' })

        expect(await startHybridConversation({ assistantId: id }, { ask })).toBe(false)
        expect(get(utilityOpen)).toBe(false)

        utilityConversation.preparing = false
        utilityConversation.turns.push({ role: 'user', content: 'typed here' })
        expect(await startHybridConversation({}, { ask })).toBe(false)
        expect(get(utilityOpen)).toBe(false)
    })

    test('A2: stillIdle runs right before the screen opens; false opens nothing on either entry', async () => {
        const id = (createAssistant({ presetId: 'p2' }) as { id: string }).id
        const stillIdle = vi.fn(() => false)

        expect(await startHybridConversation({ assistantId: id }, { stillIdle })).toBe(false)
        expect(stillIdle).toHaveBeenCalledTimes(1)
        expect(get(utilityOpen)).toBe(false)

        expect(setUtilityMode('hybrid')).toBe(true)
        expect((await sendUtility('p1', 'hello')).status).toBe('sent')
        const saved = utilityConversation.conversationId
        await newUtilityConversation(async () => true)
        expect(await openHomeConversation(saved, { stillIdle })).toBe(false)
        expect(stillIdle).toHaveBeenCalledTimes(2)
        expect(get(utilityOpen)).toBe(false)

        expect(await openHomeConversation(saved, { stillIdle: () => true })).toBe(true)
        expect(get(utilityOpen)).toBe(true)
    })
})
