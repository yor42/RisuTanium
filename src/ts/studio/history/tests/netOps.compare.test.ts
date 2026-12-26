// Seeded random histories, played on this build and on a second module graph whose net-change module keeps every op.
// Without a change outside History both give the same data and Deleted items. After one, they agree wherever the
// keeping graph's action applies completely. `RISU_NETOPS_RUNS` raises the number of histories.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import type { JsonValue } from '../../../storage/blockFrame'
import { applyFolderOps, createFolder, moveManyToFolder, type FolderOp } from '../../assets/folderCodec'
import type { ModelState, Op, PlanResult, Step, StepLabel, StepPlan, WriteOp, LiveReader } from '../historyModel'
import type { ObjDraft, ObjEntry, ObjFamilyOp, ObjJournalEntry } from '../objectListOps'
import type { ObjListName } from '../objectLists'
import { characterOwnerKey, moduleOwnerKey, type StoredOwnerKey } from '../ownerPhase'

interface Graph {
    model: typeof import('../historyModel')
    objects: typeof import('../objectListOps')
    removed: typeof import('../removedOnboarding')
    journalNetsOut: (entries: readonly ObjJournalEntry[]) => boolean
}

const netModules = import.meta.glob<typeof import('../netOps')>('../netOps.ts')

async function loadGraph(keepEveryOp: boolean): Promise<Graph> {
    vi.resetModules()
    if (keepEveryOp) {
        vi.doMock('../netOps', () => ({
            cancelInverses: <T>(ops: readonly T[]): T[] => [...ops],
            netObjOps: <T>(ops: readonly T[]): T[] => [...ops],
            journalNetsOut: (): boolean => false,
        }))
    } else {
        vi.doUnmock('../netOps')
    }
    const net = keepEveryOp ? undefined : await netModules['../netOps.ts']?.()
    const graph: Graph = {
        model: await import('../historyModel'),
        objects: await import('../objectListOps'),
        removed: await import('../removedOnboarding'),
        journalNetsOut: net?.journalNetsOut ?? (() => false),
    }
    vi.doUnmock('../netOps')
    return graph
}

const golden: { blank: { globalLore: ObjEntry[] } } = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'loreClassic.golden.json'), 'utf8'))
const keyOf = (state: State): StoredOwnerKey => (state.owner === 'module' ? moduleOwnerKey('M') : characterOwnerKey('A'))

interface State {
    // Only a module creates its trigger list, so histories that start without one are a module's.
    owner: 'character' | 'module'
    lore: ObjEntry[]
    regex: ObjEntry[]
    trigger: ObjEntry[] | { bad: number } | undefined
    props: { onboarding?: ObjEntry; loreSettings?: ObjEntry; loreExt?: ObjEntry }
    assets: string[][]
    folder: unknown
    desc: string
}

function clone<T>(value: T): T {
    return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T)
}

// A linear congruential generator: a seed names one history.
type Random = (n: number) => number
function random(seed: number): Random {
    let s = seed >>> 0
    const next = (n: number): number => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0
        return Math.floor((s / 4294967296) * n)
    }
    for (let i = 0; i < 5; i++) next(9)
    return next
}

interface Commit {
    label: StepLabel
    ops: Op[]
    writes: WriteOp[]
    edit?: boolean
    restoreWrites?: StepPlan['restoreWrites']
    deletedRemove?: string[]
    objEffect?: StepPlan['objEffect']
    objExecuted?: ObjFamilyOp[]
    linesApplied?: ObjListName[]
}

interface Saved {
    state: State
    model: ModelState
    journal: [ObjListName, ObjJournalEntry[]][]
}

// One build's view of one character: the live data, the history record and the visit journal, moved on as the history
// service moves them.
class Side {
    state: State
    model: ModelState
    journal = new Map<ObjListName, ObjJournalEntry[]>()
    gone = new Set<string>()
    linesApplied: ObjListName[] = []

    constructor(readonly graph: Graph, state: State) {
        this.state = clone(state)
        this.model = graph.model.createModelState(graph.model.emptyRecord(keyOf(state), 0))
    }

    get done(): Step[] {
        return this.model.record.done
    }

    listOf(name: ObjListName): unknown {
        const lists: Partial<Record<ObjListName, unknown>> = { lore: this.state.lore, regex: this.state.regex, trigger: this.state.trigger }
        return lists[name]
    }

    live(): LiveReader {
        const state = this.state
        return {
            field: (path) => (path === 'desc' ? { had: true, value: state.desc } : { had: false }),
            greetings: () => null,
            fmIndex: () => null,
            objList: (name) => {
                const value = this.listOf(name)
                if (value === undefined) return []
                return Array.isArray(value) ? value : null
            },
            ...(state.owner === 'module' ? { objListAbsent: (name: ObjListName) => this.listOf(name) === undefined } : {}),
            objListRaw: (name) => {
                const value = this.listOf(name)
                return value === undefined ? { present: false, value: undefined } : { present: true, value: clone(value) as JsonValue }
            },
            prop: (name) => {
                const value = state.props[name]
                return value === undefined ? { had: false } : { had: true, value: clone(value) }
            },
            assetRows: (array) => (array === 'additionalAssets' ? state.assets : null),
            folderValue: () => state.folder,
        }
    }

