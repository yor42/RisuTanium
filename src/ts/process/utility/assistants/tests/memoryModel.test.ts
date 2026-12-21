/**
 * T-A1: the lenient reader of the assistant memory container. Every fixture is raw JSON as a later build or damage would leave
 * it. The mutants MA1 (a note with another `v` reads) , MA22 (a non-array member read as empty) and MA25 (a choice without the
 * `v` check) turn these red.
 */
import { describe, expect, test } from 'vitest'
import { DEFAULT_RECALL_COUNT, memoryLeftOut, readMemory, readRecallCount } from '../memoryModel'

function note(extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { v: 1, id: 'n1', assistantId: 'a1', audience: 'private', author: { kind: 'user' }, text: 'likes tea', createdAt: 1, updatedAt: 1, ...extra }
}

function suppression(extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { v: 1, assistantId: 'a1', conversationId: 'c1', rawHash: 'h1', at: 2, ...extra }
}

function usable(stored: unknown) {
    const state = readMemory(stored)
    if (state.kind !== 'usable') {
        throw new Error(`expected usable, got ${state.kind}`)
    }
    return state
}

describe('readMemory container states', () => {
    test('an absent field is absent', () => {
        expect(readMemory(undefined)).toEqual({ kind: 'absent' })
    })

    test.each([
        ['a v2 container', { v: 2, notes: [note()] }],
        ['a container without v', { notes: [] }],
        ['null', null],
        ['an array', []],
        ['a string', 'x'],
        ['a v1 container with object notes', { v: 1, notes: { a: note() } }],
        ['a v1 container with string suppressed', { v: 1, suppressed: 'x' }],
        ['a v1 container with null notes', { v: 1, notes: null }],
    ])('%s is inert', (_label, stored) => {
        expect(readMemory(stored)).toEqual({ kind: 'inert' })
    })

    test('a v1 container without members is usable and empty', () => {
        const state = usable({ v: 1 })
        expect(state.notes).toEqual([])
        expect(state.suppressions).toEqual([])
        expect(state.choice).toEqual({ state: 'absent' })
        expect(state.recallCount).toBe(DEFAULT_RECALL_COUNT)
    })

    test('unknown keys of the container are not read and the stored object is returned as is', () => {
        const stored = { v: 1, future: { a: 1 }, notes: [note()] }
        expect(usable(stored).raw).toBe(stored)
    })
})

describe('readMemory notes', () => {
    test('a v1 note reads with its fields', () => {
        const view = usable({ v: 1, notes: [note({ disabled: true, extra: 1 })] }).notes[0]
        expect(view).toMatchObject({ readable: true, id: 'n1', assistantId: 'a1', disabled: true, index: 0 })
    })

    test.each([
        ['a v2 note', note({ v: 2 })],
        ['an empty id', note({ id: '' })],
        ['no assistantId', note({ assistantId: undefined })],
        ['another audience', note({ audience: 'shared' })],
        ['an unknown author kind', note({ author: { kind: 'robot' } })],
        ['an assistant author without an id', note({ author: { kind: 'assistant' } })],
        ['a non-string text', note({ text: 4 })],
        ['a non-finite time', note({ createdAt: Number.NaN })],
        ['a string time', note({ updatedAt: '1' })],
        ['a non-object entry', 'x'],
    ])('%s is unreadable and kept in the list', (_label, entry) => {
        const state = usable({ v: 1, notes: [entry, note({ id: 'n2' })] })
        expect(state.notes[0].readable).toBe(false)
        expect(state.notes[1].readable).toBe(true)
        expect(state.rawNotes[0]).toBe(entry)
    })

    test('an assistant author with an id reads', () => {
        expect(usable({ v: 1, notes: [note({ author: { kind: 'assistant', assistantId: 'a2' } })] }).notes[0].readable).toBe(true)
    })

    test('a repeated id reads only once, the later entry is unreadable', () => {
        const state = usable({ v: 1, notes: [note(), note({ text: 'again' })] })
        expect(state.notes.map((view) => view.readable)).toEqual([true, false])
    })
})

describe('readMemory suppressions and the choice', () => {
    test('a v1 suppression reads; an incomplete one does not', () => {
        const state = usable({ v: 1, suppressed: [suppression(), suppression({ rawHash: '' }), suppression({ v: 2 }), suppression({ at: 'x' })] })
        expect(state.suppressions.map((view) => view.readable)).toEqual([true, false, false, false])
    })

    test.each([
        ['include', { v: 1, choice: 'include', at: 3 }, { state: 'readable', choice: 'include' }],
        ['exclude', { v: 1, choice: 'exclude', at: 3 }, { state: 'readable', choice: 'exclude' }],
    ])('a %s choice reads', (_label, stored, expected) => {
        expect(usable({ v: 1, legacyChats: stored }).choice).toMatchObject(expected)
    })

    test.each([
        ['v 2', { v: 2, choice: 'include', at: 3 }],
        ['an unknown choice', { v: 1, choice: 'maybe', at: 3 }],
        ['no v', { choice: 'include' }],
        ['a string', 'include'],
        ['null', null],
    ])('a choice with %s reads unreadable', (_label, stored) => {
        expect(usable({ v: 1, legacyChats: stored }).choice).toEqual({ state: 'unreadable' })
    })
})

