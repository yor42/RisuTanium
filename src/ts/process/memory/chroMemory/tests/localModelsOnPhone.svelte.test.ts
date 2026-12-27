// @vitest-environment happy-dom

/** The switch for local embedding models on phones: off unless this device's own storage says on, and without effect elsewhere. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ mobile: true }))
vi.mock('src/ts/platform', () => ({ get isMobile() { return h.mobile } }))

import {
    LOCAL_MODELS_ON_PHONE_KEY, localModelsBlocked, localModelsOnPhoneAllowed, reloadLocalModelsOnPhone, setLocalModelsOnPhoneAllowed,
} from '../localModelsOnPhone.svelte'

function memoryStorage(refuse = false): Storage {
    const values = new Map<string, string>()
    return {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => {
            if (refuse) throw new Error('refused')
            values.set(key, value)
        },
        removeItem: (key: string) => { values.delete(key) },
    } as unknown as Storage
}

beforeEach(() => {
    h.mobile = true
    vi.stubGlobal('localStorage', memoryStorage())
    reloadLocalModelsOnPhone()
})
afterEach(() => { vi.unstubAllGlobals() })

describe('local models on a phone', () => {
    it('are blocked when the value is absent or unknown, and allowed by one stored value of this device', () => {
        expect(localModelsBlocked()).toBe(true)
        localStorage.setItem(LOCAL_MODELS_ON_PHONE_KEY, 'true')
        reloadLocalModelsOnPhone()
        expect(localModelsBlocked()).toBe(true)

        setLocalModelsOnPhoneAllowed(true)
        expect(localStorage.getItem(LOCAL_MODELS_ON_PHONE_KEY)).toBe('1')
        reloadLocalModelsOnPhone()
        expect(localModelsOnPhoneAllowed()).toBe(true)
        expect(localModelsBlocked()).toBe(false)

        setLocalModelsOnPhoneAllowed(false)
        expect(localStorage.getItem(LOCAL_MODELS_ON_PHONE_KEY)).toBeNull()
        expect(localModelsBlocked()).toBe(true)
    })

    it('are never blocked on another device', () => {
        h.mobile = false
        expect(localModelsBlocked()).toBe(false)
    })

    it('stay allowed for the session when storage refuses the choice', () => {
        vi.stubGlobal('localStorage', memoryStorage(true))
        setLocalModelsOnPhoneAllowed(true)
        expect(localModelsBlocked()).toBe(false)
    })
})
