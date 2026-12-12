import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../ts/alert', () => ({ alertError: vi.fn() }))

import { alertError } from '../../ts/alert'
import { loadWelcomeFlow } from './loadWelcomeFlow'

beforeEach(() => vi.mocked(alertError).mockClear())

describe('loadWelcomeFlow', () => {
    test('a loaded chunk yields its component without an alert', async () => {
        const component = (() => {}) as never
        await expect(loadWelcomeFlow(async () => ({ default: component }))).resolves.toBe(component)
        expect(alertError).not.toHaveBeenCalled()
    })

    test('a chunk that cannot load reports the error and rethrows so the caller can offer a retry', async () => {
        const failure = new Error('chunk load failed')
        await expect(loadWelcomeFlow(async () => { throw failure })).rejects.toBe(failure)
        expect(alertError).toHaveBeenCalledWith(failure)
    })
})
