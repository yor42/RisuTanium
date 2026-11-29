// The stored format of the trigger list in the object-list history (SC-0): the trigger ops, items and labels read on a
// character and a module and never on a chat; the span and `created` keys are strict; an array field value
// round-trips through completion and the planner while a lore text field still refuses one. Rows are the shapes the
// classic trigger editor writes (`triggerTemplates.ts`).
import { describe, expect, test } from 'vitest'
import { parseOwnerRecord, type LiveReader, type OwnerRecord } from '../historyModel'
import {
    completeObjOps,
    parseObjItem,
    parseObjLabel,
    parseObjOp,
    planObjStep,
    readObjField,
    type ObjFieldValue,
} from '../objectListOps'
import { characterOwnerKey, chatOwnerKey, moduleOwnerKey, type StoredOwnerKey } from '../ownerPhase'
import { applyEdits, diffEntry } from '../studioStoreProtocol'
import { modeTemplate, v1RowTemplate, v2EventTemplate } from '../../edit/triggerTemplates'

const KEYS: Record<'character' | 'chat' | 'module', StoredOwnerKey> = {
    character: characterOwnerKey('c1'),
    chat: chatOwnerKey('c1', 'k1'),
    module: moduleOwnerKey('m1'),
}

const [LUA_ROW] = modeTemplate('lua')
const [V2_HEADER, V2_FIRST_EVENT] = modeTemplate('v2')
const V1_ROW = v1RowTemplate()

// Counts of a content-identified row: one holder.
const COUNTS = { content: 1 }

const listInsert = { op: 'objInsert', list: 'trigger', index: 0, entry: LUA_ROW, counts: COUNTS, deletedId: 'D', span: 'list' }
const listRemove = { op: 'objRemove', list: 'trigger', index: 0, entry: LUA_ROW, counts: COUNTS, deletedId: 'E', span: 'list' }
const v2Insert = { op: 'objInsert', list: 'trigger', index: 1, entry: V2_FIRST_EVENT, counts: COUNTS, deletedId: 'F', span: 'v2' }
const createdInsert = { op: 'objInsert', list: 'trigger', index: 0, entry: LUA_ROW, counts: COUNTS, created: true }
const createdRemove = { op: 'objRemove', list: 'trigger', index: 0, entry: LUA_ROW, counts: COUNTS, created: true }
const setEffect = {
    op: 'objSet',
    list: 'trigger',
    index: 0,
    field: 'effect',
    before: { had: true, value: [] },
    after: { had: true, value: [{ type: 'triggerlua', code: 'x' }] },
    anchorBefore: 1,
    anchorAfter: 2,
}
const item = (span: unknown, index = 0): unknown => ({ id: 'D', at: 5, list: 'trigger', span, entries: [{ index, entry: LUA_ROW, counts: COUNTS }] })

const labelOf = (action: string, extra: Record<string, unknown> = {}): unknown => ({ kind: 'obj', list: 'trigger', action, name: null, ...extra })

function step(id: string, label: unknown, ops: unknown[]): unknown {
    return { id, at: 1, label, ops }
}

function recordOf(kind: keyof typeof KEYS, steps: unknown[], deleted: unknown[] = []): unknown {
    return { ownerKey: KEYS[kind], touchedAt: 4, done: steps, undone: [], deleted, restore: null }
}

function parse(kind: keyof typeof KEYS, record: unknown): OwnerRecord | null {
    return parseOwnerRecord(JSON.parse(JSON.stringify(record)), KEYS[kind])
}

const stepOf = (op: unknown, label: unknown = labelOf('add')): unknown => step('s1', label, [op])
const withKey = (op: object, key: string, value: unknown): object => ({ ...op, [key]: value })
const withoutKey = (op: object, key: string): object => {
    const copy: Record<string, unknown> = { ...op }
    delete copy[key]
    return copy
}

