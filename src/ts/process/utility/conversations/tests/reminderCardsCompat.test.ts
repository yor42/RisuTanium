/**
 * Compatibility guards for conversations whose assistant turns carry `reminderCards` (R-T46, R-T47). They pass on the base too:
 * extras travel on a turn, so the cards ride the store2 frames (and so a `.rtb`) unchanged, and the page-side copy the importer
 * keeps (`toPlainJson`) holds them. The `.bin` leave-out itself is content-blind (it removes the whole key) and is covered by
 * `binExportConversations.svelte.test.ts`, which this change leaves green.
 */
import { describe, expect, test } from 'vitest'
import { toPlainJson } from '../../../../storage/store2/codec/normalize'
import { assembled, conversation as codecConversation, dbWith, plain, turn as codecTurn } from '../../../../storage/tests/store2/conversationFixtures'
import { roundTrip } from '../../../../storage/tests/store2/codecFixtures'
import { readReminderCards, reminderCardsMember, type ReminderCard } from '../reminderCards'
import type { Turn } from '../conversationModel'

const card = (n: number, extra: Partial<ReminderCard> = {}): ReminderCard => ({
    n, reminderId: `rid-${n}`, text: `Call ${n}`, date: '2026-06-11', h: 9, m: 30, zone: 'Asia/Seoul', state: 'pending', ...extra,
})

const NEWER = { v: 2, items: [{ anything: true }], future: { deep: [1, 2, 3] } }
const withCards = () => dbWith([
    codecConversation('c1', [
        codecTurn('u1', 'user', 'remind me'),
        codecTurn('a1', 'assistant', 'proposed', { reminderCards: { ...reminderCardsMember([card(1), card(2)]), extraMember: { kept: true } } }),
        codecTurn('a2', 'assistant', 'from a newer build', { reminderCards: NEWER }),
    ]),
])

describe('R-T47 a turn with reminderCards in the store2 frames a .rtb carries', () => {
    test('the cards come back whole and a second encode writes the very same bytes', () => {
        const source = withCards()
        const trip = roundTrip(source)

        const read = assembled(trip.first)
        expect(plain(read)).toEqual(plain(source.utilityConversations))
        expect(readReminderCards((read[0].turns as Turn[])[1])).toMatchObject({ kind: 'cards' })
        expect(readReminderCards((read[0].turns as Turn[])[2])).toEqual({ kind: 'newer' })
        expect((read[0].turns as Turn[])[2].reminderCards).toEqual(NEWER)

        const digests = (tree: typeof trip.first) => tree.units.map((unit) => `${unit.identity}:${unit.digest}`).sort()
        expect(digests(trip.second)).toEqual(digests(trip.first))
    })
})

describe('R-T46 conversations with cards on the upstream import path', () => {
    test('the plain copy the importer keeps holds the cards and the newer member unchanged', () => {
        const source = withCards()
        expect(toPlainJson(source.utilityConversations)).toEqual(plain(source.utilityConversations))
    })
})
