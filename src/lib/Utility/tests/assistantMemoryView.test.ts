/**
 * T-2d: the per-assistant memory view and `capHit`. Notes come from the real writers; newer-build entries are raw JSON. The
 * mutants M12 (unreadable entries of every assistant counted), M21 (`capHit` names the size cap for a full note count), the F10
 * mutant (the profile count taken from this assistant only), M25 (search case-sensitive) and M23 (unbounded page) turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import type { Database } from 'src/ts/storage/database.svelte'
import { DBState } from '../../../ts/stores.svelte'
import { createAssistant, setAssistantMemory } from '../../../ts/process/utility/assistants/assistantStore'
import { MAX_NOTE_CODE_POINTS, MAX_NOTES } from '../../../ts/process/utility/assistants/memoryModel'
import { createNote, editNote, setNoteDisabled, suppressSource } from '../../../ts/process/utility/assistants/memoryStore'
import { NOTES_PAGE, capHit, filterNotes, nextPageCount, pageOf, readView } from '../memory/assistantMemoryView'

let A = ''
let B = ''

function raw(container: unknown): void {
    DBState.db.utilityMemory = container as never
}

function rawNote(id: string, assistantId: string, text = 't'): Record<string, unknown> {
    return { v: 1, id, assistantId, audience: 'private', author: { kind: 'user' }, text, createdAt: 1, updatedAt: 1 }
}

beforeEach(() => {
    DBState.db = { taskPresets: [{ id: 'p-1', name: 'One' }] } as unknown as Database
    A = (createAssistant({ presetId: 'p-1', name: 'A' }) as { id: string }).id
    B = (createAssistant({ presetId: 'p-1', name: 'B' }) as { id: string }).id
})
afterEach(() => {
    DBState.db = {} as unknown as Database
})

describe('readView', () => {
    test('an absent container gives an empty view and the flag', () => {
        expect(readView(A)).toMatchObject({ container: 'absent', answer: 'absent', choice: null, notes: [], suppressions: [], profileNotes: 0, on: false })
        setAssistantMemory(A, true)
        expect(readView(A).on).toBe(true)
        expect(readView('nobody').on).toBe(false)
    })

    test('an inert container is reported and shows nothing', () => {
        raw({ v: 2, notes: [rawNote('n', A)] })
        expect(readView(A)).toMatchObject({ container: 'inert', notes: [], unreadableNotes: 0 })
    })

    test("only this assistant's readable notes and suppressions are listed", () => {
        createNote(A, 'a1')
        createNote(B, 'b1')
        createNote(A, 'a2')
        suppressSource(A, { conversationId: 'c1', rawHash: 'h1' })
        suppressSource(B, { conversationId: 'c2', rawHash: 'h2' })
        const view = readView(A)
        expect(view.notes.map((note) => note.record?.text)).toEqual(['a1', 'a2'])
        expect(view.suppressions.map((entry) => entry.record?.conversationId)).toEqual(['c1'])
        expect(view.profileNotes).toBe(3)
        expect(view.container).toBe('usable')
    })

    test('unreadable entries are counted only when they carry this assistant id (M12)', () => {
        raw({
            v: 1,
            notes: [
                rawNote('ok', A),
                { v: 2, id: 'f1', assistantId: A },
                { v: 2, id: 'f2', assistantId: B },
                'junk',
                { ...rawNote('dup', A), id: 'ok' },
            ],
            suppressed: [{ v: 2, assistantId: A }, { v: 2, assistantId: B }, 5],
        })
        const view = readView(A)
        expect(view.notes).toHaveLength(1)
        expect(view.unreadableNotes).toBe(2)
        expect(view.unreadableSuppressions).toBe(1)
        expect(readView(B).unreadableNotes).toBe(1)
    })

    test('the answer state and value come from the reader', () => {
        raw({ v: 1, legacyChats: { v: 1, choice: 'exclude', at: 1 } })
        expect(readView(A)).toMatchObject({ answer: 'readable', choice: 'exclude' })
        raw({ v: 1, legacyChats: { v: 2, choice: 'include' } })
        expect(readView(A)).toMatchObject({ answer: 'unreadable', choice: null })
        raw({ v: 1 })
        expect(readView(A)).toMatchObject({ answer: 'absent', choice: null })
    })
})

describe('capHit', () => {
    test('a text over the length cap is a length hit, before the note count and the size', () => {
        const view = readView(A)
        expect(capHit(view, 'add', 'x'.repeat(MAX_NOTE_CODE_POINTS + 1))).toBe('length')
        expect(capHit(view, 'edit', 'x'.repeat(MAX_NOTE_CODE_POINTS + 1))).toBe('length')
        expect(capHit({ ...view, profileNotes: MAX_NOTES }, 'add', 'x'.repeat(MAX_NOTE_CODE_POINTS + 1))).toBe('length')
    })

    test('a text of exactly the length cap is not a length hit', () => {
        const view = readView(A)
        expect(capHit(view, 'add', 'x'.repeat(MAX_NOTE_CODE_POINTS))).not.toBe('length')
        expect(capHit(view, 'edit', 'x'.repeat(MAX_NOTE_CODE_POINTS))).not.toBe('length')
    })

    test('a full profile note count on an add is a notes hit; on an edit it is a size hit (M21)', () => {
        const view = { ...readView(A), profileNotes: MAX_NOTES }
        expect(capHit(view, 'add', 'short')).toBe('notes')
        expect(capHit(view, 'add')).toBe('notes')
        expect(capHit(view, 'edit', 'short')).toBe('size')
    })

    test('otherwise a size hit', () => {
        expect(capHit(readView(A), 'add', 'short')).toBe('size')
    })

    test('the note count is profile-wide: 500 notes split over two assistants fill the cap for each (F10)', () => {
        raw({ v: 1, notes: [...Array.from({ length: 250 }, (_, index) => rawNote(`a${index}`, A)), ...Array.from({ length: 250 }, (_, index) => rawNote(`b${index}`, B))] })
        const viewA = readView(A)
        expect(viewA.notes).toHaveLength(250)
        expect(viewA.profileNotes).toBe(MAX_NOTES)
        expect(capHit(viewA, 'add', 'one more')).toBe('notes')
        expect(createNote(A, 'one more')).toEqual({ ok: false, reason: 'limit' })
        expect(capHit(readView(B), 'add', 'one more')).toBe('notes')
    })

    test('an unreadable entry does not count against the note cap', () => {
        raw({ v: 1, notes: [...Array.from({ length: 499 }, (_, index) => rawNote(`a${index}`, A)), { v: 2 }] })
        expect(readView(A).profileNotes).toBe(499)
        expect(createNote(A, 'fits').ok).toBe(true)
    })

    test('capHit agrees with the writer: an edit growing past the length is length, an add at the cap is notes', () => {
        const made = createNote(A, 'short') as { id: string }
        expect(editNote(A, made.id, 'x'.repeat(MAX_NOTE_CODE_POINTS + 1))).toEqual({ ok: false, reason: 'limit' })
        expect(capHit(readView(A), 'edit', 'x'.repeat(MAX_NOTE_CODE_POINTS + 1))).toBe('length')
    })
})

describe('filterNotes and paging', () => {
    test('search ignores case and surrounding blanks, and matches the note text only', () => {
        createNote(A, 'Prefers METRIC units')
        createNote(A, 'Likes tea')
        const view = readView(A)
        expect(filterNotes(view, 'metric', 'all').map((note) => note.record?.text)).toEqual(['Prefers METRIC units'])
        expect(filterNotes(view, '  TEA ', 'all')).toHaveLength(1)
        expect(filterNotes(view, '', 'all')).toHaveLength(2)
        expect(filterNotes(view, 'zzz', 'all')).toHaveLength(0)
    })

    test('All, Active and Turned off', () => {
        const first = createNote(A, 'one') as { id: string }
        createNote(A, 'two')
        setNoteDisabled(A, first.id, true)
        const view = readView(A)
        expect(filterNotes(view, '', 'all')).toHaveLength(2)
        expect(filterNotes(view, '', 'active').map((note) => note.record?.text)).toEqual(['two'])
        expect(filterNotes(view, '', 'off').map((note) => note.record?.text)).toEqual(['one'])
        expect(filterNotes(view, 'one', 'active')).toHaveLength(0)
    })

    test('the page is 50 rows and grows by 50; a zero or negative count gives none', () => {
        const rows = Array.from({ length: 120 }, (_, index) => index)
        expect(NOTES_PAGE).toBe(50)
        expect(pageOf(rows, NOTES_PAGE)).toHaveLength(50)
        expect(pageOf(rows, nextPageCount(NOTES_PAGE))).toHaveLength(100)
        expect(pageOf(rows, nextPageCount(nextPageCount(NOTES_PAGE)))).toHaveLength(120)
        expect(pageOf(rows, 0)).toHaveLength(0)
        expect(pageOf(rows, -5)).toHaveLength(0)
    })
})
