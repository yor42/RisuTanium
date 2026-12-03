/**
 * An Iris suggestion that changes the open character's trigger scripts or Lua code: the model's arguments are parsed,
 * then read against the stored list into one frozen proposal that the card shows and Apply writes. Nothing here writes.
 * Loaded only by dynamic import, so the Studio history graph stays out of the static Iris and MCP graph.
 */
import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { escapeForApproval } from '../process/mcp/risuaccess/writeApproval'
import type { character } from '../storage/database.svelte'
import { isJsonObject, toPlainJson } from '../storage/store2/codec/normalize'
import { createLiveReader, isRestrictedCharacter } from '../studio/edit/studioSetters'
import { triggerRowRef } from '../studio/edit/triggerOps'
import { canonicalJson } from '../studio/history/objectListOps'
import { checkTriggerModeKept, isEditorReadable, modeOfRows } from '../studio/scriptMode'
import { irisBucketKey } from './irisDialogue'
import { diffView, lineDiff } from './irisLineDiff'
import { sizeOf, type Refusal } from './irisProposal'
import { afterTextTooLong, ELEMENTS_MAX, IRIS_MAX_CHARS, SCRIPT_OPS_MAX } from './irisScriptCaps'
import type { IrisScriptChange, IrisScriptFields, IrisScriptMode, IrisScriptProposal } from './irisScriptKind'
import { checkRow, lowLevelOn, orderChanges, planLists, renameCallerProblems, rowKeysProblem, type PlannedChange } from './irisScriptValidate'

export type ParsedScript = {
    lua: string | null
    edits: readonly { index: number, trigger: unknown }[]
    adds: readonly unknown[]
    deletes: readonly number[]
}

const ARGUMENT_NAMES = ['id', 'lua', 'edit', 'add', 'delete']

let scriptSeq = 0

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function deepFreeze<T extends object>(value: T): T {
    for (const inner of Object.values(value)) {
        if (typeof inner === 'object' && inner !== null && !Object.isFrozen(inner)) {
            deepFreeze(inner)
        }
    }
    return Object.freeze(value)
}

function rowProblem(row: unknown): string | null {
    const keys = rowKeysProblem(row)
    if (keys !== null) {
        return keys
    }
    if (!isRecord(row)) {
        return 'A trigger must be an object.'
    }
    if (!Array.isArray(row.conditions) || !Array.isArray(row.effect)) {
        return 'A trigger needs conditions and effect as lists.'
    }
    if (row.conditions.length > ELEMENTS_MAX || row.effect.length > ELEMENTS_MAX) {
        return `A trigger holds at most ${ELEMENTS_MAX} conditions and ${ELEMENTS_MAX} effects.`
    }
    const text = canonicalJson(row)
    if (text === null) {
        return 'A trigger must be plain data.'
    }
    return text.length > IRIS_MAX_CHARS ? 'A trigger is too long to suggest in one step.' : null
}

/**
 * Checks the model's arguments. A proposal with any refused part is refused whole. `id`, when given, can name the bound
 * character and nothing else; any other key, `confirmed` and `lowLevelAccess` included, is refused.
 */
