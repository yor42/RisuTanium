/**
 * R-T1: the `remind` rule through the shipped table and the real reader. The mutants "a daily or chat target reads readable",
 * "a missing text, conversation, date or time reads readable", "the table lacks remind or keeps a prototype" turn these red.
 */
import { describe, expect, test } from 'vitest'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import { buildRemindItem, isCalendarDate, readRemindFields, remindSlotKey } from '../remindRule'
import { SCHEDULE_ACTIONS } from '../scheduleActions'
import { readSchedule } from '../scheduleList'

function item(extra: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        v: 1, id: 'r1', action: 'remind', target: { kind: 'utility', conversationId: 'c1' },
        trigger: { kind: 'wall', time: { h: 9, m: 5 }, repeat: { kind: 'once', date: '2026-12-19' } },
        zone: 'Asia/Seoul', text: 'Call', createdAt: 1, updatedAt: 2, paused: false, ...extra,
    }
}

const statusOf = (raw: unknown) => readSchedule(raw, 0).status

describe('remind rule through the shipped table', () => {
    test('a well-formed reminder is readable and its fields read back', () => {
        const raw = item()
        expect(statusOf(raw)).toBe('readable')
        expect(readRemindFields(raw as JsonObject)).toEqual({
            id: 'r1', conversationId: 'c1', date: '2026-12-19', h: 9, m: 5, zone: 'Asia/Seoul', text: 'Call', slot: '2026-12-19T09:05', updatedAt: 2,
        })
    })

    test('a missing zone is readable; a mistyped zone is not', () => {
        expect(statusOf(item({ zone: undefined }))).toBe('readable')
        expect(readRemindFields(item({ zone: undefined }) as JsonObject)?.zone).toBeUndefined()
        expect(statusOf(item({ zone: 5 }))).toBe('inert')
    })

    test('unknown members at any depth do not stop it reading', () => {
        const raw = item({ extra: { a: [1] } })
        ;(raw.target as Record<string, unknown>).more = 1
        expect(statusOf(raw)).toBe('readable')
    })

    test.each<[string, Record<string, unknown>]>([
        ['a daily target', { target: { kind: 'daily', conversationId: 'c1' } }],
        ['a chat target', { target: { kind: 'chat', conversationId: 'c1' } }],
        ['a self target', { target: { kind: 'self' } }],
        ['a target without a conversation id', { target: { kind: 'utility' } }],
        ['an empty conversation id', { target: { kind: 'utility', conversationId: '' } }],
        ['a numeric conversation id', { target: { kind: 'utility', conversationId: 4 } }],
        ['another trigger kind', { trigger: { kind: 'at', time: { h: 9, m: 5 }, repeat: { kind: 'once', date: '2026-12-19' } } }],
        ['a daily repeat', { trigger: { kind: 'wall', time: { h: 9, m: 5 }, repeat: { kind: 'daily' } } }],
        ['a trigger without repeat', { trigger: { kind: 'wall', time: { h: 9, m: 5 } } }],
        ['a repeat without a date', { trigger: { kind: 'wall', time: { h: 9, m: 5 }, repeat: { kind: 'once' } } }],
        ['a trigger without time', { trigger: { kind: 'wall', repeat: { kind: 'once', date: '2026-12-19' } } }],
        ['an hour of 24', { trigger: { kind: 'wall', time: { h: 24, m: 0 }, repeat: { kind: 'once', date: '2026-12-19' } } }],
        ['a minute of 60', { trigger: { kind: 'wall', time: { h: 9, m: 60 }, repeat: { kind: 'once', date: '2026-12-19' } } }],
        ['a fractional minute', { trigger: { kind: 'wall', time: { h: 9, m: 1.5 }, repeat: { kind: 'once', date: '2026-12-19' } } }],
        ['a date that does not exist', { trigger: { kind: 'wall', time: { h: 9, m: 5 }, repeat: { kind: 'once', date: '2026-02-30' } } }],
        ['a date in another shape', { trigger: { kind: 'wall', time: { h: 9, m: 5 }, repeat: { kind: 'once', date: '2026-1-9' } } }],
        ['no text', { text: undefined }],
        ['an empty text', { text: '' }],
    ])('%s reads inert', (_name, extra) => {
        expect(statusOf(item(extra))).toBe('inert')
        expect(readRemindFields(item(extra) as JsonObject)).toBeNull()
    })

    test('a missing target or trigger is unreadable, not inert', () => {
        expect(statusOf(item({ target: undefined }))).toBe('unreadable')
        expect(statusOf(item({ trigger: undefined }))).toBe('unreadable')
        expect(statusOf(item({ v: 2 }))).toBe('unreadable')
    })

    test('a scheduled run of a reminder shape and names that are object members find no rule', () => {
        for (const action of ['run', 'constructor', '__proto__', 'toString', 'hasOwnProperty']) {
            expect(statusOf(item({ action }))).toBe('inert')
        }
        expect(Object.keys(SCHEDULE_ACTIONS).sort()).toEqual(['remind', 'run'])
        expect(Object.getPrototypeOf(SCHEDULE_ACTIONS)).toBeNull()
        expect(Object.isFrozen(SCHEDULE_ACTIONS)).toBe(true)
    })
})

describe('dates and keys', () => {
    test('calendar dates', () => {
        expect(isCalendarDate('2028-02-29')).toBe(true)
        expect(isCalendarDate('2026-02-29')).toBe(false)
        expect(isCalendarDate('2026-13-01')).toBe(false)
        expect(isCalendarDate('0000-01-01')).toBe(false)
        expect(isCalendarDate(20261219)).toBe(false)
    })

    test('the slot key pads hour and minute', () => {
        expect(remindSlotKey('2026-12-19', 0, 7)).toBe('2026-12-19T00:07')
    })
})

describe('buildRemindItem', () => {
    test('builds a raw reminder that reads readable, unpaused, with both times set to now', () => {
        const raw = buildRemindItem({ id: 'n', conversationId: 'c', date: '2026-12-20', h: 7, m: 30, zone: 'Asia/Seoul', text: 'Go', now: 55 })
        expect(raw).toEqual({
            v: 1, id: 'n', action: 'remind', target: { kind: 'utility', conversationId: 'c' },
            trigger: { kind: 'wall', time: { h: 7, m: 30 }, repeat: { kind: 'once', date: '2026-12-20' } },
            zone: 'Asia/Seoul', text: 'Go', createdAt: 55, updatedAt: 55, paused: false,
        })
        expect(statusOf(raw)).toBe('readable')
    })
})