    listed(): Set<string> {
        return new Set(this.model.record.deleted.map((item) => item.id))
    }

    write(writes: readonly WriteOp[]): void {
        const state = this.state
        const lists = state as unknown as Record<string, unknown[] | undefined>
        const folderOps: FolderOp[] = []
        for (const w of writes) {
            switch (w.op) {
                case 'set':
                    if (w.path !== 'desc' || w.value.had !== true || typeof w.value.value !== 'string') throw new Error(`set ${w.path}`)
                    state.desc = w.value.value
                    break
                case 'objInsert':
                    ;(lists[w.list] ??= []).splice(w.index, 0, clone(w.entry))
                    break
                case 'objRemove':
                    lists[w.list]?.splice(w.index, 1)
                    // A list the step created goes when it ends empty, as the module writer does.
                    if (w.created && lists[w.list]?.length === 0) delete lists[w.list]
                    break
                case 'objListSet':
                    lists[w.list] = clone(w.value) as unknown[]
                    break
                case 'objSet': {
                    const list = lists[w.list] as Record<string, unknown>[]
                    const entry = { ...list[w.index] }
                    if (w.value.had) entry[w.field] = clone(w.value.value)
                    else delete entry[w.field]
                    list[w.index] = entry
                    break
                }
                case 'propSet':
                    if (w.value.had) (state.props as Record<string, unknown>)[w.prop] = clone(w.value.value)
                    else delete (state.props as Record<string, unknown>)[w.prop]
                    break
                case 'propField': {
                    const prop = (state.props as Record<string, Record<string, unknown>>)[w.prop]
                    if (w.value.had) prop[w.key] = clone(w.value.value)
                    else delete prop[w.key]
                    break
                }
                case 'assetRowInsert':
                    state.assets.splice(w.index, 0, [...w.tuple])
                    break
                case 'assetRowRemove':
                    state.assets.splice(w.index, 1)
                    break
                case 'assetRowSet':
                    state.assets[w.index] = [...w.after]
                    break
                case 'assetFolderSet':
                    folderOps.push({ kind: w.op, name: w.name, before: w.before, after: w.after } as FolderOp)
                    break
                case 'assetFolderOrder':
                    folderOps.push({ kind: w.op, before: w.before, after: w.after } as FolderOp)
                    break
                default:
                    throw new Error(`write ${w.op}`)
            }
        }
        if (folderOps.length > 0) {
            const applied = applyFolderOps(state.folder, folderOps)
            if (applied.ok === false) throw new Error('folder ops refused')
            state.folder = applied.doc ?? undefined
        }
    }

    note(executed: readonly ObjFamilyOp[] | undefined, applied: readonly ObjListName[] = []): void {
        const groups = new Map<ObjListName, ObjFamilyOp[]>()
        for (const op of executed ?? []) {
            const list = this.graph.objects.journalListOf(op)
            groups.set(list, [...(groups.get(list) ?? []), op])
        }
        for (const [list, ops] of groups) {
            const entries = [...(this.journal.get(list) ?? [])]
            this.graph.objects.journalAppend(entries, ops)
            this.journal.set(list, this.graph.journalNetsOut(entries) ? [] : entries)
        }
        for (const list of applied) this.journal.set(list, [])
    }

    commit(id: string, at: number, plan: Commit): void {
        this.model = this.graph.model.commitStep(this.model, {
            id,
            at,
            visitId: 'v',
            label: plan.label,
            ops: plan.ops,
            restoreWrites: plan.restoreWrites ?? [],
            coalesceKey: null,
            replacesRestore: plan.edit === true,
            deletedRemove: plan.deletedRemove,
            objEffect: plan.objEffect,
        })
        this.write(plan.writes)
        this.note(plan.objExecuted, plan.linesApplied)
    }

    edit(id: string, at: number, drafts: readonly ObjDraft[], label: StepLabel): string {
        const completed = this.graph.objects.completeObjOps(clone(drafts), this.live())
        if (completed.ok === false) return completed.reason
        if (completed.ops.some((op) => this.graph.objects.parseObjOp(clone(op)) === null)) return 'unparsed'
        const planned = this.graph.objects.planObjStep(completed.ops, this.live(), this.listed(), true)
        if (planned.ok === false) return 'refused'
        this.commit(id, at, { edit: true, label, ops: completed.ops, writes: planned.writes, objExecuted: planned.executed, objEffect: planned.effect })
        return 'ok'
    }

    asset(id: string, at: number, ops: Op[]): string {
        const writes = this.graph.model.assetStepWrites(ops, this.live())
        if (!writes) return 'refused'
        this.commit(id, at, { label: { kind: 'assetAdd', count: 1 }, ops, writes })
        return 'ok'
    }

    describe(id: string, at: number, value: string): string {
        const ops: Op[] = [{ op: 'set', path: 'desc', before: { had: true, value: this.state.desc }, after: { had: true, value } }]
        const writes = this.graph.model.assetStepWrites(ops, this.live())
        if (!writes) return 'refused'
        this.commit(id, at, { edit: true, label: { kind: 'field', field: 'desc' }, ops, writes, restoreWrites: this.graph.model.deriveRestoreWrites(ops, null) })
        return 'ok'
    }

    revertPlan(to: string): PlanResult {
        return this.graph.model.planRevert(this.model.record, to, this.live(), undefined, undefined, this.gone)
    }

