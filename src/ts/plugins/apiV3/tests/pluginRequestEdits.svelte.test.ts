// @vitest-environment jsdom

/** Which plugins may edit guarded requests: a list of its own on this device, off by default, announced on each change. */
import { afterEach, expect, test, vi } from 'vitest'
import { UI_PREFS_KEYS } from '../../../drive/rtb/sideStoreConfig'
import { keepsPluginAnswer, setKeepsPluginAnswer } from '../pluginKeepAnswer.svelte'
import { mayEditGuardedRequests, onInterceptorsChanged, PLUGIN_REQUEST_EDITS_KEY, reloadPluginRequestEdits, setMayEditGuardedRequests } from '../pluginRequestEdits.svelte'

afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    reloadPluginRequestEdits()
})

test('is off until it is turned on, for that script only, and holds after a reload', () => {
    expect(mayEditGuardedRequests('a')).toBe(false)
    setMayEditGuardedRequests('a', true)
    reloadPluginRequestEdits()
    expect(mayEditGuardedRequests('a')).toBe(true)
    expect(mayEditGuardedRequests('b')).toBe(false)
    expect(mayEditGuardedRequests(undefined)).toBe(false)
})

test('"Keep my answer" and this choice do not turn each other on', () => {
    setKeepsPluginAnswer('a', true)
    expect(mayEditGuardedRequests('a')).toBe(false)
    setMayEditGuardedRequests('b', true)
    expect(keepsPluginAnswer('b')).toBe(false)
    setKeepsPluginAnswer('a', false)
})

test('a listener that throws does not stop the choice or the next listener', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const next = vi.fn()
    const stops = [onInterceptorsChanged(() => { throw new Error('boom') }), onInterceptorsChanged(next)]
    setMayEditGuardedRequests('a', true)
    expect(mayEditGuardedRequests('a')).toBe(true)
    expect(next).toHaveBeenCalledTimes(1)
    for (const stop of stops) stop()
})

test('no backup carries the key', () => {
    expect([...UI_PREFS_KEYS]).not.toContain(PLUGIN_REQUEST_EDITS_KEY)
})
