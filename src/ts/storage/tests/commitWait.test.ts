/**
 * The wait helpers moved to storage/commitWait; the plugin import's old path stays a re-export (A1-T31). Compatibility guard: it
 * passes before and after the move only if both paths name the same functions, so a copy that drifted would fail here.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('../../globalApi.svelte', () => ({
    afterNextSaveCommit: vi.fn(),
    getCommittedSaveMarkCount: vi.fn(() => 0),
    getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => {}),
    requestSaveNow: vi.fn(),
}))
vi.mock('../../studio/edit/saveAck.svelte', () => ({
    ACK_BOUND_MS: 30_000,
    ACK_CEILING_MS: 120_000,
}))

import * as moved from '../commitWait'
import * as shim from '../../pluginImport/commitWait'

describe('storage/commitWait and the plugin import shim', () => {
    test('the shim re-exports every runtime export of the moved module, by identity', () => {
        const names = Object.keys(moved).sort()
        expect(names).toEqual(['nextCommitOrExit', 'productionRunCommitDeps', 'saveAndWait', 'waitRounds'])
        expect(Object.keys(shim).sort()).toEqual(names)
        for (const name of names) {
            expect((shim as Record<string, unknown>)[name]).toBe((moved as Record<string, unknown>)[name])
        }
    })
})