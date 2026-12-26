/**
 * T2: the schedule list writer, with a test rule for the action. The mutants "the writer edits an inert item", "Edit rebuilds
 * from the typed view", "the bound is dropped or computed on the live value", "code points counted as UTF-16", "create
 * overwrites a container", "Delete refused over the bound or for an unreadable entry" and "an unknown action reads readable"
 * turn these red.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import type { Database } from 'src/ts/storage/database.svelte'
import type { JsonObject } from 'src/ts/storage/blockFrame'
import { DBState } from '../../../../stores.svelte'
import type { ScheduleActionRule } from '../scheduleActions'
import { SCHEDULE_LIST_MAX_BYTES, SCHEDULE_TEXT_MAX_CODE_POINTS, readSchedule, readSchedules, type ScheduleView } from '../scheduleList'
import { createSchedule, deleteSchedule, setSchedulePaused, updateSchedule } from '../scheduleStore'
import { scheduleArmHashInput } from '../scheduleArmHash'

const ACTIONS: Readonly<Record<string, ScheduleActionRule>> = Object.assign(Object.create(null) as Record<string, ScheduleActionRule>, {
    test: { read: (raw: JsonObject) => (raw.ok === false ? 'inert' : 'readable') } satisfies ScheduleActionRule,
})

type Host = { utilitySchedules?: unknown }
const host = () => DBState.db as unknown as Host

function item(id: string, extra: Record<string, unknown> = {}): JsonObject {
    return {
        v: 1, id, action: 'test', target: { kind: 'self', unknownT: { deep: 1 } },
        trigger: { kind: 'at', at: 5, repeat: { kind: 'every', unknownR: [1] } }, createdAt: 1, updatedAt: 10, unknownTop: { x: [1, 2] },
        ...extra,
    } as JsonObject
}

function seed(list: unknown): void {
    host().utilitySchedules = list
}

function stored(): unknown {
    return host().utilitySchedules
}

function viewOf(index: number): ScheduleView {
    const state = readSchedules(stored(), ACTIONS)
    if (state.kind !== 'list') {
        throw new Error('no list')
    }
    return state.items[index]
}

beforeEach(() => {
    DBState.db = {} as unknown as Database
})

describe('createSchedule', () => {
    test('creates the list on an absent value and appends a plain copy after what is stored', () => {
        expect(createSchedule(item('a'), ACTIONS)).toEqual({ ok: true })
        expect(createSchedule(item('b'), ACTIONS)).toEqual({ ok: true })
        expect((stored() as JsonObject[]).map((entry) => entry.id)).toEqual(['a', 'b'])
    })

    test('refuses an unreadable or inert item and a container, and keeps the value', () => {
        expect(createSchedule({ v: 2 }, ACTIONS)).toEqual({ ok: false, reason: 'unreadable' })
        expect(createSchedule(item('a', { ok: false }), ACTIONS)).toEqual({ ok: false, reason: 'inert' })
        expect(stored()).toBeUndefined()
        seed('keep')
        expect(createSchedule(item('a'), ACTIONS)).toEqual({ ok: false, reason: 'container' })
        expect(stored()).toBe('keep')
    })

    test('refuses an id that any entry uses, an unreadable one included', () => {
        const list = [item('a'), { id: 'b', broken: true }]
        seed(list)
        expect(createSchedule(item('a'), ACTIONS)).toEqual({ ok: false, reason: 'duplicate-id' })
        expect(createSchedule(item('b'), ACTIONS)).toEqual({ ok: false, reason: 'duplicate-id' })
        expect(stored()).toBe(list)
    })

    test('with the shipped table a reminder is refused as inert, a run of another shape too, and a well-formed run is created', () => {
        for (const action of ['remind', 'run']) {
            expect(createSchedule(item('a', { action }))).toEqual({ ok: false, reason: 'inert' })
        }
        expect(stored()).toBeUndefined()
        const run = item('r', {
            action: 'run', target: { kind: 'utility', conversationId: 'c' },
            trigger: { kind: 'wall', time: { h: 1, m: 2 }, repeat: { kind: 'daily' } }, run: { presetId: 'p' }, text: 't',
        })
        expect(createSchedule(run)).toEqual({ ok: true })
        expect((stored() as JsonObject[]).map((entry) => entry.id)).toEqual(['r'])
    })

    test('a cycle is refused as unserializable and never throws', () => {
        const cyclic = item('a')
        ;(cyclic as Record<string, unknown>).self = cyclic
        expect(createSchedule(cyclic, ACTIONS)).toEqual({ ok: false, reason: 'unserializable' })
        expect(stored()).toBeUndefined()
    })

    test('an undefined member does not throw', () => {
        expect(createSchedule(item('a', { gone: undefined }), ACTIONS)).toEqual({ ok: true })
        expect(Object.hasOwn((stored() as JsonObject[])[0], 'gone')).toBe(false)
    })

    test('text at 4000 code points is kept and 4001 is refused, astral characters counting once', () => {
        const astral = '\u{1F600}'
        expect(createSchedule(item('a', { text: astral.repeat(SCHEDULE_TEXT_MAX_CODE_POINTS) }), ACTIONS)).toEqual({ ok: true })
        expect(createSchedule(item('b', { text: astral.repeat(SCHEDULE_TEXT_MAX_CODE_POINTS + 1) }), ACTIONS))
            .toEqual({ ok: false, reason: 'text-limit' })
        expect((stored() as unknown[]).length).toBe(1)
    })

    test('the list stays at or under 96 KiB: the edge fits and one byte more is refused', () => {
        const fill = (id: string, size: number) => item(id, { pad: 'x'.repeat(size) })
        const base = JSON.stringify([fill('a', 0)]).length
        const room = SCHEDULE_LIST_MAX_BYTES - base
        expect(createSchedule(fill('a', room), ACTIONS)).toEqual({ ok: true })
        expect(new TextEncoder().encode(JSON.stringify(stored())).length).toBe(SCHEDULE_LIST_MAX_BYTES)
        seed(undefined)
        expect(createSchedule(fill('a', room + 1), ACTIONS)).toEqual({ ok: false, reason: 'list-limit' })
        expect(stored()).toBeUndefined()
    })
})

describe('updateSchedule', () => {
    test('edits a plain copy: unknown members at any depth survive and the stored entry is not mutated', () => {
        const original = item('a')
        const second = item('b')
        seed([original, second])
        const before = JSON.stringify(original)
        const result = updateSchedule(viewOf(0), (copy) => { copy.text = 'new' }, 500, ACTIONS)
        expect(result).toEqual({ ok: true })
        expect(JSON.stringify(original)).toBe(before)
        const next = (stored() as JsonObject[])[0]
        expect(next).toMatchObject({ text: 'new', updatedAt: 500, unknownTop: { x: [1, 2] } })
        expect(next.target).toEqual({ kind: 'self', unknownT: { deep: 1 } })
        expect(next.trigger).toEqual({ kind: 'at', at: 5, repeat: { kind: 'every', unknownR: [1] } })
        expect((stored() as JsonObject[])[1]).toBe(second)
    })

    test('updatedAt is the later of now and one more than the stored value', () => {
        seed([item('a')])
        updateSchedule(viewOf(0), () => { }, 3, ACTIONS)
        expect((stored() as JsonObject[])[0].updatedAt).toBe(11)
        updateSchedule(viewOf(0), () => { }, 900, ACTIONS)
        expect((stored() as JsonObject[])[0].updatedAt).toBe(900)
    })

    test('refuses an unreadable or inert target and leaves the very same list', () => {
        const list = [{ broken: true }, item('b', { ok: false })]
        seed(list)
        expect(updateSchedule(viewOf(0), () => { }, 1, ACTIONS)).toEqual({ ok: false, reason: 'unreadable' })
        expect(updateSchedule(viewOf(1), () => { }, 1, ACTIONS)).toEqual({ ok: false, reason: 'inert' })
        expect(stored()).toBe(list)
    })

    test('refuses a view whose entry is no longer in the list and a container', () => {
        seed([item('a')])
        const view = viewOf(0)
        seed([item('a')])
        expect(updateSchedule(view, () => { }, 1, ACTIONS)).toEqual({ ok: false, reason: 'absent' })
        seed({ not: 'a list' })
        expect(updateSchedule(view, () => { }, 1, ACTIONS)).toEqual({ ok: false, reason: 'container' })
    })

    test('an edit that breaks the entry or changes its id is refused and changes nothing', () => {
        const list = [item('a')]
        seed(list)
        expect(updateSchedule(viewOf(0), (copy) => { copy.target = 'x' }, 1, ACTIONS)).toEqual({ ok: false, reason: 'unreadable' })
        expect(updateSchedule(viewOf(0), (copy) => { copy.id = 'z' }, 1, ACTIONS)).toEqual({ ok: false, reason: 'unreadable' })
        expect(updateSchedule(viewOf(0), (copy) => { copy.ok = false }, 1, ACTIONS)).toEqual({ ok: false, reason: 'inert' })
        expect(stored()).toBe(list)
    })

    test('text over 4000 code points and a list over the bound are refused', () => {
        const list = [item('a')]
        seed(list)
        expect(updateSchedule(viewOf(0), (copy) => { copy.text = 'x'.repeat(SCHEDULE_TEXT_MAX_CODE_POINTS + 1) }, 1, ACTIONS))
            .toEqual({ ok: false, reason: 'text-limit' })
        expect(updateSchedule(viewOf(0), (copy) => { copy.pad = 'x'.repeat(SCHEDULE_LIST_MAX_BYTES) }, 1, ACTIONS))
            .toEqual({ ok: false, reason: 'list-limit' })
        expect(stored()).toBe(list)
    })

    test('a stored cycle is refused as unserializable and never throws', () => {
        const cyclic = item('a')
        ;(cyclic as Record<string, unknown>).self = cyclic
        const list = [cyclic]
        seed(list)
        expect(updateSchedule(viewOf(0), () => { }, 1, ACTIONS)).toEqual({ ok: false, reason: 'unserializable' })
        expect(stored()).toBe(list)
    })
})

describe('setSchedulePaused', () => {
    test('sets paused, keeps updatedAt and every unknown member, and does not touch other entries', () => {
        const other = item('b')
        seed([item('a'), other])
        expect(setSchedulePaused(viewOf(0), true, ACTIONS)).toEqual({ ok: true })
        const list = stored() as JsonObject[]
        expect(list[0]).toMatchObject({ paused: true, updatedAt: 10, unknownTop: { x: [1, 2] } })
        expect(list[1]).toBe(other)
        expect(setSchedulePaused(viewOf(0), false, ACTIONS)).toEqual({ ok: true })
        expect((stored() as JsonObject[])[0].paused).toBe(false)
    })

    test('refuses an unreadable or inert target and a container', () => {
        const list = [{ broken: true }, item('b', { ok: false })]
        seed(list)
        expect(setSchedulePaused(viewOf(0), true, ACTIONS)).toEqual({ ok: false, reason: 'unreadable' })
        expect(setSchedulePaused(viewOf(1), true, ACTIONS)).toEqual({ ok: false, reason: 'inert' })
        expect(stored()).toBe(list)
        const view = viewOf(0)
        seed('x')
        expect(setSchedulePaused(view, true, ACTIONS)).toEqual({ ok: false, reason: 'container' })
        expect(stored()).toBe('x')
    })

    test('works on a list over the bound', () => {
        const big = item('a', { pad: 'x'.repeat(SCHEDULE_LIST_MAX_BYTES + 10) })
        seed([big])
        expect(setSchedulePaused(viewOf(0), true, ACTIONS)).toEqual({ ok: true })
        expect((stored() as JsonObject[])[0].paused).toBe(true)
    })
})

describe('setSchedulePaused on a run item', () => {
    const run = (extra: Record<string, unknown> = {}): JsonObject => ({
        v: 1, id: 'r1', action: 'run', target: { kind: 'utility', conversationId: 'conv-1' },
        trigger: { kind: 'wall', time: { h: 7, m: 30 }, repeat: { kind: 'daily' } }, run: { presetId: 'p1' }, text: 'say hi', createdAt: 1, updatedAt: 10, ...extra,
    } as JsonObject)
    const first = (): ScheduleView => {
        const state = readSchedules(stored())
        if (state.kind !== 'list') {
            throw new Error('no list')
        }
        return state.items[0]
    }
    const armInput = () => scheduleArmHashInput((stored() as JsonObject[])[0], { kind: 'global', model: 'm' } as never)

    test('U1. a pause raises updatedAt and leaves what the arm confirmed', () => {
        seed([run()])
        const before = armInput()
        expect(before).not.toBeNull()
        expect(setSchedulePaused(first(), true, undefined, 500)).toEqual({ ok: true })
        expect((stored() as JsonObject[])[0]).toMatchObject({ paused: true, updatedAt: 500 })
        expect(armInput()).toBe(before)
    })

    test('U1. a pause made by an earlier clock still raises the stored value', () => {
        seed([run()])
        expect(setSchedulePaused(first(), true, undefined, 1)).toEqual({ ok: true })
        expect((stored() as JsonObject[])[0].updatedAt).toBe(11)
    })

    test('U2. resuming a run and pausing or resuming a reminder leave updatedAt', () => {
        seed([run({ paused: true })])
        expect(setSchedulePaused(first(), false, undefined, 500)).toEqual({ ok: true })
        expect((stored() as JsonObject[])[0]).toMatchObject({ paused: false, updatedAt: 10 })
        seed([{
            v: 1, id: 'm1', action: 'remind', target: { kind: 'utility', conversationId: 'conv-1' },
            trigger: { kind: 'wall', time: { h: 7, m: 30 }, repeat: { kind: 'once', date: '2026-12-25' } }, text: 'ping', createdAt: 1, updatedAt: 10,
        }])
        expect(setSchedulePaused(first(), true, undefined, 500)).toEqual({ ok: true })
        expect((stored() as JsonObject[])[0]).toMatchObject({ paused: true, updatedAt: 10 })
    })
})

describe('deleteSchedule', () => {
    test('removes an entry of any status and keeps the others as stored', () => {
        const keep = item('k')
        seed([{ broken: true }, item('b', { ok: false }), item('a'), keep])
        expect(deleteSchedule(viewOf(0), ACTIONS)).toEqual({ ok: true })
        expect(deleteSchedule(viewOf(0), ACTIONS)).toEqual({ ok: true })
        expect(deleteSchedule(viewOf(0), ACTIONS)).toEqual({ ok: true })
        expect(stored()).toEqual([keep])
        expect((stored() as unknown[])[0]).toBe(keep)
    })

    test('works over the bound, answers absent for a view that moved, and refuses a container', () => {
        seed([item('a', { pad: 'x'.repeat(SCHEDULE_LIST_MAX_BYTES + 10) }), item('b')])
        const view = viewOf(1)
        expect(deleteSchedule(viewOf(0), ACTIONS)).toEqual({ ok: true })
        expect(deleteSchedule(readSchedule(item('b'), 0, ACTIONS), ACTIONS)).toEqual({ ok: false, reason: 'absent' })
        expect(deleteSchedule(view, ACTIONS)).toEqual({ ok: true })
        seed(7)
        expect(deleteSchedule(view, ACTIONS)).toEqual({ ok: false, reason: 'container' })
        expect(stored()).toBe(7)
        seed(undefined)
        expect(deleteSchedule(view, ACTIONS)).toEqual({ ok: false, reason: 'absent' })
    })
})
