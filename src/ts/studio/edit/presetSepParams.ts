// The Studio side of a preset's separate parameters: what the form shows of each purpose (`sepParamsView`), how a stored
// number reads on a slider (`sepDisplayNumber`), and the three session builders the form runs through the history service's
// multi-op entry: the mode step (`modeStepBuild`), the import of a block file (`importBuild`) and the export text. Every decision
// of a builder is taken inside the builder call, from a plain copy the adapter reads at that moment, so nothing a stale view
// held can overwrite a block that changed meanwhile. The mode change itself is classic's own `setTaskMode`, run on that copy
// and never re-implemented here; the copy is never stored, only the ops that reproduce it.

import { getModelInfo } from '../../model/modellist'
import {
    clampForStudio,
    NULL_SENDS_ZERO,
    SEP_PARAM_ROWS,
    SEP_PURPOSES,
    sepPurposeModel,
    type SepNumberKey,
    type SepParamsParsed,
    type SepPurpose,
    type SepRow,
    type SepRowKey,
    type SepTaskPurpose,
} from '../../setting/separateParamBlocks'
import type { JsonValue } from '../../storage/blockFrame'
import type { SeparateParameters } from '../../storage/database.svelte'
import { toPlainJson } from '../../storage/store2/codec/normalize'
import { BLOCK_PARAMETERS, effectiveTaskModes, setTaskMode, TASK_KEYS, type TaskMode, type TaskModes } from '../../storage/taskParameterModes'
import { DBState } from '../../stores.svelte'
import { fieldValueEquals, type FieldValue, type LiveReader, type Op, type WriteOp } from '../history/historyModel'
import { PRESET_FIELDS, PRESET_SEP_MODES_PATH, type PresetFieldPath } from './presetFields'
import { presetModeRecord, readPresetField } from './presetTarget'
import type { SessionTarget } from './sessionAdapters'
import type { EditBuildResult } from './studioSetters'

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFieldPath(path: string): path is PresetFieldPath {
    return Object.hasOwn(PRESET_FIELDS, path)
}

const PASCAL = (key: string): string => key.split('_').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('')

// The path of one purpose's value row: `presetSepParam<Purpose><Key>`, looked up in the table, so a name the table does not
// hold is a programming error and never a silent miss.
export function sepValuePath(purpose: SepPurpose, key: SepRowKey): PresetFieldPath {
    const entry = SEP_PURPOSES.find((candidate) => candidate.purpose === purpose)
    const path = `presetSepParam${entry?.pathName ?? ''}${PASCAL(key)}`
    if (!isFieldPath(path)) {
        throw new Error(`No separate parameter row ${path}`)
    }
    return path
}

const AUX_MODEL_PATH: Readonly<Record<SepTaskPurpose, PresetFieldPath>> = {
    memory: 'presetAuxMemory',
    emotion: 'presetAuxEmotion',
    translate: 'presetAuxTranslate',
    otherAx: 'presetAuxOtherAx',
}

function textRead(id: string, path: PresetFieldPath): string {
    const read = readPresetField(id, path)
    return read.had === true && typeof read.value === 'string' ? read.value : ''
}

// The model a purpose's rows are judged against, for the edited preset: its own slot model, else its sub model, else the
// working sub model; `overrides` is the literal.
function purposeModelOf(id: string, purpose: SepPurpose): string {
    if (purpose === 'overrides') {
        return sepPurposeModel(purpose, null, '')
    }
    const subRead = readPresetField(id, 'presetSubModel')
    const sub = subRead.had === true && typeof subRead.value === 'string' ? subRead.value : DBState.db.subModel
    return sepPurposeModel(purpose, { [purpose]: textRead(id, AUX_MODEL_PATH[purpose]) }, sub)
}

export interface SepPurposeView {
    purpose: SepPurpose
    model: string
    // The purpose's block as the preset holds it (a plain copy), or null when it is not a plain object.
    block: SeparateParameters | null
    // The rows shown for the purpose, in classic order: none while the purpose is hidden.
    rows: readonly SepRow[]
}

export interface SepTaskView extends SepPurposeView {
    purpose: SepTaskPurpose
    // `effectiveTaskModes` of the preset's plain copy.
    mode: TaskMode
}

export interface SepParamsView {
    modes: TaskModes
    tasks: readonly SepTaskView[]
    // The `overrides` rows: only while the preset's flag is on.
    overrides: SepPurposeView | null
}

