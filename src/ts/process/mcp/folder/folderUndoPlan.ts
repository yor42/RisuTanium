/**
 * The pure side of the folder undo journal (#1269): the index codec, entry ids, liveness, the scope of an undo, the classifier,
 * the action planner and the cap, trim and sweep selectors. Nothing here reads a store, calls the folder backend or keeps
 * state, so the exhaustive check can drive it synchronously. The I/O side is `folderUndo.ts`.
 *
 * A file state is `'absent'` or the 64-hex SHA-256 of its content; an entry's effects, observed states and targets are all
 * written in that one vocabulary.
 */

import type { GrantSubject } from './folderGrants'

/** The most bytes of a file the journal keeps as an undo copy. */
export const FOLDER_UNDO_BLOB_MAX = 5 * 1024 * 1024
/**
 * `entries` and `bytes` bound the whole journal, or each workspace of a shared journal, as `roomTaken` counts them; all copies
 * together stay within twice `bytes`. `days` bounds each entry.
 */
export type FolderUndoLimits = { entries: number, bytes: number, days: number }

/** The fixed limits, which are also the defaults of a Node server. `sweepMs`, the age an orphan copy must reach, is not a limit. */
export const FOLDER_UNDO_CAPS = { entries: 50, bytes: 50 * 1024 * 1024, days: 30, sweepMs: 3_600_000 }
export const FOLDER_UNDO_DIR = 'consent/folder-undo/'
export const FOLDER_UNDO_INDEX_KEY = `${FOLDER_UNDO_DIR}index.json`
export const FOLDER_UNDO_BLOB_PREFIX = `${FOLDER_UNDO_DIR}p-`

const DAY_MS = 24 * 60 * 60 * 1000

// ---- index v1 and v2 ----

export type FolderUndoOp = 'create' | 'replace' | 'delete' | 'move' | 'mark'

/** The grant subject that owns an entry (v2). A workspace entry has no owner and names its workspace in `ws`. */
export type FolderUndoOwner = { kind: 'grant', sub: GrantSubject }

type FolderUndoEntryBase = {
    id: string
    at: number
    state: 'pending' | 'done'
    run: string | null
    conv: string | null
    rootKey: string
    op: FolderUndoOp
    rel: string
    /** A move's destination; present exactly for a move. */
    to?: string
    /** The undo copy of the file `rel` held before; `null` when none was kept. */
    preKey: string | null
    preHash: string
    postHash: string
    /** Permission bits of the file `rel` held before, from `folder_hash`; `null` when unknown. */
    mode: number | null
    /** The temp name this entry's own `folder_write` uses; `null` for an op that is not a write. */
    tmp: string | null
    /** Bytes of the undo copy; 0 without one. */
    size: number
    /** The ids of the steps whose live effect on `rel` this entry reverses. */
    undoOf?: string[]
}

/** A workspace entry names its workspace; a grant entry has no workspace and an owner. The compiler enforces `ws === null` iff `owner`. */
export type FolderUndoEntry = FolderUndoEntryBase & ({ ws: string, owner?: undefined } | { ws: null, owner: FolderUndoOwner })

export type FolderUndoIndex = { v: 1 | 2, entries: FolderUndoEntry[] }

export type DecodedIndex =
    | { kind: 'ok', index: FolderUndoIndex }
    | { kind: 'unreadable' }
    | { kind: 'newer' }

const OPS: readonly string[] = ['create', 'replace', 'delete', 'move', 'mark']
const ENTRY_KEYS: readonly string[] = ['id', 'at', 'state', 'run', 'conv', 'ws', 'rootKey', 'op', 'rel', 'to', 'preKey', 'preHash', 'postHash', 'mode', 'tmp', 'size', 'undoOf']

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringOrNull(value: unknown): value is string | null {
    return value === null || typeof value === 'string'
}

/** Exactly `{kind:'grant', sub:{kind:'assistant'|'utility-task', id: non-empty}}`; anything else is not an owner. */
function ownerOf(raw: unknown): FolderUndoOwner | null {
    if (!isRecord(raw) || Object.keys(raw).length !== 2 || raw.kind !== 'grant' || !isRecord(raw.sub)) {
        return null
    }
    const { sub } = raw
    if (Object.keys(sub).length !== 2 || (sub.kind !== 'assistant' && sub.kind !== 'utility-task') || typeof sub.id !== 'string' || sub.id === '') {
        return null
    }
    return { kind: 'grant', sub: { kind: sub.kind, id: sub.id } }
}

