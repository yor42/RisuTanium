import { isCharacterEntry, isMissingCharacterId, isUsableCharacterId } from '../storage/characterIds'
import { isLightEntry, lightEntryRefusal, LIGHT_ENTRY_SINGLE_MESSAGE } from './lightCharacters'
import { listOrEmpty, plainObject } from '../storage/store2/codec/normalize'
import { CodecInputError } from '../storage/store2/codec/types'

/**
 * What a plugin's write to the character list may not do: leave `characters`
 * or `modules` as something that is not a list, leave `pluginV2` as something
 * the save codec refuses, put an entry that is not a character into the list,
 * or introduce an id that cannot be saved. A missing
 * id is allowed (the install path fills it). An unusable id is allowed only
 * where the page already holds it, so a round trip (`setDatabase(getDatabase())`,
 * `setChar(getChar())`) keeps working while saving waits on such a character,
 * but a write cannot add one more holder of it or move it onto another slot.
 * A refused chats shape is allowed under the same rule: only one-for-one against
 * a character the page already holds with that id and a refused shape, so the
 * save pass keeps skipping it and keeping its last saved copy. A write that
 * would add a holder of that id, or carry a refused shape under any other id,
 * is still refused.
 *
 * Each check returns the reason a write is refused, or null. The setters throw
 * it (or reject with it) before anything is prompted or written, and check
 * again after a prompt's wait, against the list as it is then.
 */

/** The key under which two ids are the same: text and numbers by their text form, anything else by identity. */
function idKey(id: unknown): unknown {
    return typeof id === 'string' || typeof id === 'number' ? `id:${String(id)}` : id
}

function describeId(id: unknown): string {
    if (typeof id === 'symbol') {
        return id.toString()
    }
    if (typeof id === 'object' && id !== null) {
        return 'an object'
    }
    const text = String(id)
    return text.length > 40 ? `${text.slice(0, 40)}...` : text
}

function unusableIdCounts(list: readonly unknown[] | undefined): Map<unknown, number> {
    const counts = new Map<unknown, number>()
    for (const entry of list ?? []) {
        if (isCharacterEntry(entry) && !isMissingCharacterId(entry.chaId) && !isUsableCharacterId(entry.chaId)) {
            const key = idKey(entry.chaId)
            counts.set(key, (counts.get(key) ?? 0) + 1)
        }
    }
    return counts
}

/**
 * Why a write of one chat is refused: the save codec's own predicate over the
 * chat shapes, so the write is refused exactly when the next save would throw.
 * The chat must be a non-null, non-list object, `message` must be absent, null
 * or a list, and every message slot must be a non-null, non-list object. Slots
 * are read by index, so a hole of a sparse list is seen as the missing value the
 * codec reads it as. A function or symbol as `message` is refused too, though the
 * codec would read it as absent and store no messages. The reason names the
 * index path in `where`, never any content.
 */
export function chatShapeProblem(chat: unknown, where: string): string | null {
    if (!isCharacterEntry(chat)) {
        return `${where} must be a chat object.`
    }
    const message = chat.message
    if (message === undefined || message === null) {
        return null
    }
    if (!Array.isArray(message)) {
        return `${where}.message must be a list.`
    }
    for (let i = 0; i < message.length; i++) {
        if (!isCharacterEntry(message[i])) {
            return `${where}.message[${i}] must be a message object.`
        }
    }
    return null
}

/**
 * Why the chats of one character are refused: `chats` must be absent, null or a
 * list, and every slot must pass `chatShapeProblem`. Checked whatever the id,
 * so a character whose id is missing or unusable is judged the same way.
 * Callers that may tolerate a character the page already holds broken decide
 * that on top of this predicate (`characterListProblem`, `replacementChatsProblem`).
 */