describe('TS7a: trigger ops, items and labels parse where the list is held', () => {
    test('a character and a module record hold every trigger op shape and read back deep-equal', () => {
        for (const kind of ['character', 'module'] as const) {
            const record = recordOf(
                kind,
                [
                    step('s1', labelOf('replace', { name: 'v2' }), [listRemove, listInsert, ...(kind === 'module' ? [createdInsert] : [])]),
                    step('s2', labelOf('add'), [v2Insert]),
                    step('s3', labelOf('edit', { field: 'effect' }), [setEffect]),
                    step('s4', labelOf('edit', { field: 'lua' }), [setEffect]),
                ],
                [item('list'), { ...(item('v2', 1) as object), id: 'F' }],
            )
            expect(parse(kind, record), kind).toEqual(record)
        }
    })

    test('a chat record refuses every trigger op, item and label', () => {
        expect(parse('chat', recordOf('chat', [stepOf(listInsert)]))).toBeNull()
        expect(parse('chat', recordOf('chat', [stepOf(setEffect)]))).toBeNull()
        expect(parse('chat', recordOf('chat', [], [item('list')]))).toBeNull()
        expect(parse('chat', recordOf('chat', [step('s1', labelOf('add'), [])]))).toBeNull()
    })

    // A label a chat accepts, so only the op-level guard (`isOpAllowedFor`) can refuse the record.
    test('a chat record under a neutral label refuses a trigger objInsert and a trigger objSet', () => {
        const neutral = { kind: 'restorePoint' }
        expect(parse('chat', recordOf('chat', [step('s1', neutral, [])]))).not.toBeNull()
        expect(parse('chat', recordOf('chat', [step('s1', neutral, [listInsert])]))).toBeNull()
        expect(parse('chat', recordOf('chat', [step('s1', neutral, [setEffect])]))).toBeNull()
    })

    test('replace parses as replace, and the label field lua is accepted', () => {
        expect(parseObjLabel(labelOf('replace', { name: 'lua' }) as Record<string, unknown>)).toMatchObject({ action: 'replace' })
        expect(parseObjLabel(labelOf('edit', { field: 'lua' }) as Record<string, unknown>)).toMatchObject({ field: 'lua' })
        expect(parseObjLabel(labelOf('edit', { field: 'nope' }) as Record<string, unknown>)).toBeNull()
    })
})

describe('TS7b: the span and created keys are strict', () => {
    test('a tagged op without a span, an untagged op with one and a span outside the values are refused', () => {
        expect(parseObjOp(withoutKey(listInsert, 'span'))).toBeNull()
        expect(parseObjOp(withKey(createdInsert, 'span', 'list'))).toBeNull()
        expect(parseObjOp(withKey(listInsert, 'span', 'x'))).toBeNull()
        expect(parseObjOp(listInsert)).not.toBeNull()
    })

    test('a v2 op or item at index 0 is refused; v1 and list may name index 0', () => {
        expect(parseObjOp(withKey(v2Insert, 'index', 0))).toBeNull()
        expect(parseObjOp(withKey(withKey(v2Insert, 'index', 0), 'span', 'v1'))).not.toBeNull()
        expect(parseObjItem(item('v2', 0))).toBeNull()
        expect(parseObjItem(item('v2', 1))).not.toBeNull()
        expect(parseObjItem(item('v1', 0))).not.toBeNull()
        expect(parseObjItem(item('list', 0))).not.toBeNull()
    })

    test('an item without a span is refused on a trigger and an item with one is refused on lore', () => {
        const bare = item('list') as Record<string, unknown>
        delete bare.span
        expect(parseObjItem(bare)).toBeNull()
        expect(parseObjItem({ ...(item('list') as object), list: 'lore' })).toBeNull()
    })

    test('a span on a lore op is refused, whatever the tag', () => {
        const loreOp = { op: 'objInsert', list: 'lore', index: 0, entry: { comment: 'x', content: 'y' }, counts: { content: 1 }, deletedId: 'D' }
        expect(parseObjOp(withKey(loreOp, 'span', 'list'))).toBeNull()
    })

    test('ops of one deleted id that disagree on the span make the step unreadable', () => {
        const split = [withKey(listInsert, 'span', 'v1'), listInsert]
        expect(parse('character', recordOf('character', [step('s1', labelOf('replace'), split)]))).toBeNull()
        const agree = [listInsert, withKey(listInsert, 'index', 1)]
        expect(parse('character', recordOf('character', [step('s1', labelOf('replace'), agree)]))).not.toBeNull()
    })

    test('created is true only, on a module trigger insert or remove, and never on lore', () => {
        expect(parseObjOp(withKey(createdInsert, 'created', false))).toBeNull()
        expect(parseObjOp(withKey(createdInsert, 'list', 'lore'))).toBeNull()
        expect(parseObjOp(withKey({ op: 'objSet', ...setEffect }, 'created', true))).toBeNull()
        expect(parse('module', recordOf('module', [stepOf(createdInsert)]))).not.toBeNull()
    })

    test('created is refused on a character record, which never creates the list', () => {
        expect(parse('character', recordOf('character', [stepOf(createdInsert)]))).toBeNull()
        expect(parse('chat', recordOf('chat', [stepOf(createdInsert)]))).toBeNull()
    })
})

