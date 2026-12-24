import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { PageStorageMode } from '../../../ts/storage/pageStorageMode'

const h = vi.hoisted(() => ({ desktop: false, android: false }))

vi.mock('../../../ts/storage/tauriByteTransport', () => ({
    isDesktopTransport: () => h.desktop,
    isAndroidTransport: () => h.android,
}))

import { resetNodeRunnerGateForTests, setNodeRunnerGateForTests } from '../../../ts/process/utility/schedules/nodeRunnerGate'
import { utilityScreenMounts, utilityVisible } from '../utilityGate'

const store2 = { kind: 'store2' } as unknown as PageStorageMode
const other = { kind: 'readonly' } as unknown as PageStorageMode

function platform(desktop: boolean, android: boolean) {
    h.desktop = desktop
    h.android = android
}

describe('utilityVisible', () => {
    test('the desktop app on a store2 page', () => {
        platform(true, false)
        expect(utilityVisible(store2)).toBe(true)
    })

    test('the Android app on a store2 page', () => {
        platform(false, true)
        expect(utilityVisible(store2)).toBe(true)
    })

    test('plain web on a store2 page', () => {
        platform(false, false)
        expect(utilityVisible(store2)).toBe(false)
    })

    describe('T4-4c a Node server page', () => {
        const nodeGlobal = globalThis as typeof globalThis & { __NODE__?: boolean }
        beforeEach(() => {
            platform(false, false)
            nodeGlobal.__NODE__ = true
        })
        afterEach(() => {
            delete nodeGlobal.__NODE__
            resetNodeRunnerGateForTests()
        })

        test('is visible on a store2 page only while the runner gate is open', () => {
            expect(utilityVisible(store2)).toBe(false)
            setNodeRunnerGateForTests(true)
            expect(utilityVisible(store2)).toBe(true)
            expect(utilityVisible(other)).toBe(false)
        })

        test('is hidden with the gate open when the build is not a Node server build', () => {
            setNodeRunnerGateForTests(true)
            delete nodeGlobal.__NODE__
            expect(utilityVisible(store2)).toBe(false)
        })
    })

    test.each([[true, false], [false, true]])('a page that is not store2 (desktop %s, android %s)', (desktop, android) => {
        platform(desktop, android)
        expect(utilityVisible(other)).toBe(false)
    })
})

describe('utilityScreenMounts', () => {
    const base = { selectedCharID: -1, playground: 0, utilityOpen: true, pageMode: store2 }

    test('mounts only with no character, Playground closed, the screen opened and Utility available', () => {
        platform(true, false)
        expect(utilityScreenMounts(base)).toBe(true)
        expect(utilityScreenMounts({ ...base, selectedCharID: 0 })).toBe(false)
        expect(utilityScreenMounts({ ...base, playground: 1 })).toBe(false)
        expect(utilityScreenMounts({ ...base, utilityOpen: false })).toBe(false)
        expect(utilityScreenMounts({ ...base, pageMode: other })).toBe(false)
        platform(false, false)
        expect(utilityScreenMounts(base)).toBe(false)
    })
})
