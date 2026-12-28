// @vitest-environment happy-dom

/**
 * Which busy entries keep the Android screen on, against a fake host object. A passing test says nothing about the native
 * window flag.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetKeepScreenOnForTest } from '../../android/keepScreenOn'
import { inFlightKinds, resetInFlightForTest } from '../inFlightWork'
import { beginBusy, playToneForPageCopy, resetBusyActionsForTest, withBusy, type BusyKind } from './busyActions'

const tone = vi.hoisted(() => vi.fn(() => () => { }))
vi.mock('../../android/restoreTone', () => ({ holdRestoreTone: tone }))

const HOUR_MS = 60 * 60 * 1000
const set = vi.fn<(on: boolean) => void>()
const sent = () => set.mock.calls.map(([on]) => on)

beforeEach(() => {
    vi.useFakeTimers()
    resetKeepScreenOnForTest()
    resetBusyActionsForTest()
    resetInFlightForTest()
    set.mockClear()
    tone.mockClear()
    window.__risuTaniumKeepScreenOn = { set }
})

afterEach(() => {
    window.dispatchEvent(new Event('pagehide'))
    delete window.__risuTaniumKeepScreenOn
    resetBusyActionsForTest()
    resetInFlightForTest()
    vi.useRealTimers()
})

describe('the screen hold of a Sync', () => {
    test('T10 a Sync takes one hold and gives it back once', () => {
        const handle = beginBusy('sync')
        expect(sent()).toEqual([true])
        handle.end()
        handle.end()
        expect(sent()).toEqual([true, false])
    })

    test('T10 it is given back when the work throws', async () => {
        await expect(withBusy('sync', async () => { throw new Error('the run failed') })).rejects.toThrow('the run failed')
        expect(sent()).toEqual([true, false])
    })

    test('T11 nested entries release only after the outer one ends', () => {
        const outer = beginBusy('sync')
        const inner = beginBusy('sync')
        inner.end()
        expect(sent()).toEqual([true])
        outer.end()
        expect(sent()).toEqual([true, false])
    })

    test.each<BusyKind>(['charImage', 'charEmotion', 'groupImage', 'assetAdd', 'imageAdd', 'import', 'export', 'backupSave', 'cleanup', 'hypaBulk', 'mcpWrite', 'themePack', 'skillLibrary'])('T12 %s takes no hold', (kind) => {
        beginBusy(kind).end()
        expect(sent()).toEqual([])
    })

    test('T12 a Sync gets no tone and keeps the two hour busy token', () => {
        const handle = beginBusy('sync')
        playToneForPageCopy(handle)
        expect(tone).not.toHaveBeenCalled()
        vi.advanceTimersByTime(2 * HOUR_MS - 1)
        expect(inFlightKinds()).toEqual(['busy'])
        vi.advanceTimersByTime(2)
        expect(inFlightKinds()).toEqual([])
        handle.end()
    })
})