/** `version` 1 knows no owner: a v1 entry with an `owner` key or a null `ws` is unreadable. */
function entryOf(raw: unknown, version: 1 | 2): FolderUndoEntry | null {
    if (!isRecord(raw) || Object.keys(raw).some((key) => !ENTRY_KEYS.includes(key) && !(version === 2 && key === 'owner'))) {
        return null
    }
    const { id, at, state, run, conv, ws, rootKey, op, rel, to, preKey, preHash, postHash, mode, tmp, size, undoOf, owner } = raw
    if (typeof id !== 'string' || id === '' || typeof at !== 'number' || !Number.isFinite(at)) {
        return null
    }
    if (state !== 'pending' && state !== 'done') {
        return null
    }
    if (!stringOrNull(run) || !stringOrNull(conv) || typeof rootKey !== 'string') {
        return null
    }
    const grantOwner = owner === undefined ? null : ownerOf(owner)
    if (owner === undefined ? typeof ws !== 'string' : grantOwner === null || ws !== null) {
        return null
    }
    if (typeof op !== 'string' || !OPS.includes(op) || typeof rel !== 'string') {
        return null
    }
    if ((op === 'move') !== (to !== undefined) || (to !== undefined && typeof to !== 'string')) {
        return null
    }
    if (!stringOrNull(preKey) || typeof preHash !== 'string' || typeof postHash !== 'string' || !stringOrNull(tmp)) {
        return null
    }
    if (mode !== null && (typeof mode !== 'number' || !Number.isInteger(mode) || mode < 0)) {
        return null
    }
    if (typeof size !== 'number' || !Number.isFinite(size) || size < 0) {
        return null
    }
    if (undoOf !== undefined && !(Array.isArray(undoOf) && undoOf.every((item) => typeof item === 'string'))) {
        return null
    }
    const entry: FolderUndoEntry = grantOwner === null
        ? { id, at, state, run, conv, ws: ws as string, rootKey, op: op as FolderUndoOp, rel, preKey, preHash, postHash, mode: mode as number | null, tmp, size }
        : { id, at, state, run, conv, ws: null, owner: grantOwner, rootKey, op: op as FolderUndoOp, rel, preKey, preHash, postHash, mode: mode as number | null, tmp, size }
    if (to !== undefined) {
        entry.to = to as string
    }
    if (undoOf !== undefined) {
        entry.undoOf = undoOf as string[]
    }
    return entry
}

/**
 * Strict by design (MC-350): the whole index is `unreadable` when the top object or any entry fails the shape of its version,
 * so a later rewrite never drops data this build cannot read. A `v` above 2 is `newer`: a later field addition bumps `v`.
 * v2 adds only the entry `owner` (a grant-owned entry has `ws: null`); a v2 file without one decodes like v1.
 */
export function decodeIndex(bytes: Uint8Array): DecodedIndex {
    let data: unknown
    try {
        data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
        return { kind: 'unreadable' }
    }
    if (!isRecord(data) || typeof data.v !== 'number' || !Number.isInteger(data.v)) {
        return { kind: 'unreadable' }
    }
    if (data.v > 2) {
        return { kind: 'newer' }
    }
    if ((data.v !== 1 && data.v !== 2) || !Array.isArray(data.entries) || Object.keys(data).length !== 2) {
        return { kind: 'unreadable' }
    }
    const version: 1 | 2 = data.v
    const entries: FolderUndoEntry[] = []
    const seen = new Set<string>()
    for (const raw of data.entries) {
        const entry = entryOf(raw, version)
        if (entry === null || seen.has(entry.id)) {
            return { kind: 'unreadable' }
        }
        seen.add(entry.id)
        entries.push(entry)
    }
    return { kind: 'ok', index: { v: version, entries } }
}

/**
 * The version is chosen from the entries: v2 exactly when one is grant-owned, else v1, so a journal of workspace entries only
 * stays readable by an older build (MC-13510). A v1 entry and a v2 workspace entry have the same keys, so the downgrade is lossless.
 */
export function encodeIndex(entries: readonly FolderUndoEntry[]): Uint8Array {
    return new TextEncoder().encode(JSON.stringify({ v: entries.some((entry) => entry.owner !== undefined) ? 2 : 1, entries }))
}

