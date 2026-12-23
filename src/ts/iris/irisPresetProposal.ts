/**
 * An Iris suggestion to change one bot preset: its name, sampling numbers and three prompts, its regex scripts or its prompt template. The model's
 * arguments are parsed, then read against the preset (found by its stable id, through the preset's session owner) into one
 * frozen proposal that the card shows and Apply writes. Nothing here writes. Only the fourteen fields of `IRIS_PRESET_FIELDS` and
 * the regex list and the prompt template items can change: never a key, endpoint, model, provider, plugin, proxy, sub-model or module-integration path, so no
 * secret and no setting that decides which modules are referenced is reachable. Loaded only by dynamic import.
 */
import { language } from 'src/lang'
import { DBState } from '../stores.svelte'
import { listablePresets } from '../process/mcp/appdata/appDataAdmit'
import { resolvePreset } from '../process/mcp/appdata/appDataResolve'
import { clipMiddle, escapeForApproval } from '../process/mcp/risuaccess/writeApproval'
import { IRIS_PRESET_REGEX_TOOL, IRIS_PRESET_TEMPLATE_TOOL, IRIS_PRESET_TOOL, type IrisCardTarget, type PendingIrisItem } from '../process/utility/conversations/irisCards'
import type { JsonValue } from '../storage/blockFrame'
import { sameJsonValue } from '../storage/store2/codec/normalize'
import { liveReaderOf, resolveOwnerTarget } from '../studio/edit/ownerTargets'
import { presetNameOf } from '../studio/edit/presetTarget'
import { isPresetPath, PRESET_FIELDS, presetValueAllowed } from '../studio/edit/presetFields'
import {
    isObjectEntry, TEMPLATE_ADD_TYPES, TEMPLATE_PATH, templateDefaultItem, templateFieldAllowed, templateItemType, templateListOf, templateSetFields,
    type TemplateItemType,
} from '../studio/edit/promptTemplateOps'
import { cloneValue } from '../studio/history/fieldAccess'
import type { LiveReader } from '../studio/history/historyModel'
import { presetOwnerKey } from '../studio/history/ownerPhase'
import { ownedFpOf } from './irisCardFacts'
import { IRIS_MAX_CHARS } from './irisDialogue'
import { IRIS_HEADER_NAME_POINTS, IRIS_LIST_NAME_MAX, parseListArgs, snapshotListOnReader } from './irisListProposal'
import type { IrisListCardRow, IrisListCardSetting, IrisListOp, IrisListPosition } from './irisListKind'
import {
    IRIS_PERSONA_NAME_MAX, IRIS_PRESET_FIELDS, type IrisOwnedChange, type IrisOwnedProposal, type IrisPresetArg,
} from './irisOwnedKind'

export type PresetRefusal = { ok: false, error: string }

export type ParsedPreset = { entries: readonly { arg: IrisPresetArg, value: string | number }[] }

const ARGUMENT_NAMES = Object.keys(IRIS_PRESET_FIELDS) as IrisPresetArg[]

let proposalSeq = 0

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function refuse(error: string): PresetRefusal {
    return { ok: false, error }
}

/** Whether a preset field holds a number; the others hold text. */
function numberField(arg: IrisPresetArg): boolean {
    return PRESET_FIELDS[IRIS_PRESET_FIELDS[arg]].value === 'number'
}

/**
 * Checks the model's arguments for a preset field card (the preset is already resolved). Any key but the fourteen fields is
 * refused, so a key, a model, a proxy and the module-integration setting can never be named; a value must be one the Studio form
 * would take.
 */
