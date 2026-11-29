// The planner checks of the trigger list on every route (SC-0): T1 (a list the owner does not hold as a list is
// refused whole, with its own kind), T4 (a `list` run is the whole list, with tags on and off), the header guard for a
// span that leaves row 0 alone, and the restore rule. The planner never reads a mode: the empty-list mode switch plans
// with no mode refusal.
import { describe, expect, test } from 'vitest'
import { objRefusalOf, planRestoreDeleted, type LiveReader, type OwnerRecord } from '../historyModel'
import {
    completeObjOps,
    planObjStep,
    unreadableTableListOf,
    type ObjDeletedItem,
    type ObjFamilyOp,
    type ObjInsertOp,
    type ObjRemoveOp,
    type ObjDraft,
} from '../objectListOps'
import { triggerRestoreRule } from '../triggerRestore'
import { modeTemplate, v1RowTemplate, v2EventTemplate } from '../../edit/triggerTemplates'

const [LUA_ROW] = modeTemplate('lua')
const [HEADER, EVENT] = modeTemplate('v2')
const V1_ROW = v1RowTemplate()
const COUNTS = { content: 1 }

function reader(rows: unknown[] | null, absent = false): LiveReader {
    return { objList: () => rows, objListAbsent: () => absent, greetings: () => null } as unknown as LiveReader
}

function insert(index: number, entry: object, extra: Partial<ObjInsertOp> = {}): ObjInsertOp {
    return { op: 'objInsert', list: 'trigger', index, entry: structuredClone(entry) as ObjInsertOp['entry'], counts: COUNTS, ...extra }
}

function remove(index: number, entry: object, extra: Partial<ObjRemoveOp> = {}): ObjRemoveOp {
    return { op: 'objRemove', list: 'trigger', index, entry: structuredClone(entry) as ObjRemoveOp['entry'], counts: COUNTS, ...extra }
}

const plan = (ops: ObjFamilyOp[], rows: unknown[] | null, listed: string[] = [], tags = true) => planObjStep(ops, reader(rows), new Set(listed), tags)

describe('TS7p T1: an unreadable list is refused with its own kind', () => {
    test('an untagged op and a tagged run on a non-list refuse unreadable; lore keeps changed', () => {
        const single = plan([insert(0, V1_ROW)], null)
        expect(single.ok === false && single.failure.kind).toBe('unreadable')
        const run = plan([insert(0, LUA_ROW, { deletedId: 'D', span: 'list' })], null, ['D'])
        expect(run.ok === false && run.failure.kind).toBe('unreadable')
        // A tag failure never hides it: the item is not listed, yet the refusal names the list.
        const unlisted = plan([insert(0, LUA_ROW, { deletedId: 'D', span: 'list' })], null, [])
        expect(unlisted.ok === false && unlisted.failure.kind).toBe('unreadable')
        const lore = planObjStep([{ op: 'objInsert', list: 'lore', index: 0, entry: { comment: 'x' }, counts: { content: 1 } }], reader(null), new Set(), true)
        expect(lore.ok === false && lore.failure.kind).toBe('changed')
    })

    test('with tags off (the already witness) the same refusal holds', () => {
        const witness = plan([insert(0, V1_ROW)], null, [], false)
        expect(witness.ok === false && witness.failure.kind).toBe('unreadable')
    })

    test('objRefusalOf keeps unreadable whatever kind the caller passes', () => {
        const failed = plan([insert(0, V1_ROW)], null)
        if (failed.ok !== false) throw new Error('expected a refusal')
        for (const kind of ['changed', 'idTaken'] as const) {
            expect(objRefusalOf(failed.failure, [], kind)).toEqual({ list: 'trigger', kind: 'unreadable' })
        }
    })

    test('unreadableTableListOf names the first draft list with a restore rule and no readable list', () => {
        const drafts: ObjDraft[] = [{ op: 'objInsert', list: 'trigger', index: 0, entry: V1_ROW }]
        expect(unreadableTableListOf(drafts, reader(null))).toBe('trigger')
        expect(unreadableTableListOf(drafts, reader([]))).toBeNull()
        const lore: ObjDraft[] = [{ op: 'objInsert', list: 'lore', index: 0, entry: { comment: 'x' } }]
        expect(unreadableTableListOf(lore, reader(null))).toBeNull()
        const unknown = [{ op: 'objInsert', list: 'nope', index: 0, entry: {} }] as unknown as ObjDraft[]
        expect(unreadableTableListOf(unknown, reader(null))).toBeNull()
        expect(unreadableTableListOf([{ op: 'propSet', prop: 'loreSettings', after: { had: false } }], reader(null))).toBeNull()
    })
})

