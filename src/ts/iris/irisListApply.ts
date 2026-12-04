/**
 * Applies one Iris list proposal after the user's tap. Every change is one Studio History step written through
 * `runIrisTransaction`, so a refusal or a throw midway undoes the steps that landed. Each target is found again by an
 * identity fixed before the first write, a final verify closure compares the whole list with the planner's expected list,
 * and the outcome is decided by reading the list back. Loaded only by dynamic import (from irisApply).
 */
import { v4 as uuidv4 } from 'uuid'
import { language } from 'src/lang'
import { toPlainJson } from '../storage/store2/codec/normalize'
import { fmValueOf, resolveLiveTarget } from '../studio/edit/studioSetters'
import { displayParentKeys, isFolderRow, isLoreRow, trackedOf, type LoreTracked } from '../studio/edit/loreListModel'
import { loreDelete, type LoreOp } from '../studio/edit/loreListOps'
import { regexDelete, regexMove, type RegexOp } from '../studio/edit/regexListOps'
import { classifyRegexList, classifyRegexRow, isJsonSafe } from '../studio/edit/regexEntry'
import type { FmValue, LiveReader } from '../studio/history/historyModel'
import { canonicalJson } from '../studio/history/objectListOps'
import type { OwnerHistoryService, StudioResult } from '../studio/history/ownerHistory.svelte'
import type { OwnerKey } from '../studio/history/ownerPhase'
import type { IrisApplyOutcome } from './irisApply'
import type { IrisGreetingProposal, IrisListProposal, IrisLoreDest, IrisLoreProposal, IrisRegexProposal } from './irisListKind'
import {
    drawFolderKeys,
    folderKeyHolder,
    irisLoreAdd,
    irisLoreAddFolder,
    irisLoreChange,
    irisLoreDeleteFolder,
    irisLoreMove,
    irisLoreRenameFolder,
    irisRegexAdd,
    irisRegexChange,
    LORE_SET_ORDER,
    planGreetings,
    planLore,
    planRegex,
    readingHolds,
    resolveLoreTarget,
    resolveRegexTarget,
    sameLists,
    type GreetingPlanChange,
    type LorePlanChange,
    type LoreRef,
    type RegexPlanChange,
} from './irisListPlan'
import { couplingProblem, parseKeyProblem } from './irisListProposal'

export type ListPlanners = { lore: typeof planLore, regex: typeof planRegex, greetings: typeof planGreetings }

const REAL_PLANNERS: ListPlanners = { lore: planLore, regex: planRegex, greetings: planGreetings }

export type ListApplyDeps = {
    service: OwnerHistoryService
    owner: OwnerKey
    reader: LiveReader
    /** `runIrisTransaction`, injected so this module does not import irisApply. */
    run: (service: OwnerHistoryService, owner: OwnerKey, writes: readonly { write: () => StudioResult }[]) => { ok: boolean }
    banner: string | null
    studioReachable: boolean
    /** The planners; the real ones unless a test injects a fault. */
    plan?: ListPlanners
}

type Write = { write: () => StudioResult }

const REFUSED: StudioResult = { ok: false, reason: 'precondition' }
const FAILED: IrisApplyOutcome = { kind: 'failed' }

/** A write that landed no step means the plan and the store disagree: it is a refusal, so the transaction rolls back. */
function landedOnly(result: StudioResult): StudioResult {
    return result.ok === true && result.unchanged === true ? REFUSED : result
}

/** One obj-list write. The open step is closed first so the Iris step never joins a user's typing step. */
function objWrite(service: OwnerHistoryService, owner: OwnerKey, op: LoreOp | RegexOp): Write {
    return {
        write: () => {
            service.closeOpenStep(owner)
            return landedOnly(service.objEdit(owner, op.build, { reportStep: true }))
        },
    }
}

type Spec = {
    labels: readonly string[]
    listLabel: string
    read: () => readonly unknown[] | null
    pre: readonly unknown[]
    expected: readonly unknown[]
    writes: Write[]
    /** Whether state outside the list (a greeting list's follow of the context chat's first message) is as before the first write. */
    outsideHolds: () => boolean
}

/**
 * Runs the writes and a closing verify, then reads the list back. `applied` needs the transaction to have succeeded and the
 * list to equal the expected one; `failed` is answered only when everything the writes could have touched is as it was;
 * anything else is `partial`.
 */