export function parsePresetFieldArgs(args: unknown): { ok: true, parsed: ParsedPreset } | PresetRefusal {
    if (!isRecord(args)) {
        return refuse('The arguments must be an object.')
    }
    for (const key of Object.keys(args)) {
        if (!(ARGUMENT_NAMES as string[]).includes(key)) {
            return refuse(`"${key}" cannot be suggested. The fields are: ${ARGUMENT_NAMES.join(', ')}.`)
        }
    }
    const entries: { arg: IrisPresetArg, value: string | number }[] = []
    for (const arg of ARGUMENT_NAMES) {
        const given = args[arg]
        if (given === undefined) {
            continue
        }
        const path = IRIS_PRESET_FIELDS[arg]
        if (numberField(arg)) {
            if (typeof given !== 'number' || !Number.isFinite(given) || !presetValueAllowed(path, given)) {
                return refuse(`"${arg}" must be a number the preset form accepts.`)
            }
        } else {
            if (typeof given !== 'string') {
                return refuse(`"${arg}" must be a string.`)
            }
            if (arg === 'name' && (given.trim() === '' || /[\r\n]/.test(given) || given.length > IRIS_PERSONA_NAME_MAX)) {
                return refuse(`"name" must be one line of at most ${IRIS_PERSONA_NAME_MAX} characters.`)
            }
            if (given.length > IRIS_MAX_CHARS || !presetValueAllowed(path, given)) {
                return refuse(`"${arg}" is too long to suggest in one step.`)
            }
        }
        entries.push({ arg, value: given })
    }
    if (entries.length === 0) {
        return refuse(`Name at least one field to change: ${ARGUMENT_NAMES.join(', ')}.`)
    }
    return { ok: true, parsed: { entries } }
}

/** Why a preset card cannot be rebuilt: `gone` (no single preset holds the id), `gated` (a restore holds its writes) or `changed`. */
export type PresetSnapshotRefusal = PresetRefusal & { reason: 'gone' | 'gated' | 'changed' | 'unusable' }

/**
 * The live reader of the preset `id` through its session owner. A gated id (a restore withdrew it) is refused by the adapter as
 * not selected, so it reads as `gated`, never as gone.
 */
function readerOf(id: string): { ok: true, reader: LiveReader } | PresetSnapshotRefusal {
    const resolved = resolveOwnerTarget(presetOwnerKey(id), () => null)
    if (resolved.ok === false) {
        return { ok: false, error: 'That preset cannot be changed from here.', reason: resolved.reason === 'not-selected' ? 'gated' : 'gone' }
    }
    return { ok: true, reader: liveReaderOf(resolved.target) }
}

function deepFreeze<T extends object>(value: T): T {
    for (const inner of Object.values(value)) {
        if (typeof inner === 'object' && inner !== null && !Object.isFrozen(inner)) {
            deepFreeze(inner)
        }
    }
    return Object.freeze(value)
}

/** Reads the parsed fields against the preset with this id and freezes the result; a field that already holds the new value is refused. */
export function snapshotPresetFields(id: string, parsed: ParsedPreset): { ok: true, proposal: IrisOwnedProposal } | PresetSnapshotRefusal {
    const live = readerOf(id)
    if (live.ok === false) {
        return live
    }
    const changes: IrisOwnedChange[] = []
    for (const { arg, value } of parsed.entries) {
        const path = IRIS_PRESET_FIELDS[arg]
        const reading = live.reader.field(path)
        if (reading.had === 'foreign' || (reading.had === true && typeof reading.value !== 'string' && typeof reading.value !== 'number')) {
            return { ok: false, error: `The preset's ${arg} cannot be changed from here.`, reason: 'changed' }
        }
        if (reading.had === true && reading.value === value) {
            return { ok: false, error: `The preset's ${arg} already holds this value.`, reason: 'changed' }
        }
        changes.push({ kind: 'field', arg, path, before: reading.had === true ? { had: true, value: reading.value as string | number } : { had: false }, after: value })
    }
    proposalSeq += 1
    return { ok: true, proposal: deepFreeze({ id: `iris-owned-preset-${proposalSeq}`, tool: IRIS_PRESET_TOOL, owner: { k: 'preset', id }, ownerName: presetNameOf(id), changes }) }
}

