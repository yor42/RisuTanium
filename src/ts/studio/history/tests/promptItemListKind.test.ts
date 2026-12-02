// #707 stage a: the prompt item list value kind of the history engine. Every "which kind may this path carry" decision is
// the one `valueMatchesKind`; the list is refused on every other path and a non-list on the template path, deep equality
// ignores key order, `cloneValue` copies entries as plain JSON (holes and non-finite numbers become null) and leaves every
// other kind's results as they were, and a stored record never names the session-only template path.
import { describe, expect, test } from 'vitest'
import { cloneValue, isPromptItemList, typeofKind, valueMatchesKind, valuesEqual, type PromptTemplateEntry } from '../fieldAccess'
import { FIELD_SPECS } from '../fieldRegistry'
import { fieldValueEquals, isOpAllowedFor, parseOwnerRecord, type Op } from '../historyModel'
import { characterOwnerKey, chatOwnerKey, moduleOwnerKey, type StoredOwnerKey } from '../ownerPhase'
import { PRESET_707A_PATHS } from './presetPaths.test-helpers'

const PATH = 'presetPromptTemplate' as const

describe('T-a1: the kind and the stored-record boundary (compatibility guard)', () => {
    test('the path registers the promptItemList kind and no typeof', () => {
        expect(FIELD_SPECS[PATH].value).toBe('promptItemList')
        expect(typeofKind(PATH)).toBeNull()
        expect(PRESET_707A_PATHS).toEqual([PATH])
    })

    test('a list is accepted on the template path, a non-list is refused, and a list is refused on every other kind', () => {
        for (const value of [[], [{ type: 'plain' }], [null, true, [1, 2, 3], 'text', { type: 'x', nested: { a: [1] } }]]) {
            expect(valueMatchesKind(PATH, value), JSON.stringify(value)).toBe(true)
        }
        for (const value of ['x', 3, true, null, undefined, {}, { 0: 1, length: 1 }]) {
            expect(valueMatchesKind(PATH, value), String(JSON.stringify(value))).toBe(false)
        }
        const list = [{ type: 'plain' }]
        for (const path of ['presetMainPrompt', 'presetModelTools', 'presetBias', 'presetCustomFlags', 'presetTemperature', 'presetSendName'] as const) {
            expect(valueMatchesKind(path, list), path).toBe(false)
        }
    })

    test('an entry the codec refuses makes the list unreadable without throwing', () => {
        const cyclic: Record<string, unknown> = {}
        cyclic.self = cyclic
        expect(isPromptItemList([{ big: 1n }])).toBe(false)
        expect(isPromptItemList([cyclic])).toBe(false)
        expect(valueMatchesKind(PATH, [{ big: 1n }])).toBe(false)
        expect(isPromptItemList([{ type: 'plain' }])).toBe(true)
    })

    test('a stored record holding a set op on the template path is refused for every stored owner kind', () => {
        const op: Op = { op: 'set', path: PATH, before: { had: false }, after: { had: true, value: [] } }
        for (const kind of ['character', 'chat', 'module'] as const) {
            expect(isOpAllowedFor(kind, op), kind).toBe(false)
        }
    })

    // Records hand-built in the shape `parseOwnerRecord` reads (`ownerKey`, `touchedAt`, `done`, `undone`, `deleted`); the
    // real commit path is covered by the record suites. They read back unchanged, and the same record with one step on the session-only template path is refused whole.
    test('stored records of the three kinds parse as before, and a step on the template path refuses the record', () => {
        const set = (path: string, before: unknown, after: unknown) => ({ op: 'set', path, before, after })
        const step = (id: string, field: string, ops: unknown[]) => ({ id, at: 1, label: { kind: 'field', field }, ops })
        const cases: { key: StoredOwnerKey; steps: unknown[] }[] = [
            {
                key: characterOwnerKey('c1'),
                steps: [
                    step('p:1', 'desc', [set('desc', { had: true, value: 'a' }, { had: true, value: 'b' })]),
                    step('p:2', 'bias', [set('bias', { had: true, value: [['t', 1]] }, { had: true, value: [['t', 2]] })]),
                ],
            },
            { key: chatOwnerKey('c1', 'x'), steps: [step('p:1', 'note', [set('note', { had: false }, { had: true, value: 'n' })])] },
            { key: moduleOwnerKey('m1'), steps: [step('p:1', 'moduleName', [set('moduleName', { had: true, value: 'a' }, { had: true, value: 'b' })])] },
        ]
        for (const { key, steps } of cases) {
            const raw = { ownerKey: key, touchedAt: 4, done: steps, undone: [], deleted: [], restore: null }
            const parsed = parseOwnerRecord(JSON.parse(JSON.stringify(raw)), key)
            expect(parsed, key).not.toBeNull()
            expect(parsed?.done.map((each) => each.ops), key).toEqual(steps.map((each) => (each as { ops: unknown[] }).ops))
            const withTemplate = { ...raw, done: [...steps, step('p:9', 'presetPromptTemplate', [set(PATH, { had: false }, { had: true, value: [] })])] }
            expect(parseOwnerRecord(JSON.parse(JSON.stringify(withTemplate)), key), key).toBeNull()
        }
    })
})