function carryOut(deps: ListApplyDeps, spec: Spec): IrisApplyOutcome {
    const { service, owner } = deps
    // The postcondition of the transaction, not a write: it lands no step. It makes no closeOpenStep call, so the call
    // that follows the transaction is the one that closes the last Iris step.
    const verify: Write = {
        write: () => {
            const now = spec.read()
            return now !== null && sameLists(now, spec.expected) ? { ok: true } : REFUSED
        },
    }
    let transactionOk = false
    try {
        transactionOk = deps.run(service, owner, [...spec.writes, verify]).ok
    } catch {
        transactionOk = false
    }
    try {
        service.closeOpenStep(owner)
    } catch {
        // The steps stand whether or not the open step closed.
    }
    try {
        const now = spec.read()
        if (now !== null) {
            if (transactionOk && sameLists(now, spec.expected)) {
                return { kind: 'applied', labels: [...spec.labels], studioReachable: deps.studioReachable, banner: deps.banner }
            }
            if (sameLists(now, spec.pre) && spec.outsideHolds()) {
                return FAILED
            }
        }
    } catch {
        // An unreadable list is reported as partial below.
    }
    return { kind: 'partial', labels: [spec.listLabel], studioReachable: deps.studioReachable }
}

function stale(labels: readonly string[]): IrisApplyOutcome {
    return { kind: 'stale', labels: [...labels] }
}

// ---------------------------------------------------------------- lorebook

function textOf(value: unknown): string {
    return typeof value === 'string' ? value : ''
}

type TargetedChange = Exclude<IrisLoreProposal['changes'][number], { op: 'add' } | { op: 'addFolder' }>

/**
 * Whether a destination folder no longer is the folder that was read: stale unless exactly one folder row holds its key and
 * that row is equal to what was read, so a rename, a move or a delete of the destination since the read is caught.
 */
function destStale(rows: readonly unknown[], into: IrisLoreDest | null): boolean {
    if (into === null || into.kind !== 'folder') return false
    const key = into.target.key
    const at = key === null ? null : folderKeyHolder(rows, key)
    return at === null || canonicalJson(rows[at]) !== into.target.json
}

/** Whether a read change no longer matches its live row (a changed field, entry, folder or shown container). */
function loreChangeStale(change: TargetedChange, rows: readonly unknown[], parents: readonly (string | null)[], at: number, anchorAt: number | null): boolean {
    const row = rows[at]
    if (change.op === 'renameFolder') return !isFolderRow(row) || !readingHolds(row, 'comment', change.before)
    if (change.op === 'deleteFolder') return !isFolderRow(row) || canonicalJson(row) !== change.target.json
    if (change.op === 'move') {
        if (!isLoreRow(row) || row.mode === 'child' || (row.mode === 'folder') !== (change.target.key !== null) || (change.target.key !== null && !isFolderRow(row))) return true
        if ((parents[at] ?? null) !== change.container) return true
        if (change.anchor !== null && (anchorAt === null || anchorAt === at || (parents[anchorAt] ?? null) !== change.anchorContainer)) return true
        return destStale(rows, change.into)
    }
    if (!isLoreRow(row) || row.mode === 'folder' || row.mode === 'child') return true
    if (change.op === 'delete') return canonicalJson(row) !== change.target.json
    if (change.op !== 'change') return false
    const touched = LORE_SET_ORDER.filter((field) => change.set[field] !== undefined)
    for (const field of touched) {
        if (!readingHolds(row, field, change.before[field])) return true
    }
    const valueOf = <F extends 'useRegex' | 'selective' | 'alwaysActive'>(field: F): boolean => (change.set[field] ?? row[field]) === true
    const useRegex = valueOf('useRegex')
    if (touched.some((field) => field === 'useRegex' || field === 'selective' || field === 'alwaysActive')) {
        if (couplingProblem(useRegex, valueOf('selective'), valueOf('alwaysActive')) !== null) return true
    }
    if (touched.some((field) => field === 'key' || field === 'useRegex') && parseKeyProblem(change.set.key ?? textOf(row.key), useRegex, null) !== null) return true
    return touched.includes('secondkey') && parseKeyProblem(change.set.secondkey ?? '', useRegex, null) !== null
}

