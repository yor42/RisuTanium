// @vitest-environment jsdom

/**
 * The outcome note of reminder cards in the request (R-T44, R-T45). REAL: the conversation engine, the conversation writer, the
 * card reader and the reminder list reader. MOCKED: the model request (captured), the context window, the tokenizer, `DBState`
 * (a plain object), the save request and the page's notify capability. Guards of a new rule; the mutants that kill them are
 * "the note comes after the empty-content filter", "the note is stored in the content", "the note is unbounded", "a turn without
 * cards gets a note", "the note reaches a summary request", "the due time comes from the card", "the note is read from the shown
 * copy" and "a confirmed card where the host cannot notify reads plain confirmed".
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
    can: { ok: true } as { ok: true } | { ok: false, reason: 'host' | 'app' | 'later-update' },
    /** The devices of the server's last answer about reminders; null where no server answered. */
    server: null as Array<{ id: string, name: string, reminders: boolean }> | null,
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../request/interceptorSuppression', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../request/interceptorSuppression')>()),
    limitInterceptorsFor: vi.fn(),
}))
vi.mock('../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: h.limit,
}))
vi.mock('../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../storage/store2/saveLoop')>()),
    isSaveLoopParked: () => false,
    isSaveLoopStopped: () => false,
}))
vi.mock('../../../tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../schedules/remindServer', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../schedules/remindServer')>()),
    lastServerView: () => h.server === null ? null : { kind: 'ok', base: null, devices: h.server, items: [] },
}))
vi.mock('../schedules/pageCanNotify', () => ({ canNotify: () => h.can, markNotificationThrew: vi.fn() }))

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import type { Conversation, Placeholder } from '../conversations/conversationModel'
import { getSavedConversation, resetConversationWriter, setConversationHooks, writeReminderCardOutcome } from '../conversations/conversationStore'
import { remindRaw } from '../schedules/tests/remindFixtures'
import { compactUtilityNow, newUtilityConversation, sendUtility, setUtilityPrompts, utilitySelection, utilityConversation } from '../utilityConversation.svelte'

type Chat = { role: string, content: string }
type Arg = { formated: Chat[] }
type Db = Record<string, unknown> & { utilityConversations?: Array<Conversation | Placeholder> }
const db = () => DBState.db as unknown as Db

const SUMMARY_MARK = 'Summarize the conversation'
const SUMMARY_PREFIX = 'Summary of the earlier part of this conversation:'
const isSummary = (call: unknown[]) => (call[0] as Arg).formated[0]?.content.startsWith(SUMMARY_MARK) === true
const summaryCalls = () => h.request.mock.calls.filter(isSummary)
const mainCalls = () => h.request.mock.calls.filter((call) => !isSummary(call))
const lastMain = (): Chat[] => (mainCalls().at(-1)![0] as Arg).formated

const FUTURE = '2999-06-11'
const PAST = '2020-06-11'
const card = (n: number, extra: Record<string, unknown> = {}) => ({
    n, reminderId: `rid-${n}`, text: `Call ${n}`, date: FUTURE, h: 9, m: 30, zone: 'Asia/Seoul', state: 'pending', ...extra,
})
const member = (...items: unknown[]) => ({ v: 1, items })

function seedDb(extra: Record<string, unknown> = {}): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        maxContext: 200_000,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        ...extra,
    }
}

beforeEach(async () => {
    utilityConversation.mode = 'utility'
    h.request.mockReset()
    h.limit.mockReset()
    h.can = { ok: true }
    h.server = null
    h.request.mockImplementation(async (arg: Arg) => (isSummary([arg]) ? { type: 'success', result: 'SUMMARY' } : { type: 'success', result: 'reply' }))
    h.limit.mockReturnValue(undefined)
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: vi.fn(), fetchLogRedactor: () => (_field, text) => text })
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts({ confirmDeleteOldest: vi.fn(async () => true), confirmCap: vi.fn(async () => false) })
    utilitySelection.presetId = 'p1'
    await newUtilityConversation(async () => true)
})

afterEach(() => {
    utilityConversation.mode = 'utility'
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
})

const openId = () => utilityConversation.conversationId

/** Stores `reminderCards` on the stored assistant turn at `index`, as the settle would have; the shown copy never carries it. */
function giveCards(value: unknown, index = 1): void {
    const conversation = getSavedConversation(openId())!
    const turns = conversation.turns.map((turn, at) => (at === index ? { ...turn, reminderCards: value } : turn))
    db().utilityConversations = (db().utilityConversations ?? []).map((item) => (item.id === conversation.id ? { ...conversation, turns } : item))
}

