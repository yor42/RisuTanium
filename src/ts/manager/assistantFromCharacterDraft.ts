import { language } from '../../lang'
import type { ColdCopyOutcome } from '../process/coldCharacterRestore'
import { namedRestoreFailureText, restoreFailureName } from '../process/coldRestoreText'
import { composePersona, mapCharacterToAssistant, normalizeStateName, type CharacterSource, type ImageCandidate, type PersonaPart } from '../process/utility/assistants/assistantFromCharacter'
import { MAX_ASSISTANT_STATE_IMAGES } from '../process/utility/assistants/assistantModel'
import type { SnapshotSelection } from '../process/utility/assistants/assistantSnapshotCreate'
import { applyCharacterDefaults } from '../storage/characterDefaults'
import type { character, groupChat } from '../storage/database.svelte'
import { DBState } from '../stores.svelte'

/**
 * The preview of an assistant made from a character: the editable draft, and the pure rules that read a source, build the draft
 * and turn it into the engine's selection. The draft holds copies of strings only, never the source character, so the read copy
 * or imported card is dropped once it is mapped.
 */

type Slot = character | groupChat

export type DraftCandidate = ImageCandidate & {
    /** Whether the image is selected as a status image. */
    on: boolean
    /** The editable status name; starts as the proposed name. */
    label: string
}

export interface FromCharacterDraft {
    /** Where the preview was opened from: Back from a grid entry goes straight to the list. */
    entry: 'manager' | 'grid'
    /** The source character's own name, for the heading. */
    sourceName: string
    /** The assistant's name. */
    name: string
    parts: PersonaPart[]
    portrait: ImageCandidate | null
    iconOn: boolean
    candidates: DraftCandidate[]
}

export type StateNameProblem = 'empty' | 'unusable' | 'duplicate'

export type SourceRead = { ok: true, source: CharacterSource } | { ok: false, text: string }

export interface SourceReadDeps {
    readCold(stub: Slot): Promise<ColdCopyOutcome>
}

/** A library entry an assistant can be made from: a character (live or archived, private or not) that is not trashed. */
export function isLibrarySource(slot: Slot | null | undefined): slot is character {
    return slot !== null && slot !== undefined && slot.type !== 'group' && !slot.trashTime
}

export function librarySources(): character[] {
    return DBState.db.characters.filter(isLibrarySource)
}

export function findLibrarySource(chaId: string): character | undefined {
    return librarySources().find((slot) => slot.chaId === chaId)
}

/** Whether slot is a cold-storage stub: its character is read from the archive, not held in the list. */
export function isArchivedSource(slot: Slot): boolean {
    return typeof slot.coldstorage === 'string' && slot.coldstorage !== ''
}

async function readColdCopy(stub: Slot): Promise<ColdCopyOutcome> {
    const { readColdCharacterCopy } = await import('../process/coldCharacterRestore')
    return readColdCharacterCopy(stub)
}

/**
 * The character to map for one library slot. A live slot is returned as it is. An archived slot is read as an independent
 * copy: nothing is restored or installed, nothing is marked for save and the slot is never touched.
 */
export async function readLibrarySource(slot: Slot, deps: SourceReadDeps = { readCold: readColdCopy }): Promise<SourceRead> {
    if (!isArchivedSource(slot)) {
        return { ok: true, source: slot }
    }
    let outcome: ColdCopyOutcome
    try {
        outcome = await deps.readCold(slot)
    }
    catch (error) {
        outcome = { status: 'unreadable', error }
    }
    if (outcome.status === 'ok') {
        const copy = applyCharacterDefaults(outcome.character)
        if (copy.type === 'group') {
            return { ok: false, text: language.charBulkSkipGroup }
        }
        return { ok: true, source: copy }
    }
    const reason = outcome.status === 'unreadable' ? outcome.kind ?? 'unreadable' : outcome.status
    return { ok: false, text: namedRestoreFailureText(restoreFailureName(slot), reason) }
}

/** The draft for `source`: the first usable emotion images (up to the limit) start selected and assets start off. */
export function draftFromCharacter(source: CharacterSource, entry: FromCharacterDraft['entry']): FromCharacterDraft {
    const mapping = mapCharacterToAssistant(source)
    let selected = 0
    const candidates = mapping.states.map((state): DraftCandidate => {
        const on = state.origin === 'emotion' && state.status.ok && selected < MAX_ASSISTANT_STATE_IMAGES
        if (on) {
            selected++
        }
        return { ...state, status: { ...state.status }, on, label: state.name }
    })
    return {
        entry,
        sourceName: mapping.name,
        name: mapping.name,
        parts: mapping.persona.map((part) => ({ ...part })),
        portrait: mapping.portrait === null ? null : { ...mapping.portrait, status: { ...mapping.portrait.status } },
        iconOn: mapping.portrait !== null && mapping.portrait.status.ok,
        candidates,
    }
}

export function selectedCount(draft: FromCharacterDraft): number {
    return draft.candidates.filter((candidate) => candidate.on).length
}

/** What is wrong with the status name of candidate `index`, judged against the other selected candidates; null when it is fine. */
export function stateNameProblem(draft: FromCharacterDraft, index: number): StateNameProblem | null {
    const label = draft.candidates[index]?.label ?? ''
    if (label.trim() === '') {
        return 'empty'
    }
    const name = normalizeStateName(label)
    if (name === null) {
        return 'unusable'
    }
    const clash = draft.candidates.some((other, at) => at !== index && other.on && normalizeStateName(other.label) === name)
    return clash ? 'duplicate' : null
}

export function canCreate(draft: FromCharacterDraft): boolean {
    if (selectedCount(draft) > MAX_ASSISTANT_STATE_IMAGES) {
        return false
    }
    return draft.candidates.every((candidate, index) => !candidate.on || stateNameProblem(draft, index) === null)
}

/** The engine's selection for the draft: the composed persona, the portrait when it is on, and the selected images by name. */
export function selectionOf(draft: FromCharacterDraft, presetId: string): SnapshotSelection {
    return {
        presetId,
        name: draft.name,
        persona: composePersona(draft.parts),
        icon: draft.iconOn && draft.portrait !== null ? draft.portrait.key : null,
        states: draft.candidates
            .filter((candidate) => candidate.on)
            .map((candidate) => ({ name: normalizeStateName(candidate.label) ?? candidate.label, key: candidate.key })),
    }
}
