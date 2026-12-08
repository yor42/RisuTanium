// @vitest-environment jsdom

/**
 * #1611 (T9): the Language page keeps its selects to a readable measure instead of the full width of a tablet.
 * The renderer is replaced; only the wrapper the page puts around it is under test.
 */
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'

vi.mock('../SettingRenderer.svelte', () => ({ default: () => {} }))
vi.mock('src/ts/setting/languageSettingsData.svelte', () => ({ languageSettingsItems: [] }))

import LanguageSettings from './LanguageSettings.svelte'

const mounted: ReturnType<typeof mount>[] = []

afterEach(() => {
    for (const handle of mounted.splice(0)) unmount(handle)
    document.body.innerHTML = ''
})

describe('Language settings page (#1611 T9)', () => {
    test('the page content sits in a full-width block capped at max-w-md', () => {
        const target = document.createElement('div')
        document.body.appendChild(target)
        mounted.push(mount(LanguageSettings, { target }))
        flushSync()
        const page = target.querySelector('[data-testid="language-page"]')
        expect(page).not.toBeNull()
        expect(page!.classList.contains('max-w-md')).toBe(true)
        expect(page!.classList.contains('w-full')).toBe(true)
        expect(page!.classList.contains('flex-col')).toBe(true)
    })
})