describe('TS7c: created on a module insert and its inverse', () => {
    test('a created insert and a created remove both parse on a module', () => {
        expect(parse('module', recordOf('module', [stepOf(createdInsert), step('s2', labelOf('delete'), [createdRemove])]))).not.toBeNull()
    })
})

describe('TS7d: the anchor covers every key of a row', () => {
    test('a row differing only in lowLevelAccess or an unknown key has another anchor', async () => {
        const { entryAnchor } = await import('../objectListOps')
        const base = { ...LUA_ROW }
        expect(entryAnchor('trigger', { ...base, lowLevelAccess: true })).not.toBe(entryAnchor('trigger', base))
        expect(entryAnchor('trigger', { ...base, futureKey: 1 })).not.toBe(entryAnchor('trigger', base))
    })
})

function readerOf(rows: unknown[]): LiveReader {
    return { objList: () => rows } as unknown as LiveReader
}

const effectEdit = (value: unknown): { op: 'objSet'; list: 'trigger'; index: number; field: string; after: ObjFieldValue }[] => [
    { op: 'objSet', list: 'trigger', index: 0, field: 'effect', after: { had: true, value: value as never } },
]

describe('TS8: an array field value', () => {
    test('objSet effect with an array completes, parses and plans on the trigger list', () => {
        const rows = [structuredClone(LUA_ROW)]
        const done = completeObjOps(effectEdit([{ type: 'triggerlua', code: 'x' }]), readerOf(rows))
        expect(done.ok).toBe(true)
        if (done.ok === false) return
        const parsed = parseObjOp(JSON.parse(JSON.stringify(done.ops[0])))
        expect(parsed).toEqual(done.ops[0])
        const plan = planObjStep(done.ops, readerOf(rows), new Set(), true)
        expect(plan.ok).toBe(true)
    })

    test('an edit that only reorders the keys of the effect nets out', () => {
        const row = { ...structuredClone(LUA_ROW), effect: [{ type: 'triggerlua', code: 'x' }] }
        expect(completeObjOps(effectEdit([{ code: 'x', type: 'triggerlua' }]), readerOf([row]))).toEqual({ ok: false, reason: 'unchanged' })
    })

    test('a lore text field holding an array is refused at completion and at parse, and reads as unreadable', () => {
        const lore = [{ comment: 'a', key: ['x'], content: 'c' }]
        const asLore = [{ op: 'objSet', list: 'lore', index: 0, field: 'comment', after: { had: true, value: ['x'] } }] as never
        expect(completeObjOps(asLore, readerOf(lore))).toEqual({ ok: false, reason: 'precondition' })
        const op = { op: 'objSet', list: 'lore', index: 0, field: 'comment', before: { had: false }, after: { had: true, value: ['x'] }, anchorBefore: 1, anchorAfter: 2 }
        expect(parseObjOp(op)).toBeNull()
        expect(readObjField({ key: ['x'] }, 'key', 'lore')).toBeNull()
        expect(readObjField({ effect: [1] }, 'effect', 'trigger')).toEqual({ had: true, value: [1] })
        expect(readObjField({ effect: [1] }, 'effect')).toBeNull()
    })

    test('an object value on an array field and a non-array value are refused at parse', () => {
        const bad = (value: unknown): unknown => ({ ...setEffect, after: { had: true, value } })
        expect(parseObjOp(bad({ a: 1 }))).toBeNull()
        expect(parseObjOp(bad('x'))).toBeNull()
        expect(parseObjOp(bad([]))).not.toBeNull()
    })

    test('an own __proto__ key and a nesting deeper than the delta depth survive diffEntry and applyEdits', () => {
        const nested = (depth: number): unknown => (depth === 0 ? { leaf: 1 } : { inner: [nested(depth - 1)] })
        const base = { effect: [JSON.parse('{"__proto__":{"a":1},"deep":' + JSON.stringify(nested(6)) + '}')] }
        const next = { effect: [JSON.parse('{"__proto__":{"a":2},"deep":' + JSON.stringify(nested(7)) + '}')] }
        const edits = diffEntry(next, base)
        expect(edits).not.toBeNull()
        const applied = applyEdits(base, edits ?? [])
        expect(JSON.stringify(applied)).toBe(JSON.stringify(next))
        expect(Object.keys(applied.effect[0] as object)).toContain('__proto__')
    })
})

describe('the templates the tests build from', () => {
    test('a V1 row and a V2 event are plain rows with array conditions and effect', () => {
        for (const row of [V1_ROW, v2EventTemplate(), V2_HEADER]) {
            expect(Array.isArray(row.conditions)).toBe(true)
            expect(Array.isArray(row.effect)).toBe(true)
        }
    })
})
