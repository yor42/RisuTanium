/**
 * N-12 (headless prompts of the runner page). REAL: `alertPrompts.ts` and `alert.ts` over a real `writable` standing in for the
 * alert store. Headless mode is switched on by `setHeadlessPrompts` and nothing is ever put on screen.
 *
 * Invariants pinned here:
 *  - a prompt with a defined safe answer is answered after a macrotask, never in the executor, with a per-type back-off, so a
 *    re-ask loop cannot starve timers;
 *  - an `ask` answers `no` (false, `onStop` never runs); a select or input with no cancel stays pending and is listed;
 *  - a notice is acknowledged one second after it shows; the stale-account notice only resolves on its own acknowledgement;
 *  - with headless mode off the prompts are unchanged.
 */
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { alertData } from './alert'

vi.mock(import('./stores.svelte'), () => ({
    alertStore: writable({ type: 'none', msg: '' }),
}) as unknown as typeof import('./stores.svelte'))

vi.mock(import('./storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => ({})),
}) as unknown as typeof import('./storage/database.svelte'))

vi.mock(import('./platform'), () => ({
    isTauri: false,
    isNodeServer: false,
}) as unknown as typeof import('./platform'))

import { alertConfirm, alertInput, alertSelect, alertStaleAccountNotice } from './alert'
import { alertStore } from './stores.svelte'
import { resetAlertPromptsForTests, setHeadlessPrompts, type HeadlessSink } from './alertPrompts'

interface Outcome<T> {
    settled: boolean
    value?: T
}

function track<T>(promise: Promise<T>): Outcome<T> {
    const outcome: Outcome<T> = { settled: false }
    void promise.then((value) => { outcome.settled = true; outcome.value = value })
    return outcome
}

function sinkRig(): { sink: HeadlessSink, notices: string[], pending: string[][] } {
    const notices: string[] = []
    const pending: string[][] = []
    return { sink: { onNotice: (text) => notices.push(text), onPending: (types) => pending.push([...types]) }, notices, pending }
}

beforeEach(() => {
    vi.useFakeTimers()
    alertStore.set({ type: 'none', msg: '' })
})

afterEach(() => {
    setHeadlessPrompts(false)
    resetAlertPromptsForTests()
    vi.useRealTimers()
})

describe('answers', () => {
    test('a confirm is never shown, is not answered inside the executor and reads false after one second', async () => {
        setHeadlessPrompts(true, sinkRig().sink)
        const stop = vi.fn()
        const outcome = track(alertConfirm('sure?', { stop: { label: 'stop', onStop: stop } }))
        expect((get(alertStore) as alertData).type).toBe('none')
        await vi.advanceTimersByTimeAsync(0)
        expect(outcome.settled).toBe(false)
        await vi.advanceTimersByTimeAsync(1000)
        expect(outcome.settled).toBe(true)
        expect(outcome.value).toBe(false)
        expect(stop).not.toHaveBeenCalled()
    })

    test('a select with a cancel answers the cancel; without one it stays pending and is listed, never an empty answer', async () => {
        const rig = sinkRig()
        setHeadlessPrompts(true, rig.sink)
        const withCancel = track(alertSelect(['a', 'b'], undefined, { cancel: 'c' }))
        const without = track(alertSelect(['a', 'b']))
        const input = track(alertInput('name'))
        await vi.advanceTimersByTimeAsync(10 * 60_000)
        expect(withCancel.value).toBe('c')
        expect(without.settled).toBe(false)
        expect(input.settled).toBe(false)
        expect(rig.pending[rig.pending.length - 1]).toEqual(['select', 'input'])
    })

    test('an abort withdraws a pending prompt and clears the list', async () => {
        const rig = sinkRig()
        setHeadlessPrompts(true, rig.sink)
        const controller = new AbortController()
        const outcome = track(alertConfirm('x', { signal: controller.signal }))
        const asked = track((async () => {
            const { askPrompt } = await import('./alertPrompts')
            return await askPrompt({ type: 'input', msg: 'p' }, { signal: controller.signal })
        })())
        await vi.advanceTimersByTimeAsync(0)
        controller.abort()
        await vi.advanceTimersByTimeAsync(0)
        expect(outcome.settled).toBe(true)
        expect(asked.settled).toBe(true)
        expect(rig.pending[rig.pending.length - 1]).toEqual([])
    })
})

