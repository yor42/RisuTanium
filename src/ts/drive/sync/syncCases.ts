import type { BaseRead, PendingSummary } from './baseRecord'
import type { RootBody } from './snapshotRoot'
import {
    keyOf, parseChoice, type BrokenSync, type KeyedCase, type OwnState, type StoreAnswer, type StoreChoice, type SyncAnswer, type SyncAsk, type SyncCase,
    type SyncChoice, type SyncCount, type SyncTarget, type SyncWarnings, type TipChoice, type TipRelation, type UnreadableSync,
} from './syncAsk'
import type { BaseTableState, BeginOver, PullItem, PushOver, RootStateName } from './syncNative'
import { tipsOf, type TipRoot } from './tips'

/**
 * The decisions of a sync run (#410 S5) as pure functions over the record and the roots of the view: tips and their
 * relations, the tables, the warnings, what an ask shows, the choice an answer records and the ids a new root supersedes.
 * Roots are always `view.kept`: this PC's own verify-failed ones are no root here.
 */

/** A root of the view; `body` is null unless it reads ok. */
export interface CaseRoot extends TipRoot {
    readonly body: Pick<RootBody, 'device' | 'createdAt'> | null
}

/** The links of this PC's base, as the record holds them. */
export interface BaseLinks {
    readonly snapId: string
    readonly lineage: readonly string[]
    readonly supersedes: readonly string[]
}

/** The pending pull; `lineage` and `supersedes` are empty until the pull reached its commit. */
export interface PullFacts {
    readonly snapId: string
    readonly phase: 'pending' | 'committing' | 'landed'
    readonly lineage: readonly string[]
    readonly supersedes: readonly string[]
}

/** How a tip stands to the base: `above` descends from it, `chose` superseded it, `older` is named by it. */
export type Relation = 'own' | 'above' | 'chose' | 'older' | 'unlinked'

const SUPERSEDES_LIMIT = 256
const ARRIVING_MS = 7 * 24 * 60 * 60 * 1000
const ARRIVING_RUNS = 2

export function relationOf(root: TipRoot, base: BaseLinks): Relation {
    if (root.snapId === base.snapId) {
        return 'own'
    }
    if (root.lineage.includes(base.snapId)) {
        return 'above'
    }
    if (root.supersedes.includes(base.snapId)) {
        return 'chose'
    }
    return base.lineage.includes(root.snapId) || base.supersedes.includes(root.snapId) ? 'older' : 'unlinked'
}

export function ownStateOf(kept: readonly TipRoot[], base: BaseLinks | null): OwnState {
    if (base === null) {
        return null
    }
    const root = kept.find(held => held.snapId === base.snapId)
    return root === undefined ? 'absent' : root.status === 'ok' ? 'ok' : 'damaged'
}

function currentTips<T extends CaseRoot>(kept: readonly T[]): T[] {
    const tips = new Set(tipsOf(kept).map(root => root.snapId))
    return kept.filter(root => tips.has(root.snapId))
}

const SHOWN_RELATION: Readonly<Record<Relation, TipRelation>> = {
    own: 'own', above: 'newer', chose: 'newer', older: 'older', unlinked: 'separate',
}

/** Every current tip, as an ask lists it. */
export function tipChoices(kept: readonly CaseRoot[], base: BaseLinks | null, broken: BrokenSync | null): TipChoice[] {
    return currentTips(kept).map(root => ({
        snapId: root.snapId,
        device: root.body?.device.label ?? '',
        createdAt: root.body?.createdAt ?? 0,
        relation: base === null ? 'separate' : SHOWN_RELATION[relationOf(root, base)],
        broken: broken !== null && broken.snapId === root.snapId ? broken.code : null,
    }))
}

/**
 * The damaged roots of the view. One whose file did not open is arriving until it was first seen 7 days ago or more and in
 * 2 runs or more. One that Rust opened (`state` `ok`) and whose body this page refuses is never arriving: its bytes are
 * whole, so waiting changes nothing.
 */
