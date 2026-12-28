// @vitest-environment jsdom

/**
 * The reader of the replies that wait on the server, and what a request and the token cap make of them. REAL: the reader, the turns
 * the intake builds, the usage rules. FAKE: the server's list and body routes (scripted over record lines the runner builds), the
 * page that imports (it commits and then removes, as the intake does) and the proof of the runner's tree.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { readCompaction, type Conversation, type Turn } from '../../conversations/conversationModel'
import { addUsage, emptyUsage, readUsage, usedTokens } from '../../conversations/conversationUsage'
import { scheduledPairOf, readBlob } from '../scheduleIntake'
import { sourceBetween } from '../runSummary'
import { checklistHeader, listBasis } from '../checklistRecord'
import type { ChecklistItem } from '../../conversations/checklist'
import { schedRecordKey } from '../scheduleRecordKey'
import { basisOf, summaryHeader } from '../summaryRecord'
import { createWaitingReplies, fitWaiting, waitingTokens, withSummaries, withWaiting, type WaitingReply, type WaitingSeams } from '../waitingReplies'

/** The line the real `deliverNode` posts for the harness run (`nodeRunnerRun.test.ts` pins it). */
const DELIVERED = '{"v":1,"kind":"reply","key":"75ba2ecf-5f91-59b5-98ee-85d38b0236c5","restoreGen":0,"at":1797681600000,"bodyBytes":13,"blob":{"kind":"sched","v":1,"id":"r1","slot":"2026-12-19T11:55","slotAt":1797681300000,"conversationId":"c1","stamp":"stamp-1","text":"good morning","preset":{"id":"p1","name":"Fixer"},"format":"gpt4o","readRule":{"kind":"node-text","v":1,"usage":null}}}'
const SLOT_AT = 1_797_681_300_000
const DAY = 86_400_000

type Header = { key: string, kind: string, needs?: string[], bodyBytes: number, blob: Record<string, unknown> }
type Stored = { key: string, class: string, header: Header, body: Uint8Array }

const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text)
const fixture = (name: string): Header => JSON.parse(readFileSync(join(process.cwd(), 'src/ts/process/utility/schedules/tests/fixtures', name), 'utf8')) as Header

/** A reply record of slot `n` (days after the first), as the runner builds it. */
function record(n: number, text = `reply ${n}`, options: { usage?: number, blob?: Record<string, unknown>, header?: Partial<Header>, key?: string, cls?: string } = {}): Stored {
    const base = JSON.parse(DELIVERED) as Header
    const slotAt = SLOT_AT + n * DAY
    const slot = `2026-12-${19 + n}T11:55`
    const key = options.key ?? schedRecordKey('r1', slot, slotAt, 1)
    const body = bytesOf(text)
    const usage = options.usage === undefined ? null : { input: options.usage, output: 0, cacheRead: 0, cacheWrite: 0 }
    const header: Header = {
        ...base, key, bodyBytes: body.length,
        blob: { ...base.blob, slot, slotAt, text: `message ${n}`, readRule: { kind: 'node-text', v: 1, usage }, ...options.blob },
        ...options.header,
    }
    return { key, class: options.cls ?? 'deliver', header, body }
}

const tokens = (n: number) => ({ modelKey: 'm', reported: { input: n, output: 0, cacheRead: 0, cacheWrite: 0 }, estimated: null })

