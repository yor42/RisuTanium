// @vitest-environment node
/**
 * U-12: a merge row for the per-character meta field shows its display name, never the raw key; any other setting keeps
 * the `Setting: {name}` line. (N) the display name; (G) the other setting still reads as before.
 *
 * MOCKED: `stores.svelte` and `alert` (the full modules drag in the whole app); the label text is the real `conflictLabelText`.
 */
import { describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

vi.mock(import('src/ts/stores.svelte'), () => ({
    alertStore: writable({ type: 'none', msg: '' }),
}) as unknown as typeof import('src/ts/stores.svelte'))
vi.mock(import('src/ts/alert'), () => ({}) as unknown as typeof import('src/ts/alert'))

import { language } from 'src/lang'
import { conflictLabelText } from './peerUi'

describe('conflictLabelText for the character meta field', () => {
    test('(N) the field is shown by its display name, not the raw key', () => {
        const text = conflictLabelText({ kind: 'setting', name: 'risutaniumCharMeta' })
        expect(text).toBe(language.store2Boot.peerRecordCharMeta)
        expect(text).not.toContain('risutaniumCharMeta')
    })

    test('(G) another setting keeps the Setting line with its name', () => {
        expect(conflictLabelText({ kind: 'setting', name: 'theme' })).toBe(language.store2Boot.peerRecordSetting.replace('{name}', 'theme'))
    })
})