describe('T-a5: deep equality and copies', () => {
    test('key order is ignored, one changed field is unequal, and an end range differs from zero', () => {
        expect(valuesEqual([{ a: 1, b: { c: [1, 2] } }], [{ b: { c: [1, 2] }, a: 1 }])).toBe(true)
        expect(valuesEqual([{ a: 1 }], [{ a: 2 }])).toBe(false)
        expect(valuesEqual([{ rangeEnd: 'end' }], [{ rangeEnd: 0 }])).toBe(false)
        expect(fieldValueEquals({ had: true, value: [{ a: 1, b: 2 }] }, { had: true, value: [{ b: 2, a: 1 }] })).toBe(true)
        expect(fieldValueEquals({ had: true, value: [{ a: 1 }] }, { had: false })).toBe(false)
    })

    test('every existing kind keeps its results (compatibility guard)', () => {
        expect(valuesEqual('a', 'a')).toBe(true)
        expect(valuesEqual(true, false)).toBe(false)
        expect(valuesEqual(1, 1)).toBe(true)
        expect(valuesEqual(['a', 'b'], ['a', 'b'])).toBe(true)
        expect(valuesEqual([1, 2], [1, 3])).toBe(false)
        expect(valuesEqual([['a', 1]], [['a', 1]])).toBe(true)
        expect(valuesEqual([['a', -0]], [['a', 0]])).toBe(true)
        expect(JSON.stringify([['a', -0]])).toBe(JSON.stringify([['a', 0]]))
        const bias: [string, number][] = [['x', -0], ['y', 2]]
        expect(valuesEqual(cloneValue(bias), bias)).toBe(true)
        expect(JSON.stringify(cloneValue(bias))).toBe(JSON.stringify(bias))
        expect(cloneValue(bias)).not.toBe(bias)
        expect(cloneValue(['a', 'b'])).toEqual(['a', 'b'])
        expect(cloneValue([1, 2.5])).toEqual([1, 2.5])
        expect(cloneValue('text')).toBe('text')
    })

    test('cloneValue copies entries as plain JSON: nested objects are fresh, holes and non-finite numbers become null', () => {
        const source: PromptTemplateEntry[] = [{ type: 'plain', nested: { list: [1, { a: 2 }] } }, null, true, [1, 2, 3], 'text']
        const copy = cloneValue(source)
        expect(copy).toEqual(source)
        expect((copy[0] as { nested: unknown }).nested).not.toBe((source[0] as { nested: unknown }).nested)
        const holey: unknown[] = [Number.NaN, 'a']
        holey[3] = 'z'
        const plain = cloneValue(holey as PromptTemplateEntry[])
        expect(plain).toEqual([null, 'a', null, 'z'])
        expect(2 in plain).toBe(true)
        expect(Number.NaN === plain[0]).toBe(false)
    })
})