    revert(id: string, at: number, to: string): string {
        const plan = this.revertPlan(to)
        if (plan.ok === false) return plan.reason
        this.commit(id, at, plan)
        return 'ok'
    }

    // The restore line of every list the visit journal offers, with the restore point's fields.
    line(id: string, at: number): string {
        this.linesApplied = []
        const lines = [...this.journal].filter(([, entries]) => entries.length > 0).map(([list, entries]) => ({ list, entries }))
        const restore = this.model.record.restore
        if (lines.length === 0 && !this.graph.model.planRestorePoint(restore, this.live(), new Set()).ok) return 'none'
        const plan = this.graph.model.planRestoreWithLines(restore, this.live(), new Set(), lines, this.listed())
        if (plan.ok === false) {
            for (const list of plan.linesEmpty ?? []) this.journal.set(list, [])
            return plan.reason
        }
        this.linesApplied = plan.linesApplied ?? []
        this.commit(id, at, plan)
        return 'ok'
    }

    replayPlan(direction: 'undo' | 'redo'): PlanResult {
        return this.graph.model.planReplay(this.model.record, direction, this.live(), undefined, this.gone)
    }

    replay(direction: 'undo' | 'redo', at: number): string {
        const plan = this.replayPlan(direction)
        if (plan.ok === false) return plan.reason
        this.model = this.graph.model.applyReplayMove(this.model, direction, plan, at, 'v')
        this.write(plan.writes)
        if (plan.already !== undefined) return 'already'
        if (plan.dropStep) return 'drop'
        this.note(plan.objExecuted)
        return 'ok'
    }

    restoreItem(id: string, at: number, itemId: string): string {
        const plan = this.graph.model.planRestoreDeleted(this.model.record, itemId, this.live(), null, () => `${id}x`)
        if (plan.ok === false) return plan.reason
        this.commit(id, at, plan)
        return 'ok'
    }

    removedOnboarding(): string {
        const questions = (): readonly unknown[] => (this.state.props.onboarding?.questions as unknown[] | undefined) ?? []
        return canonical(this.graph.removed.removedOnboardingOf(this.done, questions))
    }

    save(): Saved {
        return { state: clone(this.state), model: this.model, journal: [...this.journal].map(([list, entries]) => [list, [...entries]]) }
    }

    load(saved: Saved): void {
        this.state = clone(saved.state)
        this.model = saved.model
        this.journal = new Map(saved.journal.map(([list, entries]) => [list, [...entries]]))
    }
}

function sorted(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(sorted)
    if (typeof value !== 'object' || value === null) return value
    const source = value as Record<string, unknown>
    return Object.fromEntries(Object.keys(source).sort().map((key) => [key, sorted(source[key])]))
}
const canonical = (value: unknown): string => JSON.stringify(sorted(value))

// Folder documents are promised to read equal, not to keep the order of their pairs.
function folderForm(folder: unknown): unknown {
    const additional = (folder as { additional?: { order: string[]; of: string[][] } } | undefined)?.additional
    return additional ? { order: additional.order, of: additional.of.map((pair) => pair.join('|')).sort() } : (folder ?? null)
}

// An absent and an empty trigger list read as equal here; `presence` tells them apart where they must not differ.
function stateOf(side: Side): string {
    const trigger = Array.isArray(side.state.trigger) && side.state.trigger.length === 0 ? undefined : side.state.trigger
    return canonical({ ...side.state, trigger, folder: folderForm(side.state.folder) })
}
const presence = (side: Side): string => (side.state.trigger === undefined ? 'absent' : 'present')

const deletedIds = (side: Side): string => canonical(side.model.record.deleted.map((item) => item.id).sort())

function deletedItems(side: Side, withPlaces: boolean): string {
    const items = side.model.record.deleted.map((item) => {
        const held = item as unknown as { id: string; span?: string; entries: { entry: unknown }[] }
        return { id: held.id, span: held.span ?? null, entries: withPlaces ? held.entries : held.entries.map((entry) => entry.entry) }
    })
    return canonical(items.sort((a, b) => (a.id < b.id ? -1 : 1)))
}

const LETTERS = ['A', 'B', 'C']
const listLabel = (list: 'lore' | 'regex' | 'trigger', action: 'add' | 'delete' | 'edit' | 'duplicate' | 'replace' | 'reset'): StepLabel => ({ kind: 'obj', list, action, name: null }) as StepLabel
const loreRow = (i: number): ObjEntry => ({ ...clone(golden.blank.globalLore[0]), comment: `c${i}`, content: `b${i}` })
const triggerRow = (comment: string): ObjEntry => ({ comment, type: 'start', conditions: [], effect: [{ type: 'x' }] })

function startState(seed: number): State {
    const triggers: State['trigger'][] = [undefined, [triggerRow('t0')], { bad: 1 }]
    const owner: State['owner'] = seed % 3 === 0 ? 'module' : 'character'
    return {
        owner,
        lore: [0, 1, 2, 3].map(loreRow),
        regex: [{ comment: 'r', in: 'a', out: 'b', type: 'editinput' }],
        trigger: triggers[seed % 3],
        props: owner === 'module' ? {} : { onboarding: { title: 'hello world text', questions: [{ id: 'q', options: [] }] } },
        assets: owner === 'module' ? [] : [['a', 'assets/1', 'p'], ['b', 'assets/2', 'p'], ['c', 'assets/3', 'p']],
        folder: undefined,
        desc: 'd0',
    }
}

