// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The choices kept in this browser's storage for device voices it lacks (T23). Stored texts are written by hand. Each case
 * loads a fresh module, so nothing held in memory carries over.
 */
const KEY = 'risutanium.speech.browserVoices.v1'

let api: typeof import('../browserVoice')
let items: Map<string, string>
let refuse: boolean

function storage(): void {
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => items.get(key) ?? null,
        setItem: (key: string, value: string) => {
            if (refuse) throw new Error('quota')
            items.set(key, value)
        },
    })
}

const text = () => items.get(KEY)!
const voices = () => (JSON.parse(text()) as { voices: Array<{ for: string, use: string | null }> }).voices

beforeEach(async () => {
    items = new Map()
    refuse = false
    storage()
    vi.resetModules()
    api = await import('../browserVoice')
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('the stored choices', () => {
    it('keeps a voice and the default apart from no choice, under a versioned text', () => {
        expect(api.browserVoiceFor('a')).toBeNull()
        expect(api.chooseBrowserVoice('a', 'Sam')).toBe(true)
        expect(api.chooseBrowserVoice('b', null)).toBe(true)
        expect(api.browserVoiceFor('a')).toEqual({ voice: 'Sam' })
        expect(api.browserVoiceFor('b')).toEqual({ voice: null })
        expect(JSON.parse(text())).toEqual({ v: 1, voices: [{ for: 'a', use: 'Sam' }, { for: 'b', use: null }] })
        expect(api.browserVoiceUnsaved('a')).toBe(false)
    })

    it('reads the text afresh each time, so a choice made in another tab is seen', () => {
        api.chooseBrowserVoice('a', 'Sam')
        items.set(KEY, '{"v":1,"voices":[{"for":"a","use":"Kim"}]}')
        expect(api.browserVoiceFor('a')).toEqual({ voice: 'Kim' })
    })

    it('holds 64 entries, dropping the oldest and not the smallest, and moves a changed entry last', () => {
        const ids = Array.from({ length: 64 }, (_, index) => String(200 - index))
        for (const id of ids) api.chooseBrowserVoice(id, 'Sam')
        api.chooseBrowserVoice(ids[0], 'Kim')
        api.chooseBrowserVoice('1', 'Sam')
        expect(voices()).toHaveLength(64)
        expect(voices().map((entry) => entry.for)).toEqual([...ids.slice(2), ids[0], '1'])
        expect(api.browserVoiceFor(ids[1])).toBeNull()
    })

    it.each([
        ['text that is not JSON', 'not json {'],
        ['another shape', '{"v":1,"voices":{"a":"Sam"}}'],
        ['a newer version', '{"v":2,"voices":[{"for":"a","use":"Old"}]}'],
    ])('keeps %s byte for byte, reads it as no choice and holds a new choice for the page', (_name, stored) => {
        items.set(KEY, stored)
        expect(api.browserVoiceFor('a')).toBeNull()
        expect(api.chooseBrowserVoice('a', 'Sam')).toBe(false)
        expect(text()).toBe(stored)
        expect(api.browserVoiceFor('a')).toEqual({ voice: 'Sam' })
        expect(api.browserVoiceUnsaved('a')).toBe(true)
    })

    it('ignores and keeps a malformed entry and an unknown member', () => {
        items.set(KEY, '{"v":1,"extra":true,"voices":[{"for":"a","use":5},{"for":"b","use":"Kim","note":"x"},7]}')
        expect(api.browserVoiceFor('a')).toBeNull()
        expect(api.browserVoiceFor('b')).toEqual({ voice: 'Kim' })
        api.chooseBrowserVoice('b', 'Sam')
        expect(JSON.parse(text())).toEqual({ v: 1, extra: true, voices: [{ for: 'a', use: 5 }, 7, { for: 'b', use: 'Sam', note: 'x' }] })
    })

    it('holds the choice for the page without a storage', () => {
        vi.stubGlobal('localStorage', undefined)
        expect(api.browserVoiceFor('a')).toBeNull()
        expect(api.chooseBrowserVoice('a', 'Sam')).toBe(false)
        expect(api.browserVoiceFor('a')).toEqual({ voice: 'Sam' })
    })

    it('holds a refused write for the page, over the older stored choice, until a write succeeds', () => {
        api.chooseBrowserVoice('a', 'Old')
        refuse = true
        expect(api.chooseBrowserVoice('a', null)).toBe(false)
        expect(api.browserVoiceFor('a')).toEqual({ voice: null })
        expect(voices()).toEqual([{ for: 'a', use: 'Old' }])
        refuse = false
        expect(api.chooseBrowserVoice('a', 'Sam')).toBe(true)
        expect(api.browserVoiceUnsaved('a')).toBe(false)
        expect(api.browserVoiceFor('a')).toEqual({ voice: 'Sam' })
    })
})
