/**
 * An Iris suggestion for the open character: the model's arguments are parsed, then read against the stored values into
 * one frozen proposal that the card shows and Apply writes. Nothing here writes. Loaded only by dynamic import, so the
 * Studio history graph stays out of the static Iris and MCP graph.
 */
import { language } from 'src/lang'
import type { character } from '../storage/database.svelte'
import { createLiveReader, isRestrictedCharacter } from '../studio/edit/studioSetters'
import { languageName, notesLanguages, parseNote, withLanguageBody } from '../studio/edit/creatorNotesLanguages'
import { factsOf, fieldLabelText } from '../studio/history/fieldAccess'
import type { SetPath } from '../studio/history/fieldRegistry'
import { IRIS_MAX_CHARS, irisBucketKey } from './irisDialogue'
import { linksAdded, mergeLinks, type LinkWarning } from './irisLinks'
import type { IrisListProposal } from './irisListKind'
import type { IrisScriptProposal } from './irisScriptKind'
import { irisIdNamesTarget } from './irisTarget'

/** The tool argument of each proposable field and the Studio path it writes. The order is the apply order. */
export const IRIS_PROPOSAL_FIELDS = {
    name: 'name',
    description: 'desc',
    greeting: 'firstMessageFix',
    replaceGlobalNote: 'replaceGlobalNoteFix',
    backgroundEmbedding: 'backgroundHTML',
    creatorNotes: 'creatorNotes',
} as const satisfies Record<string, SetPath>

export type IrisProposalArg = keyof typeof IRIS_PROPOSAL_FIELDS
export type IrisProposalPath = (typeof IRIS_PROPOSAL_FIELDS)[IrisProposalArg]

/** The paths whose new text can load outside content when the chat shows it. */
export const LINK_WARNING_PATHS: readonly IrisProposalPath[] = ['firstMessageFix', 'backgroundHTML', 'creatorNotes']

export const IRIS_NAME_MAX = 200
const DEFAULT_NOTES_LANGUAGE = 'en'
const NOTES_HEADER = /(^|\n)# `/

export type IrisChange = {
    kind: 'field'
    arg: IrisProposalArg
    path: IrisProposalPath
    label: string
    /** The creator-notes language code; only a creatorNotes change carries one. */
    language?: string
    before: { had: true, value: string } | { had: false }
    after: string
    beforeSize: { chars: number, lines: number }
    afterSize: { chars: number, lines: number }
}

export type IrisProposal = {
    id: string
    /** The Iris bucket of the character the proposal was made for. */
    key: string
    chaId: string
    characterName: string
    changes: readonly IrisChange[]
    /** At most 20 outside sites the new texts add, in apply order, and how many more links were left unnamed. */
    addedHosts: readonly string[]
    addedMore: number
}

/** Every kind of suggestion the card can show: a field proposal, the edit of one list, or a script suggestion. */
export type IrisAnyProposal = IrisProposal | IrisListProposal | IrisScriptProposal

export type ParsedEntry = { arg: IrisProposalArg, path: IrisProposalPath, text: string, language?: string }
export type ParsedProposal = { entries: readonly ParsedEntry[] }

export type Refusal = { ok: false, error: string }

const ARGUMENT_NAMES = ['id', ...Object.keys(IRIS_PROPOSAL_FIELDS)]

let proposalSeq = 0

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function tooLong(arg: string): Refusal {
    return { ok: false, error: `"${arg}" is too long to suggest in one step.` }
}

/**
 * Checks the model's arguments. A proposal with any refused part is refused whole. `id`, when given, can name the
 * bound character and nothing else.
 */
export function parseProposalArgs(args: unknown, owner: { chaId: string, name: string }): { ok: true, parsed: ParsedProposal } | Refusal {
    if (!isRecord(args)) {
        return { ok: false, error: 'The arguments must be an object.' }
    }
    for (const key of Object.keys(args)) {
        if (!ARGUMENT_NAMES.includes(key)) {
            return { ok: false, error: `"${key}" cannot be suggested. The fields are: ${Object.keys(IRIS_PROPOSAL_FIELDS).join(', ')}.` }
        }
    }
    const id = args.id
    if (!irisIdNamesTarget(id, owner)) {
        return { ok: false, error: `Iris suggests changes only to the open character, ${owner.name}.` }
    }
    const entries: ParsedEntry[] = []
    for (const arg of Object.keys(IRIS_PROPOSAL_FIELDS) as IrisProposalArg[]) {
        const given = args[arg]
        if (given === undefined) {
            continue
        }
        const path = IRIS_PROPOSAL_FIELDS[arg]
        if (arg === 'creatorNotes') {
            if (!isRecord(given) || typeof given.text !== 'string' || (given.language !== undefined && typeof given.language !== 'string')) {
                return { ok: false, error: '"creatorNotes" must be an object with a text string and an optional language.' }
            }
            if (given.text.length > IRIS_MAX_CHARS) {
                return tooLong(arg)
            }
            if (NOTES_HEADER.test(given.text)) {
                return { ok: false, error: 'The creator notes text cannot hold a line that starts with "# `".' }
            }
            entries.push({ arg, path, text: given.text, language: typeof given.language === 'string' && given.language !== '' ? given.language : DEFAULT_NOTES_LANGUAGE })
            continue
        }
        if (typeof given !== 'string') {
            return { ok: false, error: `"${arg}" must be a string.` }
        }
        if (arg === 'name' && (/[\r\n]/.test(given) || given.length > IRIS_NAME_MAX)) {
            return { ok: false, error: `"name" must be one line of at most ${IRIS_NAME_MAX} characters.` }
        }
        if (given.length > IRIS_MAX_CHARS) {
            return tooLong(arg)
        }
        entries.push({ arg, path, text: given })
    }
    if (entries.length === 0) {
        return { ok: false, error: `Name at least one field to change: ${Object.keys(IRIS_PROPOSAL_FIELDS).join(', ')}.` }
    }
    return { ok: true, parsed: { entries } }
}