/** The server's records, the conversation the last commit holds and the one the runner's tree holds. */
function world(initial: Stored[] = []) {
    const records = new Map(initial.map((each) => [each.key, each]))
    let committed: Conversation = { id: 'c1', record: {} as Conversation['record'], turns: [{ id: 't1', role: 'user', content: 'earlier', at: 1 }] }
    let local = committed
    const calls: string[] = []
    const hooks: { list?: () => void, body?: (key: string) => void, proof?: () => void, listStatus?: number, listBody?: unknown, bodyStatus?: (key: string) => number | undefined, current?: () => boolean } = {}
    const sleeps: number[] = []
    const clock = { now: 0 }
    const reply = (status: number, body: unknown) => ({ status, body })

    const seams: WaitingSeams = {
        list: async (cursor) => {
            calls.push('list')
            hooks.list?.()
            if (hooks.listStatus !== undefined) {
                return reply(hooks.listStatus, hooks.listBody)
            }
            const all = [...records.values()].sort((a, b) => (a.key < b.key ? -1 : 1)).filter((each) => cursor === undefined || each.key > cursor)
            // Two to a page, so a list of more is read page by page.
            const items = all.slice(0, 2).map(({ key, class: cls, header }) => ({ key, class: cls, header }))
            return reply(200, { restoreGen: 0, items, next: all.length > 2 ? items[1].key : null })
        },
        body: async (key, offset, len) => {
            calls.push(`body ${key}`)
            hooks.body?.(key)
            const status = hooks.bodyStatus?.(key)
            if (status !== undefined) {
                return reply(status, { code: 'x' })
            }
            const found = records.get(key)
            return found === undefined ? reply(404, {}) : reply(200, { b64: Buffer.from(found.body.slice(offset, offset + len)).toString('base64'), total: found.body.length })
        },
        stamp: () => ({ known: true, stamp: 'stamp-1' }),
        runIds: () => new Set(['r1']),
        saved: () => local,
        currentTree: async (judge) => {
            calls.push('proof')
            hooks.proof?.()
            if (hooks.current?.() === false) {
                return { current: false }
            }
            local = committed
            return { current: true, value: judge() }
        },
        sleep: async (ms) => { sleeps.push(ms) },
        now: () => clock.now,
    }

    /** A page imports the record `key`: one step writes the turns and the usage, the commit follows, then the record is removed. */
    const importBy = (key: string): void => {
        const stored = records.get(key)!
        const blob = readBlob(JSON.stringify(stored.header.blob))!
        const { user, assistant } = scheduledPairOf(key, blob, new TextDecoder().decode(stored.body), 0)
        const usage = (blob.readRule as { usage: { input: number, output: number, cacheRead: number, cacheWrite: number } | null }).usage
        committed = {
            ...committed,
            record: { ...committed.record, usage: addUsage(readUsage(committed.record.usage), { modelKey: 'm', reported: usage, estimated: null }) } as unknown as Conversation['record'],
            turns: [...committed.turns, user, assistant],
        }
        records.delete(key)
    }

    return {
        records, calls, hooks, sleeps, clock, seams, importBy,
        /** What the runner's next fast-forward takes. */
        takeOver: () => { local = committed },
        get local() { return local },
        spend: (n: number) => { committed = { ...committed, record: { usage: addUsage(emptyUsage(), tokens(n)) } as unknown as Conversation['record'] } },
    }
}

