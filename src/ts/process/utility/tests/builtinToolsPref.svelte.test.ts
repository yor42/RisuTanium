// @vitest-environment jsdom

/** The device switch of the built-in chat tools: one localStorage key, on when absent or unreadable, never in the database. */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { BUILTIN_TOOLS_KEY, builtinToolsEnabled, reloadBuiltinToolsPref, setBuiltinToolsEnabled } from '../builtinToolsPref.svelte'
import { UI_PREFS_KEYS } from '../../../drive/rtb/sideStoreConfig'

afterEach(() => {
    vi.restoreAllMocks()
    localStorage.removeItem(BUILTIN_TOOLS_KEY)
    reloadBuiltinToolsPref()
})

describe('builtin tools switch', () => {
    test('an absent key means on', () => {
        localStorage.removeItem(BUILTIN_TOOLS_KEY)
        reloadBuiltinToolsPref()

        expect(builtinToolsEnabled()).toBe(true)
    })

    test('turning it off stores 0 and turning it on removes the key', () => {
        setBuiltinToolsEnabled(false)
        expect(builtinToolsEnabled()).toBe(false)
        expect(localStorage.getItem(BUILTIN_TOOLS_KEY)).toBe('0')

        setBuiltinToolsEnabled(true)
        expect(builtinToolsEnabled()).toBe(true)
        expect(localStorage.getItem(BUILTIN_TOOLS_KEY)).toBeNull()
    })

    test('a stored 0 is off after a reload and any other value is on', () => {
        localStorage.setItem(BUILTIN_TOOLS_KEY, '0')
        reloadBuiltinToolsPref()
        expect(builtinToolsEnabled()).toBe(false)

        localStorage.setItem(BUILTIN_TOOLS_KEY, '1')
        reloadBuiltinToolsPref()
        expect(builtinToolsEnabled()).toBe(true)
    })

    test('unreadable storage counts as on', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })

        reloadBuiltinToolsPref()

        expect(builtinToolsEnabled()).toBe(true)
    })

    test('a write that fails still holds for the session', () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })

        setBuiltinToolsEnabled(false)

        expect(builtinToolsEnabled()).toBe(false)
    })

    test('the key is not carried by the profile backup', () => {
        expect([...UI_PREFS_KEYS]).not.toContain(BUILTIN_TOOLS_KEY)
    })
})