export function unreadableOf(
    roots: readonly {
        readonly snapId: string, readonly state: RootStateName, readonly sightings: number | null, readonly firstSeen: number | null
    }[], now: number,
): UnreadableSync[] {
    return roots.map(({ snapId, state, sightings, firstSeen }) => ({
        snapId, sightings, firstSeen,
        arriving: state !== 'ok' && (firstSeen === null || sightings === null || sightings < ARRIVING_RUNS || now - firstSeen < ARRIVING_MS),
    }))
}

// ---------------------------------------------------------------- restore, warnings

/**
 * Whether the store was replaced by a restore since the record accounted for it: with a recorded mark, the current mark
 * is another one; without, over a base, the fallback signal over the build.
 */
export function restoredSince(
    record: { readonly mark: string | null, readonly hasBase: boolean }, currentMark: string, signal: boolean,
): boolean {
    return record.mark !== null ? currentMark !== record.mark : record.hasBase && signal
}

/**
 * The warnings about this PC's data. A restore and a bad table count only when there is something to publish; then no row
 * publishes without an answer. `ownUnreadable` depends on the case and is added with the ask.
 */
export function warningsOf(facts: {
    readonly publishable: boolean
    readonly restored: SyncWarnings['restored']
    readonly tableBad: boolean
    readonly recordDamaged: boolean
}): Omit<SyncWarnings, 'ownUnreadable'> {
    return {
        restored: facts.publishable ? facts.restored : null,
        table: facts.publishable && facts.tableBad,
        recordDamaged: facts.recordDamaged,
    }
}

const OWN_UNREADABLE_CASES: ReadonlySet<SyncCase> = new Set<SyncCase>(['competing', 'restored-pull', 'neutral'])

/** Own root damaged and no tip descending from it, on the cases that do not say so by their name. */
function ownUnreadableOf(kind: KeyedCase, kept: readonly CaseRoot[], base: BaseLinks | null): boolean {
    return base !== null && OWN_UNREADABLE_CASES.has(kind) && ownStateOf(kept, base) === 'damaged'
        && !currentTips(kept).some(root => relationOf(root, base) === 'above')
}

// ---------------------------------------------------------------- choices

/**
 * Whether a recorded choice still settles the folder: every current tip is in its `supersedes`, is `kept`, or is in the
 * lineage of the root to be published (`lineage`); and `kept`, when there is one, reads ok.
 */
export function choiceValid(choice: SyncChoice, kept: readonly TipRoot[], lineage: readonly string[]): boolean {
    if (choice.kept !== null && !kept.some(root => root.snapId === choice.kept && root.status === 'ok')) {
        return false
    }
    const settled = new Set([...choice.supersedes, ...lineage])
    return tipsOf(kept).every(tip => tip.snapId === choice.kept || settled.has(tip.snapId))
}

export type ChoiceJudgement =
    | { readonly act: 'resume', readonly choice: SyncChoice }
    /** The pending stays as it is, and the warnings make the publish an ask. */
    | { readonly act: 'keep', readonly choice: SyncChoice, readonly restored: boolean, readonly table: boolean }
    | { readonly act: 'drop', readonly interrupted: boolean }

/** The push pending that holds a choice: finish it, keep it for its warning, or drop it. */
export function judgeChoice(facts: {
    readonly value: unknown
    readonly pendingMark: string | null
    readonly mark: string
    readonly base: BaseLinks | null
    readonly table: BaseTableState
    readonly kept: readonly TipRoot[]
}): ChoiceJudgement {
    const choice = parseChoice(facts.value)
    if (choice === null) {
        return { act: 'drop', interrupted: true }
    }
    // A pull's choice is never resumed here, and dropping it says nothing: that pull has replaced this PC's data.
    if (choice.kind === 'theirs') {
        return { act: 'drop', interrupted: false }
    }
    const { base } = facts
    const restored = facts.pendingMark !== facts.mark
    const table = base !== null && (facts.table === 'missing' || facts.table === 'damaged') && !choice.noted.includes('table')
    if (restored || table) {
        return { act: 'keep', choice, restored, table }
    }
    return choiceValid(choice, facts.kept, base === null ? [] : [base.snapId, ...base.lineage])
        ? { act: 'resume', choice }
        : { act: 'drop', interrupted: true }
}

/** A sync a new root replaces: its id and what it descends from and replaced. */
export interface Loser {
    readonly snapId: string
    readonly lineage: readonly string[]
    readonly supersedes: readonly string[]
}

