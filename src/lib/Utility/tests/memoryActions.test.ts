/**
 * The consent-ordered memory actions, with the real writers, the real dialog registry and raw newer-build containers. The
 * mutants M7 (turning off calls enable), M10 (no busy guard), M15 (cancel on Delete all still clears), M17 (Delete all removes
 * suppressions or unreadable notes), M46 (busy not cleared on a throw), M47 (no-host silent), M48 (Delete note ignores no-host),
 * M53 (Included writes on a truthy result), M54 (a delete proceeds on a truthy result), M57 (the stored answer re-asks), F1
 * (dismissed shows refusal.failed), A5 (the answer is not read first) and M41/M44 (the recall field passes clamped or null)
 * turn these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import type { Database } from 'src/ts/storage/database.svelte'
import { DBState } from '../../../ts/stores.svelte'
import { clearAssistantDeleting, findAssistant, markAssistantDeleting } from '../../../ts/process/utility/assistants/assistantModel'
import { createAssistant, setAssistantMemory } from '../../../ts/process/utility/assistants/assistantStore'
import { MAX_CONTAINER_BYTES, MAX_SUPPRESSIONS, containerBytes } from '../../../ts/process/utility/assistants/memoryModel'
import { createNote, suppressSource } from '../../../ts/process/utility/assistants/memoryStore'
import { rawHash } from '../../../ts/process/memory/chroMemory/records'
import { revalidate } from '../../../ts/process/utility/memory/memoryRecall'
import {
    changeAnswer, deleteAllNotes, deleteNote, forgetRecalled, resetRecall, resetSize, setRecall, setSize, turnCasualMemoryOff, turnCasualMemoryOn, turnMemoryOff, turnMemoryOn,
} from '../memory/memoryActions'
import {
    answerRequest, memoryBusy, pendingRequest, registerHost,
    resetMemoryDialogsForTests, type ConfirmAnswer, type IncludeAnswer, type LegacyAnswer,
} from '../memory/memoryDialogs.svelte'

let A = ''
let B = ''
let errors: ReturnType<typeof vi.spyOn>

const DEF = { severity: 'danger', headline: 'h', actions: { cancel: 'c', primary: 'p' } } as const

/** The actions with a test seam in place of the dialog request. */
function seamOn(id: string, request: () => Promise<LegacyAnswer>) {
    return turnMemoryOn(id, null, { request })
}

function seamChange(choice: 'include' | 'exclude', request: () => Promise<IncludeAnswer>) {
    return changeAnswer(choice, null, { request })
}

function seamDelete(id: string, noteId: string, request: () => Promise<ConfirmAnswer>) {
    return deleteNote(id, noteId, DEF, null, { request })
}

function seamDeleteAll(id: string, request: () => Promise<ConfirmAnswer>) {
    return deleteAllNotes(id, DEF, null, { request })
}

function memoryOf(id: string): boolean | undefined {
    return findAssistant(id)?.memory
}

function container(): Record<string, unknown> | undefined {
    return DBState.db.utilityMemory as unknown as Record<string, unknown> | undefined
}

function seed(value: unknown): void {
    DBState.db.utilityMemory = value as never
}

function snapshot(): string {
    return JSON.stringify(DBState.db)
}

function rawNote(id: string, assistantId: string): Record<string, unknown> {
    return { v: 1, id, assistantId, audience: 'private', author: { kind: 'user' }, text: `text ${id}`, createdAt: 1, updatedAt: 1 }
}

function counted<Answer>(answer: Answer): { seam: () => Promise<Answer>, calls: () => number } {
    let calls = 0
    return { seam: async () => { calls++; return answer }, calls: () => calls }
}

function gate<Answer>(): { seam: () => Promise<Answer>, release: (answer: Answer) => void, calls: () => number } {
    let release: (answer: Answer) => void = () => undefined
    let calls = 0
    const promise = new Promise<Answer>((done) => {
        release = done
    })
    return { seam: () => { calls++; return promise }, release: (answer) => release(answer), calls: () => calls }
}

