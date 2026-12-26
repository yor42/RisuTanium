// @vitest-environment jsdom
// The onboarding questions and options that Studio History lists as removed, derived from the steps the real service
// writes, and the restore of one. An option must never reach a question other than the one it was removed from, except
// as accepted in MC-16600.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { buildAddOption, buildOnboardingText, buildOptionText, buildQuestionText, buildRemoveOption, buildRemoveQuestion } from '../../edit/onboardingOps'
import { parseOwnerRecord, type OwnerRecord, type Step } from '../historyModel'
import { createOwnerHistoryService, type OwnerHistoryService } from '../ownerHistory.svelte'
import { characterOwnerKey, SAVE_MAX_WAIT_MS } from '../ownerPhase'
import { removedOnboardingOf } from '../removedOnboarding'
import { createFakeClock, type FakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from './studioStoreDoubles'
import { clone, liveCharacter, makeCharacter, putCharacter, rows, textEdit } from './objService.test-helpers'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => h.marks }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: { characters: [], modules: [] } },
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        clearCharEmotionCache: () => {},
    }
})

const A = characterOwnerKey('A')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }

beforeEach(() => {
    h.marks = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    selIdState.selId = 0
    studioScreen.chaId = 'A'
})

afterEach(() => {
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
})

type Q = Record<string, unknown>

const o = (label: string) => ({ label, value: '' })
const q = (id: string | undefined, title: string, ...options: string[]): Q => ({ ...(id === undefined ? {} : { id }), title, description: '', type: 'single', varName: '', required: false, options: options.map(o) })

let clock: FakeClock
let service: OwnerHistoryService
let visitId = 'v1'
let shared = new Map<string, string>()
let session = 0

const questions = (): Q[] => (liveCharacter() as unknown as { onboarding: { questions: Q[] } }).onboarding.questions
const titles = () => questions().map((row) => row.title)
const opts = (i: number) => (questions()[i].options as Q[]).map((option) => option.label)
const ref = (index: number) => ({ index, id: questions()[index].id })
const steps = () => service.view(A).done
const lastId = () => steps().at(-1)!.id

function start(): OwnerHistoryService {
    return createOwnerHistoryService({
        store: createMemoryStudioStore({ shared }),
        claim: createClaimDouble(),
        clock,
        pageSession: `p${++session}`,
        getVisitId: () => visitId,
        registerLeaveFlush: () => () => {},
    })
}

async function open(...rows: Q[]): Promise<void> {
    putCharacter({ ...makeCharacter(), onboarding: { enabled: true, mode: 'form', title: '', questions: rows } })
    clock = createFakeClock()
    visitId = 'v1'
    shared = new Map()
    service = start()
    await service.whenReady(A)
}

function act(action: () => { ok: boolean }): void {
    clock.tick(3000)
    expect(action()).toMatchObject({ ok: true })
}

const edit = (build: Parameters<OwnerHistoryService['objEdit']>[1]) => act(() => service.objEdit(A, build))
const undo = () => act(() => service.undo(A))
const revertTo = (id: string) => act(() => service.revertTo(A, id))
const line = () => act(() => service.restore(A, new Set(), { lines: ['onboarding'] }))
const restore = (id: string) => act(() => service.restoreDeleted(A, id))

const derive = (done: readonly Step[]) => removedOnboardingOf(done, () => questions()).map((item) => `${item.kind} ${item.id}`)
const listed = () => derive(steps())

// A refused restore writes no value, records no step and marks nothing.
function refused(id: string): void {
    const count = steps().length
    const was = JSON.stringify(questions())
    const marks = h.marks
    expect(service.restoreDeleted(A, id)).toMatchObject({ ok: false, reason: 'precondition' })
    expect(steps()).toHaveLength(count)
    expect(JSON.stringify(questions())).toBe(was)
    expect(h.marks).toBe(marks)
}

