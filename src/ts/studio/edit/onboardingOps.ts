// The onboarding of a character as history drafts: the switch, the display settings, the four texts and the question
// list of `OnboardingEditor.svelte`. Each builder reads the live property through the reader it is handed and returns
// drafts; the service completes them with the stored before values. The shapes written are the classic ones, keys it
// does not know survive, and all of `questions` is one stored value.

import type { JsonValue } from '../../storage/blockFrame'
import { toPlainJson } from '../../storage/store2/codec/normalize'
import { createOnboarding, createOnboardingQuestion } from '../../onboarding'
import type { LiveReader } from '../history/historyModel'
import type { ObjDraft, ObjEntry, PropLabel } from '../history/objectListOps'
import type { ObjBuildResult } from '../history/ownerHistory.svelte'

export type OnboardingBuilder = (id: string, live: LiveReader) => ObjBuildResult

export type OnboardingTextKey = 'title' | 'description' | 'html' | 'floatingButtonHTML'
export type OnboardingValueKey = 'enabled' | 'mode' | 'fullCustomHTML' | 'floatingButton'
export type QuestionTextField = 'title' | 'description' | 'varName' | 'placeholder'
export type OptionSide = 'label' | 'value'

// Where a question sat when the control was rendered: its index and its stored id, which may be absent or repeated.
export interface QuestionRef {
    index: number
    id: unknown
}

type Row = Record<string, JsonValue>

const REFUSED: ObjBuildResult = { ok: false, reason: 'precondition' }
const UNCHANGED: ObjBuildResult = { ok: false, reason: 'unchanged' }

