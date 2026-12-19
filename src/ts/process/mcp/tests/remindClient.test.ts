/**
 * The reminder client and its per-loop sink (R-T13, R-T43). Guards of new modules (no base to run on); evidence is the
 * mutants they kill. A call only adds a pending proposal to the run's sink: it never writes a reminder or an arm, and the
 * client never throws, so every failure is an `Error: ...` text.
 */
import { describe, test, expect } from 'vitest'
import { RemindClient, REMIND_TOOL, REMIND_URL, runRemindTool } from '../remindclient'
import { createReminderSink, registerReminderSink, reminderSinkOf, type ReminderSink } from '../reminderSink'
import { newToolLoop, type ToolLoopState } from '../../request/toolLoop'

// 2026-06-10 10:00:30 UTC. A zone with no daylight saving keeps the wall dates exact.
const NOW = Date.UTC(2026, 5, 10, 10, 0, 30)
const ZONE = 'Asia/Seoul'
const deps = { now: () => NOW, zone: () => ZONE }
const PROPOSED = 'Proposed to the user as a card; it is not set until the user confirms.'

let counter = 0
const sinkLoop = (): { loop: ToolLoopState, sink: ReminderSink } => {
    const loop = newToolLoop(null)
    const sink = createReminderSink(() => `rid-${++counter}`)
    registerReminderSink(loop, sink)
    return { loop, sink }
}

const run = (args: unknown, loop: ToolLoopState | undefined) => runRemindTool('propose_reminder', args, loop, deps)

describe('R-T13 propose_reminder', () => {
    test('names: url, one tool, schema requires text', async () => {
        expect(REMIND_URL).toBe('internal:remind')
        expect(await new RemindClient().getToolList()).toEqual([REMIND_TOOL])
        expect(REMIND_TOOL.name).toBe('propose_reminder')
        expect(REMIND_TOOL.inputSchema.required).toEqual(['text'])
    })

    test('a call adds one pending proposal with a fresh reminderId, in the page zone, and says it is not set', () => {
        const { loop, sink } = sinkLoop()
        expect(run({ text: 'Call Mia', at: '2026-06-10T19:30' }, loop)).toBe(PROPOSED)
        expect(run({ text: 'Stretch', in_minutes: 90 }, loop)).toBe(PROPOSED)
        const cards = sink.cards()
        expect(cards).toHaveLength(2)
        expect(cards[0]).toMatchObject({ n: 1, text: 'Call Mia', date: '2026-06-10', h: 19, m: 30, zone: ZONE, state: 'pending' })
        // 10:00:30 UTC + 90 minutes, rounded up to the minute, is 20:31 in Seoul.
        expect(cards[1]).toMatchObject({ n: 2, text: 'Stretch', date: '2026-06-10', h: 20, m: 31, zone: ZONE, state: 'pending' })
        expect(cards[0].reminderId).not.toBe(cards[1].reminderId)
    })

    test('the client never takes a conversation or an id from the arguments (MR21)', () => {
        const { loop, sink } = sinkLoop()
        run({ text: 'x', in_minutes: 5, conversationId: 'other', reminderId: 'mine', state: 'confirmed' }, loop)
        expect(sink.cards()[0].reminderId).toMatch(/^rid-/)
        expect(JSON.stringify(sink.cards())).not.toContain('other')
        expect(sink.cards()[0].state).toBe('pending')
    })

    test('no sink registered, or no loop: reminders cannot be proposed here (MR22)', () => {
        expect(run({ text: 'x', in_minutes: 5 }, newToolLoop(null))).toBe("Error: reminders can't be proposed here.")
        expect(run({ text: 'x', in_minutes: 5 }, undefined)).toBe("Error: reminders can't be proposed here.")
    })

    test('the fourth proposal of a run is refused and adds no card (MR25)', () => {
        const { loop, sink } = sinkLoop()
        for (let i = 0; i < 3; i++) {
            expect(run({ text: `r${i}`, in_minutes: 10 + i }, loop)).toBe(PROPOSED)
        }
        expect(run({ text: 'r3', in_minutes: 20 }, loop)).toBe('Error: at most 3 reminders can be proposed in one reply.')
        expect(sink.cards()).toHaveLength(3)
    })

    test.each([
        ['past', { text: 'x', at: '2026-06-10T18:59' }],
        ['under one minute ahead', { text: 'x', at: '2026-06-10T19:01' }],
        ['malformed at', { text: 'x', at: '2026-06-10 19:30' }],
        ['impossible date', { text: 'x', at: '2026-02-30T10:00' }],
        ['impossible time', { text: 'x', at: '2026-06-11T24:00' }],
        ['both at and in_minutes', { text: 'x', at: '2026-06-11T10:00', in_minutes: 5 }],
        ['neither', { text: 'x' }],
        ['fractional minutes', { text: 'x', in_minutes: 1.5 }],
        ['zero minutes', { text: 'x', in_minutes: 0 }],
        ['more than 366 days (minutes)', { text: 'x', in_minutes: 366 * 24 * 60 + 1 }],
        ['more than 366 days (at)', { text: 'x', at: '2027-06-13T10:00' }],
        ['missing text', { in_minutes: 5 }],
        ['blank text', { text: '   ', in_minutes: 5 }],
        ['text over 500 code points', { text: 'a'.repeat(501), in_minutes: 5 }],
        ['text over 500 code points (emoji)', { text: '😀'.repeat(501), in_minutes: 5 }],
        ['C0 control (tab)', { text: 'a\tb', in_minutes: 5 }],
        ['C0 control (CR)', { text: 'a\rb', in_minutes: 5 }],
        ['NUL', { text: 'a\u0000b', in_minutes: 5 }],
        ['DEL', { text: 'a\u007Fb', in_minutes: 5 }],
        ['C1 control', { text: 'a\u0085b', in_minutes: 5 }],
        ['lone high surrogate', { text: 'a\uD800b', in_minutes: 5 }],
        ['lone low surrogate', { text: 'a\uDC00b', in_minutes: 5 }],
        ['not an object', 'text'],
        ['null', null],
    ])('%s: an Error text and no card (MR87)', (_name, args) => {
        const { loop, sink } = sinkLoop()
        expect(run(args, loop)).toMatch(/^Error: /)
        expect(sink.cards()).toEqual([])
    })

    test('the bounds themselves are accepted: 500 code points, a newline, one minute ahead, 366 days ahead', () => {
        const { loop, sink } = sinkLoop()
        expect(run({ text: 'a'.repeat(499) + '😀', in_minutes: 1 }, loop)).toBe(PROPOSED)
        expect(run({ text: 'two\nlines', in_minutes: 366 * 24 * 60 - 1 }, loop)).toBe(PROPOSED)
        expect(sink.cards()).toHaveLength(2)
    })

    test('the card text is kept literal: bidi controls are stored as written', () => {
        const { loop, sink } = sinkLoop()
        run({ text: 'pay ‮evil', in_minutes: 5 }, loop)
        expect(sink.cards()[0].text).toBe('pay ‮evil')
    })

    test('a call through the client never throws and answers with text', async () => {
        const { loop } = sinkLoop()
        const out = await new RemindClient().callTool('propose_reminder', { text: 'x', in_minutes: 'soon' }, { toolLoop: loop })
        expect(out).toHaveLength(1)
        expect(out[0].type).toBe('text')
        expect((out[0] as { text: string }).text).toMatch(/^Error: /)
        const other = await new RemindClient().callTool('nope', {}, { toolLoop: loop })
        expect((other[0] as { text: string }).text).toBe('Unknown tool: nope')
    })
})

