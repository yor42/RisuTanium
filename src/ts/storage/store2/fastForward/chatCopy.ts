import type { JsonObject } from '../../blockFrame'
import { TITLE_MAX } from '../../../process/utility/conversations/conversationModel'

/**
 * The copy that keep both makes of a chat this page changed. It is pure: it reads no page state, so any owner works
 * (unlike `duplicateChat`, which needs the selected character) and the name is checked against the chat list the
 * merge produces.
 */

/** `name` without a trailing "(Copy)" or "(Branch 2)" marker. */
const copyBaseOf = (name: string): string => name.replaceAll(/\(((Copy|Branch)( \d+)?)\)$/g, '').trim()

/** The trailing "(Copy)" or "(Copy 2)" of a title, or ''. */
export const copySuffixOf = (title: string): string => /\(Copy( \d+)?\)$/.exec(title)?.[0] ?? ''

/**
 * The title of the keep-both copy of a saved conversation: the marker rule and numbering of `copyNameFor`, with the base
 * cut so that the whole title is at most TITLE_MAX code points and the suffix is always whole.
 */
export function conversationCopyTitle(title: string, held: ReadonlySet<string>): string {
    const base = Array.from(copyBaseOf(title))
    for (let index = 1; ; index++) {
        const suffix = index === 1 ? '(Copy)' : `(Copy ${index})`
        const head = base.slice(0, TITLE_MAX - suffix.length - 1).join('').trim()
        const name = head === '' ? suffix : `${head} ${suffix}`
        if (!held.has(name)) {
            return name
        }
    }
}

/**
 * The name of a copy: the original name without a trailing "(Copy)" or "(Copy 2)" marker, then "(Copy)", or the first
 * "(Copy N)" no chat of the owner already has. The pure form of `createChatCopyName`, which reads the selected character.
 * `type` 'Branch' names the chat upstream's Branch button would create: "(Branch)", then the first "(Branch N)" free.
 */
export function copyNameFor(originalName: string, ownerChatNames: ReadonlySet<string>, type: 'Copy' | 'Branch' = 'Copy'): string {
    const base = copyBaseOf(originalName)
    let index = 1
    let name = `${base} (${type})`
    while (ownerChatNames.has(name)) {
        index++
        name = `${base} (${type} ${index})`
    }
    return name
}

/** A chat as plain JSON copied for keep both: a fresh id, a copy name and no streaming flag. */
export function makeChatCopy(chat: JsonObject, ownerChatNames: ReadonlySet<string>, newId: string): JsonObject {
    const copy: JsonObject = structuredClone(chat)
    copy.id = newId
    copy.name = copyNameFor(typeof chat.name === 'string' ? chat.name : '', ownerChatNames)
    delete copy.isStreaming
    return copy
}
