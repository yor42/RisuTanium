/**
 * The Undo of a manual preset apply (`modulePresetUndo.ts`): a copy of the "before" set is written back only while the live
 * set is still set-equal to the "after" set; any later change makes it refuse and write nothing (MC-12065). The database is
 * a real `$state` object; the language table is a stand-in because the strings arrive in a later track.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('src/lang', () => ({
    language: {
        modulePresetUndone: 'UNDONE',
        modulePresetUndoRefused: 'REFUSED',
        modulePresetUndoFailed: 'FAILED',
    },
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = { db: { enabledModules: [] as string[] } }
    return { DBState: state } as unknown as typeof import('src/ts/stores.svelte')
})

import { DBState } from 'src/ts/stores.svelte'
import { modulePresetUndoAction } from '../modulePresetUndo'

beforeEach(() => {
    DBState.db.enabledModules = ['a', 'c']
})

describe('modulePresetUndoAction', () => {
    test('restores the set from before when the live set equals the applied set', async () => {
        DBState.db.enabledModules = ['b', 'a']
        const action = modulePresetUndoAction(['a', 'c'], ['a', 'b'])
        expect(action.failedText).toBe('FAILED')
        expect(await action.run()).toEqual({ ok: true, text: 'UNDONE' })
        expect(DBState.db.enabledModules).toEqual(['a', 'c'])
    })

    test('M21: refuses and writes nothing after a later toggle', async () => {
        DBState.db.enabledModules = ['a', 'b', 'z']
        const action = modulePresetUndoAction(['a', 'c'], ['a', 'b'])
        expect(await action.run()).toEqual({ ok: false, text: 'REFUSED' })
        expect(DBState.db.enabledModules).toEqual(['a', 'b', 'z'])
    })

    test('a second run refuses because the live set is then the before set', async () => {
        DBState.db.enabledModules = ['a', 'b']
        const action = modulePresetUndoAction(['a', 'c'], ['a', 'b'])
        expect((await action.run()).ok).toBe(true)
        expect(await action.run()).toEqual({ ok: false, text: 'REFUSED' })
        expect(DBState.db.enabledModules).toEqual(['a', 'c'])
    })

    test('M22: the restored array is a copy, not the held one, and later edits of the inputs do not leak in', async () => {
        const before = ['a', 'c']
        const after = ['a', 'b']
        const action = modulePresetUndoAction(before, after)
        before.push('leak')
        after.push('leak')
        DBState.db.enabledModules = ['a', 'b']
        await action.run()
        const restored = DBState.db.enabledModules
        expect(restored).toEqual(['a', 'c'])
        restored.push('later')
        DBState.db.enabledModules = ['a', 'b']
        await action.run()
        expect(DBState.db.enabledModules).toEqual(['a', 'c'])
    })

    test('two Undo actions have distinct ids', () => {
        expect(modulePresetUndoAction([], []).id).not.toBe(modulePresetUndoAction([], []).id)
    })
})
