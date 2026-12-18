// @vitest-environment jsdom

/**
 * The manager's preset logic: who uses a preset (T1.7), what a delete does (T1.8), duplicate, and when Start chat is on and
 * when the manager closes (T1.11, the logic half; the mounted half is in `ManagerPresetEditor.svelte.test.ts`).
 * T1.7 is a unit (diagnostic) test of a new module. T1.8 is a compatibility guard (it passes before and after: a preset
 * delete never cascaded). The rest are unit (diagnostic) tests of new modules, killing the mutants named at each test.
 *
 * REAL: the preset actions, the usage lookup, the start state, the Home entry, the conversation engine and its writer, the
 * assistant store, the manager flag. MOCKED: the model request, the tokenizer and context window, the confirm dialog, the
 * desktop-transport probe and `DBState` (a plain object, as the sibling engine tests hold it).
 */
import { get } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
    confirm: vi.fn(async (_message: string) => true),
}))

vi.mock('../process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: h.limit,
}))
vi.mock('../tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))
vi.mock('../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../alert', () => ({ alertConfirm: h.confirm }))
vi.mock('../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { language } from '../../lang'
import { LLMFormat } from '../model/types'
import { setPageStorageMode } from '../storage/pageStorageMode'
import { DBState } from '../stores.svelte'
import { createAssistant } from '../process/utility/assistants/assistantStore'
import { resetConversationWriter, setConversationHooks } from '../process/utility/conversations/conversationStore'
import {
    newUtilityConversation, sendUtility, setUtilityAssistant, utilityConversation, utilitySelection,
} from '../process/utility/utilityConversation.svelte'
import { utilityOpen } from '../../lib/Utility/utilityGate'
import { closeManager, managerOpen } from './managerOpen'
import { managerStartState, startFromManager } from './managerStart'
import { addPreset, deletePreset, duplicatePreset } from './presetActions'
import { presetDeleteConfirmText, presetUsers } from './presetUsage'

type Db = Record<string, unknown> & { taskPresets: Array<Record<string, unknown>>, utilityAssistants?: unknown[] }
const db = () => DBState.db as unknown as Db

function seedDb(): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        maxContext: 200_000,
        taskPresets: [
            { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'FIRST-VOICE', futureKey: { n: [1] } },
            { id: 'p2', name: 'Other', instructions: 'Other task.', model: 'gpt4o', persona: 'SECOND-VOICE' },
            { id: 'p3', name: 'Plain', instructions: 'Plain.', model: 'gpt4o' },
        ],
    }
}

function makeAssistant(presetId: string, name?: string): string {
    const made = createAssistant({ presetId, name })
    expect(made.ok).toBe(true)
    return (made as { id: string }).id
}

beforeEach(async () => {
    utilityConversation.mode = 'utility'
    utilityConversation.runId = null
    utilityConversation.preparing = false
    h.request.mockReset()
    h.request.mockImplementation(async () => ({ type: 'success', result: 'reply' }))
    h.limit.mockReset()
    h.limit.mockReturnValue(undefined)
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: vi.fn(), fetchLogRedactor: () => (_field, text) => text })
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    utilitySelection.presetId = 'p1'
    await newUtilityConversation(async () => true)
    utilityOpen.set(false)
    managerOpen.set(true)
})

afterEach(() => {
    utilityConversation.mode = 'utility'
    setConversationHooks(null)
    resetConversationWriter()
    utilityOpen.set(false)
    closeManager()
})

describe('who uses a preset', () => {
    test('T1.7: only readable assistants on that preset are listed, and the confirm names them and none else', async () => {
        makeAssistant('p1', 'Alpha')
        makeAssistant('p2', 'Beta')
        makeAssistant('p1')
        db().utilityAssistants!.push({ v: 2, id: 'unreadable', presetId: 'p1', name: 'Hidden' })

        expect(presetUsers('p1').map((user) => user.label)).toEqual(['Alpha', language.utility.manager.assistantUnnamed(3)])
        expect(presetUsers('p3')).toEqual([])

        const text = presetDeleteConfirmText(db().taskPresets[0] as never)
        expect(text).toContain('Alpha')
        expect(text).toContain(language.utility.manager.assistantUnnamed(3))
        expect(text).not.toContain('Beta')
        expect(text).not.toContain('Hidden')
    })

    test('T1.7: a preset nobody uses gets the plain question', () => {
        makeAssistant('p2', 'Beta')

        const text = presetDeleteConfirmText(db().taskPresets[0] as never)

        expect(text).toBe(language.utility.editor.deleteConfirm.replace('{name}', 'Fixer'))
    })

    test('T1.7: a long list names the first five and counts the rest', () => {
        for (let index = 1; index <= 7; index++) makeAssistant('p1', `A${index}`)

        const text = presetDeleteConfirmText(db().taskPresets[0] as never)

        expect(text).toContain('A5')
        expect(text).not.toContain('A6')
        expect(text).toContain(language.utility.manager.deleteUsedByMore(2))
    })
})