/** Whether `entry` belongs to `owner`: a string is a workspace id (never a grant entry), a grant owner matches its subject. */
export function ownsEntry(entry: FolderUndoEntry, owner: string | FolderUndoOwner): boolean {
    if (typeof owner === 'string') {
        return entry.owner === undefined && entry.ws === owner
    }
    return entry.owner !== undefined && entry.owner.sub.kind === owner.sub.kind && entry.owner.sub.id === owner.sub.id
}

// ---- ids ----

/**
 * `<creation ms base36>-<hex>`: sortable by creation time, and the time reads back for the sweep. A change of a reply that had
 * an earlier change land adds that change's hex as a third part, the previous link (`olderGoneRuns`); `after` is that id.
 * Everything else compares ids as whole strings, so a longer id needs no other handling.
 */
export function newEntryId(now: number, hex: string, after: string | null = null): string {
    const id = `${Math.max(0, Math.floor(now)).toString(36)}-${hex}`
    return after === null ? id : `${id}-${linkOf(after)}`
}

/** The creation time an id carries, or `null` when it does not parse. */
export function idTime(id: string): number | null {
    const head = id.split('-')[0]
    if (!/^[0-9a-z]+$/.test(head)) {
        return null
    }
    const time = parseInt(head, 36)
    return Number.isFinite(time) ? time : null
}

/** The key of an entry's undo copy. */
export function blobKeyOf(id: string): string {
    return `${FOLDER_UNDO_BLOB_PREFIX}${id}`
}

// ---- effects and liveness ----

/** One path's change by one step: the state it held before and after. */
export type UndoEffect = {
    id: string
    path: string
    before: string
    after: string
    /** The undo copy that restores `before`; `null` when `before` is absent or no copy was kept. */
    blobKey: string | null
    mode: number | null
}

export function effectsOf(entry: FolderUndoEntry): UndoEffect[] {
    switch (entry.op) {
        case 'create':
            return [{ id: entry.id, path: entry.rel, before: 'absent', after: entry.postHash, blobKey: null, mode: entry.mode }]
        case 'replace':
            return [{ id: entry.id, path: entry.rel, before: entry.preHash, after: entry.postHash, blobKey: entry.preKey, mode: entry.mode }]
        case 'delete':
            return [{ id: entry.id, path: entry.rel, before: entry.preHash, after: 'absent', blobKey: entry.preKey, mode: entry.mode }]
        case 'move':
            return [
                { id: entry.id, path: entry.rel, before: entry.preHash, after: 'absent', blobKey: entry.preKey, mode: entry.mode },
                { id: entry.id, path: entry.to ?? '', before: 'absent', after: entry.postHash, blobKey: null, mode: null },
            ]
        default:
            return []
    }
}

/**
 * The live effects of every entry, by entry id; an entry with none is absent from the map. An effect of entry E on path p is
 * live unless a live entry U with `U.rel = p` lists E's id in `undoOf`. Newest to oldest, so an undo entry that a later live
 * entry reverses stops reversing, and a pending undo entry reverses like a done one. A mark has no effect and is never
 * reversed, so it always reverses.
 */
export function liveEffects(entries: readonly FolderUndoEntry[]): Map<string, UndoEffect[]> {
    const reversed = new Set<string>()
    const live = new Map<string, UndoEffect[]>()
    for (let index = entries.length - 1; index >= 0; index--) {
        const entry = entries[index]
        const effects = effectsOf(entry).filter((effect) => !reversed.has(`${effect.path}\u0000${effect.id}`))
        if (effects.length > 0) {
            live.set(entry.id, effects)
        }
        const reverses = entry.undoOf !== undefined && (entry.op === 'mark' || effects.length > 0)
        if (reverses) {
            for (const id of entry.undoOf ?? []) {
                reversed.add(`${entry.rel}\u0000${id}`)
            }
        }
    }
    return live
}

/** The steps of an undo, newest first, each with only the effects the undo covers. */
export type PlanStep = { id: string, effects: UndoEffect[] }
/** A step listed in an action's `undoOf` though it is not executed: a newer live step of the same run the action overwrites. */
export type UndoExtra = { path: string, id: string }
export type UndoScope = { steps: PlanStep[], extras: UndoExtra[] }