const contents = (conversation: Conversation): unknown[] => conversation.turns.map((turn: Turn) => turn.content)
const total = (conversation: Conversation, replies: readonly WaitingReply[]): number => usedTokens(readUsage(conversation.record.usage)) + waitingTokens(conversation, replies)

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('what the runner reads', () => {
    test('the replies of the conversation, in slot order whatever the key order, with their usage and both turns', async () => {
        const w = world([record(0, 'first', { usage: 5, key: 'ffffffff' }), record(1, 'second', { usage: 7, key: 'aaaaaaaa' }), record(2, 'third', { key: 'cccccccc' })])
        const replies = (await createWaitingReplies(w.seams)('c1'))!
        expect(replies.map((each) => each.key)).toEqual(['ffffffff', 'aaaaaaaa', 'cccccccc'])
        expect(contents(withWaiting(w.local, replies))).toEqual(['earlier', 'message 0', 'first', 'message 1', 'second', 'message 2', 'third'])
        expect(waitingTokens(w.local, replies)).toBe(12)
        // The list is read before any body, and the proof after the last one.
        expect(w.calls[0]).toBe('list')
        expect(w.calls.at(-1)).toBe('proof')
    })

    test('one reply per occurrence: of two records of one slot the first by key', async () => {
        const w = world([record(0, 'second attempt', { key: 'bbbbbbbb' }), record(0, 'first attempt', { key: 'aaaaaaaa' })])
        const replies = (await createWaitingReplies(w.seams)('c1'))!
        expect(replies.map((each) => each.key)).toEqual(['aaaaaaaa'])
    })

    test('a paused record with text gives both turns, and one without text the schedule\'s message only', async () => {
        const withText = fixture('pauseStepsRecord.json')
        const without = fixture('pause016Record.json')
        const later = { ...without, key: 'later', blob: { ...without.blob, slot: '2026-12-20T11:55', slotAt: SLOT_AT + DAY } }
        const w = world([
            { key: withText.key, class: 'deliver', header: withText, body: bytesOf('Good morning!') },
            { key: 'later', class: 'deliver', header: later, body: new Uint8Array() },
        ])
        const replies = (await createWaitingReplies(w.seams)('c1'))!
        expect(replies).toHaveLength(2)
        const sent = withWaiting(w.local, replies)
        expect(sent.turns.map((turn) => [turn.role, turn.content])).toEqual([
            ['user', 'earlier'], ['user', 'good morning'], ['assistant', 'Good morning!'], ['user', 'good morning'], ['assistant', ''],
        ])
    })

    test('T18 what a page would hold, drop or never make a turn of is in neither the request nor the count, and stops nothing', async () => {
        const report = record(1, 'r', { usage: 100, header: { kind: 'exception-report' } })
        const bad = record(8, 'x', { usage: 100 })
        bad.body = Uint8Array.from([0xff])
        const cases = [
            record(0, 'other conversation', { usage: 100, blob: { conversationId: 'c2' } }),
            report,
            record(2, 'other stamp', { usage: 100, blob: { stamp: 'stamp-0' } }),
            record(3, 'schedule gone', { usage: 100, blob: { id: 'r9' } }),
            record(4, 'unknown need', { usage: 100, header: { needs: ['something-new'] } }),
            record(5, 'dropped', { usage: 100, cls: 'dropped' }),
            record(6, 'unreadable', { usage: 100, cls: 'unreadable' }),
            record(7, 'unknown read rule', { usage: 100, blob: { readRule: { kind: 'other', v: 1 } } }),
            bad,
            record(9, '', { usage: 100 }),
        ]
        const kept = record(10, 'kept', { usage: 1 })
        const w = world([...cases, kept])
        const replies = (await createWaitingReplies(w.seams)('c1'))!
        expect(replies.map((each) => each.key)).toEqual([kept.key])
        expect(waitingTokens(w.local, replies)).toBe(1)
    })

    test('T16 a page that imports at any point of the read leaves the reply in the request once and in the count once', async () => {
        const places = ['before the list', 'between list and body', 'between body and proof', 'between proof and claim', 'during the claim']
        for (const place of places) {
            const w = world([record(0, 'the reply', { usage: 40 })])
            w.spend(2)
            w.takeOver()
            const key = [...w.records.keys()][0]
            let done = false
            const act = (): void => {
                if (!done) {
                    done = true
                    w.importBy(key)
                }
            }
            if (place === 'before the list') {
                w.hooks.list = act
            } else if (place === 'between list and body') {
                w.hooks.body = act
            } else if (place === 'between body and proof') {
                w.hooks.proof = act
            }
            const replies = (await createWaitingReplies(w.seams)('c1'))!
            if (place === 'between proof and claim' || place === 'during the claim') {
                act()
                w.takeOver()
            }
            expect(contents(withWaiting(w.local, replies)), place).toEqual(['earlier', 'message 0', 'the reply'])
            expect(total(w.local, replies), place).toBe(42)
        }
    })

    test('a list, a body or a tree without a clear answer gives null; a 404 or 409 body leaves out that record only', async () => {
        for (const [name, set] of [
            ['list 500', (w: ReturnType<typeof world>) => { w.hooks.listStatus = 500 }],
            ['list throws', (w: ReturnType<typeof world>) => { w.hooks.list = () => { throw new Error('timeout') } }],
            ['body 500', (w: ReturnType<typeof world>) => { w.hooks.bodyStatus = () => 500 }],
            ['tree not current', (w: ReturnType<typeof world>) => { w.hooks.current = () => false }],
        ] as const) {
            const w = world([record(0)])
            set(w)
            expect(await createWaitingReplies(w.seams)('c1'), name).toBeNull()
        }
        for (const status of [404, 409]) {
            const first = record(0)
            const second = record(1)
            const w = world([first, second])
            w.hooks.bodyStatus = (key) => (key === first.key ? status : undefined)
            expect((await createWaitingReplies(w.seams)('c1'))!.map((each) => each.key)).toEqual([second.key])
        }
    })

    test('the tree is tried three times, two seconds apart', async () => {
        const w = world()
        let tries = 0
        w.hooks.current = () => (tries += 1) === 3
        expect(await createWaitingReplies(w.seams)('c1')).toEqual([])
        expect(w.sleeps).toEqual([2_000, 2_000])
    })

    test('a server that does not let the runner list the records gives none, with no proof asked', async () => {
        const w = world([record(0)])
        w.hooks.listStatus = 403
        w.hooks.listBody = { code: 'schedule-runner-refused' }
        expect(await createWaitingReplies(w.seams)('c1')).toEqual([])
        expect(w.calls).toEqual(['list'])
        w.hooks.listBody = { code: 'something-else' }
        expect(await createWaitingReplies(w.seams)('c1')).toBeNull()
    })

    test('a text is read once per runner, and again after its key left the list', async () => {
        const kept = record(0)
        const w = world([kept])
        const read = createWaitingReplies(w.seams)
        const bodies = () => w.calls.filter((call) => call.startsWith('body')).length
        await read('c1')
        await read('c1')
        expect(bodies()).toBe(1)
        w.records.delete(kept.key)
        await read('c1')
        w.records.set(kept.key, kept)
        await read('c1')
        expect(bodies()).toBe(2)
    })

    test('T24 and T27 more than 1 MiB of text: the newest is read, older ones are counted and not sent', async () => {
        const big = 'x'.repeat(700 * 1024)
        const w = world([record(0, 'small old', { usage: 1 }), record(1, big, { usage: 2 }), record(2, big, { usage: 4 })])
        const replies = (await createWaitingReplies(w.seams)('c1'))!
        expect(replies.map((each) => each.pair !== null)).toEqual([false, false, true])
        expect(withWaiting(w.local, replies).turns).toHaveLength(3)
        expect(waitingTokens(w.local, replies)).toBe(7)

        // A newest reply that is gone takes no room: the next one is the newest there is.
        const gone = record(2, big)
        const after = world([record(0, 'small old'), record(1, big.repeat(2)), gone])
        after.hooks.bodyStatus = (key) => (key === gone.key ? 404 : undefined)
        expect((await createWaitingReplies(after.seams)('c1'))!.map((each) => each.pair !== null)).toEqual([false, true])

        const alone = world([record(0, 'x'.repeat(2 * 1024 * 1024))])
        const one = (await createWaitingReplies(alone.seams)('c1'))!
        expect(one[0].pair?.assistant.content).toHaveLength(2 * 1024 * 1024)
    })

    test('after 45 s of reading bodies no further text is read', async () => {
        const w = world([record(0), record(1), record(2)])
        w.hooks.body = () => { w.clock.now += 46_000 }
        const replies = (await createWaitingReplies(w.seams)('c1'))!
        expect(replies.map((each) => each.pair !== null)).toEqual([false, false, true])
    })
})

