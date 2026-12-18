/**
 * The pure checklist module: the read rule of a stored value (T20), the rules an update must meet (T4 at unit level)
 * and the bounded text the prompt block shows (T9b). All rows are guards of the new module; none can run on a base
 * without it, so their evidence is the mutants they kill.
 */
import { describe, test, expect } from 'vitest'
import {
    readChecklist, checklistJson, validateChecklistArgs, shownChecklist, checklistLines, checklistPromptBlock,
    CHECKLIST_PREFIX, CHECKLIST_ITEMS_MAX, CHECKLIST_TEXT_MAX, type ChecklistState,
} from '../conversations/checklist'

const item = (text: string, status = 'todo') => ({ text, status })
const stored = (items: unknown[], extra: Record<string, unknown> = {}) => ({ v: 1, items, ...extra })
const points = (text: string) => Array.from(text).length

describe('readChecklist (the v1 read rule)', () => {
    test('absent and null read as empty and readable', () => {
        expect(readChecklist(undefined)).toEqual({ items: [] })
        expect(readChecklist(null)).toEqual({ items: [] })
        expect(readChecklist(null).unreadable).toBeUndefined()
    })

    test.each([
        ['version 2', { v: 2, items: [] }],
        ['no version', { items: [] }],
        ['items not an array', { v: 1, items: 'x' }],
        ['item not an object', stored(['x'])],
        ['item null', stored([null])],
        ['text not a string', stored([{ text: 5, status: 'todo' }])],
        ['unknown status', stored([item('a', 'blocked')])],
        ['item member outside text and status', stored([{ text: 'a', status: 'todo', activeForm: 'b' }])],
        ['item id member', stored([{ id: '1', text: 'a', status: 'todo' }])],
        ['not an object', 'garbage'],
        ['an array', []],
        ['a number', 3],
    ])('%s is unreadable', (_name, value) => {
        const read = readChecklist(value)
        expect(read.unreadable).toBe(true)
        expect(read.items).toEqual([])
    })

    test('limits apply when writing, not when reading: 25 items, 300 code points, blank, two in_progress, controls are readable', () => {
        const items = Array.from({ length: 25 }, (_, i) => item(i === 0 ? '' : i === 1 ? 'x'.repeat(300) : i === 2 ? 'a\u0007b' : 'n' + i, i < 2 ? 'in_progress' : 'todo'))
        const read = readChecklist(stored(items))
        expect(read.unreadable).toBeUndefined()
        expect(read.items).toHaveLength(25)
        expect(read.items[1].text).toHaveLength(300)
    })

    test('a v1 value with 21 items is readable (the item cap is a write rule)', () => {
        const read = readChecklist(stored(Array.from({ length: 21 }, (_, i) => item(`t${i}`))))
        expect(read.unreadable).toBeUndefined()
        expect(read.items).toHaveLength(21)
    })

    test('unknown top-level members are kept in extra, including an own __proto__ member', () => {
        const value = JSON.parse('{"v":1,"items":[],"note":"keep","__proto__":{"x":1}}') as unknown
        const read = readChecklist(value)
        expect(read.unreadable).toBeUndefined()
        expect(read.extra).toBeDefined()
        expect(read.extra!.note).toBe('keep')
        expect(Object.prototype.hasOwnProperty.call(read.extra, '__proto__')).toBe(true)
        expect(({} as Record<string, unknown>).x).toBeUndefined()
        const written = checklistJson(read.items, read.extra)
        expect(Object.prototype.hasOwnProperty.call(written, '__proto__')).toBe(true)
        expect(written.note).toBe('keep')
    })

    test('no extra member when the value has none', () => {
        expect('extra' in readChecklist(stored([]))).toBe(false)
    })
})

describe('checklistJson', () => {
    test('writes v, the items as bare pairs and the extras; no unreadable and no undefined members', () => {
        const json = checklistJson([{ text: 'a', status: 'done' }], { note: 'n' })
        expect(json).toEqual({ note: 'n', v: 1, items: [{ text: 'a', status: 'done' }] })
        expect(JSON.stringify(json)).not.toContain('unreadable')
        expect(JSON.stringify(json)).not.toContain('undefined')
        expect(Object.keys(checklistJson([]))).toEqual(['v', 'items'])
    })

    test('copies only text and status from each item, even from an object that holds more', () => {
        const wide = { text: 'a', status: 'todo', activeForm: 'b', id: '1' } as unknown as { text: string, status: 'todo' }
        expect(checklistJson([wide]).items).toEqual([{ text: 'a', status: 'todo' }])
    })

    test('a stored top-level v or items in extra cannot override the written ones', () => {
        const json = checklistJson([{ text: 'a', status: 'todo' }], { v: 9, items: 'x', k: 1 })
        expect(json.v).toBe(1)
        expect(json.items).toEqual([{ text: 'a', status: 'todo' }])
    })
})