describe.each([undefined, 'x'] as const)('questions whose id is %s', (id) => {
    test('S1 their options are never listed, also after the twin was removed', async () => {
        await open(q(id, 'P', 'r', 'g'), q(id, 'Q', 'c'))
        edit(buildRemoveOption({ index: 0, id }, 1))
        expect(listed()).toEqual([])
        refused(lastId())
        edit(buildRemoveQuestion({ index: 1, id }))
        expect(listed()).toEqual([`question ${lastId()}`])
        const removal = lastId()
        edit(buildRemoveOption({ index: 0, id }, 0))
        expect(listed()).toEqual([`question ${removal}`])
        refused(lastId())
        undo()
        expect(opts(0)).toEqual(['r'])
    })

    test('G1 two questions alike and one edited: the option is not listed after a restore line', async () => {
        await open(q(id, 'X', 'r', 'g'), q(id, 'X', 'r'))
        edit(buildQuestionText({ index: 1, id }, 'title', 'Z'))
        edit(buildRemoveOption({ index: 0, id }, 1))
        const removal = lastId()
        line()
        expect(listed()).toEqual([])
        refused(removal)
    })

    test('G2 a restore line in a later visit after the two were renamed into each other: not listed', async () => {
        await open(q(id, 'A', 'r', 'g'), q(id, 'B', 'r'))
        edit(buildRemoveOption({ index: 0, id }, 1))
        const removal = lastId()
        visitId = 'v2'
        edit(buildQuestionText({ index: 1, id }, 'title', 'W'))
        edit(buildQuestionText({ index: 0, id }, 'title', 'B'))
        line()
        expect(titles()).toEqual(['A', 'B'])
        expect(listed()).toEqual([])
        refused(removal)
    })

    test('G4 titles exchanged outside Studio: not listed', async () => {
        await open(q(id, 'A', 'r', 'g'), q(id, 'B', 'r'))
        edit(buildRemoveOption({ index: 0, id }, 1))
        const removal = lastId()
        questions()[0].title = 'C'
        questions()[1].title = 'A'
        expect(listed()).toEqual([])
        refused(removal)
    })

    test('G5 a restore line that exchanges the contents of two questions: not listed', async () => {
        await open(q(id, 'A', 'r'), q(id, 'B', 'r'))
        edit(buildAddOption({ index: 0, id }))
        edit(buildRemoveOption({ index: 0, id }, 1))
        const removal = lastId()
        visitId = 'v2'
        edit(buildQuestionText({ index: 0, id }, 'title', 'T'))
        edit(buildQuestionText({ index: 1, id }, 'title', 'A'))
        edit(buildQuestionText({ index: 0, id }, 'title', 'B'))
        line()
        expect(titles()).toEqual(['A', 'B'])
        expect(listed()).toEqual([])
        refused(removal)
    })
})

