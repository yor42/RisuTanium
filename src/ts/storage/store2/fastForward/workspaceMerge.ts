import type { JsonObject, JsonValue } from '../../blockFrame'
import type { Database, UtilityWorkspace } from '../../database.svelte'
import { workspacePathKey } from '../../../process/utility/workspace/paths'
import {
    CodecAssembleError, isJsonObject, readWorkspaceFileText, sameJsonValue, toPlainJson,
    type EncodedWorkspace, type PreviousEncoding, type ReusableUnit, readCheckedUnit,
} from '../codec'
import { keyOfRef, UNIT_TYPE, type Ref, type WorkspaceRecord } from '../format'
import { checkedBytes, IDENTITY_WORKSPACE, IDENTITY_WORKSPACE_FILE, type StoredTree } from '../previousOfTree'
import { workspaceCopyPath } from './chatCopy'
import type { GuardEntry } from './guard'
import type { Step, WorkspaceFastForwardHost } from './prepare'
import { heldWorkspaceRecords, type EntityUnit } from './read'
import { answerFor, valueFingerprint, type ConflictAnswers, type ConflictChoice, type ConflictRecord, type WorkspaceSettingsPart } from './records'

/**
 * The Utility workspaces of a peer's tree against this page's list: a three-way merge of the acknowledged encoding
 * (base), the live list (mine) and the peer's tree (theirs). A workspace only one side changed is that side's. A workspace
 * both changed is merged: its settings (`ws`) are one value, and each file has a path, a text and unknown fields that are
 * decided apart. What does not overlap merges without a question; the rest is rows of a `conflict` result. A delete loses
 * to a change. A changed text that a deny rule covers is never moved without a question to a path the rule does not cover.
 *
 * Nothing here writes. The result is the apply step, the check that the applied list can be saved over the peer's tree,
 * the guard entries and the encoding the page adopts, or a need, a conflict or a park that leaves the database as it was.
 */

export type WorkspaceMerge =
    | { kind: 'park' }
    | { kind: 'need', units: EntityUnit[] }
    | { kind: 'conflict', conflicts: ConflictRecord[] }
    | {
        kind: 'ok'
        step: Step
        /** False (or a throw) after the apply undoes it. */
        oracle: () => boolean
        guard: GuardEntry[]
        /** Unit identities the result keeps this page's text under, with its digest: a matching older guard entry is dropped. */
        disarm: Map<string, string>
        /** The encoding the page adopts in place of the peer's: it also names what only base holds of a kept workspace or file. */
        next: PreviousEncoding
        /** An answer kept both versions without a second file: the peer's tree enters `retained`. */
        restorePoint: boolean
    }

export interface WorkspaceMergeInput {
    db: Database
    old: PreviousEncoding
    target: StoredTree
    next: PreviousEncoding
    seam: WorkspaceFastForwardHost
    /** `readWorkspaces` over an encoding, with the save encoder's memo where the caller has one. */
    read: (db: Database, against: PreviousEncoding) => EncodedWorkspace[] | null
    /** `workspacesMatch` likewise. */
    match: (db: Database, against: PreviousEncoding) => boolean
    /** The page can ask: what overlaps is a row instead of a park. */
    collect: boolean
    answers: ConflictAnswers | undefined
    /** The id a keep-both copy gets. */
    newId: () => string
}

/** The members of a file entry that are not an unknown field. */
const FILE_MEMBERS = new Set<string>(['id', 'path', 'size', 'mtime', 'ref', 'text'])

/** A file as the acknowledged encoding holds it: path, unknown fields and its unit. */
interface BaseFile {
    path: string
    extra: JsonObject
    key: string | undefined
    digest: string | undefined
}

interface MineFile {
    id: string
    /** The entry without `text`, as the live list holds it. */
    fields: JsonObject
    path: string
    extra: JsonObject
    text: string | undefined
    /** The digest of `text`; undefined for a file this page could not read. */
    digest: string | undefined
}

interface TheirsFile {
    id: string
    /** The record's entry without `ref`. */
    fields: JsonObject
    path: string
    extra: JsonObject
    ref: Ref
    key: string
    digest: string | undefined
}

/** One file of a result: its entry without `text`, and the unit its text stands for when it has none. */
interface Outcome {
    fields: JsonObject
    path: string
    extra: JsonObject
    text: string | undefined
    digest: string | undefined
    /** The entry is this page's own. */
    own: boolean
    unit: string | undefined
}