export function characterChatsProblem(character: Record<string, unknown>, where: string): string | null {
    const chats = character.chats
    if (chats === undefined || chats === null) {
        return null
    }
    if (!Array.isArray(chats)) {
        return `${where}.chats must be a list.`
    }
    for (let i = 0; i < chats.length; i++) {
        const problem = chatShapeProblem(chats[i], `${where}.chats[${i}]`)
        if (problem !== null) {
            return problem
        }
    }
    return null
}

/**
 * How many characters of the live list hold each present id (`holders`), and how
 * many of those fail `characterChatsProblem` (`broken`). A character with a
 * missing id is counted in neither.
 */
function holderCounts(list: readonly unknown[] | undefined): { holders: Map<unknown, number>, broken: Map<unknown, number> } {
    const holders = new Map<unknown, number>()
    const broken = new Map<unknown, number>()
    for (const entry of list ?? []) {
        if (isCharacterEntry(entry) && !isMissingCharacterId(entry.chaId)) {
            const key = idKey(entry.chaId)
            holders.set(key, (holders.get(key) ?? 0) + 1)
            if (characterChatsProblem(entry, 'character') !== null) {
                broken.set(key, (broken.get(key) ?? 0) + 1)
            }
        }
    }
    return { holders, broken }
}

/**
 * Why the chats of `incoming`, written over the slot that holds `replaced`, are
 * refused: `characterChatsProblem`, except when `replaced` is a character with
 * the same present id that is already refused the same way. The slot keeps its
 * holder count, so the save pass keeps skipping it as before.
 */
export function replacementChatsProblem(incoming: Record<string, unknown>, replaced: unknown, where: string): string | null {
    const problem = characterChatsProblem(incoming, where)
    if (problem === null) {
        return null
    }
    if (
        isCharacterEntry(replaced)
        && !isMissingCharacterId(incoming.chaId)
        && !isMissingCharacterId(replaced.chaId)
        && idKey(incoming.chaId) === idKey(replaced.chaId)
        && characterChatsProblem(replaced, 'character') !== null
    ) {
        return null
    }
    return problem
}

/**
 * Why a write of `incoming` as the whole character list is refused, given the
 * list the page holds now. An entry whose chats are refused is accepted only
 * one-for-one against a live holder of the same id that is refused the same way,
 * and only while the list holds no more characters of that id than the page does:
 * a shared id would stop the save pass from skipping the character.
 */
export function characterListProblem(live: readonly unknown[] | undefined, incoming: unknown): string | null {
    if (!Array.isArray(incoming)) {
        return 'characters must be a list.'
    }
    const allowed = unusableIdCounts(live)
    const { holders: liveHolders, broken: liveBroken } = holderCounts(live)
    const incomingHolders = new Map<unknown, number>()
    const tolerated = new Map<unknown, unknown>()
    for (let i = 0; i < incoming.length; i++) {
        const entry: unknown = incoming[i]
        if (!isCharacterEntry(entry)) {
            return `Entry ${i} of characters is not a character.`
        }
        if (!isMissingCharacterId(entry.chaId)) {
            const holderKey = idKey(entry.chaId)
            incomingHolders.set(holderKey, (incomingHolders.get(holderKey) ?? 0) + 1)
        }
        const chatsProblem = characterChatsProblem(entry, `characters[${i}]`)
        if (chatsProblem !== null) {
            const brokenKey = isMissingCharacterId(entry.chaId) ? undefined : idKey(entry.chaId)
            const brokenLeft = brokenKey === undefined ? 0 : (liveBroken.get(brokenKey) ?? 0)
            if (brokenLeft <= 0) {
                return chatsProblem
            }
            liveBroken.set(brokenKey, brokenLeft - 1)
            tolerated.set(brokenKey, entry.chaId)
        }
        const id = entry.chaId
        if (isMissingCharacterId(id) || isUsableCharacterId(id)) {
            continue
        }
        const key = idKey(id)
        const left = allowed.get(key) ?? 0
        if (left <= 0) {
            return `The character id ${describeId(id)} cannot be saved.`
        }
        allowed.set(key, left - 1)
    }
    for (const [key, id] of tolerated) {
        if ((incomingHolders.get(key) ?? 0) > (liveHolders.get(key) ?? 0)) {
            return `The character id ${describeId(id)} cannot be held by another character while its chats cannot be saved.`
        }
    }
    return null
}