beforeEach(() => {
    resetMemoryDialogsForTests()
    errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    DBState.db = { taskPresets: [{ id: 'p-1', name: 'One' }] } as unknown as Database
    A = (createAssistant({ presetId: 'p-1', name: 'A' }) as { id: string }).id
    B = (createAssistant({ presetId: 'p-1', name: 'B' }) as { id: string }).id
})
afterEach(() => {
    clearAssistantDeleting(A)
    errors.mockRestore()
    resetMemoryDialogsForTests()
    DBState.db = {} as unknown as Database
})

describe('turnMemoryOn', () => {
    test('asks before anything is stored: the flag and the answer appear only after the answer', async () => {
        const question = gate<LegacyAnswer>()
        const running = seamOn(A, question.seam)
        expect(question.calls()).toBe(1)
        expect(memoryOf(A)).toBe(false)
        expect(container()).toBeUndefined()
        expect(memoryBusy(A)).toBe(true)
        question.release('include')
        expect(await running).toEqual({ ok: true })
        expect(memoryOf(A)).toBe(true)
        expect(container()).toMatchObject({ v: 1, legacyChats: { v: 1, choice: 'include' } })
        expect(memoryBusy(A)).toBe(false)
    })

    test('Don\'t include stores exclude and turns memory on; a second assistant is not asked', async () => {
        expect(await seamOn(A, counted<LegacyAnswer>('exclude').seam)).toEqual({ ok: true })
        expect(container()).toMatchObject({ legacyChats: { choice: 'exclude' } })
        const second = counted<LegacyAnswer>('include')
        expect(await seamOn(B, second.seam)).toEqual({ ok: true })
        expect(second.calls()).toBe(0)
        expect(memoryOf(B)).toBe(true)
        expect(container()).toMatchObject({ legacyChats: { choice: 'exclude' } })
    })

    test('a dismissed question stores nothing, shows no notice, and the next attempt asks again (F1)', async () => {
        const question = counted<LegacyAnswer>('dismiss')
        expect(await seamOn(A, question.seam)).toEqual({ ok: false, key: null })
        expect(memoryOf(A)).toBe(false)
        expect(container()).toBeUndefined()
        await seamOn(A, question.seam)
        expect(question.calls()).toBe(2)
    })

    test('with no host the real request gives refusal.failed and stores nothing', async () => {
        const result = await turnMemoryOn(A)
        expect(result).toEqual({ ok: false, key: 'refusal.failed' })
        expect(memoryOf(A)).toBe(false)
        expect(container()).toBeUndefined()
        expect(errors).toHaveBeenCalled()
    })

    test('a seam that answers no-host gives refusal.failed, and the memory of it is per call', async () => {
        expect(await seamOn(A, counted<LegacyAnswer>('no-host').seam)).toEqual({ ok: false, key: 'refusal.failed' })
        expect(await seamOn(A, counted<LegacyAnswer>('dismiss').seam)).toEqual({ ok: false, key: null })
    })

    test('a truthy non-consent answer stores nothing (strict equality)', async () => {
        for (const garbage of [true, 'yes', 1, 'confirm'] as unknown[]) {
            const result = await seamOn(A, async () => garbage as LegacyAnswer)
            expect(result.ok).toBe(false)
            expect(memoryOf(A)).toBe(false)
            expect(container()).toBeUndefined()
        }
    })

    test('a second press while the flow runs is ignored: one question', async () => {
        const question = gate<LegacyAnswer>()
        const first = seamOn(A, question.seam)
        expect(await seamOn(A, question.seam)).toEqual({ ok: false, key: null })
        expect(question.calls()).toBe(1)
        question.release('include')
        await first
        expect(memoryBusy(A)).toBe(false)
    })

    test('a thrown error shows refusal.failed, clears busy, and a later press starts a new flow', async () => {
        const result = await seamOn(A, async () => { throw new Error('boom') })
        expect(result).toEqual({ ok: false, key: 'refusal.failed' })
        expect(memoryBusy(A)).toBe(false)
        expect(errors).toHaveBeenCalled()
        expect(await seamOn(A, counted<LegacyAnswer>('include').seam)).toEqual({ ok: true })
    })

    test('an after-question refusal wins over a dismissed answer', async () => {
        const question = gate<LegacyAnswer>()
        const running = seamOn(A, question.seam)
        markAssistantDeleting(A)
        question.release('dismiss')
        expect(await running).toEqual({ ok: false, key: 'refusal.deleting' })
    })

    test('an inert container and an unreadable answer refuse with their key and ask nothing', async () => {
        const question = counted<LegacyAnswer>('include')
        seed({ v: 2 })
        expect(await seamOn(A, question.seam)).toEqual({ ok: false, key: 'newerContainer' })
        seed({ v: 1, legacyChats: { v: 2, choice: 'include' } })
        expect(await seamOn(A, question.seam)).toEqual({ ok: false, key: 'newerLegacyChoice' })
        expect(question.calls()).toBe(0)
        expect(memoryOf(A)).toBe(false)
    })

    test('the first answer at the byte cap is refused with refusal.fullSize and the flag stays off', async () => {
        const full: Record<string, unknown> = { v: 1, pad: '' }
        full.pad = 'x'.repeat(MAX_CONTAINER_BYTES - containerBytes(full) - 5)
        seed(full)
        const result = await seamOn(A, counted<LegacyAnswer>('include').seam)
        expect(result).toEqual({ ok: false, key: 'refusal.fullSize', params: { kb: MAX_CONTAINER_BYTES / 1024 } })
        expect(memoryOf(A)).toBe(false)
    })

    test('through the real registry: the host answers include', async () => {
        const host = {}
        registerHost(host)
        const running = turnMemoryOn(A)
        expect(pendingRequest()?.kind).toBe('legacy')
        answerRequest(host, 'secondary')
        expect(await running).toEqual({ ok: true })
        expect(container()).toMatchObject({ legacyChats: { choice: 'exclude' } })
    })
})