/** The base entry of a workspace (`PreviousObjects.workspaces`), split. */
interface Base {
    ws: JsonValue | undefined
    extras: JsonObject
    files: Map<string, BaseFile>
}

interface Side<T> {
    ws: JsonObject
    extras: JsonObject
    files: T[]
}

const textOfValue = (value: JsonValue | undefined): string => typeof value === 'string' ? value : ''

const extraOf = (fields: JsonObject): JsonObject => Object.fromEntries(Object.entries(fields).filter(([name]) => !FILE_MEMBERS.has(name)))

/** The record's top-level fields besides `v`, `ws` and `files`. */
function extrasOf(record: JsonObject): JsonObject {
    const { v: _v, ws: _ws, files: _files, ...rest } = record
    return rest
}

const fileIdentity = (workspaceId: string, fileId: string): string => `${IDENTITY_WORKSPACE_FILE}${workspaceId}:${fileId}`

/**
 * Whether a result file may not be applied: it has no text, and it is neither the unit base never had a digest for, nor
 * this page's own entry that base has no unit for.
 */
export function textMissing(
    file: { text: string | undefined, unit: string | undefined, own: boolean }, base: { key: string, digest?: string } | undefined,
): boolean {
    if (file.text !== undefined) {
        return false
    }
    if (base !== undefined && base.digest === undefined && file.unit === base.key) {
        return false
    }
    return !(file.own && base === undefined)
}

function baseOf(old: PreviousEncoding, id: string): Base | null {
    const held = old.units.get(`${IDENTITY_WORKSPACE}${id}`)
    const entry = old.objects?.workspaces?.get(id)
    if (held === undefined || entry === undefined) {
        return null
    }
    const files = new Map<string, BaseFile>()
    for (const file of Array.isArray(entry.files) ? entry.files : []) {
        if (!isJsonObject(file)) {
            continue
        }
        const fileId = textOfValue(file.id)
        const unit = old.units.get(fileIdentity(id, fileId))
        files.set(fileId, { path: textOfValue(file.path), extra: extraOf(file), key: unit?.key, digest: unit?.digest })
    }
    return { ws: entry.ws, extras: extrasOf(entry), files }
}

const mineSide = (read: EncodedWorkspace): Side<MineFile> => ({
    ws: read.record.ws as unknown as JsonObject,
    extras: extrasOf(read.record as unknown as JsonObject),
    files: read.files.map((file): MineFile => ({
        id: textOfValue(file.fields.id), fields: file.fields, path: textOfValue(file.fields.path), extra: extraOf(file.fields),
        text: file.text, digest: file.text === undefined ? undefined : file.digest,
    })),
})

const theirsSide = (id: string, record: WorkspaceRecord, next: PreviousEncoding): Side<TheirsFile> => ({
    ws: record.ws as unknown as JsonObject,
    extras: extrasOf(record as unknown as JsonObject),
    files: record.files.map((entry): TheirsFile => {
        const { ref, ...rest } = entry
        const fields = rest as unknown as JsonObject
        const fileId = textOfValue(fields.id)
        return {
            id: fileId, fields, path: textOfValue(fields.path), extra: extraOf(fields), ref, key: keyOfRef(ref),
            digest: next.units.get(fileIdentity(id, fileId))?.digest,
        }
    }),
})

const mineTextChanged = (file: MineFile, base: BaseFile | undefined): boolean =>
    file.text !== undefined && (base === undefined || file.digest !== base.digest)

const theirsTextChanged = (file: TheirsFile, base: BaseFile | undefined): boolean =>
    base === undefined || (file.key !== base.key && (file.digest === undefined || file.digest !== base.digest))

const fieldsChanged = (file: { path: string, extra: JsonObject }, base: BaseFile): boolean =>
    file.path !== base.path || !sameJsonValue(file.extra, base.extra)

const mineChanged = (file: MineFile, base: BaseFile | undefined): boolean =>
    base === undefined || fieldsChanged(file, base) || mineTextChanged(file, base)

const theirsChanged = (file: TheirsFile, base: BaseFile | undefined): boolean =>
    base === undefined || fieldsChanged(file, base) || theirsTextChanged(file, base)

/**
 * The files of a side by slot: the base file's id, or the file's own. A new file at exactly the path of a base file this
 * side no longer holds, with base's text and unknown fields, is that base file written again and takes its slot.
 */
