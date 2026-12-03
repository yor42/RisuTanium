// @vitest-environment node
/**
 * The pure layer of an Iris list suggestion: the step builders, the resolvers and the planners, over plain row arrays.
 * No store and no service run here; the planner's scratch copy is the only list written.
 */
import { describe, expect, test } from 'vitest'
import type { LiveReader } from 'src/ts/studio/history/historyModel'
import { canonicalJson } from 'src/ts/studio/history/objectListOps'
import { trackedOf } from 'src/ts/studio/edit/loreListModel'
import { loreDelete, loreMove } from 'src/ts/studio/edit/loreListOps'
import { regexDelete, regexMove } from 'src/ts/studio/edit/regexListOps'
import {
    irisLoreAdd,
    irisLoreChange,
    irisRegexAdd,
    irisRegexChange,
    planGreetings,
    planLore,
    planRegex,
    resolveLoreTarget,
    resolveRegexTarget,
    sameCanonical,
    sameLists,
    type LorePlanChange,
} from '../irisListPlan'

type Row = Record<string, unknown>

const FOLDER_KEY = 'folder:f1'

const entry = (n: number, extra: Row = {}): Row => ({ key: `k${n}`, comment: `E${n}`, content: `c${n}`, mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false, bookVersion: 2, ...extra })
const folder = (): Row => ({ key: FOLDER_KEY, comment: 'F1', content: '', mode: 'folder', insertorder: 100, alwaysActive: false, secondkey: '', selective: false, bookVersion: 2 })
const script = (n: number, extra: Row = {}): Row => ({ comment: `S${n}`, in: `in${n}`, out: `out${n}`, type: 'editinput', ...extra })

const readerOf = (list: 'lore' | 'regex', rows: unknown[]): LiveReader => ({
    field: () => ({ had: false }),
    greetings: () => null,
    fmIndex: () => null,
    objList: (name) => (name === list ? rows : null),
})

function expectOk<T extends { ok: boolean }>(plan: T): Extract<T, { ok: true }> {
    if (plan.ok === false) throw new Error(JSON.stringify(plan))
    return plan as Extract<T, { ok: true }>
}

describe('T-P3 the canonical comparer', () => {
    test('a value with no JSON form equals nothing, itself included', () => {
        const odd = { a: 1n }
        expect(canonicalJson(odd)).toBeNull()
        expect(sameCanonical(odd, odd)).toBe(false)
        expect(sameLists([odd], [odd])).toBe(false)
        expect(sameLists([{ a: 1, b: [1, 2] }], [{ b: [1, 2], a: 1 }])).toBe(true)
        expect(sameLists([{ a: 1 }], [{ a: 1 }, { a: 2 }])).toBe(false)
        expect(sameLists([], [])).toBe(true)
    })
})

describe('the resolvers', () => {
    test('a lore target is found by its unique id wherever it moved', () => {
        const rows = [entry(0, { id: 'a' }), entry(1, { id: 'b' }), entry(2, { id: 'c' })]
        const target = { index: 1, id: 'b', json: canonicalJson(rows[1]) as string, twins: 1 }
        expect(resolveLoreTarget([rows[2], rows[0], rows[1]], target)).toBe(2)
    })

    test('an id-less target is found by its index while equal, else by the only equal row, else not at all', () => {
        const rows = [entry(0), entry(1), entry(2)]
        const target = { index: 1, id: null, json: canonicalJson(rows[1]) as string, twins: 1 }
        expect(resolveLoreTarget(rows, target)).toBe(1)
        expect(resolveLoreTarget([rows[1], rows[0], rows[2]], target)).toBe(0)
        expect(resolveLoreTarget([rows[0], { ...rows[1], content: 'edited' }, rows[2]], target)).toBeNull()
        expect(resolveLoreTarget([rows[1], rows[1], rows[2]], { ...target, index: 2 })).toBeNull()
        expect(resolveLoreTarget([rows[1], rows[1], rows[2]], { ...target, index: 1 })).toBe(1)
    })

    test('P2 an id-less target whose read list held a twin is not taken for the surviving twin when its row moved', () => {
        // Regression reproducer for the twin count: without it the lone equal row would be taken for the twin that was read.
        const rows = [entry(0), entry(1)]
        const json = canonicalJson(rows[0]) as string
        const twinned = { index: 1, id: null, json, twins: 2 }
        expect(resolveLoreTarget([rows[0], rows[1]], twinned)).toBeNull()
        expect(resolveLoreTarget([rows[0], rows[0], rows[1]], twinned)).toBe(1)
        expect(resolveLoreTarget([rows[0], rows[1]], { ...twinned, twins: 1 })).toBe(0)
    })

    test('a regex target follows the Studio identity rule', () => {
        const rows = [script(0), script(1), script(2)]
        const json = canonicalJson(rows[1]) as string
        expect(resolveRegexTarget(rows, { index: 1, json, twins: 1 })).toBe(1)
        expect(resolveRegexTarget([rows[1], rows[0], rows[2]], { index: 1, json, twins: 1 })).toBe(0)
        expect(resolveRegexTarget([rows[1], rows[0], rows[2]], { index: 1, json, twins: 2 })).toBeNull()
    })
})

