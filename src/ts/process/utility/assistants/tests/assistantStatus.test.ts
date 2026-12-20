import { describe, expect, test } from 'vitest'
import { assistantRunStatus } from '../assistantStatus'
import type { UtilityConversationState } from '../../utilityConversation.svelte'

type Input = Parameters<typeof assistantRunStatus>[0]
type Turn = UtilityConversationState['turns'][number]

const user: Turn = { role: 'user', content: 'hi' }
const done: Turn = { role: 'assistant', content: 'ok', state: 'done' }
const failed: Turn = { role: 'assistant', content: '', state: 'failed' }

function input(over: Partial<Input> = {}): Input {
    return { runId: null, preparing: false, turns: [], activity: null, ...over }
}
const activity = (waiting: number, tools: number) => ({ owner: 'o', waiting, tools })

describe('assistantRunStatus', () => {
    test('no turns, a stopped turn, a last user turn and a stale streaming turn are idle', () => {
        expect(assistantRunStatus(input())).toBe('idle')
        expect(assistantRunStatus(input({ turns: [user, { role: 'assistant', content: '', state: 'stopped' }] }))).toBe('idle')
        expect(assistantRunStatus(input({ turns: [done, user] }))).toBe('idle')
        expect(assistantRunStatus(input({ turns: [user, { role: 'assistant', content: '', state: 'streaming' }] }))).toBe('idle')
    })

    test('a live run is thinking, also while only preparing', () => {
        expect(assistantRunStatus(input({ runId: 'r' }))).toBe('thinking')
        expect(assistantRunStatus(input({ preparing: true }))).toBe('thinking')
    })

    test('a compaction run (runId set, compacting) is thinking, never working', () => {
        expect(assistantRunStatus(input({ runId: 'r', turns: [user, done, user, done] }))).toBe('thinking')
    })

    test('tool calls while live are working; waits while live are waiting-approval', () => {
        expect(assistantRunStatus(input({ runId: 'r', activity: activity(0, 1) }))).toBe('working')
        expect(assistantRunStatus(input({ runId: 'r', activity: activity(1, 0) }))).toBe('waiting-approval')
        expect(assistantRunStatus(input({ preparing: true, activity: activity(1, 0) }))).toBe('waiting-approval')
    })

    test('waiting with tools is waiting-approval (precedence)', () => {
        expect(assistantRunStatus(input({ runId: 'r', activity: activity(1, 2) }))).toBe('waiting-approval')
    })

    test('counts above zero with no live run read the last turn: done', () => {
        expect(assistantRunStatus(input({ turns: [user, done], activity: activity(1, 1) }))).toBe('done')
    })

    test('a failed last turn, capped or not, is error; a done last turn is done', () => {
        expect(assistantRunStatus(input({ turns: [user, failed] }))).toBe('error')
        expect(assistantRunStatus(input({ turns: [user, { ...failed, capped: 'rounds' }] }))).toBe('error')
        expect(assistantRunStatus(input({ turns: [user, done] }))).toBe('done')
    })
})
