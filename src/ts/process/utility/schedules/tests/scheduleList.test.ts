/**
 * T1: the schedule list reader. A test rule stands in for an action, so the reader is tested apart from the shipped table. The mutants "an unknown
 * action reads readable" and "a broken envelope reads inert" turn these red.
 */
import { describe, expect, test } from 'vitest'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import { SCHEDULE_ACTIONS, type ScheduleActionRule } from '../scheduleActions'
import { readSchedule, readSchedules, schedulesLeftOut } from '../scheduleList'

const TEST_ACTIONS: Readonly<Record<string, ScheduleActionRule>> = Object.assign(Object.create(null) as Record<string, ScheduleActionRule>, {
    test: { read: (raw: JsonObject) => (raw.ok === false ? 'inert' : 'readable') } satisfies ScheduleActionRule,
})

function entry(extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        v: 1, id: 'a', action: 'test', target: { kind: 'self' }, trigger: { kind: 'at', at: 5 }, createdAt: 1, updatedAt: 2, ...extra,
    }
}

function statusOf(raw: unknown, actions = TEST_ACTIONS): string {
    return readSchedule(raw, 0, actions).status
}

describe('readSchedules', () => {
    test('an absent value is absent and a value that is not an array is a container', () => {
        expect(readSchedules(undefined)).toEqual({ kind: 'absent' })
        for (const value of [null, 'x', 3, {}, { 0: entry() }]) {
            expect(readSchedules(value)).toEqual({ kind: 'container', raw: value })
        }
    })

    test('a list reads every entry by index and keeps the raw array', () => {
        const raw = [entry(), 5, entry({ id: 'b', ok: false })]
        const state = readSchedules(raw, TEST_ACTIONS)
        expect(state.kind).toBe('list')
        if (state.kind !== 'list') {
            return
        }
        expect(state.raw).toBe(raw)
        expect(state.items.map((item) => [item.index, item.status])).toEqual([[0, 'readable'], [1, 'unreadable'], [2, 'inert']])
        expect(state.items[0].raw).toBe(raw[0])
    })
})

describe('entry status', () => {
    test('a well-formed entry of a known action is readable and carries its envelope', () => {
        const view = readSchedule(entry({ paused: true, text: 'hi' }), 0, TEST_ACTIONS)
        expect(view.status).toBe('readable')
        expect(view.status !== 'unreadable' && view.envelope).toEqual({
            v: 1, id: 'a', action: 'test', targetKind: 'self', triggerKind: 'at', createdAt: 1, updatedAt: 2, paused: true, text: 'hi',
        })
    })

    test.each<[string, unknown]>([
        ['not an object', 'x'],
        ['an array', []],
        ['null', null],
        ['another v', entry({ v: 2 })],
        ['no v', entry({ v: undefined })],
        ['an empty id', entry({ id: '' })],
        ['a numeric id', entry({ id: 4 })],
        ['a non-string action', entry({ action: 4 })],
        ['a non-object target', entry({ target: 'self' })],
        ['a target without a string kind', entry({ target: { kind: 3 } })],
        ['an array trigger', entry({ trigger: [] })],
        ['a trigger without a kind', entry({ trigger: {} })],
        ['a non-finite createdAt', entry({ createdAt: Number.NaN })],
        ['a string updatedAt', entry({ updatedAt: '2' })],
    ])('%s is unreadable', (_name, raw) => {
        expect(statusOf(raw)).toBe('unreadable')
    })

    test.each<[string, unknown]>([
        ['an unknown action', entry({ action: 'other' })],
        ['a non-boolean paused', entry({ paused: 'yes' })],
        ['a non-string text', entry({ text: 4 })],
        ['a rule that refuses it', entry({ ok: false })],
    ])('%s is inert', (_name, raw) => {
        expect(statusOf(raw)).toBe('inert')
    })

    test('an inert entry still carries its raw object and envelope, and an unreadable one its raw value', () => {
        const raw = entry({ action: 'other' })
        const view = readSchedule(raw, 3, TEST_ACTIONS)
        expect(view).toMatchObject({ status: 'inert', index: 3 })
        expect(view.raw).toBe(raw)
        expect(readSchedule(7, 0, TEST_ACTIONS).raw).toBe(7)
    })

    test('a rule that throws makes the entry inert', () => {
        const actions = { test: { read: () => { throw new Error('boom') } } } as Readonly<Record<string, ScheduleActionRule>>
        expect(statusOf(entry(), actions)).toBe('inert')
    })

    test('an action named like an object member finds no rule', () => {
        for (const action of ['constructor', '__proto__', 'toString']) {
            expect(statusOf(entry({ action }), SCHEDULE_ACTIONS)).toBe('inert')
        }
    })

    test('the shipped table holds exactly run and remind: a reminder aimed at a self target reads inert, and so does a run of another shape', () => {
        expect(Object.keys(SCHEDULE_ACTIONS).sort()).toEqual(['remind', 'run'])
        expect(Object.getPrototypeOf(SCHEDULE_ACTIONS)).toBeNull()
        expect(Object.isFrozen(SCHEDULE_ACTIONS)).toBe(true)
        for (const action of ['remind', 'run']) {
            expect(statusOf(entry({ action }), SCHEDULE_ACTIONS)).toBe('inert')
        }
    })
})

describe('schedulesLeftOut', () => {
    test('an absent list names nothing and a container counts as one unreadable', () => {
        expect(schedulesLeftOut({})).toEqual({ count: 0, unreadable: 0 })
        expect(schedulesLeftOut({ utilitySchedules: 'x' })).toEqual({ count: 1, unreadable: 1 })
    })

    test('an empty list names nothing; every entry counts and inert and unreadable ones count as unreadable', () => {
        expect(schedulesLeftOut({ utilitySchedules: [] })).toEqual({ count: 0, unreadable: 0 })
        const list = [entry(), entry({ id: 'b', action: 'other' }), 4]
        expect(schedulesLeftOut({ utilitySchedules: list }, TEST_ACTIONS)).toEqual({ count: 3, unreadable: 2 })
        expect(schedulesLeftOut({ utilitySchedules: list })).toEqual({ count: 3, unreadable: 3 })
    })

    test('a well-formed run counts as left out but not as unreadable; a broken one counts in both', () => {
        const run = (id: string, presetId: string) => entry({
            id, action: 'run', target: { kind: 'utility', conversationId: 'c' },
            trigger: { kind: 'wall', time: { h: 1, m: 2 }, repeat: { kind: 'daily' } }, run: { presetId }, text: 't',
        })
        expect(schedulesLeftOut({ utilitySchedules: [run('a', 'p')] })).toEqual({ count: 1, unreadable: 0 })
        expect(schedulesLeftOut({ utilitySchedules: [run('a', 'p'), run('b', '')] })).toEqual({ count: 2, unreadable: 1 })
    })
})