describe('the dialog request carries the definition and the trigger', () => {
    const trigger = { tag: 'button' } as unknown as HTMLElement

    test('every action builds its own request from the arguments it is given', async () => {
        const host = {}
        registerHost(host)
        const on = turnMemoryOn(A, trigger)
        expect(pendingRequest()).toMatchObject({ kind: 'legacy', trigger })
        answerRequest(host, 'confirm')
        await on
        const del = deleteNote(A, 'n', DEF, trigger)
        expect(pendingRequest()).toMatchObject({ kind: 'confirm', def: DEF, trigger })
        answerRequest(host, 'cancel')
        await del
        const all = deleteAllNotes(A, DEF, trigger)
        expect(pendingRequest()).toMatchObject({ kind: 'confirm', def: DEF, trigger })
        answerRequest(host, 'cancel')
        await all
        seed({ v: 1, legacyChats: { v: 1, choice: 'exclude', at: 1 } })
        const change = changeAnswer('include', trigger)
        expect(pendingRequest()).toMatchObject({ kind: 'include', trigger })
        answerRequest(host, 'cancel')
        await change
    })
})

describe('turnCasualMemoryOn and turnCasualMemoryOff', () => {
    test('On asks before anything is stored and writes the answer and the switch after it', async () => {
        const open = gate<LegacyAnswer>()
        const running = turnCasualMemoryOn(null, { request: open.seam })
        await Promise.resolve()

        expect(open.calls()).toBe(1)
        expect(container()).toBeUndefined()
        open.release('exclude')
        expect(await running).toEqual({ ok: true })
        expect(container()).toMatchObject({ legacyChats: { choice: 'exclude' }, casualChats: { v: 1, on: true } })
    })

    test('a dismissal writes nothing and shows no notice; no-host shows refusal.failed', async () => {
        expect(await turnCasualMemoryOn(null, { request: async () => 'dismiss' })).toEqual({ ok: false, key: null })
        expect(container()).toBeUndefined()
        expect(await turnCasualMemoryOn(null, { request: async () => 'no-host' })).toEqual({ ok: false, key: 'refusal.failed' })
        expect(container()).toBeUndefined()
    })

    test('a second press while the flow runs is ignored and does not block an assistant flow', async () => {
        const open = gate<LegacyAnswer>()
        const first = turnCasualMemoryOn(null, { request: open.seam })
        expect(await turnCasualMemoryOn(null, { request: async () => 'include' })).toEqual({ ok: false, key: null })
        expect(memoryBusy(A)).toBe(false)
        open.release('include')
        expect(await first).toEqual({ ok: true })
        expect(await turnCasualMemoryOn(null, { request: async () => 'include' })).toEqual({ ok: true })
    })

    test('an unreadable switch is refused with casualNewer and no question', async () => {
        seed({ v: 1, casualChats: { v: 2, on: true, at: 1 } })
        const asked = counted<LegacyAnswer>('include')

        expect(await turnCasualMemoryOn(null, { request: asked.seam })).toEqual({ ok: false, key: 'casualNewer' })
        expect(asked.calls()).toBe(0)
        expect(turnCasualMemoryOff()).toEqual({ ok: false, key: 'casualNewer' })
    })

    test('Off never asks, keeps the answer, and a thrown request clears the busy flag', async () => {
        seed({ v: 1, legacyChats: { v: 1, choice: 'include', at: 1 }, casualChats: { v: 1, on: true, at: 1 } })

        expect(turnCasualMemoryOff()).toEqual({ ok: true })
        expect(container()).toMatchObject({ legacyChats: { choice: 'include' }, casualChats: { on: false } })
        seed(undefined)
        expect(await turnCasualMemoryOn(null, { request: async () => { throw new Error('boom') } })).toEqual({ ok: false, key: 'refusal.failed' })
        expect(await turnCasualMemoryOn(null, { request: async () => 'include' })).toEqual({ ok: true })
    })
})

