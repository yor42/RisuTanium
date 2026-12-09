import { describe, expect, test, vi } from 'vitest'

// The language table reaches the app stores through its imports; the pure helpers under test read neither.
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { language } from 'src/lang'
import { cleanScriptDraft, forbiddenCharIn, type Script } from 'src/ts/process/utility/workspace/scriptRecords'
import {
    draftCrFields,
    draftFromScript,
    draftHasHidden,
    draftProblems,
    draftsEqual,
    draftToScriptDraft,
    emptyDraft,
    hiddenIn,
    normalizeBreaks,
    normalizeBreaksDraft,
    sourceSpace,
    stripHidden,
    stripHiddenDraft,
    visibleText,
    type Draft,
} from '../scriptForm'

// The draft of the Scripts form, its live checks, what the approval panel shows and how line breaks and hidden characters
// are handled.

const t = language.utility.scripts

function valid(): Draft {
    return {
        name: 'add_two',
        description: 'Adds two numbers.',
        params: [{ key: 'a', type: 'integer', description: 'The first number.', required: true }],
        source: 'return 1',
        hadRequired: false,
    }
}

describe('visibleText', () => {
    test('a bidi control and a zero-width space become tokens', () => {
        expect(visibleText('a\u202Eb\u200B')).toBe('a\\u{202E}b\\u{200B}')
    })

    test.each([
        ['a lone CR is a token followed by a real line break', 'a\rb', 'a\\u{000D}\nb'],
        ['a CRLF pair is one plain line break', 'a\r\nb', 'a\nb'],
        ['an LF then CR shows the CR as its own line', 'a\n\rb', 'a\n\\u{000D}\nb'],
        ['code after a CR on a comment line starts its own line', '-- c\rreturn 1', '-- c\\u{000D}\nreturn 1'],
    ])('S-1 %s', (_label, input, expected) => {
        expect(visibleText(input)).toBe(expected)
        expect(visibleText(input)).not.toContain('\r')
    })

    test('E-9 invisible Default_Ignorable characters and the braille blank are tokens', () => {
        const input = 'x\u3164\u115F\u1160\uFFA0\u034F\uFE0F\u{E0100}\u2800y'

        expect(visibleText(input)).toBe('x\\u{3164}\\u{115F}\\u{1160}\\u{FFA0}\\u{034F}\\u{FE0F}\\u{E0100}\\u{2800}y')
    })

    test('a lone surrogate is a token', () => {
        expect(visibleText('a\uD800b')).toBe('a\\u{D800}b')
    })

    test('tab, line feed, letters and emoji are unchanged', () => {
        expect(visibleText('a\tb\nc')).toBe('a\tb\nc')
        expect(visibleText('가')).toBe('가')
        expect(visibleText('😀')).toBe('😀')
    })
})

describe('normalizeBreaks', () => {
    test('F-11 each line end Lua sees becomes one line feed, left to right', () => {
        expect(normalizeBreaks('a\r\nb\rc\n\rd')).toBe('a\nb\nc\nd')
    })

    test('text without a carriage return is unchanged, tab and line feed included', () => {
        expect(normalizeBreaks('a\tb\nc')).toBe('a\tb\nc')
    })

    test('a carriage return is turned into a line break, never deleted', () => {
        expect(normalizeBreaks('-- c\rreturn 1')).toBe('-- c\nreturn 1')
    })
})

