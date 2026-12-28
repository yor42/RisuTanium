import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { DBState } from '../../../stores.svelte'
import { IRIS_PROPOSAL_FIELDS, irisFieldLabel, type IrisProposalArg } from '../../../iris/irisProposal'
import { settingLabels } from '../../../iris/irisSettingText'
import { noteName } from '../../../iris/irisListProposal'
import { lifecycleSubjectState } from '../../../iris/irisLifecycleState'
import { undoStateOf } from '../../../iris/irisUndoState'
import { getSavedConversation } from './conversationStore'
import { IRIS_CREATE_TOOL, IRIS_DELETE_TOOL, IRIS_MODULE_TOOL, IRIS_MODULE_TOOLS, IRIS_OWNED_TOOLS, IRIS_PRESET_TOOLS, IRIS_SETTINGS_TOOL, readIrisCardShapes, type DecidedIrisItem } from './irisCards'

/** The most lines one turn's note holds, and the most the note of compacted turns adds after the summary (as the reminder note). */
const COMPACTED_NOTE_MAX_LINES = 3

/**
 * The outcome note of suggestion cards (request only): what the model is told about the suggestions it made. It is derived at
 * each request from the stored turns, never stored, never shown and never part of a summary request. Labels follow the current
 * language and are built from `parts`; the character's name is read live and cut to one line. Loaded only by dynamic import,
 * and only when some earlier turn holds an `irisCards` member.
 */

export interface IrisCardNoteSources {
    conversationId: string
    /** The ids of the turns before this send, in order. */
    priorIds: readonly string[]
    /** The id of the last turn the summary covers, or null. */
    through: string | null
}

