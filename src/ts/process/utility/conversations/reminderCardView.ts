import { remindInstant, type RemindCanNotify } from '../schedules/remindDue'
import { readRemindFields, type RemindFields } from '../schedules/remindRule'
import type { ScheduleView } from '../schedules/scheduleList'
import { effectiveOutcome, type EffectiveOutcome, type ReminderCard } from './reminderCards'

/**
 * What a reminder card means now, read from the reminder list, and the one line the outcome note says about it. Pure: the
 * list views, the clock, the zone and the capability are inputs. Only the list says a reminder exists.
 */

/** The longest outcome-note line, in code points. */
export const REMINDER_NOTE_LINE_MAX = 120

export interface CardStanding {
    outcome: EffectiveOutcome
    /** The list item with the card's `reminderId` when it is readable; its time is the card's due time (an Edit wins). */
    item: RemindFields | null
    /** A confirmed card whose host cannot notify: the item is only listed. */
    listedOnly: boolean
}

/** The card's standing: an item with its `reminderId` in the list is a confirmed card, whatever the stored state says. */
export function cardStanding(card: ReminderCard, views: readonly ScheduleView[], now: number, zone: string, can: RemindCanNotify): CardStanding {
    let listHasItem = false
    let item: RemindFields | null = null
    for (const view of views) {
        if (view.status === 'unreadable' || view.envelope.action !== 'remind' || view.envelope.id !== card.reminderId) {
            continue
        }
        listHasItem = true
        item = view.status === 'readable' ? readRemindFields(view.raw) : null
        break
    }
    const instant = remindInstant(card, zone)
    const outcome = effectiveOutcome(card, listHasItem, instant === null || instant <= now)
    return { outcome, item, listedOnly: outcome === 'confirmed' && can.ok === false }
}

function pad2(value: number): string {
    return String(value).padStart(2, '0')
}

/** Text of a stored value made safe for one line: control characters and line separators become spaces. */
function oneLine(text: string): string {
    return text.replace(/\p{Cc}|\p{Zl}|\p{Zp}/gu, ' ')
}

/** The note line of one card, at most `REMINDER_NOTE_LINE_MAX` code points; only the zone is cut to fit. */
export function reminderNoteLine(card: ReminderCard, standing: CardStanding): string {
    const head = `[Reminder card ${card.n}: `
    switch (standing.outcome) {
        case 'pending':
            return `${head}pending, not answered yet]`
        case 'expired':
            return `${head}expired, not answered]`
        case 'dismissed':
            return `${head}dismissed by the user]`
        case 'confirmed-removed':
            return `${head}confirmed, later removed from the list]`
        case 'confirmed': {
            const due = standing.item ?? card
            const zone = oneLine(standing.item === null ? card.zone : standing.item.zone ?? card.zone)
            const tail = standing.listedOnly ? ', listed only on this device]' : ']'
            const lead = `${head}confirmed, due ${due.date} ${pad2(due.h)}:${pad2(due.m)}`
            const fixed = Array.from(lead).length + Array.from(tail).length
            const room = REMINDER_NOTE_LINE_MAX - fixed - 1
            const shown = room > 0 ? Array.from(zone).slice(0, room).join('') : ''
            return `${lead}${shown === '' ? '' : ` ${shown}`}${tail}`
        }
    }
}

/** The note lines of a turn's cards, in card order. */
export function reminderNoteLines(cards: readonly ReminderCard[], views: readonly ScheduleView[], now: number, zone: string, can: RemindCanNotify): string[] {
    return cards.map((card) => reminderNoteLine(card, cardStanding(card, views, now, zone, can)))
}