describe('the draft becomes a stored-shape script', () => {
    test('F-1 exactly one leading BOM of the source is dropped; any other BOM is refused', () => {
        const build = (patch: Partial<Draft>) => ({ ...valid(), ...patch })

        const one = draftToScriptDraft(build({ source: '﻿return 1' }))
        expect(one.source).toBe('return 1')
        expect(cleanScriptDraft(one)).not.toBeNull()
        expect(draftProblems(build({ source: '﻿return 1' }))).toEqual({})

        const two = build({ source: '﻿﻿return 1' })
        expect(draftToScriptDraft(two).source).toBe('﻿return 1')
        expect(draftProblems(two).source).toBe(t.problem.characters)
        expect(cleanScriptDraft(draftToScriptDraft(two))).toBeNull()

        const inside = build({ source: 'return﻿ 1' })
        expect(draftProblems(inside).source).toBe(t.problem.characters)
        expect(cleanScriptDraft(draftToScriptDraft(inside))).toBeNull()

        const inDescription = build({ description: '﻿Adds' })
        expect(draftProblems(inDescription).description).toBe(t.problem.characters)
        expect(cleanScriptDraft(draftToScriptDraft(inDescription))).toBeNull()
    })

    test('F-2 every problem class is reported and the cleaner refuses the same draft; a valid draft passes both', () => {
        const base = valid()
        const cases: Array<[string, Draft, string]> = [
            ['name pattern', { ...base, name: 'bad name' }, 'name'],
            ['name empty', { ...base, name: '  ' }, 'name'],
            ['name reserved', { ...base, name: 'read_file' }, 'name'],
            ['description empty', { ...base, description: '' }, 'description'],
            ['description long', { ...base, description: 'x'.repeat(1025) }, 'description'],
            ['description characters', { ...base, description: 'a​b' }, 'description'],
            ['parameter key pattern', { ...base, params: [{ ...base.params[0], key: '1a' }] }, 'param.0.key'],
            ['parameter key empty', { ...base, params: [{ ...base.params[0], key: '' }] }, 'param.0.key'],
            ['parameter key __proto__', { ...base, params: [{ ...base.params[0], key: '__proto__' }] }, 'param.0.key'],
            ['parameter key duplicate', { ...base, params: [base.params[0], { ...base.params[0] }] }, 'param.1.key'],
            ['parameter description long', { ...base, params: [{ ...base.params[0], description: 'x'.repeat(513) }] }, 'param.0.description'],
            ['parameter description characters', { ...base, params: [{ ...base.params[0], description: 'a​b' }] }, 'param.0.description'],
            ['too many parameters', { ...base, params: Array.from({ length: 17 }, (_, i) => ({ key: `p${i}`, type: 'string' as const, description: '', required: false })) }, 'params'],
            ['source empty', { ...base, source: '' }, 'source'],
            ['source over 8 KiB', { ...base, source: 'x'.repeat(8193) }, 'source'],
            ['source characters', { ...base, source: 'a\u0007b' }, 'source'],
            ['schema over 8 KiB', { ...base, params: Array.from({ length: 16 }, (_, i) => ({ key: `p${i}`, type: 'string' as const, description: 'x'.repeat(500), required: false })) }, 'schema'],
        ]
        for (const [label, draft, field] of cases) {
            expect(Object.keys(draftProblems(draft)), label).toContain(field)
            expect(cleanScriptDraft(draftToScriptDraft(draft)), label).toBeNull()
        }
        expect(draftProblems(base)).toEqual({})
        expect(cleanScriptDraft(draftToScriptDraft(base))).not.toBeNull()
    })

    test('F-3 a parameter key __proto__ is an own key of the built properties and the prototype is untouched', () => {
        const built = draftToScriptDraft({ ...valid(), params: [{ key: '__proto__', type: 'string', description: '', required: false }] })

        expect(Object.hasOwn(built.input.properties, '__proto__')).toBe(true)
        expect(Object.getPrototypeOf(built.input.properties)).toBe(Object.prototype)
    })

    test('F-4 a stored required list, even an empty one, is kept; a new draft with none checked has no required key', () => {
        const stored = { id: 'abcd1234', name: 't', description: 'd', source: 'return 1', at: 1, input: { type: 'object', properties: { a: { type: 'string' } }, required: [] } } as unknown as Script

        const again = draftToScriptDraft(draftFromScript(stored))
        expect(Object.hasOwn(again.input, 'required')).toBe(true)
        expect(again.input.required).toEqual([])
        expect(Object.hasOwn(draftToScriptDraft(valid()).input, 'required')).toBe(true)
        const none = draftToScriptDraft({ ...valid(), params: [{ key: 'a', type: 'string', description: '', required: false }] })
        expect(Object.hasOwn(none.input, 'required')).toBe(false)
    })

    test('an empty parameter description is omitted and the name and keys are trimmed', () => {
        const built = draftToScriptDraft({ ...valid(), name: ' add_two ', params: [{ key: ' a ', type: 'string', description: '', required: false }] })

        expect(built.name).toBe('add_two')
        expect(built.input.properties).toEqual({ a: { type: 'string' } })
    })

    test('a stored entry round-trips through the draft unchanged', () => {
        const script: Script = { id: 'abcd1234', name: 't', description: 'd', input: { type: 'object', properties: { a: { type: 'string', description: 'x' } }, required: ['a'] }, source: 'return 1', at: 1 }

        const built = draftToScriptDraft(draftFromScript(script))

        expect(built).toEqual({ name: 't', description: 'd', input: script.input, source: 'return 1' })
    })
})

describe('hidden characters', () => {
    test('F-6 stripHidden removes exactly what forbiddenCharIn matches, for every code point and lone surrogate', () => {
        for (let point = 0; point <= 0x10FFFF; point++) {
            if (point >= 0xD800 && point <= 0xDFFF) {
                continue
            }
            const character = String.fromCodePoint(point)
            const expected = forbiddenCharIn(character) ? '' : character
            if (stripHidden(character) !== expected) {
                throw new Error(`U+${point.toString(16)} stripped to ${JSON.stringify(stripHidden(character))}`)
            }
        }
        for (let unit = 0xD800; unit <= 0xDFFF; unit++) {
            const character = String.fromCharCode(unit)
            expect(stripHidden(character), `U+${unit.toString(16)}`).toBe(forbiddenCharIn(character) ? '' : character)
        }
        expect(stripHidden('a\tb\nc\rd')).toBe('a\tb\nc\rd')
    })

    test('F-7 stripHiddenDraft removes the characters from every field and changes nothing else', () => {
        const dirty: Draft = {
            name: 'na​me',
            description: 'de​sc',
            params: [{ key: 'k​ey', type: 'string', description: 'pd​x', required: true }],
            source: 'ret​urn 1',
            hadRequired: true,
        }
        const before = structuredClone(dirty)

        const clean = stripHiddenDraft(dirty)

        expect(clean).toEqual({ name: 'name', description: 'desc', params: [{ key: 'key', type: 'string', description: 'pdx', required: true }], source: 'return 1', hadRequired: true })
        expect(dirty).toEqual(before)
        expect(draftHasHidden(dirty)).toBe(true)
        expect(draftHasHidden(clean)).toBe(false)
    })

    test('a single leading BOM of the source is not counted as hidden, because a save drops it', () => {
        expect(draftHasHidden({ ...valid(), source: '﻿return 1' })).toBe(false)
        expect(draftHasHidden({ ...valid(), source: 'a﻿b' })).toBe(true)
    })
})