async function oneExchange(): Promise<void> {
    expect((await sendUtility('p1', 'hello')).status).toBe('sent')
    h.request.mockClear()
}

describe('R-T45 a conversation without cards sends the request as before', () => {
    test('no card, no note: the request is exactly the system text, the turns and the new message', async () => {
        await oneExchange()
        await sendUtility('p1', 'next')
        expect(lastMain()).toEqual([
            { role: 'system', content: 'Fix it.' },
            { role: 'user', content: 'hello' },
            { role: 'assistant', content: 'reply' },
            { role: 'user', content: 'next' },
        ])
    })
})

describe('R-T44 the outcome note', () => {
    test('a pending card adds a blank line and its line to the assistant turn, in the request only', async () => {
        await oneExchange()
        giveCards(member(card(1)))
        await sendUtility('p1', 'next')

        expect(lastMain()[2]).toEqual({ role: 'assistant', content: 'reply\n\n[Reminder card 1: pending, not answered yet]' })
        expect(getSavedConversation(openId())!.turns[1].content).toBe('reply')
        expect(utilityConversation.turns[1].content).toBe('reply')
    })

    test('the note is read from the stored turn by id: the shown copy carries no cards (note from priorShown fails)', async () => {
        await oneExchange()
        expect(Object.keys(utilityConversation.turns[1])).not.toContain('reminderCards')
        giveCards(member(card(1, { state: 'dismissed', decidedAt: 5 })))
        await sendUtility('p1', 'next')
        expect(lastMain()[2].content).toBe('reply\n\n[Reminder card 1: dismissed by the user]')
    })

    test('a confirmed card says its due time from the list item, an edited time winning over the card', async () => {
        seedDb({ utilitySchedules: [remindRaw('rid-1', '2999-07-01', 8, 15, { zone: 'UTC' })] })
        await oneExchange()
        giveCards(member(card(1)))
        await sendUtility('p1', 'next')
        expect(lastMain()[2].content).toBe('reply\n\n[Reminder card 1: confirmed, due 2999-07-01 08:15 UTC]')
    })

    test('a confirmed card where the host cannot notify says listed only on this device', async () => {
        seedDb({ utilitySchedules: [remindRaw('rid-1', '2999-07-01', 8, 15, { zone: 'UTC' })] })
        await oneExchange()
        h.can = { ok: false, reason: 'host' }
        giveCards(member(card(1)))
        await sendUtility('p1', 'next')
        expect(lastMain()[2].content).toBe('reply\n\n[Reminder card 1: confirmed, due 2999-07-01 08:15 UTC, listed only on this device]')
    })

    test.each([
        ['a device with its reminder switch on', true, ''],
        ['every reminder switch off', false, ', listed only on this device'],
    ])('T47 where the host cannot notify but the server has %s', async (_name, reminders, tail) => {
        seedDb({ utilitySchedules: [remindRaw('rid-1', '2999-07-01', 8, 15, { zone: 'UTC' })] })
        await oneExchange()
        h.can = { ok: false, reason: 'host' }
        h.server = [{ id: 'd', name: 'Phone', reminders }]
        await import('../schedules/remindServerSync')
        await new Promise((done) => setTimeout(done, 0))
        giveCards(member(card(1)))
        await sendUtility('p1', 'next')
        expect(lastMain()[2].content).toBe(`reply\n\n[Reminder card 1: confirmed, due 2999-07-01 08:15 UTC${tail}]`)
    })

    test('a confirmed-stored card with no item says later removed; the stored word alone is not trusted', async () => {
        await oneExchange()
        giveCards(member(card(1, { state: 'confirmed', decidedAt: 5 })))
        await sendUtility('p1', 'next')
        expect(lastMain()[2].content).toBe('reply\n\n[Reminder card 1: confirmed, later removed from the list]')
    })

    test('a pending card stored as pending whose item exists reads confirmed (the torn case)', async () => {
        seedDb({ utilitySchedules: [remindRaw('rid-1', FUTURE, 9, 30, { zone: 'Asia/Seoul' })] })
        await oneExchange()
        giveCards(member(card(1)))
        await sendUtility('p1', 'next')
        expect(lastMain()[2].content).toBe(`reply\n\n[Reminder card 1: confirmed, due ${FUTURE} 09:30 Asia/Seoul]`)
    })

    test('a pending card whose time passed says expired', async () => {
        await oneExchange()
        giveCards(member(card(1, { date: PAST })))
        await sendUtility('p1', 'next')
        expect(lastMain()[2].content).toBe('reply\n\n[Reminder card 1: expired, not answered]')
    })

    test('confirming after the turn changes the next request, through the real outcome writer', async () => {
        await oneExchange()
        giveCards(member(card(1)))
        await sendUtility('p1', 'second')
        expect(lastMain()[2].content).toContain('pending, not answered yet')
        const turnId = getSavedConversation(openId())!.turns[1].id
        expect(writeReminderCardOutcome(openId(), turnId, 1, { state: 'dismissed', decidedAt: 9 })).toEqual({ ok: true })
        await sendUtility('p1', 'third')
        expect(lastMain()[2].content).toBe('reply\n\n[Reminder card 1: dismissed by the user]')
    })

    test('a turn with three cards gets three lines of at most 120 code points each, a long zone cut', async () => {
        seedDb({ utilitySchedules: [remindRaw('rid-1', '2999-07-01', 8, 15, { zone: 'Z'.repeat(500) })] })
        await oneExchange()
        giveCards(member(card(1), card(2), card(3, { date: PAST })))
        await sendUtility('p1', 'next')
        const lines = lastMain()[2].content.split('\n\n')[1].split('\n')
        expect(lines).toHaveLength(3)
        for (const line of lines) {
            expect(Array.from(line).length).toBeLessThanOrEqual(120)
        }
        expect(Array.from(lines[0]).length).toBe(120)
        expect(lines[0].startsWith('[Reminder card 1: confirmed, due 2999-07-01 08:15 ZZZ')).toBe(true)
    })

    test('a tool-only turn (no text) carries the note: it is attached before the empty-content filter', async () => {
        await oneExchange()
        giveCards(member(card(1)))
        const conversation = getSavedConversation(openId())!
        db().utilityConversations = (db().utilityConversations ?? []).map((item) => (item.id === conversation.id
            ? { ...conversation, turns: conversation.turns.map((turn, at) => (at === 1 ? { ...turn, content: '' } : turn)) }
            : item))
        utilityConversation.turns[1].content = ''
        await sendUtility('p1', 'next')
        expect(lastMain().map((message) => message.role)).toEqual(['system', 'user', 'assistant', 'user'])
        expect(lastMain()[2].content).toBe('[Reminder card 1: pending, not answered yet]')
    })

    test('a member this build cannot read gives no note and is left as stored', async () => {
        await oneExchange()
        giveCards({ v: 2, items: [card(1)] })
        await sendUtility('p1', 'next')
        expect(lastMain()[2].content).toBe('reply')
        expect(getSavedConversation(openId())!.turns[1].reminderCards).toEqual({ v: 2, items: [card(1)] })
    })

    test('a turn without cards gets no note while another turn does', async () => {
        await oneExchange()
        await sendUtility('p1', 'again')
        giveCards(member(card(1)), 3)
        await sendUtility('p1', 'third')
        const messages = lastMain()
        expect(messages[2].content).toBe('reply')
        expect(messages[4].content).toBe('reply\n\n[Reminder card 1: pending, not answered yet]')
    })

    test('a summary request never carries the note; the note of a compacted turn follows the summary', async () => {
        await oneExchange()
        await sendUtility('p1', 'again')
        giveCards(member(card(1), card(2), card(3), { ...card(1), n: 4, reminderId: 'rid-4' }), 1)
        h.request.mockClear()
        expect(await compactUtilityNow('p1')).toBe('stored')
        for (const call of summaryCalls()) {
            expect(JSON.stringify((call[0] as Arg).formated)).not.toContain('Reminder card')
        }
        h.request.mockClear()
        await sendUtility('p1', 'next')
        const summary = lastMain().find((message) => message.content.startsWith(SUMMARY_PREFIX))!
        expect(summary.content.startsWith(`${SUMMARY_PREFIX}\nSUMMARY\n\n[Reminder card`)).toBe(true)
        expect(summary.content.split('\n').filter((line) => line.startsWith('[Reminder card'))).toHaveLength(3)
        expect(JSON.stringify(lastMain().filter((message) => message.role !== 'system'))).not.toContain('Reminder card')
    })

    test('the note is never stored: the stored content and the card member are as before the request', async () => {
        await oneExchange()
        giveCards(member(card(1)))
        const before = JSON.stringify(getSavedConversation(openId())!.turns[1])
        await sendUtility('p1', 'next')
        expect(JSON.stringify(getSavedConversation(openId())!.turns[1])).toBe(before)
    })
})
