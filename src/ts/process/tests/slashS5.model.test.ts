/**
 * Slash stage S5, the pure model of custom commands (T5.1, T5.7 lookup rules, T5.11 pure parts, T5.18, T5.21, T5.29):
 * validation, reading of stored values of any shape, lookup, slot filling and the editor writers. These guard new code
 * with no pre-change seam; the mutants in the S5 plan (M5.2, M5.13-M5.16, M5.22, M5.33-M5.35, M5.39-M5.41, M5.58) break
 * each rule and one row here fails for each.
 */
import { describe, expect, test } from 'vitest'
import {
    activeCustoms,
    addCustom,
    editCustom,
    fillSegment,
    fillSlots,
    findActiveCustom,
    kindOf,
    readCustoms,
    removeCustom,
    renameUnreadable,
    validate,
    type EditFields,
} from '../customCommands'

function rec(name: string, expansion: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { v: 1, id: `id-${name}`, name, expansion, ...extra }
}

function fields(name: string, expansion = 'hello', description = ''): EditFields {
    return { name, expansion, description }
}

describe('validation (T5.1)', () => {
    test.each(['', 'Ab', '1a', 'a b', 'a'.repeat(33), '-a', 'a.b', 'a/b'])('refuses the name %j by format', (name) => {
        expect(validate(fields(name), [])).toContain('nameFormat')
    })

    test.each(['a', 'ooc', 'a-b_c9', 'a'.repeat(32)])('accepts the name %j', (name) => {
        expect(validate(fields(name), [])).toEqual([])
    })

    test.each(['send', 'sendas', 'trigger', 'skill', 'compact', 'memory', 'new', 'chat', 'continue'])('refuses the built-in name %s on every surface', (name) => {
        expect(validate(fields(name), [])).toContain('nameBuiltin')
    })

    test('refuses the built-in command name "?" by format', () => {
        expect(validate(fields('?'), [])).toContain('nameFormat')
    })

    test('a name is unique against every named object entry, unreadable ones included, case-insensitively', () => {
        const list = [rec('ooc', 'x'), { v: 7, name: 'later' }, { name: 'Bare' }, 5, null, 'text']
        expect(validate(fields('ooc'), list)).toContain('nameTaken')
        expect(validate(fields('later'), list)).toContain('nameTaken')
        expect(validate(fields('bare'), list)).toContain('nameTaken')
        expect(validate(fields('fresh'), list)).toEqual([])
    })

    test('the entry being edited does not clash with itself', () => {
        const list = [rec('ooc', 'x')]
        expect(validate(fields('ooc'), list, list[0])).toEqual([])
    })

    test('length caps: expansion 1 to 2000, description 120', () => {
        expect(validate(fields('a', ''), [])).toContain('expansionEmpty')
        expect(validate(fields('a', '   '), [])).toContain('expansionEmpty')
        expect(validate(fields('a', 'x'.repeat(2000)), [])).toEqual([])
        expect(validate(fields('a', 'x'.repeat(2001)), [])).toContain('expansionLong')
        expect(validate(fields('a', 'x', 'd'.repeat(120)), [])).toEqual([])
        expect(validate(fields('a', 'x', 'd'.repeat(121)), [])).toContain('descriptionLong')
    })

    test.each([
        '/{{arg}} x',
        '/send a | {{arg}}',
        '/send\n{{arg}}',
        '/se{{arg1}}nd a',
    ])('refuses a slot in the command-name token of %j', (expansion) => {
        expect(validate(fields('a', expansion), [])).toContain('expansionSlotInName')
    })

    test('accepts a slot after the name token and in a text expansion', () => {
        expect(validate(fields('a', '/send {{arg}} | /echo {{arg1}}'), [])).toEqual([])
        expect(validate(fields('a', '{{arg}} says hi'), [])).toEqual([])
    })

    test.each(['/send a |', '/send a || /send b', '/send a | | /send b'])('refuses an empty command segment in %j', (expansion) => {
        expect(validate(fields('a', expansion), [])).toContain('expansionEmptySegment')
    })

    test('a stored record with an empty segment is readable but inactive', () => {
        const [view] = readCustoms([rec('a', '/send x |')])
        expect(view).toMatchObject({ readable: true, valid: false, active: false, badge: 'invalid' })
        expect(findActiveCustom([rec('a', '/send x |')], 'a', true)).toBeNull()
    })

    test('a triple bar stays inside its segment, so a multisend custom is valid', () => {
        expect(validate(fields('a', '/multisend one ||| two'), [])).toEqual([])
    })
})