describe('turnMemoryOff', () => {
    test('never asks and keeps the answer and the notes', async () => {
        await seamOn(A, counted<LegacyAnswer>('include').seam)
        createNote(A, 'kept')
        const question = counted<LegacyAnswer>('include')
        expect(turnMemoryOff(A)).toEqual({ ok: true })
        expect(memoryOf(A)).toBe(false)
        expect(question.calls()).toBe(0)
        expect(container()).toMatchObject({ legacyChats: { choice: 'include' }, notes: [{ text: 'kept' }] })
        expect(pendingRequest()).toBeNull()
    })

    test('works over an inert container and refuses a deleting or missing assistant', () => {
        setAssistantMemory(A, true)
        seed({ v: 2 })
        expect(turnMemoryOff(A)).toEqual({ ok: true })
        expect(memoryOf(A)).toBe(false)
        markAssistantDeleting(A)
        expect(turnMemoryOff(A)).toEqual({ ok: false, key: 'refusal.deleting' })
        expect(turnMemoryOff('nobody')).toEqual({ ok: false, key: 'refusal.assistantGone' })
    })
})

describe('deleteNote', () => {
    function noteId(): string {
        return (createNote(A, 'victim') as { id: string }).id
    }

    test('removes the note only on confirm', async () => {
        const id = noteId()
        expect(await seamDelete(A, id, async () => 'cancel')).toEqual({ ok: false, key: null })
        expect(container()?.notes).toHaveLength(1)
        expect(await seamDelete(A, id, async () => 'confirm')).toEqual({ ok: true })
        expect(container()?.notes).toEqual([])
    })

    test('no-host shows refusal.failed and removes nothing', async () => {
        const id = noteId()
        expect(await deleteNote(A, id, DEF)).toEqual({ ok: false, key: 'refusal.failed' })
        expect(container()?.notes).toHaveLength(1)
    })

    test('a throwing request gives refusal.failed and removes nothing', async () => {
        const id = noteId()
        expect(await seamDelete(A, id, async () => { throw new Error('boom') })).toEqual({ ok: false, key: 'refusal.failed' })
        expect(container()?.notes).toHaveLength(1)
        expect(errors).toHaveBeenCalled()
    })

    test('a truthy non-confirm answer removes nothing (strict equality)', async () => {
        const id = noteId()
        for (const garbage of [true, 'yes', 1] as unknown[]) {
            expect((await seamDelete(A, id, async () => garbage as ConfirmAnswer)).ok).toBe(false)
        }
        expect(container()?.notes).toHaveLength(1)
    })

    test('a missing note, a newer note and a deleting assistant give their keys', async () => {
        seed({ v: 1, notes: [{ v: 2, id: 'future', assistantId: A }] })
        expect(await seamDelete(A, 'future', async () => 'confirm')).toEqual({ ok: false, key: 'refusal.noteNewer' })
        expect(await seamDelete(A, 'gone', async () => 'confirm')).toEqual({ ok: false, key: 'refusal.noteGone' })
        markAssistantDeleting(A)
        expect(await seamDelete(A, 'future', async () => 'confirm')).toEqual({ ok: false, key: 'refusal.deleting' })
    })
})

