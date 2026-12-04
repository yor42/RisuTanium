// @vitest-environment node
/**
 * L1 (#1244): the English table carries the assistant wording of the plain voice, with the placeholders the callers fill. Every key is
 * non-empty; the sentences that the callers fill name no Iris and keep their `{name}`, `{error}` and `{fields}` slots. The other
 * locales are covered by the locale-parity test.
 */
import { describe, expect, test } from 'vitest'
import { languageEnglish } from './en'

const iris = languageEnglish.iris as unknown as Record<string, string>
const top = languageEnglish as unknown as Record<string, string>

const IRIS_KEYS = [
    'assistantName', 'assistantOpen', 'assistantIntroText', 'assistantIntroTip', 'assistantProposalTitle', 'assistantTyping',
    'assistantResetConfirm', 'assistantResetConfirmGeneral', 'assistantLoadFailed', 'assistantSaveFailed', 'assistantProposalStale',
]
const SETTING_KEYS = [
    'settingsShellInputIrisPersona', 'settingsShellInputIrisPersonaHint', 'settingsShellInputIrisPersonaIris', 'settingsShellInputIrisPersonaPlain',
]
const SLOTS: Record<string, string[]> = {
    assistantProposalTitle: ['{name}'],
    assistantResetConfirm: ['{name}'],
    assistantSaveFailed: ['{error}'],
    assistantProposalStale: ['{fields}'],
}

describe('L1 the assistant keys in English', () => {
    test('all 15 keys exist and are non-empty', () => {
        expect(IRIS_KEYS.length + SETTING_KEYS.length).toBe(15)
        for (const key of IRIS_KEYS) expect(iris[key]?.trim(), `iris.${key}`).toBeTruthy()
        for (const key of SETTING_KEYS) expect(top[key]?.trim(), key).toBeTruthy()
    })

    test('each sentence keeps the placeholder its caller fills', () => {
        for (const [key, slots] of Object.entries(SLOTS)) {
            for (const slot of slots) expect(iris[key], `iris.${key}`).toContain(slot)
        }
    })

    test('the visible plain wording of the sheet names no Iris', () => {
        for (const key of IRIS_KEYS) expect(iris[key], `iris.${key}`).not.toMatch(/\bIris\b/)
    })
})