describe('T-P4 the step shapes', () => {
    const rows = (): Row[] => [entry(0), entry(1, { id: 'u1' }), entry(2), entry(3)]

    test('an add is exactly one objInsert at the end of the list, with no folder', () => {
        const live = rows()
        const result = irisLoreAdd({ comment: 'New', key: 'a,b', secondkey: '', content: 'text', alwaysActive: false, selective: false, insertorder: 100, useRegex: false }, 'id-new').build('d', readerOf('lore', live))
        if (result.ok === false) throw new Error('refused')
        expect(result.drafts).toHaveLength(1)
        expect(result.drafts[0]).toMatchObject({ op: 'objInsert', list: 'lore', index: 4 })
        expect(Object.keys((result.drafts[0] as { entry: object }).entry)).not.toContain('folder')
        const again = irisLoreAdd({ comment: '', key: '', secondkey: '', content: '', alwaysActive: false, selective: false, insertorder: 100, useRegex: false }, 'u1').build('d', readerOf('lore', live))
        expect(again).toMatchObject({ ok: false })
    })

    test('a change is only objSet drafts, one per changed field, all on one index', () => {
        const live = rows()
        const tracked = trackedOf(live, 2)!
        const result = irisLoreChange(tracked, 2, { content: 'new', insertorder: 5 }, { content: { had: true, value: 'c2' }, insertorder: { had: true, value: 100 } }).build('d', readerOf('lore', live))
        if (result.ok === false) throw new Error('refused')
        expect(result.drafts.map((draft) => draft.op)).toEqual(['objSet', 'objSet'])
        expect(new Set(result.drafts.map((draft) => (draft as { index: number }).index))).toEqual(new Set([2]))
        expect(result.drafts.map((draft) => (draft as { field: string }).field)).toEqual(['content', 'insertorder'])
        expect(result.drafts.some((draft) => draft.op === 'objRemove' || draft.op === 'propSet' || draft.op === 'objListSet')).toBe(false)
    })

    test('a regex add is one objInsert and a regex change only objSet drafts', () => {
        const live = [script(0), script(1)]
        const add = irisRegexAdd({ comment: 'n', in: 'a', out: 'b', type: 'editinput', flag: 'gi' }).build('d', readerOf('regex', live))
        if (add.ok === false) throw new Error('refused')
        expect(add.drafts).toEqual([{ op: 'objInsert', list: 'regex', index: 2, entry: { comment: 'n', in: 'a', out: 'b', type: 'editinput', flag: 'gi', ableFlag: true } }])
        const change = irisRegexChange(canonicalJson(live[1]) as string, 1, 1, { out: 'x', flag: 'g' }).build('d', readerOf('regex', live))
        if (change.ok === false) throw new Error('refused')
        expect(change.drafts.map((draft) => [draft.op, (draft as { field: string }).field])).toEqual([['objSet', 'out'], ['objSet', 'flag'], ['objSet', 'ableFlag']])
    })

    test('a delete and a move are the stock drafts of the same call', () => {
        const live = [entry(0), entry(1, { id: 'u1' }), entry(2), entry(3)]
        const del = expectOk(planLore(live, [{ op: 'delete', at: 2 }]))
        const stockDelete = loreDelete(trackedOf(live, 2)!, 2).build('plan-0', readerOf('lore', live))
        if (stockDelete.ok === false) throw new Error('refused')
        expect(del.steps[0].drafts).toEqual(stockDelete.drafts)

        const move = expectOk(planLore(live, [{ op: 'move', at: 3, anchorAt: 1 }]))
        const stockMove = loreMove(trackedOf(live, 3)!, 3, { container: null, before: trackedOf(live, 1), beforeHint: 1 }).build('plan-0', readerOf('lore', live))
        if (stockMove.ok === false) throw new Error('refused')
        expect(move.steps[0].drafts).toEqual(stockMove.drafts)

        const scripts = [script(0), script(1), script(2)]
        const json = canonicalJson(scripts[2]) as string
        const regexMoved = expectOk(planRegex(scripts, [{ op: 'move', at: 2, json, twins: 1, anchorAt: 0 }]))
        const stockRegexMove = regexMove(scripts[2], 2, { to: 0 }, 1).build('plan-0', readerOf('regex', scripts))
        if (stockRegexMove.ok === false) throw new Error('refused')
        expect(regexMoved.steps[0].drafts).toEqual(stockRegexMove.drafts)
        const regexDeleted = expectOk(planRegex(scripts, [{ op: 'delete', at: 1, json: canonicalJson(scripts[1]) as string, twins: 1 }]))
        const stockRegexDelete = regexDelete(scripts[1], 1, 1).build('plan-0', readerOf('regex', scripts))
        if (stockRegexDelete.ok === false) throw new Error('refused')
        expect(regexDeleted.steps[0].drafts).toEqual(stockRegexDelete.drafts)
    })
})