/** "Undo this reply": the run's done entries of this owner (a workspace id or a grant subject) and folder that still have a live effect, limited to those effects. */
export function replyScope(entries: readonly FolderUndoEntry[], owner: string | FolderUndoOwner, rootKey: string, run: string): UndoScope {
    const live = liveEffects(entries)
    const steps: PlanStep[] = []
    for (let index = entries.length - 1; index >= 0; index--) {
        const entry = entries[index]
        const effects = live.get(entry.id)
        if (entry.state === 'done' && entry.op !== 'mark' && ownsEntry(entry, owner) && entry.rootKey === rootKey && entry.run === run && effects) {
            steps.push({ id: entry.id, effects })
        }
    }
    return { steps, extras: [] }
}

/**
 * One step's live effects. Its undo also overwrites the content of newer live steps of the same run, folder and path, so
 * their ids are the extras its actions list in `undoOf`.
 */
export function stepScope(entries: readonly FolderUndoEntry[], id: string): UndoScope {
    const live = liveEffects(entries)
    const at = entries.findIndex((entry) => entry.id === id)
    const effects = live.get(id)
    if (at < 0 || !effects) {
        return { steps: [], extras: [] }
    }
    const entry = entries[at]
    const extras: UndoExtra[] = []
    if (entry.run !== null) {
        for (const effect of effects) {
            for (let index = at + 1; index < entries.length; index++) {
                const newer = entries[index]
                if (newer.state === 'done' && newer.op !== 'mark' && newer.run === entry.run && newer.rootKey === entry.rootKey && live.get(newer.id)?.some((item) => item.path === effect.path)) {
                    extras.push({ path: effect.path, id: newer.id })
                }
            }
        }
    }
    return { steps: [{ id, effects }], extras }
}

// ---- classification ----

export type Observed =
    | { kind: 'file', hash: string, size: number, mode: number | null }
    | { kind: 'absent' }
    | { kind: 'blocked' }

export type ObservedMap = ReadonlyMap<string, Observed>
export type UndoDecision = 'all' | 'restore-anyway' | 'skip'
export type StepStatus = 'ok' | 'conflict' | 'blocked' | 'unrestorable' | 'too-large' | 'chained'

export type ClassifiedStep = {
    step: PlanStep
    status: StepStatus
    /** Whether the step's effects are carried out under the decision. */
    executes: boolean
    /** The paths that make a step other than `ok` what it is; every path of a chained step. */
    problems: string[]
    /** A path of the step was changed after it, also when the step can't be restored. A blocked path does not count: its state is not known. */
    changed: boolean
}

function stateOf(observed: Observed | undefined): string {
    if (observed === undefined || observed.kind === 'blocked') {
        return 'blocked'
    }
    return observed.kind === 'absent' ? 'absent' : observed.hash
}

/** The states no choice carries out: the step's change to a path can't be restored. */
function cantRestore(status: StepStatus): status is 'blocked' | 'unrestorable' | 'too-large' {
    return status === 'blocked' || status === 'unrestorable' || status === 'too-large'
}

const pathsOf = (step: PlanStep): string[] => step.effects.map((effect) => effect.path)

/**
 * One key for every spelling a disk may hold as one file: any letter case, composed or decomposed accents. Lower case alone
 * keeps letters with two lower-case forms apart. On a disk where the spellings are different files, they still share the key.
 */
const nameKey = (path: string): string => path.normalize('NFC').toLowerCase().toUpperCase()

const nameKeysOf = (step: PlanStep): string[] => pathsOf(step).map(nameKey)

/**
 * Each step as if every newer step were carried out. Newest to oldest, for each path of a step the expected state is the
 * `before` of the newer step on that path if there is one, else the observed state. A step is `ok` when every path matches its
 * `after`. A blocked path (never treated as absent), a missing undo copy for a `before` file, and an overwritten observed file
 * over the copy limit make a step `blocked`, `unrestorable` or `too-large`.
 */
