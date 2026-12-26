/**
 * A seeded random history of AI changes, Undos, Undos of an Undo and outside edits over the real planning functions, with the
 * caps selector run as the engine runs it: once with the new entry pending and once done, the scope of the Undo protected.
 * No I/O, no store.
 */
import { describe, expect, test } from 'vitest'
import {
    classifyFolderUndo, liveEffects, newEntryId, planFolderUndo, replyScope, selectCaps, stepScope,
    type FolderUndoEntry, type Observed, type UndoScope,
} from '../folderUndoPlan'

const ENTRIES = 8
const SEEDS = 60
const STEPS = 60
const hexOf = (n: number) => n.toString(16).padStart(16, '0')

/** The ids a count of every done entry against the limits would evict: the reference one pass must stay within. */
function everyEntryCounted(entries: readonly FolderUndoEntry[], protectedIds: ReadonlySet<string>, bytes: number): Set<string> {
    const gone = new Set<string>()
    for (;;) {
        const counted = entries.filter((entry) => entry.op !== 'mark' && entry.state !== 'pending' && !gone.has(entry.id))
        if (counted.length <= ENTRIES && counted.reduce((sum, entry) => sum + entry.size, 0) <= bytes) {
            break
        }
        const remaining = new Set(entries.filter((entry) => !gone.has(entry.id)).map((entry) => entry.id))
        const victim = entries.find((entry) => entry.op !== 'mark' && entry.state === 'done' && !gone.has(entry.id)
            && !protectedIds.has(entry.id) && !(entry.undoOf ?? []).some((id) => remaining.has(id)))
        if (!victim) {
            break
        }
        gone.add(victim.id)
    }
    for (;;) {
        const remaining = new Set(entries.filter((entry) => !gone.has(entry.id)).map((entry) => entry.id))
        const marks = entries.filter((entry) => entry.op === 'mark' && !gone.has(entry.id) && !(entry.undoOf ?? []).some((id) => remaining.has(id)))
        if (marks.length === 0) {
            return gone
        }
        marks.forEach((entry) => gone.add(entry.id))
    }
}

type Totals = {
    /** Victims the reference would have kept. */
    beyondReference: number
    /** Ids removed during an Undo of a change on a history at rest, with all copies within twice the byte limit. */
    undoLosses: number
    /** Entries that stay and whose live effects an eviction changed. */
    changedLiveness: number
    /** States at rest over the entry bound, or with copies over twice the byte limit. */
    overBound: number
    evictions: number
    undos: number
    redos: number
    ceilingDuringUndo: number
    overEntries: number
}