function isRow(value: unknown): value is Row {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fieldLabel(field: string): PropLabel {
    return { kind: 'prop', prop: 'onboarding', field }
}

function fieldDraft(key: string, value: JsonValue, coalesceKey: string | null): ObjBuildResult {
    const draft: ObjDraft = { op: 'propField', prop: 'onboarding', key, after: { had: true, value } }
    return { ok: true, label: fieldLabel(key), drafts: [draft], coalesceKey }
}

// The plain copy of the live onboarding object; null when there is none to write into.
function liveOnboarding(live: LiveReader): Row | null {
    const current = live.prop?.('onboarding') ?? null
    return current !== null && current.had ? current.value : null
}

export function buildOnboardingEnable(on: boolean): OnboardingBuilder {
    return (_id, live) => {
        const current = live.prop?.('onboarding') ?? null
        if (current === null) return REFUSED
        if (current.had) return fieldDraft('enabled', on, null)
        if (!on) return UNCHANGED
        const value = toPlainJson(createOnboarding()) as ObjEntry
        return {
            ok: true,
            label: { kind: 'prop', prop: 'onboarding' },
            drafts: [{ op: 'propSet', prop: 'onboarding', after: { had: true, value } }],
            coalesceKey: null,
        }
    }
}

export function buildOnboardingValue(key: OnboardingValueKey, value: string | boolean): OnboardingBuilder {
    return (_id, live) => (liveOnboarding(live) === null ? REFUSED : fieldDraft(key, value, null))
}

export function buildOnboardingText(key: OnboardingTextKey, value: string): OnboardingBuilder {
    return (_id, live) => (liveOnboarding(live) === null ? REFUSED : fieldDraft(key, value, `onboarding:${key}`))
}

// The row at the recorded index when its id matches, else the one row with that id; -1 when neither names one row.
export function locateQuestion(questions: readonly unknown[], ref: QuestionRef): number {
    const at = questions[ref.index]
    if (isRow(at) && at.id === ref.id) return ref.index
    let found = -1
    for (let i = 0; i < questions.length; i += 1) {
        const row = questions[i]
        if (isRow(row) && row.id === ref.id) {
            if (found >= 0) return -1
            found = i
        }
    }
    return found
}

// Edits the question list as one value. `change` mutates the copy and returns false to refuse or null for no change.
function editQuestions(change: (questions: JsonValue[]) => boolean | null, coalesceKey: string | null): OnboardingBuilder {
    return (_id, live) => {
        const onboarding = liveOnboarding(live)
        if (onboarding === null) return REFUSED
        const stored = onboarding.questions
        if (stored !== undefined && !Array.isArray(stored)) return REFUSED
        const questions = Array.isArray(stored) ? [...stored] : []
        const changed = change(questions)
        if (changed === null) return UNCHANGED
        return changed ? fieldDraft('questions', questions, coalesceKey) : REFUSED
    }
}

function editQuestion(ref: QuestionRef, change: (row: Row) => boolean, coalesceKey: string | null): OnboardingBuilder {
    return editQuestions((questions) => {
        const index = locateQuestion(questions, ref)
        const row = questions[index]
        if (!isRow(row)) return false
        const next = { ...row }
        if (!change(next)) return false
        questions[index] = next
        return true
    }, coalesceKey)
}

const questionKey = (ref: QuestionRef): string => `onboarding:q:${typeof ref.id === 'string' ? ref.id : `#${ref.index}`}`

export function buildQuestionText(ref: QuestionRef, field: QuestionTextField, value: string): OnboardingBuilder {
    return editQuestion(ref, (row) => {
        row[field] = value
        return true
    }, `${questionKey(ref)}:${field}`)
}

export function buildQuestionType(ref: QuestionRef, type: string): OnboardingBuilder {
    return editQuestion(ref, (row) => {
        row.type = type
        return true
    }, null)
}

export function buildQuestionRequired(ref: QuestionRef, required: boolean): OnboardingBuilder {
    return editQuestion(ref, (row) => {
        row.required = required
        return true
    }, null)
}

export function buildAddQuestion(): OnboardingBuilder {
    return editQuestions((questions) => {
        questions.push(toPlainJson(createOnboardingQuestion()) as JsonValue)
        return true
    }, null)
}

export function buildRemoveQuestion(ref: QuestionRef): OnboardingBuilder {
    return editQuestions((questions) => {
        const index = locateQuestion(questions, ref)
        if (index < 0) return false
        questions.splice(index, 1)
        return true
    }, null)
}

export function buildMoveQuestion(ref: QuestionRef, direction: -1 | 1): OnboardingBuilder {
    return editQuestions((questions) => {
        const index = locateQuestion(questions, ref)
        if (index < 0) return false
        const target = index + direction
        if (target < 0 || target >= questions.length) return null
        const [row] = questions.splice(index, 1)
        questions.splice(target, 0, row)
        return true
    }, null)
}

// The options of a question: absent reads as empty, anything else than a list refuses the edit.
function editOptions(ref: QuestionRef, change: (options: JsonValue[]) => boolean, coalesceKey: string | null): OnboardingBuilder {
    return editQuestion(ref, (row) => {
        const stored = row.options
        if (stored !== undefined && !Array.isArray(stored)) return false
        const options = Array.isArray(stored) ? [...stored] : []
        if (!change(options)) return false
        row.options = options
        return true
    }, coalesceKey)
}

export function buildOptionText(ref: QuestionRef, at: number, side: OptionSide, value: string): OnboardingBuilder {
    return editOptions(ref, (options) => {
        const option = options[at]
        if (!isRow(option)) return false
        options[at] = { ...option, [side]: value }
        return true
    }, `${questionKey(ref)}:o:${at}:${side}`)
}

export function buildAddOption(ref: QuestionRef): OnboardingBuilder {
    return editOptions(ref, (options) => {
        options.push({ label: '', value: '' })
        return true
    }, null)
}

export function buildRemoveOption(ref: QuestionRef, at: number): OnboardingBuilder {
    return editOptions(ref, (options) => {
        if (at < 0 || at >= options.length) return false
        options.splice(at, 1)
        return true
    }, null)
}