describe('validateChecklistArgs', () => {
    const bad = (args: unknown) => {
        const result = validateChecklistArgs(args)
        if (result.ok === true) { throw new Error('expected a failure') }
        return result.error
    }

    test('E1: arguments that are not an object with an items array', () => {
        for (const args of [null, undefined, 'x', 5, [], {}, { items: 'x' }]) {
            expect(bad(args)).toBe('Error: update_checklist needs {"items": [...]}, the whole list each time.')
        }
    })

    test('E2: 21 items; 20 are accepted', () => {
        const many = (n: number) => ({ items: Array.from({ length: n }, (_, i) => item(`t${i}`)) })
        expect(bad(many(21))).toBe('Error: a checklist holds at most 20 items; this call has 21.')
        expect(validateChecklistArgs(many(CHECKLIST_ITEMS_MAX)).ok).toBe(true)
    })

    test('E3: an item that is not text plus a known status', () => {
        const msg = 'Error: item 2 needs "text" (a string) and "status" (todo, in_progress, done or skipped).'
        expect(bad({ items: [item('a'), item('b', 'blocked')] })).toBe(msg)
        expect(bad({ items: [item('a'), { text: 'b' }] })).toBe(msg)
        expect(bad({ items: [item('a'), 'b'] })).toBe(msg)
        expect(bad({ items: [item('a'), { text: 3, status: 'todo' }] })).toBe(msg)
    })

    test('E4: blank text after normalising', () => {
        expect(bad({ items: [item('   \n\t ')] })).toBe('Error: item 1 has no text.')
    })

    test('E5: 201 code points fail, 200 pass; counted in code points, not UTF-16 units', () => {
        const long = 'Error: item 1 is longer than 200 characters.'
        expect(bad({ items: [item('x'.repeat(201))] })).toBe(long)
        expect(validateChecklistArgs({ items: [item('x'.repeat(200))] }).ok).toBe(true)
        expect(bad({ items: [item('\u{1F600}'.repeat(201))] })).toBe(long)
        expect(validateChecklistArgs({ items: [item('\u{1F600}'.repeat(200))] }).ok).toBe(true)
    })

    test('E6: control characters and lone surrogates', () => {
        const msg = 'Error: item 1 contains control or invalid characters.'
        expect(bad({ items: [item('a\u0007b')] })).toBe(msg)
        expect(bad({ items: [item('a\u007Fb')] })).toBe(msg)
        expect(bad({ items: [item('a\uD800b')] })).toBe(msg)
        expect(bad({ items: [item('a\uDC00')] })).toBe(msg)
        expect(validateChecklistArgs({ items: [item('a\u{1F600}b')] }).ok).toBe(true)
    })

    test('E7: two items in_progress', () => {
        expect(bad({ items: [item('a', 'in_progress'), item('b', 'in_progress')] })).toBe('Error: at most one item can be in_progress; this call has 2.')
    })

    test('line breaks and tabs inside an item become spaces and the text is trimmed', () => {
        const result = validateChecklistArgs({ items: [item('  a\nb\tc\u2028d  ')] })
        expect(result).toEqual({ ok: true, items: [{ text: 'a b c d', status: 'todo' }] })
    })

    test('an empty list is valid', () => {
        expect(validateChecklistArgs({ items: [] })).toEqual({ ok: true, items: [] })
    })

    test('stored items are built from text and status alone; other members are dropped', () => {
        const result = validateChecklistArgs({
            merge: true, items: [{ id: '1', text: 'Read files', status: 'in_progress', activeForm: 'Reading files' }, { id: '2', text: 'Write notes', status: 'todo', activeForm: 'Writing notes' }],
        })
        expect(result).toEqual({ ok: true, items: [{ text: 'Read files', status: 'in_progress' }, { text: 'Write notes', status: 'todo' }] })
        if (result.ok === false) { throw new Error(result.error) }
        expect(Object.keys(result.items[0])).toEqual(['text', 'status'])
        expect(readChecklist(checklistJson(result.items)).unreadable).toBeUndefined()
    })
})