describe('planLore', () => {
    test('a change writes the planned list and leaves the other rows alone', () => {
        const live = [entry(0), entry(1), entry(2)]
        const plan = expectOk(planLore(live, [{ op: 'change', at: 1, set: { content: 'new' }, before: { content: { had: true, value: 'c1' } } }]))
        expect(plan.expected).toEqual([entry(0), entry(1, { content: 'new' }), entry(2)])
        expect(live[1]).toEqual(entry(1))
    })

    test('a delete before a later change addresses the later row at its shifted index', () => {
        const live = [entry(0), entry(1), entry(2), entry(3)]
        const plan = expectOk(planLore(live, [
            { op: 'delete', at: 0 },
            { op: 'change', at: 2, set: { content: 'new' }, before: { content: { had: true, value: 'c2' } } },
            { op: 'move', at: 3, anchorAt: 1 },
        ]))
        expect(plan.steps.map((step) => step.hint)).toEqual([0, 1, 2])
        expect(plan.steps[2].anchorHint).toBe(0)
        expect(plan.expected).toEqual([entry(3), entry(1), entry(2, { content: 'new' })])
    })

    test('T-S11 an id-less anchor that an earlier change moved is refused, naming the change', () => {
        const live = [entry(0), entry(1), entry(2), entry(3)]
        const changes: LorePlanChange[] = [
            { op: 'move', at: 2, anchorAt: 0 },
            { op: 'move', at: 3, anchorAt: 2 },
        ]
        const plan = planLore(live, changes)
        expect(plan).toMatchObject({ ok: false, change: 2 })
        if (plan.ok === false) expect(plan.error).toMatch(/Change 2.*earlier change/)
        const withId = [entry(0), entry(1), entry(2, { id: 'u2' }), entry(3)]
        const ok = expectOk(planLore(withId, changes))
        expect(ok.expected).toEqual([withId[3], withId[2], withId[0], withId[1]])
    })

    test('a move that changes nothing is refused', () => {
        const live = [entry(0), entry(1), entry(2)]
        expect(planLore(live, [{ op: 'move', at: 1, anchorAt: 2 }])).toMatchObject({ ok: false, change: 1 })
        expect(planLore(live, [{ op: 'move', at: 2, anchorAt: null }])).toMatchObject({ ok: false })
    })

    test('a folder row is not a target, and a move stays in its folder', () => {
        const live = [folder(), entry(0, { folder: FOLDER_KEY }), entry(1, { folder: FOLDER_KEY }), entry(2)]
        expect(planLore(live, [{ op: 'delete', at: 0 }])).toMatchObject({ ok: false })
        const plan = expectOk(planLore(live, [{ op: 'move', at: 1, anchorAt: null }]))
        expect(plan.expected).toEqual([live[0], live[2], live[1], live[3]])
        expect(plan.steps[0].container).toBe(FOLDER_KEY)
        expect(plan.steps[0].from).toEqual({ n: 1, total: 2, folder: 'F1' })
        expect(plan.steps[0].after).toEqual({ n: 2, total: 2, folder: 'F1' })
        expect(Object.keys((plan.expected[2] as Row))).not.toContain('extra')
    })

    test('an add appends at the end and a later change does not shift it', () => {
        const live = [entry(0), entry(1)]
        const plan = expectOk(planLore(live, [
            { op: 'add', id: 'new-id', values: { comment: 'N', key: '', secondkey: '', content: 'x', alwaysActive: false, selective: false, insertorder: 100, useRegex: false } },
            { op: 'delete', at: 0 },
        ]))
        expect(plan.expected.map((row) => (row as Row).comment)).toEqual(['E1', 'N'])
        expect(plan.steps.map((step) => step.hint)).toEqual([2, 0])
    })
})

