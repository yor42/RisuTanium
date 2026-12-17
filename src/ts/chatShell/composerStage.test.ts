import { describe, expect, test, vi } from 'vitest'

vi.mock('../../lang', () => ({ language: {
    chatShellStageWorking: 'Working', chatShellStagePrompt: 'Prompt', chatShellStageMemory: 'Memory', chatShellStageRequest: 'Request', chatShellStageReply: 'Reply',
    chatShellStageAuto: (stage: string) => `Auto: ${stage}`,
} }))

import { composerStageKey, composerStageLabel } from './composerStage'

describe('composerStage', () => {
    test('maps each pipeline stage to its key', () => {
        expect([1, 2, 3, 4].map(composerStageKey)).toEqual(['prompt', 'memory', 'request', 'reply'])
    })

    test('stage 0 and unknown stages read as working', () => {
        expect([0, 5, -1, Number.NaN].map(composerStageKey)).toEqual(['working', 'working', 'working', 'working'])
    })

    test('labels come from the language table, auto mode wraps the stage label', () => {
        expect([0, 1, 2, 3, 4, 9].map((stage) => composerStageLabel(stage, false))).toEqual(['Working', 'Prompt', 'Memory', 'Request', 'Reply', 'Working'])
        expect([0, 3].map((stage) => composerStageLabel(stage, true))).toEqual(['Auto: Working', 'Auto: Request'])
    })
})
