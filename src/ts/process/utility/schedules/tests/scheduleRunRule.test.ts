/**
 * T1: the `run` action rule and the shipped action table, read through the real list reader and writer. The mutants "no run
 * entry in the table", "an unknown repeat kind reads readable", "a missing presetId reads readable" and "weekly day 7 reads
 * readable" turn these red.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import type { Database } from 'src/ts/storage/database.svelte'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import { DBState } from '../../../../stores.svelte'
import { SCHEDULE_ACTIONS } from '../scheduleActions'
import { runOnExceptionOf, runPauseOf, runToolsOf } from '../scheduleRunRule'
import { readSchedule, readSchedules, schedulesLeftOut } from '../scheduleList'
import { createSchedule, setSchedulePaused, updateSchedule } from '../scheduleStore'
import { readWallTrigger } from '../scheduleDue'

function run(extra: Record<string, unknown> = {}): JsonObject {
    return {
        v: 1, id: 'r1', action: 'run', target: { kind: 'utility', conversationId: 'conv-1', unknownTarget: { deep: [1] } },
        trigger: { kind: 'wall', time: { h: 7, m: 30 }, repeat: { kind: 'daily', unknownRepeat: 1 } }, run: { presetId: 'p1', unknownRun: true },
        text: 'say hi', createdAt: 1, updatedAt: 2, unknownTop: { x: [1] }, ...extra,
    } as JsonObject
}

const status = (raw: unknown) => readSchedule(raw, 0).status

beforeEach(() => {
    DBState.db = {} as unknown as Database
})

describe('the run rule', () => {
    test('the table holds run and remind, with a null prototype; a remind of the run shape reads inert', () => {
        expect(Object.keys(SCHEDULE_ACTIONS).sort()).toEqual(['remind', 'run'])
        expect(Object.getPrototypeOf(SCHEDULE_ACTIONS)).toBeNull()
        expect(status(run({ action: 'remind' }))).toBe('inert')
        for (const action of ['constructor', '__proto__', 'toString']) {
            expect(status(run({ action }))).toBe('inert')
        }
    })

    test('a well-formed run is readable with every repeat kind', () => {
        const repeats = [
            { kind: 'once', date: '2026-12-31' }, { kind: 'daily' }, { kind: 'weekdays' }, { kind: 'weekly', days: [0, 6, 3] },
        ]
        for (const repeat of repeats) {
            expect(status(run({ trigger: { kind: 'wall', time: { h: 0, m: 59 }, repeat } }))).toBe('readable')
        }
        expect(status(run({ trigger: { kind: 'wall', time: { h: 23, m: 0 }, repeat: { kind: 'daily' } } }))).toBe('readable')
    })

    test.each<[string, Record<string, unknown>]>([
        ['another target kind', { target: { kind: 'self' } }],
        ['an empty conversation id', { target: { kind: 'utility', conversationId: '' } }],
        ['a numeric conversation id', { target: { kind: 'utility', conversationId: 4 } }],
        ['another trigger kind', { trigger: { kind: 'at', at: 5 } }],
        ['no time', { trigger: { kind: 'wall', repeat: { kind: 'daily' } } }],
        ['hour 24', { trigger: { kind: 'wall', time: { h: 24, m: 0 }, repeat: { kind: 'daily' } } }],
        ['minute 60', { trigger: { kind: 'wall', time: { h: 0, m: 60 }, repeat: { kind: 'daily' } } }],
        ['a fractional hour', { trigger: { kind: 'wall', time: { h: 1.5, m: 0 }, repeat: { kind: 'daily' } } }],
        ['a string minute', { trigger: { kind: 'wall', time: { h: 1, m: '5' }, repeat: { kind: 'daily' } } }],
        ['no repeat', { trigger: { kind: 'wall', time: { h: 1, m: 0 } } }],
        ['an unknown repeat kind', { trigger: { kind: 'wall', time: { h: 1, m: 0 }, repeat: { kind: 'yearly' } } }],
        ['a monthly repeat with no day', { trigger: { kind: 'wall', time: { h: 1, m: 0 }, repeat: { kind: 'monthly' } } }],
        ['a once repeat with no date', { trigger: { kind: 'wall', time: { h: 1, m: 0 }, repeat: { kind: 'once' } } }],
        ['a once repeat with an impossible date', { trigger: { kind: 'wall', time: { h: 1, m: 0 }, repeat: { kind: 'once', date: '2026-02-30' } } }],
        ['a once repeat with a loose date', { trigger: { kind: 'wall', time: { h: 1, m: 0 }, repeat: { kind: 'once', date: '2026-2-3' } } }],
        ['a weekly repeat with no days', { trigger: { kind: 'wall', time: { h: 1, m: 0 }, repeat: { kind: 'weekly' } } }],
        ['a weekly repeat with an empty list', { trigger: { kind: 'wall', time: { h: 1, m: 0 }, repeat: { kind: 'weekly', days: [] } } }],
        ['weekly day 7', { trigger: { kind: 'wall', time: { h: 1, m: 0 }, repeat: { kind: 'weekly', days: [7] } } }],
        ['weekly day -1', { trigger: { kind: 'wall', time: { h: 1, m: 0 }, repeat: { kind: 'weekly', days: [-1] } } }],
        ['a fractional weekly day', { trigger: { kind: 'wall', time: { h: 1, m: 0 }, repeat: { kind: 'weekly', days: [1.5] } } }],
        ['duplicate weekly days', { trigger: { kind: 'wall', time: { h: 1, m: 0 }, repeat: { kind: 'weekly', days: [2, 2] } } }],
        ['a string weekly day', { trigger: { kind: 'wall', time: { h: 1, m: 0 }, repeat: { kind: 'weekly', days: ['1'] } } }],
        ['no run member', { run: undefined }],
        ['a missing presetId', { run: {} }],
        ['an empty presetId', { run: { presetId: '' } }],
        ['no text', { text: undefined }],
        ['an empty text', { text: '' }],
    ])('%s is inert', (_name, extra) => {
        expect(status(run(extra))).toBe('inert')
    })

    const repeats: Array<[string, Record<string, unknown>, boolean]> = [
        ...[1, 2, 3, 4, 6, 8, 12].map((every): [string, Record<string, unknown>, boolean] => [`every ${every}`, { kind: 'hours', every }, true]),
        ...[1, 28, 29, 31].map((day): [string, Record<string, unknown>, boolean] => [`day ${day}`, { kind: 'monthly', day }, true]),
        ...[0, -1, 5, 24, 1.5, '2', undefined].map((every): [string, Record<string, unknown>, boolean] => [`every ${String(every)}`, { kind: 'hours', every }, false]),
        ...[0, 32, 1.5, '2', undefined].map((day): [string, Record<string, unknown>, boolean] => [`day ${String(day)}`, { kind: 'monthly', day }, false]),
    ]

    test.each(repeats)('T5 %s: the rule and the trigger reader agree', (_name, repeat, valid) => {
        const trigger = { kind: 'wall', time: { h: 1, m: 0 }, repeat }
        expect(status(run({ trigger }))).toBe(valid ? 'readable' : 'inert')
        expect(readWallTrigger(trigger) !== null).toBe(valid)
    })

    test('a broken envelope stays unreadable and a throwing getter is inert', () => {
        expect(status(run({ v: 2 }))).toBe('unreadable')
        const hostile = run()
        Object.defineProperty(hostile, 'run', { get() { throw new Error('boom') }, enumerable: true })
        expect(status(hostile)).toBe('inert')
    })
})

describe('T3b-2 the tools and onException members', () => {
    test.each<[string, Record<string, unknown>, 'deny' | 'skip' | 'notify']>([
        ['onException absent', {}, 'deny'],
        ['onException pause (a later build)', { onException: 'pause' }, 'deny'],
        ['onException empty', { onException: '' }, 'deny'],
        ['onException deny', { onException: 'deny' }, 'deny'],
        ['onException skip', { onException: 'skip' }, 'skip'],
        ['onException notify', { onException: 'notify' }, 'notify'],
    ])('%s is readable and reads %s', (_name, extra, expected) => {
        const raw = run(extra)
        expect(status(raw)).toBe('readable')
        expect(runOnExceptionOf(raw)).toBe(expected)
    })

    test.each<[string, Record<string, unknown>]>([
        ['onException 1', { onException: 1 }],
        ['onException null', { onException: null }],
        ['onException an object', { onException: {} }],
        ['tools false', { tools: false }],
        ['tools the string true', { tools: 'true' }],
        ['tools null', { tools: null }],
        ['tools 1', { tools: 1 }],
    ])('%s is inert', (_name, extra) => {
        expect(status(run(extra))).toBe('inert')
    })

    test('tools true is readable and read as on; absent reads off; an unknown member stays readable', () => {
        expect(status(run({ tools: true }))).toBe('readable')
        expect(runToolsOf(run({ tools: true }))).toBe(true)
        expect(runToolsOf(run())).toBe(false)
        expect(status(run({ futureMember: { a: 1 } }))).toBe('readable')
    })
})

describe('the pause choice (C1)', () => {
    test('C1. the card reader answers deny for pause, which keeps the entry readable', () => {
        const raw = run({ onException: 'pause' })
        expect(status(raw)).toBe('readable')
        expect(runOnExceptionOf(raw)).toBe('deny')
    })

    test.each<[string, Record<string, unknown>, number]>([
        ['no hours', {}, 24],
        ['1 hour', { pauseHours: 1 }, 1],
        ['168 hours', { pauseHours: 168 }, 168],
        ['0 hours', { pauseHours: 0 }, 24],
        ['169 hours', { pauseHours: 169 }, 24],
        ['a fraction', { pauseHours: 1.5 }, 24],
        ['a string', { pauseHours: '5' }, 24],
    ])('C1. a pause entry with %s waits that long, else 24', (_name, extra, hours) => {
        expect(runPauseOf(run({ onException: 'pause', ...extra }))).toEqual({ hours })
    })

    test.each<[string, Record<string, unknown>]>([
        ['absent', {}], ['deny', { onException: 'deny' }], ['notify', { onException: 'notify', pauseHours: 5 }], ['unknown', { onException: 'later' }],
    ])('C1. onException %s reads no pause', (_name, extra) => {
        expect(runPauseOf(run(extra))).toBeNull()
    })
})

describe('the real list writer with a run item', () => {
    const stored = () => (DBState.db as unknown as { utilitySchedules?: JsonObject[] }).utilitySchedules ?? []

    test('creates, pauses and edits a run item and keeps members this build does not know at every depth', () => {
        expect(createSchedule(run())).toEqual({ ok: true })
        const state = readSchedules(stored())
        expect(state.kind === 'list' && state.items[0].status).toBe('readable')
        if (state.kind !== 'list') {
            return
        }
        expect(setSchedulePaused(state.items[0], true, undefined, 100)).toEqual({ ok: true })
        const paused = readSchedules(stored())
        if (paused.kind !== 'list') {
            throw new Error('no list')
        }
        expect(updateSchedule(paused.items[0], (copy) => { copy.text = 'changed' }, 500)).toEqual({ ok: true })
        expect(stored()[0]).toMatchObject({
            paused: true, text: 'changed', updatedAt: 500, unknownTop: { x: [1] }, run: { presetId: 'p1', unknownRun: true },
            target: { unknownTarget: { deep: [1] } }, trigger: { repeat: { unknownRepeat: 1 } },
        })
    })

    test('an edit that makes the run unreadable is refused and the entry kept', () => {
        expect(createSchedule(run())).toEqual({ ok: true })
        const state = readSchedules(stored())
        if (state.kind !== 'list') {
            throw new Error('no list')
        }
        const before = JSON.stringify(stored())
        expect(updateSchedule(state.items[0], (copy) => { copy.run = { presetId: '' } })).toEqual({ ok: false, reason: 'inert' })
        expect(JSON.stringify(stored())).toBe(before)
    })
})

describe('schedulesLeftOut with the shipped table', () => {
    test('a well-formed run counts as left out but not as unreadable, a broken one counts in both', () => {
        const list = [run(), run({ id: 'r2', run: {} }), { id: 'x' }]
        expect(schedulesLeftOut({ utilitySchedules: list })).toEqual({ count: 3, unreadable: 2 })
        expect(schedulesLeftOut({ utilitySchedules: [run()] })).toEqual({ count: 1, unreadable: 0 })
    })
})
