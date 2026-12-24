// The pure change of one `propField` op: making it from two values, applying and inverting it, merging two of them and
// its strict parser.
import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { fingerprintElement } from '../listFingerprint'
import {
    applyTextChange,
    changesNothing,
    invertPropFieldChange,
    mergeFieldChanges,
    parsePropFieldChange,
    propFieldChangeBetween,
    type PropFieldChange,
    type PropTextChange,
    type PropValueChange,
} from '../propFieldChange'

const textChange = (before: string, after: string): PropTextChange => propFieldChangeBetween('text', { had: true, value: before }, { had: true, value: after }) as PropTextChange
const valueChange = (before: unknown, after: unknown): PropValueChange => ({ kind: 'value', before: { had: true, value: before as never }, after: { had: true, value: after as never } })
const roundTrip = (change: PropFieldChange): PropFieldChange | null => parsePropFieldChange(JSON.parse(JSON.stringify(change)), 'text')

// Half surrogate pairs on their own, so spans split pairs.
const unit = fc.constantFrom('a', 'b', '<', '\n', ' ', '\ud83d', '\ude00')
const text = fc.array(unit, { maxLength: 14 }).map((units) => units.join(''))
// A text and an edit of it: a replaced range, which keeps most of the text so two edits often touch.
const edit = fc.tuple(fc.nat(20), fc.nat(5), fc.array(unit, { maxLength: 4 }))
const edited = (source: string, [at, removed, inserted]: [number, number, string[]]): string => {
    const start = Math.min(at, source.length)
    return source.slice(0, start) + inserted.join('') + source.slice(start + removed)
}

describe('T7: text and value changes', () => {
    test('a change applies, inverts and survives a JSON round trip', () => {
        fc.assert(
            fc.property(text, text, (before, after) => {
                const change = textChange(before, after)
                expect(applyTextChange(change, before)).toBe(after)
                expect(applyTextChange(invertPropFieldChange(change) as PropTextChange, after)).toBe(before)
                expect(roundTrip(change)).toEqual(change)
            }),
            { numRuns: 500 },
        )
    })

    test('two adjacent changes merge to the direct edit, or not at all when text between them is untouched', () => {
        let merged = 0
        let refused = 0
        fc.assert(
            fc.property(text, edit, edit, (t0, first, second) => {
                const t1 = edited(t0, first)
                const t2 = edited(t1, second)
                const joined = mergeFieldChanges(textChange(t0, t1), textChange(t1, t2))
                if (joined === null) {
                    refused += 1
                    return
                }
                merged += 1
                const change = joined as PropTextChange
                expect(applyTextChange(change, t0)).toBe(t2)
                expect(applyTextChange(invertPropFieldChange(change) as PropTextChange, t2)).toBe(t0)
                expect([change.before, change.after]).toEqual([fingerprintElement(t0), fingerprintElement(t2)])
                expect(roundTrip(change)).toEqual(change)
            }),
            { numRuns: 2000 },
        )
        expect(merged).toBeGreaterThan(200)
        expect(refused).toBeGreaterThan(20)
    })

    test('two edits with untouched text between them do not merge, in either order', () => {
        const t0 = 'abcdefgh'
        for (const [t1, t2] of [
            ['Xbcdefgh', 'XbcdefgY'],
            ['abcdefgY', 'XbcdefgY'],
            ['aXbcdefgh', 'aXbcdeYfgh'],
        ]) {
            expect(mergeFieldChanges(textChange(t0, t1), textChange(t1, t2))).toBeNull()
        }
        // Touching spans do.
        expect(mergeFieldChanges(textChange(t0, 'Xbcdefgh'), textChange('Xbcdefgh', 'XYcdefgh'))).not.toBeNull()
    })

    test('a change that does not start where the first one ended never merges, for text and for values', () => {
        fc.assert(
            fc.property(text, text, text, text, (t0, t1, t2, t3) => {
                fc.pre(t1 !== t2)
                expect(mergeFieldChanges(textChange(t0, t1), textChange(t2, t3))).toBeNull()
            }),
            { numRuns: 500 },
        )
        // The spans touch, so only the hashes refuse.
        expect(mergeFieldChanges(textChange('<p></p>', '<p>Hello</p>'), textChange('<p>Hello</p><i>classic</i>', '<p>Hello!</p><i>classic</i>'))).toBeNull()
        const json = fc.oneof(fc.integer({ min: 0, max: 3 }), fc.boolean(), fc.array(fc.integer({ min: 0, max: 2 }), { maxLength: 2 }), fc.constant(null))
        fc.assert(
            fc.property(json, json, json, json, (a, b, c, d) => {
                fc.pre(JSON.stringify(b) !== JSON.stringify(c))
                expect(mergeFieldChanges(valueChange(a, b), valueChange(c, d))).toBeNull()
            }),
            { numRuns: 500 },
        )
        expect(mergeFieldChanges({ kind: 'value', before: { had: false }, after: { had: false } }, valueChange('', 'x'))).toBeNull()
        expect(mergeFieldChanges(valueChange(1, 2), textChange('2', '3'))).toBeNull()
    })

    test('adjacent value changes keep the first before and the last after; a returning run changes nothing', () => {
        expect(mergeFieldChanges(valueChange([1], [2]), valueChange([2], [3]))).toEqual(valueChange([1], [3]))
        expect(changesNothing(mergeFieldChanges(valueChange(false, true), valueChange(true, false)) as PropFieldChange)).toBe(true)
        expect(changesNothing(mergeFieldChanges(textChange('ab', 'axb'), textChange('axb', 'ab')) as PropFieldChange)).toBe(true)
        expect(changesNothing(textChange('ab', 'axb'))).toBe(false)
    })

    test('completion stores a span only for a text key with a string on both sides', () => {
        expect(propFieldChangeBetween('value', { had: true, value: 'a' }, { had: true, value: 'b' }).kind).toBe('value')
        expect(propFieldChangeBetween('text', { had: false }, { had: true, value: 'b' }).kind).toBe('value')
        expect(propFieldChangeBetween('text', { had: true, value: 5 }, { had: true, value: 'b' }).kind).toBe('value')
        expect(propFieldChangeBetween('text', { had: true, value: 'a' }, { had: true, value: 'b' }).kind).toBe('text')
    })
})

describe('C5: a text change with no text', () => {
    test('is accepted by the parser and survives a JSON round trip', () => {
        const hash = fingerprintElement('same')
        const change: PropTextChange = { kind: 'text', at: 2, from: '', to: '', before: hash, after: hash }
        expect(roundTrip(change)).toEqual(change)
        expect(applyTextChange(change, 'same')).toBe('same')
    })
})