/** Characters and lines in the units of the write manifest: an empty value is 0 and 0. */
export function sizeOf(value: string): { chars: number, lines: number } {
    return { chars: value.length, lines: value === '' ? 0 : value.split('\n').length }
}

function deepFreeze<T extends object>(value: T): T {
    for (const inner of Object.values(value)) {
        if (typeof inner === 'object' && inner !== null && !Object.isFrozen(inner)) {
            deepFreeze(inner)
        }
    }
    return Object.freeze(value)
}

/** Whether a note edit of one section survives the encode: the other sections and the edited one read back exactly. */
function notesRoundTrip(stored: string, lang: string, text: string): boolean {
    const before = notesLanguages(stored)
    const after = notesLanguages(withLanguageBody(stored, lang, text))
    const expected = text === '' ? (lang === DEFAULT_NOTES_LANGUAGE ? ' ' : undefined) : text
    if (after[lang] !== expected) {
        return false
    }
    const others = Object.keys(before).filter((key) => key !== lang)
    const kept = Object.keys(after).filter((key) => key !== lang)
    return others.length === kept.length && others.every((key) => after[key] === before[key])
}

/** Untagged text beside an `en` section is not a language of its own and the encode would drop it. */
export function untaggedTextWouldBeLost(stored: string): boolean {
    const parsed = parseNote(stored)
    return parsed.en !== undefined && parsed.xx.trim() !== ''
}

/** Whether `stored` can take `text` for `lang` with no loss: nothing untagged dropped and every section reading back exactly. */
export function creatorNotesEditable(stored: string, lang: string, text: string): boolean {
    return !untaggedTextWouldBeLost(stored) && notesRoundTrip(stored, lang, text)
}

/** The label of a field in the current language, with the creator-notes language when there is one. */
export function irisFieldLabel(path: IrisProposalPath, lang: string | undefined): string {
    const label = fieldLabelText(path, language)
    return lang === undefined ? label : `${label} (${languageName(lang)})`
}

const labelOf = irisFieldLabel

/**
 * Reads the parsed fields against the stored values of `owner` and freezes the result. Refused: a stored value that is
 * not text, an absent one whose absence an Undo could not restore, a private or group owner, a creator-notes edit that
 * cannot round-trip or names a language the note does not have, and a field whose new text equals the stored one.
 */
export function snapshotProposal(owner: character, parsed: ParsedProposal): { ok: true, proposal: IrisProposal } | Refusal {
    if (isRestrictedCharacter(owner)) {
        return { ok: false, error: 'This character cannot be changed from Iris.' }
    }
    const reader = createLiveReader({ character: owner, chat: null })
    const changes: IrisChange[] = []
    for (const entry of parsed.entries) {
        const reading = reader.field(entry.path)
        const label = labelOf(entry.path, entry.language)
        if (reading.had === 'foreign' || (reading.had === true && typeof reading.value !== 'string')) {
            return { ok: false, error: `${label} holds a value Iris cannot change.` }
        }
        const facts = factsOf(entry.path)
        if (reading.had === false && !(facts.absent === 'delete' && facts.editWhenAbsent)) {
            return { ok: false, error: `${label} is empty in this character and cannot be filled from Iris.` }
        }
        let before: IrisChange['before']
        if (entry.path === 'creatorNotes') {
            if (reading.had !== true || typeof reading.value !== 'string') {
                return { ok: false, error: `${label} holds a value Iris cannot change.` }
            }
            const stored = reading.value
            const sections = notesLanguages(stored)
            const lang = entry.language ?? DEFAULT_NOTES_LANGUAGE
            if (!Object.hasOwn(sections, lang)) {
                return { ok: false, error: `The creator notes have no "${lang}" section. Existing sections: ${Object.keys(sections).join(', ')}.` }
            }
            if (untaggedTextWouldBeLost(stored)) {
                return { ok: false, error: 'The creator notes hold untagged text beside an English section, which a change here would lose.' }
            }
            if (!notesRoundTrip(stored, lang, entry.text)) {
                return { ok: false, error: 'This creator notes text cannot be stored without changing other sections.' }
            }
            before = { had: true, value: sections[lang] }
        } else {
            before = reading.had === true && typeof reading.value === 'string' ? { had: true, value: reading.value } : { had: false }
        }
        const beforeText = before.had ? before.value : ''
        if (before.had && before.value === entry.text) {
            return { ok: false, error: `${label} already holds this text.` }
        }
        changes.push({
            kind: 'field',
            arg: entry.arg,
            path: entry.path,
            label,
            ...(entry.language === undefined ? {} : { language: entry.language }),
            before,
            after: entry.text,
            beforeSize: sizeOf(beforeText),
            afterSize: sizeOf(entry.text),
        })
    }
    const parts: LinkWarning[] = changes
        .filter((change) => LINK_WARNING_PATHS.includes(change.path))
        .map((change) => linksAdded(change.before.had ? change.before.value : '', change.after))
    const links = mergeLinks(parts)
    proposalSeq += 1
    const proposal: IrisProposal = {
        id: `iris-${proposalSeq}`,
        key: irisBucketKey(owner),
        chaId: owner.chaId,
        characterName: owner.name,
        changes,
        addedHosts: links.hosts,
        addedMore: links.more,
    }
    return { ok: true, proposal: deepFreeze(proposal) }
}
