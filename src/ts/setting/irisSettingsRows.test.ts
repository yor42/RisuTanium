// @vitest-environment node
/**
 * The Iris rows of the settings: the on/off switch with its privacy help and hint, and the "Delete all Iris
 * conversations" button. REAL: the legacy item list, the Input shell sections and the English language table.
 * MOCKED: the Iris session module (the button must reach `deleteAllIrisConversations`, which asks its own confirm).
 */
import { describe, expect, test, vi } from 'vitest'

const deleteAll = vi.hoisted(() => vi.fn(async () => {}))

vi.mock('../iris/irisSession.svelte', () => ({ deleteAllIrisConversations: deleteAll }))

import { languageEnglish } from '../../lang/en'
import { accessibilitySettingsItems } from './accessibilitySettingsData'
import { INPUT_SHELL_SECTIONS } from './inputShellSettingsData'
import type { SettingContext } from './types'
import type { Database } from '../storage/database.svelte'

const item = (id: string) => accessibilitySettingsItems.find((entry) => entry.id === id)

describe('the Iris settings rows', () => {
    test('the switch is a check bound to irisEnabled, with a privacy help and a hint that name what is sent and to which model', () => {
        const toggle = item('acc.irisEnabled')
        expect(toggle?.type).toBe('check')
        expect(toggle?.bindKey).toBe('irisEnabled')
        const help = (languageEnglish.help as Record<string, string>)[toggle?.helpKey ?? '']
        expect(help).toContain('OtherAx')
        expect(help).toContain('Auxiliary Model')
        expect(languageEnglish.settingsShellInputIrisHint).toBe(help)
    })

    test('the delete-all button reaches deleteAllIrisConversations, which owns the confirm', async () => {
        const button = item('acc.irisDeleteAll')
        expect(button?.type).toBe('button')
        await button?.options?.onClick?.()
        expect(deleteAll).toHaveBeenCalledTimes(1)
    })

    test('both rows are placed once, in the menus section, as the legacy objects', () => {
        const menu = INPUT_SHELL_SECTIONS.find((section) => section.id === 'input.menu')
        const placed = menu?.rows.flatMap((row) => (row.kind === 'setting' ? [row] : [])) ?? []
        expect(placed.find((row) => row.item.id === 'acc.irisEnabled')?.item).toBe(item('acc.irisEnabled'))
        expect(placed.find((row) => row.item.id === 'acc.irisEnabled')?.hintKey).toBe('settingsShellInputIrisHint')
        expect(placed.find((row) => row.item.id === 'acc.irisDeleteAll')?.item).toBe(item('acc.irisDeleteAll'))
        const all = INPUT_SHELL_SECTIONS.flatMap((section) => section.rows).filter((row) => row.kind === 'setting' && row.item.id.startsWith('acc.iris'))
        expect(all).toHaveLength(5)
        // The persona select and the two limit rows sit between the switch and the delete-all button, each with its own hint.
        const order = menu?.rows.flatMap((row) => (row.kind === 'setting' ? [row.item.id] : [])) ?? []
        const at = order.indexOf('acc.irisEnabled')
        expect(order.slice(at, at + 5)).toEqual(['acc.irisEnabled', 'acc.irisPersona', 'acc.irisLimits', 'acc.irisHigherLimits', 'acc.irisDeleteAll'])
        const persona = placed.find((row) => row.item.id === 'acc.irisPersona')
        expect(persona?.item).toBe(item('acc.irisPersona'))
        expect(persona?.hintKey).toBe('settingsShellInputIrisPersonaHint')
        for (const key of ['settingsShellInputIrisPersona', 'settingsShellInputIrisPersonaHint', 'settingsShellInputIrisPersonaIris', 'settingsShellInputIrisPersonaPlain']) {
            expect((languageEnglish as unknown as Record<string, string>)[key]).toBeTruthy()
        }
    })

    test('T12 the limits rows show only while Iris is on, the switch is a plain check bound to irisHigherLimits, and help matches the hint', () => {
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
        expect(help).toContain('25 tool rounds')
        expect(help).toContain('3 waiting suggestions')
        expect(help).toContain('1 waiting move to the trash')
        const menu = INPUT_SHELL_SECTIONS.find((section) => section.id === 'input.menu')
        const placed = menu?.rows.flatMap((row) => (row.kind === 'setting' ? [row] : [])) ?? []
        expect(placed.find((row) => row.item.id === 'acc.irisLimits')?.hintKey).toBe('settingsShellInputIrisLimitsHint')
        expect(placed.find((row) => row.item.id === 'acc.irisHigherLimits')?.hintKey).toBe('settingsShellInputIrisHigherLimitsHint')
        for (const key of ['settingsShellInputIrisToolRounds', 'settingsShellInputIrisCardLimit', 'settingsShellInputIrisLimitsHint', 'settingsShellInputIrisHigherLimits']) {
            expect((languageEnglish as unknown as Record<string, string>)[key], key).toBeTruthy()
        }
    })

    test('T1 the persona row is a select that shows only while Iris is on, reads junk as Iris and writes only the two values', () => {
        const row = item('acc.irisPersona')
        expect(row?.type).toBe('select')
        expect(row?.bindKey).toBe('assistantPersona')
        const ctx = (irisEnabled: boolean | undefined) => ({ db: { irisEnabled } }) as unknown as SettingContext
        expect(row?.condition?.(ctx(undefined))).toBe(false)
        expect(row?.condition?.(ctx(false))).toBe(false)
        expect(row?.condition?.(ctx(true))).toBe(true)
        const read = (value: unknown) => row?.getValue?.({ assistantPersona: value } as unknown as Database)
        expect(read(undefined)).toBe('iris')
        expect(read('junk')).toBe('iris')
        expect(read('plain')).toBe('plain')
        expect(row?.options?.selectOptions?.map((option) => option.value)).toEqual(['iris', 'plain'])
        const db: Record<string, unknown> = {}
        row?.setValue?.(db as unknown as Database, 'plain')
        expect(db.assistantPersona).toBe('plain')
        row?.setValue?.(db as unknown as Database, 'whatever')
        expect(db.assistantPersona).toBe('iris')
    })
})
