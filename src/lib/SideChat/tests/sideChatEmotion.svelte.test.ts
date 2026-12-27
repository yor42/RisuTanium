/**
 * The novel view's emotion picks (#2385, T15). NB = new behaviour: each rule is proven by a scratch mutant that removes
 * it. The subscription, the assistant lookup, the pick and the toast are fakes; the module under test is real.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/alert', () => ({ alertToast: vi.fn() }))
vi.mock('src/ts/process/utility/assistants/assistantModel', () => ({ findAssistant: vi.fn() }))

import { language } from 'src/lang'
import type { EmotionFailure, EmotionOutcome, pickAssistantEmotion } from 'src/ts/process/utility/assistants/assistantEmotionPick'
import type { AssistantView } from 'src/ts/process/utility/assistants/assistantRead'
import type { FinalReplyEvent } from 'src/ts/process/utility/utilityConversation.svelte'
import { attachSideChatEmotion, resetSideChatEmotionForTests, sideChatEmotionFor } from '../sideChatEmotion.svelte'

interface Asked {
    text: string
    signal: AbortSignal
    late: (failure: EmotionFailure) => void
    answer: (outcome: EmotionOutcome) => void
}

const view: AssistantView = {
    raw: null, index: 0, readable: true, id: 'a1', presetId: 'p1', name: 'Scribe', memory: false, readsAppData: false,
    readsEpoch: '', persona: '', icon: '', states: new Map([['joy', 'k1'], ['calm', 'k2']]), emotionMethod: 'model',
}

let listeners: Set<(event: FinalReplyEvent) => void>
let asked: Asked[]
let toasts: string[]

const subscribe = (listener: (event: FinalReplyEvent) => void) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
}

const pick: typeof pickAssistantEmotion = (_view, text, signal, options) => new Promise((resolve) => {
    asked.push({ text, signal, late: (failure) => options?.onLateFailure?.(failure), answer: resolve })
})

const attach = (found: AssistantView | undefined = view) =>
    attachSideChatEmotion(subscribe, { find: () => found, pick, toast: (text) => { toasts.push(text) } })

const emit = (event: FinalReplyEvent) => { for (const listener of [...listeners]) listener(event) }

function reply(turnId: string, isCurrent: () => boolean = () => true, conversationId = 'c1'): FinalReplyEvent {
    return { kind: 'final', owner: { conversationId, turnId, assistantId: 'a1', mode: 'hybrid', epoch: 1 }, text: turnId, isCurrent, quiet: false }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const picked = (name: string): EmotionOutcome => ({ kind: 'pick', name })
const modelFailed: EmotionOutcome = { kind: 'failed', cause: 'model' }
const shown = (turnId: string, conversationId = 'c1') => sideChatEmotionFor(conversationId, turnId, view)

beforeEach(() => {
    resetSideChatEmotionForTests()
    listeners = new Set()
    asked = []
    toasts = []
})

describe('the stored pick', () => {
    test('shows only for its conversation, turn and assistant, with the method on and the image present', async () => {
        attach()
        emit(reply('t1'))
        asked[0].answer(picked('joy'))
        await settle()

        expect(shown('t1')).toBe('joy')
        expect(shown('t2')).toBeNull()
        expect(shown('t1', 'c2')).toBeNull()
        expect(sideChatEmotionFor('c1', 't1', { ...view, id: 'a2' })).toBeNull()
        expect(sideChatEmotionFor('c1', 't1', { ...view, emotionMethod: 'off' })).toBeNull()
        expect(sideChatEmotionFor('c1', 't1', { ...view, states: new Map([['calm', 'k2']]) })).toBeNull()
        expect(sideChatEmotionFor('c1', 't1', undefined)).toBeNull()
    })

    test('an assistant with the method off, or none, is not asked', () => {
        attach({ ...view, emotionMethod: 'off' })
        emit(reply('t1'))
        expect(asked).toHaveLength(0)
    })

    test('the second of two replies aborts the first, and the first cannot replace it when it answers last', async () => {
        attach()
        emit(reply('t1'))
        emit(reply('t2'))

        expect(asked[0].signal.aborted).toBe(true)
        asked[1].answer(picked('calm'))
        await settle()
        asked[0].answer(picked('joy'))
        await settle()

        expect(shown('t2')).toBe('calm')
        expect(shown('t1')).toBeNull()
    })

    test('a cancel aborts the running pick, and keeps what was already stored', async () => {
        attach()
        emit(reply('t1', undefined, 'c2'))
        asked[0].answer(picked('joy'))
        await settle()
        emit(reply('t2'))
        emit({ kind: 'cancel', reason: 'new-send' })

        expect(asked[1].signal.aborted).toBe(true)
        asked[1].answer(picked('calm'))
        await settle()
        expect(shown('t2')).toBeNull()
        expect(shown('t1', 'c2')).toBe('joy')
    })

    test('a reply that is no longer current is neither stored nor told', async () => {
        attach()
        emit(reply('t1', () => false))
        asked[0].answer(picked('joy'))
        await settle()
        emit(reply('t2', () => false))
        asked[1].answer(modelFailed)
        await settle()

        expect(shown('t1')).toBeNull()
        expect(toasts).toEqual([])
    })
})

describe('telling the user', () => {
    async function fail(turnId: string, outcome: EmotionOutcome): Promise<void> {
        emit(reply(turnId))
        asked[asked.length - 1].answer(outcome)
        await settle()
    }

    test('one toast per cause, and per status for the decision method', async () => {
        attach()
        await fail('t1', modelFailed)
        await fail('t2', modelFailed)
        await fail('t3', { kind: 'failed', cause: 'decision', status: '401' })
        await fail('t4', { kind: 'failed', cause: 'decision', status: '401' })
        await fail('t5', { kind: 'failed', cause: 'decision', status: '500' })
        await fail('t6', { kind: 'failed', cause: 'no-key' })
        await fail('t7', { kind: 'failed', cause: 'key', message: 'Set KEY.' })
        await fail('t8', { kind: 'failed', cause: 'device' })
        await fail('t9', { kind: 'none' })

        expect(toasts).toEqual([
            language.errors.emotionModelFailed,
            language.errors.emotionDecisionFailed('401'),
            language.errors.emotionDecisionFailed('500'),
            language.errors.emotionDecisionNoKey,
            'Set KEY.',
            language.errors.emotionDeviceFailed,
        ])
    })

    test('after a detach the pick goes on, is not aborted and is stored; later events are ignored', async () => {
        const detach = attach()
        emit(reply('t1'))
        detach()
        detach()
        emit(reply('t2'))

        expect(asked).toHaveLength(1)
        expect(asked[0].signal.aborted).toBe(false)
        asked[0].answer(picked('joy'))
        await settle()
        expect(shown('t1')).toBe('joy')
    })

    test('a failure with no view attached says nothing and does not use up the cause', async () => {
        const detach = attach()
        emit(reply('t1'))
        detach()
        asked[0].answer(modelFailed)
        await settle()
        expect(toasts).toEqual([])

        attach()
        await fail('t2', modelFailed)
        expect(toasts).toEqual([language.errors.emotionModelFailed])
    })

    test('a later attach can still cancel a pick begun before the detach', () => {
        const detach = attach()
        emit(reply('t1'))
        detach()
        attach()
        emit({ kind: 'cancel', reason: 'new-send' })

        expect(asked[0].signal.aborted).toBe(true)
    })

    test('a late failure is told for the current reply', async () => {
        attach()
        emit(reply('t1'))
        asked[0].answer({ kind: 'none' })
        await settle()
        asked[0].late({ cause: 'device' })

        expect(toasts).toEqual([language.errors.emotionDeviceFailed])
    })

    test('a late failure of an old reply is not told', async () => {
        let current = true
        attach()
        emit(reply('t1', () => current))
        asked[0].answer({ kind: 'none' })
        await settle()
        current = false
        asked[0].late({ cause: 'device' })

        expect(toasts).toEqual([])
    })
})