function slotsOf<T extends { id: string, path: string, extra: JsonObject, digest: string | undefined }>(
    files: readonly T[], base: ReadonlyMap<string, BaseFile> | undefined,
): Map<string, T> {
    const ids = new Set(files.map(file => file.id))
    const goneByPath = new Map<string, [string, BaseFile]>()
    for (const [id, file] of base ?? []) {
        if (!ids.has(id)) {
            goneByPath.set(file.path, [id, file])
        }
    }
    const out = new Map<string, T>()
    for (const file of files) {
        const gone = base?.has(file.id) === true ? undefined : goneByPath.get(file.path)
        const rewritten = gone !== undefined && gone[1].digest !== undefined && file.digest === gone[1].digest && sameJsonValue(file.extra, gone[1].extra)
        out.set(rewritten ? gone[0] : file.id, file)
    }
    return out
}

/** Whether a side changed the workspace: its `ws` value, its record extras or a file. */
function sideChanged<T extends { id: string, path: string, extra: JsonObject, digest: string | undefined }>(
    side: Side<T>, base: Base | null, changed: (file: T, base: BaseFile | undefined) => boolean,
): boolean {
    if (base === null || !sameJsonValue(side.ws, base.ws) || !sameJsonValue(side.extras, base.extras)) {
        return true
    }
    const slots = slotsOf(side.files, base.files)
    return [...base.files.keys()].some(id => !slots.has(id)) || [...slots].some(([slot, file]) => changed(file, base.files.get(slot)))
}

/** `theirs`, in its order, with each id only `mine` keeps placed after its nearest kept predecessor. */
function mergedOrder(theirs: readonly string[], mine: readonly string[], kept: ReadonlySet<string>): string[] {
    const out = theirs.filter(id => kept.has(id))
    let previous: string | undefined
    for (const id of mine) {
        if (kept.has(id) && !out.includes(id)) {
            out.splice(previous === undefined ? 0 : out.indexOf(previous) + 1, 0, id)
        }
        if (out.includes(id)) {
            previous = id
        }
    }
    return out
}

const PART_KEYS: ReadonlyArray<[key: string, part: WorkspaceSettingsPart]> = [
    ['enabledSkills', 'skills'], ['enabledMcp', 'servers'], ['denyTools', 'denyTools'], ['denyPaths', 'denyPaths'],
    ['hooks', 'hooks'], ['scripts', 'scripts'], ['memory', 'memory'], ['presetId', 'preset'],
]

/** The parts in which the two tabs' settings differ, by the raw keys; never empty for two values that differ. */
function differingParts(mine: JsonObject, theirs: JsonObject): WorkspaceSettingsPart[] {
    const configOf = (value: JsonValue | undefined): JsonObject => isJsonObject(value) ? value : {}
    const mineConfig = configOf(mine.config)
    const theirsConfig = configOf(theirs.config)
    const parts: WorkspaceSettingsPart[] = []
    if (!sameJsonValue(mine.name, theirs.name)) {
        parts.push('name')
    }
    for (const [key, part] of PART_KEYS) {
        if (!sameJsonValue(mineConfig[key], theirsConfig[key])) {
            parts.push(part)
        }
    }
    const differs = (a: JsonObject, b: JsonObject, known: ReadonlySet<string>): boolean =>
        [...Object.keys(a), ...Object.keys(b)].some(key => !known.has(key) && !sameJsonValue(a[key], b[key]))
    const unreadable = [mine.config, theirs.config].some(config => config !== undefined && !isJsonObject(config))
    if (differs(mine, theirs, new Set(['name', 'config']))
        || differs(mineConfig, theirsConfig, new Set(PART_KEYS.map(([key]) => key)))
        || (unreadable && !sameJsonValue(mine.config, theirs.config))
        || parts.length === 0) {
        parts.push('other')
    }
    return parts
}

interface Context {
    input: WorkspaceMergeInput
    /** Units a result needs and the peer's source lacks, by key. */
    needs: Map<string, EntityUnit>
    asked: ConflictRecord[]
    restorePoint: boolean
    disarm: Map<string, string>
}

/** The answer that still matches a row, or undefined: the row then asks. */
function settle(context: Context, record: ConflictRecord): ConflictChoice | undefined {
    const choice = context.input.collect ? answerFor(context.input.answers, record) : undefined
    if (choice === undefined) {
        context.asked.push(record)
    }
    return choice
}

