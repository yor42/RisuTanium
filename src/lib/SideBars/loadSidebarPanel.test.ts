import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../ts/alert', () => ({ alertError: vi.fn() }))

import { alertError } from '../../ts/alert'
import { loadSidebarPanel } from './loadSidebarPanel'

beforeEach(() => vi.mocked(alertError).mockClear())

describe('loadSidebarPanel', () => {
    test('a loaded chunk yields its component and does not close the panel', async () => {
        const component = (() => {}) as never
        const close = vi.fn()
        await expect(loadSidebarPanel(async () => ({ default: component }), close)).resolves.toBe(component)
        expect(close).not.toHaveBeenCalled()
        expect(alertError).not.toHaveBeenCalled()
    })

    test('a chunk that cannot load closes the panel, reports the error and rethrows', async () => {
        const failure = new Error('chunk load failed')
        const close = vi.fn()
        await expect(loadSidebarPanel(async () => { throw failure }, close)).rejects.toBe(failure)
        expect(close).toHaveBeenCalledTimes(1)
        expect(alertError).toHaveBeenCalledWith(failure)
    })
})
