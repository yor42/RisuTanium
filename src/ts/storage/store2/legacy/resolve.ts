import { v4 as uuidv4 } from 'uuid'
import type { Database, character } from '../../database.svelte'
import { applyStubStateOnRestore } from '../../../process/coldCharacter'
import {
    formatColdStorageLoadError, isRestorableColdStorageKey, mergeRetriedColdChatSideFields, type RetryLegacyColdChatSideFields,
} from '../../../process/coldstorageData'
import { convertPluginStorageIndex, pluginIndexPointer } from '../../../process/pluginStorageIndex'
import { followReplacedIds } from '../../characterTreeRepair'
import { DERIVED_COLD_FIELDS } from '../codec/bodies'
import { StubRefusedError } from '../codec/types'
import { findCharacterFaults, isObjectLike } from './faults'
import { legacyFirstMessageRef, legacyPluginRefs, legacyRefsOfCharacter, type LegacyRefKind } from './refs'

/**
 * Legacy tree to store2 tree. The legacy forms keep part of a profile outside
 * the main tree, behind five kinds of pointer: a character stub and its unit,
 * `coldStoragedChats`, a chat whose first message is a cold-storage pointer,
 * the `_coldplugin` mapping of plugin storage, and upstream's plugin storage
 * index pointer `_coldpluginIndex`. `resolveLegacyTree` reads those
 * units through an injected reader (the `.bin` entries on import, the store on
 * conversion) and returns a database the codec encodes: no stub, no pointer.
 *
 * Absence is not an error here. A unit that is missing or unusable becomes the
 * legacy load-error text (or a placeholder character) and is listed in
 * `incomplete` for the caller to show. A failure of the read itself aborts the
 * whole resolve, because it says nothing about whether the unit exists.
 */

/** What the reader found under one unit id. `unparsable`: an entry exists but its body is not JSON. */
export type LegacyUnitRead =
    | { status: 'ok', value: unknown }
    | { status: 'missing' }
    | { status: 'unparsable' }
    | { status: 'error', error: unknown }

export interface LegacyEntryReader {
    /** `key` is the bare unit id. A reader failure is `{status: 'error'}` or a rejection; both abort the caller. */
    read(key: string): Promise<LegacyUnitRead>
}

/** A unit could not be read (as opposed to being absent). */
export class LegacyReadError extends Error {
    constructor(public readonly key: string, public readonly kind: LegacyRefKind | 'unit', public readonly cause: unknown) {
        super(`The cold-storage unit ${key} could not be read.`)
        this.name = 'LegacyReadError'
    }
}

/**
 * Reads `key` through `reader`. A key that cannot be a storage name is never
 * offered to the reader and counts as missing. Both a rejection and an error
 * status become `LegacyReadError`.
 */
export async function readLegacyUnit(reader: LegacyEntryReader, key: string, kind: LegacyRefKind | 'unit'): Promise<Exclude<LegacyUnitRead, { status: 'error' }>> {
    if (!isRestorableColdStorageKey(key)) {
        return { status: 'missing' }
    }
    let result: LegacyUnitRead
    try {
        result = await reader.read(key)
    } catch (error) {
        throw new LegacyReadError(key, kind, error)
    }
    if (result.status === 'error') {
        throw new LegacyReadError(key, kind, result.error)
    }
    return result
}

export type IncompleteCharacterReason = 'missing' | 'unparsable' | 'shape' | 'mismatch'

/** Something the resolve could not bring in; the tree it returned holds the legacy text or placeholder instead. */
export type IncompleteItem =
    | { kind: 'character', chaId: string, name: string, key: string, reason: IncompleteCharacterReason }
    | { kind: 'chat', chaId: string, name: string, chatIndex: number, key: string, reason: 'missing' | 'invalid' }
    | { kind: 'plugin', slotKey: string, key: string, reason: 'missing' | 'collision' }

