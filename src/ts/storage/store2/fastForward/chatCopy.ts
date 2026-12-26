import type { JsonObject } from '../../blockFrame'
import { MAX_PATH_BYTES, MAX_SEGMENT_BYTES, normalizeWorkspacePath, workspacePathKey } from '../../../process/utility/workspace/paths'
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

/** The longest extension, in UTF-8 bytes, that a workspace copy keeps after its marker; a longer one stays in the stem. */
const COPY_EXTENSION_MAX_BYTES = 32

const utf8 = new TextEncoder()
const utf8Bytes = (text: string): number => utf8.encode(text).length

/** `stem` cut by code points to at most `bytes` UTF-8 bytes, without trailing spaces. */
function cutStem(stem: string, bytes: number): string {
    let out = ''
    let used = 0
    for (const point of stem) {
        used += utf8Bytes(point)
        if (used > bytes) {
            break
        }
        out += point
    }
    return out.trimEnd()
}

/**
 * The path of the keep-both copy of a workspace file: the same folder and extension, the stem without a trailing
 * "(Copy)" or "(Copy N)", then the first such marker under which no path of `held` collides (`workspacePathKey`). The
 * result always passes `normalizeWorkspacePath`: the stem is cut to the segment and path limits, a folder that leaves
 * no room sends the copy to the root, and a name the rules refuse is the bare marker at the root.
 */
export function workspaceCopyPath(path: string, held: Iterable<string>): string {
    const taken = new Set<string>()
    for (const other of held) {
        taken.add(workspacePathKey(other))
    }
    const whole = path.normalize('NFC')
    const slash = whole.lastIndexOf('/')
    const folder = whole.slice(0, slash + 1)
    const name = whole.slice(slash + 1)
    const dot = name.lastIndexOf('.')
    const hasExtension = dot > 0 && utf8Bytes(name.slice(dot + 1)) <= COPY_EXTENSION_MAX_BYTES
    const extension = hasExtension ? name.slice(dot) : ''
    const stem = (hasExtension ? name.slice(0, dot) : name).replace(/\(Copy( \d+)?\)$/, '').trimEnd()
    const markerOf = (index: number): string => index === 1 ? '(Copy)' : `(Copy ${index})`
    for (let index = 1; ; index++) {
        const tail = markerOf(index) + extension
        let prefix = folder
        let room = Math.min(MAX_SEGMENT_BYTES, MAX_PATH_BYTES - utf8Bytes(prefix)) - utf8Bytes(tail)
        if (room < 0) {
            prefix = ''
            room = MAX_SEGMENT_BYTES - utf8Bytes(tail)
        }
        // One byte of the room is the space before the marker.
        const head = cutStem(stem, room - 1)
        const candidate = normalizeWorkspacePath(prefix + (head === '' ? tail : `${head} ${tail}`))
        if (!candidate.ok) {
            break
        }
        if (!taken.has(workspacePathKey(candidate.path))) {
            return candidate.path
        }
    }
    let index = 1
    while (taken.has(workspacePathKey(markerOf(index)))) {
        index++
    }
    return markerOf(index)
}
