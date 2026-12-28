/**
 * The `undo` member of an applied settings, persona or preset card: the values the card replaced, stored in the chat with the
 * card. Each change holds the old value and the fingerprint of the applied one, so the applied text is not stored twice; a list
 * change holds only the changed stretch (at `at`, the applied list's `drop` rows are replaced by the old `rows`) and the
 * fingerprints of both whole lists. Every stored value is a fresh plain JSON copy. `readUndo` allows only what the card's own
 * tool can change. Pure: no app state.
 */
import type { JsonValue } from '../storage/blockFrame'
import { sameJsonValue, toPlainJson } from '../storage/store2/codec/normalize'
import { IRIS_PERSONA_TOOL, IRIS_PRESET_REGEX_TOOL, IRIS_PRESET_TEMPLATE_TOOL, IRIS_PRESET_TOOL, IRIS_SETTINGS_TOOL, type DecidedIrisItem } from '../process/utility/conversations/irisCards'
import { jsonFingerprint } from './irisCardFacts'
import {
    IRIS_PERSONA_ARGS, IRIS_PRESET_FIELDS, IRIS_PRESET_NUMBER_ARGS, IRIS_SCALAR_SETTING_KEYS, settingValueFits,
    type IrisOwnedProposal, type IrisPresetArg, type IrisScalarSettingKey,
} from './irisOwnedKind'

export type IrisUndoValue = string | number | boolean
export type IrisUndoListKey = 'regex' | 'promptTemplate'

export type IrisUndoChange =
    | { k: 'value', key: string, had: true, old: IrisUndoValue, now: string }
    | { k: 'value', key: string, had: false, now: string }
    /** A module switched for all chats; the applied state is `!old`. */
    | { k: 'module', id: string, old: boolean }
    | { k: 'list', key: IrisUndoListKey, at: number, drop: number, rows: JsonValue[], old: string, now: string }

export type IrisUndoKept = { v: 1, kept: true, changes: IrisUndoChange[] }
export type IrisUndoRecord = { v: 1, kept: false } | IrisUndoKept

/** A list as it read before a write and as it reads after. */
export type IrisListPair = { before: readonly unknown[], after: readonly unknown[] }

/** The record of a card whose old values did not fit. A new object each time, as it is stored in the database. */
export function notKept(): IrisUndoRecord {
    return { v: 1, kept: false }
}

/** A fresh plain JSON copy of `value`; a value without a JSON form throws. */
function copyOf(value: unknown): JsonValue {
    const plain = toPlainJson(value)
    if (plain === undefined) {
        throw new TypeError('A value has no JSON form.')
    }
    return plain
}

/** The fingerprint a stored record holds of a value, and the one a live value is compared by. Throws on a value without a JSON form. */
export function undoFingerprint(value: unknown): string {
    return jsonFingerprint(copyOf(value))
}

function listChange(key: IrisUndoListKey, lists: IrisListPair): IrisUndoChange {
    const before = copyOf(lists.before) as JsonValue[]
    const after = copyOf(lists.after) as JsonValue[]
    const shorter = Math.min(before.length, after.length)
    let at = 0
    while (at < shorter && sameJsonValue(before[at], after[at])) {
        at += 1
    }
    let tail = 0
    while (tail < shorter - at && sameJsonValue(before[before.length - 1 - tail], after[after.length - 1 - tail])) {
        tail += 1
    }
    return { k: 'list', key, at, drop: after.length - at - tail, rows: before.slice(at, before.length - tail), old: jsonFingerprint(before), now: jsonFingerprint(after) }
}

/**
 * The record of `proposal`'s old values. A regex card needs `lists`, the preset's scripts before and after the write. Null
 * when it cannot be built: a module card, a value without a JSON form, or a regex card without its lists.
 */
export function undoRecordOf(proposal: IrisOwnedProposal, lists?: IrisListPair): IrisUndoRecord | null {
    try {
        const changes: IrisUndoChange[] = []
        for (const change of proposal.changes) {
            switch (change.kind) {
                case 'scalar':
                    changes.push(change.before.had
                        ? { k: 'value', key: change.path, had: true, old: change.before.value, now: undoFingerprint(change.after) }
                        : { k: 'value', key: change.path, had: false, now: undoFingerprint(change.after) })
                    break
                case 'module':
                    changes.push({ k: 'module', id: change.id, old: change.before })
                    break
                case 'persona':
                    changes.push({ k: 'value', key: change.arg, had: true, old: change.before, now: undoFingerprint(change.after) })
                    break
                case 'field':
                    changes.push(change.before.had
                        ? { k: 'value', key: change.arg, had: true, old: change.before.value, now: undoFingerprint(change.after) }
                        : { k: 'value', key: change.arg, had: false, now: undoFingerprint(change.after) })
                    break
                case 'template':
                    changes.push(listChange('promptTemplate', change))
                    break
                case 'list':
                    if (lists === undefined) {
                        return null
                    }
                    changes.push(listChange('regex', lists))
                    break
            }
        }
        return proposal.owner.k === 'module' ? null : { v: 1, kept: true, changes }
    } catch {
        return null
    }
}