describe('the walk over later steps', () => {
    test('I1 the other holder of an id never receives an option, also once every list with both left history', async () => {
        await open(q('x', 'P', '1'), q('x', 'Q', 'r', 'g'))
        edit(buildRemoveQuestion({ index: 1, id: 'x' }))
        visitId = 'v2'
        edit(buildRemoveQuestion({ index: 0, id: 'x' }))
        // The newer removal is P's and the older Q's: the older one is restored.
        restore(steps()[0].id)
        expect(titles()).toEqual(['Q'])
        edit(buildRemoveOption({ index: 0, id: 'x' }, 1))
        const removal = lastId()
        // `done` without its oldest steps, as the cap leaves it, so no saved list holds both.
        expect(derive(steps().slice(1))).toContain(`option ${removal}`)
        line()
        expect(titles()).toEqual(['P'])
        expect(derive(steps().slice(1))).not.toContain(`option ${removal}`)
        expect(derive(steps().slice(3))).not.toContain(`option ${removal}`)
        undo()
        edit(buildRemoveQuestion({ index: 0, id: 'x' }))
        const q2 = lastId()
        restore(steps()[1].id)
        expect(titles()).toEqual(['P'])
        expect(derive(steps().slice(1))).not.toContain(`option ${removal}`)
        expect(derive(steps().slice(3))).not.toContain(`option ${removal}`)
        expect(q2).not.toBe(removal)
    })

    test('H1 history drops its oldest steps: the removal leaves first and its restore after it', async () => {
        await open(q('q1', 'One', 'r', 'g', 'b'))
        edit(buildRemoveOption(ref(0), 0))
        const first = lastId()
        edit(buildRemoveOption(ref(0), 0))
        const second = lastId()
        restore(first)
        expect(opts(0)).toEqual(['r', 'b'])
        for (let i = 0; i < 97; i++) edit(buildQuestionText(ref(0), 'title', `t${i}`))
        expect(steps()).toHaveLength(100)
        expect(steps()[0].id).toBe(first)
        expect(listed()).toEqual([`option ${second}`])
        edit(buildQuestionText(ref(0), 'title', 'u'))
        expect(steps()[0].id).toBe(second)
        expect(listed()).toEqual([`option ${second}`])
        expect(service.restoreDeleted(A, first)).toMatchObject({ ok: false, reason: 'unknown' })
        edit(buildQuestionText(ref(0), 'title', 'v'))
        expect(steps()[0].label.kind).toBe('restoreDeleted')
        expect(listed()).toEqual([])
    })

    test('N1 a restore line that starts and ends on the same question list leaves the option listed', async () => {
        await open(q('i1', 'A', 'r', 'g'))
        edit(buildRemoveOption(ref(0), 1))
        const removal = lastId()
        edit(buildQuestionText(ref(0), 'title', 'B'))
        edit(buildQuestionText(ref(0), 'title', 'C'))
        visitId = 'v2'
        revertTo(removal)
        undo()
        act(() => service.editField(A, 'desc', 'd!'))
        expect(listed()).toEqual([`option ${removal}`])
        line()
        expect(titles()).toEqual(['C'])
        expect(opts(0)).toEqual(['r'])
        expect(listed()).toEqual([`option ${removal}`])
        restore(removal)
        expect(opts(0)).toEqual(['r', 'g'])
    })

    test('N4 a restore point without the onboarding line leaves the removed option listed', async () => {
        await open(q('i1', 'A', 'r', 'g'))
        edit(buildRemoveOption(ref(0), 1))
        const removal = lastId()
        visitId = 'v2'
        act(() => service.editField(A, 'desc', 'd!'))
        edit(buildQuestionText(ref(0), 'title', 'B'))
        undo()
        act(() => service.restore(A, new Set(), {}))
        expect(steps().at(-1)!.label.kind).toBe('restorePoint')
        expect(opts(0)).toEqual(['r'])
        expect(listed()).toEqual([`option ${removal}`])
    })
})