type Action = (side: Side, at: number) => string
// An action with its time already chosen.
type Play = (side: Side) => string

// One random edit of the current data, to be played on both sides; null when the draw has nothing to do.
function randomEdit(r: Random, state: State, id: string): Action | null {
    const draft = (drafts: ObjDraft[], label: StepLabel): Action => (side, at) => side.edit(id, at, drafts, label)
    const isModule = state.owner === 'module'
    if (!isModule && r(9) === 0) {
        const value = `d${r(3)}`
        if (value !== state.desc) return (side, at) => side.describe(id, at, value)
    }
    // A module is edited in its lorebook, regex and trigger lists only.
    const kind = isModule ? [0, 1, 2, 3, 7, 8, 9, 10, 14][r(9)] : r(15)
    const lore = state.lore
    const i = r(lore.length || 1)
    if (kind < 2) return draft([{ op: 'objSet', list: 'lore', index: i, field: kind ? 'content' : 'comment', after: { had: true, value: LETTERS[r(3)] } }], listLabel('lore', 'edit'))
    if (kind === 2 && lore.length > 1) {
        const low = r(lore.length - 1)
        return draft([{ op: 'objRemove', list: 'lore', index: low + 1, deletedId: id }, { op: 'objRemove', list: 'lore', index: low, deletedId: id }], listLabel('lore', 'delete'))
    }
    if (kind === 3) return draft([{ op: 'objInsert', list: 'lore', index: i, entry: { ...loreRow(0), comment: LETTERS[r(3)], content: 'x' } }], listLabel('lore', 'add'))
    if (kind === 4) {
        const title = ['hello world text', 'hellX world text', 'hello world tYxt', 'hello'][r(4)]
        return draft([{ op: 'propField', prop: 'onboarding', key: 'title', after: { had: true, value: title } }], { kind: 'prop', prop: 'onboarding', field: 'title' })
    }
    if (kind === 5) return draft([{ op: 'propSet', prop: 'onboarding', after: r(2) ? { had: false } : { had: true, value: { title: LETTERS[r(3)], questions: [] } } }], { kind: 'prop', prop: 'onboarding' })
    if (kind === 6) return draft([{ op: 'propSet', prop: 'loreSettings', after: r(3) ? { had: true, value: { tokenBudget: r(3) } } : { had: false } }], { kind: 'prop', prop: 'loreSettings' })
    if (kind < 11) {
        const triggers = state.trigger
        if (triggers !== undefined && !Array.isArray(triggers)) return draft([{ op: 'objListSet', list: 'trigger', after: [] }], listLabel('trigger', 'reset'))
        const n = Array.isArray(triggers) ? triggers.length : 0
        const what = r(5)
        if (what === 0 || n === 0) return draft([{ op: 'objInsert', list: 'trigger', index: r(n + 1), entry: triggerRow(LETTERS[r(3)]) }], listLabel('trigger', 'add'))
        if (what === 1) return draft([{ op: 'objRemove', list: 'trigger', index: r(n), deletedId: id, span: 'v1' }], listLabel('trigger', 'delete'))
        if (what === 2) {
            const drafts: ObjDraft[] = [...Array(n).keys()].reverse().map((index) => ({ op: 'objRemove', list: 'trigger', index, deletedId: id, span: 'list' }))
            if (r(2)) drafts.push({ op: 'objInsert', list: 'trigger', index: 0, entry: triggerRow('z') })
            return draft(drafts, listLabel('trigger', 'replace'))
        }
        if (what === 3) {
            const field = r(2) ? 'comment' : 'effect'
            const value = field === 'comment' ? LETTERS[r(3)] : [{ type: LETTERS[r(3)] }]
            return draft([{ op: 'objSet', list: 'trigger', index: r(n), field, after: { had: true, value } }], listLabel('trigger', 'edit'))
        }
        const copy = clone((triggers as ObjEntry[])[r(n)])
        return draft([{ op: 'objInsert', list: 'trigger', index: r(n + 1), entry: copy }], listLabel('trigger', 'duplicate'))
    }
    if (kind === 14) return draft([{ op: 'objSet', list: 'regex', index: 0, field: r(2) ? 'in' : 'out', after: { had: true, value: LETTERS[r(3)] } }], listLabel('regex', 'edit'))
    const rows = state.assets
    const at = r(rows.length || 1)
    const count = (tuple: string[]): number => rows.filter((row) => row.join() === tuple.join()).length
    let ops: Op[] | null = null
    if (kind === 11 && rows[at]) {
        const after = [LETTERS[r(3)], r(2) ? rows[at][1] : `assets/${r(4)}`, 'p']
        if (after.join() !== rows[at].join()) ops = [{ op: 'assetRowSet', array: 'additionalAssets', index: at, before: rows[at], after }]
    } else if (kind === 12 && rows[at]) {
        ops = [{ op: 'assetRowRemove', array: 'additionalAssets', index: at, tuple: rows[at], count: count(rows[at]) }]
    } else if (r(2)) {
        const tuple = [LETTERS[r(3)], `assets/${r(4)}`, 'p']
        ops = [{ op: 'assetRowInsert', array: 'additionalAssets', index: at, tuple, count: count(tuple) }]
    } else {
        const listed = (state.folder as { additional?: { order: string[] } } | undefined)?.additional?.order.includes('F')
        const result = listed ? moveManyToFolder(state.folder, [LETTERS[r(3)]], r(2) ? 'F' : null) : createFolder(state.folder, 'F')
        if (result.ok === true && result.ops.length > 0) ops = result.ops.map(({ kind: op, ...rest }) => ({ op, ...rest }) as unknown as Op)
    }
    return ops === null ? null : (side, when) => side.asset(id, when, clone(ops))
}

