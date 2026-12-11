import { describe, expect, test } from 'vitest'
import type { SavedConversation } from 'src/ts/process/utility/conversations/conversationModel'
import type { TaskPreset } from 'src/ts/process/utility/taskPreset'
import { HYBRID_CHIP_LIMIT, HYBRID_RECENT_LIMIT, recentHybridRows, recentModeRows, taskPresetChips } from './homeHybrid'

// Saved conversations as the engine saves them; a placeholder has no turns array.
function conversation(id: string, mode: string, updatedAt: number): SavedConversation {
    return {
        id,
        record: { mode, workspaceId: null, preset: null, title: `t ${id}`, createdAt: 1, updatedAt },
        turns: [
            { id: `${id}u`, role: 'user', content: 'q', at: 1 },
            { id: `${id}a`, role: 'assistant', content: 'a', at: 2, state: 'done' },
        ],
    } as unknown as SavedConversation
}

const preset = (id: string, persona?: string): TaskPreset => ({ id, name: id, instructions: 'x', model: 'm', ...(persona === undefined ? {} : { persona }) }) as unknown as TaskPreset

describe('recentModeRows', () => {
    const saved = [
        ...[1, 2, 3, 4, 5, 6, 7].map((n) => conversation(`u${n}`, 'utility', n)),
        conversation('h1', 'hybrid', 100),
        conversation('h2', 'hybrid', 200),
        { id: 'ph', record: { mode: 'utility', updatedAt: 999 } } as unknown as SavedConversation,
    ]

    test('H1 NA: utility rows are the newest five of that mode, newest first, with placeholders skipped', () => {
        expect(HYBRID_RECENT_LIMIT).toBe(5)
        expect(recentModeRows(saved, new Set(), 'utility').map((row) => row.id)).toEqual(['u7', 'u6', 'u5', 'u4', 'u3'])
    })

    test('H1 NA: hybrid rows are only the hybrid ones, and the Hybrid wrapper agrees', () => {
        expect(recentModeRows(saved, new Set(), 'hybrid').map((row) => row.id)).toEqual(['h2', 'h1'])
        expect(recentHybridRows(saved, new Set())).toEqual(recentModeRows(saved, new Set(), 'hybrid'))
    })

    test('H1 NA: the input list is not mutated', () => {
        const copy = [...saved]
        recentModeRows(saved, new Set(), 'utility')
        expect(saved).toEqual(copy)
    })
})

describe('taskPresetChips', () => {
    test('H1 NA: the first four presets in list order, persona ones and non-persona ones alike', () => {
        const presets = [preset('p1', 'persona'), preset('p2'), preset('p3'), preset('p4'), preset('p5'), preset('p6')]
        expect(HYBRID_CHIP_LIMIT).toBe(4)
        expect(taskPresetChips(presets).map((p) => p.id)).toEqual(['p1', 'p2', 'p3', 'p4'])
    })

    test('H1 NA: fewer than the limit are all listed', () => {
        expect(taskPresetChips([preset('a')]).map((p) => p.id)).toEqual(['a'])
        expect(taskPresetChips([])).toEqual([])
    })
})
