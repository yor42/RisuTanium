import { crc32, type JsonObject, type JsonValue } from '../../blockFrame'
import { canonicalJson, isAltRecord, type AltRecord, type ChatAltBody, type ChatAltUnit, type ChatChunk, type ChatCore } from '../format'
import { resolveAlt } from './altMemory'
import { MESSAGE_CHUNKING } from './chunkParams'
import { defineOwn, isJsonObject, listOrEmpty, omitFields, pickFields, utf8Length } from './normalize'
import { CodecAssembleError, CodecInputError } from './types'

/**
 * Chats: a chat core (type 7) plus message chunks (type 8). The chunks are the
 * unit of change, so an appended message rewrites only the last one. The
 * alternatives of a chat (`alt`) are units of their own (type 25), so no reader
 * can take an alternative record for a message or the other way round.
 */

/**
 * Writer parameter, not format: the cap of an alternatives unit of today's form (and the default cap of `sealChunks`),
 * sealed once adding the next record would take the canonical JSON of its list above this many bytes. Message chunks
 * are sealed by `MESSAGE_CHUNKING`, the units of the shared-memory form by `ALT_SEALING`. This value is frozen: it
 * decides whether the stored units of an unconverted chat are recognised, so changing it converts every such chat.
 */
export const CHUNK_CAP_BYTES = 131_072

/**
 * Writer parameter, not format: the chat fields that change on a send and so
 * travel with the last chunk (`st`) instead of the chat core. `unseenReply` is
 * set when a send settles, which already rewrites the last chunk; in the core it
 * would rewrite the memory data held there on every set and clear.
 */
export const TAIL_STATE_FIELDS = ['lastMemory', 'scriptstate', 'suggestMessages', 'lastDate', 'unseenReply'] as const

/** Volatile chat fields, never stored. */
export const VOLATILE_CHAT_FIELDS = ['isStreaming', 'activeStreamingDisplayOptimizationMode'] as const

/**
 * Whether `value` is a list of alternative records (the empty list included). A value of any other shape is not
 * interpreted: it stays a core field, travels unchanged and sets no token.
 */
export function isWellFormedAlt(value: JsonValue | undefined): value is AltRecord[] {
    return Array.isArray(value) && value.every(record => isAltRecord(record))
}

/**
 * The chat fields the core holds: all but the messages, the tail state, the volatile fields and a well-formed `alt`
 * (the empty list included, which therefore encodes like an absent one).
 */
export function chatCoreFields(chat: JsonObject): JsonObject {
    const omitted: string[] = ['message', ...TAIL_STATE_FIELDS, ...VOLATILE_CHAT_FIELDS]
    if (isWellFormedAlt(chat.alt)) {
        omitted.push('alt')
    }
    return omitFields(chat, omitted)
}

/** The per-send fields of a chat that it has, or undefined when it has none. */
export function tailState(chat: JsonObject): JsonObject | undefined {
    const state = pickFields(chat, TAIL_STATE_FIELDS)
    return Object.keys(state).length === 0 ? undefined : state
}

/** One message as stored: every field, known or not, including the `chatId` stamp that chat bookmarks refer to. */
export function storedMessage(message: JsonObject): JsonObject {
    return omitFields(message, [])
}

/** The messages of a chat as stored; an absent or null list is empty. */
export function chatMessages(chat: JsonObject, where: string): JsonObject[] {
    return listOrEmpty(chat.message, `${where}.message`).map((message, index) => {
        if (!isJsonObject(message as JsonValue)) {
            throw new CodecInputError(`${where}.message[${index}] is not an object.`)
        }
        return storedMessage(message as JsonObject)
    })
}

/** Bytes of the canonical JSON of `[m1,...,mn]`, the size a chunk is capped by. */
export function messageListBytes(messages: readonly JsonObject[]): number {
    let bytes = 2
    messages.forEach((message, index) => {
        bytes += utf8Length(canonicalJson(message)) + (index > 0 ? 1 : 0)
    })
    return bytes
}

