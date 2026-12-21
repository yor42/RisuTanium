/**
 * `selectedCharacterMismatch` decides whether a single-character write targets
 * the character the page has selected: two ids that are both present must be
 * the same id (text and numbers compared by their text form), and a missing id
 * on either side leaves nothing to compare.
 *
 * `databaseWriteProblem` refuses a `pluginV2` write that the save codec would
 * refuse, whatever other keys the write carries.
 *
 * Title labels: (R) marks a case that fails against a check that never refuses;
 * (G) marks a case that passes with or without the check.
 */
import { describe, test, expect } from 'vitest'
import { databaseWriteProblem, selectedCharacterMismatch } from '../characterWriteCheck'

describe('selectedCharacterMismatch', () => {
    test('(R) two present ids that differ are a mismatch with a message', () => {
        const problem = selectedCharacterMismatch({ chaId: 'a' }, { chaId: 'b' })
        expect(typeof problem).toBe('string')
        expect(problem).toMatch(/not the selected character/i)
        expect(problem).toMatch(/nothing was written/i)
    })

    test('(R) a number and a different text id are a mismatch', () => {
        expect(selectedCharacterMismatch({ chaId: 8 }, { chaId: '7' })).not.toBeNull()
    })

    test('(G) the same id is accepted', () => {
        expect(selectedCharacterMismatch({ chaId: 'a' }, { chaId: 'a' })).toBeNull()
    })

    test('(G) a number and the same id as text are the same id', () => {
        expect(selectedCharacterMismatch({ chaId: 7 }, { chaId: '7' })).toBeNull()
        expect(selectedCharacterMismatch({ chaId: '7' }, { chaId: 7 })).toBeNull()
    })

    test.each([
        ['undefined', undefined],
        ['null', null],
        ['an empty string', ''],
        ['zero', 0],
    ])('(G) an incoming id that is %s has nothing to compare', (_label, missing) => {
        expect(selectedCharacterMismatch({ chaId: missing }, { chaId: 'b' })).toBeNull()
    })

    test.each([
        ['undefined', undefined],
        ['null', null],
        ['an empty string', ''],
    ])('(G) a replaced id that is %s has nothing to compare', (_label, missing) => {
        expect(selectedCharacterMismatch({ chaId: 'a' }, { chaId: missing })).toBeNull()
    })

    test('(G) a replaced value that is not a character has nothing to compare', () => {
        expect(selectedCharacterMismatch({ chaId: 'a' }, undefined)).toBeNull()
        expect(selectedCharacterMismatch({ chaId: 'a' }, 5)).toBeNull()
    })

    test('(G) an incoming value that is not a character has nothing to compare', () => {
        expect(selectedCharacterMismatch(5, { chaId: 'b' })).toBeNull()
    })

    test('(R) the same unusable id held by the slot is accepted, another unusable id is a mismatch', () => {
        expect(selectedCharacterMismatch({ chaId: 'config' }, { chaId: 'config' })).toBeNull()
        expect(selectedCharacterMismatch({ chaId: 'preset' }, { chaId: 'config' })).not.toBeNull()
    })
})

describe('databaseWriteProblem and pluginV2', () => {
    const live = { characters: [] as unknown[] }

    test.each<[string, unknown]>([
        ['an object', {}],
        ['a string', 'x'],
        ['a list with a number entry', [1]],
        ['a list with a Date entry', [new Date(0)]],
        ['a list with a bigint entry', [1n]],
        ['a list with a null entry', [null]],
        ['a list with a list entry', [[]]],
    ])('(R) a pluginV2 that is %s is refused with a reason naming pluginV2', (_label, pluginV2) => {
        expect(databaseWriteProblem(live, { pluginV2 })).toEqual(expect.stringMatching(/pluginV2/))
    })

    test('(R) a cyclic pluginV2 entry is refused', () => {
        const entry: Record<string, unknown> = { name: 'p' }
        entry.self = entry
        expect(databaseWriteProblem(live, { pluginV2: [entry] })).toEqual(expect.stringMatching(/pluginV2/))
    })

    test('(R) a pluginV2 that is not a list is refused when characters and modules ride along', () => {
        expect(databaseWriteProblem(live, { characters: [], modules: [], pluginV2: {} })).toEqual(expect.stringMatching(/pluginV2/))
    })

    test('(R) a pluginV2 that is not a list is refused beside a modules list', () => {
        expect(databaseWriteProblem(live, { modules: [], pluginV2: {} })).toEqual(expect.stringMatching(/pluginV2/))
    })

    test('(G) a modules value that is not a list is still refused whatever pluginV2 holds', () => {
        expect(databaseWriteProblem(live, { modules: {}, pluginV2: [] })).toBe('modules must be a list.')
    })

    test.each<[string, Record<string, unknown>]>([
        ['undefined', { pluginV2: undefined }],
        ['null', { pluginV2: null }],
        ['an empty list', { pluginV2: [] }],
        ['a list of plugin objects', { pluginV2: [{ name: 'p', script: '' }] }],
        ['a sparse list', { pluginV2: [, { name: 'p' }] }],
        ['a modules list beside a valid list', { modules: [], pluginV2: [{ name: 'p' }] }],
        ['no pluginV2 key', { modules: [] }],
    ])('(G) %s is accepted, as the save codec accepts it', (_label, write) => {
        expect(databaseWriteProblem(live, write)).toBeNull()
    })
})