function blockOf(container: unknown, purpose: SepPurpose): SeparateParameters | null {
    if (!isPlainObject(container)) {
        return null
    }
    const stored = container[purpose]
    return isPlainObject(stored) ? stored : null
}

function visibleRows(model: string, block: SeparateParameters): readonly SepRow[] {
    const info = getModelInfo(model)
    return SEP_PARAM_ROWS.filter((row) => row.visible(info, block))
}

// What the form shows of a preset. The mode of a task is `effectiveTaskModes` of the plain copy, never the pair path's reading.
// A task's rows show only while its mode is `own` and its block is a plain object; the preset is gone when this is null.
export function sepParamsView(id: string): SepParamsView | null {
    const found = presetModeRecord(id)
    if (found === null) {
        return null
    }
    const { record } = found
    const modes = effectiveTaskModes(record)
    const container: unknown = record.seperateParameters
    const tasks: SepTaskView[] = TASK_KEYS.map((purpose) => {
        const model = purposeModelOf(id, purpose)
        const block = blockOf(container, purpose)
        const rows = modes[purpose] === 'own' && block !== null ? visibleRows(model, block) : []
        return { purpose, mode: modes[purpose], model, block, rows }
    })
    let overrides: SepPurposeView | null = null
    if (Boolean(record.seperateParametersEnabled)) {
        const stored = isPlainObject(container) ? container.overrides : undefined
        // An absent map is an empty one (the first write creates it); a map that is not a plain object shows nothing.
        const block: SeparateParameters | null = stored === undefined ? {} : isPlainObject(stored) ? stored : null
        overrides = { purpose: 'overrides', model: 'overrides', block, rows: block === null ? [] : visibleRows('overrides', block) }
    }
    return { modes, tasks, overrides }
}

// ---- Number display (Q4) ---------------------------------------------------------------------------------------------

// `off`: the slider is off; `on`: it shows the value; `none`: a segmented control with no option selected; `foreign`: the stored
// value is of another type than the row and shows the foreign-value note.
export type SepDisplay = { kind: 'off' } | { kind: 'on'; value: number } | { kind: 'none' } | { kind: 'foreign' }

const SEGMENTED_KEYS: readonly SepNumberKey[] = ['reasoning_effort', 'verbosity']

// How a stored number reads on its control. A slider reads `-1000` or an absent value as off; a stored `null` is on at 0 for the
// scaled keys (a request sends it as 0) and off for every other slider key (a request skips it). A segmented control with no
// number selects no option, and a `null` there is a foreign value.
export function sepDisplayNumber(key: SepNumberKey, read: FieldValue): SepDisplay {
    const segmented = SEGMENTED_KEYS.includes(key)
    if (read.had === false) {
        return segmented ? { kind: 'none' } : { kind: 'off' }
    }
    if (read.had === true) {
        if (typeof read.value !== 'number') {
            return { kind: 'foreign' }
        }
        return !segmented && read.value === -1000 ? { kind: 'off' } : { kind: 'on', value: read.value }
    }
    if (read.value === null && !segmented) {
        return NULL_SENDS_ZERO.includes(key) ? { kind: 'on', value: 0 } : { kind: 'off' }
    }
    return { kind: 'foreign' }
}

// ---- Builders --------------------------------------------------------------------------------------------------------

function writesOf(ops: readonly Op[]): WriteOp[] {
    const writes: WriteOp[] = []
    for (const op of ops) {
        if (op.op === 'set') {
            writes.push({ op: 'set', path: op.path, value: op.after })
        }
    }
    return writes
}

function afterOfNumber(value: unknown): FieldValue {
    if (typeof value === 'number') {
        return { had: true, value }
    }
    const plain = toPlainJson(value)
    return plain === undefined ? { had: false } : { had: 'foreign', value: plain }
}