/** The groups of a greedy sealing, one at a time, each with its items' canonical strings. */
function* greedyGroups<T>(items: readonly T[], cap: number): Generator<{ group: T[], json: string[] }> {
    let current: T[] = []
    let json: string[] = []
    let size = 2
    for (const item of items) {
        const text = canonicalJson(item)
        const length = utf8Length(text)
        const added = length + (current.length > 0 ? 1 : 0)
        if (current.length > 0 && size + added > cap) {
            yield { group: current, json }
            current = []
            json = []
            size = 2
        }
        size += length + (current.length > 0 ? 1 : 0)
        current.push(item)
        json.push(text)
    }
    yield { group: current, json }
}

/**
 * Splits `messages` into chunks, oldest first, in order and without splitting a
 * message. A chunk is sealed before the message that would take its list above
 * `cap`; a message that alone exceeds the cap gets a chunk of its own. An empty
 * chat gives one empty chunk, so every chat has at least one.
 */
export function sealChunks(messages: readonly JsonObject[], cap: number = CHUNK_CAP_BYTES): JsonObject[][] {
    return [...greedyGroups(messages, cap)].map(({ group }) => group)
}

/** An alternatives unit of today's form, sealed only when it is asked for, with the strings it was written with. */
export interface TodayAltUnit {
    body: ChatAltUnit
    /** The canonical JSON of `body`, which `prewritten` gives without walking the records again. */
    text: string
    prewritten: ReadonlyMap<object, string>
}

/** The units of today's form for `records` (not empty), one at a time, so a caller can stop at the first it needs no more. */
export function* todayAltUnits(records: readonly AltRecord[]): Generator<TodayAltUnit> {
    // `sealChunks` keeps the objects it is given, and every record passed `isAltRecord`.
    for (const { group, json } of greedyGroups(records as unknown as JsonObject[], CHUNK_CAP_BYTES)) {
        const body: ChatAltUnit = { v: 1, recs: group as unknown as AltRecord[] }
        const prewritten = new Map<object, string>([[group, '[' + json.join(',') + ']']])
        yield { body, text: canonicalJson(body, prewritten), prewritten }
    }
}

/**
 * A stable message stamp when present, otherwise the message's canonical content. `json` is the message's canonical
 * string when the caller already holds it, and is used only where the content is the key.
 */
export function anchorKey(message: JsonObject, json?: string): string {
    return typeof message.chatId === 'string' && message.chatId.length > 0 ? message.chatId : json ?? canonicalJson(message)
}

/** Seal at size limits and at anchors after the minimum size. Every message stays whole. */
export function sealAnchored(messages: readonly JsonObject[], p: { min: number, target: number, max: number }): JsonObject[][] {
    return sealAnchoredJson(messages, p).groups
}

/** The groups `sealAnchored` forms, with each group's messages' canonical strings (parallel arrays). */
function sealAnchoredJson(messages: readonly JsonObject[], p: { min: number, target: number, max: number }): { groups: JsonObject[][], json: string[][] } {
    return sealByAnchor(messages, message => canonicalJson(message), anchorKey, p)
}

/**
 * The anchored sealing rule shared by messages and alternatives: items go into a group until the next would take it above
 * `max`, and a group also ends after an item past `min` whose anchor key is a boundary. `textOf` gives the canonical text
 * an item counts for, `anchorOf` the key that decides the boundary. The result holds at least one group.
 */
export function sealByAnchor<T>(
    items: readonly T[], textOf: (item: T) => string, anchorOf: (item: T, text: string) => string,
    p: { min: number, target: number, max: number },
): { groups: T[][], json: string[][] } {
    const chunks: T[][] = []
    const chunksJson: string[][] = []
    let current: T[] = []
    let currentJson: string[] = []
    let size = 2
    let sealNext = false
    for (const item of items) {
        const text = textOf(item)
        const length = utf8Length(text)
        if (current.length > 0 && size + length + 1 > p.max) {
            chunks.push(current)
            chunksJson.push(currentJson)
            current = []
            currentJson = []
            size = 2
            sealNext = false
        } else if (sealNext) {
            chunks.push(current)
            chunksJson.push(currentJson)
            current = []
            currentJson = []
            size = 2
            sealNext = false
        }
        size += length + (current.length > 0 ? 1 : 0)
        current.push(item)
        currentJson.push(text)
        sealNext = p.target > 0 && size >= p.min
            && crc32(new TextEncoder().encode(anchorOf(item, text))) * p.target < length * 0x1_0000_0000
    }
    chunks.push(current)
    chunksJson.push(currentJson)
    return { groups: chunks, json: chunksJson }
}

