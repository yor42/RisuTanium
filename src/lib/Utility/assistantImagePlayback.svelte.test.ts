import { afterEach, describe, expect, test } from 'vitest'
import { claimLive, imagesStill } from './assistantImagePlayback.svelte'
import { installMotionPrefs, setLowPower, setReducedMotion } from '../../ts/chatShell/motionPrefs.svelte'

afterEach(() => {
    setLowPower(false)
    setReducedMotion('off')
})

describe('claimLive', () => {
    test('of one tier only the most recent claim is live, and release hands back', () => {
        const a = claimLive(1)
        const b = claimLive(1)
        expect([a.live, b.live]).toEqual([false, true])
        b.release()
        expect(a.live).toBe(true)
        a.release()
    })

    test('release is idempotent', () => {
        const a = claimLive(1)
        const b = claimLive(1)
        b.release()
        b.release()
        expect(a.live).toBe(true)
        a.release()
    })

    test('a tier-1 claim made after a tier-2 claim stays not live; tier 3 beats both', () => {
        const chibi = claimLive(2)
        const face = claimLive(1)
        expect([chibi.live, face.live]).toEqual([true, false])
        const preview = claimLive(3)
        expect([chibi.live, face.live, preview.live]).toEqual([false, false, true])
        preview.release()
        chibi.release()
        expect(face.live).toBe(true)
        face.release()
    })
})

describe('imagesStill', () => {
    test('is true for reduced motion on, system reduced and low power, false otherwise', () => {
        setReducedMotion('off')
        expect(imagesStill()).toBe(false)
        setReducedMotion('on')
        expect(imagesStill()).toBe(true)
        setReducedMotion('off')
        setLowPower(true)
        expect(imagesStill()).toBe(true)
    })

    test('follows the system under the system setting', () => {
        const media = { matches: true, addEventListener: () => { }, removeEventListener: () => { } }
        const dispose = installMotionPrefs({ matchMedia: (() => media) as unknown as Window['matchMedia'], document })
        try {
            setReducedMotion('system')
            expect(imagesStill()).toBe(true)
            setReducedMotion('off')
            expect(imagesStill()).toBe(false)
        } finally {
            dispose()
        }
    })
})
