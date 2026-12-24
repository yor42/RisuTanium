import { describe, expect, it } from 'vitest'
import {
  canEditOnboarding,
  createOnboarding,
  createOnboardingQuestion,
  getActiveOnboarding,
  getOptionValue,
  isOnboardingPending,
  isQuestionAnswered,
  onboardingChatReady,
  parseMultipleValue,
  toggleMultipleValue,
} from './onboarding'
import { normalizeOnboarding } from './onboardingData'
import { coldStorageHeader } from './process/coldstorageData'
import type { character, Chat, groupChat } from './storage/database.svelte'

// Cards reach the character through normalizeOnboarding, as characterCards imports them.
function cardOnboarding(raw: Record<string, unknown>) {
  return normalizeOnboarding({ enabled: true, ...raw })
}

function characterWith(onboarding: ReturnType<typeof normalizeOnboarding>, extra: Record<string, unknown> = {}): character {
  return { type: 'character', chaId: 'c1', onboarding, ...extra } as unknown as character
}

const question = { id: 'q1', title: 'Q', type: 'single', varName: 'class', options: [{ label: 'A', value: '' }] }

describe('getActiveOnboarding', () => {
  it('G: form onboarding needs questions, html onboarding needs non-blank html', () => {
    expect(getActiveOnboarding(characterWith(cardOnboarding({ mode: 'form', questions: [question] })))).not.toBeNull()
    expect(getActiveOnboarding(characterWith(cardOnboarding({ mode: 'form', questions: [] })))).toBeNull()
    expect(getActiveOnboarding(characterWith(cardOnboarding({ mode: 'html', html: '<p>x</p>' })))).not.toBeNull()
  })

  it('R: blank or whitespace html is inactive', () => {
    expect(getActiveOnboarding(characterWith(cardOnboarding({ mode: 'html', html: '   \n ' })))).toBeNull()
    expect(getActiveOnboarding(characterWith(cardOnboarding({ mode: 'html', html: '' })))).toBeNull()
  })

  it('G: disabled, missing and group characters have none', () => {
    expect(getActiveOnboarding(characterWith(normalizeOnboarding({ enabled: false, mode: 'html', html: 'x' })))).toBeNull()
    expect(getActiveOnboarding(undefined)).toBeNull()
    const group = { type: 'group', onboarding: cardOnboarding({ mode: 'html', html: 'x' }) } as unknown as groupChat
    expect(getActiveOnboarding(group)).toBeNull()
  })
})

describe('isOnboardingPending', () => {
  const char = characterWith(cardOnboarding({ mode: 'html', html: '<p>x</p>' }))
  it('R: pending only until the chat is done', () => {
    expect(isOnboardingPending(char, {} as Chat)).toBe(true)
    expect(isOnboardingPending(char, { onboardingDone: true } as Chat)).toBe(false)
    expect(isOnboardingPending(char, undefined)).toBe(false)
  })
})

describe('canEditOnboarding', () => {
  it('R: a private character cannot be edited', () => {
    expect(canEditOnboarding(characterWith(undefined, { license: 'private' }))).toBe(false)
  })

  it('G: missing, group and ordinary characters', () => {
    expect(canEditOnboarding(undefined)).toBe(false)
    expect(canEditOnboarding({ type: 'group' } as unknown as groupChat)).toBe(false)
    expect(canEditOnboarding(characterWith(undefined))).toBe(true)
    expect(canEditOnboarding(characterWith(undefined, { license: 'CC-BY' }))).toBe(true)
  })
})

describe('onboardingChatReady', () => {
  it('R: a chat whose first message is a cold-storage pointer is not ready', () => {
    const cold = { message: [{ data: coldStorageHeader + 'key-1' }], scriptstate: {} } as unknown as Chat
    expect(onboardingChatReady(cold)).toBe(false)
  })

  it('G: loaded, empty and missing chats', () => {
    expect(onboardingChatReady({ message: [{ data: 'hello' }] } as unknown as Chat)).toBe(true)
    expect(onboardingChatReady({ message: [] } as unknown as Chat)).toBe(true)
    expect(onboardingChatReady(undefined)).toBe(false)
  })
})

describe('form helpers', () => {
  it('creates a form onboarding with the optional fields initialized', () => {
    const ob = createOnboarding()
    expect(ob).toMatchObject({ enabled: true, mode: 'form', questions: [], html: '', fullCustomHTML: false, floatingButton: false, floatingButtonHTML: '' })
    expect(createOnboardingQuestion().options).toEqual([{ label: '', value: '' }])
  })

  it('toggles values in a JSON array string', () => {
    let current = toggleMultipleValue(undefined, 'a')
    expect(JSON.parse(current)).toEqual(['a'])
    current = toggleMultipleValue(current, 'b')
    expect(JSON.parse(current)).toEqual(['a', 'b'])
    current = toggleMultipleValue(current, 'a')
    expect(JSON.parse(current)).toEqual(['b'])
    expect(parseMultipleValue('plain')).toEqual(['plain'])
  })

  it('answers: option value defaults to its label, multiple needs one entry, text needs non-blank', () => {
    expect(getOptionValue({ label: 'A', value: '' })).toBe('A')
    expect(getOptionValue({ label: 'A', value: 'a' })).toBe('a')
    const multiple = { ...question, type: 'multiple' } as const
    expect(isQuestionAnswered(multiple, { class: '[]' })).toBe(false)
    expect(isQuestionAnswered(multiple, { class: '["a"]' })).toBe(true)
    expect(isQuestionAnswered({ ...question, type: 'text' }, { class: '  ' })).toBe(false)
  })
})
