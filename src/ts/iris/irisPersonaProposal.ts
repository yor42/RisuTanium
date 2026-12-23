/**
 * An Iris suggestion to change one persona's name, description or note: the model's arguments are parsed, then read against
 * the persona (found by its stable id) into one frozen proposal that the card shows and Apply writes. The selected persona's
 * values are read from the mirror, as the rest of the app does. Nothing here writes. Loaded only by dynamic import.
 */
import { language } from 'src/lang'
import { DBState } from '../stores.svelte'
import { personaFactsAt } from '../process/mcp/appdata/appDataAdmit'
import { IRIS_MAX_CHARS } from './irisDialogue'
import {
    IRIS_PERSONA_ARGS, IRIS_PERSONA_NAME_MAX, type IrisOwnedChange, type IrisOwnedProposal, type IrisPersonaArg,
} from './irisOwnedKind'

export type PersonaRefusal = { ok: false, error: string }

export type ParsedPersona = { entries: readonly { arg: IrisPersonaArg, text: string }[] }

const ARGUMENT_NAMES = Object.keys(IRIS_PERSONA_ARGS) as IrisPersonaArg[]

let proposalSeq = 0

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function refuse(error: string): PersonaRefusal {
    return { ok: false, error }
}

/**
 * Checks the model's arguments for the persona the card is about (already resolved to its id). Any key but name, description
 * and note is refused, so the icon, the portrait flag, the embedded module and the module set can never be named.
 */
export function parsePersonaArgs(args: unknown): { ok: true, parsed: ParsedPersona } | PersonaRefusal {
    if (!isRecord(args)) {
        return refuse('The arguments must be an object.')
    }
    for (const key of Object.keys(args)) {
        if (!(ARGUMENT_NAMES as string[]).includes(key)) {
            return refuse(`"${key}" cannot be suggested. The fields are: ${ARGUMENT_NAMES.join(', ')}.`)
        }
    }
    const entries: { arg: IrisPersonaArg, text: string }[] = []
    for (const arg of ARGUMENT_NAMES) {
        const given = args[arg]
        if (given === undefined) {
            continue
        }
        if (typeof given !== 'string') {
            return refuse(`"${arg}" must be a string.`)
        }
        if (arg === 'name' && (given.trim() === '' || /[\r\n]/.test(given) || given.length > IRIS_PERSONA_NAME_MAX)) {
            return refuse(`"name" must be one line of at most ${IRIS_PERSONA_NAME_MAX} characters.`)
        }
        if (given.length > IRIS_MAX_CHARS) {
            return refuse(`"${arg}" is too long to suggest in one step.`)
        }
        entries.push({ arg, text: given })
    }
    if (entries.length === 0) {
        return refuse(`Name at least one field to change: ${ARGUMENT_NAMES.join(', ')}.`)
    }
    return { ok: true, parsed: { entries } }
}

/** The index of the one entry that holds `id`, or -1 when none or several do. */
export function soleHolderIndex(id: string): number {
    const list: unknown = DBState.db.personas
    if (typeof id !== 'string' || id === '' || !Array.isArray(list)) {
        return -1
    }
    let found = -1
    for (let at = 0; at < list.length; at++) {
        const entry: unknown = list[at]
        if (typeof entry === 'object' && entry !== null && (entry as { id?: unknown }).id === id) {
            if (found !== -1) {
                return -1
            }
            found = at
        }
    }
    return found
}

function deepFreeze<T extends object>(value: T): T {
    for (const inner of Object.values(value)) {
        if (typeof inner === 'object' && inner !== null && !Object.isFrozen(inner)) {
            deepFreeze(inner)
        }
    }
    return Object.freeze(value)
}

/**
 * Reads the parsed fields against the persona with this id and freezes the result. `gone` is true when no single entry holds
 * the id; otherwise a field whose new text equals the stored one is refused.
 */
export function snapshotPersona(id: string, parsed: ParsedPersona): { ok: true, proposal: IrisOwnedProposal } | (PersonaRefusal & { gone: boolean }) {
    const index = soleHolderIndex(id)
    const facts = index < 0 ? null : personaFactsAt(DBState.db, index)
    if (facts === null) {
        return { ok: false, error: 'That persona cannot be changed from here.', gone: true }
    }
    const held: Record<IrisPersonaArg, string> = { name: facts.name, description: facts.description, note: facts.note }
    const changes: IrisOwnedChange[] = []
    for (const { arg, text } of parsed.entries) {
        if (held[arg] === text) {
            return { ok: false, error: `The persona's ${arg} already holds this text.`, gone: false }
        }
        changes.push({ kind: 'persona', arg, path: IRIS_PERSONA_ARGS[arg], before: held[arg], after: text })
    }
    proposalSeq += 1
    const proposal: IrisOwnedProposal = {
        id: `iris-owned-persona-${proposalSeq}`,
        tool: 'iris-propose-persona-edit',
        owner: { k: 'persona', id },
        ownerName: facts.name === '' ? language.iris.scriptUnnamed : facts.name,
        changes,
    }
    return { ok: true, proposal: deepFreeze(proposal) }
}

/** Whether a frozen persona proposal may still be written: only the three persona fields, and exactly one entry holds its id. */
export function personaRefused(proposal: IrisOwnedProposal): boolean {
    if (proposal.owner.k !== 'persona' || soleHolderIndex(proposal.owner.id) < 0) {
        return true
    }
    return proposal.changes.some((change) => change.kind !== 'persona' || IRIS_PERSONA_ARGS[change.arg] !== change.path)
}

/** Whether any value a frozen persona proposal was made against differs from the live one. */
export function personaStale(proposal: IrisOwnedProposal): boolean {
    if (proposal.owner.k !== 'persona') {
        return true
    }
    const index = soleHolderIndex(proposal.owner.id)
    const facts = index < 0 ? null : personaFactsAt(DBState.db, index)
    if (facts === null) {
        return true
    }
    const held: Record<IrisPersonaArg, string> = { name: facts.name, description: facts.description, note: facts.note }
    return proposal.changes.some((change) => change.kind !== 'persona' || held[change.arg] !== change.before)
}
