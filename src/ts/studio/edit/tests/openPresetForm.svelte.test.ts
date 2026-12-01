// The write gate a restore closes on the preset a Studio form has open: it is closed only for the published id, it is
// lifted in a task of its own after the detail cleared, and a publish never lifts it. The preset adapter answers
// `not-selected` and refuses the write while it is closed.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'
import type { WriteOp } from 'src/ts/studio/history/historyModel'

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Record<string, unknown> })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        clearCharEmotionCache: vi.fn(),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte'))

import {
    acknowledgeRestoredPreset,
    clearOpenPresetId,
    openStudioPresetId,
    presetWriteGated,
    publishOpenPresetId,
    resetOpenPresetFormForTests,
    restoredPresetNotice,
    withdrawOpenPresetId,
} from '../openPresetForm.svelte'
import { presetAdapter } from '../presetTarget'
import { presetNamed, seedPresetDb, slotText } from './presetFixture.test-helpers'

const PATH = 'customModuleToggle'
const setOp = (value: string): WriteOp => ({ op: 'set', path: PATH, value: { had: true, value } })
const task = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
    resetOpenPresetFormForTests()
})

afterEach(() => {
    resetOpenPresetFormForTests()
})

describe('the gate', () => {
    test('R15b a withdraw acts only for the published id', () => {
        publishOpenPresetId('p1')
        withdrawOpenPresetId('other')
        expect(presetWriteGated('other')).toBe(false)
        expect(presetWriteGated('p1')).toBe(false)
        expect(restoredPresetNotice()).toBeNull()
        withdrawOpenPresetId('p1')
        expect(presetWriteGated('p1')).toBe(true)
        expect(openStudioPresetId()).toBeNull()
        expect(restoredPresetNotice()).toBe('p1')
    })

    test('R15b publishing null or another id does not lift the gate or clear the notice', async () => {
        const first = publishOpenPresetId('p1')
        withdrawOpenPresetId('p1')
        publishOpenPresetId(null)
        publishOpenPresetId('p2')
        publishOpenPresetId('p1')
        expect(presetWriteGated('p1')).toBe(true)
        expect(restoredPresetNotice()).toBe('p1')
        await task()
        // Nothing scheduled a lift: only a clear of the latest publish or the acknowledgement does.
        expect(presetWriteGated('p1')).toBe(true)
        expect(first).toBeLessThan(publishOpenPresetId('p1'))
    })

    test('R15b the clear of the latest publish schedules the lift, and the lift also clears the notice', async () => {
        const stale = publishOpenPresetId('p1')
        const latest = publishOpenPresetId('p1')
        withdrawOpenPresetId('p1')
        clearOpenPresetId(stale)
        await task()
        expect(presetWriteGated('p1')).toBe(true)
        clearOpenPresetId(latest)
        expect(presetWriteGated('p1')).toBe(true)
        await task()
        expect(presetWriteGated('p1')).toBe(false)
        expect(restoredPresetNotice()).toBeNull()
    })

    test('R15b the acknowledgement clears the notice at once and lifts the gate one task later, not at the ack', async () => {
        publishOpenPresetId('p1')
        withdrawOpenPresetId('p1')
        acknowledgeRestoredPreset()
        expect(restoredPresetNotice()).toBeNull()
        expect(presetWriteGated('p1')).toBe(true)
        await task()
        expect(presetWriteGated('p1')).toBe(false)
    })

    test('a clear with no gate schedules nothing and the published id is dropped', () => {
        const token = publishOpenPresetId('p1')
        clearOpenPresetId(token)
        expect(openStudioPresetId()).toBeNull()
        expect(presetWriteGated('p1')).toBe(false)
    })
})

describe('the preset adapter while the gate is closed', () => {
    test('R15d resolve answers not-selected and write refuses for the gated id only', async () => {
        const ids = seedPresetDb([presetNamed('A', 'a=A'), presetNamed('B', 'b=B')], 0, 'a=A')
        publishOpenPresetId(ids[1])
        withdrawOpenPresetId(ids[1])
        expect(presetAdapter.resolve(ids[1])).toEqual({ ok: false, reason: 'not-selected' })
        expect(presetAdapter.write(ids[1], [setOp('typed after the restore')])).toBe(false)
        expect(slotText(1)).toBe('b=B')
        expect(presetAdapter.resolve(ids[0]).ok).toBe(true)
        expect(presetAdapter.write(ids[0], [setOp('a=live')])).toBe(true)
        acknowledgeRestoredPreset()
        await task()
        expect(presetAdapter.resolve(ids[1]).ok).toBe(true)
        expect(presetAdapter.write(ids[1], [setOp('after the lift')])).toBe(true)
        expect(slotText(1)).toBe('after the lift')
    })
})
