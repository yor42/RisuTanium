/**
 * A workspace pick in a conversation bound to an assistant never changes the preset selection (T4.30): the assistant's preset
 * is the one the chat runs on, so the screen's selection must not drift to the workspace's remembered preset. The engine is
 * real (`pickUtilityWorkspace`, `setUtilityAssistant`, `utilityConversation`); only `DBState` is mocked. Workspaces carry a
 * remembered preset through their stored `config`, as the workspace writer leaves it.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { pickUtilityWorkspace } from 'src/lib/Utility/workspacePick'
import type { Database } from 'src/ts/storage/database.svelte'
import { DBState } from '../../../../stores.svelte'
import { createAssistant, setAssistantPersona } from '../../assistants/assistantStore'
import { newUtilityConversation, setUtilityMode, utilityConversation, utilitySelection } from '../../utilityConversation.svelte'
import { applyWorkspacePreset } from '../workspaceConfig'

function seed(): void {
    DBState.db = {
        taskPresets: [
            { id: 'p1', name: 'One', instructions: 'x', model: 'gpt4o' },
            { id: 'p2', name: 'Two', instructions: 'x', model: 'gpt4o' },
            { id: 'voice', name: 'Voice', instructions: 'x', model: 'gpt4o', persona: 'VOICE' },
        ],
        utilityWorkspaces: [{ id: 'w', name: 'W', createdAt: 1, files: [], config: { v: 1, presetId: 'p1' } }],
    } as unknown as Database
}

function makeAssistant(presetId: string): string {
    const made = createAssistant({ presetId })
    expect(made.ok).toBe(true)
    return (made as { id: string }).id
}

beforeEach(async () => {
    seed()
    utilityConversation.mode = 'utility'
    await newUtilityConversation(async () => true)
})

afterEach(() => {
    utilityConversation.mode = 'utility'
    DBState.db = {} as unknown as Database
})

describe('T4.30 (R): a workspace pick in a bound, empty chat leaves the selection at the assistant preset', () => {
    test('row 1, Utility: the workspace remembers p1, the assistant is on p2', () => {
        const id = makeAssistant('p2')
        utilityConversation.assistantId = id
        utilitySelection.presetId = 'p2'

        expect(pickUtilityWorkspace('w')).toBe('unchanged')

        expect(utilitySelection.presetId).toBe('p2')
        expect(utilityConversation.workspaceId).toBe('w')
    })

    test('row 2, Hybrid with an assistant-only persona: the selection stays on the assistant preset', () => {
        const id = makeAssistant('p2')
        expect(setAssistantPersona(id, 'ASSISTANT-VOICE').ok).toBe(true)
        expect(setUtilityMode('hybrid')).toBe(true)
        utilityConversation.assistantId = id
        utilitySelection.presetId = 'p2'

        expect(pickUtilityWorkspace('w')).toBe('unchanged')

        expect(utilitySelection.presetId).toBe('p2')
    })

    test('control: an unbound Utility chat applies the remembered preset', () => {
        utilitySelection.presetId = 'p2'

        expect(pickUtilityWorkspace('w')).toBe('applied')

        expect(utilitySelection.presetId).toBe('p1')
    })

    test('control: an unbound Hybrid chat on a persona preset keeps it (the existing Hybrid rule)', () => {
        expect(setUtilityMode('hybrid')).toBe(true)
        utilitySelection.presetId = 'voice'

        expect(pickUtilityWorkspace('w')).toBe('unchanged')

        expect(utilitySelection.presetId).toBe('voice')
    })
})

describe('applyWorkspacePreset with bound', () => {
    const config = { v: 1, presetId: 'p1' }

    test('a bound chat is unchanged before the missing-preset branch; an unbound one reports a missing preset', () => {
        const selection = { presetId: 'p2' }
        expect(applyWorkspacePreset({ config: { v: 1, presetId: 'gone' }, messageCount: 0, presetIds: ['p1', 'p2'], selection, bound: true })).toBe('unchanged')
        expect(applyWorkspacePreset({ config: { v: 1, presetId: 'gone' }, messageCount: 0, presetIds: ['p1', 'p2'], selection, bound: false })).toBe('preset-missing')
        expect(applyWorkspacePreset({ config, messageCount: 0, presetIds: ['p1', 'p2'], selection, bound: true })).toBe('unchanged')
        expect(selection.presetId).toBe('p2')
        expect(applyWorkspacePreset({ config, messageCount: 0, presetIds: ['p1', 'p2'], selection })).toBe('applied')
        expect(selection.presetId).toBe('p1')
    })
})