export interface IrisCardNotes {
    /** The note of each turn after the compaction point, by turn id; a turn without a note has no entry. */
    byTurn: Map<string, string>
    /** At most three lines for cards on turns the summary covers; empty when there are none. */
    afterSummary: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The labels of a decided item's `parts`, in the current language. */
export function irisCardLabels(item: DecidedIrisItem): string[] {
    const parts: Record<string, unknown> = item.parts
    if (Array.isArray(parts.fields)) {
        const labels: string[] = []
        for (const field of parts.fields as unknown[]) {
            if (!isRecord(field) || typeof field.arg !== 'string' || !Object.hasOwn(IRIS_PROPOSAL_FIELDS, field.arg)) {
                continue
            }
            const path = IRIS_PROPOSAL_FIELDS[field.arg as IrisProposalArg]
            labels.push(irisFieldLabel(path, typeof field.language === 'string' ? field.language : undefined))
        }
        return labels
    }
    const count = typeof parts.count === 'number' ? parts.count : 0
    if (parts.list === 'globalLore') {
        return [fillLang(language.iris.hybridPartsLore, { count })]
    }
    if (parts.list === 'customscript') {
        return [fillLang(language.iris.hybridPartsRegex, { count })]
    }
    if (parts.list === 'alternateGreetings') {
        return [fillLang(language.iris.hybridPartsGreetings, { count })]
    }
    const labels: string[] = []
    if (parts.lua === true) {
        labels.push(language.iris.scriptLua)
    }
    if (count > 0) {
        labels.push(fillLang(language.iris.hybridPartsScript, { count }))
    }
    return labels
}

/** The character's name now, as one safe line. */
function nameOf(chaId: string): string {
    const found = (DBState.db.characters ?? []).find((slot) => slot?.chaId === chaId)
    return noteName(typeof found?.name === 'string' ? found.name : '', language.iris.scriptUnnamed)
}

/** What a decided delete or new-character item says; a created character is named by the `chaId` its `parts` hold. */
function lifecycleOutcomeText(item: DecidedIrisItem): string | null {
    const created = typeof item.parts.created === 'string' ? item.parts.created : ''
    const name = item.tool === IRIS_CREATE_TOOL ? nameOf(created) : item.target.k === 'character' ? nameOf(item.target.id) : noteName('', language.iris.scriptUnnamed)
    switch (item.outcome) {
        case 'applied': {
            // The live library state of the subject, so an Undo or a manual trash or restore shows without a stored change.
            // A subject no longer in the library has no name to show, so its text carries none (decided items store no name).
            const state = lifecycleSubjectState(item, DBState.db.characters ?? [])
            if (item.tool === IRIS_CREATE_TOOL) {
                if (state === 'gone' || created === '') {
                    return language.iris.noteCreatedGone
                }
                return fillLang(state === 'trashed' ? language.iris.noteCreateTrashed : language.iris.noteCreated, { name })
            }
            if (state === 'gone') {
                return language.iris.noteDeletedGone
            }
            return fillLang(state === 'listed' ? language.iris.noteDeleteRestored : language.iris.noteDeleted, { name })
        }
        case 'discarded': {
            if (item.tool === IRIS_CREATE_TOOL) {
                return language.iris.noteCreateDiscarded
            }
            const target = item.target.k === 'character' ? item.target.id : ''
            if (!(DBState.db.characters ?? []).some((slot) => slot?.chaId === target)) {
                return language.iris.noteDeleteDiscardedGone
            }
            return fillLang(language.iris.noteDeleteDiscarded, { name })
        }
        case 'stale':
        case 'partial':
        case 'failed':
        case 'unusable':
            return language.iris.proposalFailed
        case 'not-open':
            return null
    }
}

/** The labels of a decided module or preset item's `parts`, in the current language. */
function studioOwnedLabels(item: DecidedIrisItem): string[] {
    const parts: Record<string, unknown> = item.parts
    if (typeof parts.list === 'string') {
        const count = typeof parts.count === 'number' ? parts.count : 0
        if (parts.list === 'promptTemplate') {
            return [`${language.promptTemplate} (${count})`]
        }
        return [fillLang(parts.list === 'globalLore' ? language.iris.hybridPartsLore : language.iris.hybridPartsRegex, { count })]
    }
    const wording: Record<string, string> = item.tool === IRIS_MODULE_TOOL
        ? { name: language.name, description: language.description, backgroundEmbedding: language.backgroundHTML, customModuleToggle: language.customPromptTemplateToggle }
        : {
            name: language.name, temperature: language.temperature, maxContext: language.maxContextSize, maxResponse: language.maxResponseSize,
            frequencyPenalty: language.frequencyPenalty, PresensePenalty: language.presensePenalty, top_p: language.studioPresetTopP,
            top_k: language.studioPresetTopK, repetition_penalty: language.studioPresetRepetitionPenalty, min_p: language.studioPresetMinP,
            top_a: language.studioPresetTopA, mainPrompt: language.mainPrompt, jailbreak: language.jailbreakPrompt, globalNote: language.globalNote,
        }
    const labels: string[] = []
    const given: unknown = item.tool === IRIS_MODULE_TOOL ? parts.module : parts.preset
    for (const arg of Array.isArray(given) ? given as unknown[] : []) {
        if (typeof arg === 'string' && Object.hasOwn(wording, arg)) {
            labels.push(wording[arg])
        }
    }
    return labels
}

/** The labels of a decided settings, persona, module or preset item's `parts`, in the current language. */
function ownedLabels(item: DecidedIrisItem): string[] {
    if (IRIS_MODULE_TOOLS.includes(item.tool) || IRIS_PRESET_TOOLS.includes(item.tool)) {
        return studioOwnedLabels(item)
    }
    const parts: Record<string, unknown> = item.parts
    const labels: string[] = []
    if (item.tool === IRIS_SETTINGS_TOOL) {
        const wording: Record<string, string> = settingLabels()
        for (const key of Array.isArray(parts.keys) ? parts.keys as unknown[] : []) {
            if (typeof key === 'string' && Object.hasOwn(wording, key)) {
                labels.push(wording[key])
            }
        }
        const modules = (typeof parts.on === 'number' ? parts.on : 0) + (typeof parts.off === 'number' ? parts.off : 0)
        if (modules > 0) {
            labels.push(fillLang(language.iris.hybridPartsModules, { count: modules }))
        }
        return labels
    }
    const wording: Record<string, string> = { name: language.name, description: language.description, note: language.note }
    for (const arg of Array.isArray(parts.persona) ? parts.persona as unknown[] : []) {
        if (typeof arg === 'string' && Object.hasOwn(wording, arg)) {
            labels.push(wording[arg])
        }
    }
    return labels
}

/** The name a settings or persona item is about now: the settings label, or the persona's shown name (the mirror's for the selected one) cut to one line. */
function ownedNameOf(item: DecidedIrisItem): string {
    if (item.target.k === 'module' || item.target.k === 'preset') {
        const id = item.target.id
        const rows: unknown = item.target.k === 'module' ? DBState.db.modules : DBState.db.botPresets
        const found: unknown = Array.isArray(rows) ? rows.find((row) => typeof row === 'object' && row !== null && (row as { id?: unknown }).id === id) : undefined
        const name: unknown = typeof found === 'object' && found !== null ? (found as { name?: unknown }).name : undefined
        return noteName(typeof name === 'string' ? name : '', language.iris.scriptUnnamed)
    }
    if (item.target.k !== 'persona') {
        return language.iris.ownedSettingsName
    }
    const db = DBState.db
    const list: unknown = db.personas
    const index = Array.isArray(list) ? list.findIndex((entry) => typeof entry === 'object' && entry !== null && (entry as { id?: unknown }).id === (item.target as { id: string }).id) : -1
    const shown: unknown = index < 0 ? '' : index === db.selectedPersona ? db.username : (list as { name?: unknown }[])[index]?.name
    return noteName(typeof shown === 'string' ? shown : '', language.iris.scriptUnnamed)
}

/** What a decided settings, persona, module or preset item says; an applied one whose old values are all back says so. The other lines are the ones the field cards use. */
function ownedOutcomeText(item: DecidedIrisItem): string | null {
    const name = ownedNameOf(item)
    const fields = ownedLabels(item).join(', ')
    switch (item.outcome) {
        case 'applied': return fillLang(undoStateOf(item) === 'back' ? language.iris.noteChangedBack : language.iris.noteApplied, { name, fields })
        case 'discarded': return fillLang(language.iris.noteDiscarded, { name, fields })
        case 'stale': return fillLang(language.iris.assistantProposalStale, { fields })
        case 'partial': return fillLang(language.iris.proposalPartial, { fields })
        case 'failed':
        case 'unusable':
            return language.iris.proposalFailed
        case 'not-open':
            return null
    }
}

/** What one decided item says, in the current language; null when it says nothing (not-open). The card list shows it and the note carries it. */
export function irisCardOutcomeText(item: DecidedIrisItem): string | null {
    if (item.tool === IRIS_DELETE_TOOL || item.tool === IRIS_CREATE_TOOL) {
        return lifecycleOutcomeText(item)
    }
    if (IRIS_OWNED_TOOLS.includes(item.tool)) {
        return ownedOutcomeText(item)
    }
    if (item.target.k !== 'character') {
        return null
    }
    const name = nameOf(item.target.id)
    const fields = irisCardLabels(item).join(', ')
    switch (item.outcome) {
        case 'applied': return fillLang(language.iris.noteApplied, { name, fields })
        case 'discarded': return fillLang(language.iris.noteDiscarded, { name, fields })
        case 'stale': return fillLang(language.iris.assistantProposalStale, { fields })
        case 'partial': return fillLang(language.iris.proposalPartial, { fields })
        case 'failed':
        case 'unusable':
            return language.iris.proposalFailed
        case 'not-open':
            return null
    }
}

/** The `[Note]` line of one decided item, or null when it says nothing to the model. */
export function irisCardNoteLine(item: DecidedIrisItem): string | null {
    const text = irisCardOutcomeText(item)
    return text === null ? null : `[Note] ${text}`
}

/** The notes of one request, from the stored turns found by id. A member this build cannot read gives no note. */
export function irisCardNotes(sources: IrisCardNoteSources): IrisCardNotes {
    const notes: IrisCardNotes = { byTurn: new Map(), afterSummary: '' }
    const stored = getSavedConversation(sources.conversationId)?.turns
    const coveredTo = sources.through === null ? -1 : sources.priorIds.indexOf(sources.through)
    const compacted: string[] = []
    sources.priorIds.forEach((id, index) => {
        const turn = stored?.find((candidate) => candidate.id === id && candidate.role === 'assistant')
        const read = turn === undefined ? null : readIrisCardShapes(turn)
        if (read === null || read.kind !== 'items') {
            return
        }
        const lines: string[] = []
        for (const shape of read.items) {
            const line = shape.kind === 'decided' ? irisCardNoteLine(shape.item) : null
            if (line !== null) {
                lines.push(line)
            }
        }
        const kept = lines.slice(0, COMPACTED_NOTE_MAX_LINES)
        if (kept.length === 0) {
            return
        }
        if (index <= coveredTo) {
            compacted.push(...kept)
        } else {
            notes.byTurn.set(id, kept.join('\n'))
        }
    })
    notes.afterSummary = compacted.slice(-COMPACTED_NOTE_MAX_LINES).join('\n')
    return notes
}
