import type { JsonObject } from '../../../storage/blockFrame'
import type { Turn } from './conversationModel'

/**
 * The reminder cards of an assistant turn: the proposals the model made with `propose_reminder`, stored as the turn extra
 * `reminderCards: { v: 1, items: [{ n, reminderId, text, date, h, m, zone, state, decidedAt? }, ...] }`.
 *
 * A card is only a proposal. The run always settles a turn with every card `pending`; only the person's tap moves a card to
 * `confirmed` or `dismissed`, through `writeReminderCardOutcome`. Whether a reminder exists is read from the reminder list
 * alone (`effectiveOutcome`), never from the stored state.
 *
 * Read rule: absent reads as no cards; `v: 1` with well-formed items (a real calendar date and a valid wall time included) reads as cards; any other version or a malformed member
 * reads as `newer`, which is shown read-only and never written.
 */

export const REMINDER_CARDS_KEY = 'reminderCards'
/** Bytes held back in the turn budget for each card, so an outcome write (about 28 bytes) never forces a cut. */
export const REMINDER_CARD_RESERVE_BYTES = 64
/** The most cards one run can propose. */
export const REMINDER_CARDS_PER_RUN = 3

export type ReminderCardState = 'pending' | 'confirmed' | 'dismissed'
const CARD_STATES: readonly string[] = ['pending', 'confirmed', 'dismissed']

export interface ReminderCard {
    /** 1-based position among the turn's cards. */
    n: number
    reminderId: string
    text: string
    /** Local calendar date, `YYYY-MM-DD`. */
    date: string
    h: number
    m: number
    /** The IANA zone of the page when the card was proposed; display only. */
    zone: string
    state: ReminderCardState
    decidedAt?: number
}

export type ReminderCardsRead = { kind: 'none' } | { kind: 'cards', cards: ReminderCard[] } | { kind: 'newer' }

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A real calendar date written `YYYY-MM-DD`. */
function isCalendarDate(value: string): boolean {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
    if (match === null) {
        return false
    }
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
    const at = new Date(Date.UTC(year, month - 1, day))
    return at.getUTCFullYear() === year && at.getUTCMonth() === month - 1 && at.getUTCDate() === day
}
function readCard(value: unknown): ReminderCard | null {
    if (!isObject(value)) {
        return null
    }
    const { n, reminderId, text, date, h, m, zone, state, decidedAt } = value
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || typeof reminderId !== 'string' || reminderId === ''
        || typeof text !== 'string' || typeof date !== 'string' || typeof h !== 'number' || typeof m !== 'number'
        || !isCalendarDate(date) || !Number.isInteger(h) || h < 0 || h > 23 || !Number.isInteger(m) || m < 0 || m > 59
        || typeof zone !== 'string' || typeof state !== 'string' || !CARD_STATES.includes(state)
        || (decidedAt !== undefined && (typeof decidedAt !== 'number' || !Number.isFinite(decidedAt)))) {
        return null
    }
    return {
        n, reminderId, text, date, h, m, zone, state: state as ReminderCardState,
        ...(typeof decidedAt === 'number' ? { decidedAt } : {}),
    }
}

/** The cards of a stored turn. Never throws. */
export function readReminderCards(turn: Turn): ReminderCardsRead {
    try {
        if (!Object.hasOwn(turn, REMINDER_CARDS_KEY)) {
            return { kind: 'none' }
        }
        const member = turn[REMINDER_CARDS_KEY]
        if (!isObject(member) || member.v !== 1 || !Array.isArray(member.items)) {
            return { kind: 'newer' }
        }
        const cards: ReminderCard[] = []
        for (const item of member.items as unknown[]) {
            const card = readCard(item)
            if (card === null || cards.some((seen) => seen.n === card.n)) {
                return { kind: 'newer' }
            }
            cards.push(card)
        }
        return { kind: 'cards', cards }
    } catch {
        return { kind: 'newer' }
    }
}

/** The reserve a turn's cards hold back from its budget; zero for a turn without readable cards. */
export function reminderCardReserve(turn: Turn): number {
    const read = readReminderCards(turn)
    return read.kind === 'cards' ? read.cards.length * REMINDER_CARD_RESERVE_BYTES : 0
}

/**
 * The member a run stores for its proposals. Every card is written `pending` with no decision, whatever the run's own copy
 * says: a run can never settle a turn with an answered card.
 */
export function reminderCardsMember(cards: readonly ReminderCard[]): JsonObject {
    return {
        v: 1,
        items: cards.map((card, index) => ({
            n: index + 1, reminderId: card.reminderId, text: card.text, date: card.date, h: card.h, m: card.m, zone: card.zone, state: 'pending',
        })),
    }
}

export type EffectiveOutcome = 'pending' | 'expired' | 'confirmed' | 'confirmed-removed' | 'dismissed'

/**
 * What a card means now. Only the list says a reminder exists: an item with the card's `reminderId` is a confirmed card
 * whatever was stored; a stored `confirmed` with no item is "confirmed, later removed"; a pending card whose time has
 * passed is expired.
 */
export function effectiveOutcome(card: ReminderCard, listHasItem: boolean, past = false): EffectiveOutcome {
    if (listHasItem) {
        return 'confirmed'
    }
    if (card.state === 'confirmed') {
        return 'confirmed-removed'
    }
    if (card.state === 'dismissed') {
        return 'dismissed'
    }
    return past ? 'expired' : 'pending'
}