/**
 * The text of a peer file: from the peer's source, or, where its unit is the acknowledged one, from this page's file whose
 * text is unchanged. Without a base digest this page could not read it and it stays unread; else the unit is needed.
 */
function theirsText(context: Context, id: string, file: TheirsFile, mine: MineFile | undefined): string | undefined {
    const { old, target } = context.input
    const base = old.units.get(fileIdentity(id, file.id))
    if (base?.key !== file.key || checkedBytes(target.source, file.ref) !== undefined) {
        return readWorkspaceFileText(target.source, file.ref, `workspace ${id} file ${file.id}`)
    }
    if (mine?.text !== undefined && mine.digest === base.digest) {
        return mine.text
    }
    if (base.digest !== undefined) {
        context.needs.set(file.key, { ref: file.ref, type: UNIT_TYPE.workspaceFile })
    }
    return undefined
}

const theirsOutcome = (file: TheirsFile, text: string | undefined): Outcome => ({
    fields: file.fields, path: file.path, extra: file.extra, text, digest: text === undefined ? undefined : file.digest, own: false, unit: file.key,
})

const mineOutcome = (context: Context, id: string, file: MineFile): Outcome => ({
    fields: file.fields, path: file.path, extra: file.extra, text: file.text, digest: file.digest, own: true,
    unit: context.input.old.units.get(fileIdentity(id, file.id))?.key,
})

/**
 * This page's entry with the decided path, unknown fields and text, and the later `mtime`. A result that equals the peer's
 * entry is the peer's entry, `mtime` included.
 */
function mixed(
    context: Context, id: string, mine: MineFile, theirs: TheirsFile, path: string, extra: JsonObject,
    text: { text: string | undefined, digest: string | undefined, size: JsonValue | undefined },
): Outcome {
    if (path === theirs.path && sameJsonValue(extra, theirs.extra) && text.digest === theirs.digest) {
        return theirsOutcome(theirs, text.text)
    }
    const fields: JsonObject = {
        ...Object.fromEntries(Object.entries(mine.fields).filter(([name]) => FILE_MEMBERS.has(name))),
        ...extra,
        path,
        size: text.size as JsonValue,
        mtime: Math.max(Number(mine.fields.mtime), Number(theirs.fields.mtime)),
    }
    return { ...mineOutcome(context, id, mine), fields, path, extra, text: text.text, digest: text.digest }
}

