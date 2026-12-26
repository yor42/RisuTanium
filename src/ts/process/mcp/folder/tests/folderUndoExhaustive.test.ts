/**
 * The planner against an independent oracle over every small case (J37): one or two paths, each with a chain of zero to three
 * steps, each chain starting from absent or a file, every observed state (any chain state, an outside edit, absent, blocked,
 * a file over the copy limit), copies present or missing, and every choice. The oracle states the outcome of each path from
 * the rules alone and the test compares the plan with it. The second block enumerates every reply of up to four steps on
 * three names, moves and multi-path steps included, and checks the whole plan against a virtual disk.
 */
import { describe, expect, test } from 'vitest'
import {
    classifyFolderUndo, folderUndoOffer, FOLDER_UNDO_BLOB_MAX, planFolderUndo, replyScope, type FolderUndoEntry, type Observed, type PlanStep,
} from '../folderUndoPlan'

type Choice = 'all' | 'restore-anyway' | 'skip'
type PathCase = { path: string, chain: string[], blobMissing: number | null, observed: Observed, label: string }

const BIG = FOLDER_UNDO_BLOB_MAX + 1

function chainsOf(path: string): { path: string, chain: string[] }[] {
    const out: { path: string, chain: string[] }[] = []
    for (const start of ['absent', 'H0']) {
        for (let length = 0; length <= 3; length++) {
            const chain = [start]
            for (let step = 1; step <= length; step++) {
                // States alternate between a file and absent where the step type allows, and are otherwise new content.
                const previous = chain[step - 1]
                chain.push(previous === 'absent' ? `H${step}` : step % 2 === 0 ? 'absent' : `H${step}`)
            }
            out.push({ path, chain })
        }
    }
    return out
}

function observedOf(chain: string[]): { observed: Observed, label: string }[] {
    const out: { observed: Observed, label: string }[] = []
    for (const state of new Set([...chain, 'external', 'absent'])) {
        out.push(state === 'absent'
            ? { observed: { kind: 'absent' }, label: 'absent' }
            : { observed: { kind: 'file', hash: state, size: 1, mode: null }, label: state })
    }
    out.push({ observed: { kind: 'blocked' }, label: 'blocked' })
    out.push({ observed: { kind: 'file', hash: 'external', size: BIG, mode: null }, label: 'big' })
    return out
}

function casesFor(path: string): PathCase[] {
    const cases: PathCase[] = []
    for (const { chain } of chainsOf(path)) {
        const length = chain.length - 1
        for (const blobMissing of [null, ...Array.from({ length }, (_x, index) => index)]) {
            for (const { observed, label } of observedOf(chain)) {
                cases.push({ path, chain, blobMissing, observed, label })
            }
        }
    }
    return cases
}

function stepsOf(cases: PathCase[]): { steps: PlanStep[], blobs: Set<string> } {
    const steps: PlanStep[] = []
    const blobs = new Set<string>()
    for (const one of cases) {
        for (let index = one.chain.length - 1; index >= 1; index--) {
            const id = `${one.path}${index}`
            const before = one.chain[index - 1]
            const key = before === 'absent' ? null : `b-${id}`
            if (key !== null && one.blobMissing !== index - 1) {
                blobs.add(key)
            }
            steps.push({ id, effects: [{ id, path: one.path, before, after: one.chain[index], blobKey: key, mode: null }] })
        }
    }
    return { steps, blobs }
}