function applyLore(p: IrisLoreProposal, deps: ListApplyDeps): IrisApplyOutcome {
    const rows = deps.reader.objList?.('lore') ?? null
    if (rows === null || !Array.isArray(rows) || rows.some((row) => canonicalJson(row) === null)) return FAILED
    const parents = displayParentKeys(rows)
    const labels = p.changes.map((change) => change.label)
    const at: (number | null)[] = []
    const anchorAt: (number | null)[] = []
    const claimed = new Set<number>()
    const staleLabels: string[] = []
    for (const change of p.changes) {
        if (change.op === 'add' || change.op === 'addFolder') {
            at.push(null)
            anchorAt.push(null)
            // An added entry or a created folder may share a destination, so it claims nothing.
            if (destStale(rows, change.into)) staleLabels.push(change.label)
            continue
        }
        const index = resolveLoreTarget(rows, change.target)
        const anchor = change.op === 'move' && change.anchor !== null ? resolveLoreTarget(rows, change.anchor) : null
        at.push(index)
        anchorAt.push(anchor)
        if (index === null || claimed.has(index) || loreChangeStale(change, rows, parents, index, anchor)) {
            staleLabels.push(change.label)
            continue
        }
        claimed.add(index)
    }
    if (staleLabels.length > 0) return stale(staleLabels)

    const ids = p.changes.map((change) => (change.op === 'add' ? uuidv4() : ''))
    // The keys of the folders this apply creates are drawn once and given to the planner and to every write alike.
    const created = p.changes.flatMap((change, k) => (change.op === 'addFolder' ? [k] : []))
    const drawn = drawFolderKeys(rows, created.length)
    if (drawn === null) return FAILED
    const keyOfCreated = new Map<number, string>(created.map((k, n) => [k, drawn[n]]))
    // The folder key a destination names now: null at the top level; undefined when the move keeps its container.
    const containerKey = (into: IrisLoreDest | null): string | null | undefined => {
        if (into === null) return undefined
        if (into.kind === 'top') return null
        if (into.kind === 'created') return keyOfCreated.get(into.change) ?? null
        return into.target.key
    }
    const planChanges: LorePlanChange[] = p.changes.map((change, k) => {
        const target = at[k] as number
        switch (change.op) {
            case 'add': return { op: 'add', values: change.values, id: ids[k], container: containerKey(change.into) ?? null }
            case 'addFolder': return { op: 'addFolder', name: change.name, key: keyOfCreated.get(k) ?? '', container: containerKey(change.into) ?? null }
            case 'change': return { op: 'change', at: target, set: change.set, before: change.before }
            case 'renameFolder': return { op: 'renameFolder', at: target, name: change.name, before: change.before }
            case 'delete': return { op: 'delete', at: target }
            case 'deleteFolder': return { op: 'deleteFolder', at: target }
            case 'move': {
                const container = containerKey(change.into)
                return { op: 'move', at: target, anchorAt: anchorAt[k], ...(container === undefined ? {} : { container }) }
            }
        }
    })
    const planned = (deps.plan ?? REAL_PLANNERS).lore(rows, planChanges)
    if (planned.ok === false) return stale([labels[planned.change - 1] ?? language.loreBook])

    // The identity of each target and anchor is taken once, before the first write; no write reads a row by its hint alone.
    const tracked = new Map<number, LoreTracked>()
    for (const index of [...at, ...anchorAt]) {
        if (index === null || tracked.has(index)) continue
        const found = trackedOf(rows, index)
        if (found === null) return stale(labels)
        tracked.set(index, found)
    }
    const pre: unknown[] = []
    for (const row of rows) {
        const copy = toPlainJson(row)
        if (copy === undefined) return FAILED
        pre.push(copy)
    }
    const writes: Write[] = []
    for (let k = 0; k < p.changes.length; k++) {
        const change = p.changes[k]
        const step = planned.steps[k]
        const target = at[k] === null ? undefined : tracked.get(at[k] as number)
        let op: LoreOp
        if (change.op === 'add') {
            op = irisLoreAdd(change.values, ids[k], containerKey(change.into) ?? null)
        } else if (change.op === 'addFolder') {
            op = irisLoreAddFolder(change.name, containerKey(change.into) ?? null, keyOfCreated.get(k) ?? '')
        } else if (target === undefined) {
            return stale(labels)
        } else if (change.op === 'renameFolder' || change.op === 'deleteFolder') {
            const key = change.target.key
            if (key === null) return stale(labels)
            op = change.op === 'renameFolder' ? irisLoreRenameFolder(key, step.hint, change.name, change.before) : irisLoreDeleteFolder(key, step.hint)
        } else if (change.op === 'change') {
            op = irisLoreChange(target, step.hint, change.set, change.before)
        } else if (change.op === 'delete') {
            op = loreDelete(target, step.hint)
        } else {
            let anchor: LoreRef | null = null
            if (change.anchor !== null) {
                const anchorTracked = anchorAt[k] === null ? undefined : tracked.get(anchorAt[k] as number)
                if (change.anchor.key !== null) anchor = { folderKey: change.anchor.key }
                else if (anchorTracked === undefined) return stale(labels)
                else anchor = { tracked: anchorTracked }
            }
            const moved: LoreRef = change.target.key !== null ? { folderKey: change.target.key } : { tracked: target }
            op = irisLoreMove(moved, step.hint, step.container, anchor, step.anchorHint ?? -1)
        }
        writes.push(objWrite(deps.service, deps.owner, op))
    }
    return carryOut(deps, {
        labels, listLabel: language.loreBook, read: () => deps.reader.objList?.('lore') ?? null, pre, expected: planned.expected, writes, outsideHolds: () => true,
    })
}