describe('deleteAllNotes', () => {
    function mixed(): void {
        seed({
            v: 1,
            notes: [rawNote('a1', A), { v: 2, id: 'newer', assistantId: A }, rawNote('b1', B), rawNote('a2', A)],
            legacyChats: { v: 1, choice: 'include', at: 1 },
            future: 1,
        })
        suppressSource(A, { conversationId: 'c', rawHash: 'h' })
    }

    test('removes the readable notes of this assistant only; unreadable entries, suppressions, other assistants and the answer stay', async () => {
        mixed()
        expect(await seamDeleteAll(A, async () => 'confirm')).toEqual({ ok: true })
        const after = container() as { notes: Array<{ id: string }>, suppressed: unknown[], legacyChats: unknown, future: number }
        expect(after.notes.map((note) => note.id)).toEqual(['newer', 'b1'])
        expect(after.suppressed).toHaveLength(1)
        expect(after.legacyChats).toEqual({ v: 1, choice: 'include', at: 1 })
        expect(after.future).toBe(1)
    })

    test('cancel and no-host change nothing', async () => {
        mixed()
        const before = snapshot()
        expect(await seamDeleteAll(A, async () => 'cancel')).toEqual({ ok: false, key: null })
        expect(await deleteAllNotes(A, DEF)).toEqual({ ok: false, key: 'refusal.failed' })
        expect(await seamDeleteAll(A, async () => true as unknown as ConfirmAnswer)).toEqual({ ok: false, key: null })
        expect(snapshot()).toBe(before)
    })

    test('an inert container is refused with newerContainer', async () => {
        seed({ v: 2 })
        expect(await seamDeleteAll(A, async () => 'confirm')).toEqual({ ok: false, key: 'newerContainer' })
    })

    test('a throwing request gives refusal.failed and changes nothing', async () => {
        mixed()
        const before = snapshot()
        expect(await seamDeleteAll(A, async () => { throw new Error('boom') })).toEqual({ ok: false, key: 'refusal.failed' })
        expect(snapshot()).toBe(before)
    })

    test('through the real registry: the host confirms, and the dialog carries the definition', async () => {
        mixed()
        const host = {}
        registerHost(host)
        const running = deleteAllNotes(A, DEF)
        expect(pendingRequest()).toMatchObject({ kind: 'confirm', def: DEF })
        answerRequest(host, 'confirm')
        expect(await running).toEqual({ ok: true })
    })
})