export function parseScriptArgs(args: unknown, owner: { chaId: string, name: string }): { ok: true, parsed: ParsedScript } | Refusal {
    if (!isRecord(args)) {
        return { ok: false, error: 'The arguments must be an object.' }
    }
    for (const key of Object.keys(args)) {
        if (!ARGUMENT_NAMES.includes(key)) {
            return { ok: false, error: `"${key}" cannot be suggested. The arguments are: lua, edit, add, delete.` }
        }
    }
    const id = args.id
    if (id !== undefined && id !== null && id !== '' && (typeof id !== 'string' || (id !== owner.chaId && id !== owner.name))) {
        return { ok: false, error: `Iris suggests changes only to the open character, ${owner.name}.` }
    }
    let lua: string | null = null
    if (args.lua !== undefined) {
        if (typeof args.lua !== 'string') {
            return { ok: false, error: '"lua" must be the new code as a string.' }
        }
        if (args.lua.length > IRIS_MAX_CHARS) {
            return { ok: false, error: '"lua" is too long to suggest in one step.' }
        }
        lua = args.lua
    }
    const edits: { index: number, trigger: unknown }[] = []
    if (args.edit !== undefined) {
        if (!Array.isArray(args.edit)) {
            return { ok: false, error: '"edit" must be a list of {index, trigger}.' }
        }
        for (const entry of args.edit as unknown[]) {
            if (!isRecord(entry) || Object.keys(entry).some((key) => key !== 'index' && key !== 'trigger') || typeof entry.index !== 'number' || !Number.isInteger(entry.index)) {
                return { ok: false, error: 'Each "edit" entry must be {index, trigger} with a whole-number index.' }
            }
            const problem = rowProblem(entry.trigger)
            if (problem !== null) {
                return { ok: false, error: problem }
            }
            edits.push({ index: entry.index, trigger: entry.trigger })
        }
    }
    const adds: unknown[] = []
    if (args.add !== undefined) {
        if (!Array.isArray(args.add)) {
            return { ok: false, error: '"add" must be a list of triggers.' }
        }
        for (const entry of args.add as unknown[]) {
            const problem = rowProblem(entry)
            if (problem !== null) {
                return { ok: false, error: problem }
            }
            adds.push(entry)
        }
    }
    const deletes: number[] = []
    if (args.delete !== undefined) {
        if (!Array.isArray(args.delete) || (args.delete as unknown[]).some((entry) => typeof entry !== 'number' || !Number.isInteger(entry))) {
            return { ok: false, error: '"delete" must be a list of whole-number indexes.' }
        }
        deletes.push(...(args.delete as number[]))
    }
    const total = (lua === null ? 0 : 1) + edits.length + adds.length + deletes.length
    if (total === 0) {
        return { ok: false, error: 'Name at least one change: lua, edit, add or delete.' }
    }
    if (total > SCRIPT_OPS_MAX) {
        return { ok: false, error: `A suggestion holds at most ${SCRIPT_OPS_MAX} changes.` }
    }
    const named = [...edits.map((entry) => entry.index), ...deletes]
    if (new Set(named).size !== named.length) {
        return { ok: false, error: 'A trigger can be named only once in a suggestion.' }
    }
    return { ok: true, parsed: { lua, edits, adds, deletes } }
}

/** The row's own name as stored, or empty when it has none; the card words the empty case itself. */
function nameOf(name: unknown): string {
    return typeof name === 'string' ? name : ''
}

/**
 * The change's label in the UI language, its name escaped like the card's own label; used by outcome messages and notes.
 * An add has no row position yet, so its label is worded with position 0; a locale string that shows `{position}` would
 * show 0 here while the card itself shows the final position.
 */
function labelOf(op: IrisScriptChange['op'], position: number, name: unknown): string {
    if (op === 'lua') {
        return language.iris.scriptLua
    }
    const shown = typeof name === 'string' && name !== '' ? escapeForApproval(name, { singleLine: true }) : language.iris.scriptUnnamed
    const text = op === 'add' ? language.iris.scriptAdd : op === 'delete' ? language.iris.scriptDelete : language.iris.scriptEdit
    return fillLang(text, { position, name: shown })
}

type Draft = PlannedChange & {
    label: string
    name: string
    ref: { index: number, anchor: number } | null
    beforeRow: string | null
    beforeText: string
    afterText: string
}

function fail(error: string): Refusal {
    return { ok: false, error }
}

/**
 * Reads the parsed changes against the stored list of `owner` and freezes the result. Refused: a restricted
 * character, an empty or unreadable list, code in a list that is not Lua, an add in a Lua list, a legacy code head,
 * row 0 of a V2 or Lua list, an index the editors cannot read, a change that changes nothing, a row that fails its
 * checks, a rename whose callers the card leaves unchanged, and any step that would change the list's mode.
 */
