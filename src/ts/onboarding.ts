import { v4 } from 'uuid'
import type { character, CharacterOnboarding, Chat, groupChat, OnboardingQuestion } from './storage/database.svelte'
import { coldStorageHeader } from './process/coldstorageData'

export const onboardingVarNameAttr = 'risu-change-var-name'
export const onboardingVarValueAttr = 'risu-change-var-value'
export const onboardingVarModeAttr = 'risu-change-var-mode'
export const onboardingActionAttr = 'risu-onboarding-action'

export function createOnboarding(): CharacterOnboarding {
    return {
        enabled: true,
        mode: 'form',
        title: '',
        description: '',
        questions: [],
        html: '',
        fullCustomHTML: false,
        floatingButton: false,
        floatingButtonHTML: '',
    }
}

export function createOnboardingQuestion(): OnboardingQuestion {
    return {
        id: v4(),
        title: '',
        description: '',
        type: 'single',
        varName: '',
        required: false,
        options: [{ label: '', value: '' }],
    }
}

/** The character's onboarding, or null when it is disabled or has nothing to show. */
export function getActiveOnboarding(char: character | groupChat | undefined): CharacterOnboarding | null {
    if (!char || char.type === 'group') {
        return null
    }
    const onboarding = char.onboarding
    if (!onboarding?.enabled) {
        return null
    }
    if (onboarding.mode === 'html') {
        return onboarding.html?.trim() ? onboarding : null
    }
    return onboarding.questions?.length > 0 ? onboarding : null
}

export function isOnboardingPending(char: character | groupChat | undefined, chat: Chat | undefined): boolean {
    return !!chat && !chat.onboardingDone && getActiveOnboarding(char) !== null
}

/**
 * Whether the chat's variables are the real ones. A chat whose first message is a cold-storage pointer holds a stub
 * `scriptstate` until the load assigns the stored one, so nothing may read or write variables through it before then.
 */
export function onboardingChatReady(chat: Chat | undefined): chat is Chat {
    if (!chat) {
        return false
    }
    const first = chat.message?.[0]?.data
    return !(typeof first === 'string' && first.startsWith(coldStorageHeader))
}

/** Whether the creator-facing onboarding editor shows for this live character: a non-private, non-group character. */
export function canEditOnboarding(live: character | groupChat | undefined): live is character {
    return !!live && live.type === 'character' && live.license !== 'private'
}

/** Multiple-choice answers are stored as a JSON array, the same format CBS array functions use. */
export function parseMultipleValue(value: string | undefined): string[] {
    if (!value) {
        return []
    }
    try {
        const parsed = JSON.parse(value)
        if (Array.isArray(parsed)) {
            return parsed.map((v) => String(v))
        }
    } catch {}
    return [value]
}

export function stringifyMultipleValue(values: string[]): string {
    return JSON.stringify(values)
}

export function toggleMultipleValue(current: string | undefined, value: string): string {
    const values = parseMultipleValue(current)
    const index = values.indexOf(value)
    if (index === -1) {
        values.push(value)
    } else {
        values.splice(index, 1)
    }
    return stringifyMultipleValue(values)
}

export function getOptionValue(option: { label: string, value: string }): string {
    return option.value !== '' ? option.value : option.label
}

export function isQuestionAnswered(question: OnboardingQuestion, answers: Record<string, string>): boolean {
    const value = answers[question.varName]
    if (question.type === 'multiple') {
        return parseMultipleValue(value).length > 0
    }
    return !!value && value.trim() !== ''
}