function judgeSteps(steps: readonly PlanStep[], observed: ObservedMap, blobOk: (key: string) => boolean): ClassifiedStep[] {
    const expected = new Map<string, string>()
    const out: ClassifiedStep[] = []
    for (const step of steps) {
        let status: StepStatus
        let problems: string[]
        const blocked = step.effects.filter((effect) => stateOf(observed.get(effect.path)) === 'blocked')
        const unrestorable = step.effects.filter((effect) => effect.before !== 'absent' && (effect.blobKey === null || !blobOk(effect.blobKey)))
        const mismatch = step.effects.filter((effect) => (expected.get(effect.path) ?? stateOf(observed.get(effect.path))) !== effect.after)
        const large = mismatch.some((effect) => {
            const seen = observed.get(effect.path)
            return seen?.kind === 'file' && seen.size > FOLDER_UNDO_BLOB_MAX
        })
        if (blocked.length > 0) {
            status = 'blocked'
            problems = blocked.map((effect) => effect.path)
        } else if (unrestorable.length > 0) {
            status = 'unrestorable'
            problems = unrestorable.map((effect) => effect.path)
        } else if (mismatch.length > 0) {
            status = large ? 'too-large' : 'conflict'
            problems = mismatch.map((effect) => effect.path)
        } else {
            status = 'ok'
            problems = []
        }
        for (const effect of step.effects) {
            expected.set(effect.path, effect.before)
        }
        out.push({ step, status, executes: true, problems, changed: mismatch.some((effect) => !blocked.includes(effect)) })
    }
    return out
}

/**
 * The name keys of every step that can't be restored, and of every step linked to one of them by a shared name, older or newer.
 * Names are compared by key, so a file is never deleted under one spelling while its other spelling is left alone.
 */
function namesLeftAlone(judged: readonly ClassifiedStep[]): Set<string> {
    const left = new Set(judged.filter((item) => cantRestore(item.status)).flatMap((item) => nameKeysOf(item.step)))
    let size: number
    do {
        size = left.size
        for (const { step } of judged) {
            const keys = nameKeysOf(step)
            if (keys.some((key) => left.has(key))) {
                keys.forEach((key) => left.add(key))
            }
        }
    } while (left.size > size)
    return left
}

/**
 * What a decision carries out. Under `all` every step executes (the pre-check, which acts only when every step is `ok`). Under
 * a choice, when one change to a file can't be restored, no change to that file is carried out, nor any change to a file tied
 * to it by a move or by another spelling of its name (MC-16636). Under `skip` a conflicting step is not carried out and taints
 * its paths, and every older step touching a tainted path goes with it. A step that goes with another is `chained`.
 */
export function classifyFolderUndo(
    steps: readonly PlanStep[],
    observed: ObservedMap,
    blobOk: (key: string) => boolean,
    decision: UndoDecision,
): ClassifiedStep[] {
    const judged = judgeSteps(steps, observed, blobOk)
    if (decision === 'all') {
        return judged
    }
    const left = namesLeftAlone(judged)
    const tainted = new Set<string>()
    return judged.map((item) => {
        const paths = pathsOf(item.step)
        const chained: ClassifiedStep = { ...item, status: 'chained', executes: false, problems: paths }
        if (cantRestore(item.status)) {
            return { ...item, executes: false }
        }
        if (nameKeysOf(item.step).some((key) => left.has(key))) {
            return chained
        }
        const goesWith = paths.some((path) => tainted.has(path))
        if (!goesWith && (item.status === 'ok' || decision === 'restore-anyway')) {
            return item
        }
        paths.forEach((path) => tainted.add(path))
        return goesWith ? chained : { ...item, executes: false }
    })
}

// ---- planning ----

/** UTF-8 byte order, not UTF-16 code unit order. */
export function compareUtf8(a: string, b: string): number {
    const left = new TextEncoder().encode(a)
    const right = new TextEncoder().encode(b)
    const shared = Math.min(left.length, right.length)
    for (let index = 0; index < shared; index++) {
        if (left[index] !== right[index]) {
            return left[index] - right[index]
        }
    }
    return left.length - right.length
}

export type PlannedAction = {
    kind: 'create' | 'replace' | 'delete'
    rel: string
    /** What `folder_write` or `folder_delete` expects: the observed hash, or `'absent'` for a create. */
    expect: string
    /** The state the action leaves. */
    target: string
    /** The undo copy holding the target bytes; `null` for a delete. */
    targetKey: string | null
    /** The target step's `mode`, passed on a create only. */
    mode: number | null
    observed: Observed
    /** The observed content is over the copy limit: the action proceeds without an undo copy. */
    noCopy: boolean
    undoOf: string[]
}