describe('changeAnswer', () => {
    test('an absent container or answer, an unreadable answer and an inert container are refused before any dialog', async () => {
        const ask = counted<IncludeAnswer>('include')
        expect(await seamChange('include', ask.seam)).toEqual({ ok: false, key: 'legacyNotAsked' })
        seed({ v: 1 })
        expect(await seamChange('include', ask.seam)).toEqual({ ok: false, key: 'legacyNotAsked' })
        seed({ v: 1, legacyChats: { v: 2, choice: 'exclude' } })
        expect(await seamChange('include', ask.seam)).toEqual({ ok: false, key: 'newerLegacyChoice' })
        seed({ v: 2 })
        expect(await seamChange('include', ask.seam)).toEqual({ ok: false, key: 'newerContainer' })
        expect(ask.calls()).toBe(0)
    })

    test('the answer already stored does nothing: no dialog, no write', async () => {
        const stored = { v: 1, legacyChats: { v: 1, choice: 'include', at: 1 } }
        seed(stored)
        const ask = counted<IncludeAnswer>('include')
        expect(await seamChange('include', ask.seam)).toEqual({ ok: true })
        expect(ask.calls()).toBe(0)
        expect(container()).toBe(stored)
        seed({ v: 1, legacyChats: { v: 1, choice: 'exclude', at: 1 } })
        expect(await seamChange('exclude', ask.seam)).toEqual({ ok: true })
        expect(ask.calls()).toBe(0)
    })

    test('Left out writes at once without asking', async () => {
        seed({ v: 1, legacyChats: { v: 1, choice: 'include', at: 1 } })
        const ask = counted<IncludeAnswer>('include')
        expect(await seamChange('exclude', ask.seam)).toEqual({ ok: true })
        expect(ask.calls()).toBe(0)
        expect(container()).toMatchObject({ legacyChats: { choice: 'exclude' } })
    })

    test('Included asks first and writes only on include; the stored answer is unchanged while it is open', async () => {
        seed({ v: 1, legacyChats: { v: 1, choice: 'exclude', at: 1 } })
        const question = gate<IncludeAnswer>()
        const running = seamChange('include', question.seam)
        expect(question.calls()).toBe(1)
        expect(container()).toMatchObject({ legacyChats: { choice: 'exclude' } })
        question.release('include')
        expect(await running).toEqual({ ok: true })
        expect(container()).toMatchObject({ legacyChats: { choice: 'include' } })
    })

    test('cancel, no-host and a truthy non-include answer leave the stored answer', async () => {
        seed({ v: 1, legacyChats: { v: 1, choice: 'exclude', at: 1 } })
        expect(await seamChange('include', async () => 'cancel')).toEqual({ ok: false, key: null })
        expect(await changeAnswer('include')).toEqual({ ok: false, key: 'refusal.failed' })
        for (const garbage of [true, 'yes', 'confirm'] as unknown[]) {
            expect((await seamChange('include', async () => garbage as IncludeAnswer)).ok).toBe(false)
        }
        expect(container()).toMatchObject({ legacyChats: { choice: 'exclude' } })
    })

    test('a throwing request gives refusal.failed and leaves the stored answer', async () => {
        seed({ v: 1, legacyChats: { v: 1, choice: 'exclude', at: 1 } })
        expect(await seamChange('include', async () => { throw new Error('boom') })).toEqual({ ok: false, key: 'refusal.failed' })
        expect(container()).toMatchObject({ legacyChats: { choice: 'exclude' } })
        expect(errors).toHaveBeenCalled()
    })

    test('the container turning inert while the dialog is open writes nothing', async () => {
        seed({ v: 1, legacyChats: { v: 1, choice: 'exclude', at: 1 } })
        const question = gate<IncludeAnswer>()
        const running = seamChange('include', question.seam)
        seed({ v: 2 })
        question.release('include')
        expect(await running).toEqual({ ok: false, key: 'newerContainer' })
        expect(container()).toEqual({ v: 2 })
    })
})

describe('setRecall and resetRecall', () => {
    test('a digit string in 1..32 is written, leading zeros included', () => {
        expect(setRecall('20')).toEqual({ ok: true })
        expect(container()).toEqual({ v: 1, recallCount: 20 })
        expect(setRecall('032')).toEqual({ ok: true })
        expect(container()?.recallCount).toBe(32)
        expect(setRecall('1')).toEqual({ ok: true })
        expect(container()?.recallCount).toBe(1)
    })

    test('every other input is recallInvalid with the range and writes nothing', () => {
        seed({ v: 1, recallCount: 20 })
        const before = snapshot()
        for (const bad of ['', ' ', 'abc', '2.5', '0', '33', '-3', '+5', '1e1', ' 5', '5 ', '9'.repeat(400), '٣']) {
            expect(setRecall(bad), JSON.stringify(bad)).toEqual({ ok: false, key: 'recallInvalid', params: { min: 1, max: 32 } })
        }
        expect(snapshot()).toBe(before)
    })

    test('the byte cap gives refusal.fullSize, an unreadable value recallNewer, an inert container newerContainer', () => {
        const full: Record<string, unknown> = { v: 1, pad: '' }
        full.pad = 'x'.repeat(MAX_CONTAINER_BYTES - containerBytes(full) - 5)
        seed(full)
        expect(setRecall('16')).toEqual({ ok: false, key: 'refusal.fullSize', params: { kb: MAX_CONTAINER_BYTES / 1024 } })
        seed({ v: 1, recallCount: 40 })
        expect(setRecall('16')).toEqual({ ok: false, key: 'recallNewer', params: { def: 8 } })
        expect(resetRecall()).toEqual({ ok: false, key: 'recallNewer', params: { def: 8 } })
        expect(container()?.recallCount).toBe(40)
        seed({ v: 2 })
        expect(setRecall('16')).toEqual({ ok: false, key: 'newerContainer' })
    })

    test('resetRecall is the only way to remove the key', () => {
        seed({ v: 1, recallCount: 20, keep: 1 })
        expect(resetRecall()).toEqual({ ok: true })
        expect(container()).toEqual({ v: 1, keep: 1 })
        expect(resetRecall()).toEqual({ ok: true })
    })
})

