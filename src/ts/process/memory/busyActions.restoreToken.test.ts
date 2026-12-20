import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { inFlightKinds, resetInFlightForTest } from '../inFlightWork'
import { beginBusy } from './busyActions'

vi.mock('../../android/keepScreenOn', () => ({ holdKeepScreenOn: () => () => { } }))

const HOUR_MS = 60 * 60 * 1000

beforeEach(() => {
    vi.useFakeTimers()
    resetInFlightForTest()
})

afterEach(() => {
    resetInFlightForTest()
    vi.useRealTimers()
})

describe('the in-flight token of a busy entry', () => {
    // Regression reproducer: on the base a backup load held a 2 h 'busy' token, so a long restore dropped its notice.
    test('a backup load is a restore token that outlives two hours', () => {
        const handle = beginBusy('backupLoad')
        expect(inFlightKinds()).toEqual(['restore'])

        vi.advanceTimersByTime(3 * HOUR_MS)
        expect(inFlightKinds()).toEqual(['restore'])

        handle.end()
        expect(inFlightKinds()).toEqual([])
    })

    test('the restore token still ends itself at its own ceiling', () => {
        beginBusy('backupLoad')
        vi.advanceTimersByTime(24 * HOUR_MS + 1)
        expect(inFlightKinds()).toEqual([])
    })

    // Compatibility guard: passes before and after.
    test('every other kind keeps the two hour busy token', () => {
        beginBusy('import')
        vi.advanceTimersByTime(2 * HOUR_MS - 1)
        expect(inFlightKinds()).toEqual(['busy'])
        vi.advanceTimersByTime(2)
        expect(inFlightKinds()).toEqual([])
    })
})