/** Reads the parsed regex changes against the preset's regex scripts and freezes the result. */
export function snapshotPresetRegex(id: string, args: unknown): { ok: true, proposal: IrisOwnedProposal } | PresetSnapshotRefusal {
    const live = readerOf(id)
    if (live.ok === false) {
        return live
    }
    const name = presetNameOf(id)
    if (isRecord(args) && Object.hasOwn(args, 'id')) {
        return { ok: false, error: '"id" cannot be given here; name the preset with "preset".', reason: 'unusable' }
    }
    const parsed = parseListArgs('customscript', args, { chaId: '', name })
    if (parsed.ok === false) {
        return { ok: false, error: parsed.error, reason: 'unusable' }
    }
    const snapshot = snapshotListOnReader(live.reader, { key: '', chaId: '', characterName: name }, parsed.parsed)
    if (snapshot.ok === false) {
        return { ok: false, error: snapshot.error, reason: 'changed' }
    }
    proposalSeq += 1
    return { ok: true, proposal: deepFreeze({ id: `iris-owned-preset-${proposalSeq}`, tool: IRIS_PRESET_REGEX_TOOL, owner: { k: 'preset', id }, ownerName: name, changes: [{ kind: 'list', proposal: snapshot.proposal }] }) }
}

// ---------------------------------------------------------------- the prompt template

/** The most changes one prompt template suggestion holds. */
export const IRIS_TEMPLATE_MAX_CHANGES = 10

/**
 * The item settings a template change may set: the keys the preset read (part prompt_template) shows besides the type. Written out
 * on purpose, so a later widening of the read never widens what a card writes.
 */
export const IRIS_TEMPLATE_FIELD_ARGS = ['name', 'text', 'type2', 'role', 'role2', 'innerFormat', 'defaultText', 'rangeStart', 'rangeEnd', 'depth'] as const

const TEMPLATE_ARGS: readonly string[] = ['op', 'index', 'type', 'before', ...IRIS_TEMPLATE_FIELD_ARGS]
const TEMPLATE_OPS: readonly IrisListOp[] = ['add', 'change', 'delete', 'move']
/** The types an add may create: every type the Studio add picker offers except `cot`, which needs a switch of the preset. */
const TEMPLATE_ADD_KINDS: readonly string[] = TEMPLATE_ADD_TYPES.filter((type) => type !== 'cot')

/** One parsed change of a prompt template suggestion; `type` is the item's type as read, or the type an add creates. */
export type ParsedTemplateChange = { op: IrisListOp, index: number | null, type: string, before: number | null, set: Record<string, JsonValue> }

function isWholeNumber(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value)
}

/** One setting of a template change as the model gave it: a whole number, an end marker, a string, or null for an inner format. */
function templateValueOf(key: string, value: unknown, where: string): { ok: true, value: JsonValue } | PresetRefusal {
    if (key === 'rangeStart' || key === 'depth') {
        return isWholeNumber(value) ? { ok: true, value } : refuse(`${where}: "${key}" must be a whole number.`)
    }
    if (key === 'rangeEnd') {
        return value === 'end' || isWholeNumber(value) ? { ok: true, value } : refuse(`${where}: "rangeEnd" must be a whole number or "end".`)
    }
    if (key === 'innerFormat' && value === null) {
        return { ok: true, value: null }
    }
    if (typeof value !== 'string') {
        return refuse(`${where}: "${key}" must be a string.`)
    }
    if (value.length > IRIS_MAX_CHARS) {
        return refuse(`${where}: "${key}" is too long to suggest in one step.`)
    }
    if (key === 'name' && (/[\r\n]/.test(value) || value.length > IRIS_LIST_NAME_MAX)) {
        return refuse(`${where}: "name" must be one line of at most ${IRIS_LIST_NAME_MAX} characters.`)
    }
    return { ok: true, value }
}
/** One change of a template suggestion, checked on its own (the rows it targets are checked by the snapshot). */
function parseTemplateChange(raw: unknown, k: number): { ok: true, change: ParsedTemplateChange } | PresetRefusal {
    const where = `Change ${k + 1}`
    if (!isRecord(raw)) {
        return refuse(`${where} must be an object.`)
    }
    for (const key of Object.keys(raw)) {
        if (!TEMPLATE_ARGS.includes(key)) {
            return refuse(`${where}: "${key}" cannot be set here. The arguments are: ${TEMPLATE_ARGS.join(', ')}.`)
        }
    }
    const op = raw.op
    if (typeof op !== 'string' || !(TEMPLATE_OPS as readonly string[]).includes(op)) {
        return refuse(`${where}: "op" must be one of ${TEMPLATE_OPS.join(', ')}.`)
    }
    const kind = op as IrisListOp
    let index: number | null = null
    if (raw.index !== undefined) {
        if (!isWholeNumber(raw.index) || raw.index < 0) {
            return refuse(`${where}: "index" must be a whole number, an index as the read tool returned it.`)
        }
        index = raw.index
    }
    if (kind === 'add' && index !== null) {
        return refuse(`${where}: an added item has no "index"; it is appended at the end.`)
    }
    if (kind !== 'add' && index === null) {
        return refuse(`${where}: "index" is required.`)
    }
    const type = raw.type
    if (typeof type !== 'string' || type === '') {
        return refuse(kind === 'add' ? `${where}: "type" is required: one of ${TEMPLATE_ADD_KINDS.join(', ')}.` : `${where}: "type" is required: the item's type as the read tool returned it.`)
    }
    if (kind === 'add' && !TEMPLATE_ADD_KINDS.includes(type)) {
        return refuse(`${where}: "type" must be one of ${TEMPLATE_ADD_KINDS.join(', ')}.`)
    }
    let before: number | null = null
    if (raw.before !== undefined && raw.before !== null) {
        if (kind !== 'move') {
            return refuse(`${where}: "before" is only for a move.`)
        }
        if (!isWholeNumber(raw.before) || raw.before < 0) {
            return refuse(`${where}: "before" must be a whole number (the index to place it before, as read) or null for last.`)
        }
        before = raw.before
    }
    const set: Record<string, JsonValue> = {}
    for (const key of IRIS_TEMPLATE_FIELD_ARGS) {
        const value = raw[key]
        if (value === undefined) {
            continue
        }
        const checked = templateValueOf(key, value, where)
        if (checked.ok === false) {
            return checked
        }
        set[key] = checked.value
    }
    const touched = Object.keys(set).length
    if (kind === 'change' && touched === 0) {
        return refuse(`${where}: name at least one setting to change.`)
    }
    if ((kind === 'delete' || kind === 'move') && touched > 0) {
        return refuse(`${where}: a ${kind} takes no settings.`)
    }
    return { ok: true, change: { op: kind, index, type, before, set } }
}

