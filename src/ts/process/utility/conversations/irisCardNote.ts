import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { DBState } from '../../../stores.svelte'
import { IRIS_PROPOSAL_FIELDS, irisFieldLabel, type IrisProposalArg } from '../../../iris/irisProposal'
import { noteName } from '../../../iris/irisListProposal'
import { lifecycleSubjectState } from '../../../iris/irisLifecycleState'
import { getSavedConversation } from './conversationStore'
import { IRIS_CREATE_TOOL, IRIS_DELETE_TOOL, readIrisCardShapes, type DecidedIrisItem } from './irisCards'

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
            const state = lifecycleSubjectState(item, DBState.db.characters ?? [])
            if (item.tool === IRIS_CREATE_TOOL) {
                return fillLang(state === 'trashed' ? language.iris.noteCreateTrashed : language.iris.noteCreated, { name })
            }
            return fillLang(state === 'listed' ? language.iris.noteDeleteRestored : language.iris.noteDeleted, { name })
        }
        case 'discarded': return item.tool === IRIS_CREATE_TOOL ? language.iris.noteCreateDiscarded : fillLang(language.iris.noteDeleteDiscarded, { name })
        case 'stale':
        case 'partial':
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