/** One workspace both sides changed: its merged value, or null while a row of it is unanswered. */
function mergeWorkspace(context: Context, id: string, mine: Side<MineFile>, theirs: Side<TheirsFile>, base: Base | null): { value: JsonObject, files: Outcome[] } | null {
    const { seam, newId } = context.input
    const askedBefore = context.asked.length
    const name = [mine.ws.name, theirs.ws.name].map(textOfValue).find(item => item.trim() !== '') ?? id
    const views = [mine.ws.config, theirs.ws.config]
    const leaves = (from: string, to: string): boolean => views.some(config => seam.leavesDenyRule(config, from, to))

    // Settings, one value.
    let ws = theirs.ws
    if (!sameJsonValue(mine.ws, theirs.ws)) {
        const mineDid = base === null || !sameJsonValue(mine.ws, base.ws)
        const theirsDid = base === null || !sameJsonValue(theirs.ws, base.ws)
        if (mineDid && theirsDid) {
            const choice = settle(context, {
                id: `workspace:${id}:settings`, label: { kind: 'workspaceSettings', workspace: name, parts: differingParts(mine.ws, theirs.ws) },
                choices: ['mine', 'theirs', 'both'], keepBoth: 'restore-point', preselect: 'both',
                fingerprint: { mine: valueFingerprint(mine.ws), theirs: valueFingerprint(theirs.ws) }, legacy: 'workspaces',
            })
            if (choice !== undefined && choice !== 'theirs') {
                ws = mine.ws
                context.restorePoint ||= choice === 'both'
            }
        } else if (mineDid) {
            ws = mine.ws
        }
    }

    const mineSlots = slotsOf(mine.files, base?.files)
    const theirsSlots = slotsOf(theirs.files, base?.files)
    const slots = [...new Set([...theirsSlots.keys(), ...mineSlots.keys()])]

    // Two different files whose paths, one on each side, are one name belong to one group.
    const parent = new Map(slots.map(slot => [slot, slot]))
    const rootOf = (slot: string): string => parent.get(slot) === slot ? slot : rootOf(parent.get(slot)!)
    const minePaths = new Map([...mineSlots].map(([slot, file]) => [workspacePathKey(file.path), slot]))
    for (const [slot, file] of theirsSlots) {
        const other = minePaths.get(workspacePathKey(file.path))
        if (other !== undefined && other !== slot) {
            parent.set(rootOf(other), rootOf(slot))
        }
    }
    const groups = new Map<string, string[]>()
    for (const slot of slots) {
        const root = rootOf(slot)
        groups.set(root, [...groups.get(root) ?? [], slot])
    }

    const theirsState = (slot: string): Outcome | null => {
        const file = theirsSlots.get(slot)
        return file === undefined ? null : theirsOutcome(file, theirsText(context, id, file, mineSlots.get(slot)))
    }
    /** This page's state; a file it could not read takes the peer's new text unless that text would leave a deny rule. */
    const mineState = (slot: string): Outcome | null => {
        const m = mineSlots.get(slot)
        if (m === undefined) {
            return null
        }
        const t = theirsSlots.get(slot)
        const b = base?.files.get(slot)
        if (m.text === undefined && t !== undefined && b !== undefined && theirsTextChanged(t, b) && !leaves(t.path, m.path)) {
            return mixed(context, id, m, t, m.path, m.extra, { text: theirsText(context, id, t, m), digest: t.digest, size: t.fields.size })
        }
        return mineOutcome(context, id, m)
    }
    /** The merged file of a slot when nothing of it is asked; 'overlap' when both sides changed a part differently. */
    const merged = (slot: string): Outcome | null | 'overlap' => {
        const b = base?.files.get(slot)
        const m = mineSlots.get(slot)
        const t = theirsSlots.get(slot)
        if (m === undefined) {
            return t !== undefined && theirsChanged(t, b) ? theirsState(slot) : null
        }
        if (t === undefined) {
            return mineChanged(m, b) ? mineOutcome(context, id, m) : null
        }
        const minePath = b === undefined || m.path !== b.path
        const theirsPath = b === undefined || t.path !== b.path
        const mineText = mineTextChanged(m, b)
        const theirsNewText = theirsTextChanged(t, b)
        const mineExtra = b === undefined || !sameJsonValue(m.extra, b.extra)
        const theirsExtra = b === undefined || !sameJsonValue(t.extra, b.extra)
        if ((minePath && theirsPath && workspacePathKey(m.path) !== workspacePathKey(t.path))
            || (mineText && theirsNewText && m.digest !== t.digest)
            || (mineExtra && theirsExtra && !sameJsonValue(m.extra, t.extra))) {
            return 'overlap'
        }
        const text = mineText && !theirsNewText
            ? { text: m.text, digest: m.digest, size: m.fields.size }
            : { text: theirsText(context, id, t, m), digest: t.digest, size: t.fields.size }
        return mixed(context, id, m, t, minePath && !theirsPath ? m.path : t.path, mineExtra && !theirsExtra ? m.extra : t.extra, text)
    }

    const results = new Map<string, Outcome>()
    const copies: Array<{ group: string[], file: Outcome }> = []
    const takenNames = [...mine.files, ...theirs.files].map(file => file.path)
    for (const group of groups.values()) {
        const found = new Map(group.map(slot => [slot, merged(slot)]))
        let ask = [...found.values()].includes('overlap')
        let byRule = false
        const present = new Map<string, Outcome>()
        if (!ask) {
            for (const [slot, outcome] of found) {
                if (outcome !== null && outcome !== 'overlap') {
                    present.set(slot, outcome)
                }
            }
            const b = (slot: string): BaseFile | undefined => base?.files.get(slot)
            const uncovered = [...present].some(([slot, outcome]) => {
                const m = mineSlots.get(slot)
                const t = theirsSlots.get(slot)
                return (m !== undefined && mineTextChanged(m, b(slot)) && leaves(m.path, outcome.path))
                    || (t !== undefined && theirsTextChanged(t, b(slot)) && leaves(t.path, outcome.path))
            })
            // Two results under one name are one file when they hold the same content: the one the peer has at that path.
            const entries = [...present]
            for (let i = 0; i < entries.length && !ask; i++) {
                for (let j = i + 1; j < entries.length; j++) {
                    const [first, a] = entries[i]
                    const [second, z] = entries[j]
                    const key = workspacePathKey(a.path)
                    if (key !== workspacePathKey(z.path)) {
                        continue
                    }
                    if (a.digest === undefined || a.digest !== z.digest || !sameJsonValue(a.extra, z.extra)) {
                        ask = true
                        break
                    }
                    const theirsAt = theirsSlots.get(first)?.path
                    present.delete(theirsAt !== undefined && workspacePathKey(theirsAt) === key ? second : first)
                }
            }
            if (!ask && uncovered) {
                ask = byRule = true
            }
        }
        if (!ask) {
            present.forEach((outcome, slot) => results.set(slot, outcome))
            continue
        }

        const members = [...group].sort()
        // This page's files of the group that keep both adds as a second file: changed here and not already in the peer's state.
        const toCopy = group.flatMap((slot) => {
            const m = mineSlots.get(slot)
            if (m === undefined || !mineChanged(m, base?.files.get(slot))) {
                return []
            }
            const held = group.some((other) => {
                const t = theirsSlots.get(other)
                return t !== undefined && workspacePathKey(t.path) === workspacePathKey(m.path) && m.digest !== undefined && t.digest === m.digest
                    && sameJsonValue(t.extra, m.extra)
            })
            return held ? [] : [{ slot, file: m }]
        })
        const named = toCopy.map(({ slot, file }) => {
            const path = workspaceCopyPath(file.path, takenNames)
            takenNames.push(path)
            return { slot, file, path }
        })
        const restore = byRule || named.some(({ slot, file, path }) => {
            const t = theirsSlots.get(slot)
            return file.text === undefined || leaves(file.path, path) || (t !== undefined && leaves(t.path, path))
        })
        const keepBoth = restore ? 'restore-point' : 'copy'
        const side = <T extends { path: string, extra: JsonObject, digest: string | undefined }>(files: Map<string, T>): string =>
            valueFingerprint([keepBoth, ...members.map((slot): JsonValue => {
                const file = files.get(slot)
                return file === undefined ? [slot, null] : [slot, file.path, file.digest ?? 'unread', file.extra]
            })])
        const paths = [...mineSlots, ...theirsSlots].filter(([slot]) => group.includes(slot)).map(([, file]) => file.path)
        // The peer's state is built for every row, so what an answer would need is read before the question.
        const theirsStates = group.map(slot => [slot, theirsState(slot)] as const)
        const choice = settle(context, {
            id: `workspace:${id}:file:${members[0]}`, label: { kind: 'workspaceFile', workspace: name, paths: [...new Set(paths)] },
            choices: ['mine', 'theirs', 'both'], keepBoth, preselect: 'both',
            fingerprint: { mine: side(mineSlots), theirs: side(theirsSlots) }, legacy: 'workspaces',
        })
        if (choice === undefined) {
            continue
        }
        const ownState = choice === 'mine' || (choice === 'both' && restore)
        context.restorePoint ||= choice === 'both' && restore
        const states = ownState ? group.map(slot => [slot, mineState(slot)] as const) : theirsStates
        for (const [slot, outcome] of states) {
            if (outcome !== null) {
                results.set(slot, outcome)
            }
        }
        if (choice === 'both' && !restore) {
            for (const { file, path } of named) {
                const { ref: _ref, ...fields } = file.fields
                copies.push({ group, file: { ...mineOutcome(context, id, file), fields: { ...fields, id: newId(), path }, path, unit: undefined } })
            }
        }
        for (const slot of group) {
            const m = mineSlots.get(slot)
            const outcome = results.get(slot)
            if (m?.digest !== undefined && outcome !== undefined && outcome.fields.id === m.id && outcome.digest === m.digest) {
                context.disarm.set(fileIdentity(id, m.id), m.digest)
            }
        }
    }
    if (context.asked.length > askedBefore) {
        return null
    }
    const order = mergedOrder([...theirsSlots.keys()], [...mineSlots.keys()], new Set(results.keys()))
    const files = order.map(slot => results.get(slot)!)
    for (const { group, file } of copies) {
        let after = -1
        for (const slot of group) {
            const outcome = results.get(slot)
            after = outcome === undefined ? after : Math.max(after, files.indexOf(outcome))
        }
        files.splice(after < 0 ? files.length : after + 1, 0, file)
    }
    return { value: builtWorkspace(ws, files), files }
}