/**
 * A record no smaller than the one the write will give, asked before the write. A regex card's result is not known yet, so it
 * holds the whole old list, with `at` and `drop` as large as they can get; any other card gets its exact record.
 */
export function undoUpperBound(proposal: IrisOwnedProposal, rowsBefore?: readonly unknown[]): IrisUndoRecord | null {
    const list = proposal.changes.find((change) => change.kind === 'list')
    if (list === undefined || list.kind !== 'list') {
        return undoRecordOf(proposal)
    }
    if (rowsBefore === undefined) {
        return null
    }
    try {
        const rows = copyOf(rowsBefore) as JsonValue[]
        const longest = rows.length + list.proposal.changes.length
        const fingerprint = jsonFingerprint(rows)
        return { v: 1, kept: true, changes: [{ k: 'list', key: 'regex', at: longest, drop: longest, rows, old: fingerprint, now: fingerprint }] }
    } catch {
        return null
    }
}

// ---------------------------------------------------------------- reading a stored record

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFingerprint(value: unknown): value is string {
    return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
}

function isCount(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function readValueChange(raw: Record<string, unknown>, fits: (key: string, old: unknown) => boolean, keyAllowed: (key: string) => boolean, absentAllowed: boolean): IrisUndoChange | null {
    const { key, had, old, now } = raw
    if (raw.k !== 'value' || typeof key !== 'string' || !keyAllowed(key) || !isFingerprint(now)) {
        return null
    }
    if (had === false) {
        return absentAllowed ? { k: 'value', key, had: false, now } : null
    }
    return had === true && fits(key, old) ? { k: 'value', key, had: true, old: old as IrisUndoValue, now } : null
}

function readListChange(raw: unknown, key: IrisUndoListKey): IrisUndoChange | null {
    if (!isObject(raw) || raw.k !== 'list' || raw.key !== key || !isCount(raw.at) || !isCount(raw.drop) || !Array.isArray(raw.rows) || !isFingerprint(raw.old) || !isFingerprint(raw.now)) {
        return null
    }
    return { k: 'list', key, at: raw.at, drop: raw.drop, rows: raw.rows as JsonValue[], old: raw.old, now: raw.now }
}

function readChange(tool: string, raw: unknown): IrisUndoChange | null {
    if (!isObject(raw)) {
        return null
    }
    if (tool === IRIS_SETTINGS_TOOL) {
        if (raw.k === 'module') {
            return typeof raw.id === 'string' && raw.id !== '' && typeof raw.old === 'boolean' ? { k: 'module', id: raw.id, old: raw.old } : null
        }
        const allowed = (key: string): boolean => (IRIS_SCALAR_SETTING_KEYS as readonly string[]).includes(key)
        return readValueChange(raw, (key, old) => settingValueFits(key as IrisScalarSettingKey, old), allowed, true)
    }
    if (tool === IRIS_PERSONA_TOOL) {
        return readValueChange(raw, (_key, old) => typeof old === 'string', (key) => Object.hasOwn(IRIS_PERSONA_ARGS, key), false)
    }
    const number = (key: string): boolean => IRIS_PRESET_NUMBER_ARGS.includes(key as IrisPresetArg)
    return readValueChange(raw, (key, old) => number(key) ? typeof old === 'number' && Number.isFinite(old) : typeof old === 'string', (key) => Object.hasOwn(IRIS_PRESET_FIELDS, key), true)
}

/**
 * The stored record of an applied settings, persona or preset item: the changes, `not-kept`, or null when the item has none
 * that this card's tool could have made (then there is no Undo). Stored ranges, option lists and model ids are not checked:
 * the old value is the user's own.
 */
export function readUndo(item: DecidedIrisItem): IrisUndoKept | 'not-kept' | null {
    const tool = item.tool
    const listKey: IrisUndoListKey | null = tool === IRIS_PRESET_REGEX_TOOL ? 'regex' : tool === IRIS_PRESET_TEMPLATE_TOOL ? 'promptTemplate' : null
    if (item.outcome !== 'applied' || (listKey === null && tool !== IRIS_SETTINGS_TOOL && tool !== IRIS_PERSONA_TOOL && tool !== IRIS_PRESET_TOOL)) {
        return null
    }
    const member: unknown = item.undo
    if (!isObject(member) || member.v !== 1) {
        return null
    }
    if (member.kept === false) {
        return 'not-kept'
    }
    if (member.kept !== true || !Array.isArray(member.changes) || member.changes.length === 0) {
        return null
    }
    if (listKey !== null && member.changes.length !== 1) {
        return null
    }
    const changes: IrisUndoChange[] = []
    for (const raw of member.changes as unknown[]) {
        const change = listKey === null ? readChange(tool, raw) : readListChange(raw, listKey)
        if (change === null) {
            return null
        }
        changes.push(change)
    }
    return { v: 1, kept: true, changes }
}
