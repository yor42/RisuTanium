// @vitest-environment jsdom
// The overwrite hook of `saveCurrentPreset`: it fires in the REPLACE branch only, with the id of the slot about to be
// replaced, and a throwing handler never breaks the save.
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
    } as unknown as typeof import('../../stores.svelte')
})

vi.mock(import('../../globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}) as unknown as typeof import('../../globalApi.svelte'))

import { DBState } from '../../stores.svelte'
import { changeToPreset, copyPreset, presetFromWorkingSettings, saveCurrentPreset, type Database } from '../database.svelte'
import { realisticDb } from '../../drive/tests/rtb/settingsTestKit'
import { beforeActiveSlotOverwrite, setBeforeActiveSlotOverwrite } from '../presetOverwriteHook'

type Plain = Record<string, unknown>

const asDb = (value: Plain): Database => value as unknown as Database

function makeDb(): Plain {
    const base = realisticDb()
    const first = presetFromWorkingSettings(base, 'A', '')
    first.id = 'id-a'
    first.mainPrompt = 'm0'
    const second = presetFromWorkingSettings(base, 'B', '')
    second.id = 'id-b'
    second.mainPrompt = 'second'
    base.botPresets = [first, second]
    base.botPresetsId = 0
    base.mainPrompt = 'm0'
    return base as unknown as Plain
}

const db = (): Plain => DBState.db as unknown as Plain
const hook = vi.fn<(id: string) => void>()

beforeEach(() => {
    DBState.db = asDb(makeDb())
    hook.mockReset()
    setBeforeActiveSlotOverwrite(hook)
})

afterEach(() => {
    setBeforeActiveSlotOverwrite(null)
    vi.restoreAllMocks()
})

describe('beforeActiveSlotOverwrite', () => {
    test('R11d it fires on a REPLACE with the id of the slot, before the slot is replaced', () => {
        let seen: unknown
        hook.mockImplementation(() => { seen = (db().botPresets as Plain[])[0].mainPrompt })
        db().mainPrompt = 'edited'
        saveCurrentPreset()
        expect(hook).toHaveBeenCalledExactlyOnceWith('id-a')
        expect(seen).toBe('m0')
        expect((db().botPresets as Plain[])[0].mainPrompt).toBe('edited')
    })

    test('R11d it never fires on the -1 return or on the append branch', () => {
        db().botPresetsId = -1
        saveCurrentPreset()
        db().botPresetsId = 7
        saveCurrentPreset()
        expect(hook).not.toHaveBeenCalled()
        expect((db().botPresets as Plain[]).length).toBe(3)
    })

    test('R11 a switch without saving, and a self-switch of nothing that saves, reach it only when they save', () => {
        changeToPreset(1, false)
        expect(hook).not.toHaveBeenCalled()
        changeToPreset(0, false)
        changeToPreset(1)
        expect(hook).toHaveBeenCalledExactlyOnceWith('id-a')
    })

    test('R11d copyPreset reaches it through the save it starts with', () => {
        copyPreset(1)
        expect(hook).toHaveBeenCalledExactlyOnceWith('id-a')
    })

    test('a throwing handler is logged and the save goes on', () => {
        const errors = vi.spyOn(console, 'error').mockImplementation(() => { })
        hook.mockImplementation(() => { throw new Error('boom') })
        db().mainPrompt = 'edited'
        saveCurrentPreset()
        expect(errors).toHaveBeenCalled()
        expect((db().botPresets as Plain[])[0].mainPrompt).toBe('edited')
    })

    test('a slot without a string id calls nothing', () => {
        beforeActiveSlotOverwrite(undefined)
        beforeActiveSlotOverwrite('')
        beforeActiveSlotOverwrite(4)
        expect(hook).not.toHaveBeenCalled()
        delete (db().botPresets as Plain[])[0].id
        saveCurrentPreset()
        expect(hook).not.toHaveBeenCalled()
    })
})
