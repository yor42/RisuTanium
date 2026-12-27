// @vitest-environment jsdom

/** The "Keep my answer" list: script hashes in one localStorage key of this device, empty when absent or unreadable. */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { UI_PREFS_KEYS } from '../../../drive/rtb/sideStoreConfig'
import { keepsPluginAnswer, PLUGIN_KEEP_ANSWER_KEY, reloadPluginKeepAnswer, setKeepsPluginAnswer } from '../pluginKeepAnswer.svelte'

afterEach(() => {
    vi.restoreAllMocks()
    localStorage.removeItem(PLUGIN_KEEP_ANSWER_KEY)
    reloadPluginKeepAnswer()
})

describe('the keep-my-answer list', () => {
    test('is off for every script until it is turned on, and holds after a reload', () => {
        expect(keepsPluginAnswer('a')).toBe(false)
        setKeepsPluginAnswer('a', true)
        reloadPluginKeepAnswer()
        expect(keepsPluginAnswer('a')).toBe(true)
        expect(keepsPluginAnswer('b')).toBe(false)
        setKeepsPluginAnswer('a', false)
        reloadPluginKeepAnswer()
        expect(keepsPluginAnswer('a')).toBe(false)
    })

    test('a write keeps a choice another tab stored meanwhile', () => {
        localStorage.setItem(PLUGIN_KEEP_ANSWER_KEY, '["other"]')
        setKeepsPluginAnswer('a', true)
        expect(JSON.parse(localStorage.getItem(PLUGIN_KEEP_ANSWER_KEY) ?? '')).toEqual(['other', 'a'])
    })

    test.each(['not json', '{}', '"a"', 'null', '[1, null]'])('a stored %s counts as an empty list', (stored) => {
        localStorage.setItem(PLUGIN_KEEP_ANSWER_KEY, stored)
        reloadPluginKeepAnswer()
        expect(keepsPluginAnswer('a')).toBe(false)
        expect(keepsPluginAnswer('1')).toBe(false)
    })

    test('unreadable storage counts as off', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
        reloadPluginKeepAnswer()
        expect(keepsPluginAnswer('a')).toBe(false)
    })

    test('no backup carries the key', () => {
        expect([...UI_PREFS_KEYS]).not.toContain(PLUGIN_KEEP_ANSWER_KEY)
    })
})
