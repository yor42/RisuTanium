// The unit rules of the net change of a walk of ops: what cancels, what merges and what stays.
import { describe, expect, test } from 'vitest'
import { fingerprintElement } from '../listFingerprint'
import { cancelInverses, journalNetsOut, netObjOps, type PropEnds } from '../netOps'
import { invertObjOp, type ObjFamilyOp, type ObjInsertOp, type ObjJournalEntry, type ObjSetOp, type PropFieldOp, type PropSetOp, type PropValue } from '../objectListOps'
import { propFieldChangeBetween } from '../propFieldChange'

const noEnds: PropEnds = new Map()

const insert = (index: number, extra: Partial<ObjInsertOp> = {}): ObjInsertOp => ({ op: 'objInsert', list: 'lore', index, entry: { comment: 'a' }, counts: { content: 1 }, ...extra })
const remove = (index: number, extra: Partial<ObjInsertOp> = {}): ObjFamilyOp => invertObjOp(insert(index, extra))

const set = (before: string, after: string, extra: Partial<ObjSetOp> = {}): ObjSetOp => ({
    op: 'objSet',
    list: 'lore',
    index: 0,
    field: 'comment',
    before: { had: true, value: before },
    after: { had: true, value: after },
    anchorBefore: 1,
    anchorAfter: 1,
    ...extra,
})

const value = (title: string, extra: Record<string, string> = {}): PropValue => ({ had: true, value: { title, ...extra } })
const propSet = (before: PropValue, after: PropValue): PropSetOp => ({ op: 'propSet', prop: 'onboarding', before, after })
const textField = (before: string, after: string): PropFieldOp => ({
    op: 'propField',
    prop: 'onboarding',
    key: 'title',
    change: propFieldChangeBetween('text', { had: true, value: before }, { had: true, value: after }),
})
const ends = (before: PropValue, after: PropValue): PropEnds => new Map([['onboarding', { before, after }]])

const net = (ops: readonly ObjFamilyOp[], at: PropEnds = noEnds) => netObjOps(ops, at)

describe('row units', () => {
    test('an insert and its remove cancel, in either order', () => {
        expect(net([insert(1), remove(1)])).toEqual([])
        expect(net([remove(1), insert(1)])).toEqual([])
    })

    test.each<[string, Partial<ObjInsertOp>]>([
        ['index', { index: 2 }],
        ['entry', { entry: { comment: 'b' } }],
        ['counts', { counts: { content: 2 } }],
        ['deleted id', { deletedId: 'D2' }],
        ['span', { span: 'whole' }],
        ['created', { created: true }],
    ])('a difference in %s keeps both', (_name, extra) => {
        const first = insert(1, _name === 'deleted id' ? { deletedId: 'D1' } : {})
        const second = invertObjOp({ ...first, ...extra })
        expect(net([first, second])).toEqual([first, second])
    })

    test('nested pairs cancel fully', () => {
        expect(net([insert(1), insert(2), remove(2), remove(1)])).toEqual([])
    })

    test('whole tagged runs cancel, and partial or unequal runs do not', () => {
        const run = [remove(3, { deletedId: 'D1' }), remove(1, { deletedId: 'D1' })]
        const back = [insert(1, { deletedId: 'D1' }), insert(3, { deletedId: 'D1' })]
        expect(net([...run, ...back])).toEqual([])
        expect(net([...run, back[0]])).toEqual([...run, back[0]])
        const half = [insert(1, { deletedId: 'D1' }), insert(3, { deletedId: 'D1' })]
        const partial = [remove(3, { deletedId: 'D1' }), remove(2, { deletedId: 'D1' })]
        expect(net([...half, ...partial])).toEqual([...half, ...partial])
    })

    test('ops of another list between two inverses do not block', () => {
        const other = insert(0, { list: 'regex' })
        expect(net([insert(1), other, remove(1)])).toEqual([other])
    })

    test('two sets of one field merge to start and end, and a return to the start is nothing', () => {
        expect(net([set('a', 'b'), set('b', 'c')])).toEqual([set('a', 'c')])
        expect(net([set('a', 'b'), set('b', 'a')])).toEqual([])
    })

    test('a broken anchor or another field blocks the merge', () => {
        const broken = [set('a', 'b'), set('b', 'c', { anchorBefore: 2 })]
        expect(net(broken)).toEqual(broken)
        const other = [set('a', 'b'), set('b', 'a', { field: 'content' })]
        expect(net(other)).toEqual(other)
    })

    test('a change of another row between two inverses keeps all three', () => {
        const ops = [set('a', 'b'), set('x', 'y', { index: 1 }), set('b', 'a')]
        expect(net(ops)).toEqual(ops)
    })

    test('a list replacement cancels with its inverse and is never merged', () => {
        const emptied: ObjFamilyOp = { op: 'objListSet', list: 'lore', before: 'text', after: [] }
        expect(net([emptied, invertObjOp(emptied)])).toEqual([])
        const again: ObjFamilyOp = { op: 'objListSet', list: 'lore', before: 'other', after: [] }
        expect(net([invertObjOp(emptied), again])).toEqual([invertObjOp(emptied), again])
    })
})

