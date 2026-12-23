// @vitest-environment node
/**
 * The Iris rows of the settings: the on/off switch with its privacy help and hint, and the two limit rows. The persona
 * select and the delete-all button are gone. REAL: the legacy item list, the Input shell sections and the English language table.
 */
import { describe, expect, test } from 'vitest'

import { languageEnglish } from '../../lang/en'
import { accessibilitySettingsItems } from './accessibilitySettingsData'
import { INPUT_SHELL_SECTIONS } from './inputShellSettingsData'
import type { SettingContext } from './types'

const item = (id: string) => accessibilitySettingsItems.find((entry) => entry.id === id)

describe('the Iris settings rows', () => {
    test('E8-T17 the switch is a check bound to irisEnabled, with a privacy help and a hint that describe the side chat and name the preset model', () => {
        const toggle = item('acc.irisEnabled')
        expect(toggle?.type).toBe('check')
        expect(toggle?.bindKey).toBe('irisEnabled')
        const help = (languageEnglish.help as Record<string, string>)[toggle?.helpKey ?? '']
        expect(languageEnglish.settingsShellInputIrisHint).toBe(help)
        expect(help).toContain('side chat')
        expect(help).toContain('Iris\'s preset')
        expect(help).not.toContain('OtherAx')
        expect(help).not.toContain('Auxiliary Model')
    })

    test('E8-T9 the Iris rows are placed once, in the menus section, as the legacy objects, with no persona or delete-all row', () => {
        const menu = INPUT_SHELL_SECTIONS.find((section) => section.id === 'input.menu')
        const placed = menu?.rows.flatMap((row) => (row.kind === 'setting' ? [row] : [])) ?? []
        expect(placed.find((row) => row.item.id === 'acc.irisEnabled')?.item).toBe(item('acc.irisEnabled'))
        expect(placed.find((row) => row.item.id === 'acc.irisEnabled')?.hintKey).toBe('settingsShellInputIrisHint')
        const all = INPUT_SHELL_SECTIONS.flatMap((section) => section.rows).filter((row) => row.kind === 'setting' && row.item.id.startsWith('acc.iris'))
        expect(all).toHaveLength(3)
        const order = menu?.rows.flatMap((row) => (row.kind === 'setting' ? [row.item.id] : [])) ?? []
        const at = order.indexOf('acc.irisEnabled')
        expect(order.slice(at, at + 3)).toEqual(['acc.irisEnabled', 'acc.irisLimits', 'acc.irisHigherLimits'])
        for (const id of ['acc.irisPersona', 'acc.irisDeleteAll']) {
            expect(item(id), id).toBeUndefined()
            expect(order, id).not.toContain(id)
        }
    })
    test('E8-T18 the limits rows show only while Iris is on, the switch is a plain check bound to irisHigherLimits, and help matches the hint', () => {
        const ctx = (irisEnabled: unknown) => ({ db: { irisEnabled } }) as unknown as SettingContext
        const numbers = item('acc.irisLimits')
        expect(numbers?.type).toBe('custom')
        expect(numbers?.componentId).toBe('IrisLimitsSetting')
        const toggle = item('acc.irisHigherLimits')
        expect(toggle?.type).toBe('check')
        expect(toggle?.bindKey).toBe('irisHigherLimits')
        expect(toggle?.labelKey).toBe('settingsShellInputIrisHigherLimits')
        for (const row of [numbers, toggle]) {
            expect(row?.condition?.(ctx(undefined))).toBe(false)
            expect(row?.condition?.(ctx(false))).toBe(false)
            expect(row?.condition?.(ctx('true'))).toBe(false)
            expect(row?.condition?.(ctx(true))).toBe(true)
        }
        const help = (languageEnglish.help as Record<string, string>)[toggle?.helpKey ?? '']
        expect(help).toBeTruthy()
        expect(languageEnglish.settingsShellInputIrisHigherLimitsHint).toBe(help)
        expect(help).toContain('take longer')
        expect(help).toContain('requests')
        expect(help).toContain('costs more')
        expect(help).toContain('3 waiting suggestions')
        expect(help).toContain('1 waiting move to the trash')
        expect(help).not.toContain('tool rounds')
        expect(languageEnglish.settingsShellInputIrisLimitsHint).not.toContain('tool rounds')
        expect(languageEnglish.settingsShellInputIrisLimitsHint).toContain('3, 1 and 1')
        const menu = INPUT_SHELL_SECTIONS.find((section) => section.id === 'input.menu')
        const placed = menu?.rows.flatMap((row) => (row.kind === 'setting' ? [row] : [])) ?? []
        expect(placed.find((row) => row.item.id === 'acc.irisLimits')?.hintKey).toBe('settingsShellInputIrisLimitsHint')
        expect(placed.find((row) => row.item.id === 'acc.irisHigherLimits')?.hintKey).toBe('settingsShellInputIrisHigherLimitsHint')
        for (const key of ['settingsShellInputIrisCardLimit', 'settingsShellInputIrisLimitsHint', 'settingsShellInputIrisHigherLimits']) {
            expect((languageEnglish as unknown as Record<string, string>)[key], key).toBeTruthy()
        }
    })

})