describe('TS7p T4: a list run is the whole list on every route', () => {
    test('a list remove run that leaves rows is changed, one that empties the list is planned', () => {
        const rows = [LUA_ROW, V1_ROW]
        const partial = plan([remove(1, V1_ROW, { deletedId: 'E', span: 'list' })], structuredClone(rows), [])
        expect(partial.ok === false && partial.failure.kind).toBe('changed')
        const whole = plan([remove(1, V1_ROW, { deletedId: 'E', span: 'list' }), remove(0, LUA_ROW, { deletedId: 'E', span: 'list' })], structuredClone(rows), [])
        expect(whole.ok).toBe(true)
        const witness = plan([remove(1, V1_ROW, { deletedId: 'E', span: 'list' })], structuredClone(rows), [], false)
        expect(witness.ok === false && witness.failure.kind).toBe('changed')
    })

    test('a list insert run into a non-empty list is changed, into an empty list is planned', () => {
        const op = insert(0, LUA_ROW, { deletedId: 'D', span: 'list' })
        const crowded = plan([op], [V1_ROW], ['D'])
        expect(crowded.ok === false && crowded.failure.kind).toBe('changed')
        expect(plan([op], [], ['D']).ok).toBe(true)
        const witness = plan([op], [V1_ROW], [], false)
        expect(witness.ok === false && witness.failure.kind).toBe('changed')
    })

    test('a v1 or v2 run may leave other rows in place', () => {
        expect(plan([remove(1, EVENT, { deletedId: 'F', span: 'v2' })], [HEADER, EVENT], []).ok).toBe(true)
        expect(plan([insert(1, EVENT, { deletedId: 'F', span: 'v2' })], [HEADER], ['F']).ok).toBe(true)
    })
})

describe('TS7p completion: the span and created keys the completed ops carry', () => {
    test('a tagged insert and a tagged remove draft keep their span on the completed op', () => {
        const done = completeObjOps(
            [
                { op: 'objRemove', list: 'trigger', index: 1, deletedId: 'F', span: 'v2' },
                { op: 'objInsert', list: 'trigger', index: 1, entry: EVENT, deletedId: 'G', span: 'v2' },
            ],
            reader([HEADER, EVENT]),
        )
        if (!done.ok) throw new Error('expected completion')
        expect(done.ops.map((op) => (op.op === 'objInsert' || op.op === 'objRemove' ? [op.deletedId, op.span] : null))).toEqual([['F', 'v2'], ['G', 'v2']])
    })

    test('only the first insert into an absent list is stamped created', () => {
        const done = completeObjOps(
            [
                { op: 'objInsert', list: 'trigger', index: 0, entry: HEADER },
                { op: 'objInsert', list: 'trigger', index: 1, entry: EVENT },
            ],
            reader([], true),
        )
        if (!done.ok) throw new Error('expected completion')
        expect(done.ops.map((op) => (op.op === 'objInsert' ? op.created : 'other'))).toEqual([true, undefined])
    })

    test('a remove write carries created for an object row and for a non-object row', () => {
        const object = planObjStep([remove(0, LUA_ROW, { created: true })], reader([LUA_ROW]), new Set(), true)
        expect(object.ok && object.writes).toEqual([{ op: 'objRemove', list: 'trigger', index: 0, created: true }])
        const primitive = planObjStep([remove(0, 5 as unknown as object, { created: true })], reader([5]), new Set(), true)
        expect(primitive.ok && primitive.writes).toEqual([{ op: 'objRemove', list: 'trigger', index: 0, created: true }])
    })
})