export function snapshotScriptProposal(owner: character, parsed: ParsedScript): { ok: true, proposal: IrisScriptProposal } | Refusal {
    if (isRestrictedCharacter(owner)) {
        return fail('This character cannot be changed from Iris.')
    }
    const reader = createLiveReader({ character: owner, chat: null })
    const rows = reader.objList?.('trigger') ?? null
    if (rows === null) {
        return fail('The scripts of this character are stored in a form Iris cannot change.')
    }
    if (rows.length === 0) {
        return fail('This character has no scripts yet. Pick V2 or Lua in the Studio scripts tab first; Iris never chooses the mode.')
    }
    const detected = modeOfRows(rows)
    if (detected === 'empty') {
        return fail('This character has no scripts yet.')
    }
    const mode: IrisScriptMode = detected
    const row0: unknown = rows[0]
    const head: unknown = isEditorReadable(row0) && isRecord(row0) && Array.isArray(row0.effect) ? row0.effect[0] : undefined
    let storedCode = ''
    if (mode === 'lua') {
        if (!isRecord(head) || head.type !== 'triggerlua') {
            return fail('The Lua of this character is stored in a form Iris cannot change.')
        }
        if (typeof head.code !== 'string') {
            return fail('The Lua code of this character is not text, so Iris cannot change it.')
        }
        storedCode = head.code
    }
    if (parsed.lua !== null && mode !== 'lua') {
        return fail('This character\'s scripts are not Lua, so "lua" cannot be suggested.')
    }
    if (parsed.adds.length > 0 && mode === 'lua') {
        return fail('Iris cannot add a trigger to a Lua list; it can change the code and edit or delete the other rows.')
    }
    const drafts: Draft[] = []
    const position = (index: number): number => (mode === 'v1' ? index + 1 : index)
    if (parsed.lua !== null) {
        if (parsed.lua === storedCode) {
            return fail('The Lua code already holds this text.')
        }
        const ref = triggerRowRef(rows, 0)
        const beforeRow = canonicalJson(row0)
        if (ref === null || beforeRow === null) {
            return fail('The Lua row cannot be read.')
        }
        drafts.push({ op: 'lua', index: 0, fields: null, code: parsed.lua, label: labelOf('lua', 0, ''), name: '', ref, beforeRow, beforeText: storedCode, afterText: parsed.lua })
    }
    const target = (index: number): Record<string, unknown> | string => {
        if (index < (mode === 'v1' ? 0 : 1)) {
            return `Trigger ${index} is not a row Iris can change.`
        }
        const found: unknown = rows[index]
        if (index >= rows.length || !isEditorReadable(found) || !isRecord(found)) {
            return `There is no trigger ${index} that Iris can change.`
        }
        return found
    }
    for (const entry of parsed.edits) {
        const stored = target(entry.index)
        if (typeof stored === 'string') {
            return fail(stored)
        }
        const checked = checkRow(entry.trigger, mode, stored)
        if (checked.ok === false) {
            return fail(`Trigger ${position(entry.index)}: ${checked.error}`)
        }
        const fields: IrisScriptFields = checked.fields
        const same = (['comment', 'type', 'conditions', 'effect'] as const).every((field) => Object.hasOwn(stored, field) && canonicalJson(stored[field]) === canonicalJson(fields[field]))
        if (same) {
            return fail(`Trigger ${position(entry.index)} already holds this content.`)
        }
        const ref = triggerRowRef(rows, entry.index)
        const beforeRow = canonicalJson(stored)
        const storedPlain = toPlainJson(stored)
        if (ref === null || beforeRow === null || !isJsonObject(storedPlain)) {
            return fail(`Trigger ${position(entry.index)} cannot be read.`)
        }
        drafts.push({
            op: 'edit',
            index: entry.index,
            fields,
            code: null,
            label: labelOf('edit', position(entry.index), stored.comment),
            name: nameOf(stored.comment),
            ref,
            beforeRow,
            beforeText: JSON.stringify(storedPlain, null, 2),
            afterText: JSON.stringify({ ...storedPlain, ...fields }, null, 2),
        })
    }
    for (const index of parsed.deletes) {
        const stored = target(index)
        if (typeof stored === 'string') {
            return fail(stored)
        }
        const ref = triggerRowRef(rows, index)
        const beforeRow = canonicalJson(stored)
        const storedPlain = toPlainJson(stored)
        if (ref === null || beforeRow === null || storedPlain === undefined) {
            return fail(`Trigger ${position(index)} cannot be read.`)
        }
        drafts.push({
            op: 'delete',
            index,
            fields: null,
            code: null,
            label: labelOf('delete', position(index), stored.comment),
            name: nameOf(stored.comment),
            ref,
            beforeRow,
            beforeText: JSON.stringify(storedPlain, null, 2),
            afterText: '',
        })
    }
    if (mode === 'v2' && parsed.deletes.length >= rows.length - 1) {
        return fail('A V2 list must keep at least one event.')
    }
    for (const entry of parsed.adds) {
        const checked = checkRow(entry, mode, null)
        if (checked.ok === false) {
            return fail(`New trigger: ${checked.error}`)
        }
        drafts.push({
            op: 'add',
            index: -1,
            fields: checked.fields,
            code: null,
            label: labelOf('add', 0, checked.fields.comment),
            name: nameOf(checked.fields.comment),
            ref: null,
            beforeRow: null,
            beforeText: '',
            afterText: JSON.stringify(checked.fields, null, 2),
        })
    }
    const oversized = drafts.find((draft) => afterTextTooLong(draft.afterText))
    if (oversized !== undefined) {
        return fail(`The new text of ${oversized.label} is ${oversized.afterText.length} characters once written out, over the ${IRIS_MAX_CHARS} a suggestion may hold. Suggest fewer or smaller changes.`)
    }
    const ordered = orderChanges(drafts)
    let length = rows.length
    for (const draft of ordered) {
        if (draft.op === 'delete') {
            length -= 1
        } else if (draft.op === 'add') {
            draft.index = length
            length += 1
        }
    }
    const callers = renameCallerProblems(rows, mode, ordered)
    if (callers.length > 0) {
        return fail(callers[0])
    }
    const lists = planLists(rows, ordered)
    for (let k = 1; k < lists.length; k++) {
        if (!checkTriggerModeKept(lists[0], lists[k], mode)) {
            return fail('These changes would change the mode of the script list, which Iris never does.')
        }
    }
    const changes: IrisScriptChange[] = ordered.map((draft, at) => ({
        kind: 'script',
        op: draft.op,
        id: `c${at + 1}`,
        label: draft.label,
        position: draft.op === 'lua' ? 0 : position(draft.index),
        name: draft.name,
        index: draft.index,
        ref: draft.ref,
        beforeRow: draft.beforeRow,
        fields: draft.fields,
        code: draft.code,
        beforeText: draft.beforeText,
        afterText: draft.afterText,
        beforeSize: sizeOf(draft.beforeText),
        afterSize: sizeOf(draft.afterText),
        view: diffView(lineDiff(draft.beforeText, draft.afterText)),
    }))
    scriptSeq += 1
    const proposal: IrisScriptProposal = {
        id: `iris-script-${scriptSeq}`,
        key: irisBucketKey(owner),
        chaId: owner.chaId,
        characterName: owner.name,
        script: { mode, lowLevel: lowLevelOn(reader) },
        changes,
        addedHosts: [],
        addedMore: 0,
    }
    return { ok: true, proposal: deepFreeze(proposal) }
}