describe('reading stored values of any shape (T5.11, T5.14 model part, T5.18)', () => {
    test.each([undefined, null, {}, 'x', 5, true, { v: 1, name: 'a', expansion: 'b' }])('a non-array container %j holds no customs and never throws', (stored) => {
        expect(readCustoms(stored)).toEqual([])
        expect(activeCustoms(stored, 'chat')).toEqual([])
        expect(findActiveCustom(stored, 'a', true)).toBeNull()
    })

    test('unreadable entries are views with the unreadable badge; nothing throws', () => {
        const views = readCustoms([5, null, 'x', [], { v: 2, name: 'a', expansion: 'b' }, { v: 1, name: 'a' }, { v: 1, expansion: 'b' }, { v: 1, name: 5, expansion: 'b' }])
        expect(views).toHaveLength(8)
        expect(views.every((view) => !view.readable && !view.active && view.badge === 'unreadable')).toBe(true)
    })

    test('a numeric description is read as absent and the record stays active', () => {
        const [view] = readCustoms([rec('a', 'x', { description: 5 })])
        expect(view.description).toBeNull()
        expect(view.active).toBe(true)
        expect(findActiveCustom([rec('a', 'x', { description: 5 })], 'a', true)?.description).toBeNull()
    })

    test('a string description is read', () => {
        expect(readCustoms([rec('a', 'x', { description: 'Does a thing' })])[0].description).toBe('Does a thing')
    })

    test('badge order: unreadable, invalid, shadowed, duplicate, utility-only', () => {
        const views = readCustoms([
            { v: 3, name: 'a' },
            rec('Bad Name', 'x'),
            rec('send', '/send x'),
            rec('ooc', 'one'),
            rec('ooc', 'two'),
            rec('util', 'x', { surfaces: ['utility'] }),
            rec('both', 'x', { surfaces: ['utility', 'chat'] }),
            rec('plain', 'x'),
        ])
        expect(views.map((view) => view.badge)).toEqual(['unreadable', 'invalid', 'shadowed', null, 'duplicate', 'utility', null, null])
        expect(views.map((view) => view.active)).toEqual([false, false, false, true, false, false, true, true])
    })

    test('a built-in name of the utility surface shadows a custom too', () => {
        const stored = [rec('compact', '/send x'), rec('skill', 'x')]
        expect(readCustoms(stored).map((view) => view.badge)).toEqual(['shadowed', 'shadowed'])
        expect(findActiveCustom(stored, 'compact', true)).toBeNull()
    })

    test('the first valid record of a name wins, wherever an invalid one with that name sits', () => {
        const stored = [rec('ooc', ''), rec('ooc', 'first'), rec('ooc', 'second')]
        expect(findActiveCustom(stored, 'ooc', true)?.expansion).toBe('first')
    })

    test('lookup ignores case and needs the slash', () => {
        const stored = [rec('ooc', 'x')]
        expect(findActiveCustom(stored, 'OOC', true)?.name).toBe('ooc')
        expect(findActiveCustom(stored, 'ooc', false)).toBeNull()
        expect(findActiveCustom(stored, undefined, true)).toBeNull()
    })

    test('a utility-only custom is inactive in lookup and on the chat list, and the utility surface lists none', () => {
        const stored = [rec('u', 'x', { surfaces: ['utility'] }), rec('c', 'x')]
        expect(findActiveCustom(stored, 'u', true)).toBeNull()
        expect(activeCustoms(stored, 'chat').map((view) => view.name)).toEqual(['c'])
        expect(activeCustoms(stored, 'utility')).toEqual([])
        expect(findActiveCustom([rec('x', 'y', { surfaces: [] })], 'x', true)).toBeNull()
    })

    test('the kind is read from the stored text', () => {
        expect(kindOf('/send a')).toBe('command')
        expect(kindOf('   /send a')).toBe('command')
        expect(kindOf('say /send')).toBe('text')
        expect(kindOf('{{arg}}')).toBe('text')
    })
})