describe('readRecallCount', () => {
    test.each([[1, 1], [8, 8], [32, 32], [5, 5]])('%s reads as %s', (stored, expected) => {
        expect(readRecallCount(stored)).toBe(expected)
    })

    test.each([[0], [33], [2.5], ['5'], [null], [undefined], [Number.NaN], [-1]])('%s reads as 8', (stored) => {
        expect(readRecallCount(stored)).toBe(8)
    })

    test('the container exposes the read count and keeps the stored value', () => {
        const stored = { v: 1, recallCount: 99 }
        expect(usable(stored).recallCount).toBe(8)
        expect(stored.recallCount).toBe(99)
    })
})

describe('memoryLeftOut', () => {
    test('absent and empty containers name nothing', () => {
        expect(memoryLeftOut({})).toEqual({ count: 0, unreadable: 0 })
        expect(memoryLeftOut({ utilityMemory: { v: 1 } })).toEqual({ count: 0, unreadable: 0 })
    })

    test('counts every stored note entry and the unreadable ones', () => {
        expect(memoryLeftOut({ utilityMemory: { v: 1, notes: [note(), note({ id: 'n2', v: 2 }), 'junk'] } })).toEqual({ count: 3, unreadable: 2 })
    })

    test('an unreadable-only list is still named', () => {
        expect(memoryLeftOut({ utilityMemory: { v: 1, notes: [note({ v: 2 })] } })).toEqual({ count: 1, unreadable: 1 })
    })

    test('an inert container counts as one unreadable', () => {
        expect(memoryLeftOut({ utilityMemory: { v: 2, notes: [note()] } })).toEqual({ count: 1, unreadable: 1 })
        expect(memoryLeftOut({ utilityMemory: { v: 1, notes: { a: note() } } })).toEqual({ count: 1, unreadable: 1 })
    })

    test('the choice, the recall count and the suppressions are not named', () => {
        const stored = { v: 1, legacyChats: { v: 1, choice: 'include', at: 1 }, recallCount: 4, suppressed: [suppression()] }
        expect(memoryLeftOut({ utilityMemory: stored })).toEqual({ count: 0, unreadable: 0 })
    })
})

describe('casualChats and chatLeftOut', () => {
    const left = (extra: Record<string, unknown> = {}) => ({ v: 1, conversationId: 'c1', rawHash: 'h1', at: 3, ...extra })

    test('absent keys read off and empty; a raw older container stays usable', () => {
        const state = usable({ v: 1, notes: [note()], suppressed: [suppression()], legacyChats: { v: 1, choice: 'include', at: 1 } })
        expect(state.casual).toEqual({ state: 'absent' })
        expect(state.leftOut).toEqual([])
        expect(state.rawLeftOut).toEqual([])
    })

    test('a readable casual record reads with its switch, and its unknown keys stay in the record', () => {
        const record = { v: 1, on: true, at: 4, future: 1 }
        expect(usable({ v: 1, casualChats: record }).casual).toEqual({ state: 'readable', on: true, record })
    })

    test.each([
        ['another v', { v: 2, on: true, at: 1 }],
        ['a string switch', { v: 1, on: 'yes', at: 1 }],
        ['no timestamp', { v: 1, on: true }],
        ['null', null],
        ['an array', []],
        ['a string', 'on'],
    ])('a casual member with %s reads unreadable', (_label, stored) => {
        expect(usable({ v: 1, casualChats: stored }).casual).toEqual({ state: 'unreadable' })
    })

    test('a non-array chatLeftOut makes the container inert', () => {
        for (const stored of [{}, 'x', null, 7]) {
            expect(readMemory({ v: 1, chatLeftOut: stored })).toEqual({ kind: 'inert' })
        }
    })

    test('an unreadable chatLeftOut entry is viewed unreadable and kept in the raw list', () => {
        const stored = { v: 1, chatLeftOut: [left(), left({ v: 2 }), 'junk', left({ conversationId: '' })] }
        const state = usable(stored)
        expect(state.leftOut.map((view) => view.readable)).toEqual([true, false, false, false])
        expect(state.rawLeftOut).toBe(stored.chatLeftOut)
    })

    test('the left-out and casual members are not named by the .bin note summary', () => {
        expect(memoryLeftOut({ utilityMemory: { v: 1, casualChats: { v: 1, on: true, at: 1 }, chatLeftOut: [left()] } })).toEqual({ count: 0, unreadable: 0 })
    })
})