/** Checks the model's arguments of a prompt template suggestion: at most ten changes, each addressed by its index and its type as read. */
export function parsePresetTemplateArgs(args: unknown): { ok: true, parsed: readonly ParsedTemplateChange[] } | PresetRefusal {
    if (!isRecord(args)) {
        return refuse('The arguments must be an object.')
    }
    for (const key of Object.keys(args)) {
        if (key !== 'changes') {
            return refuse(`"${key}" cannot be suggested. Give "changes", a list of at most ${IRIS_TEMPLATE_MAX_CHANGES} changes.`)
        }
    }
    const changes = args.changes
    if (!Array.isArray(changes) || changes.length === 0) {
        return refuse('"changes" must be a list of at least one change.')
    }
    if (changes.length > IRIS_TEMPLATE_MAX_CHANGES) {
        return refuse(`A suggestion holds at most ${IRIS_TEMPLATE_MAX_CHANGES} changes; split it into several suggestions.`)
    }
    const parsed: ParsedTemplateChange[] = []
    for (let k = 0; k < changes.length; k++) {
        const one = parseTemplateChange(changes[k], k)
        if (one.ok === false) {
            return one
        }
        parsed.push(one.change)
    }
    return { ok: true, parsed }
}

function templateTitle(key: string): string {
    switch (key) {
        case 'name': return language.name
        case 'text': return language.prompt
        case 'innerFormat': return language.innerFormat
        case 'rangeStart': return language.rangeStart
        case 'rangeEnd': return language.rangeEnd
        case 'type': return language.type
        case 'type2': return language.specialType
        case 'role':
        case 'role2': return language.role
        case 'defaultText': return language.defaultPrompt
        case 'depth': return language.depth
        default: return key
    }
}

function templateValueText(value: unknown): string | null {
    return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : null
}

function templateSetting(key: string, before: string | null, after: string | null): IrisListCardSetting {
    const size = (text: string | null) => ({ chars: (text ?? '').length, lines: text === null || text === '' ? 0 : text.split('\n').length })
    return { title: templateTitle(key), before, after, beforeSize: size(before), afterSize: size(after), afterFull: false }
}

