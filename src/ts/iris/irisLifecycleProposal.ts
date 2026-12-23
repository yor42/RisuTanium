/**
 * The arguments of the two character lifecycle suggestions (move a character to the trash, create a character) and what a
 * delete card shows. The parse is the only validator: the propose tool runs it, the reader runs it again on the stored
 * arguments, and Apply runs it a third time before any write. A new character's lorebook seed is accepted only if the lorebook
 * add path accepts the same entry (same parse, same `loreAddValues`). Nothing here writes. Loaded only by dynamic import,
 * because it reaches the Studio graph through the list proposal.
 */
import type { character } from '../storage/database.svelte'
import { TRASH_PURGE_AGE_MS } from '../storage/trashPurge'
import { IRIS_MAX_CHARS } from './irisDialogue'
import { IRIS_LIST_MAX_CHANGES, loreAddValues, LORE_VALUE_ARGS, parseListArgs } from './irisListProposal'
import type { IrisLoreValues } from './irisListKind'
import { IRIS_NAME_MAX } from './irisProposal'

/** The days a trashed character stays restorable. */
export const TRASH_DAYS = Math.round(TRASH_PURGE_AGE_MS / 86_400_000)

export type LifecycleRefusal = { ok: false, error: string }

export type ParsedCreate = { name: string, desc: string, firstMessage: string, lore: IrisLoreValues[] }

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function refuse(error: string): LifecycleRefusal {
    return { ok: false, error }
}

/** A delete takes only an optional `id`; which character it names is decided by the caller. */
export function parseDeleteArgs(args: unknown): { ok: true, id: string } | LifecycleRefusal {
    if (args === undefined || args === null) {
        return { ok: true, id: '' }
    }
    if (!isRecord(args)) {
        return refuse('The arguments must be an object.')
    }
    for (const key of Object.keys(args)) {
        if (key !== 'id') {
            return refuse(`"${key}" cannot be suggested. Only "id" can be given.`)
        }
    }
    if (args.id !== undefined && args.id !== null && typeof args.id !== 'string') {
        return refuse('"id" must be a string.')
    }
    return { ok: true, id: typeof args.id === 'string' ? args.id : '' }
}

function readText(args: Record<string, unknown>, key: string): string | LifecycleRefusal {
    const value = args[key]
    if (value === undefined) {
        return ''
    }
    if (typeof value !== 'string') {
        return refuse(`"${key}" must be a string.`)
    }
    return value.length > IRIS_MAX_CHARS ? refuse(`"${key}" is too long to suggest in one step.`) : value
}

/** The text of a list refusal with its "Change k" lead naming the lorebook entry instead, since the tool has no "changes". */
function seedText(error: string): string {
    return error.replace(/^Change (\d+)/, 'Lorebook entry $1')
}

/**
 * Checks the arguments of a create: `name` (one line), optional `description` and `greeting`, and an optional lorebook seed
 * of at most `IRIS_LIST_MAX_CHANGES` entries. Any other key is refused. An absent or empty seed is no seed.
 */
export function parseCreateArgs(args: unknown): { ok: true, parsed: ParsedCreate } | LifecycleRefusal {
    if (!isRecord(args)) {
        return refuse('The arguments must be an object.')
    }
    for (const key of Object.keys(args)) {
        if (key !== 'name' && key !== 'description' && key !== 'greeting' && key !== 'lorebook') {
            return refuse(`"${key}" cannot be suggested for a new character. Give "name", "description", "greeting" and "lorebook".`)
        }
    }
    const name = args.name
    if (typeof name !== 'string' || name.trim() === '' || /[\r\n]/.test(name) || name.length > IRIS_NAME_MAX) {
        return refuse(`"name" is required: one line of at most ${IRIS_NAME_MAX} characters.`)
    }
    const desc = readText(args, 'description')
    if (typeof desc !== 'string') {
        return desc
    }
    const firstMessage = readText(args, 'greeting')
    if (typeof firstMessage !== 'string') {
        return firstMessage
    }
    const seed = args.lorebook
    if (seed === undefined || (Array.isArray(seed) && seed.length === 0)) {
        return { ok: true, parsed: { name, desc, firstMessage, lore: [] } }
    }
    if (!Array.isArray(seed)) {
        return refuse('"lorebook" must be a list of entries.')
    }
    if (seed.length > IRIS_LIST_MAX_CHANGES) {
        return refuse(`A new character takes at most ${IRIS_LIST_MAX_CHANGES} lorebook entries; add the rest after it exists.`)
    }
    for (let k = 0; k < seed.length; k++) {
        const entry: unknown = seed[k]
        if (!isRecord(entry)) {
            return refuse(`Lorebook entry ${k + 1} must be an object.`)
        }
        for (const key of Object.keys(entry)) {
            if (!LORE_VALUE_ARGS.includes(key)) {
                return refuse(`Lorebook entry ${k + 1}: "${key}" cannot be set here. The arguments are: ${LORE_VALUE_ARGS.join(', ')}.`)
            }
        }
    }
    const parsed = parseListArgs('globalLore', { changes: seed.map((entry) => ({ op: 'add', ...(entry as Record<string, unknown>) })) }, { chaId: '', name: '' })
    if ('error' in parsed) {
        return refuse(seedText(parsed.error))
    }
    if (parsed.parsed.list !== 'globalLore') {
        return refuse('"lorebook" could not be read.')
    }
    const lore: IrisLoreValues[] = []
    for (let k = 0; k < parsed.parsed.changes.length; k++) {
        const added = loreAddValues(parsed.parsed.changes[k])
        if ('problem' in added) {
            return refuse(`Lorebook entry ${k + 1}: ${added.problem}`)
        }
        lore.push(added.values)
    }
    return { ok: true, parsed: { name, desc, firstMessage, lore } }
}

/** What a delete card shows about `slot`: its name, its chats and the assets it references. */
export async function deleteFactsOf(slot: character): Promise<{ name: string, chats: number, assets: number }> {
    const { deriveCharacterAssets } = await import('../storage/store2/lists/assetList')
    const { HASH_STEM_CHARS } = await import('../storage/store2/format/assetRefKey')
    // Hash-named assets (the shape the app's asset writer produces) sit in `h` as fixed-width stems; the rest are literal names.
    const list = deriveCharacterAssets(slot)
    return {
        name: typeof slot.name === 'string' ? slot.name : '',
        chats: Array.isArray(slot.chats) ? slot.chats.length : 0,
        assets: list.l.length + list.h.length / HASH_STEM_CHARS,
    }
}