function simulate(seed: number, bytes: number, outsideEdits: boolean, totals: Totals): void {
    let state = seed
    const random = (n: number) => {
        state = (state * 48271) % 2147483647
        return state % n
    }
    let entries: FolderUndoEntry[] = []
    const disk = new Map<string, string>()
    const sizes = new Map<string, number>()
    let clock = 0
    let contents = 0
    let runs = 0
    let redoMarks = 0
    const limits = { entries: ENTRIES, bytes, days: 30 }
    const doneEntries = (list: readonly FolderUndoEntry[]) => list.filter((entry) => entry.op !== 'mark')
    const copies = (list: readonly FolderUndoEntry[]) => doneEntries(list).reduce((sum, entry) => sum + entry.size, 0)
    const newContent = () => {
        const hash = `c${++contents}`
        sizes.set(hash, [1, 1, 3, 10][random(4)])
        return hash
    }

    /** One pass; returns whether it removed an entry and whether all copies were over twice the byte limit. */
    const pass = (protectedIds: ReadonlySet<string>) => {
        const ceiling = copies(entries.filter((entry) => entry.state === 'done')) > 2 * bytes
        const before = liveEffects(entries)
        const gone = new Set(selectCaps({ v: 1, entries }, protectedIds, limits))
        const reference = everyEntryCounted(entries, protectedIds, bytes)
        totals.beyondReference += [...gone].filter((id) => !reference.has(id)).length
        entries = entries.filter((entry) => !gone.has(entry.id))
        const after = liveEffects(entries)
        totals.changedLiveness += entries.filter((entry) => (before.get(entry.id)?.length ?? 0) !== (after.get(entry.id)?.length ?? 0)).length
        totals.evictions += gone.size
        return { removed: gone.size, ceiling }
    }
    const append = (entry: FolderUndoEntry, pins: ReadonlySet<string>) => {
        entries.push({ ...entry, state: 'pending' })
        const pending = pass(new Set([...pins, entry.id]))
        entries = entries.map((item) => item.id === entry.id ? { ...item, state: 'done' as const } : item)
        const done = pass(new Set([...pins, entry.id]))
        return { removed: pending.removed + done.removed, ceiling: pending.ceiling || done.ceiling }
    }
    const names = Array.from({ length: 30 }, (_, i) => `f${i}`)
    const base = (id: string, run: string) => ({ id, at: clock, state: 'done' as const, run, conv: null, ws: 'w', rootKey: 'k', mode: null, tmp: null })

    const change = () => {
        const run = `r${++runs}`
        const count = 1 + random(ENTRIES / 2)
        const moves = random(3) === 0
        let previous: string | null = null
        for (let i = 0; i < count; i++) {
            const rel = names[random(names.length)]
            const current = disk.get(rel)
            const id = newEntryId(++clock, hexOf(clock), previous)
            let entry: FolderUndoEntry
            if (current === undefined) {
                const hash = newContent()
                disk.set(rel, hash)
                entry = { ...base(id, run), op: 'create', rel, preKey: null, preHash: 'absent', postHash: hash, size: 0 }
            } else if (moves) {
                const to = names.find((name) => !disk.has(name) && name !== rel)
                if (to === undefined) {
                    continue
                }
                disk.delete(rel)
                disk.set(to, current)
                entry = { ...base(id, run), op: 'move', rel, to, preKey: `p-${id}`, preHash: current, postHash: current, size: sizes.get(current) ?? 0 }
            } else if (random(4) === 0) {
                disk.delete(rel)
                entry = { ...base(id, run), op: 'delete', rel, preKey: `p-${id}`, preHash: current, postHash: 'absent', size: sizes.get(current) ?? 0 }
            } else {
                const hash = newContent()
                disk.set(rel, hash)
                entry = { ...base(id, run), op: 'replace', rel, preKey: `p-${id}`, preHash: current, postHash: hash, size: sizes.get(current) ?? 0 }
            }
            previous = id
            append(entry, new Set())
        }
    }

    const undo = (scope: UndoScope, redo: boolean, stopAfter: number) => {
        if (scope.steps.length === 0) {
            return
        }
        const run = `u-${++runs}`
        const pins = new Set(scope.steps.map((step) => step.id))
        for (const entry of entries) {
            if ((entry.undoOf ?? []).some((id) => pins.has(id))) {
                pins.add(entry.id)
            }
        }
        const observed = new Map<string, Observed>()
        for (const step of scope.steps) {
            for (const effect of step.effects) {
                const hash = disk.get(effect.path)
                observed.set(effect.path, hash === undefined ? { kind: 'absent' } : { kind: 'file', hash, size: sizes.get(hash) ?? 0, mode: null })
            }
        }
        const plan = planFolderUndo(classifyFolderUndo(scope.steps, observed, () => true, 'restore-anyway'), observed, scope.extras)
        const atRest = selectCaps({ v: 1, entries }, new Set(), limits).length === 0
        let removed = 0
        let ceiling = false
        for (const action of plan.actions.slice(0, stopAfter)) {
            const id = newEntryId(++clock, hexOf(clock))
            const current = disk.get(action.rel)
            if (action.target === 'absent') {
                disk.delete(action.rel)
            } else {
                disk.set(action.rel, action.target)
            }
            const got = append({
                ...base(id, run), op: action.kind, rel: action.rel, preKey: current === undefined ? null : `p-${id}`,
                preHash: current ?? 'absent', postHash: action.target, size: current === undefined ? 0 : sizes.get(current) ?? 0, undoOf: action.undoOf,
            }, pins)
            removed += got.removed
            ceiling = ceiling || got.ceiling
        }
        for (const mark of plan.marks) {
            const id = newEntryId(++clock, hexOf(clock))
            if (mark.undoOf.some((named) => entries.find((entry) => entry.id === named)?.undoOf !== undefined)) {
                redoMarks++
            }
            entries.push({ ...base(id, run), op: 'mark', rel: mark.rel, preKey: null, preHash: mark.hash, postHash: mark.hash, size: 0, undoOf: mark.undoOf })
        }
        if (redo) {
            totals.redos++
            return
        }
        totals.undos++
        if (ceiling) {
            totals.ceilingDuringUndo += removed
        } else if (atRest) {
            totals.undoLosses += removed
        }
    }

    for (let step = 0; step < STEPS; step++) {
        const choice = random(10)
        const live = liveEffects(entries)
        if (choice < 4 || entries.length === 0) {
            change()
        } else if (choice < 6) {
            const open = [...new Set(entries.flatMap((entry) => entry.undoOf === undefined && live.has(entry.id) && entry.run !== null ? [entry.run] : []))]
            if (open.length > 0) {
                undo(replyScope(entries, 'w', 'k', open[random(open.length)]), false, random(5) === 0 ? 1 : Number.MAX_SAFE_INTEGER)
            }
        } else if (choice < 9) {
            const list = entries.filter((entry) => entry.op !== 'mark' && live.has(entry.id))
            if (list.length > 0) {
                const entry = list[list.length - 1 - random(Math.min(list.length, 6))]
                undo(stepScope(entries, entry.id), entry.undoOf !== undefined, Number.MAX_SAFE_INTEGER)
            }
        } else if (outsideEdits) {
            const rel = names[random(names.length)]
            const known = [...sizes.keys()]
            if (random(3) === 0) {
                disk.delete(rel)
            } else if (known.length > 0) {
                disk.set(rel, known[Math.max(0, known.length - 1 - random(8))])
            }
        }
        const gone = new Set(selectCaps({ v: 1, entries }, new Set(), limits))
        const rest = doneEntries(entries.filter((entry) => !gone.has(entry.id)))
        if (rest.length > ENTRIES) {
            totals.overEntries++
        }
        if (rest.length > 2 * ENTRIES + rest.filter((entry) => entry.op === 'move').length + redoMarks || copies(rest) > 2 * bytes) {
            totals.overBound++
        }
    }
}