describe('T-P1 hints over seeded lists', () => {
    function rng(seed: number): () => number {
        let s = seed >>> 0
        return () => {
            s = (s * 1664525 + 1013904223) >>> 0
            return s / 4294967296
        }
    }

    test('every move hint hits its entry, and the planned list is a reordering of the read one', () => {
        let succeeded = 0
        for (let seed = 1; seed <= 300; seed++) {
            const next = rng(seed)
            const live: Row[] = [folder()]
            const bases: number[] = []
            for (let i = 0; i < 12; i++) {
                const inFolder = i < 4
                const twin = i % 5 === 4
                const row = entry(twin ? 99 : i, { ...(inFolder ? { folder: FOLDER_KEY } : {}), ...(i % 3 === 0 ? { id: `id${i}` } : {}) })
                live.push(row)
                bases.push(i)
            }
            const targets = live.map((_, i) => i).filter((i) => i > 0)
            const count = 1 + Math.floor(next() * 10)
            const used = new Set<number>()
            const changes: LorePlanChange[] = []
            for (let k = 0; k < count; k++) {
                const at = targets[Math.floor(next() * targets.length)]
                if (used.has(at)) continue
                used.add(at)
                const members = targets.filter((i) => i !== at && ((live[i].folder === FOLDER_KEY) === (live[at].folder === FOLDER_KEY)))
                const anchor = next() < 0.3 ? null : members[Math.floor(next() * members.length)]
                changes.push({ op: 'move', at, anchorAt: anchor ?? null })
            }
            const plan = planLore(live, changes)
            if (plan.ok === false) {
                expect(plan.error).toMatch(/change nothing|earlier change/)
                continue
            }
            succeeded++
            const order = live.map((_, i) => i)
            changes.forEach((change, k) => {
                if (change.op !== 'move') return
                expect(plan.steps[k].hint).toBe(order.indexOf(change.at))
                order.splice(order.indexOf(change.at), 1)
                const inFolder = live[change.at].folder === FOLDER_KEY
                let place: number
                if (change.anchorAt !== null) place = order.indexOf(change.anchorAt)
                else if (inFolder) place = Math.max(...order.map((o, i) => (live[o].folder === FOLDER_KEY ? i : -1))) + 1
                else place = order.length
                order.splice(place, 0, change.at)
            })
            expect(plan.expected).toEqual(order.map((i) => live[i]))
            expect(plan.expected).toHaveLength(live.length)
        }
        expect(succeeded).toBeGreaterThan(30)
    })
})