/**
 * The ids a new root supersedes for its losers: per loser its id, then its lineage newest first, then what it superseded,
 * one id from each loser in turn, never an id of `ownIds` (the new root's lineage and its own id), at most 256.
 */
export function supersedingSet(losers: readonly Loser[], ownIds: readonly string[]): string[] {
    const own = new Set(ownIds)
    const lists = losers.map(loser => [loser.snapId, ...loser.lineage, ...loser.supersedes].filter(id => !own.has(id)))
    const at = lists.map(() => 0)
    const taken = new Set<string>()
    let more = true
    while (more && taken.size < SUPERSEDES_LIMIT) {
        more = false
        for (let i = 0; i < lists.length && taken.size < SUPERSEDES_LIMIT; i++) {
            const list = lists[i]
            while (at[i] < list.length && taken.has(list[at[i]])) {
                at[i]++
            }
            if (at[i] < list.length) {
                taken.add(list[at[i]++])
                more = true
            }
        }
    }
    return [...taken]
}

/** The `supersedes` of a new root: this PC's verify-failed ids (all required), then the losers', then the parent's. */
export function rootSupersedes(
    verifyFailed: readonly string[], superseding: readonly string[], inherited: readonly string[],
): string[] {
    return [...new Set([...verifyFailed, ...superseding, ...inherited])].slice(0, SUPERSEDES_LIMIT)
}

export interface ChoiceFacts {
    readonly case: SyncCase
    readonly base: BaseLinks | null
    readonly kept: readonly CaseRoot[]
    /** The pending pull, when one is pending. */
    readonly pull: PullFacts | null
    /** The choice the pending holds, pull or push. */
    readonly recorded: SyncChoice | null
    readonly warnings: Pick<SyncWarnings, 'restored' | 'table'>
    newSnapId(): string
}

export interface RecordedChoice {
    readonly choice: SyncChoice
    /** The ids of the syncs the choice replaces, before their lineages are added. */
    readonly losers: readonly string[]
}

/** A sync known by id alone, such as an id of a choice that is replaced. */
const bare = (snapId: string): Loser => ({ snapId, lineage: [], supersedes: [] })

function uniqueLosers(losers: readonly Loser[]): Loser[] {
    const byId = new Map<string, Loser>()
    for (const loser of losers) {
        if (!byId.has(loser.snapId)) {
            byId.set(loser.snapId, loser)
        }
    }
    return [...byId.values()]
}

function theirs(facts: ChoiceFacts, snapId: string): RecordedChoice | null {
    const { base, pull } = facts
    const tips = currentTips(facts.kept)
    const picked = tips.find(tip => tip.snapId === snapId)
    if (picked === undefined) {
        return null
    }
    const names = (id: string): boolean => picked.lineage.includes(id) || picked.supersedes.includes(id)
    const baseLoses = base !== null && base.snapId !== snapId && !names(base.snapId)
    const targetLoses = pull !== null && pull.snapId !== snapId && !names(pull.snapId)
    const choice: SyncChoice = {
        kind: 'theirs', kept: snapId, snapId: null, supersedes: [], tipsAtChoice: tips.map(tip => tip.snapId), noted: [],
    }
    // A superseding root is needed only when something would otherwise stay, or come back, as a second tip.
    if (tips.length < 2 && !(baseLoses && ownStateOf(facts.kept, base) === 'damaged') && !targetLoses) {
        return { choice, losers: [] }
    }
    const losers = uniqueLosers([
        ...tips.filter(tip => tip.snapId !== snapId),
        ...(baseLoses ? [base] : []),
        ...(targetLoses ? [pull] : []),
        ...(pull !== null && facts.recorded !== null ? facts.recorded.supersedes.filter(held => held !== snapId).map(bare) : []),
    ])
    const next = facts.newSnapId()
    choice.snapId = next
    choice.supersedes = supersedingSet(losers, [snapId, ...picked.lineage, next])
    return { choice, losers: losers.map(loser => loser.snapId) }
}

