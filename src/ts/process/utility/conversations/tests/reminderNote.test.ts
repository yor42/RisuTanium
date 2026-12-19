/**
 * The outcome note lines and the per-request notes (R-T44, pure part). Guards of a new rule; the request-level rows are in
 * `utility/tests/reminderNoteRequest.svelte.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../schedules/pageCanNotify', () => ({ canNotify: () => ({ ok: true }) }))

import { DBState } from '../../../../stores.svelte'
import { readSchedules } from '../../schedules/scheduleList'
import { remindRaw, utc } from '../../schedules/tests/remindFixtures'
import { newConversationRecord, resetConversationWriter } from '../conversationStore'
import type { Conversation, Turn } from '../conversationModel'
import type { ReminderCard } from '../reminderCards'
import { REMINDER_NOTE_LINE_MAX, cardStanding, reminderNoteLine } from '../reminderCardView'
import { reminderNotes } from '../reminderNote'

const NOW = utc('2026-12-19T08:00:00Z')
const card = (n: number, extra: Partial<ReminderCard> = {}): ReminderCard => ({
    n, reminderId: `rid-${n}`, text: `Call ${n}`, date: '2026-12-20', h: 9, m: 5, zone: 'Asia/Seoul', state: 'pending', ...extra,
})
const viewsOf = (...raws: unknown[]) => {
    const read = readSchedules(raws)
    return read.kind === 'list' ? read.items : []
}
const line = (c: ReminderCard, views = viewsOf(), can: { ok: true } | { ok: false, reason: 'host' } = { ok: true }) =>
    reminderNoteLine(c, cardStanding(c, views, NOW, 'UTC', can))

describe('R-T44 each state has its line', () => {
    test('the seven lines, exactly', () => {
        expect(line(card(1))).toBe('[Reminder card 1: pending, not answered yet]')
        expect(line(card(2, { date: '2020-01-01' }))).toBe('[Reminder card 2: expired, not answered]')
        expect(line(card(3, { state: 'dismissed', decidedAt: 1 }))).toBe('[Reminder card 3: dismissed by the user]')
        expect(line(card(4, { state: 'confirmed', decidedAt: 1 }))).toBe('[Reminder card 4: confirmed, later removed from the list]')
        const item = viewsOf(remindRaw('rid-5', '2026-12-31', 7, 45, { zone: 'Europe/Paris' }))
        expect(line(card(5), item)).toBe('[Reminder card 5: confirmed, due 2026-12-31 07:45 Europe/Paris]')
        expect(line(card(5), item, { ok: false, reason: 'host' })).toBe('[Reminder card 5: confirmed, due 2026-12-31 07:45 Europe/Paris, listed only on this device]')
    })

    test('the list decides, not the stored word: a stored confirmed card with an item and a stored pending one with an item both read confirmed', () => {
        const item = viewsOf(remindRaw('rid-1', '2026-12-31', 7, 45, { zone: 'UTC' }))
        expect(line(card(1, { state: 'confirmed', decidedAt: 1 }), item)).toContain('confirmed, due 2026-12-31 07:45 UTC')
        expect(line(card(1), item)).toContain('confirmed, due 2026-12-31 07:45 UTC')
        expect(line(card(1, { state: 'confirmed', decidedAt: 1 }))).toContain('later removed')
    })

    test('a line never passes 120 code points and a zone with control characters stays on one line', () => {
        const item = viewsOf(remindRaw('rid-1', '2026-12-31', 7, 45, { zone: `A\nB${'x'.repeat(400)}` }))
        const text = line(card(1), item, { ok: false, reason: 'host' })
        expect(Array.from(text).length).toBeLessThanOrEqual(REMINDER_NOTE_LINE_MAX)
        expect(text).not.toContain('\n')
        expect(text.endsWith(', listed only on this device]')).toBe(true)
    })
})

describe('reminderNotes sources', () => {
    beforeEach(() => {
        DBState.db = {} as never
        resetConversationWriter()
    })
    afterEach(() => resetConversationWriter())

    const stored = (turns: Turn[]): void => {
        const conversation: Conversation = { id: 'c1', record: newConversationRecord({ workspaceId: null, preset: null, firstText: 'x', at: 1 }), turns }
        ;(DBState.db as unknown as { utilityConversations: Conversation[] }).utilityConversations = [conversation]
    }
    const assistant = (id: string, extra: Partial<Turn> = {}): Turn => ({ id, role: 'assistant', content: 'r', at: 1, state: 'done', ...extra })

    test('a turn whose settle was refused uses its in-memory cards; a stored turn uses its stored cards, not the memory copy', () => {
        stored([{ id: 'u1', role: 'user', content: 'q', at: 1 }])
        const memory = new Map([['a1', [card(1)]]])
        const refused = reminderNotes({ conversationId: 'c1', priorIds: ['u1', 'a1'], memoryCards: memory, through: null, now: NOW, zone: 'UTC', views: [] })
        expect(refused.byTurn.get('a1')).toBe('[Reminder card 1: pending, not answered yet]')

        stored([{ id: 'u1', role: 'user', content: 'q', at: 1 }, assistant('a1', { reminderCards: { v: 1, items: [card(1, { state: 'dismissed', decidedAt: 2 })] } })])
        const settled = reminderNotes({ conversationId: 'c1', priorIds: ['u1', 'a1'], memoryCards: memory, through: null, now: NOW, zone: 'UTC', views: [] })
        expect(settled.byTurn.get('a1')).toBe('[Reminder card 1: dismissed by the user]')
    })

    test('no cards anywhere gives no notes; a newer member gives none', () => {
        stored([assistant('a1'), assistant('a2', { reminderCards: { v: 2, items: [] } })])
        const none = reminderNotes({ conversationId: 'c1', priorIds: ['a1', 'a2'], memoryCards: new Map(), through: null, now: NOW, zone: 'UTC', views: [] })
        expect(none.byTurn.size).toBe(0)
        expect(none.afterSummary).toBe('')
    })

    test('turns at or before the compaction point give at most the last three lines after the summary', () => {
        stored([
            assistant('a1', { reminderCards: { v: 1, items: [card(1), card(2), card(3)] } }),
            assistant('a2', { reminderCards: { v: 1, items: [card(1)] } }),
            assistant('a3', { reminderCards: { v: 1, items: [card(1, { state: 'dismissed', decidedAt: 1 })] } }),
        ])
        const notes = reminderNotes({ conversationId: 'c1', priorIds: ['a1', 'a2', 'a3'], memoryCards: new Map(), through: 'a2', now: NOW, zone: 'UTC', views: [] })
        expect(notes.afterSummary.split('\n')).toEqual([
            '[Reminder card 2: pending, not answered yet]',
            '[Reminder card 3: pending, not answered yet]',
            '[Reminder card 1: pending, not answered yet]',
        ])
        expect([...notes.byTurn.keys()]).toEqual(['a3'])
    })
})