describe('hiddenIn', () => {
    test('F-12 one leading BOM of the source is not listed, because a save drops it; a second or a later one is', () => {
        expect(hiddenIn({ ...valid(), source: '\u{FEFF}return 1' })).toEqual([])
        expect(hiddenIn({ ...valid(), source: '\u{FEFF}\u{FEFF}return 1' })).toEqual([{ where: { field: 'source' }, code: 'U+FEFF' }])
        expect(hiddenIn({ ...valid(), source: 'a\u{FEFF}b' })).toEqual([{ where: { field: 'source' }, code: 'U+FEFF' }])
        expect(hiddenIn({ ...valid(), source: '\u{FEFF}a\u{FEFF}b' })).toEqual([{ where: { field: 'source' }, code: 'U+FEFF' }])
    })

    test('F-13 a BOM leading another field is listed, and each field lists a character once', () => {
        const found = hiddenIn({ ...valid(), name: '\u{FEFF}add_two', description: '\u{200B}d\u{200B}', params: [{ key: 'a', type: 'string', description: '\u{FEFF}x', required: false }] })

        expect(found).toEqual([
            { where: { field: 'name' }, code: 'U+FEFF' },
            { where: { field: 'description' }, code: 'U+200B' },
            { where: { field: 'param-description', index: 0 }, code: 'U+FEFF' },
        ])
    })
})

describe('changes and space', () => {
    test('F-8 draftsEqual: equal for a copy, different after any change', () => {
        const start = valid()
        expect(draftsEqual(start, start)).toBe(true)
        expect(draftsEqual(start, structuredClone(start))).toBe(true)
        const changes: Array<(draft: Draft) => void> = [
            (d) => { d.name += 'x' },
            (d) => { d.description += 'x' },
            (d) => { d.source += 'x' },
            (d) => { d.params.push({ key: 'b', type: 'string', description: '', required: false }) },
            (d) => { d.params.pop() },
            (d) => { d.params[0].key += 'x' },
            (d) => { d.params[0].type = 'string' },
            (d) => { d.params[0].description += 'x' },
            (d) => { d.params[0].required = false },
        ]
        for (const change of changes) {
            const other = structuredClone(start)
            change(other)
            expect(draftsEqual(start, other)).toBe(false)
        }
        const two: Draft = { ...start, params: [start.params[0], { key: 'b', type: 'string', description: '', required: false }] }
        const swapped: Draft = { ...two, params: [two.params[1], two.params[0]] }
        expect(draftsEqual(two, swapped)).toBe(false)
    })

    test('F-9 sourceSpace counts UTF-8 bytes, not UTF-16 units, and not a leading BOM', () => {
        expect(sourceSpace('가'.repeat(2730))).toMatchObject({ used: 8190, left: 2, over: 0 })
        expect(sourceSpace('가'.repeat(2731))).toMatchObject({ used: 8193, left: 0, over: 1 })
        expect(sourceSpace('﻿' + 'x'.repeat(10)).used).toBe(10)
    })

    test('F-10 a draft invalid in an untouched field still reports the problem', () => {
        const problems = draftProblems({ ...emptyDraft(), name: 'ok_name', description: 'fine' })

        expect(problems.source).toBeDefined()
        expect(Object.keys(problems)).toEqual(['source'])
    })
})

describe('stored carriage returns', () => {
    test('F-11 draftCrFields lists exactly the fields holding a CR and normalizeBreaksDraft changes only those', () => {
        const draft: Draft = {
            name: 'n',
            description: 'a\rb',
            params: [
                { key: 'p', type: 'string', description: 'x', required: false },
                { key: 'q', type: 'string', description: 'c\r\nd\te', required: false },
            ],
            source: '-- c\rreturn 1\n\t',
            hadRequired: false,
        }
        const before = structuredClone(draft)

        expect(draftCrFields(draft)).toEqual([{ field: 'description' }, { field: 'param-description', index: 1 }, { field: 'source' }])
        expect(draftCrFields(valid())).toEqual([])
        const converted = normalizeBreaksDraft(draft)
        expect(converted).toEqual({
            ...draft,
            description: 'a\nb',
            params: [draft.params[0], { ...draft.params[1], description: 'c\nd\te' }],
            source: '-- c\nreturn 1\n\t',
        })
        expect(draft).toEqual(before)
        expect(draftCrFields(converted)).toEqual([])
    })
})