// One change outside History, or one asset file that is gone, the same on both sides.
function outsideChange(r: Random, sides: readonly Side[]): string {
    const what = r(12)
    const at = r(60)
    const d = r(3)
    const names = ['loreEdit', 'loreInsert', 'loreRemove', 'title', 'triggerEdit', 'triggerInsert', 'triggerRemove', 'assetEdit', 'assetInsert', 'assetRemove', 'description', 'goneFile']
    for (const side of sides) {
        const state = side.state
        const triggers = Array.isArray(state.trigger) ? state.trigger : null
        const changes: (() => void)[] = [
            () => { if (state.lore.length) state.lore[at % state.lore.length] = { ...state.lore[at % state.lore.length], content: LETTERS[d] } },
            () => { state.lore.splice(at % (state.lore.length + 1), 0, { ...loreRow(d), comment: LETTERS[d] }) },
            () => { if (state.lore.length) state.lore.splice(at % state.lore.length, 1) },
            () => { if (state.props.onboarding) state.props.onboarding = { ...state.props.onboarding, title: ['hello', 'A', 'hellX world text'][d] } },
            () => { if (triggers?.length) triggers[at % triggers.length] = triggerRow(LETTERS[d]) },
            () => { triggers?.splice(at % (triggers.length + 1), 0, triggerRow(LETTERS[d])) },
            () => { if (triggers?.length) triggers.splice(at % triggers.length, 1) },
            () => { if (state.assets.length) state.assets[at % state.assets.length] = [LETTERS[d], `assets/${d}`, 'p'] },
            () => { state.assets.splice(at % (state.assets.length + 1), 0, [LETTERS[d], `assets/${d}`, 'p']) },
            () => { if (state.assets.length) state.assets.splice(at % state.assets.length, 1) },
            () => { state.desc = 'elsewhere' },
            () => { side.gone.add(`assets/${d + 1}`) },
        ]
        changes[what]()
    }
    return names[what]
}

const completely = (plan: PlanResult): boolean => plan.ok === true && plan.skipped === 0 && !plan.already && !plan.dropStep && !plan.goneRows && !plan.fmNotRestored

// The stored ops of the step that just landed, planned strictly one after the other on the data before, give the data
// after.
function leadsFromBefore(graph: Graph, before: State, listed: ReadonlySet<string>, landed: Side): string | null {
    const replayed = new Side(graph, before)
    const ops = landed.done[landed.done.length - 1].ops
    const isObject = (op: Op): boolean => /^(obj|prop)/.test(op.op)
    const objectOps = ops.filter(isObject) as ObjFamilyOp[]
    if (objectOps.length > 0) {
        const planned = graph.objects.planObjStep(clone(objectOps), replayed.live(), listed, true)
        if (planned.ok === false) return 'object ops refused'
        replayed.write(planned.writes)
    }
    for (const op of ops.filter((candidate) => !isObject(candidate))) {
        const rows = replayed.state.assets
        if (op.op === 'assetRowSet' && rows[op.index]?.join() !== op.before.join()) return 'row set'
        if (op.op === 'assetRowRemove' && rows[op.index]?.join() !== op.tuple.join()) return 'row removal'
        if (op.op === 'set' && (op.before.had !== true || replayed.state.desc !== op.before.value)) return 'description'
        const writes = graph.model.assetStepWrites([op], replayed.live())
        if (!writes) return 'op refused'
        replayed.write(writes)
    }
    return stateOf(replayed) === stateOf(landed) ? null : 'another state'
}

interface Tally {
    failures: string[]
    opKinds: Set<string>
    landedReverts: number
    landedLines: number
    restoredItems: number
    twoRowRuns: number
    placeOnly: number
}
const tally = (): Tally => ({ failures: [], opKinds: new Set(), landedReverts: 0, landedLines: 0, restoredItems: 0, twoRowRuns: 0, placeOnly: 0 })

// Plays one action on both sides. A net-nothing revert or line is the one allowed difference: the keeping graph lands
// it without changing data, and is then taken back. Returns the two answers, or null after a failure.
function playBoth(net: Side, keeping: Side, what: string, action: Play, report: (message: string) => void): string | null {
    const before = stateOf(net)
    const saved = keeping.save()
    const x = action(net)
    const y = action(keeping)
    if (x === y) return x
    if (y === 'ok' && (x === 'unchanged' || x === 'none') && (what === 'revert' || what === 'line') && stateOf(keeping) === before) {
        const applied = keeping.linesApplied
        keeping.load(saved)
        if (what === 'line') for (const list of applied) keeping.journal.set(list, [])
        return x
    }
    report(`${what} answered ${x}, the keeping graph ${y}`)
    return null
}