/** What the rules say about one path, alone: the final status of the path and the action, if any. */
function oracle(one: PathCase, choice: Choice): { kind: 'none' } | { kind: 'mark' } | { kind: 'act', expect: string, target: string, noCopy: boolean } {
    const length = one.chain.length - 1
    if (length === 0) {
        return { kind: 'none' }
    }
    const state = one.observed.kind === 'file' ? one.observed.hash : one.observed.kind === 'absent' ? 'absent' : 'blocked'
    if (state === 'blocked') {
        return { kind: 'none' }
    }
    // One change whose copy is gone leaves the whole file alone (MC-16636).
    if (one.blobMissing !== null && one.chain[one.blobMissing] !== 'absent') {
        return { kind: 'none' }
    }
    // Newest to oldest: the step i (1-based, i = length first) matches when the state equals its after.
    let executed = 0
    let expectState = state
    let tainted = false
    for (let index = length; index >= 1; index--) {
        const after = one.chain[index]
        const before = one.chain[index - 1]
        const matches = expectState === after
        if (tainted) {
            break
        }
        const big = one.observed.kind === 'file' && one.observed.size > FOLDER_UNDO_BLOB_MAX
        if (!matches) {
            if (choice !== 'restore-anyway' || big) {
                tainted = true
                break
            }
        }
        executed++
        expectState = before
        void expectState
    }
    if (executed === 0) {
        return { kind: 'none' }
    }
    const target = one.chain[length - executed]
    if (target === state) {
        return { kind: 'mark' }
    }
    const big = one.observed.kind === 'file' && one.observed.size > FOLDER_UNDO_BLOB_MAX
    return { kind: 'act', expect: state, target, noCopy: big }
}

describe('the planner against the oracle (J37)', () => {
    test('every one-path and two-path case agrees', () => {
        const started = Date.now()
        const one = casesFor('a.md')
        const other = casesFor('b.md').filter((_c, index) => index % 7 === 0)
        let count = 0
        const run = (cases: PathCase[], choice: Choice) => {
            const { steps, blobs } = stepsOf(cases)
            if (steps.length === 0) {
                return
            }
            const observed = new Map(cases.map((c) => [c.path, c.observed] as const))
            const classified = classifyFolderUndo(steps, observed, (key) => blobs.has(key), choice)
            const plan = planFolderUndo(classified, observed)
            // Under all (the pre-check) every step executes; the plan is only acted on when every step is ok.
            const comparable = choice !== 'all' || classified.every((item) => item.status === 'ok')
            for (const c of cases) {
                if (!comparable && c.observed.kind !== 'blocked') {
                    continue
                }
                const want = oracle(c, choice)
                const action = plan.actions.find((a) => a.rel === c.path)
                const mark = plan.marks.find((m) => m.rel === c.path)
                const where = `${c.path} chain=${c.chain.join('>')} missing=${c.blobMissing} observed=${c.label} choice=${choice}`
                if (c.observed.kind === 'blocked') {
                    expect(action, where).toBeUndefined()
                    expect(mark, where).toBeUndefined()
                    continue
                }
                if (want.kind === 'act') {
                    expect(action, where).toBeDefined()
                    expect(action?.target, where).toBe(want.target)
                    expect(action?.expect, where).toBe(want.expect)
                    expect(mark, where).toBeUndefined()
                } else if (want.kind === 'mark') {
                    expect(action, where).toBeUndefined()
                    expect(mark, where).toBeDefined()
                } else {
                    expect(action, where).toBeUndefined()
                    expect(mark, where).toBeUndefined()
                }
            }
            // Nothing the plan writes is blocked or has no copy; actions are in the create, replace, delete order.
            const order = { create: 0, replace: 1, delete: 2 } as const
            for (let i = 1; i < plan.actions.length; i++) {
                expect(order[plan.actions[i - 1].kind]).toBeLessThanOrEqual(order[plan.actions[i].kind])
            }
            count++
        }
        for (const choice of ['all', 'restore-anyway', 'skip'] as const) {
            for (const c of one) {
                run([c], choice)
            }
            for (const c of one.filter((_x, index) => index % 5 === 0)) {
                for (const d of other) {
                    run([c, d], choice)
                }
            }
        }
        const elapsed = Date.now() - started
        process.stderr.write(`J37: ${count} cases in ${elapsed} ms\n`)
        expect(count).toBeGreaterThan(1000)
        expect(elapsed).toBeLessThan(60_000)
    })
})

/**
 * The whole planner pipeline over every reply of up to MAX_STEPS steps on three names, moves included (J37, stage 2). The
 * reply is a chain of create, replace, delete and move steps from each start state. Each reply is then undone from the state
 * the replies left, from the state with no outside change and from each single outside change (an edit, a create or a delete
 * of one name). The plan is applied to a virtual disk that refuses like the backend does, and the end state, the second
 * undo and the skip scope are asserted. A decision is only run where it can differ: `all` when the pre-check is clean, else
 * restore-anyway and skip.
 */