describe('the caps selector over random histories (MC-16830)', () => {
    test.each([
        ['a byte limit of 40', 40, false],
        ['a byte limit of 40 and outside edits', 40, true],
        ['a byte limit of 12', 12, false],
        ['a byte limit of 12 and outside edits', 12, true],
        ['no byte limit', Number.MAX_SAFE_INTEGER, false],
        ['no byte limit and outside edits', Number.MAX_SAFE_INTEGER, true],
    ])('with %s an Undo takes no room, the bounds hold and one pass evicts nothing more than counting every entry would', (_name, bytes, outsideEdits) => {
        const totals: Totals = {
            beyondReference: 0, undoLosses: 0, changedLiveness: 0, overBound: 0, evictions: 0, undos: 0, redos: 0, ceilingDuringUndo: 0, overEntries: 0,
        }
        for (let seed = 1; seed <= SEEDS; seed++) {
            simulate(seed * 7919, bytes, outsideEdits, totals)
        }
        expect(totals).toMatchObject({ beyondReference: 0, undoLosses: 0, changedLiveness: 0, overBound: 0 })
        for (const reached of [totals.evictions, totals.undos, totals.redos, totals.overEntries]) {
            expect(reached).toBeGreaterThan(0)
        }
        if (bytes === 12) {
            expect(totals.ceilingDuringUndo).toBeGreaterThan(0)
        }
    }, 60_000)
})