describe('setSize and resetSize', () => {
    test('any whole number from the minimum up is stored, other input is refused, and the reset removes only its key', () => {
        seed({ v: 1, keep: 1 })
        expect(setSize('recallBlockTokens', '1000000')).toEqual({ ok: true })
        expect(setSize('recallItemTokens', '16')).toEqual({ ok: true })
        expect(container()).toEqual({ v: 1, keep: 1, recallBlockTokens: 1_000_000, recallItemTokens: 16 })
        for (const bad of ['199', '', '-5', '300.5', 'x', '99999999999999999999']) {
            expect(setSize('recallBlockTokens', bad), bad).toEqual({ ok: false, key: 'recallTooSmall', params: { min: 200 } })
        }
        expect(resetSize('recallBlockTokens')).toEqual({ ok: true })
        expect(container()).toEqual({ v: 1, keep: 1, recallItemTokens: 16 })
    })

    test('a stored value this build cannot read is kept, and an inert container is refused', () => {
        seed({ v: 1, recallItemTokens: 'auto' })
        expect(setSize('recallItemTokens', '500')).toEqual({ ok: false, key: 'recallNewer', params: { def: 384 } })
        expect(resetSize('recallItemTokens')).toEqual({ ok: false, key: 'recallNewer', params: { def: 384 } })
        expect(container()).toEqual({ v: 1, recallItemTokens: 'auto' })
        seed({ v: 2 })
        expect(setSize('recallItemTokens', '500')).toEqual({ ok: false, key: 'newerContainer' })
    })
})

describe('recall flag gate (GUARD)', () => {
    test("recall follows the flag of the reader's assistant: a compatibility guard of memoryRecall, migrated to the reader signature", () => {
        setAssistantMemory(A, true)
        const noteA = createNote(A, 'note of A') as { id: string }
        const noteB = createNote(B, 'note of B') as { id: string }
        const itemOf = (id: string, text: string) => ({ kind: 'note' as const, noteId: id, rawHash: rawHash(text), text })
        const itemA = itemOf(noteA.id, 'note of A')
        const itemB = itemOf(noteB.id, 'note of B')
        const scopeA = { owner: { kind: 'assistant' as const, assistantId: A }, place: { kind: 'none' as const } }
        const scopeB = { owner: { kind: 'assistant' as const, assistantId: B }, place: { kind: 'none' as const } }
        expect(revalidate(scopeA, 'c', [itemA])).toEqual([itemA])
        expect(revalidate(scopeB, 'c', [itemB])).toEqual([])
        setAssistantMemory(B, true)
        setAssistantMemory(A, false)
        expect(revalidate(scopeB, 'c', [itemB])).toEqual([itemB])
        expect(revalidate(scopeA, 'c', [itemA])).toEqual([])
    })
})

