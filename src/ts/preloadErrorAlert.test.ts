// @vitest-environment node

import { afterEach, describe, expect, test, vi } from 'vitest'
import { installPreloadErrorAlert } from './preloadErrorAlert'

const MESSAGE = 'The server has been updated or the network connection has been lost. Please refresh the page.'

// Built like Vite's handlePreloadError: a cancelable event carrying the failed import's error as `payload`.
function preloadEvent(): Event {
    const event = new Event('vite:preloadError', { cancelable: true })
    Object.assign(event, { payload: new Error('Failed to fetch dynamically imported module') })
    return event
}

afterEach(() => {
    vi.restoreAllMocks()
})

describe('preload error alert', () => {
    // Regression reproducer: fails on a listener without the once flag (show called twice).
    test('P1 two preload errors show one alert and log both', () => {
        const target = new EventTarget()
        const show = vi.fn()
        const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
        installPreloadErrorAlert(target, show)
        target.dispatchEvent(preloadEvent())
        target.dispatchEvent(preloadEvent())
        expect(show).toHaveBeenCalledTimes(1)
        expect(show).toHaveBeenCalledWith(MESSAGE)
        expect(logged).toHaveBeenCalledTimes(2)
    })

    // Compatibility guard (passes before and after): Vite rethrows only when the event is not default-prevented.
    test('P2 the event is never default-prevented', () => {
        const target = new EventTarget()
        vi.spyOn(console, 'error').mockImplementation(() => undefined)
        installPreloadErrorAlert(target, vi.fn())
        for (let i = 0; i < 2; i++) {
            const event = preloadEvent()
            expect(target.dispatchEvent(event)).toBe(true)
            expect(event.defaultPrevented).toBe(false)
        }
    })
})