// A revert is judged by the state it went back to, also when its step holds no change of the question list.
describe('a revert whose question list nets out', () => {
    async function removeAndType(): Promise<{ zero: string; removal: string }> {
        await open(q('q1', 'One', 'r', 'g'))
        edit(buildOnboardingText('title', 'before'))
        const zero = lastId()
        edit(buildRemoveOption(ref(0), 1))
        const removal = lastId()
        edit(buildAddOption(ref(0)))
        edit(buildOptionText(ref(0), 1, 'label', 'g'))
        edit(buildOnboardingText('title', 'after'))
        expect(listed()).toEqual([`option ${removal}`])
        return { zero, removal }
    }

    test('A10 the option typed again is not listed after a revert past both that changes the title', async () => {
        const { zero } = await removeAndType()
        revertTo(zero)
        expect(opts(0)).toEqual(['r', 'g'])
        expect(listed()).toEqual([])
        expect(derive(steps().slice(1))).toEqual([])
    })

    test('a revert that stays after the removal leaves the option listed', async () => {
        await open(q('q1', 'One', 'r', 'g'))
        edit(buildRemoveOption(ref(0), 1))
        const removal = lastId()
        edit(buildOnboardingText('title', 'after'))
        revertTo(removal)
        expect(listed()).toEqual([`option ${removal}`])
    })

    test('a revert older than the removal leaves it listed when its target has left history', async () => {
        await open(q('q1', 'One', 'r', 'g'))
        edit(buildOnboardingText('title', 'before'))
        const zero = lastId()
        edit(buildOnboardingText('title', 'after'))
        revertTo(zero)
        edit(buildRemoveOption(ref(0), 1))
        expect(derive(steps().slice(1))).toEqual([`option ${lastId()}`])
    })

    test('a restore line of another list leaves the option listed', async () => {
        await open(q('q1', 'One', 'r', 'g'))
        liveCharacter().globalLore = rows(1)
        edit(buildRemoveOption(ref(0), 1))
        const removal = lastId()
        visitId = 'v2'
        edit(textEdit(0, 'comment', 'x'))
        act(() => service.restore(A, new Set(), { lines: ['lore'] }))
        expect(steps().at(-1)!.label.kind).toBe('restorePoint')
        expect(listed()).toEqual([`option ${removal}`])
    })
})

// After a restore brings a question back, its options are out or in as they were when that question was removed.
describe('a question that was removed more than once', () => {
    const base = () => open(q('q1', 'Q', 'r', 'g'), q('q2', 'Other', 'z'))
    const removeQ = () => { edit(buildRemoveQuestion(ref(titles().indexOf('Q')))); return lastId() }
    const removeG = () => { edit(buildRemoveOption(ref(titles().indexOf('Q')), 1)); return lastId() }
    const qOpts = () => opts(titles().indexOf('Q'))

    test('K1 an option in the question at the restored removal is not listed after a revert past it', async () => {
        await base()
        const g = removeG()
        const first = removeQ()
        restore(first)
        restore(g)
        const second = removeQ()
        revertTo(first)
        expect(listed()).toEqual([`question ${second}`])
        restore(second)
        expect(qOpts()).toEqual(['r', 'g'])
        expect(listed()).toEqual([])
        refused(g)
        undo()
        expect(listed()).toEqual([`question ${second}`])
        act(() => service.redo(A))
        expect(listed()).toEqual([])
        refused(g)
    })

    test('K2 the same through a restore line', async () => {
        await base()
        const g = removeG()
        const first = removeQ()
        visitId = 'v2'
        restore(first)
        restore(g)
        edit(buildQuestionText(ref(titles().indexOf('Other')), 'title', 'Else'))
        const second = removeQ()
        line()
        expect(titles()).toEqual(['Other'])
        restore(second)
        expect(qOpts()).toEqual(['r', 'g'])
        expect(listed()).toEqual([])
        refused(g)
    })

    test('K3 brought back by a revert to before the option removal, removed again, then reverted', async () => {
        await base()
        edit(buildQuestionText(ref(1), 'title', 'Else'))
        const zero = lastId()
        const g = removeG()
        const first = removeQ()
        revertTo(zero)
        const second = removeQ()
        revertTo(first)
        restore(second)
        expect(qOpts()).toEqual(['r', 'g'])
        expect(listed()).toEqual([])
        refused(g)
    })

    test('K4 out at the restored removal and in the state reverted to: the option is listed', async () => {
        await base()
        const g = removeG()
        restore(g)
        const first = removeQ()
        revertTo(g)
        expect(qOpts()).toEqual(['r'])
        const second = removeQ()
        revertTo(first)
        restore(second)
        expect(qOpts()).toEqual(['r'])
        expect(listed()).toEqual([`option ${g}`])
        restore(g)
        expect(qOpts()).toEqual(['r', 'g'])
        expect(listed()).toEqual([])
    })

    test('K5 the state reverted to is older than the option removal', async () => {
        await base()
        const first = removeQ()
        restore(first)
        const g = removeG()
        const second = removeQ()
        revertTo(first)
        restore(second)
        expect(qOpts()).toEqual(['r'])
        expect(listed()).toEqual([`option ${g}`])
        restore(g)
        expect(qOpts()).toEqual(['r', 'g'])
    })

    test('K6 the restored question was removed before the option, also when that removal left history', async () => {
        await base()
        const first = removeQ()
        restore(first)
        const g = removeG()
        revertTo(first)
        expect(listed()).toEqual([`question ${first}`])
        restore(first)
        expect(qOpts()).toEqual(['r', 'g'])
        expect(listed()).toEqual([])
        refused(g)
        for (let k = 1; k < 3; k++) expect(derive(steps().slice(k))).toEqual([])
    })

    test('K7 repeated removals and restores of the question alone change nothing', async () => {
        await base()
        const g = removeG()
        for (let i = 0; i < 3; i++) {
            const id = removeQ()
            expect(listed()).toEqual([`question ${id}`])
            restore(id)
            expect(listed()).toEqual([`option ${g}`])
        }
        restore(g)
        for (let i = 0; i < 2; i++) {
            restore(removeQ())
            expect(qOpts()).toEqual(['r', 'g'])
            expect(listed()).toEqual([])
        }
    })

    test('K8 the option removed twice: only the newer removal is listed', async () => {
        await base()
        const g = removeG()
        const first = removeQ()
        restore(first)
        restore(g)
        const again = removeG()
        const second = removeQ()
        revertTo(first)
        restore(second)
        expect(qOpts()).toEqual(['r'])
        expect(listed()).toEqual([`option ${again}`])
        refused(g)
        restore(again)
        expect(qOpts()).toEqual(['r', 'g'])
        expect(listed()).toEqual([])
    })
})

