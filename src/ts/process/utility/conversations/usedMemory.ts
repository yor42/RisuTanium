import type { RecalledItem } from '../memory/memoryRecall'
import type { MemoryReader } from '../memory/memorySources'
import { turnBudget, turnBytes, type Turn } from './conversationModel'
import { irisCardReserve } from './irisCards'
import { reminderCardReserve } from './reminderCards'

/**
 * Which memory an assistant reply used, stored as the turn extra
 * `usedMemory: { v: 1, owner, total, cross?, items: [{ k: 'note', id, h, x? } | { k: 'turn', c, t, h, x? }, ...] }`
 * (MC-14495, MC-14498 item 8). Ids and the `rawHash` of the recalled text only: no text is ever stored.
 *
 * - `owner` names whose memory was read.
 * - `total` is the number of survivors before trimming, so `items.length < total` says the list was trimmed.
 * - `cross` is the number of survivors from another place than the reader's, counted before trimming and written only when
 *   above 0; a trim can drop exactly the crossing items, and `cross` keeps the fact complete.
 * - `x: 1` on an item marks a source from another place than the reader's, so a later ticket can tell a crossing after the
 *   source chat is deleted.
 *
 * Read rule: absent reads as none; v1 with a known owner reads as a list; any other version, a malformed member or an owner
 * kind this build does not know reads as `newer`, which readers show as nothing and writers keep verbatim. An item of an
 * unknown kind is skipped and the member still reads as a list, and unknown keys of a known item are kept. The member is
 * never sent in a prompt.
 */

export const USED_MEMORY_KEY = 'usedMemory'

export type UsedMemoryOwner = { kind: 'assistant', assistantId: string } | { kind: 'casual' }

export type UsedMemoryItem =
    | { k: 'note', id: string, h: string, x?: 1, [extra: string]: unknown }
    | { k: 'turn', c: string, t: string, h: string, x?: 1, [extra: string]: unknown }

export interface UsedMemoryMember {
    v: 1
    owner: UsedMemoryOwner
    total: number
    cross?: number
    items: UsedMemoryItem[]
}

export type UsedMemoryRead = { kind: 'none' } | { kind: 'newer' } | { kind: 'list', member: UsedMemoryMember }

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCount(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function readOwner(value: unknown): UsedMemoryOwner | null {
    if (isObject(value) && value.kind === 'casual') {
        return { kind: 'casual' }
    }
    if (isObject(value) && value.kind === 'assistant' && typeof value.assistantId === 'string' && value.assistantId !== '') {
        return { kind: 'assistant', assistantId: value.assistantId }
    }
    return null
}

/** One stored item, or null when its kind is unknown or its fields are not the known ones. */
function readItem(value: unknown): UsedMemoryItem | null {
    if (!isObject(value) || typeof value.h !== 'string' || (value.x !== undefined && value.x !== 1)) {
        return null
    }
    if (value.k === 'note' && typeof value.id === 'string') {
        return value as UsedMemoryItem
    }
    if (value.k === 'turn' && typeof value.c === 'string' && typeof value.t === 'string') {
        return value as UsedMemoryItem
    }
    return null
}

/** The used-memory member of a stored turn. Never throws. */
export function readUsedMemory(turn: Turn): UsedMemoryRead {
    try {
        if (!Object.hasOwn(turn, USED_MEMORY_KEY)) {
            return { kind: 'none' }
        }
        const member = turn[USED_MEMORY_KEY]
        if (!isObject(member) || member.v !== 1 || !Array.isArray(member.items) || !isCount(member.total)
            || (member.cross !== undefined && !isCount(member.cross))) {
            return { kind: 'newer' }
        }
        const owner = readOwner(member.owner)
        if (owner === null) {
            return { kind: 'newer' }
        }
        const items: UsedMemoryItem[] = []
        for (const stored of member.items as unknown[]) {
            const item = readItem(stored)
            if (item !== null) {
                items.push(item)
            }
        }
        return {
            kind: 'list',
            member: { v: 1, owner, total: member.total, ...(isCount(member.cross) ? { cross: member.cross } : {}), items },
        }
    } catch {
        return { kind: 'newer' }
    }
}

/**
 * The member for the survivors of one request, in rank order. `crosses` says whether a survivor comes from another place
 * than the reader's; the count is taken before any trim.
 */
export function usedMemoryMember(reader: MemoryReader, survivors: readonly RecalledItem[], crosses: (item: RecalledItem) => boolean): UsedMemoryMember {
    let cross = 0
    const items = survivors.map((item): UsedMemoryItem => {
        const x = crosses(item)
        if (x) {
            cross += 1
        }
        return item.kind === 'note'
            ? { k: 'note', id: item.noteId, h: item.rawHash, ...(x ? { x: 1 as const } : {}) }
            : { k: 'turn', c: item.conversationId, t: item.turnId, h: item.rawHash, ...(x ? { x: 1 as const } : {}) }
    })
    return {
        v: 1,
        owner: { ...reader.owner },
        total: survivors.length,
        ...(cross > 0 ? { cross } : {}),
        items,
    }
}

/**
 * `bounded` (a turn already bounded without the member) with the longest rank-order prefix of the member's items that still
 * fits the turn budget, the reminder-card and suggestion-card reserves held back. `total` and `cross` are never changed by the trim. When not even
 * an empty list fits, the member is left out: the reply text always wins (MC-14498 item 6).
 */
export function fitUsedMemory(bounded: Turn, member: UsedMemoryMember, turnBytesLimit: number): Turn {
    const room = turnBudget(turnBytesLimit) - reminderCardReserve(bounded) - irisCardReserve(bounded)
    for (let keep = member.items.length; keep >= 0; keep--) {
        const candidate: Turn = { ...bounded, [USED_MEMORY_KEY]: { ...member, items: member.items.slice(0, keep) } }
        if (turnBytes(candidate) <= room) {
            return candidate
        }
    }
    return bounded
}

/** The turn without a used-memory member this build wrote or reads; a member read as `newer` and every other turn are returned as they are. */
export function withoutUsedMemory(turn: Turn): Turn {
    if (readUsedMemory(turn).kind !== 'list') {
        return turn
    }
    const next: Turn = { ...turn }
    delete next[USED_MEMORY_KEY]
    return next
}