interface Mixed {
    main: Tally
    unbounded: number
    endA: string[]
    endB: string[]
    record: string[]
    completeAfterEvent: number
}

function runMixed(net: Graph, keeping: Graph, seed: number, out: Mixed): void {
    const r = random(seed)
    const fail = (list: string[], message: string): void => {
        list.push(`seed ${seed}: ${message}`)
    }
    const a = new Side(net, startState(seed))
    const b = new Side(keeping, startState(seed))
    let user = 0
    const actions = 6 + (seed % 14)
    for (let k = 0; k < actions; k++) {
        const id = `s${k}`
        const at = k + 1
        const p = r(100)
        let what = ''
        let action: Play | null = null
        if (p < 50) {
            what = 'edit'
            const edit = randomEdit(r, a.state, id)
            if (edit) action = (side) => edit(side, at)
        } else if (p < 74 && a.done.length > 1) {
            what = 'revert'
            const to = a.done[r(a.done.length - 1)].id
            action = (side) => side.revert(id, at, to)
        } else if (p < 82) {
            what = 'line'
            action = (side) => side.line(id, at)
        } else if (p < 86) {
            // A new visit.
            a.journal = new Map()
            b.journal = new Map()
        } else if (p < 92) {
            what = 'undo'
            action = (side) => side.replay('undo', at)
        } else if (p < 95) {
            what = 'redo'
            action = (side) => side.replay('redo', at)
        } else if (a.model.record.deleted.length > 0) {
            what = 'restore of an item'
            const itemId = a.model.record.deleted[r(a.model.record.deleted.length)].id
            action = (side) => side.restoreItem(id, at, itemId)
        }
        if (!action) continue
        const count = a.done.length
        const report = (message: string): void => fail(out.main.failures, `action ${k}: ${message}`)
        const answer = playBoth(a, b, what, action, report)
        if (answer === null) return
        if (answer === 'ok') {
            if (what === 'revert') out.main.landedReverts++
            if (what === 'line') out.main.landedLines++
            if (what === 'restore of an item') out.main.restoredItems++
            if (what === 'edit' || what === 'restore of an item') user += a.done[a.done.length - 1].ops.length
            if (a.done.length > count) {
                const ops = a.done[a.done.length - 1].ops
                for (const op of ops) out.main.opKinds.add(op.op)
                const tagged = ops.filter((op) => 'deletedId' in op && op.deletedId !== undefined && op.deletedId !== null)
                if (tagged.length > 1) out.main.twoRowRuns++
            }
        }
        if (presence(a) !== presence(b) || stateOf(a) !== stateOf(b) || deletedIds(a) !== deletedIds(b)) return report(`${what}: data or Deleted ids differ`)
        if (deletedItems(a, false) !== deletedItems(b, false)) return report(`${what}: Deleted entries differ`)
        // Only the recorded place of an item listed again may differ; the history ends here.
        if (deletedItems(a, true) !== deletedItems(b, true)) {
            out.main.placeOnly++
            return
        }
        if (a.removedOnboarding() !== b.removedOnboarding()) return report(`${what}: removed onboarding items differ`)
        if (b.done.some((step) => step.ops.length > user)) out.unbounded++
        if (a.done.some((step) => step.ops.length === 0)) return report(`${what}: a step without ops`)
        if (a.done.some((step) => step.ops.length > user)) return report(`${what}: a step larger than the user's ${user} ops`)
    }
    if (a.done.length !== b.done.length) return
    const savedA = a.save()
    const savedB = b.save()

    // T5: the record this build wrote, through JSON, read and replayed by the keeping graph.
    const parsed = keeping.model.parseOwnerRecord(JSON.parse(JSON.stringify(a.model.record)), keyOf(a.state))
    if (parsed === null || parsed.done.length !== a.done.length || parsed.undone.length !== a.model.record.undone.length) {
        fail(out.record, 'the keeping graph does not read the record whole')
    } else {
        const reader = new Side(keeping, a.state)
        reader.model = keeping.model.createModelState(parsed)
        walk(a, reader, (message) => fail(out.record, message))
        a.load(savedA)
    }

    // End A: undo everything and redo everything.
    walk(a, b, (message) => fail(out.endA, message))
    a.load(savedA)
    b.load(savedB)

    // End B: one change outside History, then a revert, and Undo, Undo, Redo and a revert.
    const event = outsideChange(r, [a, b])
    const changedA = a.save()
    const changedB = b.save()
    if (a.done.length > 1 && revertAfterEvent(net, a, b, a.done[r(a.done.length - 1)].id, event, out, fail) === false) return
    a.load(changedA)
    b.load(changedB)
    for (const direction of ['undo', 'undo', 'redo'] as const) {
        const pre = stateOf(a)
        const complete = completely(b.replayPlan(direction))
        const x = a.replay(direction, 90)
        const y = b.replay(direction, 90)
        const same = stateOf(a) === stateOf(b) && deletedIds(a) === deletedIds(b)
        const at = `after ${event}, ${direction} answered ${x}, the keeping graph ${y}`
        if (complete) {
            out.completeAfterEvent++
            if (x !== 'ok' || y !== 'ok' || !same) return fail(out.endB, `${at}, which applies completely`)
        }
        if (x !== 'ok' && x !== 'already' && x !== 'drop' && stateOf(a) !== pre) return fail(out.endB, `${at}: a refusal wrote`)
        if (x !== y || !same) return
    }
    if (a.done.length > 1) revertAfterEvent(net, a, b, a.done[r(a.done.length - 1)].id, event, out, fail)
}

