import type { JsonObject, JsonValue } from '../../../storage/blockFrame'
import type { Turn } from '../conversations/conversationModel'
import { IRIS_CARDS_KEY, irisCardsMember, readIrisCardShapes, type PendingIrisItem } from '../conversations/irisCards'

/**
 * The outbox record of the suggestion cards a scheduled run made on the Node runner: the header line it posts, and the readers
 * of a listed record and of its body. The body is the reply turn's `irisCards` member (a header holds only 32 KiB). The record
 * names what a page judges again before it applies anything: the schedule and its arm hash, the assistant and its reads epoch,
 * and the reply it came with (`reply`, the key of the reply's record). The blob names no occurrence (no `id`, `slot` or
 * `slotAt`): a page that does not know the kind never takes it for a reply.
 *
 * Blob `v: 1` goes with a reply. Blob `v: 2` with `replied: false` is a paused run that ended without one, built by the server:
 * a page stores its cards and makes none of them. A page that only knows `v: 1` reads no `v: 2`, keeps it and makes nothing.
 */

export const CARDS_KIND = 'cards'
export const CARDS_NEED = 'cards'
const BLOB_KIND = 'sched-cards'

export type CardsBlob = {
    conversationId: string
    /** The key of the reply's record; its turn in the chat is `<reply>/a`. */
    reply: string
    schedule: string
    armHash: string
    assistantId: string
    /** The assistant's reads epoch the cards were made under; the initial one is the empty string. */
    readsEpoch: string
    createdAt: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isName(value: unknown): value is string {
    return typeof value === 'string' && value !== ''
}

/** The header line of the record, its members in a fixed order. */
export function cardsHeader(input: { key: string, restoreGen: number, at: number, bodyBytes: number, blob: CardsBlob }): string {
    const { key, restoreGen, at, bodyBytes, blob } = input
    const { conversationId, reply, schedule, armHash, assistantId, readsEpoch, createdAt } = blob
    return JSON.stringify({
        v: 1, kind: CARDS_KIND, key, restoreGen, at, needs: [CARDS_NEED], bodyBytes,
        blob: { kind: BLOB_KIND, v: 1, conversationId, reply, schedule, armHash, assistantId, readsEpoch, createdAt },
    })
}

/** Whether a listed record is a set of cards, readable or not. */
export function isCardsItem(raw: unknown): boolean {
    return isRecord(raw) && isRecord(raw.header) && raw.header.kind === CARDS_KIND
}

/**
 * A listed record as cards that can be read, or null. Only a deliverable one that needs nothing else is read. `replied` is
 * false for a run that gave no reply.
 */
export function readCardsRecord(raw: unknown): { key: string, restoreGen: number, replied: boolean, blob: CardsBlob } | null {
    if (!isRecord(raw) || !isName(raw.key) || raw.class !== 'deliver' || !isRecord(raw.header)) {
        return null
    }
    const { kind, v, needs, bodyBytes, blob, restoreGen } = raw.header
    if (v !== 1 || kind !== CARDS_KIND || !Array.isArray(needs) || needs.length !== 1 || needs[0] !== CARDS_NEED
        || typeof bodyBytes !== 'number' || !(bodyBytes > 0) || typeof restoreGen !== 'number' || !Number.isSafeInteger(restoreGen) || restoreGen < 0
        || !isRecord(blob) || blob.kind !== BLOB_KIND || (blob.v !== 1 && !(blob.v === 2 && blob.replied === false))) {
        return null
    }
    const { conversationId, reply, schedule, armHash, assistantId, readsEpoch, createdAt } = blob
    if (!isName(conversationId) || !isName(reply) || !isName(schedule) || !isName(armHash) || !isName(assistantId)
        || typeof readsEpoch !== 'string' || typeof createdAt !== 'number' || !Number.isFinite(createdAt)) {
        return null
    }
    return { key: raw.key, restoreGen, replied: blob.v === 1, blob: { conversationId, reply, schedule, armHash, assistantId, readsEpoch, createdAt } }
}

/** The cards of a record's body, rebuilt so that nothing else is carried in; null unless every item is a pending one this build reads. */
export function readCardsBody(bytes: Uint8Array): { member: JsonObject, items: PendingIrisItem[] } | null {
    let stored: JsonValue
    try {
        stored = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
        return null
    }
    const turn: Turn = { id: '', role: 'assistant', content: '', at: 0, [IRIS_CARDS_KEY]: stored }
    const read = readIrisCardShapes(turn)
    if (read.kind !== 'items' || read.items.length === 0) {
        return null
    }
    const items = read.items.flatMap((shape) => shape.kind === 'pending' ? [shape.item] : [])
    if (items.length !== read.items.length) {
        return null
    }
    return { member: irisCardsMember(items, read.full === true), items }
}