describe('the replies that fit a request', () => {
    const saved: Conversation = { id: 'c1', record: {} as Conversation['record'], turns: [] }
    const many = async (count: number): Promise<WaitingReply[]> => (await createWaitingReplies(world(Array.from({ length: count }, (_, n) => record(n))).seams)('c1'))!

    test('the oldest are left out until it fits, a pair as a whole', async () => {
        const replies = await many(5)
        const fitted = await fitWaiting(saved, replies, async (candidate) => candidate.turns.length > 4)
        expect(fitted.map((each) => each.key)).toEqual(replies.slice(3).map((each) => each.key))
        expect(await fitWaiting(saved, replies, async () => false)).toEqual(replies)
        expect(await fitWaiting(saved, replies, async () => true)).toEqual([])
    })

    test('at most nine estimates for 256 replies; a check that throws counts as fitting; nothing to send asks nothing', async () => {
        const base = (await many(1))[0]
        const replies = Array.from({ length: 256 }, (_, n) => ({ ...base, key: `k${n}` }))
        for (const keep of [0, 1, 100, 255]) {
            const tooLong = vi.fn(async (candidate: Conversation) => candidate.turns.length > keep * 2)
            expect((await fitWaiting(saved, replies, tooLong)).length).toBe(keep)
            expect(tooLong.mock.calls.length).toBeLessThanOrEqual(9)
        }
        expect(await fitWaiting(saved, replies, async () => { throw new Error('estimate') })).toHaveLength(256)
        const never = vi.fn(async () => true)
        expect(await fitWaiting(saved, [{ ...base, pair: null }], never)).toEqual([])
        expect(never).not.toHaveBeenCalled()
    })

    test('a conversation with no waiting reply is the request\'s own', () => {
        expect(withWaiting(saved, [])).toBe(saved)
    })
})

/** A summary record that covers `saved` through `through` on top of the summary `saved` holds, as the runner builds it. */
async function summaryRecord(
    saved: Conversation, through: string, createdAt: number, text: string, usage: number, key = schedRecordKey('r1', `s${createdAt}`, createdAt, 9 as 1),
): Promise<Stored> {
    const previous = readCompaction(saved) ?? null
    const from = previous === null ? 0 : saved.turns.findIndex((turn) => turn.id === previous.through) + 1
    const source = sourceBetween(saved, previous, from, saved.turns.findIndex((turn) => turn.id === through))
    const body = bytesOf(text)
    const blob = {
        conversationId: 'c1', through, basis: await basisOf(source), createdAt, modelKey: 'm',
        usage: { input: usage, output: 0, cacheRead: 0, cacheWrite: 0 },
    }
    const header = JSON.parse(summaryHeader({ key, restoreGen: 0, at: createdAt, bodyBytes: body.length, blob })) as Header
    return { key, class: 'deliver', header, body }
}

