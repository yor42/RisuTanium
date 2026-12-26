// The onboarding questions and answer options that the applied steps removed and that are not back. Nothing is stored:
// the list is read from the steps and the live question list, and it is also what a restore is allowed to do. An option
// is listed only under an id that no saved or live list holds twice. A second question that takes the id without any list
// ever holding both cannot be told apart from the first.

import type { JsonValue } from '../../storage/blockFrame'
import { sameJsonValue } from '../../storage/store2/codec/normalize'
import type { Step } from './historyModel'

type Row = Record<string, JsonValue>
type List = JsonValue[] | null

// `index` is the item's place when it was removed; `questionIndex` is its question's place in the live list.
export type RemovedOnboarding =
    | { kind: 'question'; id: string; at: number; index: number; question: Row }
    | { kind: 'option'; id: string; at: number; index: number; option: Row; questionIndex: number; question: Row }

interface Removal { kind: 'question' | 'option'; index: number; row: Row; qid: string | null }

// What one step did to the question list: whether it saved one, the first and the last list it saved, and the ids one of
// its lists repeats.
interface Reading { start: List; end: List; touches: boolean; repeats: string[]; removal: Removal | null }

const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value)
const listOf = (value: unknown): List => (Array.isArray(value) ? value : null)
const idOf = (row: unknown): string | null => (isRow(row) && typeof row.id === 'string' && row.id !== '' ? row.id : null)
const holdsId = (list: List, id: string): boolean => list !== null && list.some((row) => idOf(row) === id)

function repeatedIds(rows: readonly unknown[]): string[] {
    const ids = rows.map(idOf).filter((id) => id !== null)
    return ids.filter((id, i) => ids.indexOf(id) !== i)
}

// The index `to` lacks, when `to` is `from` without one element; else -1.
function missingAt(from: readonly JsonValue[], to: readonly JsonValue[]): number {
    if (from.length !== to.length + 1) return -1
    let i = 0
    while (i < to.length && sameJsonValue(from[i], to[i])) i += 1
    for (let k = i; k < to.length; k += 1) if (!sameJsonValue(from[k + 1], to[k])) return -1
    return i
}

// A step is replaced and never changed, so its reading is kept by the step object.
const cache = new WeakMap<Step, Reading>()

function readingOf(step: Step): Reading {
    let known = cache.get(step)
    if (known === undefined) cache.set(step, (known = read(step)))
    return known
}

function read(step: Step): Reading {
    const lists: List[] = []
    for (const op of step.ops) {
        if (op.op === 'propSet' && op.prop === 'onboarding') {
            for (const side of [op.before, op.after]) lists.push(side.had ? listOf(side.value.questions) : null)
        } else if (op.op === 'propField' && op.prop === 'onboarding' && op.key === 'questions' && op.change.kind === 'value') {
            for (const side of [op.change.before, op.change.after]) lists.push(side.had ? listOf(side.value) : null)
        }
    }
    const start = lists[0] ?? null
    const end = lists.at(-1) ?? null
    return {
        start,
        end,
        touches: lists.length > 0,
        repeats: lists.flatMap((list) => repeatedIds(list ?? [])),
        removal: start === null || end === null ? null : removalOf(step, start, end),
    }
}

// A removal is an edit of the question list that takes out one question, or one option of one question, and changes
// nothing else. An element that is not an object is never a removed item.
function removalOf(step: Step, before: JsonValue[], after: JsonValue[]): Removal | null {
    const { label, ops } = step
    if (label.kind !== 'prop' || label.prop !== 'onboarding' || label.field !== 'questions' || ops.length !== 1) return null
    if (before.length !== after.length) {
        const index = missingAt(before, after)
        const row = before[index]
        return isRow(row) ? { kind: 'question', index, row, qid: idOf(row) } : null
    }
    const changed = before.flatMap((row, i) => (sameJsonValue(row, after[i]) ? [] : [i]))
    const from = before[changed[0]]
    const to = after[changed[0]]
    if (changed.length !== 1 || !isRow(from) || !isRow(to)) return null
    const { options: a, ...restA } = from
    const { options: b, ...restB } = to
    if (!Array.isArray(a) || !Array.isArray(b) || !sameJsonValue(restA, restB)) return null
    const index = missingAt(a, b)
    const row = a[index]
    return isRow(row) ? { kind: 'option', index, row, qid: idOf(from) } : null
}