function mine(facts: ChoiceFacts): RecordedChoice {
    const { base, pull, recorded, warnings } = facts
    const tips = currentTips(facts.kept)
    const losers = uniqueLosers([
        ...tips.filter(tip => tip.snapId !== base?.snapId),
        ...(pull === null ? [] : [pull]),
        ...(recorded === null ? [] : recorded.supersedes.map(bare)),
    ])
    const snapId = facts.newSnapId()
    const choice: SyncChoice = {
        kind: 'mine',
        kept: base !== null && ownStateOf(facts.kept, base) === 'ok' ? base.snapId : null,
        snapId,
        supersedes: supersedingSet(losers, base === null ? [snapId] : [base.snapId, ...base.lineage, snapId]),
        tipsAtChoice: tips.map(tip => tip.snapId),
        noted: [...(warnings.restored === null ? [] : ['restored' as const]), ...(warnings.table ? ['table' as const] : [])],
    }
    return { choice, losers: losers.map(loser => loser.snapId) }
}

/**
 * The choice an answer records: the only place a choice, its losers and the ids it supersedes are built. Null for an
 * answer that records none. `finish` completes the recorded pull and supersedes nothing of its own; `use` on `mixed`
 * writes items only, so the recorded choice stands.
 */
export function choiceFor(facts: ChoiceFacts, answer: SyncAnswer): RecordedChoice | null {
    switch (answer.act) {
        case 'mine':
            return mine(facts)
        case 'use':
            if (facts.case === 'mixed') {
                return facts.recorded === null ? null : { choice: facts.recorded, losers: facts.recorded.supersedes }
            }
            return theirs(facts, answer.snapId)
        case 'finish':
            if (facts.pull === null) {
                return null
            }
            return facts.recorded !== null
                ? { choice: facts.recorded, losers: facts.recorded.supersedes }
                : {
                    choice: {
                        kind: 'theirs', kept: facts.pull.snapId, snapId: null, supersedes: [],
                        tipsAtChoice: currentTips(facts.kept).map(tip => tip.snapId), noted: [],
                    },
                    losers: [],
                }
        case 'stores':
            return null
    }
}

// ---------------------------------------------------------------- Table T

export interface TableFacts {
    readonly base: BaseLinks | null
    readonly kept: readonly CaseRoot[]
    /** This PC differs from its base in more than what opening does, or a held store changed since; false without a base. */
    readonly dirty: boolean
    readonly changedStores: boolean
    /** A push without a choice is still pending. */
    readonly plainPush: boolean
    readonly warnings: Pick<SyncWarnings, 'restored' | 'table'>
    /** The sync whose pull broke in this run. */
    readonly broken: string | null
}

export type TableOutcome =
    | { readonly act: 'first-push' }
    /** Own-tip repair, and nothing is published. */
    | { readonly act: 'unchanged' }
    | { readonly act: 'push' }
    | { readonly act: 'pull', readonly snapId: string, readonly repair: boolean, readonly notice: null | 'superseded' | 'unlinked' }
    | { readonly act: 'ask', readonly case: KeyedCase }
    /** A state the roots cannot be in. */
    | { readonly act: 'internal' }

const ask = (kind: KeyedCase): TableOutcome => ({ act: 'ask', case: kind })

export function tableT(facts: TableFacts): TableOutcome {
    const { base, kept, dirty, warnings } = facts
    const warned = warnings.restored !== null || warnings.table
    const tips = currentTips(kept)
    if (base === null) {
        if (kept.length > 0) {
            return ask('join')
        }
        return warned ? ask('publish') : facts.changedStores ? ask('held-store') : { act: 'first-push' }
    }
    if (tips.length === 0) {
        return ask('own-unreadable')
    }
    const own = ownStateOf(kept, base)
    if (tips.length === 1) {
        const tip = tips[0]
        const relation = relationOf(tip, base)
        const pull = (notice: 'superseded' | 'unlinked' | null): TableOutcome =>
            tip.snapId === facts.broken ? ask('broken-sync') : { act: 'pull', snapId: tip.snapId, repair: own === 'ok', notice }
        switch (relation) {
            case 'own':
                if (!dirty && !facts.plainPush) {
                    return { act: 'unchanged' }
                }
                return warned ? ask('publish') : facts.changedStores ? ask('held-store') : { act: 'push' }
            case 'above':
                return dirty ? ask('diverged') : pull(null)
            case 'chose':
                return dirty ? ask('superseded') : pull('superseded')
            // A tip in this PC's past cannot name a root made after it, so a readable own root beside it cannot occur.
            case 'older':
                return own === 'absent' ? ask('rollback') : own === 'damaged' ? ask('own-unreadable') : { act: 'internal' }
            // A readable own root can stand beside this tip: the root that names it need not be the tip, once the tip's
            // capped lineage or supersedes no longer names it.
            case 'unlinked':
                return own === 'damaged' ? ask('competing') : dirty ? ask('unlinked') : pull('unlinked')
        }
    }
    if (tips.every(tip => relationOf(tip, base) === 'older')) {
        if (own !== 'ok') {
            return ask(own === 'damaged' ? 'own-unreadable' : 'rolled-back')
        }
    }
    return ask('competing')
}