describe('back-off', () => {
    test('a confirm re-ask loop gets at most 10 answers in 10 minutes, the type is never pending and timers keep moving', async () => {
        const rig = sinkRig()
        setHeadlessPrompts(true, rig.sink)
        let answers = 0
        let running = true
        void (async () => {
            while (running) {
                await alertConfirm('again?')
                answers += 1
            }
        })()
        let ticks = 0
        const interval = setInterval(() => { ticks += 1 }, 10_000)
        await vi.advanceTimersByTimeAsync(10 * 60_000)
        running = false
        clearInterval(interval)
        expect(answers).toBeGreaterThan(5)
        expect(answers).toBeLessThanOrEqual(10)
        expect(ticks).toBe(60)
        expect(rig.pending.every((types) => !types.includes('ask'))).toBe(true)
    })

    test('after ten minutes with no ask the next answer comes after one second again', async () => {
        setHeadlessPrompts(true, sinkRig().sink)
        for (let i = 0; i < 4; i++) {
            const done = track(alertConfirm('x'))
            await vi.advanceTimersByTimeAsync(300_000)
            expect(done.settled).toBe(true)
        }
        await vi.advanceTimersByTimeAsync(11 * 60_000)
        const late = track(alertConfirm('x'))
        await vi.advanceTimersByTimeAsync(999)
        expect(late.settled).toBe(false)
        await vi.advanceTimersByTimeAsync(1)
        expect(late.settled).toBe(true)
    })

    test('concurrent distinct asks are each answered no, none stays pending, and the total wait is bounded', async () => {
        const rig = sinkRig()
        setHeadlessPrompts(true, rig.sink)
        const outcomes = Array.from({ length: 12 }, () => track(alertConfirm('consent')))
        await vi.advanceTimersByTimeAsync(5 * 60_000)
        expect(outcomes.every((outcome) => outcome.settled && outcome.value === false)).toBe(true)
        expect(rig.pending.every((types) => types.length === 0)).toBe(true)
    })
})

describe('notices', () => {
    test('a notice is copied to notices and acknowledged after one second', async () => {
        const rig = sinkRig()
        setHeadlessPrompts(true, rig.sink)
        alertStore.set({ type: 'normal', msg: 'hello' })
        expect(rig.notices).toEqual(['hello'])
        await vi.advanceTimersByTimeAsync(999)
        expect((get(alertStore) as alertData).type).toBe('normal')
        await vi.advanceTimersByTimeAsync(1)
        expect((get(alertStore) as alertData).type).toBe('none')
    })

    test('the stale-account notice resolves within two seconds with its own acknowledgement', async () => {
        setHeadlessPrompts(true, sinkRig().sink)
        const outcome = track(alertStaleAccountNotice())
        await vi.advanceTimersByTimeAsync(2000)
        expect(outcome.settled).toBe(true)
    })

    test('toasts are neither copied nor acknowledged', async () => {
        const rig = sinkRig()
        setHeadlessPrompts(true, rig.sink)
        alertStore.set({ type: 'toast', msg: 'x' })
        await vi.advanceTimersByTimeAsync(5000)
        expect(rig.notices).toEqual([])
        expect((get(alertStore) as alertData).type).toBe('toast')
    })
})

describe('headless mode off', () => {
    test('a confirm is put on screen and waits for the user', async () => {
        const outcome = track(alertConfirm('shown'))
        expect((get(alertStore) as alertData).type).toBe('ask')
        await vi.advanceTimersByTimeAsync(60_000)
        expect(outcome.settled).toBe(false)
        await vi.advanceTimersByTimeAsync(500)
        alertStore.set({ type: 'none', msg: 'yes' })
        await vi.advanceTimersByTimeAsync(0)
        expect(outcome.value).toBe(true)
    })
})
