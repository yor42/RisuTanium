// @vitest-environment jsdom

/**
 * T1: the device preference of the startup resume. Guard class for a new parser: only the exact string `on` reads on,
 * every other value (and a throwing storage) reads off, and a read never writes.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { readStartupResume, STARTUP_RESUME_KEY, writeStartupResume } from '../startupResumePref'

beforeEach(() => {
    localStorage.clear()
})

afterEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
})

describe('startup resume preference', () => {
    test('absent reads off and is not written by the read', () => {
        expect(readStartupResume()).toBe(false)
        expect(localStorage.getItem(STARTUP_RESUME_KEY)).toBeNull()
    })

    test('K16: only the exact string on reads on; other values read off and stay as stored', () => {
        for (const stored of ['true', '1', 'ON', 'On', 'yes', ' on', 'off', '', '{"on":true}']) {
            localStorage.setItem(STARTUP_RESUME_KEY, stored)
            expect(readStartupResume()).toBe(false)
            expect(localStorage.getItem(STARTUP_RESUME_KEY)).toBe(stored)
        }
        localStorage.setItem(STARTUP_RESUME_KEY, 'on')
        expect(readStartupResume()).toBe(true)
    })

    test('write on stores on, write off removes the key, and the value survives a fresh read', () => {
        writeStartupResume(true)
        expect(localStorage.getItem(STARTUP_RESUME_KEY)).toBe('on')
        expect(readStartupResume()).toBe(true)
        writeStartupResume(false)
        expect(localStorage.getItem(STARTUP_RESUME_KEY)).toBeNull()
        expect(readStartupResume()).toBe(false)
    })

    test('throwing storage reads off and a failed write does not throw', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
        vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('blocked') })
        expect(readStartupResume()).toBe(false)
        expect(() => writeStartupResume(true)).not.toThrow()
        expect(() => writeStartupResume(false)).not.toThrow()
    })
})
