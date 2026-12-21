/**
 * T-A3: turning an assistant's memory on. The question is an injected seam answered through deferred promises, so the world
 * can change while it is open. The mutants MA14 (enable without asking), MA15 (an unreadable choice overwritten), MA16 (dismiss
 * still enables), MA17 (a choice per assistant), MA18 (dismiss stores `exclude`), MA25 (the choice `v` check removed), MA26
 * (no re-check of the choice after the ask) and MA31 (the post-ask refusals skipped) turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import type { Database } from 'src/ts/storage/database.svelte'
import { DBState } from '../../../../stores.svelte'
import { clearAssistantDeleting, findAssistant, markAssistantDeleting } from '../assistantModel'
import { createAssistant, setAssistantMemory } from '../assistantStore'
import { enableAssistantMemory, enableCasualMemory, type MemoryAnswer } from '../memoryEnable'

let A = ''
let B = ''

function deferred(): { ask: () => Promise<MemoryAnswer>, answer: (value: MemoryAnswer) => void, asked: () => number } {
    let resolve: (value: MemoryAnswer) => void = () => undefined
    let count = 0
    const promise = new Promise<MemoryAnswer>((done) => {
        resolve = done
    })
    return { ask: () => { count++; return promise }, answer: (value) => resolve(value), asked: () => count }
}

function answering(value: MemoryAnswer): { ask: () => Promise<MemoryAnswer>, asked: () => number } {
    let count = 0
    return { ask: async () => { count++; return value }, asked: () => count }
}

function memoryOf(id: string): boolean | undefined {
    return findAssistant(id)?.memory
}

function snapshot(): string {
    return JSON.stringify(DBState.db)
}

beforeEach(() => {
    DBState.db = { taskPresets: [{ id: 'p-1', name: 'One' }] } as unknown as Database
    A = (createAssistant({ presetId: 'p-1', name: 'A' }) as { id: string }).id
    B = (createAssistant({ presetId: 'p-1', name: 'B' }) as { id: string }).id
})
afterEach(() => {
    clearAssistantDeleting(A)
    DBState.db = {} as unknown as Database
})

describe('the first enable', () => {
    test('asks when no choice is stored, stores the answer and sets the flag', async () => {
        const question = answering('include')
        expect(await enableAssistantMemory(A, question.ask)).toEqual({ ok: true })
        expect(question.asked()).toBe(1)
        expect(memoryOf(A)).toBe(true)
        expect(DBState.db.utilityMemory).toMatchObject({ v: 1, legacyChats: { v: 1, choice: 'include' } })
    })

    test('the choice is one for the whole profile: a second assistant is not asked', async () => {
        await enableAssistantMemory(A, answering('exclude').ask)
        const second = answering('include')
        expect(await enableAssistantMemory(B, second.ask)).toEqual({ ok: true })
        expect(second.asked()).toBe(0)
        expect(memoryOf(B)).toBe(true)
        expect((DBState.db.utilityMemory as { legacyChats: { choice: string } }).legacyChats.choice).toBe('exclude')
    })

    test('a dismiss stores nothing, leaves the flag and asks again next time', async () => {
        const before = snapshot()
        const dismissed = answering('dismiss')
        expect(await enableAssistantMemory(A, dismissed.ask)).toEqual({ ok: false, reason: 'dismissed' })
        expect(snapshot()).toBe(before)
        expect(DBState.db.utilityMemory).toBeUndefined()
        expect(memoryOf(A)).toBe(false)
        const again = answering('include')
        expect(await enableAssistantMemory(A, again.ask)).toEqual({ ok: true })
        expect(again.asked()).toBe(1)
    })

    test('a dismiss over an existing container leaves it deep-equal', async () => {
        DBState.db.utilityMemory = { v: 1, notes: [], future: 1 } as never
        const before = snapshot()
        expect(await enableAssistantMemory(A, answering('dismiss').ask)).toEqual({ ok: false, reason: 'dismissed' })
        expect(snapshot()).toBe(before)
    })
})

describe('refusals before the question', () => {
    test.each([
        ['{v: 2}', { v: 1, legacyChats: { v: 2, choice: 'include' } }],
        ['an unknown choice', { v: 1, legacyChats: { v: 1, choice: 'maybe' } }],
    ])('an unreadable choice (%s) is refused with unreadable, never asked over or overwritten', async (_label, container) => {
        DBState.db.utilityMemory = container as never
        const before = snapshot()
        const question = answering('include')
        expect(await enableAssistantMemory(A, question.ask)).toEqual({ ok: false, reason: 'unreadable' })
        expect(question.asked()).toBe(0)
        expect(snapshot()).toBe(before)
    })

    test.each([
        ['a v2 container', { v: 2 }],
        ['a v1 container with object notes', { v: 1, notes: {} }],
    ])('%s is refused with container', async (_label, container) => {
        DBState.db.utilityMemory = container as never
        const before = snapshot()
        const question = answering('include')
        expect(await enableAssistantMemory(A, question.ask)).toEqual({ ok: false, reason: 'container' })
        expect(question.asked()).toBe(0)
        expect(snapshot()).toBe(before)
    })

    test('a deleting or unknown assistant is refused', async () => {
        markAssistantDeleting(A)
        expect(await enableAssistantMemory(A, answering('include').ask)).toEqual({ ok: false, reason: 'deleting' })
        expect(await enableAssistantMemory('ghost', answering('include').ask)).toEqual({ ok: false, reason: 'absent' })
        expect(DBState.db.utilityMemory).toBeUndefined()
    })
})

describe('disable', () => {
    test('never asks and keeps the stored choice', async () => {
        await enableAssistantMemory(A, answering('include').ask)
        expect(setAssistantMemory(A, false).ok).toBe(true)
        expect(memoryOf(A)).toBe(false)
        expect((DBState.db.utilityMemory as { legacyChats: { choice: string } }).legacyChats.choice).toBe('include')
        const question = answering('exclude')
        expect(await enableAssistantMemory(A, question.ask)).toEqual({ ok: true })
        expect(question.asked()).toBe(0)
    })
})

describe('the world changes during the question', () => {
    test('two concurrent enables: the first stored answer wins and both flags are set', async () => {
        const first = deferred()
        const second = deferred()
        const one = enableAssistantMemory(A, first.ask)
        const two = enableAssistantMemory(B, second.ask)
        first.answer('include')
        expect(await one).toEqual({ ok: true })
        second.answer('exclude')
        expect(await two).toEqual({ ok: true })
        expect((DBState.db.utilityMemory as { legacyChats: { choice: string } }).legacyChats.choice).toBe('include')
        expect(memoryOf(A)).toBe(true)
        expect(memoryOf(B)).toBe(true)
    })

    test('an assistant deleted during the ask is refused with deleting, nothing written', async () => {
        const question = deferred()
        const pending = enableAssistantMemory(A, question.ask)
        markAssistantDeleting(A)
        question.answer('include')
        const before = snapshot()
        expect(await pending).toEqual({ ok: false, reason: 'deleting' })
        expect(snapshot()).toBe(before)
        expect(DBState.db.utilityMemory).toBeUndefined()
    })

    test('a choice replaced by {v: 2} during the ask is refused with unreadable, byte-identical', async () => {
        const question = deferred()
        const pending = enableAssistantMemory(A, question.ask)
        DBState.db.utilityMemory = { v: 1, legacyChats: { v: 2, choice: 'include' } } as never
        const before = snapshot()
        question.answer('include')
        expect(await pending).toEqual({ ok: false, reason: 'unreadable' })
        expect(snapshot()).toBe(before)
        expect(memoryOf(A)).toBe(false)
    })

    test('a container replaced by {v: 2} during the ask is refused with container, byte-identical', async () => {
        const question = deferred()
        const pending = enableAssistantMemory(A, question.ask)
        DBState.db.utilityMemory = { v: 2, notes: [] } as never
        const before = snapshot()
        question.answer('exclude')
        expect(await pending).toEqual({ ok: false, reason: 'container' })
        expect(snapshot()).toBe(before)
        expect(memoryOf(A)).toBe(false)
    })

    test('a dismiss after another answer was stored leaves the flag off and the stored choice', async () => {
        const first = deferred()
        const pending = enableAssistantMemory(A, first.ask)
        await enableAssistantMemory(B, answering('exclude').ask)
        first.answer('dismiss')
        expect(await pending).toEqual({ ok: false, reason: 'dismissed' })
        expect(memoryOf(A)).toBe(false)
        expect((DBState.db.utilityMemory as { legacyChats: { choice: string } }).legacyChats.choice).toBe('exclude')
    })
})

describe('enableCasualMemory', () => {
    const casual = () => (DBState.db.utilityMemory as { casualChats?: { on: boolean } } | undefined)?.casualChats

    test('asks once while no answer is stored, stores it and switches on', async () => {
        const question = answering('exclude')
        expect(await enableCasualMemory(question.ask)).toEqual({ ok: true })
        expect(question.asked()).toBe(1)
        expect(DBState.db.utilityMemory).toMatchObject({ v: 1, legacyChats: { choice: 'exclude' } })
        expect(casual()?.on).toBe(true)
        const second = answering('include')
        expect(await enableCasualMemory(second.ask)).toEqual({ ok: true })
        expect(second.asked()).toBe(0)
    })

    test('a stored answer, from an assistant enable, is not asked again', async () => {
        await enableAssistantMemory(A, answering('include').ask)
        const question = answering('exclude')
        expect(await enableCasualMemory(question.ask)).toEqual({ ok: true })
        expect(question.asked()).toBe(0)
    })

    test('a dismissal writes nothing and asks again next time', async () => {
        const before = snapshot()
        expect(await enableCasualMemory(answering('dismiss').ask)).toEqual({ ok: false, reason: 'dismissed' })
        expect(snapshot()).toBe(before)
        const again = answering('include')
        expect(await enableCasualMemory(again.ask)).toEqual({ ok: true })
        expect(again.asked()).toBe(1)
    })

    test('an unreadable casual value is refused before and after the question, and kept', async () => {
        DBState.db.utilityMemory = { v: 1, casualChats: { v: 2, on: true, at: 1 } } as never
        const question = answering('include')
        expect(await enableCasualMemory(question.ask)).toEqual({ ok: false, reason: 'unreadable' })
        expect(question.asked()).toBe(0)
        DBState.db.utilityMemory = { v: 1 } as never
        const open = deferred()
        const running = enableCasualMemory(open.ask)
        DBState.db.utilityMemory = { v: 1, casualChats: { v: 2, on: true, at: 1 } } as never
        open.answer('include')
        expect(await running).toEqual({ ok: false, reason: 'unreadable' })
        expect(DBState.db.utilityMemory).toEqual({ v: 1, casualChats: { v: 2, on: true, at: 1 } })
    })

    test('an inert container is refused and the first stored answer wins over a racing one', async () => {
        DBState.db.utilityMemory = { v: 1, legacyChats: 'x' } as never
        expect(await enableCasualMemory(answering('include').ask)).toEqual({ ok: false, reason: 'unreadable' })
        DBState.db.utilityMemory = undefined
        const open = deferred()
        const running = enableCasualMemory(open.ask)
        DBState.db.utilityMemory = { v: 1, legacyChats: { v: 1, choice: 'exclude', at: 1 } } as never
        open.answer('include')
        expect(await running).toEqual({ ok: true })
        expect((DBState.db.utilityMemory as { legacyChats: { choice: string } }).legacyChats.choice).toBe('exclude')
    })
})
