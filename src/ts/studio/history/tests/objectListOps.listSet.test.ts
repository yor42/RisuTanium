import { describe, expect, test } from 'vitest'
import { OBJ_LIST_FIELDS, type ObjListName } from '../objectLists'
import { invertObjOp, isObjFamilyOp, parseObjLabel, parseObjOp } from '../objectListOps'
import { holdsObjList, invertOp, isOpAllowedFor, parseLabel, type OwnerKind } from '../historyModel'

const LISTS = Object.keys(OBJ_LIST_FIELDS) as ObjListName[]
const KINDS: OwnerKind[] = ['character', 'chat', 'module']
const STORED = { z: 1, a: [2, { y: 'q', b: null }] }

const forward = (list: ObjListName = 'trigger', before: unknown = STORED) => ({ op: 'objListSet', list, before, after: [] })

describe('objListSet: the stored shape', () => {
    test('a non-list value to the empty list parses, with the key order of the value kept', () => {
        const op = parseObjOp(JSON.parse(JSON.stringify(forward())))
        expect(op).toEqual({ op: 'objListSet', list: 'trigger', before: STORED, after: [] })
        expect(JSON.stringify((op as { before: unknown }).before)).toBe(JSON.stringify(STORED))
        expect(isObjFamilyOp(op as never)).toBe(true)
    })

    test('the inverse (empty list to a non-list value) parses', () => {
        expect(parseObjOp({ op: 'objListSet', list: 'regex', before: [], after: 'text' })).toEqual({ op: 'objListSet', list: 'regex', before: [], after: 'text' })
    })

    test.each(['text', 0, true, false, {}, { k: 1 }])('the non-list side %j is accepted', (value) => {
        expect(parseObjOp(forward('lore', value))).not.toBeNull()
    })

    test.each([
        ['both sides lists', { op: 'objListSet', list: 'trigger', before: [1], after: [] }],
        ['neither side the empty list', { op: 'objListSet', list: 'trigger', before: 'a', after: 'b' }],
        ['both sides empty', { op: 'objListSet', list: 'trigger', before: [], after: [] }],
        ['a null old side', { op: 'objListSet', list: 'trigger', before: null, after: [] }],
        ['a null new side', { op: 'objListSet', list: 'trigger', before: [], after: null }],
        ['a missing before', { op: 'objListSet', list: 'trigger', after: [] }],
        ['an extra key', { ...forward(), extra: 1 }],
        ['a tag', { ...forward(), tag: 'x' }],
        ['a created flag', { ...forward(), created: true }],
        ['an unknown list', forward('nope' as ObjListName)],
    ])('%s is refused', (_name, value) => {
        expect(parseObjOp(value)).toBeNull()
    })

    test('the inverse swaps the sides and is its own inverse', () => {
        const op = parseObjOp(forward())
        expect(op).not.toBeNull()
        const inverse = invertObjOp(op as never)
        expect(inverse).toEqual({ op: 'objListSet', list: 'trigger', before: [], after: STORED })
        expect(invertObjOp(inverse)).toEqual(op)
        expect(invertOp(op as never)).toEqual(inverse)
    })
})

describe('objListSet: kind acceptance follows the list the kind holds', () => {
    test.each(KINDS.flatMap((kind) => LISTS.map((list) => [kind, list] as const)))('%s / %s', (kind, list) => {
        const op = parseObjOp(forward(list))
        expect(op).not.toBeNull()
        expect(isOpAllowedFor(kind, op as never)).toBe(holdsObjList(kind, list))
        expect(parseLabel({ kind: 'obj', list, action: 'reset', name: null }, kind) !== null).toBe(holdsObjList(kind, list))
    })

    test('the reset label parses with its fields', () => {
        expect(parseObjLabel({ kind: 'obj', list: 'trigger', action: 'reset', name: null })).toEqual({ kind: 'obj', list: 'trigger', action: 'reset', name: null })
    })

    test('an action outside the table is still refused', () => {
        expect(parseObjLabel({ kind: 'obj', list: 'trigger', action: 'wipe', name: null })).toBeNull()
    })
})