/** Per chunk of a split chat, its messages' canonical strings; a body that did not come from `splitChat` has none. */
const messageJsonOf = new WeakMap<ChatChunk, readonly string[]>()

/**
 * The canonical strings of `chunk.msgs`, in order, kept from the split that built the chunk. Valid while the chunk's
 * messages are not changed, which holds until the encode that follows the split has framed the chunk.
 */
export function chunkMessageJson(chunk: ChatChunk): readonly string[] | undefined {
    return messageJsonOf.get(chunk)
}

export interface SplitChat {
    core: ChatCore
    chunks: ChatChunk[]
    /** The alternatives records in one unsealed unit, oldest first; none when the chat has no alternatives. The writer seals them. */
    alt: ChatAltUnit[]
}

/** The chat core, chunk bodies and alternatives of `chat` (a plain JSON object). `st` is written in the last chunk only. */
export function splitChat(chat: JsonObject, where: string, cap?: number): SplitChat {
    const { groups, json } = sealAnchoredJson(chatMessages(chat, where), {
        min: MESSAGE_CHUNKING.min, target: MESSAGE_CHUNKING.target, max: cap ?? MESSAGE_CHUNKING.max,
    })
    const st = tailState(chat)
    const chunks: ChatChunk[] = groups.map((msgs, index) => {
        const body: ChatChunk = { v: 1, msgs }
        if (index === groups.length - 1 && st !== undefined) {
            body.st = st
        }
        messageJsonOf.set(body, json[index])
        return body
    })
    return { core: { v: 1, f: chatCoreFields(chat) }, chunks, alt: splitAlt(chat) }
}

/** The alternatives of `chat` in one unit, in list order; a missing, empty or malformed `alt` gives none. */
function splitAlt(chat: JsonObject): ChatAltUnit[] {
    if (!isWellFormedAlt(chat.alt) || chat.alt.length === 0) {
        return []
    }
    // Every record passed `isAltRecord`.
    return [{ v: 1, recs: chat.alt.map(record => omitFields(record, [])) as AltRecord[] }]
}

/**
 * The chat the core, its chunks (oldest first) and its alternatives units describe:
 * `{ ...core.f, ...tail.st, message, alt }`. `alt` is defined only when the units hold at least one record (pool units
 * hold none); a core that also holds an `alt` field is inconsistent, because the writer takes a well-formed one out of the
 * core. A record that names a memory item no pool unit holds throws `CodecAssembleError`; with `tolerant` it instead loses
 * the key of that memory store under `mem`, and keeps everything else (see `resolveAlt`).
 */
export function assembleChat(core: ChatCore, chunks: readonly ChatChunk[], where: string, alt: readonly ChatAltBody[] = [], tolerant = false): JsonObject {
    if (chunks.length === 0) {
        throw new CodecAssembleError(`${where} has no chunk.`)
    }
    if (alt.length > 0 && Object.hasOwn(core.f, 'alt')) {
        throw new CodecAssembleError(`${where}: alternatives are held both in the core and in their own units.`)
    }
    const message: JsonObject[] = []
    chunks.forEach((chunk, index) => {
        if (chunk.st !== undefined && index !== chunks.length - 1) {
            throw new CodecAssembleError(`${where}: a chunk other than the last carries per-send state.`)
        }
        for (const item of chunk.msgs) {
            message.push(item)
        }
    })
    const chat: JsonObject = {}
    for (const key of Object.keys(core.f)) {
        defineOwn(chat, key, core.f[key])
    }
    const st = chunks[chunks.length - 1].st
    if (st !== undefined) {
        for (const key of Object.keys(st)) {
            defineOwn(chat, key, st[key])
        }
    }
    defineOwn(chat, 'message', message)
    const records = resolveAlt(alt, (store) => {
        if (!tolerant) {
            throw new CodecAssembleError(`${where}: an alternative record names memory in mem.${store} that no pool unit holds.`)
        }
    })
    if (records.length > 0) {
        defineOwn(chat, 'alt', records)
    }
    return chat
}