// ---------------------------------------------------------------- regex scripts

function applyRegex(p: IrisRegexProposal, deps: ListApplyDeps): IrisApplyOutcome {
    const rows = deps.reader.objList?.('regex') ?? null
    if (rows === null || !Array.isArray(rows) || !isJsonSafe(rows) || classifyRegexList(rows).kind !== 'rows' || rows.some((row) => canonicalJson(row) === null)) return FAILED
    const labels = p.changes.map((change) => change.label)
    const at: (number | null)[] = []
    const anchorAt: (number | null)[] = []
    const claimed = new Set<number>()
    const staleLabels: string[] = []
    for (const change of p.changes) {
        if (change.op === 'add') {
            at.push(null)
            anchorAt.push(null)
            continue
        }
        // The identity of a script is its whole JSON, so any change to the row makes it stale.
        const index = resolveRegexTarget(rows, change.target)
        const anchor = change.op === 'move' && change.anchor !== null ? resolveRegexTarget(rows, change.anchor) : null
        at.push(index)
        anchorAt.push(anchor)
        const bad = index === null || claimed.has(index) || classifyRegexRow(rows[index]).kind !== 'ok'
            || (change.op === 'move' && change.anchor !== null && (anchor === null || anchor === index))
        if (bad) {
            staleLabels.push(change.label)
            continue
        }
        claimed.add(index)
    }
    if (staleLabels.length > 0) return stale(staleLabels)

    const planChanges: RegexPlanChange[] = p.changes.map((change, k) => {
        const target = at[k] as number
        switch (change.op) {
            case 'add': return { op: 'add', values: change.values }
            case 'change': return { op: 'change', at: target, json: change.target.json, twins: change.target.twins, set: change.set }
            case 'delete': return { op: 'delete', at: target, json: change.target.json, twins: change.target.twins }
            case 'move': return { op: 'move', at: target, json: change.target.json, twins: change.target.twins, anchorAt: anchorAt[k] }
        }
    })
    const planned = (deps.plan ?? REAL_PLANNERS).regex(rows, planChanges)
    if (planned.ok === false) return stale([labels[planned.change - 1] ?? language.regex])

    const pre: unknown[] = []
    for (const row of rows) {
        const copy = toPlainJson(row)
        if (copy === undefined) return FAILED
        pre.push(copy)
    }
    const writes: Write[] = []
    for (let k = 0; k < p.changes.length; k++) {
        const change = p.changes[k]
        const step = planned.steps[k]
        let op: RegexOp
        if (change.op === 'add') {
            op = irisRegexAdd(change.values)
        } else if (change.op === 'change') {
            op = irisRegexChange(change.target.json, step.hint, change.target.twins, change.set)
        } else if (change.op === 'delete') {
            op = regexDelete(JSON.parse(change.target.json) as unknown, step.hint, change.target.twins)
        } else {
            op = regexMove(JSON.parse(change.target.json) as unknown, step.hint, { to: step.to ?? -1 }, change.target.twins)
        }
        writes.push(objWrite(deps.service, deps.owner, op))
    }
    return carryOut(deps, {
        labels, listLabel: language.regex, read: () => deps.reader.objList?.('regex') ?? null, pre, expected: planned.expected, writes, outsideHolds: () => true,
    })
}