// The mode step: setting one task to `mode`. It writes only when the chosen mode differs from the one shown (the plain copy's
// `effectiveTaskModes`); then `setTaskMode` runs on the copy, and the step is the copied keys of the task's block in
// `BLOCK_PARAMETERS` order (when the block was empty and the mode is `own`), then the one pair op last, so a newly created
// block key precedes a newly created `taskModes` as the oracle's stores do. The step is never coalesced.
export function modeStepBuild(task: SepTaskPurpose, mode: TaskMode): (live: LiveReader, target: SessionTarget) => EditBuildResult {
    return (live, target) => {
        const found = presetModeRecord(target.id)
        if (found === null) {
            return { ok: false, reason: 'precondition' }
        }
        const { record, source } = found
        if (effectiveTaskModes(record)[task] === mode) {
            return { ok: false, reason: 'unchanged' }
        }
        const priorContainer: unknown = record.seperateParameters
        const priorBlock = isPlainObject(priorContainer) ? priorContainer[task] : undefined
        const copies = mode === 'own' && (!isPlainObject(priorBlock) || Object.keys(priorBlock).length === 0)
        const priorPair = live.field(PRESET_SEP_MODES_PATH)
        setTaskMode(record, task, mode, { copyIntoEmpty: source })
        const ops: Op[] = []
        const block = blockOf(record.seperateParameters, task)
        if (copies && block !== null) {
            for (const key of BLOCK_PARAMETERS) {
                if (Object.hasOwn(block, key)) {
                    const path = sepValuePath(task, key)
                    ops.push({ op: 'set', path, before: live.field(path), after: afterOfNumber(block[key]) })
                }
            }
        }
        const modes = toPlainJson(record.seperateParameters.taskModes)
        if (modes === undefined) {
            return { ok: false, reason: 'precondition' }
        }
        const pairValue: JsonValue = { taskModes: modes, flag: Boolean(record.seperateParametersEnabled) }
        ops.push({ op: 'set', path: PRESET_SEP_MODES_PATH, before: priorPair, after: { had: 'foreign', value: pairValue } })
        if (ops.every((op) => op.op === 'set' && fieldValueEquals(op.before, op.after))) {
            return { ok: false, reason: 'unchanged' }
        }
        return { ok: true, label: { kind: 'field', field: PRESET_SEP_MODES_PATH }, ops, writes: writesOf(ops), coalesceKey: null, pageFm: null }
    }
}

// The import of a parsed block file into one task's block (the file is validated by `parseSepParamsFile` first). The target
// is re-checked at write time: the preset resolves, the purpose is a task whose mode is `own` and whose block is a plain
// object. Ops cover the fifteen row keys only, in classic row order: a key of the file becomes a `set` (a number or string
// as a value, `null` as a foreign `null`, clamped for the purpose's model unless it is `null`), a key the stored block holds
// and the file lacks is deleted, and an op that equals the reading is dropped. `outputImageModal` and every stored key
// without a row stay untouched, and the pair is never named, so the mode and the flag stay.
export function importBuild(purpose: SepTaskPurpose, parsed: SepParamsParsed): (live: LiveReader, target: SessionTarget) => EditBuildResult {
    return (live, target) => {
        if (!TASK_KEYS.includes(purpose)) {
            return { ok: false, reason: 'precondition' }
        }
        const found = presetModeRecord(target.id)
        if (found === null) {
            return { ok: false, reason: 'precondition' }
        }
        const { record } = found
        const stored = blockOf(record.seperateParameters, purpose)
        if (effectiveTaskModes(record)[purpose] !== 'own' || stored === null) {
            return { ok: false, reason: 'precondition' }
        }
        const info = getModelInfo(purposeModelOf(target.id, purpose))
        const ops: Op[] = []
        for (const row of SEP_PARAM_ROWS) {
            const path = sepValuePath(purpose, row.key)
            const before = live.field(path)
            let after: FieldValue
            if (Object.hasOwn(parsed.values, row.key)) {
                const clamped = clampForStudio(row.key, parsed.values[row.key], info)
                if (clamped === null) {
                    after = { had: 'foreign', value: null }
                } else if (typeof clamped === 'number' || typeof clamped === 'string') {
                    after = { had: true, value: clamped }
                } else {
                    continue
                }
            } else if (Object.hasOwn(stored, row.key)) {
                after = { had: false }
            } else {
                continue
            }
            if (!fieldValueEquals(before, after)) {
                ops.push({ op: 'set', path, before, after })
            }
        }
        if (ops.length === 0) {
            return { ok: false, reason: 'unchanged' }
        }
        const first = ops[0]
        return { ok: true, label: { kind: 'field', field: first.op === 'set' ? first.path : PRESET_SEP_MODES_PATH }, ops, writes: writesOf(ops), coalesceKey: null, pageFm: null }
    }
}

// The file text of one task's block: the block only (never `taskModes`), as classic writes it. Null when the preset is gone, the
// task is not `own`, or its block is not a plain object.
export function exportText(id: string, purpose: SepTaskPurpose): string | null {
    const found = presetModeRecord(id)
    if (found === null || effectiveTaskModes(found.record)[purpose] !== 'own') {
        return null
    }
    const block = blockOf(found.record.seperateParameters, purpose)
    return block === null ? null : JSON.stringify(block, null, 2)
}
