// @vitest-environment jsdom

/**
 * The held-runs store (MC-15723): one task toast in phase `stays` that lists failed scheduled runs, bounded at HELD_RUNS_MAX
 * with a count of the rest, dedupes a run, updates in place, and ends with the last run. REAL: the store and the toast host.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'
import { resetToastHostForTests, toastHost } from 'src/ts/toast/toastHost.svelte'
import { closeHeldRuns, HELD_RUNS_MAX, heldRuns, holdRun, resetHeldRunsForTests, settleHeldRun, type HeldRun } from '../heldRunChanges.svelte'

const text = language.scheduledRuns
const held = (index: number): HeldRun => ({ run: `run-${index}`, assistantId: 'assistant-1', text: text.runChangedFiles(index + 1), name: `name ${index}` })

beforeEach(() => {
    resetToastHostForTests()
    resetHeldRunsForTests()
})

afterEach(() => {
    resetToastHostForTests()
    resetHeldRunsForTests()
    vi.restoreAllMocks()
})

describe('T4 holding runs', () => {
    test('the first run posts one notice that stays, with the count, the consequence line and Review', () => {
        holdRun(held(0))
        expect(toastHost.tasks).toHaveLength(1)
        expect(toastHost.tasks[0]).toMatchObject({
            title: text.runsChangedNotice(1), line: text.runsChangedEnds(1), phase: 'stays', openLabel: text.runsChangedReview, mark: 'stopped',
        })
        // The announcement is one sentence pair carrying the count and the consequence of closing.
        expect(toastHost.polite.text).toBe(text.runsChangedAnnounce(1))
    })

    test('more runs update the same entry in place and keep its id', () => {
        holdRun(held(0))
        const id = toastHost.tasks[0].id
        holdRun(held(1))
        holdRun(held(2))
        expect(toastHost.tasks).toHaveLength(1)
        expect(toastHost.tasks[0].id).toBe(id)
        expect(toastHost.tasks[0].title).toBe(text.runsChangedNotice(3))
        expect(toastHost.tasks[0].line).toBe(text.runsChangedEnds(3))
        expect(toastHost.polite.text).toBe(text.runsChangedAnnounce(3))
        expect(heldRuns.runs.map((entry) => entry.run)).toEqual(['run-0', 'run-1', 'run-2'])
    })

    test('a run reported twice is listed once', () => {
        holdRun(held(0))
        holdRun(held(0))
        expect(heldRuns.runs).toHaveLength(1)
        expect(heldRuns.unlisted).toBe(0)
        expect(toastHost.tasks[0].title).toBe(text.runsChangedNotice(1))
    })

    test('past the bound a run is counted, never dropped silently, and the first ones stay listed in arrival order', () => {
        for (let index = 0; index < HELD_RUNS_MAX + 3; index++) {
            holdRun(held(index))
        }
        expect(heldRuns.runs).toHaveLength(HELD_RUNS_MAX)
        expect(heldRuns.runs[0].run).toBe('run-0')
        expect(heldRuns.runs[HELD_RUNS_MAX - 1].run).toBe(`run-${HELD_RUNS_MAX - 1}`)
        expect(heldRuns.unlisted).toBe(3)
        expect(toastHost.tasks).toHaveLength(1)
        expect(toastHost.tasks[0].title).toBe(text.runsChangedNotice(HELD_RUNS_MAX + 3))
    })

    test('Review opens the dialog and records the focused element as the opener', () => {
        const button = document.createElement('button')
        document.body.appendChild(button)
        button.focus()
        holdRun(held(0))
        toastHost.openTask(toastHost.tasks[0].id)
        expect(heldRuns.open).toBe(true)
        expect(heldRuns.trigger).toBe(button)
        button.remove()
    })
})

describe('T5 closing the notice ends Undo for every run it lists', () => {
    test('dismissing clears the list and the count; a later run posts a new notice with count 1 under a new id', () => {
        holdRun(held(0))
        holdRun(held(1))
        const first = toastHost.tasks[0].id
        toastHost.dismissTask(first)
        expect(toastHost.tasks).toEqual([])
        expect(heldRuns.runs).toEqual([])
        expect(heldRuns.unlisted).toBe(0)
        expect(heldRuns.open).toBe(false)
        holdRun(held(2))
        expect(toastHost.tasks).toHaveLength(1)
        expect(toastHost.tasks[0].id).not.toBe(first)
        expect(toastHost.tasks[0].title).toBe(text.runsChangedNotice(1))
        expect(heldRuns.runs.map((entry) => entry.run)).toEqual(['run-2'])
    })
})

describe('T6 closing the dialog', () => {
    test('settled runs are removed only when the dialog closes, the count follows and the notice stays for the rest', () => {
        for (let index = 0; index < 3; index++) {
            holdRun(held(index))
        }
        toastHost.openTask(toastHost.tasks[0].id)
        settleHeldRun('run-1')
        expect(heldRuns.runs).toHaveLength(3)
        expect(toastHost.tasks[0].title).toBe(text.runsChangedNotice(3))
        closeHeldRuns()
        expect(heldRuns.open).toBe(false)
        expect(heldRuns.runs.map((entry) => entry.run)).toEqual(['run-0', 'run-2'])
        expect(toastHost.tasks).toHaveLength(1)
        expect(toastHost.tasks[0].title).toBe(text.runsChangedNotice(2))
    })

    test('closing with nothing left ends the notice and forgets the unlisted count', () => {
        for (let index = 0; index < HELD_RUNS_MAX + 1; index++) {
            holdRun(held(index))
        }
        for (let index = 0; index < HELD_RUNS_MAX; index++) {
            settleHeldRun(`run-${index}`)
        }
        closeHeldRuns()
        expect(toastHost.tasks).toEqual([])
        expect(heldRuns.runs).toEqual([])
        expect(heldRuns.unlisted).toBe(0)
        holdRun(held(50))
        expect(toastHost.tasks[0].title).toBe(text.runsChangedNotice(1))
    })

    test('closing with no settled run changes nothing but the open flag', () => {
        holdRun(held(0))
        holdRun(held(1))
        const id = toastHost.tasks[0].id
        toastHost.openTask(id)
        closeHeldRuns()
        expect(heldRuns.open).toBe(false)
        expect(heldRuns.runs).toHaveLength(2)
        expect(toastHost.tasks.map((task) => task.id)).toEqual([id])
    })
})