describe('slots (T5.21, T5.2c)', () => {
    test('{{arg}} is the text after the name with the leading space trimmed and inner spacing kept', () => {
        expect(fillSlots('say {{arg}}', ' a  b')).toBe('say a  b')
    })

    test('{{argN}} are the single words of the cut; a missing one is empty', () => {
        expect(fillSlots('{{arg1}}-{{arg2}}-{{arg3}}', ' x "y z"')).toBe('x-y z-')
    })

    test('a filled value is never scanned again', () => {
        expect(fillSlots('{{arg1}} {{arg2}}', ' {{arg2}} b')).toBe('{{arg2}} b')
        expect(fillSlots('{{arg}} {{arg1}}', ' {{arg1}}')).toBe('{{arg1}} {{arg1}}')
    })

    test('{{arg0}} and {{arg10}} are not slots', () => {
        expect(fillSlots('{{arg0}}{{arg10}}', ' x')).toBe('{{arg0}}{{arg10}}')
    })

    test('a segment keeps its command-name token and fills only the argument', () => {
        expect(fillSegment('/send {{arg}}', ' hi there')).toBe('/send hi there')
        expect(fillSegment('send {{arg1}}', ' hi')).toBe('send hi')
    })
})

describe('the editor writers (T5.11, T5.29)', () => {
    test('add appends a record with an id and refuses past 100 records', () => {
        const added = addCustom(undefined, fields('a', 'x', 'desc'))
        expect(added.ok).toBe(true)
        if (added.ok) {
            expect(added.list).toHaveLength(1)
            expect(added.list[0]).toMatchObject({ v: 1, name: 'a', expansion: 'x', description: 'desc' })
            expect(typeof (added.list[0] as { id: unknown }).id).toBe('string')
        }
        const full = Array.from({ length: 100 }, (_, i) => rec(`n${i}`, 'x'))
        expect(addCustom(full, fields('extra'))).toEqual({ ok: false, reason: 'limit' })
        expect(addCustom({}, fields('a'))).toEqual({ ok: false, reason: 'container' })
        expect(addCustom([], fields('send'))).toMatchObject({ ok: false, reason: 'invalid' })
    })

    test('reproducer: add gives the record an id on a page without crypto.randomUUID (plain-HTTP self-hosting)', () => {
        const descriptor = Object.getOwnPropertyDescriptor(globalThis.crypto, 'randomUUID')
        Object.defineProperty(globalThis.crypto, 'randomUUID', { value: undefined, configurable: true, writable: true })
        try {
            const added = addCustom(undefined, fields('a', 'x'))
            expect(added.ok).toBe(true)
            if (added.ok) {
                expect((added.list[0] as { id: string }).id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
            }
        } finally {
            if (descriptor) Object.defineProperty(globalThis.crypto, 'randomUUID', descriptor)
            else delete (globalThis.crypto as { randomUUID?: unknown }).randomUUID
        }
    })

    test('edit keeps every unknown key, writes name and expansion, and leaves other entries as they are', () => {
        const list: unknown[] = [5, rec('a', 'x', { future: { deep: [1] }, surfaces: ['chat'] }), { v: 9 }]
        const result = editCustom(list, list[1], fields('b', 'y'))
        expect(result.ok).toBe(true)
        if (result.ok) {
            expect(result.list[0]).toBe(5)
            expect(result.list[1]).toEqual({ v: 1, id: 'id-a', name: 'b', expansion: 'y', future: { deep: [1] }, surfaces: ['chat'] })
            expect(result.list[2]).toBe(list[2])
        }
    })

    test('edit with an empty description removes a string one, keeps a numeric one, and a filled field sets it', () => {
        const withString: unknown[] = [rec('a', 'x', { description: 'old' })]
        const removed = editCustom(withString, withString[0], fields('a', 'x', ''))
        expect(removed.ok && 'description' in (removed.list[0] as object)).toBe(false)

        const withNumber: unknown[] = [rec('a', 'x', { description: 5 })]
        const kept = editCustom(withNumber, withNumber[0], fields('a', 'x', ''))
        expect(kept.ok && (kept.list[0] as { description: unknown }).description).toBe(5)

        const set = editCustom(withNumber, withNumber[0], fields('a', 'x', 'new'))
        expect(set.ok && (set.list[0] as { description: unknown }).description).toBe('new')
    })

    test('edit refuses an unreadable record and a container that is not a list', () => {
        const list: unknown[] = [{ v: 2, name: 'a', expansion: 'x' }]
        expect(editCustom(list, list[0], fields('a', 'x'))).toEqual({ ok: false, reason: 'unreadable' })
        expect(editCustom({}, {}, fields('a', 'x'))).toEqual({ ok: false, reason: 'container' })
    })

    test('rename writes only the name of an unreadable object entry', () => {
        const odd = { v: 3, name: 'old', payload: { keep: true } }
        const list: unknown[] = [odd]
        const result = renameUnreadable(list, odd, 'fresh')
        expect(result.ok).toBe(true)
        if (result.ok) {
            expect(result.list[0]).toEqual({ v: 3, name: 'fresh', payload: { keep: true } })
        }
        expect(renameUnreadable(list, 5, 'fresh')).toEqual({ ok: false, reason: 'changed' })
        expect(renameUnreadable([5], 5, 'fresh')).toEqual({ ok: false, reason: 'unreadable' })
        expect(renameUnreadable(list, odd, 'send')).toMatchObject({ ok: false, reason: 'invalid' })
    })

    test('a writer finds its entry by identity: a copy of a record answers changed and writes nothing', () => {
        const list: unknown[] = [rec('a', 'x')]
        const copy = structuredClone(list[0])
        expect(editCustom(list, copy, fields('a', 'y'))).toEqual({ ok: false, reason: 'changed' })
        expect(removeCustom(list, copy)).toEqual({ ok: false, reason: 'changed' })
    })

    test('a record replaced by a new object with the same id answers changed; two entries sharing an id edit the one held', () => {
        const first = rec('a', 'x')
        const list: unknown[] = [first]
        const replaced = [{ ...first }]
        expect(editCustom(replaced, first, fields('a', 'y'))).toEqual({ ok: false, reason: 'changed' })

        const twin = rec('b', 'x', { id: 'id-a' })
        const both: unknown[] = [first, twin]
        const result = editCustom(both, twin, fields('b', 'z'))
        expect(result.ok).toBe(true)
        if (result.ok) {
            expect(result.list[0]).toBe(first)
            expect(result.list[1]).toMatchObject({ name: 'b', expansion: 'z' })
        }
        expect(list).toHaveLength(1)
    })

    test('a save after a reorder hits the record held, not the record now at its old position', () => {
        const a = rec('a', 'x')
        const b = rec('b', 'x')
        const reordered: unknown[] = [b, a]
        const result = editCustom(reordered, a, fields('a', 'changed'))
        expect(result.ok).toBe(true)
        if (result.ok) {
            expect(result.list[0]).toBe(b)
            expect(result.list[1]).toMatchObject({ name: 'a', expansion: 'changed' })
        }
    })

    test('remove deletes any entry, readable or not, and nothing else', () => {
        const odd = { v: 4 }
        const list: unknown[] = [rec('a', 'x'), odd, 7]
        const removed = removeCustom(list, odd)
        expect(removed.ok && removed.list).toEqual([list[0], 7])
        expect(removeCustom({}, odd)).toEqual({ ok: false, reason: 'container' })
    })
})
