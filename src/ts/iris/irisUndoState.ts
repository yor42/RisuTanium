/**
 * Where an applied settings, persona or preset card with a stored old value stands against the live values. There is no stored
 * "undone" mark: the card compares each time. Display and the Undo check only; nothing is written. Reads the Studio preset
 * adapter, so the settings and persona Apply never import this module statically. The card note imports it statically, so it
 * must not import the settings proposal, whose model reads load the plugin and character graph.
 */
import { DBState } from '../stores.svelte'
import { IRIS_PERSONA_TOOL, IRIS_SETTINGS_TOOL, type DecidedIrisItem } from '../process/utility/conversations/irisCards'
import { personaFactsAt } from '../process/mcp/appdata/appDataAdmit'
import { presetRegexRows, presetStateOf, readPresetField } from '../studio/edit/presetTarget'
import { IRIS_PRESET_FIELDS, settingReading, type IrisPersonaArg, type IrisPresetArg, type IrisScalarSettingKey } from './irisOwnedKind'
import { soleHolderIndex } from './irisPersonaProposal'
import { readUndo, undoFingerprint, type IrisUndoChange } from './irisUndoRecord'

/**
 * `offered`: every changed value is what the card applied. `back`: every one is the old value. `moved`: anything else (a later
 * edit, only some values match, or the persona or preset is gone or its id held twice).
 */
export type IrisUndoState = 'not-kept' | 'offered' | 'back' | 'moved'

type Match = { applied: boolean, old: boolean }

const NEITHER: Match = { applied: false, old: false }

/** A live value that may be absent, compared with a `value` change. */
function matchValue(change: Extract<IrisUndoChange, { k: 'value' }>, live: { had: true, value: unknown } | { had: false }): Match {
    if (!live.had) {
        return { applied: false, old: !change.had }
    }
    return { applied: undoFingerprint(live.value) === change.now, old: change.had && live.value === change.old }
}

function matchSettings(change: IrisUndoChange): Match {
    if (change.k === 'module') {
        const list: unknown = DBState.db.enabledModules
        if (!Array.isArray(list)) {
            return NEITHER
        }
        const on = list.includes(change.id)
        return { applied: on === !change.old, old: on === change.old }
    }
    return change.k === 'value' ? matchValue(change, settingReading(DBState.db, change.key as IrisScalarSettingKey)) : NEITHER
}

function matchPersona(id: string, change: IrisUndoChange): Match {
    const index = soleHolderIndex(id)
    const facts = index < 0 ? null : personaFactsAt(DBState.db, index)
    if (facts === null || change.k !== 'value') {
        return NEITHER
    }
    return matchValue(change, { had: true, value: facts[change.key as IrisPersonaArg] })
}

function matchPreset(id: string, change: IrisUndoChange): Match {
    if (presetStateOf(id) === null || change.k === 'module') {
        return NEITHER
    }
    if (change.k === 'value') {
        const reading = readPresetField(id, IRIS_PRESET_FIELDS[change.key as IrisPresetArg])
        return reading.had === 'foreign' ? NEITHER : matchValue(change, reading)
    }
    let list: unknown
    if (change.key === 'regex') {
        list = presetRegexRows(id)
    } else {
        const reading = readPresetField(id, 'presetPromptTemplate')
        list = reading.had === true ? reading.value : undefined
    }
    if (!Array.isArray(list)) {
        return NEITHER
    }
    const fingerprint = undoFingerprint(list)
    return { applied: fingerprint === change.now, old: fingerprint === change.old }
}

function matchOf(item: DecidedIrisItem, change: IrisUndoChange): Match {
    try {
        if (item.tool === IRIS_SETTINGS_TOOL) {
            return matchSettings(change)
        }
        if (item.tool === IRIS_PERSONA_TOOL) {
            return item.target.k === 'persona' ? matchPersona(item.target.id, change) : NEITHER
        }
        return item.target.k === 'preset' ? matchPreset(item.target.id, change) : NEITHER
    } catch {
        return NEITHER
    }
}

/** The state of `item` now, or null when it is not an applied card of the five tools with a readable record. */
export function undoStateOf(item: DecidedIrisItem): IrisUndoState | null {
    const record = readUndo(item)
    if (record === null) {
        return null
    }
    if (record === 'not-kept') {
        return 'not-kept'
    }
    const matches = record.changes.map((change) => matchOf(item, change))
    if (matches.every((match) => match.applied)) {
        return 'offered'
    }
    return matches.every((match) => match.old) ? 'back' : 'moved'
}