/** When several reasons apply to a skipped file, the first of these is the one shown. */
const SKIP_ORDER = ['blocked', 'unrestorable', 'too-large', 'chained'] as const

export type PlannedMark = { rel: string, hash: string, undoOf: string[] }
export type PlannedSkip = { rel: string, reason: 'blocked' | 'unrestorable' | 'too-large' | 'chained' }
export type FolderUndoPlan = { actions: PlannedAction[], marks: PlannedMark[], skipped: PlannedSkip[], total: number }

/**
 * One action per path an executed step touches: the target is the `before` of the oldest executed step on it, with bytes
 * from that step's copy. A target equal to the observed state is a no-call `mark`. Actions run creates, then replaces, then
 * deletes, each by `rel` in UTF-8 byte order. A skipped file is listed once, with its own reason when it has one, else as `chained`.
 */
export function planFolderUndo(classified: readonly ClassifiedStep[], observed: ObservedMap, extras: readonly UndoExtra[] = []): FolderUndoPlan {
    const byPath = new Map<string, { id: string, effect: UndoEffect }[]>()
    for (const item of classified) {
        if (!item.executes) {
            continue
        }
        for (const effect of item.step.effects) {
            const list = byPath.get(effect.path) ?? []
            list.push({ id: item.step.id, effect })
            byPath.set(effect.path, list)
        }
    }
    const actions: PlannedAction[] = []
    const marks: PlannedMark[] = []
    const skipped: PlannedSkip[] = []
    for (const [rel, list] of byPath) {
        const seen = observed.get(rel)
        const oldest = list[list.length - 1].effect
        const undoOf = [...new Set([...list.map((item) => item.id).reverse(), ...extras.filter((extra) => extra.path === rel).map((extra) => extra.id)])]
        if (seen === undefined || seen.kind === 'blocked') {
            skipped.push({ rel, reason: 'blocked' })
            continue
        }
        const current = seen.kind === 'absent' ? 'absent' : seen.hash
        if (oldest.before === current) {
            marks.push({ rel, hash: current, undoOf })
            continue
        }
        if (oldest.before !== 'absent' && oldest.blobKey === null) {
            skipped.push({ rel, reason: 'unrestorable' })
            continue
        }
        actions.push({
            kind: oldest.before === 'absent' ? 'delete' : seen.kind === 'absent' ? 'create' : 'replace',
            rel,
            expect: current,
            target: oldest.before,
            targetKey: oldest.before === 'absent' ? null : oldest.blobKey,
            mode: oldest.mode,
            observed: seen,
            noCopy: seen.kind === 'file' && seen.size > FOLDER_UNDO_BLOB_MAX,
            undoOf,
        })
    }
    const group = { create: 0, replace: 1, delete: 2 }
    actions.sort((a, b) => group[a.kind] - group[b.kind] || compareUtf8(a.rel, b.rel))
    for (const item of classified) {
        if (item.executes || item.status === 'conflict' || item.status === 'ok') {
            continue
        }
        for (const rel of pathsOf(item.step)) {
            const reason = item.problems.includes(rel) ? item.status : 'chained'
            const held = skipped.find((entry) => entry.rel === rel)
            if (held === undefined) {
                skipped.push({ rel, reason })
            } else if (SKIP_ORDER.indexOf(reason) < SKIP_ORDER.indexOf(held.reason)) {
                held.reason = reason
            }
        }
    }
    return { actions, marks, skipped, total: actions.length + marks.length }
}

/**
 * What the panel offers besides Cancel or Close: Restore anyway and Skip changed files, Skip changed files alone, Undo the rest,
 * or nothing but Close.
 */
export type FolderUndoOffer = 'restore-or-skip' | 'skip' | 'rest' | 'close'

/**
 * The offer for what `restore-anyway` would carry out. Restore anyway needs a changed file it restores (MC-16638). Without one,
 * a file that can still be restored is offered as Skip changed files when a file was changed, else as Undo the rest (MC-16639).
 * Those two carry out the same plan, because no conflicting step is left in it.
 */
export function folderUndoOffer(restoreAnyway: readonly ClassifiedStep[], plan: FolderUndoPlan): FolderUndoOffer {
    if (restoreAnyway.some((item) => item.status === 'conflict')) {
        return 'restore-or-skip'
    }
    if (plan.total === 0) {
        return 'close'
    }
    return restoreAnyway.some((item) => item.changed) ? 'skip' : 'rest'
}