/** Why a write of the module list is refused. */
export function moduleListProblem(incoming: unknown): string | null {
    return Array.isArray(incoming) ? null : 'modules must be a list.'
}

/**
 * Why a write of one character into the slot that holds `replaced` is
 * refused: it must be a character, and an unusable id is allowed only when the
 * replaced character already has that same id.
 */
export function singleCharacterProblem(incoming: unknown, replaced: unknown): string | null {
    if (isLightEntry(incoming)) {
        return LIGHT_ENTRY_SINGLE_MESSAGE
    }
    if (!isCharacterEntry(incoming)) {
        return 'The character must be an object.'
    }
    const chatsProblem = replacementChatsProblem(incoming, replaced, 'character')
    if (chatsProblem !== null) {
        return chatsProblem
    }
    const id = incoming.chaId
    if (isMissingCharacterId(id) || isUsableCharacterId(id)) {
        return null
    }
    const replacedId = isCharacterEntry(replaced) ? replaced.chaId : undefined
    if (!isMissingCharacterId(replacedId) && !isUsableCharacterId(replacedId) && idKey(replacedId) === idKey(id)) {
        return null
    }
    return `The character id ${describeId(id)} cannot be saved.`
}

/**
 * Why a write of `incoming` into the selected slot, which holds `replaced`, is
 * refused because it is another character: both ids are present and differ.
 * A missing id on either side leaves nothing to compare, so a character with no
 * id still targets the selected slot.
 */
export function selectedCharacterMismatch(incoming: unknown, replaced: unknown): string | null {
    if (!isCharacterEntry(incoming) || !isCharacterEntry(replaced)) {
        return null
    }
    const id = incoming.chaId
    const replacedId = replaced.chaId
    if (isMissingCharacterId(id) || isMissingCharacterId(replacedId) || idKey(id) === idKey(replacedId)) {
        return null
    }
    return 'The character passed is not the selected character (the selection may have changed). Nothing was written.'
}

/**
 * Why a write of `pluginV2` is refused: the save codec's own predicate, so the write is refused exactly when the next save would throw.
 * An absent or null list is empty, anything else must be a list, and every present entry must be a plain object once
 * converted to JSON; holes in a sparse list are skipped.
 */
export function pluginV2Problem(incoming: unknown): string | null {
    try {
        listOrEmpty(incoming, 'pluginV2').forEach((entry) => plainObject(entry, 'pluginV2 entry'))
    } catch (error) {
        if (error instanceof CodecInputError) {
            return 'pluginV2 must be a list of plugin objects.'
        }
        throw error
    }
    return null
}

/** Why a write of the keys of `newDb` is refused, given the page's database. */
export function databaseWriteProblem(live: { characters?: readonly unknown[] }, newDb: Record<string, unknown>): string | null {
    if (Object.hasOwn(newDb, 'characters')) {
        if (Array.isArray(newDb.characters)) {
            // Before the list check: a light entry that cannot be written is refused whole, whatever its id.
            for (const entry of newDb.characters) {
                const light = isLightEntry(entry) ? lightEntryRefusal(entry) : null
                if (light !== null) {
                    return light
                }
            }
        }
        const problem = characterListProblem(live.characters, newDb.characters)
        if (problem !== null) {
            return problem
        }
    }
    if (Object.hasOwn(newDb, 'modules')) {
        const problem = moduleListProblem(newDb.modules)
        if (problem !== null) {
            return problem
        }
    }
    if (Object.hasOwn(newDb, 'pluginV2')) {
        return pluginV2Problem(newDb.pluginV2)
    }
    return null
}