describe('planRegex', () => {
    test('a move lands where the destination in post-removal coordinates says', () => {
        const live = [script(0), script(1), script(2), script(3), script(4)]
        const json = canonicalJson(live[1]) as string
        const plan = expectOk(planRegex(live, [{ op: 'move', at: 1, json, twins: 1, anchorAt: 3 }]))
        expect(plan.steps[0].to).toBe(2)
        expect(plan.expected.map((row) => (row as Row).comment)).toEqual(['S0', 'S2', 'S1', 'S3', 'S4'])
        const last = expectOk(planRegex(live, [{ op: 'move', at: 1, json, twins: 1, anchorAt: null }]))
        expect(last.expected.map((row) => (row as Row).comment)).toEqual(['S0', 'S2', 'S3', 'S4', 'S1'])
    })

    test('changes keep addressing the right row after a delete and an add', () => {
        const live = [script(0), script(1), script(2)]
        const j = (i: number): string => canonicalJson(live[i]) as string
        const plan = expectOk(planRegex(live, [
            { op: 'delete', at: 0, json: j(0), twins: 1 },
            { op: 'add', values: { comment: 'N', in: 'x', out: 'y', type: 'editinput', flag: null } },
            { op: 'change', at: 2, json: j(2), twins: 1, set: { out: 'changed' } },
        ]))
        expect(plan.steps.map((step) => step.hint)).toEqual([0, 2, 1])
        expect(plan.expected).toEqual([live[1], script(2, { out: 'changed' }), { comment: 'N', in: 'x', out: 'y', type: 'editinput' }])
    })

    test('a flag change sets ableFlag, and null turns it off and keeps the text', () => {
        const live = [script(0), script(1, { flag: 'gi', ableFlag: true })]
        const j = (i: number): string => canonicalJson(live[i]) as string
        const on = expectOk(planRegex(live, [{ op: 'change', at: 0, json: j(0), twins: 1, set: { flag: 'g' } }]))
        expect(on.expected[0]).toEqual(script(0, { flag: 'g', ableFlag: true }))
        const off = expectOk(planRegex(live, [{ op: 'change', at: 1, json: j(1), twins: 1, set: { flag: null } }]))
        expect(off.expected[1]).toEqual(script(1, { flag: 'gi', ableFlag: false }))
        expect(planRegex(live, [{ op: 'change', at: 0, json: j(0), twins: 1, set: { flag: null } }])).toMatchObject({ ok: false })
    })
})

describe('planGreetings', () => {
    test('each step records the array before it, and a move uses post-removal coordinates', () => {
        const plan = expectOk(planGreetings(['A', 'B', 'C', 'D'], [
            { op: 'move', at: 0, anchorAt: 3 },
            { op: 'change', at: 1, text: 'B2' },
            { op: 'delete', at: 2 },
            { op: 'add', text: 'E' },
        ]))
        expect(plan.steps[0]).toMatchObject({ hint: 0, to: 2, beforeText: 'A', arrayBefore: ['A', 'B', 'C', 'D'] })
        expect(plan.steps[1]).toMatchObject({ hint: 0, beforeText: 'B', arrayBefore: ['B', 'C', 'A', 'D'] })
        expect(plan.steps[2]).toMatchObject({ hint: 1, beforeText: 'C', arrayBefore: ['B2', 'C', 'A', 'D'] })
        expect(plan.steps[3]).toMatchObject({ hint: 3, beforeText: null, arrayBefore: ['B2', 'A', 'D'] })
        expect(plan.expected).toEqual(['B2', 'A', 'D', 'E'])
    })

    test('a move to its own place and a change to the same text are refused', () => {
        expect(planGreetings(['A', 'B'], [{ op: 'move', at: 0, anchorAt: 1 }])).toMatchObject({ ok: false })
        expect(planGreetings(['A', 'B'], [{ op: 'move', at: 1, anchorAt: null }])).toMatchObject({ ok: false })
        expect(planGreetings(['A', 'B'], [{ op: 'change', at: 0, text: 'A' }])).toMatchObject({ ok: false })
    })

    test('a move to the end puts the entry last', () => {
        const plan = expectOk(planGreetings(['A', 'B', 'C'], [{ op: 'move', at: 0, anchorAt: null }]))
        expect(plan.expected).toEqual(['B', 'C', 'A'])
        expect(plan.steps[0].to).toBe(2)
    })
})
