/**
 * Every write of the schedule list writer marks the page dirty through the generic top-level change effect of
 * `registerDbChangeEffects`, under the async scheduler the build runs with. The writers are the real ones (`scheduleStore.ts`)
 * over a `$state` stand-in of `DBState` that has no write hook, so a mutation the generic effect misses would be seen. Guard:
 * it passes with or without any schedule code, because the generic effect snapshots every top-level key; it pins the premise
 * that no partition narrows the dependency (the key added after mount and every nested edit and removal).
 */
import { flushSync } from 'svelte'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Database } from '../database.svelte'
import type { toSaveType } from '../risuSave'
import type { JsonObject } from '../blockFrame'
import { registerDbChangeEffects } from '../dbChangeEffects.svelte'

vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return {
        DBState: state,
        selectedCharID: writable(-1),
    } as unknown as typeof import('../../stores.svelte')
})

import { DBState } from '../../stores.svelte'
import { createSchedule, deleteSchedule, setSchedulePaused, updateSchedule } from '../../process/utility/schedules/scheduleStore'
import { readSchedules, type ScheduleView } from '../../process/utility/schedules/scheduleList'
import type { ScheduleActionRule } from '../../process/utility/schedules/scheduleActions'

const ACTIONS: Readonly<Record<string, ScheduleActionRule>> = { test: { read: () => 'readable' } }

function makeTracker(): toSaveType {
    return { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
}

function profile(): Database {
    return {
        botPresetsId: 0, botPresets: [], modules: [], loadouts: [], plugins: [], pluginCustomStorage: {}, characters: [], theme: '',
    } as unknown as Database
}

function item(id: string): JsonObject {
    return { v: 1, id, action: 'test', target: { kind: 'self' }, trigger: { kind: 'at', at: 5 }, createdAt: 1, updatedAt: 1 }
}

function viewOf(index: number): ScheduleView {
    const state = readSchedules(DBState.db.utilitySchedules, ACTIONS)
    if (state.kind !== 'list') {
        throw new Error('The schedule list is not a list.')
    }
    return state.items[index]
}

let cleanup: (() => void) | undefined

afterEach(() => {
    cleanup?.()
    cleanup = undefined
})

function startEffects(): ReturnType<typeof vi.fn> {
    DBState.db = profile()
    const markChanged = vi.fn()
    cleanup = $effect.root(() => {
        registerDbChangeEffects({ tracker: makeTracker(), markChanged })
    })
    flushSync()
    markChanged.mockClear()
    return markChanged
}

function marks(markChanged: ReturnType<typeof vi.fn>, write: () => void): boolean {
    markChanged.mockClear()
    write()
    flushSync()
    return markChanged.mock.calls.some((call) => call[0] === true)
}

describe('the schedule writer marks the page dirty', () => {
    test('the first write on a profile that lacks the key, then every nested edit, pause and removal', () => {
        const markChanged = startEffects()

        expect(marks(markChanged, () => { expect(createSchedule(item('s1'), ACTIONS)).toEqual({ ok: true }) })).toBe(true)
        expect(marks(markChanged, () => { expect(createSchedule(item('s2'), ACTIONS)).toEqual({ ok: true }) })).toBe(true)
        expect(marks(markChanged, () => {
            expect(updateSchedule(viewOf(0), (copy) => { (copy.trigger as JsonObject).at = 9 }, 10, ACTIONS)).toEqual({ ok: true })
        })).toBe(true)
        expect(marks(markChanged, () => { expect(setSchedulePaused(viewOf(0), true, ACTIONS)).toEqual({ ok: true }) })).toBe(true)
        expect(marks(markChanged, () => { expect(deleteSchedule(viewOf(0), ACTIONS)).toEqual({ ok: true }) })).toBe(true)
        expect(marks(markChanged, () => { expect(deleteSchedule(viewOf(0), ACTIONS)).toEqual({ ok: true }) })).toBe(true)
        expect(DBState.db.utilitySchedules).toEqual([])
    })
})