describe('shownChecklist, checklistLines and checklistPromptBlock (T9b)', () => {
    const state = (texts: string[], statuses?: Array<'todo' | 'in_progress' | 'done' | 'skipped'>): ChecklistState => ({
        items: texts.map((text, i) => ({ text, status: statuses?.[i] ?? 'todo' })),
    })

    test('25 items show 20 and a "(5 more items not shown)" line', () => {
        const shown = shownChecklist(state(Array.from({ length: 25 }, (_, i) => `t${i}`)), { escape: true })
        expect(shown.items).toHaveLength(20)
        expect(shown.hidden).toBe(5)
        const lines = checklistLines(state(Array.from({ length: 25 }, (_, i) => `t${i}`)))
        expect(lines).toHaveLength(21)
        expect(lines[0]).toBe('1. [todo] t0')
        expect(lines[20]).toBe('(5 more items not shown)')
    })

    test('200 x U+202E is cut to at most 200 code points after escaping, without splitting an escape', () => {
        const shown = shownChecklist(state(['\u202E'.repeat(200)]), { escape: true })
        const text = shown.items[0].text
        expect(points(text)).toBeLessThanOrEqual(CHECKLIST_TEXT_MAX)
        expect(text.endsWith('\u2026')).toBe(true)
        // Every escape that survives is whole: no raw control and no half-written sequence.
        expect(text).not.toContain('\u202E')
        const body = text.slice(0, -1)
        expect(body).toMatch(/^(\\u202e)+$/)
    })

    test('the cut is measured after escaping: escaped text of 200 bidi controls is longer than the raw count', () => {
        const escaped = shownChecklist(state(['\u202E'.repeat(50)]), { escape: true }).items[0].text
        const raw = shownChecklist(state(['\u202E'.repeat(50)]), { escape: false }).items[0].text
        expect(points(raw)).toBe(50)
        expect(points(escaped)).toBeGreaterThan(50)
        expect(points(escaped)).toBeLessThanOrEqual(CHECKLIST_TEXT_MAX)
    })

    test('line separators and controls collapse to one space each; a lone surrogate becomes U+FFFD', () => {
        const shown = shownChecklist(state(['a\u2028b\u0007c\u2029d\uD800e']), { escape: true }).items[0].text
        expect(shown).toBe('a b c d\uFFFDe')
    })

    test('blank text shows as "{n}. [status]"', () => {
        expect(checklistLines(state(['', 'x'], ['todo', 'done']))).toEqual(['1. [todo]', '2. [done] x'])
    })

    test('a stored value with no item bound is bounded on show (50 x 400 code points)', () => {
        const big = state(Array.from({ length: 50 }, () => 'y'.repeat(400)))
        const shown = shownChecklist(big, { escape: true })
        expect(shown.items).toHaveLength(20)
        for (const entry of shown.items) {
            expect(points(entry.text)).toBeLessThanOrEqual(CHECKLIST_TEXT_MAX)
        }
        expect(shown.hidden).toBe(30)
    })

    test('worst case block is at most 4,700 code points', () => {
        const worst = state(Array.from({ length: 25 }, () => '\u202E'.repeat(400)))
        expect(points(checklistPromptBlock(worst))).toBeLessThanOrEqual(4700)
    })

    test('the block is the prefix, a newline and the lines; empty and unreadable states give an empty string', () => {
        expect(checklistPromptBlock(state(['a', 'b'], ['done', 'in_progress']))).toBe(`${CHECKLIST_PREFIX}\n1. [done] a\n2. [in_progress] b`)
        expect(checklistPromptBlock({ items: [] })).toBe('')
        expect(checklistPromptBlock({ items: [{ text: 'a', status: 'todo' }], unreadable: true })).toBe('')
    })

    test('the block escapes bidi controls and the panel view (escape false) keeps them raw', () => {
        expect(checklistPromptBlock(state(['a\u202Eb']))).not.toContain('\u202E')
        expect(shownChecklist(state(['a\u202Eb']), { escape: false }).items[0].text).toBe('a\u202Eb')
    })
})
