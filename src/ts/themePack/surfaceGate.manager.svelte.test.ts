/**
 * T1.4 (regression reproducer): the manager covers chat and Home like Studio does, so no pack sheet of either is on under
 * it. At the base `screenMasked` takes no manager flag, so `screenMasked('home', { managerOpen: true })` is false there.
 * The 'studio' and 'settings' masks are untouched by the flag (guard rows).
 */
import { describe, expect, test } from 'vitest'
import { screenMasked } from './surfaceGate.svelte'

const closed = { settingsOpen: false, studioOpen: false }

describe('screenMasked with the manager open', () => {
    test('T1.4: home and chat are masked while the manager is open', () => {
        expect(screenMasked('home', { ...closed, managerOpen: true })).toBe(true)
        expect(screenMasked('chat', { ...closed, managerOpen: true })).toBe(true)
    })

    test('guard: with the manager closed or absent they are not masked', () => {
        expect(screenMasked('home', { ...closed, managerOpen: false })).toBe(false)
        expect(screenMasked('home', closed)).toBe(false)
        expect(screenMasked('chat', closed)).toBe(false)
    })

    test('TT.4u (reproducer): the manager sheet is on while the manager is open and nothing covers it, and off while it is closed', () => {
        expect(screenMasked('manager', { ...closed, managerOpen: true })).toBe(false)
        expect(screenMasked('manager', { ...closed, managerOpen: false })).toBe(true)
        expect(screenMasked('manager', closed)).toBe(true)
    })

    test('TT.4g (guard, passes at the base): Settings or Studio over the open manager masks its sheet', () => {
        expect(screenMasked('manager', { settingsOpen: true, studioOpen: false, managerOpen: true })).toBe(true)
        expect(screenMasked('manager', { settingsOpen: false, studioOpen: true, managerOpen: true })).toBe(true)
    })

    test('guard: the studio and settings masks do not read the manager flag', () => {
        expect(screenMasked('studio', { ...closed, managerOpen: true })).toBe(true)
        expect(screenMasked('studio', { settingsOpen: false, studioOpen: true, managerOpen: true })).toBe(false)
        expect(screenMasked('settings', { ...closed, managerOpen: true })).toBe(true)
    })
})