const summaryMember = (summary: string, through: string, createdAt: number) => ({ summary, through, createdAt, modelKey: 'm' })
const summarized = (conversation: Conversation, compaction: unknown): Conversation => ({ ...conversation, record: { ...conversation.record, compaction } as Conversation['record'] })

describe('waiting summaries', () => {
    test('W1 a summary counts while it waits, also when it does not fit, applies only while it fits, and fitting keeps it', async () => {
        const w = world([record(0, 'the reply', { usage: 5 })])
        const made = await summaryRecord(w.local, 't1', 100, 'SUMMED', 40)
        w.records.set(made.key, made)

        const replies = (await createWaitingReplies(w.seams)('c1'))!

        expect(replies.map((each) => each.summary !== undefined)).toEqual([true, false])
        expect(replies[0]).toMatchObject({ key: made.key, pair: null, slotAt: 100 })
        expect(withSummaries(w.local, replies).record.compaction).toEqual(summaryMember('SUMMED', 't1', 100))
        expect(withWaiting(w.local, replies).record.compaction).toEqual(summaryMember('SUMMED', 't1', 100))
        expect(w.local.record.compaction).toBeUndefined()
        expect(waitingTokens(w.local, replies)).toBe(45)
        // Stored: neither counted nor applied again.
        const stored = summarized(w.local, summaryMember('SUMMED', 't1', 100))
        expect(waitingTokens(stored, replies)).toBe(5)
        expect(withSummaries(stored, replies)).toBe(stored)
        // A covered turn changed: it no longer applies, and was still paid for.
        const changed = { ...w.local, turns: [{ ...w.local.turns[0], content: 'edited' }] }
        expect(withSummaries(changed, replies)).toBe(changed)
        expect(waitingTokens(changed, replies)).toBe(45)
        const fitted = await fitWaiting(w.local, replies, async () => true)
        expect(fitted.map((each) => each.key)).toEqual([made.key])
    })

    test('a summary is read whether or not its schedule exists, and only for its conversation; an unreadable text is passed over', async () => {
        const w = world()
        const made = await summaryRecord(w.local, 't1', 100, 'SUMMED', 40)
        const other = await summaryRecord(w.local, 't1', 200, 'OTHER', 1)
        other.header.blob = { ...other.header.blob, conversationId: 'c2' }
        const bad = await summaryRecord(w.local, 't1', 300, 'x', 1)
        bad.body = Uint8Array.from([0xff])
        for (const each of [made, other, bad]) {
            w.records.set(each.key, each)
        }
        const seams: WaitingSeams = { ...w.seams, runIds: () => new Set() }

        const replies = (await createWaitingReplies(seams)('c1'))!

        expect(replies.map((each) => each.key)).toEqual([made.key])
        w.hooks.bodyStatus = () => 500
        expect(await createWaitingReplies(seams)('c1')).toBeNull()
    })

    test('W2 a summary on top of a waiting one applies after it, a reply between them imported by a page', async () => {
        const w = world([record(0, 'the reply')])
        // The keys list the later one first, so only the order they were made in can apply both.
        const first = await summaryRecord(w.local, 't1', 100, 'FIRST', 1, 'ffffffff')
        const between = [...w.records.keys()][0]
        w.importBy(between)
        w.takeOver()
        const last = w.local.turns.at(-1)!.id
        const second = await summaryRecord(summarized(w.local, summaryMember('FIRST', 't1', 100)), last, 200, 'SECOND', 1, 'aaaaaaaa')
        w.records.set(second.key, second)
        w.records.set(first.key, first)

        const replies = (await createWaitingReplies(w.seams)('c1'))!

        expect(replies.map((each) => each.slotAt)).toEqual([100, 200])
        expect(replies.every((each) => each.summary?.source !== null)).toBe(true)
        expect(withSummaries(w.local, replies).record.compaction).toEqual(summaryMember('SECOND', last, 200))
    })
})

