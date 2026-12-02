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
        expect(all).toHaveLength(2)
    })
})