// ---------------------------------------------------------------- over

/** Which pending a begin replaces. Null: the begin must not be made. */
export function overOf(read: BaseRead, begin: 'push-plain' | 'push-choice'): { readonly over?: PushOver } | null
export function overOf(read: BaseRead, begin: 'pull'): { readonly over?: BeginOver } | null
export function overOf(read: BaseRead, begin: 'push-plain' | 'push-choice' | 'pull'): { readonly over?: BeginOver } | null {
    if (read.kind === 'damaged') {
        return begin === 'push-plain' ? null : { over: 'damaged' }
    }
    const pending = read.kind === 'ok' ? read.record.pending : null
    if (pending === null || (pending.kind !== 'push' && pending.kind !== 'pull')) {
        return {}
    }
    if (pending.kind === 'push') {
        if (begin === 'pull') {
            return pending.snapId === null ? null : { over: { kind: 'push', snapId: pending.snapId } }
        }
        return begin === 'push-plain' && pending.choice !== null ? null : {}
    }
    if (begin === 'push-plain' || pending.snapId === null) {
        return null
    }
    return { over: { kind: 'pull', snapId: pending.snapId, phase: phaseOf(pending) } }
}

export function phaseOf(pending: Pick<PendingSummary, 'committing' | 'landed'>): PullFacts['phase'] {
    return pending.landed ? 'landed' : pending.committing ? 'committing' : 'pending'
}

// ---------------------------------------------------------------- the ask

export interface AskFacts {
    readonly case: KeyedCase
    readonly base: BaseLinks | null
    readonly kept: readonly CaseRoot[]
    /** The pending pull as it stands when the ask is returned. */
    readonly pull: PullFacts | null
    readonly recorded: SyncChoice | null
    readonly broken: BrokenSync | null
    readonly mark: string
    readonly warnings: Omit<SyncWarnings, 'ownUnreadable'>
    readonly stores: readonly StoreChoice[]
    readonly interrupted: boolean
    readonly dirty: boolean
    readonly items: readonly PullItem[]
    readonly unreadable: readonly UnreadableSync[]
    readonly state: string | null
    readonly held: Readonly<Record<string, string>>
}

const TARGET_CASES: ReadonlySet<SyncCase> = new Set<SyncCase>(['restored-pull', 'neutral', 'mixed', 'worn'])
const PICK_ANY: ReadonlySet<SyncCase> = new Set<SyncCase>(['join', 'diverged', 'superseded', 'unlinked', 'rolled-back', 'competing'])

function targetOf(facts: AskFacts, tips: readonly TipChoice[]): SyncTarget | null {
    const { pull, recorded } = facts
    if (!TARGET_CASES.has(facts.case) || pull === null) {
        return null
    }
    const root = facts.kept.find(held => held.snapId === pull.snapId && held.status === 'ok')
    return {
        snapId: pull.snapId,
        device: root?.body?.device.label ?? null,
        createdAt: root?.body?.createdAt ?? null,
        settles: recorded === null ? [] : tips.filter(tip => recorded.supersedes.includes(tip.snapId)).map(tip => tip.snapId),
    }
}