describe('TS7p P3: a span that leaves row 0 alone never names index 0', () => {
    test('a direct v2 op at index 0 is changed, a v1 op at index 0 is not', () => {
        const bad = plan([insert(0, EVENT, { deletedId: 'F', span: 'v2' })], [HEADER], ['F'])
        expect(bad.ok === false && bad.failure.kind).toBe('changed')
        const bad2 = plan([remove(0, HEADER, { deletedId: 'F', span: 'v2' })], [HEADER], [])
        expect(bad2.ok === false && bad2.failure.kind).toBe('changed')
        expect(plan([insert(0, V1_ROW, { deletedId: 'F', span: 'v1' })], [], ['F']).ok).toBe(true)
    })
})

describe('TS7p empty switch: untagged template inserts plan with no mode refusal', () => {
    test('a switch of an empty or absent list plans forward and inverse', () => {
        const forward = modeTemplate('v2').map((row, index) => insert(index, row))
        expect(planObjStep(forward, reader([]), new Set(), true).ok).toBe(true)
        const absent = modeTemplate('lua').map((row, index) => insert(index, row, index === 0 ? { created: true } : {}))
        const done = planObjStep(absent, reader([], true), new Set(), true)
        expect(done.ok).toBe(true)
        const inverse = [remove(0, LUA_ROW, { created: true })]
        const undone = planObjStep(inverse, reader(structuredClone([LUA_ROW])), new Set(), true)
        expect(undone.ok && undone.writes).toEqual([{ op: 'objRemove', list: 'trigger', index: 0, created: true }])
        expect(planObjStep(forward, reader([]), new Set(), false).ok).toBe(true)
    })
})

function itemOf(span: ObjDeletedItem['span'], entries: ObjDeletedItem['entries'], id = 'D'): ObjDeletedItem {
    return { id, at: 1, list: 'trigger', span, entries }
}

const recordOf = (item: ObjDeletedItem): OwnerRecord => ({ ownerKey: 'character:c1', touchedAt: 1, done: [], undone: [], deleted: [item], restore: null }) as unknown as OwnerRecord