// ---------------------------------------------------------------- alternate greetings

function sameTexts(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((text, i) => text === b[i])
}

function sameFm(a: FmValue | null, b: FmValue | null): boolean {
    if (a === null || b === null) return a === b
    return a.had === b.had && (a.had === false || (b.had === true && a.value === b.value))
}

function applyGreetings(p: IrisGreetingProposal, deps: ListApplyDeps): IrisApplyOutcome {
    const { service, owner, reader } = deps
    const list = reader.greetings()
    if (list === null || !Array.isArray(list) || !list.every((text) => typeof text === 'string')) return FAILED
    // The index is the only identity of a greeting, so any change to the list makes every change stale.
    if (!sameTexts(list, p.snapshot)) return stale([language.altGreet])
    const labels = p.changes.map((change) => change.label)
    const planChanges: GreetingPlanChange[] = p.changes.map((change) => {
        switch (change.op) {
            case 'add': return { op: 'add', text: change.text }
            case 'change': return { op: 'change', at: change.index, text: change.text }
            case 'delete': return { op: 'delete', at: change.index }
            case 'move': return { op: 'move', at: change.index, anchorAt: change.anchor }
        }
    })
    const planned = (deps.plan ?? REAL_PLANNERS).greetings(list, planChanges)
    if (planned.ok === false) return stale([language.altGreet])

    // The follow of the context chat's first message is part of the state a rollback must restore.
    const resolved = resolveLiveTarget(owner)
    if (resolved.ok === false) return FAILED
    const character = resolved.target.character
    const firstMessage = (): FmValue | null => {
        const context = character.chats?.[character.chatPage]
        return context ? fmValueOf(context) : null
    }
    const preFm = firstMessage()
    const pre = [...list]

    const writes: Write[] = []
    for (let k = 0; k < p.changes.length; k++) {
        const change = p.changes[k]
        const step = planned.steps[k]
        // The snapshot's text of the entry, never the planner's: it binds the hint to the entry that was read.
        const beforeText = change.op === 'add' ? null : p.snapshot[change.index]
        const call = (): StudioResult => {
            if (change.op === 'change') return service.greetingEdit(owner, step.hint, change.text)
            if (change.op === 'delete') return service.greetingDelete(owner, step.hint)
            if (change.op === 'move') return service.greetingMove(owner, step.hint, step.to ?? -1)
            return service.greetingAppendMany(owner, [change.text])
        }
        writes.push({
            write: () => {
                const now = reader.greetings()
                // The index still holds the text that was read, and every earlier step left the list as planned.
                if (now === null || (beforeText !== null && now[step.hint] !== beforeText) || !sameLists(now, step.arrayBefore)) return REFUSED
                service.closeOpenStep(owner)
                return landedOnly(call())
            },
        })
    }
    return carryOut(deps, {
        labels, listLabel: language.altGreet, read: () => reader.greetings(), pre, expected: planned.expected, writes,
        outsideHolds: () => sameFm(firstMessage(), preFm),
    })
}

// ---------------------------------------------------------------- entry

/**
 * Applies `p` to the open character, one Studio History step per change, all or nothing. The caller has checked that the
 * card is live and bound to the open character, and has read `banner` and `studioReachable` in the same synchronous block.
 * Synchronous, and never throws: a throw before the first write answers `failed`, and one after it is answered from a
 * read-back.
 */
export function applyListProposal(p: IrisListProposal, deps: ListApplyDeps): IrisApplyOutcome {
    try {
        if (p.list === 'globalLore') return applyLore(p, deps)
        if (p.list === 'customscript') return applyRegex(p, deps)
        return applyGreetings(p, deps)
    } catch {
        return FAILED
    }
}