/** The workspace as the list holds it; a file without text gets no `text` key. */
function builtWorkspace(ws: JsonObject, files: readonly Outcome[]): JsonObject {
    return { ...ws, files: files.map((file): JsonObject => file.text === undefined ? { ...file.fields } : { ...file.fields, text: file.text }) }
}

/** One workspace of the result: this page's own object, or a value built here. */
type Item = { kept: UtilityWorkspace } | { built: JsonObject }

export function mergeWorkspaces(input: WorkspaceMergeInput): WorkspaceMerge {
    const { db, old, target, next, seam, read, match } = input
    const mineRead = read(db, old)
    if (mineRead === null) {
        return { kind: 'park' }
    }
    const live: UtilityWorkspace[] = db.utilityWorkspaces ?? []
    const liveById = new Map(live.map(workspace => [workspace.id, workspace]))
    const readById = new Map(mineRead.map(item => [item.id, item]))
    const baseKeys = old.objects?.manifest?.fixed.workspaces ?? []
    const mineUnchanged = mineRead.length === baseKeys.length && mineRead.every((item, index) => item.key === keyOfRef(baseKeys[index]))

    const context: Context = { input, needs: new Map(), asked: [], restorePoint: false, disarm: new Map() }
    const baseKeyOf = (id: string): string | undefined => old.units.get(`${IDENTITY_WORKSPACE}${id}`)?.key
    const items = new Map<string, Item>()
    /** The theirs list as ids, repeats included: a list that names a workspace twice fails the check after the apply. */
    const theirsIds: string[] = []
    /** The digest of every file of the result by identity. */
    const digests = new Map<string, string | undefined>()
    /** Result files without text, checked before anything is applied. */
    const unread: Array<{ identity: string, file: Outcome }> = []
    const takenWhole: string[] = []
    const replaced: Array<() => void> = []

    const build = (id: string, value: JsonObject, files: readonly Outcome[]): void => {
        items.set(id, { built: value })
        for (const file of files) {
            const identity = fileIdentity(id, textOfValue(file.fields.id))
            digests.set(identity, file.digest)
            if (file.text === undefined) {
                unread.push({ identity, file })
            }
        }
        const mine = liveById.get(id)
        if (mine !== undefined) {
            const configBefore = mine.config
            replaced.push(() => seam.replaced(id, configBefore, Reflect.get(value, 'config') as UtilityWorkspace['config']))
        }
    }
    const keep = (id: string, workspace: UtilityWorkspace): void => {
        items.set(id, { kept: workspace })
        for (const file of readById.get(id)?.files ?? []) {
            digests.set(fileIdentity(id, textOfValue(file.fields.id)), file.text === undefined ? undefined : file.digest)
        }
    }

    const held = heldWorkspaceRecords(old)
    for (const ref of target.manifest.fixed.workspaces ?? []) {
        const heldId = held.get(keyOfRef(ref))
        const record = heldId === undefined ? readCheckedUnit(target.source, ref, UNIT_TYPE.workspace, 'workspace') as WorkspaceRecord : undefined
        const id = heldId ?? String(record!.ws.id)
        theirsIds.push(id)
        const mine = liveById.get(id)
        if (record === undefined) {
            // Unchanged by the peer: this page's object, or its deletion.
            if (mine !== undefined) {
                keep(id, mine)
            }
            continue
        }
        const base = baseOf(old, id)
        const theirs = theirsSide(id, record, next)
        const mineItem = readById.get(id)
        if (mine === undefined && base !== null && !sideChanged(theirs, base, theirsChanged)) {
            continue
        }
        if (mineItem === undefined || mineItem.key === baseKeyOf(id)) {
            const own = slotsOf(mineItem === undefined ? [] : mineSide(mineItem).files, undefined)
            const files = theirs.files.map(file => theirsOutcome(file, theirsText(context, id, file, own.get(file.id))))
            takenWhole.push(id)
            build(id, builtWorkspace(theirs.ws, files), files)
            continue
        }
        const result = mergeWorkspace(context, id, mineSide(mineItem), theirs, base)
        if (result !== null) {
            build(id, result.value, result.files)
        }
    }

    const listed = new Set(theirsIds)
    /** Workspaces the peer removed and this page changed: they stay as this page has them. */
    const keptAgainstDelete: string[] = []
    for (const item of mineRead) {
        const { id } = item
        if (listed.has(id)) {
            continue
        }
        const workspace = liveById.get(id)!
        if (baseKeyOf(id) !== undefined && (item.key === baseKeyOf(id) || !sideChanged(mineSide(item), baseOf(old, id), mineChanged))) {
            continue
        }
        keep(id, workspace)
        keptAgainstDelete.push(id)
        for (const file of mineSide(item).files) {
            if (file.text === undefined) {
                unread.push({ identity: fileIdentity(id, file.id), file: mineOutcome(context, id, file) })
            }
        }
    }

    if (context.needs.size > 0) {
        return { kind: 'need', units: [...context.needs.values()] }
    }
    if (context.asked.length > 0) {
        return input.collect ? { kind: 'conflict', conflicts: context.asked } : { kind: 'park' }
    }
    for (const { identity, file } of unread) {
        if (textMissing(file, old.units.get(identity))) {
            throw new CodecAssembleError(`${identity}: the merged file has no text.`)
        }
    }

    // What the peer's tree does not name of what is kept: base's entry of a workspace it lacks, and base's unit of an unread file.
    const units = new Map<string, ReusableUnit>()
    for (const { identity } of unread) {
        const base = old.units.get(identity)
        if (base !== undefined && next.units.get(identity)?.key !== base.key) {
            units.set(identity, { key: base.key, type: base.type, ref: base.ref })
        }
    }
    const entries = keptAgainstDelete.flatMap((id): Array<[string, JsonObject]> => {
        const entry = old.objects?.workspaces?.get(id)
        return entry === undefined ? [] : [[id, entry]]
    })
    let adopted = next
    if (units.size > 0 || entries.length > 0) {
        adopted = {
            ...next,
            units: new Map([...next.units, ...units]),
            objects: { ...next.objects, workspaces: new Map([...next.objects?.workspaces ?? [], ...entries]) },
        }
    }

    const guard: GuardEntry[] = []
    for (const [identity, unit] of old.units) {
        if (!identity.startsWith(IDENTITY_WORKSPACE_FILE) || unit.digest === undefined || next.units.get(identity)?.key === unit.key) {
            continue
        }
        const digest = digests.get(identity)
        if (!digests.has(identity) || (digest !== undefined && digest === next.units.get(identity)?.digest && digest !== unit.digest)) {
            guard.push({ kind: 'unit', identity, digest: unit.digest })
        }
    }

    const order = mergedOrder(theirsIds, mineRead.map(item => item.id), new Set(items.keys()))
    for (const [id, workspace] of liveById) {
        if (!items.has(id)) {
            const configBefore = workspace.config
            replaced.push(() => seam.replaced(id, configBefore, undefined))
        }
    }
    const oracle = mineUnchanged
        ? () => match(db, adopted)
        : () => {
            const written = read(db, adopted)
            return written !== null && takenWhole.every(id => written.find(item => item.id === id)?.key === adopted.units.get(`${IDENTITY_WORKSPACE}${id}`)?.key)
        }
    return {
        kind: 'ok', step: workspacesStep(db, order.map(id => items.get(id)!), () => replaced.forEach(tell => tell())),
        oracle, guard, disarm: context.disarm, next: adopted, restorePoint: context.restorePoint,
    }
}

/** Writes the merged list as one new array: this page's own objects by reference, the built ones fresh. */
function workspacesStep(db: Database, items: readonly Item[], after: () => void): Step {
    return {
        apply() {
            const had = Object.hasOwn(db, 'utilityWorkspaces')
            const before: unknown = Reflect.get(db, 'utilityWorkspaces')
            Reflect.set(db, 'utilityWorkspaces', items.map(item => 'kept' in item ? item.kept : structuredClone(item.built)))
            return () => {
                if (had) {
                    Reflect.set(db, 'utilityWorkspaces', before)
                } else {
                    Reflect.deleteProperty(db, 'utilityWorkspaces')
                }
            }
        },
        verify() {
            const now = db.utilityWorkspaces ?? []
            return now.length === items.length && items.every((item, index) => 'kept' in item
                ? now[index] === item.kept
                : sameJsonValue(toPlainJson(now[index]), item.built))
        },
        after,
    }
}