describe('R-T43 the model cannot answer a card (MC-13233)', () => {
    test('the sink exposes proposing and reading, and no outcome, confirm or dismiss function (MR74)', () => {
        const { sink } = sinkLoop()
        expect(Object.keys(sink).sort()).toEqual(['cards', 'propose'])
    })

    test('a scripted model calling propose_reminder with confirm-like arguments leaves every card pending', () => {
        const { loop, sink } = sinkLoop()
        const scripted = [
            { text: 'a', in_minutes: 10, state: 'confirmed', decidedAt: 1, confirm: true, confirmed: true },
            { text: 'b', in_minutes: 11, outcome: { state: 'confirmed' }, n: 1, reminderId: 'x' },
        ]
        for (const args of scripted) {
            run(args, loop)
        }
        expect(sink.cards().map((card) => card.state)).toEqual(['pending', 'pending'])
        expect(sink.cards().every((card) => card.decidedAt === undefined)).toBe(true)
    })

    test('other tool names with confirm-like arguments reach nothing', () => {
        const { loop, sink } = sinkLoop()
        for (const name of ['confirm_reminder', 'dismiss_reminder', 'create_reminder', 'update_checklist']) {
            expect(runRemindTool(name, { n: 1, state: 'confirmed', text: 'x', in_minutes: 5 }, loop, deps)).toBe(`Unknown tool: ${name}`)
        }
        expect(sink.cards()).toEqual([])
    })

    test('a sink is bound to its own loop: another loop has none', () => {
        const a = sinkLoop()
        const b = newToolLoop(null)
        expect(reminderSinkOf(b)).toBeUndefined()
        expect(reminderSinkOf(a.loop)).toBe(a.sink)
    })

    test('cards() hands out copies: changing one cannot answer a card', () => {
        const { loop, sink } = sinkLoop()
        run({ text: 'a', in_minutes: 10 }, loop)
        const copy = sink.cards()
        copy[0].state = 'confirmed'
        expect(sink.cards()[0].state).toBe('pending')
    })
})