// Undoes all of `a` and `b` and redoes it again, comparing after every move.
function walk(a: Side, b: Side, fail: (message: string) => void): void {
    for (const direction of ['undo', 'redo'] as const) {
        for (let guard = 0; guard < 200; guard++) {
            const x = a.replay(direction, 80)
            const y = b.replay(direction, 80)
            if (x !== y) return fail(`${direction} answered ${x}, the keeping graph ${y}`)
            if (x !== 'ok' && x !== 'already' && x !== 'drop') break
            if (presence(a) !== presence(b) || stateOf(a) !== stateOf(b) || deletedIds(a) !== deletedIds(b) || deletedItems(a, false) !== deletedItems(b, false)) {
                return fail(`${direction}: data or Deleted items differ`)
            }
            // The recorded place of an item listed again: the walk ends here.
            if (deletedItems(a, true) !== deletedItems(b, true)) return
        }
    }
}

// One revert after the event. Returns false when the two sides no longer hold the same data.
function revertAfterEvent(net: Graph, a: Side, b: Side, to: string, event: string, out: Mixed, fail: (list: string[], message: string) => void): boolean {
    const pre = stateOf(a)
    const before = clone(a.state)
    const listed = a.listed()
    const complete = completely(b.revertPlan(to))
    const x = a.revert('RR', 99, to)
    const y = b.revert('RR', 99, to)
    const same = stateOf(a) === stateOf(b) && deletedIds(a) === deletedIds(b)
    const at = `after ${event}, a revert to ${to} answered ${x}, the keeping graph ${y}`
    if (complete) {
        out.completeAfterEvent++
        if (!same || (x !== 'ok' && x !== 'unchanged')) fail(out.endB, `${at}, which applies completely`)
    }
    if (x !== 'ok' && stateOf(a) !== pre) fail(out.endB, `${at}: a refusal wrote`)
    if (x === 'ok') {
        const wrong = leadsFromBefore(net, before, listed, a)
        if (wrong !== null) fail(out.endB, `${at}: the stored ops give ${wrong}`)
    }
    return same && x === y
}

interface Onboarding {
    failures: string[]
    nonEmpty: number
    restoredItems: number
    netNothing: number
}

type Question = { id: string; options: { label: string }[] }

function runOnboarding(net: Graph, keeping: Graph, seed: number, out: Onboarding): void {
    const r = random(seed + 100_000)
    const start: State = {
        ...startState(1),
        props: { onboarding: { title: 'a title', questions: [{ id: 'q', options: [{ label: 'a' }, { label: 'b' }] }, { id: 'r', options: [{ label: 'c' }] }] } },
    }
    const a = new Side(net, start)
    const b = new Side(keeping, start)
    const questionsStep = (side: Side, id: string, at: number, next: Question[]): string =>
        side.edit(id, at, [{ op: 'propField', prop: 'onboarding', key: 'questions', after: { had: true, value: next as unknown as JsonValue } }], { kind: 'prop', prop: 'onboarding', field: 'questions' })
    const actions = 6 + (seed % 12)
    for (let k = 0; k < actions; k++) {
        const id = `s${k}`
        const at = k + 1
        const p = r(100)
        let what = ''
        let action: Play | null = null
        if (p < 55) {
            what = 'edit'
            const questions = clone((a.state.props.onboarding?.questions ?? []) as unknown as Question[])
            const i = r(questions.length || 1)
            const kind = r(6)
            if (kind === 0) {
                const title = ['a title', 'b title', 'c'][r(3)]
                action = (side) => side.edit(id, at, [{ op: 'propField', prop: 'onboarding', key: 'title', after: { had: true, value: title } }], { kind: 'prop', prop: 'onboarding', field: 'title' })
            } else if (questions[i]) {
                const options = questions[i].options
                if (kind <= 2 && options.length > 0) options.splice(r(options.length), 1)
                else if (kind === 3) options.splice(r(options.length + 1), 0, { label: ['a', 'b', 'c', 'd'][r(4)] })
                else if (kind === 4) questions.splice(i, 1)
                else questions.splice(i + 1, 0, clone(questions[i]))
                action = (side) => questionsStep(side, id, at, clone(questions))
            }
        } else if (p < 72 && a.done.length > 1) {
            what = 'revert'
            const to = a.done[r(a.done.length - 1)].id
            action = (side) => side.revert(id, at, to)
        } else if (p < 80) {
            what = 'line'
            action = (side) => side.line(id, at)
        } else if (p < 84) {
            what = 'undo'
            action = (side) => side.replay('undo', at)
        } else if (p < 87) {
            what = 'redo'
            action = (side) => side.replay('redo', at)
        } else {
            const items = JSON.parse(a.removedOnboarding()) as { id: string }[]
            if (items.length > 0) {
                what = 'restore of an item'
                const itemId = items[r(items.length)].id
                action = (side) => side.restoreItem(id, at, itemId)
            }
        }
        if (!action) continue
        const report = (message: string): void => {
            out.failures.push(`seed ${seed}: action ${k}: ${message}`)
        }
        const undone = b.done.length
        const answer = playBoth(a, b, what, action, report)
        if (answer === null) return
        if ((what === 'revert' || what === 'line') && answer !== 'ok' && b.done.length === undone) out.netNothing++
        if (what === 'restore of an item' && answer === 'ok') out.restoredItems++
        if (stateOf(a) !== stateOf(b)) return report(`${what}: data differs`)
        const listed = a.removedOnboarding()
        if (listed !== b.removedOnboarding()) return report(`${what}: removed items differ, ${listed} and ${b.removedOnboarding()}`)
        if (listed !== '[]') out.nonEmpty++
    }
}

