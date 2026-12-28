import { getSavedConversation, writeReminderCardOutcome } from '../conversations/conversationStore'
import { readOnlyReason } from '../conversations/conversationModel'
import { readReminderCards, type ReminderCard } from '../conversations/reminderCards'
import { cardStanding, type CardStanding } from '../conversations/reminderCardView'
import {
    createRemind, defaultRemindDeps, listRemind, liveViews, type RemindDeps, type RemindFailure, type RemindFailureReason,
} from './remindCommands'
import { REMIND_UPCOMING_CAP, countUpcoming, remindInstant, type RemindDerived } from './remindDue'

/**
 * What the person does to a reminder card: Confirm (also an Edit's Save, with the edited values) and Dismiss. Only the card
 * component calls these; the run's sink has no outcome function. A card is only a proposal: Confirm writes the reminder
 * through the creation path of the commands, and the card's outcome after it.
 */

export type CardFailureReason = RemindFailureReason | 'in-flight' | 'read-only' | 'no-turn' | 'unreadable' | 'no-card' | 'not-pending'
export type CardFailure = Omit<RemindFailure, 'reason'> & { reason: CardFailureReason }
export type CardValues = { text: string, date: string, h: number, m: number }
export interface CardRef { conversationId: string, turnId: string, n: number }
export type CardDeps = Partial<RemindDeps> & { requestSave?: () => void }
export type ConfirmCardResult =
    | { ok: true, id: string, armed: boolean, duplicate: boolean, outcomeWritten: boolean, notSent?: boolean }
    | CardFailure
export type DismissCardResult = { ok: true } | CardFailure

/** Asks the save loop for a save. It loads on use, so these commands stay out of the save loop's import graph (as the rest of the schedules do). */
function requestSaveLater(): void {
    void import('../../../globalApi.svelte').then((api) => { api.requestSaveNow() }).catch((error: unknown) => {
        console.error('Reminders: A save could not be requested:', error)
    })
}

/** The reminders this page is confirming right now; a second tap on one of them is refused. */
const inFlight = new Set<string>()

export function cardConfirmInFlight(reminderId: string): boolean {
    return inFlight.has(reminderId)
}

export function resetCardCommandsForTests(): void {
    inFlight.clear()
}

function refuse(reason: CardFailureReason): CardFailure {
    return { ok: false, reason }
}

/** The card of the stored turn, read fresh, or the reason it cannot be answered. */
function storedCard(ref: CardRef): { ok: true, card: ReminderCard } | CardFailure {
    const conversation = getSavedConversation(ref.conversationId)
    if (conversation === undefined) {
        return refuse('absent')
    }
    if (readOnlyReason(conversation) !== null) {
        return refuse('read-only')
    }
    const turn = conversation.turns.find((candidate) => candidate.id === ref.turnId && candidate.role === 'assistant')
    if (turn === undefined) {
        return refuse('no-turn')
    }
    const read = readReminderCards(turn)
    if (read.kind === 'newer') {
        return refuse('unreadable')
    }
    const card = read.kind === 'cards' ? read.cards.find((candidate) => candidate.n === ref.n) : undefined
    return card === undefined ? refuse('no-card') : { ok: true, card }
}

/**
 * Confirms a card. Order: (1) synchronous refusals, then the reminder is marked in flight; (2) the permission ask; (3) the arm
 * is awaited, and a failure writes nothing else; (4) in one synchronous step the card, the list and the cap are checked again
 * and the item (with the card's `reminderId`) is written, then the card's outcome, then a save is requested; (5) the in-flight
 * mark is removed. The item comes before the outcome, so every torn case reads as a confirmed card.
 */
