// #706 stage e: the number list value kind of the history engine. Every "which kind may this path carry" decision is the
// one `valueMatchesKind`; a number list is refused on every other list kind and the other list kinds are refused on it,
// `cloneValue` copies number elements as numbers, and a stored record never names the session-only paths.
import { describe, expect, test } from 'vitest'
import { cloneValue, isNumberList, typeofKind, valueMatchesKind, valuesEqual } from '../fieldAccess'
import { FIELD_SPECS } from '../fieldRegistry'
import { parseOwnerRecord, type OwnerRecord } from '../historyModel'
import { characterOwnerKey, chatOwnerKey, moduleOwnerKey, type StoredOwnerKey } from '../ownerPhase'
import { PRESET_706E_PATHS } from './presetPaths.test-helpers'

const NUMBER_LIST = 'presetCustomFlags' as const
const ENABLE = 'presetEnableCustomFlags' as const

describe('P-e1a: valueMatchesKind accepts exactly the lists of finite numbers on a numberList path', () => {
    test('the path registers the numberList kind and no typeof', () => {
        expect(FIELD_SPECS[NUMBER_LIST].value).toBe('numberList')
        expect(typeofKind(NUMBER_LIST)).toBeNull()
    })

    test('empty and numeric lists are accepted, duplicates and unknown ids included', () => {
        for (const value of [[], [3], [3, 5], [3, 3, 5], [99, 11, 0, -1, 2.5]]) {
            expect(valueMatchesKind(NUMBER_LIST, value), JSON.stringify(value)).toBe(true)
        }
    })

    test('strings, non-finite numbers, nested arrays, bias rows, mixed arrays, objects and null are refused', () => {
        const refused: unknown[] = [
            ['x'],
            ['3'],
            [Number.NaN],
            [Number.POSITIVE_INFINITY],
            [Number.NEGATIVE_INFINITY],
            [[1]],
            [['a', 1]],
            [3, 'x'],
            [3, null],
            [3, undefined],
            'x',
            3,
            true,
            null,
            undefined,
            {},
            { 0: 3, length: 1 },
        ]
        for (const value of refused) {
            expect(valueMatchesKind(NUMBER_LIST, value), String(JSON.stringify(value))).toBe(false)
        }
    })

    test('isNumberList is the predicate the kind uses', () => {
        expect(isNumberList([1, 2])).toBe(true)
        expect(isNumberList(['1'])).toBe(false)
        expect(isNumberList([Number.NaN])).toBe(false)
    })
})

describe('P-e1b: the list kinds exclude one another, the empty list is valid in all of them', () => {
    test('a number list is refused on a text list and on a bias list', () => {
        expect(valueMatchesKind('presetModelTools', [1])).toBe(false)
        expect(valueMatchesKind('presetBias', [1])).toBe(false)
        expect(valueMatchesKind('presetBias', [[1, 2]])).toBe(false)
    })

    test('a string list and a bias list are refused on the number list', () => {
        expect(valueMatchesKind(NUMBER_LIST, ['a'])).toBe(false)
        expect(valueMatchesKind(NUMBER_LIST, [['a', 1]])).toBe(false)
    })

    test('the empty list is valid on every list kind', () => {
        for (const path of ['presetModelTools', 'presetBias', NUMBER_LIST] as const) {
            expect(valueMatchesKind(path, []), path).toBe(true)
        }
    })

    test('the enable switch is a plain boolean', () => {
        expect(valueMatchesKind(ENABLE, true)).toBe(true)
        expect(valueMatchesKind(ENABLE, [])).toBe(false)
        expect(valueMatchesKind(ENABLE, 1)).toBe(false)
    })
})

describe('P-e1c: cloneValue copies number elements as numbers', () => {
    test('a number list clones to an equal, distinct array of numbers', () => {
        const source = [1, 2, 99]
        const copy = cloneValue(source)
        expect(copy).toEqual([1, 2, 99])
        expect(copy).not.toBe(source)
        expect(copy.every((item) => typeof item === 'number')).toBe(true)
    })

    test('mutating the clone leaves the source alone, and the reverse', () => {
        const source = [1, 2]
        const copy = cloneValue(source)
        copy.push(3)
        expect(source).toEqual([1, 2])
        source.push(4)
        expect(copy).toEqual([1, 2, 3])
    })

    test('a text list and a bias list still clone as before', () => {
        const text = ['a', 'b']
        expect(cloneValue(text)).toEqual(['a', 'b'])
        expect(cloneValue(text)).not.toBe(text)
        const bias: [string, number][] = [['t', 5]]
        const copy = cloneValue(bias)
        expect(copy).toEqual([['t', 5]])
        expect(copy[0]).not.toBe(bias[0])
    })

    test('valuesEqual compares number lists structurally', () => {
        expect(valuesEqual([1, 2], [1, 2])).toBe(true)
        expect(valuesEqual([1, 2], [2, 1])).toBe(false)
        expect(valuesEqual([1], [1, 1])).toBe(false)
        expect(valuesEqual([], [])).toBe(true)
    })
})

describe('P-e1d: a stored record never names the session-only custom flag paths', () => {
    const read = (key: StoredOwnerKey, path: string, after: unknown): OwnerRecord | null =>
        parseOwnerRecord(
            { ownerKey: key, touchedAt: 4, done: [{ id: 'p:1', at: 1, label: { kind: 'field', field: path }, ops: [{ op: 'set', path, before: { had: false }, after: { had: true, value: after } }] }], undone: [], deleted: [], restore: null },
            key,
        )

    test('a character, chat or module record naming either path is refused whole (refusal half)', () => {
        for (const key of [characterOwnerKey('c1'), chatOwnerKey('c1', 'h1'), moduleOwnerKey('m1')]) {
            expect(read(key, NUMBER_LIST, [3]), `${key} list`).toBeNull()
            expect(read(key, ENABLE, true), `${key} enable`).toBeNull()
        }
    })

    test('a stored text step and a stored bias step still parse (compatibility guard, passes before and after)', () => {
        expect(read(characterOwnerKey('c1'), 'desc', 'new')).not.toBeNull()
        expect(read(characterOwnerKey('c1'), 'bias', [['a', 3]])).not.toBeNull()
    })

    test('both stage e paths are session-only: no holder', () => {
        for (const path of PRESET_706E_PATHS) {
            expect(FIELD_SPECS[path].holders, path).toEqual([])
        }
    })
})
