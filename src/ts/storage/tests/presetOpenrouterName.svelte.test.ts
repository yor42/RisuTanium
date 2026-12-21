// @vitest-environment jsdom
// The OpenRouter model display name travels with the preset's model: `setPreset` applies the preset's name when the
// preset holds both fields, clears the name when the preset replaces the model without one, and keeps it otherwise;
// the builder stores it. The name write is unconditional, which `PRESET_RECORD_FIELDS` (pinned to `setPreset` in
// ffRecords.test.ts) requires. (c) and (d) are compatibility guards that pass before and after; the others are
// reproducers.
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

vi.mock(import('../../stores.svelte'), () => {
    const state = $state({ db: {} as unknown })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        clearCharEmotionCache: vi.fn(),
    } as unknown as typeof import('../../stores.svelte')
})

vi.mock(import('../../globalApi.svelte'), () => ({
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}) as unknown as typeof import('../../globalApi.svelte'))

import { DBState } from '../../stores.svelte'
import {
    changeToPreset, presetFromWorkingSettings, saveCurrentPreset, setPreset, type Database, type WorkingPresetSource, type botPreset,
} from '../database.svelte'
import { seedPresetDb, presetNamed } from '../../studio/edit/tests/presetFixture.test-helpers'

type Plain = Record<string, unknown>

const asDb = (value: Plain): Database => value as unknown as Database
const asWorking = (value: Plain): WorkingPresetSource => value as unknown as WorkingPresetSource
const asPreset = (value: Plain): botPreset => value as unknown as botPreset

/** A working database that setPreset can write to: only the fields the function reads before it writes. */
function workingWith(model: string, name: string): Plain {
    return { NAIsettings: {}, openrouterRequestModel: model, openrouterRequestModelName: name }
}

function applied(working: Plain, preset: Plain): Plain {
    setPreset(asDb(working), asPreset({ name: 'p', ...preset }))
    return working
}

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
})

describe('setPreset and the OpenRouter model name', () => {
    test('T2a the same model with a preset name applies the name', () => {
        const db = applied(workingWith('or/a', 'Old'), { openrouterRequestModel: 'or/a', openrouterRequestModelName: 'Preset name' })
        expect(db.openrouterRequestModelName).toBe('Preset name')
        expect(db.openrouterRequestModel).toBe('or/a')
    })

    test('T2b a different model without a preset name clears the name', () => {
        const db = applied(workingWith('or/a', 'Old'), { openrouterRequestModel: 'or/b' })
        expect(db.openrouterRequestModelName).toBe('')
        expect(db.openrouterRequestModel).toBe('or/b')
    })

    // compatibility guard: passes before and after
    test('T2c the same model without a preset name keeps the name', () => {
        const db = applied(workingWith('or/a', 'Old'), { openrouterRequestModel: 'or/a' })
        expect(db.openrouterRequestModelName).toBe('Old')
    })

    // compatibility guard: passes before and after
    test('T2d a preset without a model keeps the model and the name', () => {
        const db = applied(workingWith('or/a', 'Old'), {})
        expect(db.openrouterRequestModel).toBe('or/a')
        expect(db.openrouterRequestModelName).toBe('Old')
    })

    test('T2d(ii) a preset name without a preset model is not applied to the kept model', () => {
        const db = applied(workingWith('or/a', 'Old'), { openrouterRequestModelName: 'Orphan' })
        expect(db.openrouterRequestModelName).toBe('Old')
    })

    test('T2d(iii) a null preset model keeps the model, so a preset name is not applied to it', () => {
        const db = applied(workingWith('or/a', 'Old'), { openrouterRequestModel: null, openrouterRequestModelName: 'Orphan' })
        expect(db.openrouterRequestModel).toBe('or/a')
        expect(db.openrouterRequestModelName).toBe('Old')
    })
})

describe('the builder and a switch', () => {
    test('T2e the builder stores the working name', () => {
        const preset = presetFromWorkingSettings(asWorking(workingWith('or/a', 'Shown name')), 'P', '')
        expect(preset.openrouterRequestModelName).toBe('Shown name')
        expect(preset.openrouterRequestModel).toBe('or/a')
    })

    test('T2e(ii) saveCurrentPreset stores the working name in the active slot', () => {
        seedPresetDb([presetNamed('A'), presetNamed('B')], 0)
        const db = DBState.db as unknown as Plain
        db.openrouterRequestModel = 'or/a'
        db.openrouterRequestModelName = 'Name A'
        saveCurrentPreset()
        expect((DBState.db.botPresets[0] as botPreset).openrouterRequestModelName).toBe('Name A')
    })

    test('T2f switching A, B, A restores each preset name', () => {
        seedPresetDb([presetNamed('A'), presetNamed('B')], 0)
        const db = DBState.db as unknown as Plain
        db.openrouterRequestModel = 'or/a'
        db.openrouterRequestModelName = 'Name A'
        changeToPreset(1)
        db.openrouterRequestModel = 'or/b'
        db.openrouterRequestModelName = 'Name B'
        changeToPreset(0)
        expect(db.openrouterRequestModel).toBe('or/a')
        expect(db.openrouterRequestModelName).toBe('Name A')
        changeToPreset(1)
        expect(db.openrouterRequestModel).toBe('or/b')
        expect(db.openrouterRequestModelName).toBe('Name B')
    })
})