describe('the restore rule', () => {
    const entry = (index: number, row: object) => ({ index, entry: structuredClone(row) as Record<string, never>, counts: COUNTS })

    test('T1 comes before the generic null return: the kind is unreadable on a trigger item and changed on a lore item', () => {
        const trigger = planRestoreDeleted(recordOf(itemOf('list', [entry(0, LUA_ROW)])), 'D', reader(null), null)
        expect('obj' in trigger ? trigger.obj : undefined).toEqual({ list: 'trigger', kind: 'unreadable' })
        const loreItem = { id: 'D', at: 1, list: 'lore', entries: [{ index: 0, entry: { comment: 'x' }, counts: { content: 1 } }] }
        const lore = planRestoreDeleted(recordOf(loreItem as unknown as ObjDeletedItem), 'D', reader(null), null)
        expect('obj' in lore ? lore.obj : undefined).toEqual({ list: 'lore', kind: 'changed' })
    })

    test('a list item replaces the live rows: newId is called once, E tags every remove, D every insert', () => {
        const calls: string[] = []
        const newId = (): string => {
            calls.push('E')
            return 'E'
        }
        const live = [structuredClone(HEADER), structuredClone(EVENT), structuredClone(V1_ROW)]
        const result = triggerRestoreRule(itemOf('list', [entry(0, LUA_ROW)]), live, false, newId)
        expect(calls).toHaveLength(1)
        expect(result.ok && result.removes).toEqual([
            { op: 'objRemove', list: 'trigger', index: 2, deletedId: 'E', span: 'list' },
            { op: 'objRemove', list: 'trigger', index: 1, deletedId: 'E', span: 'list' },
            { op: 'objRemove', list: 'trigger', index: 0, deletedId: 'E', span: 'list' },
        ])
        expect(result.ok && result.inserts.map((op) => [op.index, op.deletedId, op.span, op.created])).toEqual([[0, 'D', 'list', undefined]])
    })

    test('an empty or absent live list calls no newId and an absent one marks the first insert created', () => {
        const never = (): string => {
            throw new Error('newId must not be called')
        }
        const empty = triggerRestoreRule(itemOf('list', [entry(0, LUA_ROW), entry(1, V1_ROW)]), [], false, never)
        expect(empty.ok && empty.removes).toEqual([])
        const absent = triggerRestoreRule(itemOf('list', [entry(0, LUA_ROW), entry(1, V1_ROW)]), [], true, never)
        expect(absent.ok && absent.inserts.map((op) => op.created)).toEqual([true, undefined])
    })

    test('a list item is refused when a live row is not a plain object, or when no newId is given', () => {
        expect(triggerRestoreRule(itemOf('list', [entry(0, LUA_ROW)]), ['x'], false, () => 'E')).toEqual({ ok: false, kind: 'unreadable' })
        expect(triggerRestoreRule(itemOf('list', [entry(0, LUA_ROW)]), [V1_ROW], false, undefined)).toEqual({ ok: false, kind: 'unreadable' })
        expect(triggerRestoreRule(itemOf('list', [entry(0, LUA_ROW)]), null, false, () => 'E')).toEqual({ ok: false, kind: 'unreadable' })
    })

    test('a v1 or v2 item is accepted exactly when the live span equals its span', () => {
        const v2Item = itemOf('v2', [entry(1, EVENT)])
        expect(triggerRestoreRule(v2Item, [HEADER], false, undefined).ok).toBe(true)
        expect(triggerRestoreRule(v2Item, [V1_ROW], false, undefined)).toEqual({ ok: false, kind: 'modeDiffers' })
        expect(triggerRestoreRule(v2Item, [], false, undefined)).toEqual({ ok: false, kind: 'modeDiffers' })
        expect(triggerRestoreRule(v2Item, [LUA_ROW], false, undefined)).toEqual({ ok: false, kind: 'modeDiffers' })
        const v1Item = itemOf('v1', [entry(0, V1_ROW)])
        expect(triggerRestoreRule(v1Item, [], false, undefined).ok).toBe(true)
        expect(triggerRestoreRule(v1Item, [V1_ROW], false, undefined).ok).toBe(true)
        expect(triggerRestoreRule(v1Item, [HEADER, EVENT], false, undefined)).toEqual({ ok: false, kind: 'modeDiffers' })
        expect(triggerRestoreRule(v1Item, ['x'], false, undefined)).toEqual({ ok: false, kind: 'modeDiffers' })
    })

    test('a v1 item whose row would turn the list into Lua is refused as modeWouldChange', () => {
        const luaRowItem = itemOf('v1', [entry(0, LUA_ROW)])
        expect(triggerRestoreRule(luaRowItem, [], false, undefined)).toEqual({ ok: false, kind: 'modeWouldChange' })
        expect(triggerRestoreRule(luaRowItem, [V1_ROW], false, undefined)).toEqual({ ok: false, kind: 'modeWouldChange' })
    })

    test('row content never decides acceptance: an event of any content restores into its own mode', () => {
        const odd = itemOf('v2', [entry(1, { comment: 'odd', type: 'start', conditions: [], effect: [{ type: 'triggerlua', code: '' }] })])
        expect(triggerRestoreRule(odd, [HEADER, EVENT], false, undefined).ok).toBe(true)
        expect(triggerRestoreRule(odd, [V1_ROW], false, undefined)).toEqual({ ok: false, kind: 'modeDiffers' })
        expect(v2EventTemplate().effect).toEqual([])
    })
})