export interface ResolveOptions {
    /** Id of a placeholder character's chat; a v4 uuid by default. */
    newId?: () => string
    /** Time of a placeholder character's message; the clock by default. */
    now?: () => number
    /** Id of a plugin value unit minted from an upstream plugin storage index entry; a v4 uuid by default. Not `newId`: that one names a chat. */
    newUnitId?: () => string
    /**
     * Opt-in, for the conversion: a cold unit whose content the store2 codec would refuse (`faults.ts`) counts as unusable,
     * like a missing one, and a character slot the codec does not read as an object passes through unchanged, so the
     * caller sees what the codec sees. Absent: units are used as they are, as the `.bin` import has always done.
     */
    faultyUnitsUnusable?: true
    /** Old id to new id of a repair already run on `db` (the import's); references in the units the resolve inlines follow it. */
    replacedIds?: ReadonlyMap<string, string>
}

/** The options a resolve reads once they are filled in. */
type ResolveSettings = Required<Omit<ResolveOptions, 'faultyUnitsUnusable' | 'replacedIds'>>

export interface ResolvedLegacyTree {
    database: Database
    incomplete: IncompleteItem[]
}

type Fields = Record<string, unknown>

function isFields(value: unknown): value is Fields {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function defineOwn(target: Fields, key: string, value: unknown): void {
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
}

function stringOr(value: unknown, fallback: string): string {
    return typeof value === 'string' ? value : fallback
}

/** The character a stub's unit holds, or why it cannot be used for this stub. */
function characterOfUnit(
    read: Exclude<LegacyUnitRead, { status: 'error' }>, stub: Fields, faultyUnusable: boolean,
): { character: Fields } | { reason: IncompleteCharacterReason } {
    if (read.status === 'missing') {
        return { reason: 'missing' }
    }
    if (read.status === 'unparsable') {
        return { reason: 'unparsable' }
    }
    const character = isFields(read.value) ? read.value.character : undefined
    if (!isFields(character)) {
        return { reason: 'shape' }
    }
    if (character.chaId !== stub.chaId) {
        return { reason: 'mismatch' }
    }
    return faultyUnusable && findCharacterFaults(character).length > 0 ? { reason: 'shape' } : { character }
}

/** The character that stands for one whose unit cannot be used: the stub's own identity and one chat that says why. */
function placeholderCharacter(stub: Fields, key: string, options: ResolveSettings): Fields {
    const placeholder: Fields = {
        type: stub.type === 'group' ? 'group' : 'character',
        name: stringOr(stub.name, ''),
        chaId: stringOr(stub.chaId, ''),
    }
    for (const field of ['image', 'lastInteraction', 'trashTime']) {
        if (stub[field] !== undefined) {
            defineOwn(placeholder, field, stub[field])
        }
    }
    if (stub.type === 'group') {
        defineOwn(placeholder, 'characters', Array.isArray(stub.characters) ? [...stub.characters] : [])
    }
    defineOwn(placeholder, 'chats', [{
        id: options.newId(),
        message: [{ time: options.now(), data: formatColdStorageLoadError(key), role: 'char' }],
        note: '',
        name: '',
        localLore: [],
    }])
    defineOwn(placeholder, 'chatPage', 0)
    defineOwn(placeholder, 'firstMsgIndex', 0)
    return placeholder
}

const SIDE_FIELDS = ['hypaV2Data', 'hypaV3Data', 'scriptstate', 'localLore'] as const

/**
 * The messages and side fields of a chat unit, or null when the unit is not a chat, its first message is a pointer
 * again, or (`faultyUnusable`) one of its messages is not an object.
 */
function chatOfUnit(
    read: Exclude<LegacyUnitRead, { status: 'error' }>, faultyUnusable: boolean,
): { message: unknown[], side: Fields | null } | null {
    if (read.status !== 'ok') {
        return null
    }
    const value = read.value
    let message: unknown[]
    // A legacy bare message array carries no side fields and leaves the chat's own; an object unit sets all four, an absent one included.
    let side: Fields | null = null
    if (Array.isArray(value)) {
        message = value
    } else if (isFields(value) && Array.isArray(value.message)) {
        message = value.message
        side = {}
        for (const field of SIDE_FIELDS) {
            defineOwn(side, field, value[field])
        }
    } else {
        return null
    }
    if (faultyUnusable && !message.every(isObjectLike)) {
        return null
    }
    // A pointer inside a unit is refused, never followed: a pointer must not reach the codec. Chains of load-error text are
    // resolved by `resolveChat`, which ends them with its visited set.
    if (legacyFirstMessageRef({ message })?.kind === 'chatPointer') {
        return null
    }
    return { message, side }
}

/**
 * The chat after its unit is read. A pointer chat takes the unit's side fields as a lazy load does (all four set, an
 * absent one cleared); a load-error chat merges them as the fork's retry does (`mergeRetriedColdChatSideFields`).
 * Null when that merge cannot be done, which leaves the chat as it was.
 */
function restoredChat(
    chat: Fields, tail: unknown[], unit: { message: unknown[], side: Fields | null }, kind: 'chatPointer' | 'errorText',
): Fields | null {
    const next: Fields = { ...chat, message: [...unit.message, ...tail] }
    if (unit.side === null) {
        return next
    }
    let fields: Fields = unit.side
    if (kind === 'errorText') {
        const dropped = (chat.message as unknown[])[0]
        const droppedId = isFields(dropped) && typeof dropped.chatId === 'string' ? dropped.chatId : undefined
        try {
            fields = mergeRetriedColdChatSideFields(
                chat as unknown as RetryLegacyColdChatSideFields, unit.side as unknown as RetryLegacyColdChatSideFields, droppedId,
            ) as unknown as Fields
        } catch {
            return null
        }
    }
    for (const field of SIDE_FIELDS) {
        if (fields[field] === undefined) {
            delete next[field]
        } else {
            defineOwn(next, field, fields[field])
        }
    }
    return next
}

/**
 * Resolves one chat from the unit its first message names. Each restore makes the messages `[...unit, ...previous tail]`,
 * and when the restored chat then starts with load-error text that is resolved the same way, so a chain of archived
 * chats resolves to its end. A key met twice for this chat, a unit that starts with a pointer, or a unit that is missing
 * or unusable at any depth stops the chain: the chat keeps the text it stopped at (a pointer never survives) with its
 * tail, and `failure` names the key that stopped it. A read error aborts the resolve.
 */
async function resolveChat(
    chat: Fields, first: { key: string, kind: 'chatPointer' | 'errorText' }, reader: LegacyEntryReader, faultyUnusable: boolean,
): Promise<{ chat: Fields, failure: { key: string, reason: 'missing' | 'invalid' } | null }> {
    let current = chat
    let step: { key: string, kind: 'chatPointer' | 'errorText' } | null = first
    const visited = new Set<string>()
    while (step !== null) {
        if (visited.has(step.key)) {
            return { chat: current, failure: { key: step.key, reason: 'invalid' } }
        }
        visited.add(step.key)
        const read = await readLegacyUnit(reader, step.key, step.kind)
        const unit = chatOfUnit(read, faultyUnusable)
        const next = unit === null ? null : restoredChat(current, (current.message as unknown[]).slice(1), unit, step.kind)
        if (next === null) {
            const messages = current.message as unknown[]
            // A pointer must not reach the codec; load-error text already is what the chat holds.
            const stopped = step.kind === 'chatPointer'
                ? { ...current, message: [{ ...(messages[0] as Fields), data: formatColdStorageLoadError(step.key) }, ...messages.slice(1)] }
                : current
            return { chat: stopped, failure: { key: step.key, reason: read.status === 'missing' ? 'missing' : 'invalid' } }
        }
        current = next
        const again = legacyFirstMessageRef(current)
        step = again?.kind === 'errorText' ? { key: again.key, kind: 'errorText' } : null
    }
    return { chat: current, failure: null }
}

async function resolveChats(
    character: Fields, characterIndex: number, reader: LegacyEntryReader, incomplete: IncompleteItem[], faultyUnusable: boolean,
): Promise<Fields> {
    if (!Array.isArray(character.chats)) {
        return character
    }
    const refs = legacyRefsOfCharacter(character, characterIndex).filter(ref => ref.kind === 'chatPointer' || ref.kind === 'errorText')
    if (refs.length === 0) {
        return character
    }
    const chats: unknown[] = [...character.chats]
    for (const ref of refs) {
        const chatIndex = ref.chatIndex as number
        const outcome = await resolveChat(chats[chatIndex] as Fields, { key: ref.key, kind: ref.kind as 'chatPointer' | 'errorText' }, reader, faultyUnusable)
        chats[chatIndex] = outcome.chat
        if (outcome.failure !== null) {
            incomplete.push({
                kind: 'chat',
                chaId: stringOr(character.chaId, ''),
                name: stringOr(character.name, ''),
                chatIndex,
                key: outcome.failure.key,
                reason: outcome.failure.reason,
            })
        }
    }
    return { ...character, chats }
}

interface ConvertedPluginStorage {
    /** A copy of the plugin storage with `_coldpluginIndex` replaced by `_coldplugin` slots. */
    storage: Fields
    /** The values of the units the conversion minted, by unit id; they exist nowhere in the reader. */
    minted: Map<string, unknown>
}

/**
 * Converts the upstream plugin storage index of `source` into `_coldplugin` slots on a copy; `source` is not modified.
 * A small entry becomes a minted unit held in `minted`, a large entry keeps its unit id. An index unit whose read fails
 * (a rejection or an error status) aborts (`LegacyReadError`): `convertPluginStorageIndex` reports any failed read as
 * missing, so the failure is kept here and thrown once it returns. An index unit that is absent, not JSON or of another
 * shape is listed in `incomplete` under the index key, with the pointer dropped from the copy as the legacy-page import
 * does. A failed entry is listed under its own plugin key, with the same item on every attempt.
 */
async function convertPluginIndex(
    source: unknown, reader: LegacyEntryReader, mint: () => string, incomplete: IncompleteItem[],
): Promise<ConvertedPluginStorage> {
    const storage: Fields = { ...(source as Fields) }
    const minted = new Map<string, unknown>()
    const failure: { error: LegacyReadError | null } = { error: null }
    const conversion = await convertPluginStorageIndex(storage, {
        async read(id) {
            try {
                const read = await readLegacyUnit(reader, id, 'plugin')
                // A unit that is not JSON is damaged content, listed like an absent one.
                return read.status === 'unparsable' ? { status: 'missing' } : read
            } catch (error) {
                failure.error ??= error instanceof LegacyReadError ? error : new LegacyReadError(id, 'plugin', error)
                return { status: 'error', error }
            }
        },
        async write(id, value) {
            minted.set(id, value)
            return true
        },
        mint,
    })
    if (failure.error !== null) {
        throw failure.error
    }
    for (const item of conversion.missing) {
        incomplete.push({ kind: 'plugin', slotKey: item.slotKey, key: item.id, reason: 'missing' })
    }
    return { storage, minted }
}

function withoutColdFields(character: Fields): Fields {
    const copy: Fields = { ...character }
    for (const field of DERIVED_COLD_FIELDS) {
        delete copy[field]
    }
    return copy
}

/**
 * Resolves every pointer of `db` through `reader`. `db` is not modified: a
 * character or chat that changes is a new object. The result passes the
 * codec's stub and pointer checks, so it encodes without `StubRefusedError`.
 *
 * - A stub character takes its unit's character, with the stub's trash state
 *   (`applyStubStateOnRestore`); entity ids are not set here, the codec mints
 *   them. A missing, unparsable, differently shaped or other-character unit
 *   gives a placeholder holding one chat of the load-error text.
 * - `coldStoragedChats` only names units; it is dropped.
 * - A chat whose first message points at a unit takes the unit's messages
 *   (and side fields) before its tail. A missing or unusable unit replaces the
 *   pointer text by the load-error text for that key and keeps the tail.
 * - A chat whose first message is load-error text and whose unit is present
 *   resolves as the fork's retry does: messages restored, side fields merged by
 *   `mergeRetriedColdChatSideFields`, not listed. With the unit missing or
 *   unusable the text and tail stay and the chat is listed. A restored chat that
 *   again starts with load-error text is resolved again (see `resolveChat`).
 * - `_coldplugin` is kept as stored and each unit's value is placed under its
 *   unit id in plugin storage, where the codec makes it a per-key unit. The
 *   caller decides how resident those values are; the resolve holds them all.
 *   A value whose unit id is already a plain plugin storage key leaves the
 *   plain value and is listed as a collision.
 * - An upstream plugin storage index (`_coldpluginIndex`) is converted first,
 *   on a copy, into `_coldplugin` slots (`convertPluginIndex`): the index wins
 *   over a `_coldplugin` value of the same key, a small entry becomes a unit
 *   under a new id and a large entry keeps its id. The result holds no pointer
 *   and is placed by the rule above. An index unit that is absent, not JSON
 *   or not an index, a pointer that cannot name a unit, a small value that is
 *   not JSON and a large id that is not a unit id are listed; a failed read
 *   aborts.
 * - With `faultyUnitsUnusable`, a stub's unit whose character holds a chat fault is a `shape` failure (a placeholder),
 *   a chat unit with a message that is not an object is an `invalid` failure (the load-error text stays), and a
 *   character slot the codec does not read as an object is passed through as it is.
 * - No character the resolve produces keeps an unusable id: it gets a fresh one, and every reference that names a
 *   replaced id (`replacedIds` and these) names the new one, in the units the resolve inlined as well. Nothing
 *   reachable from `db` is written.
 */
export async function resolveLegacyTree(db: Database, reader: LegacyEntryReader, options: ResolveOptions = {}): Promise<ResolvedLegacyTree> {
    const incomplete: IncompleteItem[] = []
    const characters: unknown[] = []
    const source: unknown[] = Array.isArray(db.characters) ? db.characters : []
    for (let index = 0; index < source.length; index++) {
        characters.push(await resolveLegacyCharacter(source[index], index, reader, incomplete, options))
    }
    const database = await resolveLegacyRoot(db, characters, reader, incomplete, options)
    followReplacedIds(database, options.replacedIds ?? new Map(), slot => passesThrough(slot, options.faultyUnitsUnusable === true))
    assertResolved(database)
    return { database, incomplete }
}

/**
 * A slot the resolve returns as it is: one the codec does not read as an object (a Date, say) is not rewritten into an
 * empty character under the opt-in, and one that is not a plain object is not a character at all.
 */
function passesThrough(slot: unknown, faultyUnusable: boolean): boolean {
    return !isFields(slot) || (faultyUnusable && !isObjectLike(slot))
}

function settingsOf(options: ResolveOptions): ResolveSettings {
    return { newId: options.newId ?? uuidv4, now: options.now ?? Date.now, newUnitId: options.newUnitId ?? uuidv4 }
}

/**
 * The resolve of one character slot, the step `resolveLegacyTree` runs for every entry of `db.characters` in array
 * order (`index` is its position, which the legacy pointer reads and the incomplete items name). Returns the slot as
 * `resolveLegacyTree` places it in the resolved list, before the id follow that `resolveLegacyTree` runs last (the
 * streamed prepare never needs that follow: it takes the whole path for any file with an id problem); the slot itself
 * is not modified. What could not be brought in is
 * appended to `incomplete`, so a caller that resolves characters one at a time and then the root passes the same
 * array to every call and reads it in character-then-plugin order. A failed read rejects (`LegacyReadError`).
 */
export async function resolveLegacyCharacter(
    slot: unknown, index: number, reader: LegacyEntryReader, incomplete: IncompleteItem[], options: ResolveOptions = {},
): Promise<unknown> {
    const resolved = settingsOf(options)
    const faultyUnusable = options.faultyUnitsUnusable === true
    // `!isFields` repeats the predicate only so that `slot` is narrowed below.
    if (passesThrough(slot, faultyUnusable) || !isFields(slot)) {
        return slot
    }
    // Any truthy `coldstorage` is a stub, as in the codec; one that is not a unit id has no unit to read.
    const stubRef = legacyRefsOfCharacter(slot, index).find(ref => ref.kind === 'stub')
    if (stubRef !== undefined) {
        const unit = stubRef.key === '' ? { reason: 'shape' as const } : characterOfUnit(await readLegacyUnit(reader, stubRef.key, 'stub'), slot, faultyUnusable)
        if ('reason' in unit) {
            incomplete.push({ kind: 'character', chaId: stringOr(slot.chaId, ''), name: stringOr(slot.name, ''), key: stubRef.key, reason: unit.reason })
            return placeholderCharacter(slot, stubRef.key, resolved)
        }
        const restored = applyStubStateOnRestore(slot as unknown as character, withoutColdFields(unit.character) as unknown as character) as unknown as Fields
        return await resolveChats(restored, index, reader, incomplete, faultyUnusable)
    }
    return await resolveChats(withoutColdFields(slot), index, reader, incomplete, faultyUnusable)
}

/**
 * The resolve of everything of `db` outside its character list, run after every character: the upstream plugin storage
 * index and the plugin pointers. `characters` are the already resolved slots (`resolveLegacyCharacter`'s results, or
 * a stand-in list when the caller holds the characters elsewhere); the result is `db` with them and the resolved plugin
 * storage, without a `taskPresets` key. `db` is not modified. Its plugin items follow the character items already in
 * `incomplete`. A failed read rejects (`LegacyReadError`). The stub and pointer assertion over the characters is
 * `resolveLegacyTree`'s own, since only it holds the whole list, and so is the id follow it runs last: the two halves
 * compose into `resolveLegacyTree` except for that follow.
 */
export async function resolveLegacyRoot(
    db: Database, characters: unknown[], reader: LegacyEntryReader, incomplete: IncompleteItem[], options: ResolveOptions = {},
): Promise<Database> {
    const resolved = settingsOf(options)
    let pluginCustomStorage = db.pluginCustomStorage
    const converted = pluginIndexPointer(db.pluginCustomStorage) === null
        ? null
        : await convertPluginIndex(db.pluginCustomStorage, reader, resolved.newUnitId, incomplete)
    const refs = legacyPluginRefs(converted === null ? db : { pluginCustomStorage: converted.storage as unknown as Database['pluginCustomStorage'] })
    if (converted !== null || refs.length > 0) {
        const storage: Fields = converted?.storage ?? { ...(db.pluginCustomStorage as Fields) }
        // A minted unit exists only in the conversion, so it is answered before the reader is asked.
        const pluginReader: LegacyEntryReader = {
            async read(key) {
                return converted?.minted.has(key) ? { status: 'ok', value: converted.minted.get(key) } : reader.read(key)
            },
        }
        const placed = new Set<string>()
        for (const ref of refs) {
            const read = await readLegacyUnit(pluginReader, ref.key, 'plugin')
            if (read.status !== 'ok') {
                incomplete.push({ kind: 'plugin', slotKey: ref.slotKey as string, key: ref.key, reason: 'missing' })
            } else if (Object.hasOwn(storage, ref.key) && !placed.has(ref.key)) {
                incomplete.push({ kind: 'plugin', slotKey: ref.slotKey as string, key: ref.key, reason: 'collision' })
            } else {
                defineOwn(storage, ref.key, read.value)
                placed.add(ref.key)
            }
        }
        pluginCustomStorage = storage as unknown as Database['pluginCustomStorage']
    }

    const database = { ...db, characters, pluginCustomStorage } as unknown as Database
    // Task presets are not part of a legacy tree or a `.bin`: a key of that name there (a hand edit, or a field a later
    // upstream adds) must never become type 26 units. A caller that keeps the page's own list sets it after the resolve.
    delete database.taskPresets
    // Utility workspaces are fork-only the same way: a file's key of that name must never become type 28 and 29 units,
    // and the page's own workspaces are set by the caller after the resolve.
    delete database.utilityWorkspaces
    // Saved Utility conversations are fork-only too: a file's key of that name must never become type 31 to 33 units.
    delete database.utilityConversations
    // Unsent message edits and hint flags are fork-only too: a file's key of that name must never become a type 30 unit.
    // Both the whole and the streamed import resolve the root here.
    delete database.chatDrafts
    return database
}

/** The codec's own refusals, asked before the caller encodes: no stub and no pointer chat survives a resolve. */
function assertResolved(db: Database): void {
    const characters: unknown[] = db.characters
    for (const slot of characters) {
        if (!isFields(slot)) {
            continue
        }
        const chaId = stringOr(slot.chaId, '')
        if (slot.coldstorage) {
            throw new StubRefusedError('character', chaId, null)
        }
        if (Array.isArray(slot.chats)) {
            slot.chats.forEach((chat: unknown, index: number) => {
                if (legacyFirstMessageRef(chat)?.kind === 'chatPointer') {
                    throw new StubRefusedError('chat', chaId, index)
                }
            })
        }
    }
}