describe('W1 the waiting checklists', () => {
    const items = (text: string): ChecklistItem[] => [{ text, status: 'todo' }]
    const stored = (text: string, extra: Record<string, unknown> = {}) => ({ v: 1, items: items(text), ...extra })

    /** A list record that starts from `from`, naming the reply of `reply`. */
    function listRecord(reply: Stored, from: string, to: string, createdAt: number, key: string): Stored {
        const header = JSON.parse(checklistHeader({
            key, restoreGen: 0, at: createdAt,
            blob: { conversationId: 'c1', reply: reply.key, basis: listBasis(items(from)), createdAt, policy: 'deny', items: items(to) },
        })) as Header
        return { key, class: 'deliver', header, body: new Uint8Array(0) }
    }

    const listOf = (conversation: Conversation): unknown => conversation.record.checklist
    const withList = (w: ReturnType<typeof world>, value: unknown): void => { (w.local.record as Record<string, unknown>).checklist = value }

    const chain = () => {
        const first = record(0, 'one', { key: 'aaaaaaaa' })
        const second = record(1, 'two', { key: 'bbbbbbbb' })
        // Listed in the other order than they were made.
        const w = world([first, second, listRecord(second, 'B', 'C', 20, 'cccccccc'), listRecord(first, 'A', 'B', 10, 'dddddddd')])
        withList(w, stored('A', { later: 1 }))
        return { w, first, second }
    }

    test('a chain applies in the order made, keeps unknown members, reads no body for a list and counts no tokens', async () => {
        const { w } = chain()
        const waiting = (await createWaitingReplies(w.seams)('c1'))!
        expect(waiting.map((each) => each.checklist?.createdAt)).toEqual([10, 20, undefined, undefined])
        expect(listOf(withWaiting(w.local, waiting))).toEqual(stored('C', { later: 1 }))
        expect(listOf(w.local)).toEqual(stored('A', { later: 1 }))
        expect(w.calls.filter((call) => call.startsWith('body '))).toEqual(['body bbbbbbbb', 'body aaaaaaaa'])
        expect(waitingTokens(w.local, waiting)).toBe(0)
    })

    test('a list the page already stored is taken as it is, and the next one applies on it', async () => {
        const { w, first } = chain()
        const held = (await createWaitingReplies(w.seams)('c1'))!
        w.importBy(first.key)
        w.takeOver()
        withList(w, stored('B'))
        w.local.turns.at(-1)!.steps = [{ name: 'update_checklist', summary: '', outcome: 'ran' }]
        const waiting = (await createWaitingReplies(w.seams)('c1'))!
        expect(waiting.map((each) => each.checklist?.createdAt).filter((value) => value !== undefined)).toEqual([20])
        expect(listOf(withWaiting(w.local, waiting))).toEqual(stored('C'))
        expect(held).toHaveLength(4)
    })

    test('a chat whose list changed keeps it', async () => {
        const { w } = chain()
        withList(w, stored('X'))
        const waiting = (await createWaitingReplies(w.seams)('c1'))!
        const request = withWaiting(w.local, waiting)
        expect(listOf(request)).toEqual(stored('X'))
    })

    test('a list is used only with its reply: discarded, or gone while being read', async () => {
        const { w, first } = chain()
        w.seams.runIds = () => new Set()
        const none = (await createWaitingReplies(w.seams)('c1'))!
        expect(none).toEqual([])
        w.seams.runIds = () => new Set(['r1'])
        w.records.delete(first.key)
        const waiting = (await createWaitingReplies(w.seams)('c1'))!
        expect(waiting.map((each) => each.checklist?.createdAt).filter((value) => value !== undefined)).toEqual([20])
        expect(listOf(withWaiting(w.local, waiting))).toEqual(stored('A', { later: 1 }))
    })

    test('a stored list this build cannot read is left as it is', async () => {
        const { w } = chain()
        withList(w, { v: 2, items: [] })
        const waiting = (await createWaitingReplies(w.seams)('c1'))!
        expect(listOf(withWaiting(w.local, waiting))).toEqual({ v: 2, items: [] })
    })

    test('a reply left out for length still counts for its list', async () => {
        const { w } = chain()
        const waiting = (await createWaitingReplies(w.seams)('c1'))!
        const fitted = await fitWaiting(w.local, waiting, async () => true)
        expect(fitted.filter((each) => each.pair !== null)).toEqual([])
        expect(listOf(withWaiting(w.local, fitted))).toEqual(stored('C', { later: 1 }))
    })

    test('the conversation itself is returned when nothing changes', async () => {
        const w = world()
        expect(withWaiting(w.local, [])).toBe(w.local)
    })
})