/** The row title of an item: its escaped, clipped name, or its position when it has none. */
function templateHeader(entry: JsonValue | undefined, n: number): string {
    const name = isObjectEntry(entry) && typeof entry.name === 'string' ? entry.name : ''
    return name === '' ? language.studioPresetTemplateItemFallback(n) : clipMiddle(escapeForApproval(name, { singleLine: true }), IRIS_HEADER_NAME_POINTS)
}

function templatePlace(n: number, total: number): IrisListPosition {
    return { n, total, folder: null, top: true, before: null }
}

/** The first key of `set` the item type may not take with that value, or null. */
function misfit(type: TemplateItemType, set: Record<string, JsonValue>): string | null {
    return Object.keys(set).find((key) => !templateFieldAllowed(type, key, set[key])) ?? null
}

type TemplateSlot = { orig: number | null, item: JsonValue }

/**
 * Reads the parsed template changes against the preset's prompt template and freezes the result. Every index is the one the read
 * returned, whatever earlier changes of the suggestion do to the order; an item is the target of one change only, and its type must
 * be the one the model read. A preset without a template is refused: only the Studio switch creates one.
 */
export function snapshotPresetTemplate(id: string, args: unknown): { ok: true, proposal: IrisOwnedProposal } | PresetSnapshotRefusal {
    const live = readerOf(id)
    if (live.ok === false) {
        return live
    }
    const parsed = parsePresetTemplateArgs(args)
    if (parsed.ok === false) {
        return { ok: false, error: parsed.error, reason: 'unusable' }
    }
    const found = templateListOf(live.reader.field(TEMPLATE_PATH))
    if (found === null) {
        return { ok: false, error: 'This preset has no prompt template to change.', reason: 'changed' }
    }
    const before = cloneValue(found)
    const slots: TemplateSlot[] = before.map((item, orig) => ({ orig, item }))
    const touched = new Set<number>()
    const rows: IrisListCardRow[] = []
    const placed: { slot: TemplateSlot, from: number | null }[] = []
    const refused = (k: number, op: string, text: string): PresetSnapshotRefusal => ({ ok: false, error: `Change ${k + 1} (${op}): ${text}`, reason: 'changed' })
    let added = 0
    for (let k = 0; k < parsed.parsed.length; k++) {
        const change = parsed.parsed[k]
        if (change.op === 'add') {
            const type = change.type as TemplateItemType
            const bad = misfit(type, change.set)
            if (bad !== null) {
                return refused(k, 'add', `a ${type} item cannot take "${bad}" with that value.`)
            }
            let item: JsonValue = templateDefaultItem(type)
            const made = templateSetFields([item], 0, item, change.set)
            if (made.ok === true) {
                item = made.list[0]
            }
            added += 1
            const slot: TemplateSlot = { orig: null, item }
            slots.push(slot)
            const settings = [templateSetting('type', null, type), ...Object.keys(change.set).map((key) => templateSetting(key, null, templateValueText(change.set[key])))]
            rows.push({ op: 'add', name: typeof change.set.name === 'string' ? change.set.name : '', header: templateHeader(item, before.length + added), settings, from: null, to: null })
            placed.push({ slot, from: null })
            continue
        }
        const index = change.index as number
        if (index >= before.length) {
            return refused(k, change.op, `index ${index} is not in the template, which has ${before.length} items.`)
        }
        if (touched.has(index)) {
            return refused(k, change.op, `index ${index} is already the target of another change in this suggestion.`)
        }
        touched.add(index)
        const entry = before[index]
        if (!isObjectEntry(entry) || typeof entry.type !== 'string') {
            return refused(k, change.op, `item ${index} cannot be read.`)
        }
        if (entry.type !== change.type) {
            return refused(k, change.op, `item ${index} is of type ${JSON.stringify(entry.type)}, not ${JSON.stringify(change.type)}. Read the template again.`)
        }
        const slot = slots.find((candidate) => candidate.orig === index)
        if (slot === undefined) {
            return refused(k, change.op, `item ${index} cannot be addressed.`)
        }
        const name = typeof entry.name === 'string' ? entry.name : ''
        const header = templateHeader(entry, index + 1)
        if (change.op === 'delete') {
            slots.splice(slots.indexOf(slot), 1)
            const settings = [...IRIS_TEMPLATE_FIELD_ARGS.filter((key) => templateValueText(entry[key]) !== null).map((key) => templateSetting(key, templateValueText(entry[key]), null))]
            rows.push({ op: 'delete', name, header, settings, from: null, to: null })
            placed.push({ slot, from: index })
            continue
        }
        if (change.op === 'move') {
            const anchor = change.before === null ? null : slots.find((candidate) => candidate.orig === change.before)
            if (change.before !== null) {
                if (change.before >= before.length || change.before === index) {
                    return refused(k, 'move', change.before === index ? '"before" is the moved item itself.' : `"before" ${change.before} is not in the template.`)
                }
                if (anchor === undefined) {
                    return refused(k, 'move', `"before" ${change.before} is an item this suggestion deletes.`)
                }
            }
            slots.splice(slots.indexOf(slot), 1)
            slots.splice(anchor === null || anchor === undefined ? slots.length : slots.indexOf(anchor), 0, slot)
            rows.push({ op: 'move', name, header, settings: [], from: null, to: null })
            placed.push({ slot, from: index })
            continue
        }
        const type = templateItemType(entry)
        if (type === null) {
            return refused(k, 'change', `item ${index} is of a type Iris cannot change.`)
        }
        const bad = misfit(type, change.set)
        if (bad !== null) {
            return refused(k, 'change', `a ${type} item cannot take "${bad}" with that value.`)
        }
        for (const key of Object.keys(change.set)) {
            if (Object.hasOwn(entry, key) && sameJsonValue(entry[key], change.set[key])) {
                return refused(k, 'change', `"${key}" already holds this value.`)
            }
        }
        const made = templateSetFields([entry], 0, entry, change.set)
        if (made.ok === false) {
            return refused(k, 'change', `item ${index} cannot take these settings.`)
        }
        slot.item = made.list[0]
        const settings = Object.keys(change.set).map((key) => templateSetting(key, templateValueText(entry[key]), templateValueText(change.set[key])))
        rows.push({ op: 'change', name, header, settings, from: null, to: null })
        placed.push({ slot, from: index })
    }
    const after = slots.map((slot) => slot.item)
    if (sameJsonValue(after, before)) {
        return { ok: false, error: 'These changes leave the prompt template as it is.', reason: 'changed' }
    }
    // An add shows where it lands, a delete where it was, a move both; the position is final, after every change of the suggestion.
    const finished = rows.map((row, k): IrisListCardRow => {
        const { slot, from } = placed[k]
        const at = slots.indexOf(slot)
        return {
            ...row,
            from: (row.op === 'delete' || row.op === 'move') && from !== null ? templatePlace(from + 1, before.length) : null,
            to: (row.op === 'add' || row.op === 'move') && at >= 0 ? templatePlace(at + 1, after.length) : null,
        }
    })
    proposalSeq += 1
    return {
        ok: true,
        proposal: deepFreeze({
            id: `iris-owned-preset-${proposalSeq}`, tool: IRIS_PRESET_TEMPLATE_TOOL, owner: { k: 'preset', id }, ownerName: presetNameOf(id),
            changes: [{ kind: 'template', before, after, rows: finished }],
        }),
    }
}

