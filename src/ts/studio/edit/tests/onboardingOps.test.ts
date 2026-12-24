/**
 * The onboarding builders over plain objects: what they emit, keys they do not know, how a question is located at write
 * time, and that a write keeps a key set on the live object after the plan was made.
 * Labels: N = new behaviour (its scratch mutant is the evidence).
 */
import { describe, expect, test, vi } from 'vitest'
import type { character } from '../../../storage/database.svelte'
import type { LiveReader } from '../../history/historyModel'
import { completeObjOps, planObjStep, type ObjEntry } from '../../history/objectListOps'
import { applyCharacterWrites } from '../studioSetters'
import {
    buildAddOption,
    buildAddQuestion,
    buildMoveQuestion,
    buildOnboardingEnable,
    buildOnboardingText,
    buildOptionText,
    buildQuestionText,
    buildRemoveOption,
    buildRemoveQuestion,
    locateQuestion,
    type OnboardingBuilder,
} from '../onboardingOps'

// The writer's module reads the app stores; a plain stand-in keeps the real ones out of this suite.
vi.mock('src/ts/stores.svelte', () => ({
    DBState: { db: { characters: [], modules: [] } },
    selIdState: { selId: 0 },
    clearCharEmotionCache: () => {},
}))

type Obj = Record<string, unknown>

const reader = (holder: { onboarding?: unknown }): LiveReader => ({
    prop: () => {
        const value = holder.onboarding
        if (value === undefined) return { had: false }
        return typeof value === 'object' && value !== null ? { had: true, value: structuredClone(value) as ObjEntry } : null
    },
}) as unknown as LiveReader

const question = (id: string, title: string): Obj => ({ id, title, type: 'single', varName: 'v', options: [{ label: 'a', value: '', extraOption: 1 }], extraQuestion: true })
const holderOf = (onboarding?: unknown): { type: string; onboarding?: Obj } => (onboarding === undefined ? { type: 'character' } : { type: 'character', onboarding: onboarding as Obj })

// Builds, completes, plans and writes onto the plain holder; returns the refusal reason or null.
function run(holder: { type: string; onboarding?: Obj }, builder: OnboardingBuilder, before?: () => void): string | null {
    const built = builder('A', reader(holder))
    if (built.ok === false) return built.reason
    const completed = completeObjOps(built.drafts, reader(holder))
    if (completed.ok === false) return completed.reason
    const plan = planObjStep(completed.ops, reader(holder), new Set(), true)
    if (plan.ok === false) return 'plan'
    before?.()
    applyCharacterWrites(holder as unknown as character, plan.writes, null)
    return null
}

const questions = (holder: { onboarding?: Obj }): Obj[] => holder.onboarding?.questions as Obj[]

describe('T15: the onboarding builders', () => {
    const start = () => holderOf({ enabled: true, extraTop: 'kept', questions: [question('q1', 'one'), question('q2', 'two')] })

    test('unknown keys at every level survive an edit', () => {
        const holder = start()
        expect(run(holder, buildOptionText({ index: 1, id: 'q2' }, 0, 'value', 'b'))).toBeNull()
        expect(holder.onboarding?.extraTop).toBe('kept')
        expect(questions(holder)[1]).toEqual({ ...question('q2', 'two'), options: [{ label: 'a', value: 'b', extraOption: 1 }] })
        expect(questions(holder)[0]).toEqual(question('q1', 'one'))
    })

    test('a moved question is found by its id', () => {
        const holder = start()
        questions(holder).reverse()
        expect(run(holder, buildQuestionText({ index: 0, id: 'q1' }, 'title', 'changed'))).toBeNull()
        expect(questions(holder).map((row) => row.title)).toEqual(['two', 'changed'])
    })

    test('a repeated id with a stale index is refused and writes nothing', () => {
        const holder = holderOf({ enabled: true, questions: [question('x', 'one'), question('y', 'two'), question('x', 'three')] })
        const before = structuredClone(holder)
        expect(run(holder, buildQuestionText({ index: 1, id: 'x' }, 'title', 'z'))).toBe('precondition')
        expect(holder).toEqual(before)
        expect(locateQuestion(questions(holder), { index: 2, id: 'x' })).toBe(2)
        expect(locateQuestion(questions(holder), { index: 5, id: 'gone' })).toBe(-1)
    })

    test('a key set on the live object after the plan survives the write', () => {
        const holder = start()
        const target = holder.onboarding
        expect(run(holder, buildOnboardingText('title', 'T'), () => { if (target) target.later = 'here' })).toBeNull()
        expect(holder.onboarding).toBe(target)
        expect(holder.onboarding?.later).toBe('here')
        expect(holder.onboarding?.title).toBe('T')
    })

    test('enabling an absent object creates it, disabling one that is absent changes nothing', () => {
        const holder = holderOf()
        expect(buildOnboardingEnable(false)('A', reader(holder))).toEqual({ ok: false, reason: 'unchanged' })
        expect(run(holder, buildOnboardingEnable(true))).toBeNull()
        expect(holder.onboarding).toMatchObject({ enabled: true, mode: 'form', questions: [] })
    })

    test('a stored non-object and a non-list questions or options value are refused', () => {
        expect(run(holderOf(null), buildOnboardingEnable(true))).toBe('precondition')
        expect(run(holderOf(), buildOnboardingText('title', 'x'))).toBe('precondition')
        expect(run(holderOf({ enabled: true, questions: 'x' }), buildAddQuestion())).toBe('precondition')
        const holder = holderOf({ enabled: true, questions: [{ id: 'q1', options: 'x' }] })
        expect(run(holder, buildAddOption({ index: 0, id: 'q1' }))).toBe('precondition')
    })

    test('the first add creates an absent list; removing and moving past an end are refused or unchanged', () => {
        const holder = holderOf({ enabled: true })
        expect(run(holder, buildAddQuestion())).toBeNull()
        expect(questions(holder)).toHaveLength(1)
        const ref = { index: 0, id: questions(holder)[0].id }
        expect(buildMoveQuestion(ref, -1)('A', reader(holder))).toEqual({ ok: false, reason: 'unchanged' })
        expect(run(holder, buildRemoveOption(ref, 3))).toBe('precondition')
        expect(run(holder, buildRemoveQuestion(ref))).toBeNull()
        expect(questions(holder)).toEqual([])
    })
})