describe('the planner over every reply of up to four steps (J37, enumerated)', () => {
    const NAMES = ['a', 'b', 'c'] as const
    const MAX_STEPS = 4
    type Disk = Record<string, string>
    type Step = { op: 'create' | 'replace' | 'delete' | 'move', rel: string, to?: string }
    type Decision = 'all' | 'restore-anyway' | 'skip'

    const observe = (state: string): Observed => state === 'absent'
        ? { kind: 'absent' }
        : { kind: 'file', hash: state, size: 1, mode: null }

    function stepsFrom(disk: Disk): Step[] {
        const out: Step[] = []
        for (const name of NAMES) {
            if (disk[name] === 'absent') {
                out.push({ op: 'create', rel: name })
                continue
            }
            out.push({ op: 'replace', rel: name }, { op: 'delete', rel: name })
            for (const other of NAMES) {
                if (other !== name && disk[other] === 'absent') {
                    out.push({ op: 'move', rel: name, to: other })
                }
            }
        }
        return out
    }

    const counts = { cases: 0, replies: 0, byDecision: { all: 0, 'restore-anyway': 0, skip: 0 } }
    const failures: string[] = []
    let fresh = 0

    function fail(where: string, what: string) {
        if (failures.length < 20) {
            failures.push(`${what}: ${where}`)
        }
    }

    function undoOnce(pre: Disk, entries: FolderUndoEntry[], blobs: Map<string, string>, post: Disk, label: string) {
        const externals: { name: string, to: string, what: string }[] = [{ name: '', to: '', what: 'none' }]
        for (const name of NAMES) {
            if (post[name] === 'absent') {
                externals.push({ name, to: 'X', what: `create ${name}` })
            } else {
                externals.push({ name, to: 'X', what: `edit ${name}` }, { name, to: 'absent', what: `delete ${name}` })
            }
        }
        for (const outside of externals) {
            const disk: Disk = { ...post }
            if (outside.name !== '') {
                disk[outside.name] = outside.to
            }
            const scope = replyScope(entries, 'w', 'r', 'R')
            const observed = new Map<string, Observed>()
            for (const step of scope.steps) {
                for (const effect of step.effects) {
                    observed.set(effect.path, observe(disk[effect.path]))
                }
            }
            const hasBlob = (key: string) => blobs.has(key)
            const first = classifyFolderUndo(scope.steps, observed, hasBlob, 'all')
            const clean = first.every((item) => item.status === 'ok')
            const base = `${label} | outside=${outside.what}`
            if (outside.what === 'none' && !clean) {
                fail(base, 'a conflict without an outside change')
            }
            const decisions: Decision[] = clean ? ['all'] : ['restore-anyway', 'skip']
            for (const decision of decisions) {
                counts.cases++
                counts.byDecision[decision]++
                const classified = clean ? first : classifyFolderUndo(scope.steps, observed, hasBlob, decision)
                const plan = planFolderUndo(classified, observed, scope.extras)
                const where = `${base} | ${decision}`
                const end: Disk = { ...disk }
                const touched = new Set<string>()
                for (const action of plan.actions) {
                    if (touched.has(action.rel)) {
                        fail(where, `two mutations on ${action.rel}`)
                    }
                    touched.add(action.rel)
                    if (action.expect !== disk[action.rel]) {
                        fail(where, `expect is not the pre-check read on ${action.rel}`)
                    }
                    if (action.kind === 'create' ? end[action.rel] !== 'absent' : end[action.rel] !== action.expect) {
                        fail(where, `the backend would refuse ${action.kind} on ${action.rel}`)
                    }
                    if (action.kind === 'delete') {
                        if (action.target !== 'absent') {
                            fail(where, `a delete with target ${action.target}`)
                        }
                        end[action.rel] = 'absent'
                    } else {
                        const bytes = action.targetKey === null ? undefined : blobs.get(action.targetKey)
                        if (bytes !== action.target) {
                            fail(where, `wrong bytes for ${action.rel}`)
                        }
                        end[action.rel] = action.target
                    }
                }
                for (const mark of plan.marks) {
                    if (touched.has(mark.rel)) {
                        fail(where, `a mark and an action on ${mark.rel}`)
                    }
                    if (disk[mark.rel] !== mark.hash) {
                        fail(where, `a mark whose hash was not observed on ${mark.rel}`)
                    }
                }
                const skipped = classified.filter((item) => !item.executes).map((item) => item.step.id)
                if (decision === 'skip') {
                    for (const action of plan.actions) {
                        if (disk[action.rel] !== post[action.rel]) {
                            fail(where, `skip wrote ${action.rel}, which differs from the newest post-state`)
                        }
                    }
                } else {
                    for (const name of NAMES) {
                        const touchedByReply = scope.steps.some((step) => step.effects.some((effect) => effect.path === name))
                        if (touchedByReply && end[name] !== pre[name]) {
                            fail(where, `${name} ends ${end[name]}, not the pre-reply state ${pre[name]}`)
                        }
                    }
                }
                // The undo entries the plan would append, then the second undo of the same reply.
                const after: FolderUndoEntry[] = [...entries]
                let next = 0
                const undoEntry = (op: FolderUndoEntry['op'], rel: string, preHash: string, postHash: string, undoOf: string[]) => {
                    for (const id of undoOf) {
                        if (skipped.includes(id)) {
                            fail(where, `an undo entry lists the skipped step ${id}`)
                        }
                    }
                    after.push({
                        id: `u${next++}`, at: 0, state: 'done', run: 'U', conv: null, ws: 'w', rootKey: 'r', op, rel,
                        preKey: null, preHash, postHash, mode: null, tmp: null, size: 0, undoOf,
                    })
                }
                for (const action of plan.actions) {
                    undoEntry(action.kind, action.rel, action.expect, action.target, action.undoOf)
                }
                for (const mark of plan.marks) {
                    undoEntry('mark', mark.rel, mark.hash, mark.hash, mark.undoOf)
                }
                const second = replyScope(after, 'w', 'r', 'R').steps.map((step) => step.id).sort()
                const want = decision === 'skip' ? [...skipped].sort() : []
                if (second.join() !== want.join()) {
                    fail(where, `the second undo covers [${second}], not [${want}]`)
                }
            }
        }
    }

    function walk(pre: Disk, disk: Disk, entries: FolderUndoEntry[], blobs: Map<string, string>, depth: number, label: string, visit = undoOnce) {
        if (entries.length > 0) {
            counts.replies++
            visit(pre, entries, blobs, disk, label)
        }
        if (depth === MAX_STEPS) {
            return
        }
        for (const step of stepsFrom(disk)) {
            const id = `e${entries.length}-${fresh}`
            const after: Disk = { ...disk }
            const kept = new Map(blobs)
            let preKey: string | null = null
            let preHash = 'absent'
            let postHash: string
            if (step.op === 'create') {
                postHash = `S${++fresh}`
                after[step.rel] = postHash
            } else {
                preHash = disk[step.rel]
                preKey = `p-${id}`
                kept.set(preKey, preHash)
                if (step.op === 'replace') {
                    postHash = `S${++fresh}`
                    after[step.rel] = postHash
                } else if (step.op === 'delete') {
                    postHash = 'absent'
                    after[step.rel] = 'absent'
                } else {
                    postHash = preHash
                    after[step.rel] = 'absent'
                    after[step.to as string] = preHash
                }
            }
            const entry: FolderUndoEntry = {
                id, at: 0, state: 'done', run: 'R', conv: null, ws: 'w', rootKey: 'r', op: step.op, rel: step.rel,
                preKey, preHash, postHash, mode: null, tmp: null, size: 0,
            }
            if (step.to !== undefined) {
                entry.to = step.to
            }
            walk(pre, after, [...entries, entry], kept, depth + 1, `${label} ${step.op} ${step.rel}${step.to === undefined ? '' : `>${step.to}`}`, visit)
        }
    }

    /** The names each name of the reply is tied to by moves, itself included; found from the entries, not from the planner. */
    function groupOf(entries: FolderUndoEntry[], name: string): Set<string> {
        const group = new Set([name])
        for (let round = 0; round < NAMES.length; round++) {
            for (const entry of entries) {
                if (entry.to !== undefined && (group.has(entry.rel) || group.has(entry.to))) {
                    group.add(entry.rel).add(entry.to)
                }
            }
        }
        return group
    }

    const broken = { cases: 0, leftAlone: 0, restored: 0 }

    /** The reply with one copy gone, or one name blocked or over the copy limit: each file ends as before the reply or untouched. */
    function undoBroken(pre: Disk, entries: FolderUndoEntry[], blobs: Map<string, string>, post: Disk, label: string) {
        const faults: { copy?: string, name?: string, seen?: Observed }[] = [...blobs.keys()].map((copy) => ({ copy }))
        for (const name of NAMES) {
            faults.push({ name, seen: { kind: 'blocked' } }, { name, seen: { kind: 'file', hash: 'X', size: BIG, mode: null } })
        }
        const touched = new Set(entries.flatMap((entry) => entry.to === undefined ? [entry.rel] : [entry.rel, entry.to]))
        for (const fault of faults) {
            for (const outside of ['', ...NAMES]) {
                const scope = replyScope(entries, 'w', 'r', 'R')
                const observed = new Map<string, Observed>([...touched].map((name) => [name, name === fault.name && fault.seen !== undefined ? fault.seen : observe(name === outside ? 'X' : post[name])]))
                const bad = new Set(entries.filter((entry) => entry.preKey === fault.copy || touched.has(fault.name ?? '') && (entry.rel === fault.name || entry.to === fault.name)).flatMap((entry) => [...groupOf(entries, entry.rel)]))
                const blobOk = (key: string) => blobs.has(key) && key !== fault.copy
                const where = `${label} | fault=${fault.copy ?? `${fault.name} ${fault.seen?.kind}`} outside=${outside}`
                if (bad.size > 0 && classifyFolderUndo(scope.steps, observed, blobOk, 'all').every((item) => item.status === 'ok')) {
                    fail(where, 'the undo would run without a panel')
                }
                for (const decision of ['restore-anyway', 'skip'] as const) {
                    broken.cases++
                    const plan = planFolderUndo(classifyFolderUndo(scope.steps, observed, blobOk, decision), observed)
                    for (const name of touched) {
                        const target = plan.actions.find((action) => action.rel === name)?.target ?? plan.marks.find((mark) => mark.rel === name)?.hash
                        const rows = plan.skipped.filter((item) => item.rel === name)
                        if (bad.has(name)) {
                            broken.leftAlone++
                            if (target !== undefined || rows.length !== 1) {
                                fail(`${where} | ${decision}`, `${name} is not left alone with one row`)
                            }
                        } else if (decision === 'restore-anyway') {
                            broken.restored++
                            if (target !== pre[name] || rows.length !== 0) {
                                fail(`${where} | ${decision}`, `${name} is not restored`)
                            }
                        }
                    }
                }
            }
        }
    }

    test('every reply, every single outside change, every decision', () => {
        const started = Date.now()
        for (let mask = 0; mask < 8; mask++) {
            const pre: Disk = {}
            NAMES.forEach((name, index) => { pre[name] = (mask >> index) & 1 ? `I${name}` : 'absent' })
            walk(pre, { ...pre }, [], new Map(), 0, `start ${JSON.stringify(pre)}:`)
        }
        const elapsed = Date.now() - started
        process.stderr.write(`J37 enumerated: ${counts.replies} replies, ${counts.cases} cases (${JSON.stringify(counts.byDecision)}) in ${elapsed} ms\n`)
        expect(failures).toEqual([])
        // The bound is exhaustive: 8 start states, every valid chain of one to four steps.
        expect(counts.replies).toBeGreaterThan(5000)
        expect(counts.cases).toBeGreaterThan(100_000)
        expect(elapsed).toBeLessThan(60_000)
    })

    test('(RR) T37 one change that can\'t be restored: every file ends as before the reply or is left alone', () => {
        const started = Date.now()
        failures.length = 0
        for (let mask = 0; mask < 8; mask++) {
            const pre: Disk = {}
            NAMES.forEach((name, index) => { pre[name] = (mask >> index) & 1 ? `I${name}` : 'absent' })
            walk(pre, { ...pre }, [], new Map(), MAX_STEPS - 3, `start ${JSON.stringify(pre)}:`, undoBroken)
        }
        process.stderr.write(`J37 broken: ${JSON.stringify(broken)} in ${Date.now() - started} ms\n`)
        expect(failures).toEqual([])
        expect(broken.leftAlone).toBeGreaterThan(10_000)
        expect(broken.restored).toBeGreaterThan(10_000)
    })

    const offers = { 'restore-or-skip': 0, skip: 0, rest: 0, close: 0 }

    /** The offer, against a rule that asks only which names are broken and which one was changed. */
    function offerOnce(_pre: Disk, entries: FolderUndoEntry[], blobs: Map<string, string>, post: Disk, label: string) {
        const touched = [...new Set(entries.flatMap((entry) => entry.to === undefined ? [entry.rel] : [entry.rel, entry.to]))]
        const faults: { copy?: string, name?: string, seen?: Observed }[] = [...blobs.keys()].map((copy) => ({ copy }))
        for (const name of touched) {
            faults.push({ name, seen: { kind: 'blocked' } }, { name, seen: { kind: 'file', hash: 'X', size: BIG, mode: null } })
        }
        for (const fault of faults) {
            for (const outside of ['', ...touched]) {
                const scope = replyScope(entries, 'w', 'r', 'R')
                const observed = new Map<string, Observed>(touched.map((name) => [name, name === fault.name && fault.seen !== undefined ? fault.seen : observe(name === outside ? 'X' : post[name])]))
                const bad = new Set(entries.filter((entry) => entry.preKey === fault.copy || fault.name !== undefined && (entry.rel === fault.name || entry.to === fault.name)).flatMap((entry) => [...groupOf(entries, entry.rel)]))
                const blobOk = (key: string) => blobs.has(key) && key !== fault.copy
                const offered = classifyFolderUndo(scope.steps, observed, blobOk, 'restore-anyway')
                const plan = planFolderUndo(offered, observed)
                const offer = folderUndoOffer(offered, plan)
                offers[offer]++
                const changed = fault.seen?.kind === 'file' || outside !== '' && outside !== fault.name
                const want = outside !== '' && !bad.has(outside) ? 'restore-or-skip'
                    : touched.every((name) => bad.has(name)) ? 'close'
                        : changed ? 'skip' : 'rest'
                const where = `${label} | fault=${fault.copy ?? `${fault.name} ${fault.seen?.kind}`} outside=${outside}`
                if (offer !== want) {
                    fail(where, `offers ${offer}, not ${want}`)
                }
                if (offer !== 'restore-or-skip' && JSON.stringify(planFolderUndo(classifyFolderUndo(scope.steps, observed, blobOk, 'skip'), observed)) !== JSON.stringify(plan)) {
                    fail(where, 'the answer would not carry out what the panel lists')
                }
            }
        }
    }

    test('(NR) T53 what the panel offers, for every reply of up to three changes with one change that can\'t be restored', () => {
        const started = Date.now()
        failures.length = 0
        for (let mask = 0; mask < 8; mask++) {
            const pre: Disk = {}
            NAMES.forEach((name, index) => { pre[name] = (mask >> index) & 1 ? `I${name}` : 'absent' })
            walk(pre, { ...pre }, [], new Map(), MAX_STEPS - 3, `start ${JSON.stringify(pre)}:`, offerOnce)
        }
        process.stderr.write(`J37 offers: ${JSON.stringify(offers)} in ${Date.now() - started} ms\n`)
        expect(failures).toEqual([])
        for (const count of Object.values(offers)) {
            expect(count).toBeGreaterThan(1_000)
        }
    })
})
