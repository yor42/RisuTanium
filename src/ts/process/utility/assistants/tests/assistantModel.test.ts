/**
 * T1: the lenient reader of the Hybrid assistants (guard for a new API: there is no earlier behaviour to fail). The fixtures are
 * records a later build could write: a newer version, nested extras, a repeated id, a container that is not a list, a numeric
 * default. Nothing here may throw, and reading never changes what is stored.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { assistantsLeftOut, findAssistantIn, readAssistants } from '../assistantModel'

const A = { v: 1, id: 'a-1', presetId: 'p-1', name: 'Helper', memory: true, future: { deep: [1, { x: 2 }] } }
const B = { v: 1, id: 'a-2', presetId: 'p-1' }
const NEWER = { v: 2, id: 'a-3', presetId: 'p-3', extra: { nested: [1] } }

describe('readAssistants', () => {
    test('a readable record keeps its fields; a name that is not a string reads as none and memory reads false unless boolean', () => {
        const [view] = readAssistants([A])
        expect(view).toMatchObject({ readable: true, id: 'a-1', presetId: 'p-1', name: 'Helper', memory: true, index: 0 })
        const [odd] = readAssistants([{ v: 1, id: 'x', presetId: 'p', name: 7, memory: 'yes' }])
        expect(odd).toMatchObject({ readable: true, name: null, memory: false })
    })

    test('records of another version, without ids or with the wrong shapes are unreadable and never throw', () => {
        const stored = [NEWER, { v: 1, presetId: 'p' }, { v: 1, id: '', presetId: 'p' }, { v: 1, id: 'a' }, { v: 1, id: 7, presetId: 'p' }, 5, null, 'text', [A], undefined]
        const views = readAssistants(stored)
        expect(views).toHaveLength(stored.length)
        expect(views.every((view) => !view.readable)).toBe(true)
        expect(views.map((view) => view.raw)).toEqual(stored)
    })

    test('for a repeated id the first readable record wins and the later one reads as unreadable', () => {
        const views = readAssistants([A, { ...B, id: 'a-1' }, B])
        expect(views.map((view) => view.readable)).toEqual([true, false, true])
        expect(findAssistantIn([A, { ...B, id: 'a-1' }], 'a-1')?.index).toBe(0)
    })

    test('a container that is not an array gives no views', () => {
        for (const stored of [{ v: 9, rows: [A] }, 'x', 3, null, undefined]) {
            expect(readAssistants(stored)).toEqual([])
        }
    })

    test('reading leaves the stored list as it was', () => {
        const stored = [A, NEWER, 5]
        const before = JSON.stringify(stored)
        readAssistants(stored)
        expect(JSON.stringify(stored)).toBe(before)
    })
})

describe('findAssistantIn', () => {
    test('resolves by the exact id only, never by name, preset or position', () => {
        const stored = [A, B]
        expect(findAssistantIn(stored, 'a-2')?.index).toBe(1)
        expect(findAssistantIn(stored, 'Helper')).toBeUndefined()
        expect(findAssistantIn(stored, 'p-1')).toBeUndefined()
        expect(findAssistantIn(stored, '0')).toBeUndefined()
        expect(findAssistantIn(stored, 'A-1')).toBeUndefined()
    })

    test('an unreadable record with a matching id is not found', () => {
        expect(findAssistantIn([{ ...NEWER, id: 'a-9' }], 'a-9')).toBeUndefined()
    })
})

describe('assistantsLeftOut', () => {
    const presetName = (id: string): string | undefined => (id === 'p-1' ? 'Story preset' : undefined)

    test('labels are the name, else the preset name, else the position; unreadable records count', () => {
        const out = assistantsLeftOut([A, B, NEWER, { v: 1, id: 'z', presetId: 'gone' }, 5], presetName)
        expect(out.names).toEqual(['Helper', 'Story preset', '#3', '#4', '#5'])
        expect(out.unreadable).toBe(2)
    })

    test('an all-unreadable list and a container that is not an array are still named', () => {
        expect(assistantsLeftOut([5, null], presetName)).toEqual({ names: ['#1', '#2'], unreadable: 2 })
        expect(assistantsLeftOut({ v: 9 }, presetName)).toEqual({ names: ['#1'], unreadable: 1 })
    })

    test('an absent field and an empty list name nothing', () => {
        expect(assistantsLeftOut(undefined, presetName)).toEqual({ names: [], unreadable: 0 })
        expect(assistantsLeftOut([], presetName)).toEqual({ names: [], unreadable: 0 })
    })
})