describe('restoring another question while the option\'s own question is absent', () => {
    test('H2 Studio only: the option is listed again when its question returns', async () => {
        await open(q('q1', 'Q', 'r', 'g'), q('q2', 'Other', 'z'))
        edit(buildRemoveQuestion(ref(1)))
        const other = lastId()
        edit(buildRemoveOption(ref(0), 1))
        const g = lastId()
        edit(buildRemoveQuestion(ref(0)))
        const own = lastId()
        restore(other)
        expect(listed()).toEqual([`question ${own}`])
        restore(own)
        expect(listed()).toEqual([`option ${g}`])
    })

    test('H3 its question put back outside Studio: the option is still listed', async () => {
        await open(q('q1', 'Q', 'r', 'g'), q('q2', 'Other', 'z'))
        edit(buildRemoveQuestion(ref(1)))
        const other = lastId()
        edit(buildRemoveOption(ref(0), 1))
        const g = lastId()
        const kept = clone(questions()[0])
        edit(buildRemoveQuestion(ref(0)))
        restore(other)
        questions().push(kept)
        expect(listed()).toEqual([`option ${g}`])
        restore(g)
        expect(opts(1)).toEqual(['r', 'g'])
        expect(opts(0)).toEqual(['z'])
    })
})

describe('two holders of one id, once every list with both left history', () => {
    test('I2 the other holder comes back from a newer removal: the option is not listed for it', async () => {
        await open(q('x', 'P', '1'), q('x', 'Q', 'r', 'g'))
        edit(buildRemoveQuestion({ index: 1, id: 'x' }))
        const q0 = lastId()
        edit(buildRemoveQuestion({ index: 0, id: 'x' }))
        const p0 = lastId()
        restore(q0)
        edit(buildRemoveOption({ index: 0, id: 'x' }, 1))
        const g = lastId()
        edit(buildRemoveQuestion({ index: 0, id: 'x' }))
        const q1 = lastId()
        restore(p0)
        edit(buildRemoveQuestion({ index: 0, id: 'x' }))
        const p1 = lastId()
        revertTo(q1)
        restore(p1)
        expect(titles()).toEqual(['P'])
        for (let k = 1; k < 5; k++) expect(derive(steps().slice(k)), `without the oldest ${k}`).not.toContain(`option ${g}`)
    })
})