/**
 * Rebuilds the frozen proposal of a stored preset item from its stored arguments against the live preset: a parse refusal or a
 * preset no single entry holds is `unusable`, any other refusal (a gated preset, a value that changed) is `changed`.
 */
export function rebuildPresetCard(item: PendingIrisItem, args: unknown): { ok: true, proposal: IrisOwnedProposal } | { ok: false, reason: 'unusable' | 'changed' } {
    if (item.target.k !== 'preset') {
        return { ok: false, reason: 'unusable' }
    }
    const id = item.target.id
    let made: { ok: true, proposal: IrisOwnedProposal } | PresetSnapshotRefusal
    if (item.tool === IRIS_PRESET_REGEX_TOOL) {
        made = snapshotPresetRegex(id, args)
    } else if (item.tool === IRIS_PRESET_TEMPLATE_TOOL) {
        made = snapshotPresetTemplate(id, args)
    } else {
        const parsed = parsePresetFieldArgs(args)
        if (parsed.ok === false) {
            return { ok: false, reason: 'unusable' }
        }
        made = snapshotPresetFields(id, parsed.parsed)
    }
    if (made.ok === true) {
        return made
    }
    return { ok: false, reason: made.reason === 'gone' || made.reason === 'unusable' ? 'unusable' : 'changed' }
}

