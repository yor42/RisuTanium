import { get } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../ts/alert', () => ({ alertError: vi.fn() }))

import { alertError } from '../../ts/alert'
import { loadUtilityScreen } from './loadUtilityScreen'
import { utilityOpen } from './utilityGate'

beforeEach(() => {
    vi.mocked(alertError).mockClear()
    utilityOpen.set(true)
})

describe('loadUtilityScreen', () => {
    test('a loaded chunk yields its component and leaves the screen open', async () => {
        const component = (() => {}) as never
        await expect(loadUtilityScreen(async () => ({ default: component }))).resolves.toBe(component)
        expect(get(utilityOpen)).toBe(true)
        expect(alertError).not.toHaveBeenCalled()
    })

    test('a chunk that cannot load closes the screen, reports the error and rethrows', async () => {
        const failure = new Error('chunk load failed')
        await expect(loadUtilityScreen(async () => { throw failure })).rejects.toBe(failure)
        expect(get(utilityOpen)).toBe(false)
        expect(alertError).toHaveBeenCalledWith(failure)
    })
})
