/**
 * The hidden image placeholder is drawn in the scheme that is painted, which `colorschemeCore` registers with
 * `hideImages`. A built-in `colorSchemeName` paints the current preset table, so a stale saved copy must not
 * reach the placeholder.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    db: {} as Record<string, unknown>,
}))

vi.mock(import('src/ts/alert'), () => ({
    alertError: vi.fn(),
}) as unknown as typeof import('src/ts/alert'))
vi.mock(import('src/ts/storage/database.svelte'), () => ({
    getDatabase: vi.fn(() => h.db),
    setDatabase: vi.fn(),
}) as unknown as typeof import('src/ts/storage/database.svelte'))
vi.mock(import('src/ts/globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))
vi.mock(import('src/ts/util'), () => ({
    selectSingleFile: vi.fn(),
    BufferToText: (buf: Uint8Array) => new TextDecoder().decode(buf),
}) as unknown as typeof import('src/ts/util'))
vi.mock(import('src/ts/stores.svelte'), async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: h.db },
        CustomCSSStore: writable(''),
        SafeModeStore: writable(false),
    } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock(import('src/ts/gui/systemBars'), () => ({
    syncSystemBars: vi.fn(),
}) as unknown as typeof import('src/ts/gui/systemBars'))

import { colorSchemePresets } from './colorscheme'
import { hiddenImageColorsFromProvider } from '../parser/hideImages'
import { isLite } from '../lite'

const STALE_COPY = {
    bgcolor: '#282a36', darkbg: '#010203', borderc: '#6272a4', selected: '#44475a', draculared: '#ff5555',
    textcolor: '#f8f8f2', textcolor2: '#040506', darkBorderc: '#070809', darkbutton: '#374151', type: 'dark',
} as const

beforeEach(() => {
    for (const key of Object.keys(h.db)) delete h.db[key]
    isLite.set(false)
})

afterEach(() => {
    isLite.set(false)
})

describe('hidden image colors provider', () => {
    test('a built-in scheme name supplies the preset colors, not the stale saved copy', () => {
        h.db.colorSchemeName = 'light'
        h.db.colorScheme = structuredClone(STALE_COPY)
        const colors = hiddenImageColorsFromProvider()
        expect(colors?.darkbg).toBe(colorSchemePresets.light.darkbg)
        expect(colors?.darkbg).not.toBe(STALE_COPY.darkbg)
    })

    test('a custom scheme supplies the saved copy', () => {
        h.db.colorSchemeName = 'custom'
        h.db.colorScheme = structuredClone(STALE_COPY)
        expect(hiddenImageColorsFromProvider()?.darkbg).toBe(STALE_COPY.darkbg)
    })
})