/** Whether exactly one preset holds `id`. */
export function presetExists(id: string): boolean {
    const presets: unknown = DBState.db.botPresets
    return Array.isArray(presets) && listablePresets(presets, -1).some((item) => item.id === id)
}

/** Whether a template change still holds a list the template path takes: a list at most ten items longer than the one read, and rows to show. */
function templateWritable(change: Extract<IrisOwnedProposal['changes'][number], { kind: 'template' }>): boolean {
    return Array.isArray(change.before) && Array.isArray(change.after) && change.after.length <= change.before.length + IRIS_TEMPLATE_MAX_CHANGES
        && change.rows.length > 0 && change.rows.length <= IRIS_TEMPLATE_MAX_CHANGES && presetValueAllowed(TEMPLATE_PATH, change.after)
}

/**
 * Whether a frozen preset proposal may still be written: only the fourteen fields (each by its own path, with a value the form
 * accepts), the regex list or the prompt template, for a preset exactly one entry holds.
 */
export function presetRefused(proposal: IrisOwnedProposal): boolean {
    if (proposal.owner.k !== 'preset' || !presetExists(proposal.owner.id)) {
        return true
    }
    const regexTool = proposal.tool === IRIS_PRESET_REGEX_TOOL
    const templateTool = proposal.tool === IRIS_PRESET_TEMPLATE_TOOL
    if (proposal.tool !== IRIS_PRESET_TOOL && !regexTool && !templateTool) {
        return true
    }
    return proposal.changes.length === 0 || proposal.changes.some((change) => {
        if (change.kind === 'template') {
            return !templateTool || proposal.changes.length !== 1 || !templateWritable(change)
        }
        if (change.kind === 'list') {
            return !regexTool || change.proposal.list !== 'customscript'
        }
        if (change.kind !== 'field' || regexTool || templateTool || !Object.hasOwn(IRIS_PRESET_FIELDS, change.arg)) {
            return true
        }
        const path = IRIS_PRESET_FIELDS[change.arg as IrisPresetArg]
        return path !== change.path || !isPresetPath(path) || !presetValueAllowed(path, change.after)
    })
}

export type PresetDraft =
    | { ok: true, target: IrisCardTarget, args: Record<string, unknown>, fp: string }
    | PresetRefusal

/** Drafts the card of one preset tool call: resolves the preset, parses the rest of the arguments and reads them against the preset. */
export function draftPresetCard(tool: string, args: unknown): PresetDraft {
    if (!isRecord(args) || typeof args.preset !== 'string' || args.preset === '') {
        return refuse('"preset" is required: the id or name of a preset that app_list (kind preset) returns.')
    }
    const presets: unknown = DBState.db.botPresets
    const active: unknown = DBState.db.botPresetsId
    const resolved = resolvePreset(args.preset, Array.isArray(presets) ? presets : [], typeof active === 'number' && Number.isInteger(active) ? active : -1)
    if (resolved.status === 'none') {
        return refuse('There is no such preset.')
    }
    if (resolved.status === 'ambiguous') {
        return refuse(`Several presets match that name; use the id of one of: ${resolved.ids.slice(0, 20).join(', ')}`)
    }
    const id = resolved.item.id
    const { preset: _preset, ...fields } = args
    let made: { ok: true, proposal: IrisOwnedProposal } | PresetRefusal
    if (tool === IRIS_PRESET_REGEX_TOOL) {
        made = snapshotPresetRegex(id, fields)
    } else if (tool === IRIS_PRESET_TEMPLATE_TOOL) {
        made = snapshotPresetTemplate(id, fields)
    } else {
        const parsed = parsePresetFieldArgs(fields)
        if (parsed.ok === false) {
            return parsed
        }
        made = snapshotPresetFields(id, parsed.parsed)
    }
    if (made.ok === false) {
        return made
    }
    return { ok: true, target: { k: 'preset', id }, args: fields, fp: ownedFpOf(made.proposal) }
}
