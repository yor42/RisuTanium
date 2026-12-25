/**
 * T-A2: the writers of the assistant memory. Containers are raw-seeded the way a later build, a restore or damage leaves them;
 * assistants are made by the real `createAssistant`. The mutants MA2 (a writer filters unreadable entries), MA3 (cap check
 * removed), MA20 (evict the oldest at a cap), MA21 (a v2 container rewritten), MA22 (a non-array member treated as empty),
 * MA24 (an unreadable recall count rewritten), MA28 (`removeAssistantMemory` asks `assistantAcceptsWork`) and MA30 (a cap
 * checked on a shrinking write) turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import type { Database } from 'src/ts/storage/database.svelte'
import { DBState } from '../../../../stores.svelte'
import { clearAssistantDeleting, markAssistantDeleting } from '../assistantModel'
import { createAssistant } from '../assistantStore'
import { MAX_CONTAINER_BYTES, MAX_NOTE_CODE_POINTS, MAX_NOTES, MAX_SUPPRESSIONS, readMemory } from '../memoryModel'
import {
    clearAssistantNotes, copyForgetMarks, createNote, deleteNote, editNote, leaveOutChatMessage, removeAssistantMemory, restoreChatMessage, setCasualMemory,
    setLegacyChoice, setNoteDisabled, suppressSource, unsuppressSource,
} from '../memoryStore'

let A = ''
let B = ''

function note(id: string, assistantId: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { v: 1, id, assistantId, audience: 'private', author: { kind: 'user' }, text: `text ${id}`, createdAt: 1, updatedAt: 1, ...extra }
}

function sup(assistantId: string, conversationId: string, rawHash: string): Record<string, unknown> {
    return { v: 1, assistantId, conversationId, rawHash, at: 1 }
}

function seed(container: unknown): void {
    DBState.db.utilityMemory = container as never
}

function stored(): unknown {
    return DBState.db.utilityMemory
}

function snapshot(): string {
    return JSON.stringify(DBState.db.utilityMemory)
}

beforeEach(() => {
    DBState.db = { taskPresets: [{ id: 'p-1', name: 'One' }] } as unknown as Database
    A = (createAssistant({ presetId: 'p-1', name: 'A' }) as { id: string }).id
    B = (createAssistant({ presetId: 'p-1', name: 'B' }) as { id: string }).id
})
afterEach(() => {
    clearAssistantDeleting(A)
    DBState.db = {} as unknown as Database
})

describe('createNote', () => {
    test('writes a v1 private note into a fresh container with a new id', () => {
        const result = createNote(A, 'likes tea', { kind: 'user' }, 7)
        expect(result.ok).toBe(true)
        const id = (result as { id: string }).id
        expect(stored()).toEqual({
            v: 1,
            notes: [{ v: 1, id, assistantId: A, audience: 'private', author: { kind: 'user' }, text: 'likes tea', createdAt: 7, updatedAt: 7 }],
        })
    })

    test('keeps unreadable entries, unknown keys and an unreadable recall count byte-identical', () => {
        const junk = { v: 2, id: 'future', assistantId: A, shape: ['x'] }
        seed({ v: 1, notes: [junk, 'text'], suppressed: [{ v: 9 }], legacyChats: { v: 2, choice: 'include' }, recallCount: 'many', future: { a: 1 } })
        expect(createNote(A, 'new').ok).toBe(true)
        const after = stored() as Record<string, unknown>
        expect((after.notes as unknown[]).slice(0, 2)).toEqual([junk, 'text'])
        expect((after.notes as unknown[]).length).toBe(3)
        expect(after.suppressed).toEqual([{ v: 9 }])
        expect(after.legacyChats).toEqual({ v: 2, choice: 'include' })
        expect(after.recallCount).toBe('many')
        expect(after.future).toEqual({ a: 1 })
    })

    test('a note over 2000 code points is refused with limit and nothing changes', () => {
        seed({ v: 1, notes: [note('n1', A)] })
        const before = snapshot()
        expect(createNote(A, 'x'.repeat(MAX_NOTE_CODE_POINTS + 1))).toEqual({ ok: false, reason: 'limit' })
        expect(snapshot()).toBe(before)
        expect(createNote(A, 'x'.repeat(MAX_NOTE_CODE_POINTS)).ok).toBe(true)
    })

    test('code points, not UTF-16 units, are counted', () => {
        expect(createNote(A, '😀'.repeat(MAX_NOTE_CODE_POINTS)).ok).toBe(true)
        expect(createNote(A, '😀'.repeat(MAX_NOTE_CODE_POINTS + 1))).toEqual({ ok: false, reason: 'limit' })
    })

    test('the 501st readable note is refused with limit and nothing is evicted', () => {
        seed({ v: 1, notes: Array.from({ length: MAX_NOTES }, (_, index) => note(`n${index}`, A)) })
        const before = snapshot()
        expect(createNote(A, 'one more')).toEqual({ ok: false, reason: 'limit' })
        expect(snapshot()).toBe(before)
    })

    test('unreadable entries do not count towards the note cap', () => {
        seed({ v: 1, notes: Array.from({ length: MAX_NOTES }, (_, index) => ({ v: 2, id: `u${index}` })) })
        expect(createNote(A, 'fits').ok).toBe(true)
    })

    test('a container that would pass 256 KiB is refused with limit and nothing changes', () => {
        const big = 'y'.repeat(MAX_NOTE_CODE_POINTS)
        const count = Math.ceil(MAX_CONTAINER_BYTES / MAX_NOTE_CODE_POINTS)
        seed({ v: 1, notes: [], future: Array.from({ length: count }, () => big) })
        const before = snapshot()
        expect(createNote(A, 'fits?')).toEqual({ ok: false, reason: 'limit' })
        expect(snapshot()).toBe(before)
    })

    test.each([
        ['a v2 container', { v: 2, notes: [] }],
        ['a v1 container with object notes', { v: 1, notes: { a: 1 } }],
        ['a v1 container with string suppressed', { v: 1, suppressed: 'x' }],
    ])('%s is refused with container and stays byte-identical', (_label, container) => {
        seed(container)
        const before = snapshot()
        expect(createNote(A, 'x')).toEqual({ ok: false, reason: 'container' })
        expect(snapshot()).toBe(before)
    })
})

describe('refusals by the assistant', () => {
    test('a deleting id refuses every note writer', () => {
        seed({ v: 1, notes: [note('n1', A)] })
        markAssistantDeleting(A)
        const before = snapshot()
        expect(createNote(A, 'x')).toEqual({ ok: false, reason: 'deleting' })
        expect(editNote(A, 'n1', 'y')).toEqual({ ok: false, reason: 'deleting' })
        expect(deleteNote(A, 'n1')).toEqual({ ok: false, reason: 'deleting' })
        expect(setNoteDisabled(A, 'n1', true)).toEqual({ ok: false, reason: 'deleting' })
        expect(clearAssistantNotes(A)).toEqual({ ok: false, reason: 'deleting' })
        expect(suppressSource(A, { conversationId: 'c', rawHash: 'h' })).toEqual({ ok: false, reason: 'deleting' })
        expect(unsuppressSource(A, 'c', 'h')).toEqual({ ok: false, reason: 'deleting' })
        expect(snapshot()).toBe(before)
    })

    test('an id that is no readable assistant is refused with absent', () => {
        expect(createNote('ghost', 'x')).toEqual({ ok: false, reason: 'absent' })
        expect(stored()).toBeUndefined()
    })

    test('removeAssistantMemory works on a deleting id', () => {
        seed({ v: 1, notes: [note('n1', A), note('n2', B)] })
        markAssistantDeleting(A)
        expect(removeAssistantMemory(A)).toEqual({ ok: true })
        expect((stored() as { notes: Array<{ id: string }> }).notes.map((entry) => entry.id)).toEqual(['n2'])
    })

    test('setLegacyChoice has no assistant to check', () => {
        markAssistantDeleting(A)
        expect(setLegacyChoice('include', 5).ok).toBe(true)
    })
})

describe('editNote, deleteNote, setNoteDisabled', () => {
    test('an edit keeps the author and unknown keys, sets edited and the time', () => {
        seed({ v: 1, notes: [note('n1', A, { future: 'k', author: { kind: 'assistant', assistantId: B } })] })
        expect(editNote(A, 'n1', 'new text', { kind: 'user' }, 9).ok).toBe(true)
        expect((stored() as { notes: unknown[] }).notes[0]).toEqual(
            note('n1', A, { future: 'k', author: { kind: 'assistant', assistantId: B }, text: 'new text', updatedAt: 9, edited: { by: { kind: 'user' }, at: 9 } }),
        )
    })

    test('a growing edit over 2000 code points is refused; a shrinking edit of an over-cap text is allowed', () => {
        const long = 'z'.repeat(MAX_NOTE_CODE_POINTS + 50)
        seed({ v: 1, notes: [note('n1', A, { text: 'short' }), note('n2', A, { text: long })] })
        const before = snapshot()
        expect(editNote(A, 'n1', long)).toEqual({ ok: false, reason: 'limit' })
        expect(snapshot()).toBe(before)
        expect(editNote(A, 'n2', 'z'.repeat(MAX_NOTE_CODE_POINTS + 10)).ok).toBe(true)
    })

    test('a note of another assistant is absent; an unreadable entry with the id is unreadable', () => {
        seed({ v: 1, notes: [note('n1', B), { v: 2, id: 'future', assistantId: A }] })
        const before = snapshot()
        expect(editNote(A, 'n1', 'x')).toEqual({ ok: false, reason: 'absent' })
        expect(deleteNote(A, 'n1')).toEqual({ ok: false, reason: 'absent' })
        expect(deleteNote(A, 'future')).toEqual({ ok: false, reason: 'unreadable' })
        expect(setNoteDisabled(A, 'future', true)).toEqual({ ok: false, reason: 'unreadable' })
        expect(editNote(A, 'nope', 'x')).toEqual({ ok: false, reason: 'absent' })
        expect(snapshot()).toBe(before)
    })

    test('deleteNote and setNoteDisabled copy every other entry through', () => {
        const junk = { v: 2, id: 'future' }
        seed({ v: 1, notes: [note('n1', A), junk, note('n2', A)] })
        expect(setNoteDisabled(A, 'n2', true).ok).toBe(true)
        expect((stored() as { notes: Array<Record<string, unknown>> }).notes[2].disabled).toBe(true)
        expect(setNoteDisabled(A, 'n2', false).ok).toBe(true)
        expect('disabled' in (stored() as { notes: Array<Record<string, unknown>> }).notes[2]).toBe(false)
        expect(deleteNote(A, 'n1').ok).toBe(true)
        expect((stored() as { notes: unknown[] }).notes).toEqual([junk, note('n2', A)])
    })

    test('writers refuse container on inert containers and absent on an absent one', () => {
        expect(deleteNote(A, 'n1')).toEqual({ ok: false, reason: 'absent' })
        seed({ v: 2, notes: [note('n1', A)] })
        const before = snapshot()
        expect(editNote(A, 'n1', 'x')).toEqual({ ok: false, reason: 'container' })
        expect(deleteNote(A, 'n1')).toEqual({ ok: false, reason: 'container' })
        expect(setNoteDisabled(A, 'n1', true)).toEqual({ ok: false, reason: 'container' })
        expect(clearAssistantNotes(A)).toEqual({ ok: false, reason: 'container' })
        expect(suppressSource(A, { conversationId: 'c', rawHash: 'h' })).toEqual({ ok: false, reason: 'container' })
        expect(unsuppressSource(A, 'c', 'h')).toEqual({ ok: false, reason: 'container' })
        expect(snapshot()).toBe(before)
    })
})

describe('clearAssistantNotes', () => {
    test('drops the readable notes of the assistant and keeps every other entry', () => {
        const junk = { v: 2, id: 'future', assistantId: A }
        seed({ v: 1, notes: [note('n1', A), note('n2', B), junk], suppressed: [sup(A, 'c', 'h')] })
        expect(clearAssistantNotes(A)).toEqual({ ok: true })
        const after = stored() as { notes: unknown[], suppressed: unknown[] }
        expect(after.notes).toEqual([note('n2', B), junk])
        expect(after.suppressed).toEqual([sup(A, 'c', 'h')])
    })
})

describe('suppressions', () => {
    test('suppress adds one record, is idempotent and matches on conversation and raw hash', () => {
        expect(suppressSource(A, { conversationId: 'c1', rawHash: 'h1', turnId: 't1' }, 4).ok).toBe(true)
        expect(suppressSource(A, { conversationId: 'c1', rawHash: 'h1', turnId: 't2' }, 5).ok).toBe(true)
        expect((stored() as { suppressed: unknown[] }).suppressed).toEqual([{ v: 1, assistantId: A, conversationId: 'c1', rawHash: 'h1', turnId: 't1', at: 4 }])
        expect(suppressSource(B, { conversationId: 'c1', rawHash: 'h1' }).ok).toBe(true)
        expect((stored() as { suppressed: unknown[] }).suppressed.length).toBe(2)
    })

    test('the 1001st readable suppression is refused with limit', () => {
        seed({ v: 1, suppressed: Array.from({ length: MAX_SUPPRESSIONS }, (_, index) => sup(A, 'c', `h${index}`)) })
        const before = snapshot()
        expect(suppressSource(A, { conversationId: 'c', rawHash: 'new' })).toEqual({ ok: false, reason: 'limit' })
        expect(snapshot()).toBe(before)
    })

    test('unsuppress removes exactly the matching record and keeps unreadable ones', () => {
        seed({ v: 1, suppressed: [sup(A, 'c', 'h'), { v: 3 }, sup(A, 'c', 'other')] })
        expect(unsuppressSource(A, 'c', 'h')).toEqual({ ok: true })
        expect((stored() as { suppressed: unknown[] }).suppressed).toEqual([{ v: 3 }, sup(A, 'c', 'other')])
    })
})

describe('setLegacyChoice', () => {
    test('stores the choice, replaces a readable one and keeps its unknown keys', () => {
        expect(setLegacyChoice('include', 3).ok).toBe(true)
        expect(stored()).toEqual({ v: 1, legacyChats: { v: 1, choice: 'include', at: 3 } })
        seed({ v: 1, legacyChats: { v: 1, choice: 'include', at: 3, future: 1 } })
        expect(setLegacyChoice('exclude', 4).ok).toBe(true)
        expect((stored() as { legacyChats: unknown }).legacyChats).toEqual({ v: 1, choice: 'exclude', at: 4, future: 1 })
    })

    test('over a {v: 2} choice it refuses unreadable and stays byte-identical', () => {
        seed({ v: 1, legacyChats: { v: 2, choice: 'include' }, notes: [note('n1', A)] })
        const before = snapshot()
        expect(setLegacyChoice('exclude')).toEqual({ ok: false, reason: 'unreadable' })
        expect(snapshot()).toBe(before)
    })

    test('over an inert container it refuses container and stays byte-identical', () => {
        seed({ v: 2 })
        const before = snapshot()
        expect(setLegacyChoice('exclude')).toEqual({ ok: false, reason: 'container' })
        expect(snapshot()).toBe(before)
    })

    test('a first choice that would pass 256 KiB is refused with limit', () => {
        const big = 'y'.repeat(MAX_NOTE_CODE_POINTS)
        seed({ v: 1, future: Array.from({ length: Math.ceil(MAX_CONTAINER_BYTES / MAX_NOTE_CODE_POINTS) + 1 }, () => big) })
        const before = snapshot()
        expect(setLegacyChoice('include')).toEqual({ ok: false, reason: 'limit' })
        expect(snapshot()).toBe(before)
    })
})

describe('removeAssistantMemory', () => {
    test('drops readable and unreadable entries carrying the id, keeps all others and the choice', () => {
        const otherJunk = { v: 2, id: 'other', assistantId: B }
        seed({
            v: 1,
            notes: [note('n1', A), note('n2', B), { v: 2, id: 'f1', assistantId: A }, otherJunk, 'text'],
            suppressed: [sup(A, 'c', 'h'), sup(B, 'c', 'h'), { v: 7, assistantId: A }],
            legacyChats: { v: 1, choice: 'include', at: 1 },
            recallCount: 'bad',
        })
        expect(removeAssistantMemory(A)).toEqual({ ok: true })
        expect(stored()).toEqual({
            v: 1,
            notes: [note('n2', B), otherJunk, 'text'],
            suppressed: [sup(B, 'c', 'h')],
            legacyChats: { v: 1, choice: 'include', at: 1 },
            recallCount: 'bad',
        })
    })

    test('an inert container is refused with container and left untouched', () => {
        seed({ v: 1, notes: { assistantId: A } })
        const before = snapshot()
        expect(removeAssistantMemory(A)).toEqual({ ok: false, reason: 'container' })
        expect(snapshot()).toBe(before)
    })

    test('an absent container is a success that writes nothing', () => {
        expect(removeAssistantMemory(A)).toEqual({ ok: true })
        expect(stored()).toBeUndefined()
    })
})

describe('a container already over a cap can always shrink', () => {
    function overCap(): unknown {
        const notes = Array.from({ length: MAX_NOTES + 20 }, (_, index) => note(`n${index}`, A, { text: 'q'.repeat(MAX_NOTE_CODE_POINTS) }))
        return {
            v: 1,
            notes,
            suppressed: Array.from({ length: MAX_SUPPRESSIONS + 5 }, (_, index) => sup(A, 'c', `h${index}`)),
        }
    }

    test('the raw seed is over every cap', () => {
        const state = readMemory(overCap())
        expect(JSON.stringify(overCap()).length).toBeGreaterThan(MAX_CONTAINER_BYTES)
        expect(state.kind === 'usable' && state.notes.length).toBe(MAX_NOTES + 20)
    })

    test('deleteNote, setNoteDisabled, unsuppressSource, clearAssistantNotes and removeAssistantMemory succeed', () => {
        seed(overCap())
        expect(deleteNote(A, 'n0').ok).toBe(true)
        expect(setNoteDisabled(A, 'n1', true).ok).toBe(true)
        expect(unsuppressSource(A, 'c', 'h0').ok).toBe(true)
        expect(editNote(A, 'n2', 'tiny').ok).toBe(true)
        expect(clearAssistantNotes(A).ok).toBe(true)
        expect((stored() as { notes: unknown[] }).notes).toEqual([])
        seed(overCap())
        markAssistantDeleting(A)
        expect(removeAssistantMemory(A)).toEqual({ ok: true })
        expect(stored()).toEqual({ v: 1, notes: [], suppressed: [] })
    })
})

describe('setCasualMemory', () => {
    test('on writes a record on an absent container and off over it keeps the record with on false', () => {
        expect(setCasualMemory(true, 5)).toEqual({ ok: true })
        expect(stored()).toEqual({ v: 1, casualChats: { v: 1, on: true, at: 5 } })
        expect(setCasualMemory(false, 6)).toEqual({ ok: true })
        expect(stored()).toEqual({ v: 1, casualChats: { v: 1, on: false, at: 6 } })
    })

    test('off over an absent value and an equal value change nothing', () => {
        expect(setCasualMemory(false)).toEqual({ ok: true })
        expect(stored()).toBeUndefined()
        seed({ v: 1, casualChats: { v: 1, on: true, at: 5 } })
        const before = snapshot()
        expect(setCasualMemory(true, 9)).toEqual({ ok: true })
        expect(snapshot()).toBe(before)
    })

    test('an unreadable value and an inert container are refused and kept', () => {
        seed({ v: 1, casualChats: { v: 2, on: true, at: 1 } })
        const before = snapshot()
        expect(setCasualMemory(true)).toEqual({ ok: false, reason: 'unreadable' })
        expect(setCasualMemory(false)).toEqual({ ok: false, reason: 'unreadable' })
        expect(snapshot()).toBe(before)
        seed({ v: 1, chatLeftOut: 'x' })
        const inert = snapshot()
        expect(setCasualMemory(true)).toEqual({ ok: false, reason: 'container' })
        expect(snapshot()).toBe(inert)
    })

    test('unknown keys of the container and of the record survive', () => {
        seed({ v: 1, future: { a: 1 }, casualChats: { v: 1, on: false, at: 1, extra: 2 } })
        expect(setCasualMemory(true, 7)).toEqual({ ok: true })
        expect(stored()).toEqual({ v: 1, future: { a: 1 }, casualChats: { v: 1, on: true, at: 7, extra: 2 } })
    })

    test('turning off succeeds on a container over the byte cap', () => {
        seed({ v: 1, notes: [note('n1', A, { text: 'q'.repeat(MAX_CONTAINER_BYTES) })], casualChats: { v: 1, on: true, at: 1 } })
        expect(setCasualMemory(false)).toEqual({ ok: true })
        expect((stored() as { casualChats: { on: boolean } }).casualChats.on).toBe(false)
    })
})

describe('leaveOutChatMessage and restoreChatMessage', () => {
    test('a first entry is stored with its optional turn id and a repeat is a no-op', () => {
        expect(leaveOutChatMessage({ conversationId: 'c1', rawHash: 'h1', turnId: 't1' }, 5)).toEqual({ ok: true })
        expect(stored()).toEqual({ v: 1, chatLeftOut: [{ v: 1, conversationId: 'c1', rawHash: 'h1', at: 5, turnId: 't1' }] })
        const before = snapshot()
        expect(leaveOutChatMessage({ conversationId: 'c1', rawHash: 'h1' }, 9)).toEqual({ ok: true })
        expect(snapshot()).toBe(before)
    })

    test('the list is capped on its own: unreadable entries do not count, suppressions do not count', () => {
        const entries = Array.from({ length: MAX_SUPPRESSIONS }, (_, index) => ({ v: 1, conversationId: 'c', rawHash: `h${index}`, at: 1 }))
        seed({ v: 1, suppressed: [sup(A, 'c', 'x')], chatLeftOut: [...entries, 'junk'] })
        const before = snapshot()
        expect(leaveOutChatMessage({ conversationId: 'c', rawHash: 'new' })).toEqual({ ok: false, reason: 'limit' })
        expect(snapshot()).toBe(before)
        seed({ v: 1, chatLeftOut: [...entries.slice(1), 'junk'] })
        expect(leaveOutChatMessage({ conversationId: 'c', rawHash: 'new' })).toEqual({ ok: true })
        seed({ v: 1, suppressed: Array.from({ length: MAX_SUPPRESSIONS }, (_, index) => sup(A, 'c', `s${index}`)), chatLeftOut: [] })
        expect(leaveOutChatMessage({ conversationId: 'c', rawHash: 'new' })).toEqual({ ok: true })
    })

    test('the shared container byte cap refuses a growing entry', () => {
        seed({ v: 1, notes: [note('n1', A, { text: 'q'.repeat(MAX_CONTAINER_BYTES) })] })
        expect(leaveOutChatMessage({ conversationId: 'c', rawHash: 'h' })).toEqual({ ok: false, reason: 'limit' })
    })

    test('an inert container is refused and kept', () => {
        seed({ v: 1, chatLeftOut: {} })
        const before = snapshot()
        expect(leaveOutChatMessage({ conversationId: 'c', rawHash: 'h' })).toEqual({ ok: false, reason: 'container' })
        expect(restoreChatMessage('c', 'h')).toEqual({ ok: false, reason: 'container' })
        expect(snapshot()).toBe(before)
    })

    test('restore removes only the matching readable entry, keeps unreadable ones, and never refuses on a cap', () => {
        const keep = { v: 1, conversationId: 'c2', rawHash: 'h1', at: 1 }
        seed({
            v: 1,
            notes: [note('n1', A, { text: 'q'.repeat(MAX_CONTAINER_BYTES) })],
            suppressed: [sup(A, 'c1', 'h1')],
            chatLeftOut: [{ v: 1, conversationId: 'c1', rawHash: 'h1', at: 1 }, keep, 'junk', { v: 2, conversationId: 'c1', rawHash: 'h1', at: 1 }],
        })
        expect(restoreChatMessage('c1', 'h1')).toEqual({ ok: true })
        const left = (stored() as { chatLeftOut: unknown[], suppressed: unknown[] })
        expect(left.chatLeftOut).toEqual([keep, 'junk', { v: 2, conversationId: 'c1', rawHash: 'h1', at: 1 }])
        expect(left.suppressed).toEqual([sup(A, 'c1', 'h1')])
    })

    test('removeAssistantMemory leaves the chat-keyed entries in place', () => {
        const entry = { v: 1, conversationId: 'c1', rawHash: 'h1', at: 1 }
        seed({ v: 1, suppressed: [sup(A, 'c1', 'h1')], chatLeftOut: [entry] })
        markAssistantDeleting(A)
        expect(removeAssistantMemory(A)).toEqual({ ok: true })
        expect(stored()).toEqual({ v: 1, suppressed: [], chatLeftOut: [entry] })
    })
})

describe('C-M1 copyForgetMarks', () => {
    const left = (conversationId: string, rawHash: string, extra: Record<string, unknown> = {}): Record<string, unknown> =>
        ({ v: 1, conversationId, rawHash, at: 1, ...extra })
    const members = (): { suppressed: unknown[], chatLeftOut: unknown[] } => stored() as { suppressed: unknown[], chatLeftOut: unknown[] }

    test('gives the copy every readable suppression and left-out entry of the original, whole, and no other change', () => {
        const unreadable = { v: 2, conversationId: 'c1', rawHash: 'future' }
        const original = [{ ...sup(A, 'c1', 'h1'), future: { kept: 1 }, turnId: 't1' }, sup(B, 'c2', 'h2'), unreadable]
        const originalLeft = [left('c1', 'h3', { future: 'x' }), left('c2', 'h4')]
        seed({ v: 1, suppressed: original, chatLeftOut: originalLeft, recallCount: 4 })

        expect(copyForgetMarks('c1', 'copy')).toEqual({ ok: true })

        expect(members().suppressed).toEqual([...original, { ...sup(A, 'copy', 'h1'), future: { kept: 1 }, turnId: 't1' }])
        expect(members().chatLeftOut).toEqual([...originalLeft, left('copy', 'h3', { future: 'x' })])
        expect((stored() as { recallCount: number }).recallCount).toBe(4)
    })

    test('a conversation with no marks, an absent container and an inert one change nothing', () => {
        seed({ v: 1, suppressed: [sup(A, 'c2', 'h1')] })
        const before = snapshot()
        expect(copyForgetMarks('c1', 'copy')).toEqual({ ok: true })
        expect(snapshot()).toBe(before)

        seed(undefined)
        expect(copyForgetMarks('c1', 'copy')).toEqual({ ok: true })
        expect(stored()).toBeUndefined()

        seed({ v: 1, suppressed: [sup(A, 'c1', 'h1')], chatLeftOut: {} })
        const inert = snapshot()
        expect(copyForgetMarks('c1', 'copy')).toEqual({ ok: false, reason: 'container' })
        expect(snapshot()).toBe(inert)
    })

    test('no cap stops it: the marks are added past the entry cap and past the byte cap', () => {
        seed({
            v: 1,
            suppressed: Array.from({ length: MAX_SUPPRESSIONS }, (_, index) => sup(A, 'c1', `s${index}`)),
            chatLeftOut: Array.from({ length: MAX_SUPPRESSIONS }, (_, index) => left('c1', `l${index}`)),
        })
        expect(copyForgetMarks('c1', 'copy')).toEqual({ ok: true })
        expect(members().suppressed).toHaveLength(2 * MAX_SUPPRESSIONS)
        expect(members().chatLeftOut).toHaveLength(2 * MAX_SUPPRESSIONS)

        seed({ v: 1, notes: [note('n1', A, { text: 'q'.repeat(MAX_CONTAINER_BYTES) })], chatLeftOut: [left('c1', 'h1')] })
        expect(copyForgetMarks('c1', 'copy')).toEqual({ ok: true })
        expect(members().chatLeftOut).toEqual([left('c1', 'h1'), left('copy', 'h1')])
    })
})
