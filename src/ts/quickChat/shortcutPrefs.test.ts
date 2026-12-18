// @vitest-environment jsdom
/**
 * V1: the device-local prefs. V2: the key stays out of the `.rtb` ui-prefs allowlist, checked against the real side
 * store adapter in both directions (a guard: it passes with or without the feature, because the key is a literal).
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import { UI_PREFS_KEYS } from 'src/ts/drive/rtb/sideStoreConfig'
import { applySideAction, readSideStore, type SideBackends, type SideBodyReader } from 'src/ts/drive/rtb/sideStores'
import { encodeSideLine } from 'src/ts/drive/rtb/sideLines'
import { RTB_SIDE_TAGS } from 'src/ts/drive/rtb/sideTags'
import {
    DEFAULT_QUICK_CHAT_ACCELERATOR, QUICK_CHAT_SHORTCUT_KEY, readShortcutPrefs, writeShortcutPrefs,
} from './shortcutPrefs'

vi.mock('localforage', () => ({
    default: { createInstance: () => ({}) },
}))

vi.mock('src/ts/stores.svelte', () => ({
    DBState: { db: {} },
    selIdState: { selId: -1 },
    MobileGUI: writable(false),
}))

const backends: SideBackends = {
    forage: () => {
        throw new Error('the ui-prefs store reads no forage store')
    },
    local: () => localStorage,
}

const DEFAULTS = { enabled: false, accelerator: 'Ctrl+Shift+Space' }

beforeEach(() => localStorage.clear())

describe('V1 device-local prefs', () => {
    test('an absent key reads as off with Ctrl+Shift+Space and writes nothing', () => {
        expect(readShortcutPrefs()).toEqual(DEFAULTS)
        expect(DEFAULT_QUICK_CHAT_ACCELERATOR).toBe('Ctrl+Shift+Space')
        expect(localStorage.length).toBe(0)
    })

    test.each([
        ['unparsable text', '{nope'],
        ['a non-object', '42'],
        ['null', 'null'],
        ['a string enabled flag', JSON.stringify({ enabled: 'true', accelerator: 'Ctrl+F9' })],
        ['a missing accelerator', JSON.stringify({ enabled: true })],
        ['an accelerator with a forbidden character', JSON.stringify({ enabled: true, accelerator: 'Ctrl+Shift+Space!' })],
        ['an empty accelerator', JSON.stringify({ enabled: true, accelerator: '' })],
        ['an over-long accelerator', JSON.stringify({ enabled: true, accelerator: 'A'.repeat(65) })],
    ])('%s reads as the defaults and is never rewritten', (_name, raw) => {
        localStorage.setItem(QUICK_CHAT_SHORTCUT_KEY, raw)
        expect(readShortcutPrefs()).toEqual(DEFAULTS)
        expect(localStorage.getItem(QUICK_CHAT_SHORTCUT_KEY)).toBe(raw)
    })

    test('a valid value round trips under the device key', () => {
        writeShortcutPrefs({ enabled: true, accelerator: 'Ctrl+Alt+Shift+F9' })
        expect(QUICK_CHAT_SHORTCUT_KEY).toBe('risutanium.quickChat.shortcut')
        expect(JSON.parse(localStorage.getItem(QUICK_CHAT_SHORTCUT_KEY)!)).toEqual({ enabled: true, accelerator: 'Ctrl+Alt+Shift+F9' })
        expect(readShortcutPrefs()).toEqual({ enabled: true, accelerator: 'Ctrl+Alt+Shift+F9' })
    })

    test('throwing storage reads as the defaults and a write swallows the error', () => {
        const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('blocked')
        })
        const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('blocked')
        })
        try {
            expect(readShortcutPrefs()).toEqual(DEFAULTS)
            expect(() => writeShortcutPrefs({ enabled: true, accelerator: 'Ctrl+F9' })).not.toThrow()
        } finally {
            getItem.mockRestore()
            setItem.mockRestore()
        }
    })
})

describe('V2 the key is outside the ui-prefs allowlist (guard)', () => {
    function bodyOf(key: string, value: unknown): SideBodyReader {
        const bytes = encodeSideLine(key, value, RTB_SIDE_TAGS)
        return async (sink) => {
            await sink(bytes)
            return { ok: true }
        }
    }

    test('the allowlist does not name the key', () => {
        expect(UI_PREFS_KEYS).not.toContain(QUICK_CHAT_SHORTCUT_KEY)
    })

    test('the export adapter does not carry the stored choice', async () => {
        writeShortcutPrefs({ enabled: true, accelerator: 'Ctrl+F9' })
        localStorage.setItem('risutanium.grid.sort', 'name')
        const input = await readSideStore('side.ui-prefs', backends)
        if ('unreadable' in input) {
            throw new Error('unreadable')
        }
        const keys: string[] = []
        for await (const record of input.records) {
            keys.push(record.key)
        }
        expect(keys).toEqual(['risutanium.grid.sort'])
    })

    test('a restore skips the key and leaves the device value alone', async () => {
        writeShortcutPrefs({ enabled: true, accelerator: 'Ctrl+F9' })
        const row = { id: 'side.ui-prefs', v: 1, required: false, prefix: 's/ui-prefs/', entries: 1, bytes: 0, meta: null } as const
        const result = await applySideAction(
            { kind: 'restore', id: 'side.ui-prefs', row },
            bodyOf(QUICK_CHAT_SHORTCUT_KEY, JSON.stringify({ enabled: false, accelerator: 'Alt+F9' })),
            backends,
        )
        expect(result).toMatchObject({ status: 'ok', written: 0 })
        expect(readShortcutPrefs()).toEqual({ enabled: true, accelerator: 'Ctrl+F9' })
    })
})