// The step whose result step `k` went back to; -1 when history no longer has it. A restore line goes back to where its
// visit began, which is the list the newest step up to and including the line started from.
function wentBackTo(done: readonly Step[], k: number): number {
    const { label } = done[k]
    if (label.kind === 'revert') return done.findIndex((step) => step.id === label.toStepId)
    const { end } = readingOf(done[k])
    for (let j = k; j >= 0; j -= 1) {
        const earlier = readingOf(done[j])
        if (earlier.touches && sameJsonValue(earlier.start, end)) return j - 1
    }
    return -1
}

// Whether the option that step `from` took out of the question `qid` is still out after the last step.
function stillOut(done: readonly Step[], from: number, qid: string, back: (k: number) => number): boolean {
    const outAfter = new Map([[from, true]])
    let out = true
    for (let k = from + 1; k < done.length; k += 1) {
        const { label } = done[k]
        const { start, end, touches } = readingOf(done[k])
        if (touches && label.kind === 'restoreDeleted') {
            const restored = done.findIndex((step) => step.id === label.deletedId)
            // A restore that brings the question back puts in what its removal saved, so the option is as it was at that
            // step. No state there (a removal older than the option's, or one history no longer has) counts as back.
            if (restored === from) out = false
            else if (holdsId(end, qid) && !holdsId(start, qid)) out = outAfter.get(restored) ?? false
        } else if (label.kind === 'revert' || (touches && label.kind === 'restorePoint')) {
            // A revert stores only its net change, so it is judged by its target even when it holds no op on the
            // question list. A state from before the removal, or one history no longer has, counts as back.
            out = outAfter.get(back(k)) ?? false
        }
        outAfter.set(k, out)
    }
    return out
}

export const isRemoval = (step: Step): boolean => readingOf(step).removal !== null

// The removed questions and options of the applied steps `done`, oldest first. `live` is read only when a step removed
// something. A question with no id of its own is matched by content; its options are never listed.
export function removedOnboardingOf(done: readonly Step[], live: () => readonly unknown[]): RemovedOnboarding[] {
    if (!done.some(isRemoval)) return []
    const rows = live()
    const shared = new Set([...repeatedIds(rows), ...done.flatMap((step) => readingOf(step).repeats)])
    const backs = new Map<number, number>()
    const back = (k: number): number => {
        let at = backs.get(k)
        if (at === undefined) backs.set(k, (at = wentBackTo(done, k)))
        return at
    }
    const out: RemovedOnboarding[] = []
    for (let i = done.length - 1; i >= 0; i -= 1) {
        const { removal } = readingOf(done[i])
        if (removal === null) continue
        const { id, at } = done[i]
        const { index, row } = removal
        const qid = removal.qid !== null && !shared.has(removal.qid) ? removal.qid : null
        if (removal.kind === 'question') {
            const same = (other: unknown): boolean => (qid !== null ? idOf(other) === qid : sameJsonValue(other, row))
            if (!rows.some(same) && !out.some((item) => item.kind === 'question' && same(item.question))) {
                out.push({ kind: 'question', id, at, index, question: row })
            }
            continue
        }
        if (qid === null) continue
        const questionIndex = rows.findIndex((other) => idOf(other) === qid)
        const question = rows[questionIndex]
        if (!isRow(question) || (question.options !== undefined && !Array.isArray(question.options)) || !stillOut(done, i, qid, back)) continue
        out.push({ kind: 'option', id, at, index, option: row, questionIndex, question })
    }
    return out.reverse()
}

// The question list with the item put back at its old place, or at the end of a shorter list.
export function withRestored(rows: readonly JsonValue[], item: RemovedOnboarding): JsonValue[] {
    const next = [...rows]
    if (item.kind === 'question') {
        next.splice(item.index, 0, item.question)
    } else {
        const options = [...(listOf(item.question.options) ?? [])]
        options.splice(item.index, 0, item.option)
        next[item.questionIndex] = { ...item.question, options }
    }
    return next
}