describe('forgetRecalled', () => {
    const turn = { k: 'turn' as const, c: 'chat-1', t: 'turn-1', h: 'hash-1' }
    const fullList = (extra: (index: number) => Record<string, unknown>) => Array.from({ length: MAX_SUPPRESSIONS }, (_, index) => ({ v: 1, conversationId: `other-${index}`, rawHash: 'h', at: 1, ...extra(index) }))

    test('T42: a turn of an assistant owner is suppressed for that assistant, with the turn id, and nothing else is written', () => {
        expect(forgetRecalled({ kind: 'assistant', assistantId: A }, turn)).toEqual({ ok: true })

        expect(container()).toMatchObject({ suppressed: [{ v: 1, assistantId: A, conversationId: 'chat-1', rawHash: 'hash-1', turnId: 'turn-1' }] })
        expect(container()?.chatLeftOut).toBeUndefined()
    })

    test('T42: a turn of the casual owner is left out of every memory, never suppressed for an assistant', () => {
        expect(forgetRecalled({ kind: 'casual' }, turn)).toEqual({ ok: true })

        expect(container()).toMatchObject({ chatLeftOut: [{ v: 1, conversationId: 'chat-1', rawHash: 'hash-1', turnId: 'turn-1' }] })
        expect(container()?.suppressed).toBeUndefined()
    })

    test('T42: a note of an assistant is disabled, and revalidate then drops it', () => {
        setAssistantMemory(A, true)
        const made = createNote(A, 'note of A') as { id: string }
        const scope = { owner: { kind: 'assistant' as const, assistantId: A }, place: { kind: 'none' as const } }
        const item = { kind: 'note' as const, noteId: made.id, rawHash: rawHash('note of A'), text: 'note of A' }
        expect(revalidate(scope, 'c', [item])).toEqual([item])

        expect(forgetRecalled({ kind: 'assistant', assistantId: A }, { k: 'note', id: made.id, h: item.rawHash })).toEqual({ ok: true })

        expect((container()?.notes as Array<Record<string, unknown>>)[0].disabled).toBe(true)
        expect(revalidate(scope, 'c', [item])).toEqual([])
    })

    test('T42: a note under the casual owner is refused as a failure and writes nothing', () => {
        const before = snapshot()

        expect(forgetRecalled({ kind: 'casual' }, { k: 'note', id: 'n1', h: 'h' })).toEqual({ ok: false, key: 'refusal.failed' })

        expect(snapshot()).toBe(before)
    })

    test('T42: a full suppression list refuses with refusal.fullLeftOut and the cap, and a full left-out list does too', () => {
        seed({ v: 1, suppressed: fullList(() => ({ assistantId: A })) })
        expect(forgetRecalled({ kind: 'assistant', assistantId: A }, turn)).toEqual({ ok: false, key: 'refusal.fullLeftOut', params: { max: MAX_SUPPRESSIONS } })

        seed({ v: 1, chatLeftOut: fullList(() => ({})) })
        expect(forgetRecalled({ kind: 'casual' }, turn)).toEqual({ ok: false, key: 'refusal.fullLeftOut', params: { max: MAX_SUPPRESSIONS } })
    })

    test('T42: a refusal by the container byte size with few entries is refusal.fullSize, for both owners', () => {
        const full: Record<string, unknown> = { v: 1 }
        full.pad = 'x'.repeat(MAX_CONTAINER_BYTES - containerBytes(full) - 5)
        seed(full)
        expect(forgetRecalled({ kind: 'assistant', assistantId: A }, turn)).toEqual({ ok: false, key: 'refusal.fullSize', params: { kb: MAX_CONTAINER_BYTES / 1024 } })
        expect(forgetRecalled({ kind: 'casual' }, turn)).toEqual({ ok: false, key: 'refusal.fullSize', params: { kb: MAX_CONTAINER_BYTES / 1024 } })
    })


    test('T42: a suppression list filled by other assistants still counts toward the cap of this one', () => {
        seed({ v: 1, suppressed: fullList((index) => ({ assistantId: `other-assistant-${index % 3}` })) })
        expect(forgetRecalled({ kind: 'assistant', assistantId: A }, turn)).toEqual({ ok: false, key: 'refusal.fullLeftOut', params: { max: MAX_SUPPRESSIONS } })
    })


    test('T42: a repeat of a forgotten item changes nothing and answers ok', () => {
        expect(forgetRecalled({ kind: 'assistant', assistantId: A }, turn)).toEqual({ ok: true })
        const before = snapshot()

        expect(forgetRecalled({ kind: 'assistant', assistantId: A }, turn)).toEqual({ ok: true })

        expect(snapshot()).toBe(before)
    })

    test('T42: an assistant that is gone, and a newer container, refuse with their own notices', () => {
        expect(forgetRecalled({ kind: 'assistant', assistantId: 'nobody' }, turn)).toEqual({ ok: false, key: 'refusal.assistantGone' })
        expect(forgetRecalled({ kind: 'assistant', assistantId: 'nobody' }, { k: 'note', id: 'n1', h: 'h' })).toEqual({ ok: false, key: 'refusal.assistantGone' })
        seed({ v: 2 })
        expect(forgetRecalled({ kind: 'assistant', assistantId: A }, turn)).toEqual({ ok: false, key: 'newerContainer' })
        expect(forgetRecalled({ kind: 'casual' }, turn)).toEqual({ ok: false, key: 'newerContainer' })
    })
})