const RUNS = Number(process.env.RISU_NETOPS_RUNS ?? '300')
const ONBOARDING_RUNS = Math.max(400, RUNS)
const TIMEOUT = Math.max(60_000, RUNS * 100)

let net: Graph
let keeping: Graph

beforeAll(async () => {
    net = await loadGraph(false)
    keeping = await loadGraph(true)
}, TIMEOUT)

describe('T4 and T5: random histories, against a graph that keeps every op', () => {
    const mixed: Mixed = { main: tally(), unbounded: 0, endA: [], endB: [], record: [], completeAfterEvent: 0 }

    beforeAll(() => {
        for (let seed = 1; seed <= RUNS; seed++) {
            try {
                runMixed(net, keeping, seed, mixed)
            } catch (error) {
                mixed.main.failures.push(`seed ${seed}: threw ${String(error)}`)
            }
        }
    }, TIMEOUT)

    test('without an outside change: same answers, data, Deleted items and removed items; no step over the user\'s own ops', () => {
        expect(mixed.main.failures.slice(0, 10)).toEqual([])
        expect(mixed.main.placeOnly).toBeLessThanOrEqual(Math.ceil(RUNS / 100))
    })

    test('the histories reach every op kind, two-row runs, restored items, reverts and lines', () => {
        expect([...mixed.main.opKinds].sort()).toEqual(['assetFolderOrder', 'assetFolderSet', 'assetRowInsert', 'assetRowRemove', 'assetRowSet', 'objInsert', 'objListSet', 'objRemove', 'objSet', 'propField', 'propSet', 'set'])
        expect(mixed.main.twoRowRuns).toBeGreaterThan(0)
        expect(mixed.main.restoredItems).toBeGreaterThan(0)
        expect(mixed.main.landedReverts).toBeGreaterThanOrEqual(100)
        expect(mixed.main.landedLines).toBeGreaterThanOrEqual(100)
    })

    test('the graph that keeps every op does store steps larger than the user\'s own ops', () => {
        expect(mixed.unbounded).toBeGreaterThan(0)
    })

    test('Undo of everything and Redo of everything match after every move', () => {
        expect(mixed.endA.slice(0, 10)).toEqual([])
    })

    test('T5: a record of this build is read, undone and redone by the keeping graph with the same data', () => {
        expect(mixed.record.slice(0, 10)).toEqual([])
    })

    test('after an outside change or a gone file: the same where the keeping graph applies completely, and a refusal writes nothing', () => {
        expect(mixed.endB.slice(0, 10)).toEqual([])
        expect(mixed.completeAfterEvent).toBeGreaterThanOrEqual(100)
    })
})

describe('T4: onboarding histories', () => {
    test('give the same removed questions and options', () => {
        const out: Onboarding = { failures: [], nonEmpty: 0, restoredItems: 0, netNothing: 0 }
        for (let seed = 1; seed <= ONBOARDING_RUNS; seed++) {
            try {
                runOnboarding(net, keeping, seed, out)
            } catch (error) {
                out.failures.push(`seed ${seed}: threw ${String(error)}`)
            }
        }
        expect(out.failures.slice(0, 10)).toEqual([])
        expect(out.nonEmpty).toBeGreaterThanOrEqual(100)
        expect(out.restoredItems).toBeGreaterThan(0)
    }, TIMEOUT)
})

describe('T4: a row deleted and added back, and another row of the same list changed, then a revert past all three', () => {
    test('once the first row\'s file is gone, Undo of the revert keeps the row where the keeping graph loses it', () => {
        const outcome = [net, keeping].map((graph) => {
            const side = new Side(graph, startState(1))
            const [first, second] = side.state.assets
            expect(side.describe('s0', 1, 'd1')).toBe('ok')
            expect(side.asset('s1', 2, [{ op: 'assetRowRemove', array: 'additionalAssets', index: 0, tuple: [...first], count: 1 }])).toBe('ok')
            expect(side.asset('s2', 3, [{ op: 'assetRowInsert', array: 'additionalAssets', index: 0, tuple: [...first], count: 0 }])).toBe('ok')
            expect(side.asset('s3', 4, [{ op: 'assetRowSet', array: 'additionalAssets', index: 1, before: [...second], after: ['z', second[1], second[2]] }])).toBe('ok')
            expect(side.revert('s4', 5, 's0')).toBe('ok')
            side.gone.add(first[1])
            expect(side.replay('undo', 6)).toBe('ok')
            return side.state.assets.map((row) => row[0])
        })
        expect(outcome).toEqual([['a', 'z', 'c'], ['b', 'c']])
    })
})
