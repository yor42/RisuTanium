// A Studio edit of the ACTIVE preset lands in the working settings, never in the slot, so the slot follows only through the
// per-pass slot sync (#150). The edit and a second write that restores the value are both made through the adapter (no history service is involved); the sync copies each into the slot,
// and no other slot changes.
import { flushSync } from 'svelte'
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

import { resetPresetSlotSyncForTests, syncActivePresetSlot, watchActivePreset } from 'src/ts/storage/presetSlotSync.svelte'
import { presetAdapter } from '../presetTarget'
import { presetNamed, seedPresetDb, slotText } from './presetFixture.test-helpers'

const PATH = 'customModuleToggle'

function setOp(value: string): WriteOp {
    return { op: 'set', path: PATH, value: { had: true, value } }
}

let ids: string[]
let stop: (() => void) | null = null

beforeEach(() => {
    resetPresetSlotSyncForTests()
    ids = seedPresetDb([presetNamed('A', 'a=A'), presetNamed('B', 'b=B')], 0, 'a=A')
    stop = $effect.root(() => { watchActivePreset() })
    flushSync()
})

afterEach(() => {
    stop?.()
    stop = null
    resetPresetSlotSyncForTests()
})

describe('the active preset follows a Studio edit into its slot', () => {
    test('T2 the edit, then a second write restoring the value, each reach the slot at the next pass; the other preset is untouched', () => {
        const [a] = ids
        expect(presetAdapter.write(a, [setOp('a=edited')])).toBe(true)
        expect(slotText(0)).toBe('a=A')
        syncActivePresetSlot()
        expect(slotText(0)).toBe('a=edited')
        expect(slotText(1)).toBe('b=B')
        expect(presetAdapter.write(a, [setOp('a=A')])).toBe(true)
        syncActivePresetSlot()
        expect(slotText(0)).toBe('a=A')
        expect(slotText(1)).toBe('b=B')
    })

    test('T2 an edit of an inactive preset is its own slot write and the sync leaves it as it is', () => {
        const [, b] = ids
        expect(presetAdapter.write(b, [setOp('b=edited')])).toBe(true)
        syncActivePresetSlot()
        expect(slotText(1)).toBe('b=edited')
        expect(slotText(0)).toBe('a=A')
    })
})