describe('delete', () => {
    test('T1.8: the question names the assistants, a declined delete keeps the preset, a confirmed one removes only it', async () => {
        const id = makeAssistant('p2', 'Beta')
        h.confirm.mockResolvedValueOnce(false)

        expect(await deletePreset('p2')).toBe(false)
        expect(db().taskPresets.map((preset) => preset.id)).toEqual(['p1', 'p2', 'p3'])
        expect(h.confirm.mock.calls[0][0]).toContain('Beta')

        expect(await deletePreset('p2')).toBe(true)

        expect(db().taskPresets.map((preset) => preset.id)).toEqual(['p1', 'p3'])
        expect(db().utilityAssistants).toHaveLength(1)
        expect((db().utilityAssistants![0] as { id: string, presetId: string })).toMatchObject({ id, presetId: 'p2' })
    })

    test('T1.8: the assistant of a deleted preset survives and its bound send refuses as preset-gone, with no request', async () => {
        const id = makeAssistant('p2', 'Beta')
        utilityConversation.mode = 'hybrid'
        expect(setUtilityAssistant(id)).toBe(true)
        await sendUtility('p1', 'one')

        expect(await deletePreset('p2')).toBe(true)
        h.request.mockClear()

        expect(await sendUtility('p1', 'two')).toMatchObject({ status: 'refused', reason: 'preset-gone' })
        expect(h.request).not.toHaveBeenCalled()
    })

    test('deleting a preset that is already gone asks nothing', async () => {
        expect(await deletePreset('gone')).toBe(false)
        expect(h.confirm).not.toHaveBeenCalled()
    })
})

describe('add and duplicate', () => {
    test('addPreset adds an empty preset with a fresh id, creating the list on a profile with none', () => {
        delete (db() as { taskPresets?: unknown }).taskPresets
        ;(db() as { taskPresets?: unknown }).taskPresets = undefined

        const id = addPreset()

        expect(db().taskPresets).toEqual([{ id, name: '', instructions: '', model: '' }])
    })

    test('duplicate copies every key but the id, including one this build does not know, right after the source', () => {
        const id = duplicatePreset('p1')!

        expect(db().taskPresets.map((preset) => preset.id)).toEqual(['p1', id, 'p2', 'p3'])
        const copy = db().taskPresets[1]
        expect(id).not.toBe('p1')
        expect(copy).toMatchObject({ name: 'Fixer (Copy)', instructions: 'Fix it.', model: 'gpt4o', persona: 'FIRST-VOICE', futureKey: { n: [1] } })
        // Independent of the source: a nested value is copied, not shared.
        ;(copy.futureKey as { n: number[] }).n.push(2)
        expect((db().taskPresets[0].futureKey as { n: number[] }).n).toEqual([1])
    })

    test('a second duplicate takes the next free copy name, and an unnamed preset is named for its placeholder', () => {
        duplicatePreset('p1')
        duplicatePreset('p1')
        expect(db().taskPresets.map((preset) => preset.name)).toEqual(['Fixer', 'Fixer (Copy 2)', 'Fixer (Copy)', 'Other', 'Plain'])

        db().taskPresets[3].name = ''
        const id = duplicatePreset('p2')!
        expect(db().taskPresets.find((preset) => preset.id === id)!.name).toBe(`${language.utility.editor.untitled} (Copy)`)
    })

    test('a preset that is not there is not duplicated', () => {
        expect(duplicatePreset('gone')).toBeUndefined()
        expect(db().taskPresets).toHaveLength(3)
    })
})

describe('Start chat', () => {
    test('T1.11: Hybrid needs a persona, with the reason; Utility does not; a missing or damaged preset starts nothing', () => {
        expect(managerStartState('hybrid', { presetId: 'p1' })).toEqual({ enabled: true })
        expect(managerStartState('hybrid', { presetId: 'p3' })).toEqual({ enabled: false, reason: language.utility.manager.startNeedsPersona })
        expect(managerStartState('utility', { presetId: 'p3' })).toEqual({ enabled: true })
        expect(managerStartState('utility', { presetId: 'gone' })).toEqual({ enabled: false, reason: language.utility.manager.startPresetGone })
        db().taskPresets[2].temperature = 9
        expect(managerStartState('utility', { presetId: 'p3' })).toEqual({ enabled: false, reason: language.utility.manager.startDamaged })
    })

    test('T1.11: a blank persona is no persona', () => {
        db().taskPresets[2].persona = '   '

        expect(managerStartState('hybrid', { presetId: 'p3' }).enabled).toBe(false)
    })

    test('T1.11: a start that went through closes the manager and opens the screen on the preset', async () => {
        expect(await startFromManager('hybrid', { presetId: 'p1' })).toBe(true)

        expect(get(managerOpen)).toBe(false)
        expect(get(utilityOpen)).toBe(true)
        expect(utilitySelection.presetId).toBe('p1')
        expect(utilityConversation.mode).toBe('hybrid')
    })

    test('T1.11: a declined ask keeps the manager open and the screen closed', async () => {
        utilityConversation.turns.push({ role: 'user', content: 'typed here' } as never)
        h.confirm.mockResolvedValueOnce(false)

        expect(await startFromManager('utility', { presetId: 'p3' })).toBe(false)

        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(get(managerOpen)).toBe(true)
        expect(get(utilityOpen)).toBe(false)
    })

    test('T1.11: a disabled start asks nothing and changes nothing', async () => {
        expect(await startFromManager('hybrid', { presetId: 'p3' })).toBe(false)

        expect(h.confirm).not.toHaveBeenCalled()
        expect(get(managerOpen)).toBe(true)
        expect(get(utilityOpen)).toBe(false)
    })
})
