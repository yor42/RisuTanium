// @vitest-environment node
/**
 * The pure layer of an Iris list suggestion: the step builders, the resolvers and the planners, over plain row arrays.
 * No store and no service run here; the planner's scratch copy is the only list written.
 */
import { describe, expect, test } from 'vitest'
import type { LiveReader } from 'src/ts/studio/history/historyModel'
import { canonicalJson } from 'src/ts/studio/history/objectListOps'
import { LORE_FOLDER_PREFIX, displayParentKeys, loreListRows, subtreeIndexes, trackedOf } from 'src/ts/studio/edit/loreListModel'
import { loreAddEntry, loreAddFolder, loreDelete, loreDeleteFolder, loreMove, type LoreOp } from 'src/ts/studio/edit/loreListOps'
import { regexDelete, regexMove } from 'src/ts/studio/edit/regexListOps'
import {
    drawFolderKeys,
    irisLoreAdd,
    irisLoreAddFolder,
    irisLoreChange,
    irisLoreDeleteFolder,
    irisLoreMove,
    irisLoreRenameFolder,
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
        const target = { index: 1, id: 'b', json: canonicalJson(rows[1]) as string, twins: 1, key: null }
        expect(resolveLoreTarget([rows[2], rows[0], rows[1]], target)).toBe(2)
    })

    test('an id-less target is found by its index while equal, else by the only equal row, else not at all', () => {
        const rows = [entry(0), entry(1), entry(2)]
        const target = { index: 1, id: null, json: canonicalJson(rows[1]) as string, twins: 1, key: null }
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
        const twinned = { index: 1, id: null, json, twins: 2, key: null }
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

    test('an entry move without a folder stays in its folder, and the entry delete still refuses a folder row', () => {
        // Compatibility guard (passes before and after, apart from the position shape): the entry ops do not reach a folder row.
        const live = [folder(), entry(0, { folder: FOLDER_KEY }), entry(1, { folder: FOLDER_KEY }), entry(2)]
        expect(planLore(live, [{ op: 'delete', at: 0 }])).toMatchObject({ ok: false })
        const plan = expectOk(planLore(live, [{ op: 'move', at: 1, anchorAt: null }]))
        expect(plan.expected).toEqual([live[0], live[2], live[1], live[3]])
        expect(plan.steps[0].container).toBe(FOLDER_KEY)
        expect(plan.steps[0].from).toEqual({ n: 1, total: 2, folder: 'F1', top: false, before: { name: 'E1', folder: false } })
        expect(plan.steps[0].after).toEqual({ n: 2, total: 2, folder: 'F1', top: false, before: null })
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

// ---------------------------------------------------------------- folders

const KEY = (name: string): string => LORE_FOLDER_PREFIX + name

/** Builds a row with one of the stock builders and puts it in the list as the store would. */
function made(rows: Row[], op: LoreOp): Row {
    const built = op.build('d', readerOf('lore', rows))
    if (built.ok === false) throw new Error('the stock builder refused')
    const insert = built.drafts[0]
    if (insert.op !== 'objInsert') throw new Error('not an insert')
    rows.splice(insert.index, 0, insert.entry as Row)
    return insert.entry as Row
}

/** A folder as `loreAddFolder` writes it, named in place as a rename does, and nested as `planMove` nests (the container last). */
function pfolder(rows: Row[], name: string, parent: string | null = null): Row {
    const row = made(rows, loreAddFolder({ newId: () => 'unused', newFolderKey: () => name }))
    row.comment = name
    if (parent !== null) row.folder = parent
    return row
}

/** An entry as `loreAddEntry` writes it, filled in place; a null id leaves it without one. */
function pentry(rows: Row[], name: string, container: string | null, id: string | null): Row {
    const row = made(rows, loreAddEntry(container, { newId: () => id ?? `tmp-${name}`, newFolderKey: () => 'unused' }))
    row.comment = name
    row.key = `key-${name}`
    row.content = `content-${name}`
    if (id === null) delete row.id
    return row
}

const names = (rows: readonly unknown[]): unknown[] => rows.map((row) => (row as Row).comment)
const plainValues = { comment: 'N', key: '', secondkey: '', content: 'x', alwaysActive: false, selective: false, insertorder: 100, useRegex: false }

describe('P-F1 and P-F2 the rows an Iris folder writes', () => {
    test('P-F1 an Iris folder is the loreAddFolder row: the same keys in the same order, plus the name and the container', () => {
        const rows: Row[] = [entry(0)]
        const stock = made([...rows], loreAddFolder({ newId: () => 'unused', newFolderKey: () => 'u1' }))
        const top = irisLoreAddFolder('', null, KEY('u1')).build('d', readerOf('lore', rows))
        if (top.ok === false) throw new Error('refused')
        expect(JSON.stringify(top.drafts)).toBe(JSON.stringify([{ op: 'objInsert', list: 'lore', index: 1, entry: stock }]))

        const parent = pfolder(rows, 'p')
        const nested = irisLoreAddFolder('Name', parent.key as string, KEY('u1')).build('d', readerOf('lore', rows))
        if (nested.ok === false) throw new Error('refused')
        const written = (nested.drafts[0] as { entry: Row }).entry
        expect(JSON.stringify(written)).toBe(JSON.stringify({ ...stock, comment: 'Name', folder: parent.key }))
    })

    test('P-F1 a folder key without the prefix, an empty one or one a row holds is refused', () => {
        const rows: Row[] = []
        const taken = pfolder(rows, 'a')
        const build = (key: string): unknown => irisLoreAddFolder('n', null, key).build('d', readerOf('lore', rows))
        expect(build('plain')).toMatchObject({ ok: false })
        expect(build('')).toMatchObject({ ok: false })
        expect(build(taken.key as string)).toMatchObject({ ok: false })
        expect(build(KEY('fresh'))).toMatchObject({ ok: true })
        expect(irisLoreAddFolder('n', KEY('missing'), KEY('fresh')).build('d', readerOf('lore', rows))).toMatchObject({ ok: false })
    })

    test('P-F2 a nested folder and an entry added into it land after the parent subtree, and Studio nests them', () => {
        const rows: Row[] = []
        const parent = pfolder(rows, 'p')
        pentry(rows, 'inside', parent.key as string, 'i1')
        pentry(rows, 'top', null, 't1')
        const plan = expectOk(planLore(rows, [
            { op: 'addFolder', name: 'N', key: KEY('n'), container: parent.key as string },
            { op: 'add', values: { ...plainValues, comment: 'Filed' }, id: 'i2', container: KEY('n') },
        ]))
        expect(names(plan.expected)).toEqual(['p', 'inside', 'N', 'Filed', 'top'])
        expect(displayParentKeys(plan.expected)).toEqual([null, parent.key, parent.key, KEY('n'), null])
        expect(subtreeIndexes(plan.expected, 0)).toEqual([0, 1, 2, 3])
        const shown = loreListRows(plan.expected, new Set([parent.key as string, KEY('n')]))
        expect(shown.map((row) => [row.index, row.depth])).toEqual([[0, 0], [1, 1], [2, 1], [3, 2], [4, 0]])
        expect(plan.steps[0].after).toEqual({ n: 2, total: 2, folder: 'p', top: false, before: null })
        expect(plan.steps[1].after).toMatchObject({ n: 1, total: 1, folder: 'N' })
    })

    test('P-F2 an add into a folder is the loreAddEntry row with the container last', () => {
        const rows: Row[] = []
        const parent = pfolder(rows, 'p')
        const stock = made([...rows], loreAddEntry(parent.key as string, { newId: () => 'i1', newFolderKey: () => 'unused' }))
        const mine = irisLoreAdd({ key: '', comment: '', content: '', insertorder: 100, alwaysActive: false, secondkey: '', selective: false, useRegex: false }, 'i1', parent.key as string).build('d', readerOf('lore', rows))
        if (mine.ok === false) throw new Error('refused')
        const written = (mine.drafts[0] as { entry: Row }).entry
        // The Iris entry also writes useRegex; every other key and the container are the stock row's.
        const { useRegex, ...rest } = written
        expect(useRegex).toBe(false)
        expect(Object.keys(rest)).toEqual(Object.keys(stock))
        expect(written.folder).toBe(parent.key)
    })

    test('drawFolderKeys gives distinct keys that no row holds, and gives up after 8 tries', () => {
        const rows: Row[] = []
        const held = pfolder(rows, 'taken')
        let n = 0
        const sequence = ['taken', 'taken', 'a', 'a', 'b']
        const keys = drawFolderKeys(rows, 2, { newId: () => 'unused', newFolderKey: () => sequence[n++] })
        expect(keys).toEqual([KEY('a'), KEY('b')])
        expect(held.key).toBe(KEY('taken'))
        expect(drawFolderKeys(rows, 1, { newId: () => 'unused', newFolderKey: () => 'taken' })).toBeNull()
    })
})

describe('whole-folder moves keep every row\'s tag', () => {
    test('P-F3 after a whole-folder move a later change finds its child; an id-less child gets the target-lost message', () => {
        // Regression reproducer: with one carried tag the moved block lost the tags of all rows but one.
        const rows: Row[] = []
        const f = pfolder(rows, 'F')
        pentry(rows, 'c1', f.key as string, 'c1')
        pentry(rows, 'c2', f.key as string, null)
        pentry(rows, 'T', null, 't1')
        const move: LorePlanChange = { op: 'move', at: 0, anchorAt: null }
        const found = expectOk(planLore(rows, [move, { op: 'change', at: 1, set: { content: 'new' }, before: { content: { had: true, value: 'content-c1' } } }]))
        expect(names(found.expected)).toEqual(['T', 'F', 'c1', 'c2'])
        expect((found.expected[2] as Row).content).toBe('new')

        const lost = planLore(rows, [move, { op: 'change', at: 2, set: { content: 'new' }, before: { content: { had: true, value: 'content-c2' } } }])
        expect(lost).toMatchObject({ ok: false, change: 2 })
        if (lost.ok === false) {
            expect(lost.error).toMatch(/no id/)
            expect(lost.error).toMatch(/moved/)
            expect(lost.error).not.toMatch(/not in the lorebook/)
        }
    })

    test('P-F3b a folder whose child sits above it keeps its tag across the move', () => {
        // Regression reproducer: the tag of the last removed row was given to every inserted row.
        const rows: Row[] = []
        const f = pfolder(rows, 'F')
        pentry(rows, 'c0', f.key as string, 'c0')
        pentry(rows, 'c1', f.key as string, 'c1')
        pentry(rows, 'T', null, 't1')
        rows.unshift(rows.splice(1, 1)[0])
        expect(names(rows)).toEqual(['c0', 'F', 'c1', 'T'])
        const plan = expectOk(planLore(rows, [{ op: 'move', at: 1, anchorAt: null }]))
        expect(names(plan.expected)).toEqual(['T', 'c0', 'F', 'c1'])
        expect(plan.steps[0].after).toEqual({ n: 2, total: 2, folder: null, top: true, before: null })
    })

    test('P-F3c a folder with two id-bearing children moved to the end keeps each row\'s own tag, so it is not placed inside itself', () => {
        // Regression reproducer: tags are carried last-in first-out against the descending removes and ascending inserts.
        const rows: Row[] = []
        const f = pfolder(rows, 'F')
        pentry(rows, 'c1', f.key as string, 'c1')
        pentry(rows, 'c2', f.key as string, 'c2')
        pentry(rows, 'T', null, 't1')
        const plan = expectOk(planLore(rows, [{ op: 'move', at: 0, anchorAt: null }]))
        expect(names(plan.expected)).toEqual(['T', 'F', 'c1', 'c2'])
        expect(plan.steps[0].after).toMatchObject({ folder: null, n: 2, total: 2 })
    })

    test('P-F8 a folder moved earlier is still found by key as target and as anchor', () => {
        const rows: Row[] = []
        const f = pfolder(rows, 'F')
        pfolder(rows, 'G', f.key as string)
        pentry(rows, 'X', null, 'x1')
        pentry(rows, 'T', null, 't1')
        const plan = expectOk(planLore(rows, [
            { op: 'move', at: 0, anchorAt: null },
            { op: 'renameFolder', at: 1, name: 'G2', before: { had: true, value: 'G' } },
            { op: 'move', at: 2, anchorAt: 0 },
        ]))
        expect(names(plan.expected)).toEqual(['T', 'X', 'F', 'G2'])
        expect(displayParentKeys(plan.expected)).toEqual([null, null, null, f.key])
    })
})

describe('positions name the folder and the next sibling', () => {
    test('P-F4 an unnamed folder is not shown as top level', () => {
        // Regression reproducer: an unnamed folder's display name is null, which read as the top level.
        const rows: Row[] = []
        const f = pfolder(rows, '')
        pentry(rows, 'a', f.key as string, 'a1')
        pentry(rows, 'b', f.key as string, 'b1')
        pentry(rows, 'T', null, 't1')
        const plan = expectOk(planLore(rows, [{ op: 'move', at: 1, anchorAt: null }]))
        expect(plan.steps[0].from).toMatchObject({ folder: '', top: false })
        expect(plan.steps[0].after).toMatchObject({ folder: '', top: false, n: 2, total: 2 })
    })

    test('P-F5 from and to carry the next sibling\'s name, or last', () => {
        const rows: Row[] = []
        const one = pfolder(rows, 'One')
        pentry(rows, 'a', one.key as string, 'a1')
        pentry(rows, 'b', one.key as string, 'b1')
        const two = pfolder(rows, 'Two')
        pentry(rows, 'c', two.key as string, 'c1')
        const toC = expectOk(planLore(rows, [{ op: 'move', at: 1, anchorAt: 4, container: two.key as string }]))
        expect(toC.steps[0].from).toEqual({ n: 1, total: 2, folder: 'One', top: false, before: { name: 'b', folder: false } })
        expect(toC.steps[0].after).toEqual({ n: 1, total: 2, folder: 'Two', top: false, before: { name: 'c', folder: false } })
        const last = expectOk(planLore(rows, [{ op: 'move', at: 1, anchorAt: null, container: two.key as string }]))
        expect(last.steps[0].after).toEqual({ n: 2, total: 2, folder: 'Two', top: false, before: null })
        const beforeFolder = expectOk(planLore(rows, [{ op: 'move', at: 1, anchorAt: 3, container: null }]))
        expect(beforeFolder.steps[0].after).toEqual({ n: 2, total: 3, folder: null, top: true, before: { name: 'Two', folder: true } })
    })
})

describe('folder deletes and destinations', () => {
    test('P-F6 planLore refuses a non-empty folder delete with counts; a nested empty folder counts', () => {
        const rows: Row[] = []
        const f = pfolder(rows, 'F')
        const g = pfolder(rows, 'G', f.key as string)
        const emptyOnly = planLore(rows, [{ op: 'deleteFolder', at: 0 }])
        expect(emptyOnly).toMatchObject({ ok: false, change: 1 })
        if (emptyOnly.ok === false) expect(emptyOnly.error).toMatch(/0 entries and 1 folder /)
        pentry(rows, 'e', g.key as string, 'e1')
        const nested = planLore(rows, [{ op: 'deleteFolder', at: 0 }])
        if (nested.ok === false) {
            expect(nested.error).toMatch(/holds 1 entry and 1 folder after/)
        } else {
            throw new Error('expected a refusal')
        }
    })

    test('P-F7 a folder emptied by earlier changes is deleted', () => {
        const rows: Row[] = []
        const f = pfolder(rows, 'F')
        pentry(rows, 'e1', f.key as string, 'e1')
        pentry(rows, 'e2', f.key as string, 'e2')
        pentry(rows, 'T', null, 't1')
        const plan = expectOk(planLore(rows, [
            { op: 'move', at: 1, anchorAt: null, container: null },
            { op: 'delete', at: 2 },
            { op: 'deleteFolder', at: 0 },
        ]))
        expect(names(plan.expected)).toEqual(['T', 'e1'])
    })

    test('P-F9 a move into its own subtree is refused, including into a folder created inside it', () => {
        const rows: Row[] = []
        const f = pfolder(rows, 'F')
        const g = pfolder(rows, 'G', f.key as string)
        pentry(rows, 'T', null, 't1')
        const own = /itself or into a folder inside it/i
        for (const container of [f.key as string, g.key as string]) {
            const refused = planLore(rows, [{ op: 'move', at: 0, anchorAt: null, container }])
            expect(refused).toMatchObject({ ok: false })
            if (refused.ok === false) expect(refused.error).toMatch(own)
        }
        const created = planLore(rows, [
            { op: 'addFolder', name: 'N', key: KEY('n'), container: f.key as string },
            { op: 'move', at: 0, anchorAt: null, container: KEY('n') },
        ])
        expect(created).toMatchObject({ ok: false, change: 2 })
        if (created.ok === false) expect(created.error).toMatch(own)
    })

    test('P-F13 a before row not shown in the destination is refused with its own message', () => {
        const rows: Row[] = []
        const f = pfolder(rows, 'F')
        pentry(rows, 'X', null, 'x1')
        pentry(rows, 'T', null, 't1')
        const refused = planLore(rows, [{ op: 'move', at: 1, anchorAt: 2, container: f.key as string }])
        expect(refused).toMatchObject({ ok: false, change: 1 })
        if (refused.ok === false) expect(refused.error).toMatch(/not shown in the destination/)
    })

    test('two folders that share a key cannot be a target', () => {
        const rows: Row[] = []
        pfolder(rows, 'F')
        const twin = pfolder(rows, 'G')
        twin.key = rows[0].key
        const refused = planLore(rows, [{ op: 'deleteFolder', at: 0 }])
        expect(refused).toMatchObject({ ok: false })
        if (refused.ok === false) {
            expect(refused.error).toMatch(/share one internal key/)
            expect(refused.error).not.toContain(rows[0].key as string)
        }
    })
})

describe('P-F12 the folder builders refuse by themselves', () => {
    const reader = (rows: Row[]): LiveReader => readerOf('lore', rows)

    test('P-F12 irisLoreDeleteFolder refuses a non-empty folder without planLore, and deletes an empty one like the stock delete', () => {
        const withEntry: Row[] = []
        const a = pfolder(withEntry, 'F')
        pentry(withEntry, 'e', a.key as string, 'e1')
        expect(irisLoreDeleteFolder(a.key as string, 0).build('s', reader(withEntry))).toEqual({ ok: false, reason: 'precondition' })

        const withFolder: Row[] = []
        const b = pfolder(withFolder, 'F')
        pfolder(withFolder, 'G', b.key as string)
        expect(irisLoreDeleteFolder(b.key as string, 0).build('s', reader(withFolder))).toEqual({ ok: false, reason: 'precondition' })

        const empty: Row[] = []
        const c = pfolder(empty, 'F')
        pentry(empty, 'T', null, 't1')
        const mine = irisLoreDeleteFolder(c.key as string, 0).build('s', reader(empty))
        const stock = loreDeleteFolder(trackedOf(empty, 0)!, 0).build('s', reader(empty))
        if (mine.ok === false || stock.ok === false) throw new Error('refused')
        expect(mine.drafts).toEqual(stock.drafts)
    })

    test('P-F12(d) a folder cycle is not empty, though neither folder shows a member', () => {
        const rows: Row[] = []
        const f = pfolder(rows, 'F')
        const g = pfolder(rows, 'G')
        f.folder = g.key
        g.folder = f.key
        expect(irisLoreDeleteFolder(f.key as string, 0).build('s', reader(rows))).toEqual({ ok: false, reason: 'precondition' })
    })

    test('a rename needs the name it was read with, and the same name changes nothing', () => {
        const rows: Row[] = []
        const f = pfolder(rows, 'F')
        const build = (name: string, before: string): unknown => irisLoreRenameFolder(f.key as string, 0, name, { had: true, value: before }).build('s', reader(rows))
        expect(build('New', 'F')).toMatchObject({ ok: true, label: { action: 'folderRename' } })
        expect(build('New', 'Other')).toEqual({ ok: false, reason: 'precondition' })
        expect(build('F', 'F')).toEqual({ ok: false, reason: 'unchanged' })
    })

    test('a move names a folder by its key, and an unknown or shared key names nothing', () => {
        const rows: Row[] = []
        const f = pfolder(rows, 'F')
        pentry(rows, 'T', null, 't1')
        expect(irisLoreMove({ folderKey: f.key as string }, 0, null, null, -1).build('s', reader(rows))).toMatchObject({ ok: true })
        expect(irisLoreMove({ folderKey: KEY('none') }, 0, null, null, -1).build('s', reader(rows))).toEqual({ ok: false, reason: 'precondition' })
        const twin = pfolder(rows, 'G')
        twin.key = f.key
        expect(irisLoreMove({ folderKey: f.key as string }, 0, null, null, -1).build('s', reader(rows))).toEqual({ ok: false, reason: 'precondition' })
    })
})