function optionsOf(kind: KeyedCase, tips: readonly TipChoice[], target: SyncTarget | null, broken: BrokenSync | null): SyncAsk['options'] {
    if (PICK_ANY.has(kind)) {
        return { use: tips, finish: null, mine: true }
    }
    if (kind === 'held-store') {
        return { use: [], finish: null, mine: false }
    }
    if (target !== null && (kind === 'restored-pull' || kind === 'neutral')) {
        // Finishing is offered only while the interrupted sync can still come in; otherwise another one is.
        const finish = target.device !== null && broken?.snapId !== target.snapId ? target.snapId : null
        return { use: finish === null ? tips.filter(tip => tip.snapId !== target.snapId) : [], finish, mine: true }
    }
    if (target !== null && kind === 'mixed') {
        return { use: tips.filter(tip => tip.snapId === target.snapId), finish: null, mine: true }
    }
    return { use: [], finish: null, mine: true }
}

/** The ask a run returns, from facts read after its last write. */
export function askOf(facts: AskFacts): SyncAsk {
    const { base, kept, broken } = facts
    const tips = tipChoices(kept, base, broken)
    const target = targetOf(facts, tips)
    const warnings: SyncWarnings = { ...facts.warnings, ownUnreadable: ownUnreadableOf(facts.case, kept, base) }
    return {
        case: facts.case,
        options: optionsOf(facts.case, tips, target, broken),
        tips,
        own: ownStateOf(kept, base),
        target,
        ...(facts.case === 'mixed' && target !== null ? { namedUse: target.snapId } : {}),
        warnings,
        interrupted: facts.interrupted,
        dirty: facts.dirty,
        items: facts.items,
        stores: facts.stores,
        broken,
        unreadable: facts.unreadable,
        diff: null,
        counts: null,
        fingerprint: {
            key: keyOf({
                case: facts.case, base: base?.snapId ?? null, tips: tips.map(tip => tip.snapId),
                pull: facts.pull, mark: facts.mark, warnings, stores: facts.stores,
            }),
            state: facts.state,
            held: facts.held,
        },
    }
}

/**
 * The second question of a Publish from a PC with nothing in it. It carries the fingerprint of the ask it follows, so the
 * answer is matched against what that ask showed.
 */
export function emptyPublishAsk(followed: SyncAsk, counts: readonly SyncCount[]): SyncAsk {
    return { ...followed, case: 'empty-publish', options: { use: [], finish: null, mine: true }, counts }
}

function sameRecord(a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>): boolean {
    const keys = Object.keys(a)
    return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && a[key] === b[key])
}

/**
 * Whether an answer acts on the ask this run arrived at: the same facts, the same state when it discards this PC's data,
 * and an act that is possible here. Otherwise the run returns its own ask.
 */
export function answerStands(answer: SyncAnswer, asked: SyncAsk): boolean {
    const { fingerprint } = asked
    if (answer.fingerprint.key !== fingerprint.key) {
        return false
    }
    const decided: StoreAnswer = answer.act === 'mine' || answer.act === 'stores' ? answer.stores ?? {} : {}
    // What discards this PC's data was chosen over a list for one state of it; a Mine includes later edits.
    const discards = answer.act === 'use' || answer.act === 'finish' || Object.values(decided).includes('synced')
    if (discards && (answer.fingerprint.state !== fingerprint.state || !sameRecord(answer.fingerprint.held, fingerprint.held))) {
        return false
    }
    if (!Object.entries(decided).every(
        ([id, decision]) => asked.stores.some(store => store.id === id && (decision === 'mine' || store.synced)),
    )) {
        return false
    }
    switch (answer.act) {
        case 'mine':
            return asked.options.mine
        case 'stores':
            return asked.case === 'held-store'
        case 'finish':
            return asked.options.finish !== null
        case 'use':
            // On an unfinished pull, a sync other than the interrupted one may be picked whatever this run's ask offers: the
            // run cannot see that finishing had failed in the one before.
            if (asked.case === 'restored-pull' || asked.case === 'neutral') {
                return answer.snapId !== asked.target?.snapId && asked.tips.some(tip => tip.snapId === answer.snapId)
            }
            if (asked.case === 'mixed') {
                return answer.snapId === asked.target?.snapId
            }
            return asked.options.use.some(tip => tip.snapId === answer.snapId)
    }
}
