import { describe, expect, test } from 'vitest'
import { carryCovered, chatCovered, closeCounter, narrowRun, newFamilyCover, newRunCover, openCounter, ready, runOf, type RunCover } from '../treeCover'

/**
 * The readiness counter of the effect tree and the predicates built on it. Pure unit tests: the counter rules are the
 * soundness argument of the sticky carry, so each rule has a row that fails when it is removed.
 * Labels: unit (new API; no pre-fix run exists because the module did not exist).
 */

type Chat = { id: string }

/** A sealed run over a character with the given chats, every chat tracked by a closed family stamped in `readyAt`. */
function coveredRun(chats: Chat[], readyAt = 0): { run: RunCover, slot: { chats: Chat[] } } {
    const slot = { chats }
    const run = newRunCover(slot)
    run.sealed = true
    for (const chat of chats) {
        const family = newFamilyCover()
        openCounter(family)
        closeCounter(family, readyAt)
        run.families.set(chat, family)
    }
    openCounter(run)
    closeCounter(run, readyAt)
    return { run, slot }
}

describe('the readiness counter', () => {
    test('opening a closed counter forgets the window it was ready in', () => {
        const counter = { open: 0, readyAt: null as number | null }
        openCounter(counter)
        closeCounter(counter, 3)
        expect(counter.readyAt).toBe(3)
        openCounter(counter)
        expect(counter.readyAt).toBeNull()
    })

    test('the window is stamped when the count returns to zero, not when it leaves it', () => {
        const counter = { open: 0, readyAt: null as number | null }
        openCounter(counter)
        expect(counter.readyAt).toBeNull()
        openCounter(counter)
        closeCounter(counter, 4)
        expect(counter.readyAt).toBeNull()
        closeCounter(counter, 5)
        expect(counter.readyAt).toBe(5)
    })

    test('open, close, open, close inside one window stamps that window and is not ready for it', () => {
        const counter = { open: 0, readyAt: null as number | null }
        openCounter(counter)
        closeCounter(counter, 6)
        openCounter(counter)
        closeCounter(counter, 6)
        expect(counter.readyAt).toBe(6)
        expect(ready(counter, 6)).toBe(false)
        expect(ready(counter, 7)).toBe(true)
    })

    test('a counter that closes before the first snapshot is ready for window 1 and not for window 0', () => {
        const counter = { open: 0, readyAt: null as number | null }
        openCounter(counter)
        closeCounter(counter, 0)
        expect(ready(counter, 0)).toBe(false)
        expect(ready(counter, 1)).toBe(true)
    })

    test('a counter reopened after the window was taken answers not ready when read live', () => {
        const counter = { open: 0, readyAt: null as number | null }
        openCounter(counter)
        closeCounter(counter, 1)
        expect(ready(counter, 3)).toBe(true)
        openCounter(counter)
        expect(ready(counter, 3)).toBe(false)
        closeCounter(counter, 4)
        expect(ready(counter, 3)).toBe(false)
        expect(ready(counter, 5)).toBe(true)
    })

    test('closing more than was open pins the counter open for good and reports the fault', () => {
        const counter = { open: 0, readyAt: null as number | null, faulted: undefined as boolean | undefined }
        expect(closeCounter(counter, 2)).toBe(false)
        expect(ready(counter, 9)).toBe(false)
        openCounter(counter)
        expect(closeCounter(counter, 3)).toBe(true)
        expect(counter.readyAt).toBeNull()
        expect(ready(counter, 9)).toBe(false)
    })

    test('closing several at once stamps once, and closing more than are open is a fault', () => {
        const counter = { open: 0, readyAt: null as number | null }
        openCounter(counter, 3)
        expect(closeCounter(counter, 2, 3)).toBe(true)
        expect(counter.readyAt).toBe(2)
        openCounter(counter, 2)
        expect(closeCounter(counter, 2, 3)).toBe(false)
    })
})

describe('the carry predicate of a character', () => {
    test('a sealed, ready run with a tracked family for every chat covers the character', () => {
        const { run, slot } = coveredRun([{ id: 'a' }, { id: 'b' }])
        expect(carryCovered(run, slot, 1)).toBe(true)
    })

    test('an unsealed run never covers', () => {
        const { run, slot } = coveredRun([{ id: 'a' }])
        run.sealed = false
        expect(carryCovered(run, slot, 1)).toBe(false)
    })

    test('a run that was not ready for the window does not cover', () => {
        const { run, slot } = coveredRun([{ id: 'a' }], 1)
        expect(carryCovered(run, slot, 1)).toBe(false)
        expect(carryCovered(run, slot, 2)).toBe(true)
    })

    test('a run that ended in the window still covers, one that ended before it does not', () => {
        const { run, slot } = coveredRun([{ id: 'a' }])
        run.endedAt = 4
        expect(carryCovered(run, slot, 4)).toBe(true)
        expect(carryCovered(run, slot, 5)).toBe(false)
    })

    test('a chat without a family record, or whose family was swept, is not covered', () => {
        const { run, slot } = coveredRun([{ id: 'a' }, { id: 'b' }])
        const added = { id: 'c' }
        slot.chats.push(added)
        expect(carryCovered(run, slot, 1)).toBe(false)
        slot.chats.pop()
        run.families.get(slot.chats[1])!.swept = true
        expect(carryCovered(run, slot, 1)).toBe(false)
    })

    test('a chats value that is not an array of objects is not covered', () => {
        const { run } = coveredRun([{ id: 'a' }])
        expect(carryCovered(run, { chats: undefined }, 1)).toBe(false)
        expect(carryCovered(run, { chats: [null] }, 1)).toBe(false)
        expect(carryCovered(run, { chats: ['a'] }, 1)).toBe(false)
    })
})

describe('the narrowing predicates', () => {
    test('a run is narrowable while it lives, and until the snapshot of the window it ended in', () => {
        const { run } = coveredRun([{ id: 'a' }])
        expect(narrowRun(run, 3)).toBe(true)
        run.endedAt = 3
        expect(narrowRun(run, 3)).toBe(false)
        run.endedAt = 4
        expect(narrowRun(run, 3)).toBe(true)
        run.sealed = false
        expect(narrowRun(run, 3)).toBe(false)
    })

    test('a chat is covered by an unswept family that was ready for the window', () => {
        const { run, slot } = coveredRun([{ id: 'a' }], 2)
        expect(chatCovered(run, slot.chats[0], 2)).toBe(false)
        expect(chatCovered(run, slot.chats[0], 3)).toBe(true)
        expect(chatCovered(run, { id: 'other' }, 3)).toBe(false)
        run.families.get(slot.chats[0])!.swept = true
        expect(chatCovered(run, slot.chats[0], 3)).toBe(false)
    })
})

describe('the run of a character object', () => {
    test('one run for the object is found, none and two are not', () => {
        const first = coveredRun([])
        const second = coveredRun([])
        expect(runOf([first.run, second.run], first.slot)).toBe(first.run)
        expect(runOf([second.run], first.slot)).toBeNull()
        expect(runOf(undefined, first.slot)).toBeNull()
        const twin = newRunCover(first.slot)
        expect(runOf([first.run, twin], first.slot)).toBeNull()
    })
})
