import { get } from 'svelte/store'
import { describe, expect, test, vi } from 'vitest'

vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return { SettingsMenuIndex: writable(-1), settingsOpen: writable(false) } as unknown as typeof import('src/ts/stores.svelte')
})

import { SettingsMenuIndex, settingsOpen } from 'src/ts/stores.svelte'
import { openRemindersSettings } from './remindersSettingsEntry'

describe('openRemindersSettings', () => {
    test('opens Settings on the Reminders page', () => {
        openRemindersSettings()

        expect(get(settingsOpen)).toBe(true)
        expect(get(SettingsMenuIndex)).toBe(21)
    })
})