// ---- caps, trim and sweep ----

function remainingIds(entries: readonly FolderUndoEntry[], gone: ReadonlySet<string>): Set<string> {
    return new Set(entries.filter((entry) => !gone.has(entry.id)).map((entry) => entry.id))
}

/** An undo entry or mark whose reversed steps are all gone no longer protects anything. */
function reversesRemaining(entry: FolderUndoEntry, remaining: ReadonlySet<string>): boolean {
    return (entry.undoOf ?? []).some((id) => remaining.has(id))
}

/** Marks whose `undoOf` ids are all gone, among the entries that stay. */
function orphanMarks(entries: readonly FolderUndoEntry[], gone: Set<string>): void {
    for (;;) {
        const remaining = remainingIds(entries, gone)
        const extra = entries.filter((entry) => entry.op === 'mark' && !gone.has(entry.id) && !reversesRemaining(entry, remaining))
        if (extra.length === 0) {
            return
        }
        for (const entry of extra) {
            gone.add(entry.id)
        }
    }
}

/**
 * What the entries that stay take of the limits. Marks and pending entries take nothing. While a change is kept, the undo
 * entries that reverse it take no slot and their copies count only toward `all`, so an Undo takes no room. Once everything an
 * undo entry names has left, it stands for the pair: it counts, and the entries with the same `undoOf` list share one slot. So
 * the two undo entries of one move take one slot, while moves in a chain have different lists and can take one more. An Undo of
 * an Undo counts as a change while the Undo it reverses is kept.
 *
 * With nothing protected or pending, at most twice `entries` entries plus one for each kept move stay. A redo that ended as a
 * mark is the exception: it takes no slot and makes the change live again, so the next Undo of it is a second free entry.
 */
function roomTaken(entries: readonly FolderUndoEntry[], gone: ReadonlySet<string>): { slots: number, bytes: number, all: number } {
    const remaining = remainingIds(entries, gone)
    const kept = entries.filter((entry) => !gone.has(entry.id))
    const changes = new Set(kept.filter((entry) => entry.op !== 'mark' && entry.undoOf === undefined).map((entry) => entry.id))
    const slots = new Set<string>()
    let bytes = 0
    let all = 0
    for (const entry of kept) {
        if (entry.op === 'mark' || entry.state === 'pending') {
            continue
        }
        all += entry.size
        const undoOf = entry.undoOf ?? []
        if (undoOf.some((id) => changes.has(id))) {
            continue
        }
        bytes += entry.size
        slots.add(undoOf.length > 0 && !reversesRemaining(entry, remaining) ? undoOf.join(' ') : entry.id)
    }
    return { slots: slots.size, bytes, all }
}

/**
 * The ids to evict so the index is within the caps, as `roomTaken` counts them: the oldest done entries first. Pending entries
 * are neither counted nor evicted; with only protected entries left the caps stay exceeded. Never a protected id, and never
 * an undo entry while a step it reverses remains. Marks whose steps are all gone go too. In any one pass, the ids are a prefix
 * of those that counting every done entry against `entries` and `bytes` would give.
 */
export function selectCaps(index: FolderUndoIndex, protectedIds: ReadonlySet<string>, limits: FolderUndoLimits = FOLDER_UNDO_CAPS): string[] {
    const { entries } = index
    const gone = new Set<string>()
    const over = () => {
        const room = roomTaken(entries, gone)
        return room.slots > limits.entries || room.bytes > limits.bytes || room.all > 2 * limits.bytes
    }
    for (;;) {
        if (!over()) {
            break
        }
        const remaining = remainingIds(entries, gone)
        const victim = entries.find((entry) => entry.op !== 'mark' && entry.state === 'done' && !gone.has(entry.id)
            && !protectedIds.has(entry.id) && !reversesRemaining(entry, remaining))
        if (!victim) {
            break
        }
        gone.add(victim.id)
    }
    orphanMarks(entries, gone)
    return entries.filter((entry) => gone.has(entry.id)).map((entry) => entry.id)
}

/**
 * `selectCaps` run on each workspace's entries alone, so one workspace never evicts another's; grant entries (`ws` null) are
 * one group. The ids come back in index order. An undo entry or mark and the steps it reverses must share a `ws`, which every
 * writer to a shared journal guarantees; with that, an index `selectCaps` leaves alone is left alone here.
 */