export async function confirmReminderCard(ref: CardRef, values?: CardValues, partial?: CardDeps): Promise<ConfirmCardResult> {
    const deps: RemindDeps = { ...defaultRemindDeps(), ...partial }
    const requestSave = partial?.requestSave ?? requestSaveLater
    const found = storedCard(ref)
    if (found.ok === false) {
        return found
    }
    const { card } = found
    if (inFlight.has(card.reminderId)) {
        return refuse('in-flight')
    }
    const now = deps.now()
    const zone = deps.zone()
    const views = liveViews()
    if (views === null) {
        return { ok: false, reason: 'list-refused', listReason: 'container' }
    }
    const standing = cardStanding(card, views, now, zone, deps.canNotify())
    if (standing.outcome !== 'pending' && standing.outcome !== 'expired') {
        return refuse('not-pending')
    }
    const target = values ?? card
    const instant = remindInstant(target, zone)
    if (instant === null || instant <= now) {
        return refuse('past')
    }
    if (countUpcoming(views, now, zone) >= REMIND_UPCOMING_CAP) {
        return refuse('cap-reached')
    }
    inFlight.add(card.reminderId)
    try {
        let changed = false
        let outcomeWritten = false
        const result = await createRemind(
            { conversationId: ref.conversationId, text: values?.text ?? card.text, date: target.date, h: target.h, m: target.m },
            { ...partial, newId: () => card.reminderId },
            {
                recheck: () => {
                    const again = storedCard(ref)
                    const list = liveViews()
                    const stillPending = again.ok === true && again.card.reminderId === card.reminderId && again.card.state === 'pending'
                    const listed = list !== null && cardStanding(card, list, deps.now(), deps.zone(), deps.canNotify()).outcome === 'confirmed'
                    if (!stillPending || listed) {
                        changed = true
                        return { ok: false, reason: 'absent' }
                    }
                    return null
                },
                afterWrite: () => {
                    try {
                        outcomeWritten = writeReminderCardOutcome(ref.conversationId, ref.turnId, ref.n, { state: 'confirmed', decidedAt: deps.now() }).ok
                    } catch (error) {
                        console.error('Reminders: A card outcome could not be written:', error)
                    }
                    requestSave()
                },
            },
        )
        if (result.ok === false) {
            return changed ? refuse('not-pending') : result
        }
        return {
            ok: true, id: result.id, armed: result.armed, duplicate: result.duplicate, outcomeWritten,
            ...(result.notSent ? { notSent: true } : {}),
        }
    } finally {
        inFlight.delete(card.reminderId)
    }
}

/**
 * A card as the screen shows it: its effective outcome from the list, and for a confirmed card the item's list state (the
 * "Confirmed · Listed only" beside the word). A host that cannot notify reads listed only whatever the arm says.
 */
export async function readCardView(card: ReminderCard, partial?: Partial<RemindDeps>): Promise<CardStanding & { derived: RemindDerived | null }> {
    const deps: RemindDeps = { ...defaultRemindDeps(), ...partial }
    const listing = await listRemind(partial)
    const standing = cardStanding(card, listing.entries.map((entry) => entry.view), deps.now(), deps.zone(), deps.canNotify())
    const entry = listing.entries.find((candidate) => candidate.fields !== null && candidate.fields.id === card.reminderId)
    return { ...standing, derived: entry?.derived ?? null }
}

/** Dismisses a pending card: the outcome only, no item and no arm. Final. */
export function dismissReminderCard(ref: CardRef, partial?: CardDeps): DismissCardResult {
    const deps: RemindDeps = { ...defaultRemindDeps(), ...partial }
    const requestSave = partial?.requestSave ?? requestSaveLater
    const found = storedCard(ref)
    if (found.ok === false) {
        return found
    }
    if (inFlight.has(found.card.reminderId)) {
        return refuse('in-flight')
    }
    const views = liveViews()
    const standing = cardStanding(found.card, views ?? [], deps.now(), deps.zone(), deps.canNotify())
    if (standing.outcome !== 'pending' && standing.outcome !== 'expired') {
        return refuse('not-pending')
    }
    const written = writeReminderCardOutcome(ref.conversationId, ref.turnId, ref.n, { state: 'dismissed', decidedAt: deps.now() })
    if (written.ok === false) {
        return refuse(written.reason)
    }
    requestSave()
    return { ok: true }
}