// The parts of a saved removal step that the cases below alter.
interface SavedStep {
    label: { kind: string; field?: string; toStepId?: string }
    ops: { key: string; change: { before: { value: unknown[] }; after: { value: SavedQuestion[] } } }[]
}

interface SavedQuestion {
    title: string
    options: { label: string }[]
}

const saved = (step: Step) => clone(step) as unknown as SavedStep
const readAlone = (step: SavedStep, rows: Q[]) => removedOnboardingOf([clone(step) as unknown as Step], () => rows).length

describe('which steps are removals', () => {
    test('U1 only a step that takes out one question or one option and nothing else counts', async () => {
        await open(q('q1', 'One', 'r', 'g', 'b'), q('q2', 'Two'))
        edit(buildRemoveOption(ref(0), 1))
        const view = service.view(A)
        const record: OwnerRecord = { ownerKey: A, touchedAt: 1, done: [...view.done], undone: [...view.undone], deleted: [...view.deleted], restore: view.restore }
        const parsed = parseOwnerRecord(clone(record), A)
        expect(parsed).not.toBeNull()
        const rows = clone(questions())
        // Each case edits a copy of the step the service made; `after` is the question list it saved.
        const count = (change: (step: SavedStep, after: SavedQuestion[], before: unknown[]) => void) => {
            const step = saved(parsed!.done[0])
            change(step, step.ops[0].change.after.value, step.ops[0].change.before.value)
            return readAlone(step, rows)
        }
        expect(count(() => {})).toBe(1)
        expect(count((_step, after) => { after[0].title = 'x' })).toBe(0)
        expect(count((_step, after) => { after[1].title = 'x' })).toBe(0)
        expect(count((_step, after) => { after[0].options[1].label = 'x' })).toBe(0)
        expect(count((step) => { step.label = { kind: 'revert', toStepId: 'z' } })).toBe(0)
        expect(count((step) => { step.label.field = 'title' })).toBe(0)
        expect(count((step) => { step.ops.push(step.ops[0]) })).toBe(0)
        expect(count((step) => { step.ops[0].key = 'title' })).toBe(0)
        expect(count((_step, _after, before) => { (before[0] as { options: unknown[] }).options[1] = 'text' })).toBe(0)
    })

    test('U1 a removed question that is not an object is not listed', async () => {
        await open(q('q1', 'One'), q('q2', 'Two'))
        edit(buildRemoveQuestion(ref(1)))
        const step = saved(steps()[0])
        expect(readAlone(step, questions())).toBe(1)
        step.ops[0].change.before.value[1] = 'text'
        expect(readAlone(step, questions())).toBe(0)
    })

    test('C1 the restore records of a question and an option parse as written, survive a store round trip and undo after a reload', async () => {
        await open(q('q1', 'One', 'r', 'g'), q('q2', 'Two'))
        const original = JSON.stringify(questions())
        edit(buildRemoveOption(ref(0), 1))
        const option = lastId()
        edit(buildRemoveQuestion(ref(1)))
        const question = lastId()
        restore(question)
        restore(option)
        const view = service.view(A)
        const record: OwnerRecord = { ownerKey: A, touchedAt: 1, done: [...view.done], undone: [...view.undone], deleted: [...view.deleted], restore: view.restore }
        expect(parseOwnerRecord(clone(record), A)).toEqual(record)
        await clock.advance(SAVE_MAX_WAIT_MS)
        const written = clone(view.done)
        service = start()
        await service.whenReady(A)
        expect(steps()).toEqual(written)
        for (let i = 0; i < 4; i++) undo()
        expect(JSON.stringify(questions())).toBe(original)
    })
})