export function selectWorkspaceCaps(index: FolderUndoIndex, protectedIds: ReadonlySet<string>, limits: FolderUndoLimits = FOLDER_UNDO_CAPS): string[] {
    const groups = new Map<string | null, FolderUndoEntry[]>()
    for (const entry of index.entries) {
        const group = groups.get(entry.ws)
        if (group) {
            group.push(entry)
        } else {
            groups.set(entry.ws, [entry])
        }
    }
    const gone = new Set<string>()
    for (const entries of groups.values()) {
        for (const id of selectCaps({ v: index.v, entries }, protectedIds, limits)) {
            gone.add(id)
        }
    }
    return index.entries.filter((entry) => gone.has(entry.id)).map((entry) => entry.id)
}

/**
 * The ids the age trim drops: entries older than the limit, as a fixed point, skipping the protected set. An undo entry
 * becomes eligible once its steps are gone; a mark goes with its age.
 */
export function selectTrim(index: FolderUndoIndex, now: number, protectedIds: ReadonlySet<string>, limits: FolderUndoLimits = FOLDER_UNDO_CAPS): string[] {
    const { entries } = index
    const limit = now - limits.days * DAY_MS
    const gone = new Set<string>()
    for (;;) {
        const remaining = remainingIds(entries, gone)
        const next = entries.filter((entry) => !gone.has(entry.id) && entry.at < limit && !protectedIds.has(entry.id)
            && (entry.op === 'mark' || !reversesRemaining(entry, remaining)))
        if (next.length === 0) {
            break
        }
        for (const entry of next) {
            gone.add(entry.id)
        }
    }
    orphanMarks(entries, gone)
    return entries.filter((entry) => gone.has(entry.id)).map((entry) => entry.id)
}

/** The blob keys to delete: unreferenced, with an id time over the sweep age. A key whose id time does not parse is kept. */
export function selectSweep(blobKeys: readonly string[], index: FolderUndoIndex, now: number): string[] {
    const referenced = new Set(index.entries.map((entry) => entry.preKey).filter((key): key is string => key !== null))
    return blobKeys.filter((key) => {
        if (!key.startsWith(FOLDER_UNDO_BLOB_PREFIX) || referenced.has(key)) {
            return false
        }
        const time = idTime(key.slice(FOLDER_UNDO_BLOB_PREFIX.length))
        return time !== null && now - time > FOLDER_UNDO_CAPS.sweepMs
    })
}

// ---- changes that left the history ----

const LINK = /^[0-9a-f]{16}$/
/** The hex by which a later id names `id`. */
const linkOf = (id: string): string => id.split('-')[1] ?? ''

/** The previous link of an id that has one: exactly three parts and two 16-hex links. */
function previousLink(id: string): string | null {
    const parts = id.split('-')
    return parts.length === 3 && LINK.test(parts[1]) && LINK.test(parts[2]) ? parts[2] : null
}

/**
 * The runs of `owner` at `rootKey` known to have lost older changes: following the previous links from an entry of the run
 * reaches a change that is neither in the journal nor named by an Undo still in effect (a mark, or an undo entry with a live
 * effect). A change that is only named by such an Undo was undone and then removed, so nothing of it is missing. A run whose
 * ids carry no link is never named.
 */
export function olderGoneRuns(entries: readonly FolderUndoEntry[], owner: string | FolderUndoOwner, rootKey: string): Set<string> {
    const live = liveEffects(entries)
    const known = new Map<string, string>()
    for (const entry of entries) {
        for (const id of [entry.id, ...(entry.op === 'mark' || live.has(entry.id) ? entry.undoOf ?? [] : [])]) {
            known.set(linkOf(id), id)
        }
    }
    const gone = new Set<string>()
    const seen = new Set<string>()
    for (const entry of entries) {
        if (entry.run === null || entry.rootKey !== rootKey || !ownsEntry(entry, owner)) {
            continue
        }
        let link = previousLink(entry.id)
        while (link !== null && !seen.has(link)) {
            seen.add(link)
            const id = known.get(link)
            if (id === undefined) {
                gone.add(entry.run)
                break
            }
            link = previousLink(id)
        }
    }
    return gone
}