describe('properties', () => {
    test('two far-apart text edits become one op', () => {
        const start = 'a'.repeat(40)
        const middle = `x${start}`
        const end = `${middle}y`
        const result = net([textField(start, middle), textField(middle, end)], ends(value(start), value(end)))
        expect(result).toEqual([textField(start, end)])
    })

    test('a text key that ends where it started is nothing', () => {
        expect(net([textField('a', 'b'), textField('b', 'a')], ends(value('a'), value('a')))).toEqual([])
    })

    test('a whole value set among per-key ops makes one whole value op', () => {
        const result = net([textField('a', 'b'), propSet(value('b'), value('c', { mode: 'form' }))], ends(value('a'), value('c', { mode: 'form' })))
        expect(result).toEqual([propSet(value('a'), value('c', { mode: 'form' }))])
        expect(net([propSet(value('a'), value('b')), textField('b', 'a')], ends(value('a'), value('a')))).toEqual([])
    })
})

describe('the visit journal', () => {
    const journal = (...entries: ObjFamilyOp[][]): ObjJournalEntry[] => entries.map((ops) => ({ ops }))

    test('rows net out when their reduction is empty', () => {
        expect(journalNetsOut(journal([insert(1)], [remove(1)]))).toBe(true)
        expect(journalNetsOut(journal([insert(1)], [set('a', 'b')], [remove(1)]))).toBe(false)
        expect(journalNetsOut(journal([set('a', 'b')], [set('b', 'a')]))).toBe(true)
    })

    test('a property with whole-value ops at both ends compares the first start with the last end', () => {
        expect(journalNetsOut(journal([propSet(value('a'), value('b'))], [propSet(value('b'), value('a'))]))).toBe(true)
        expect(journalNetsOut(journal([propSet(value('a'), value('b'))], [propSet(value('b'), value('c'))]))).toBe(false)
    })

    test('a property with per-key ops compares each key, a text side by its hash', () => {
        expect(journalNetsOut(journal([textField('a', 'b')], [textField('b', 'a')]))).toBe(true)
        expect(journalNetsOut(journal([textField('a', 'b')], [textField('b', 'c')]))).toBe(false)
        const valueSide = (before: string, after: string): PropFieldOp => ({
            op: 'propField',
            prop: 'onboarding',
            key: 'title',
            change: { kind: 'value', before: { had: true, value: before }, after: { had: true, value: after } },
        })
        const back = textField('b', 'a')
        expect(back.change.kind).toBe('text')
        expect(back.change).toMatchObject({ after: fingerprintElement('a') })
        expect(journalNetsOut(journal([valueSide('a', 'b')], [back]))).toBe(true)
        expect(journalNetsOut(journal([valueSide('z', 'b')], [back]))).toBe(false)
    })

    test('a mix of whole-value and per-key ops is not decided', () => {
        expect(journalNetsOut(journal([textField('a', 'b')], [propSet(value('b'), value('a'))]))).toBe(false)
        expect(journalNetsOut(journal([propSet(value('a'), value('b'))], [textField('b', 'a')]))).toBe(false)
    })
})

describe('cancelInverses', () => {
    test('drops an op followed by its inverse, repeatedly, and keeps the rest', () => {
        const invert = (n: number) => -n
        expect(cancelInverses([1, 2, -2, -1, 3], invert)).toEqual([3])
        expect(cancelInverses([1, 2, -1], invert)).toEqual([1, 2, -1])
    })
})
