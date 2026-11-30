// @vitest-environment jsdom
// The NovelAI parameters, NovelList parameters and NovelAI flags of the preset advanced form through the real history
// service, the real history model and the real preset adapter over a real `$state` database and the real producers.
// Regression reproducers (H-d1; they fail on a staged base where `workingDefault` is dropped from the NovelAI rows or the
// three read-default leaves are modelled as keeps): the first edit of an absent leaf of the active preset is undoable to the
// working default; the three read-default leaves are never deleted by an undo; an inactive own-container absent leaf is
// deleted by its undo; the first write into an absent inactive container is undone to the leaf, keeping the container; a
// foreign `null` or string is restored exactly. Compatibility guards: the redo legs, the flags and the text leaves.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Record<string, unknown> })
    return {
        DBState: state,
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        clearCharEmotionCache: vi.fn(),
    } as unknown as typeof import('src/ts/stores.svelte')
})

vi.mock(import('src/ts/globalApi.svelte'), () => ({
    getSaveMarkCount: () => h.marks,
    downloadFile: vi.fn(),
    saveAsset: vi.fn(),
    readImage: vi.fn(),
}) as unknown as typeof import('src/ts/globalApi.svelte')
)

vi.mock('src/ts/alert', () => ({ alertSelect: vi.fn() }))

import { DBState } from 'src/ts/stores.svelte'
import { changeToPreset, defaultAIN, presetFromWorkingSettings, type Database } from 'src/ts/storage/database.svelte'
import { prebuiltNAIpresets } from 'src/ts/process/templates/templates'
import { readPresetField, presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../ownerHistory.svelte'
import type { OwnerKey } from '../ownerPhase'
import type { SetPath } from '../historyModel'
import { createFakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from './studioStoreDoubles'

// The paths as literals: the reproducer must not depend on anything the change adds besides the rows themselves.
const TOP_K = 'presetNaiTopK' as SetPath
const CFG = 'presetNaiCfgScale' as SetPath
const TAU = 'presetNaiMirostatTau' as SetPath
const LR = 'presetNaiMirostatLr' as SetPath
const STARTER = 'presetNaiStarter' as SetPath
const AIN_TOP_K = 'presetAinTopK' as SetPath
const ADVENTURE = 'presetNaiAdventure' as SetPath

let service: OwnerHistoryService
let ids: string[]
let keys: OwnerKey[]

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const dbNai = (): Record<string, unknown> => dbBag().NAIsettings as Record<string, unknown>
const slotNai = (index: number): Record<string, unknown> => slotBag(index).NAISettings as Record<string, unknown>
const dbAin = (): Record<string, unknown> => dbBag().ainconfig as Record<string, unknown>
const read = (id: string, path: SetPath): unknown => readPresetField(id, path as never)

// Slot 0 is active; slots 1 and 2 are the real producer's copy of the working settings, so each holds its own containers.
function seed(): void {
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b'), presetNamed('C', 'c')], 0, 'a')
    dbBag().NAIsettings = { ...structuredClone(prebuiltNAIpresets), cfg_scale: 1, mirostat_tau: 0, mirostat_lr: 1 }
    dbBag().ainconfig = structuredClone(defaultAIN)
    dbBag().NAIadventure = false
    dbBag().NAIappendName = false
    for (const index of [1, 2]) {
        DBState.db.botPresets[index] = { ...presetFromWorkingSettings(DBState.db as unknown as Database, `P${index}`, ''), id: ids[index] }
    }
    keys = ids.map((id) => presetOwnerKey(id))
}

beforeEach(() => {
    h.marks = 0
    resetStudioScreenForTests()
    seed()
    service = createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }),
        claim: createClaimDouble(),
        clock: createFakeClock(1000),
        pageSession: 'p1',
        getVisitId: () => 'v1',
        getMarkCount: () => h.marks,
        registerLeaveFlush: () => () => {},
        openModuleId: () => 'M1',
    })
})

afterEach(() => {
    resetStudioScreenForTests()
})

const value = (owner: OwnerKey, path: SetPath, next: number | boolean) => {
    const result = service.editValue(owner, path, next, { coalesce: false })
    service.closeOpenStep(owner)
    return result
}

describe('H-d1: an absent NovelAI leaf of the active preset reads its working default, so the first edit is undoable', () => {
    test('the first edit is undone to the default (a present leaf) and redone', () => {
        delete dbNai().topK
        expect(read(ids[0], TOP_K)).toEqual({ had: true, value: 12 })
        expect(value(keys[0], TOP_K, 50)).toEqual({ ok: true })
        expect(dbNai().topK).toBe(50)
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(Object.hasOwn(dbNai(), 'topK')).toBe(true)
        expect(dbNai().topK).toBe(12)
        expect(service.redo(keys[0])).toEqual({ ok: true })
        expect(dbNai().topK).toBe(50)
    })

    test('a NovelList leaf undoes to its default the same way', () => {
        delete dbAin().top_k
        expect(read(ids[0], AIN_TOP_K)).toEqual({ had: true, value: 140 })
        expect(value(keys[0], AIN_TOP_K, 50)).toEqual({ ok: true })
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(dbAin().top_k).toBe(140)
    })

    test('an edit equal to the default is no step and leaves the leaf absent; no read ever writes', () => {
        delete dbNai().topK
        const before = JSON.stringify(DBState.db)
        read(ids[0], TOP_K)
        expect(JSON.stringify(DBState.db)).toBe(before)
        expect(value(keys[0], TOP_K, 12)).toEqual({ ok: true, unchanged: true })
        expect(Object.hasOwn(dbNai(), 'topK')).toBe(false)
        expect(service.view(keys[0]).done).toHaveLength(0)
    })

    test('a text leaf absent reads the empty text and its undo writes the empty text back', () => {
        delete dbNai().starter
        expect(read(ids[0], STARTER)).toEqual({ had: true, value: '' })
        expect(service.editText(keys[0], STARTER, 'begin', 'single')).toEqual({ ok: true })
        service.closeOpenStep(keys[0])
        expect(dbNai().starter).toBe('begin')
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(dbNai().starter).toBe('')
        expect(JSON.stringify(DBState.db.NAIsettings)).not.toContain('undefined')
    })
})

describe('H-d1: the three read-default leaves are never deleted by an undo', () => {
    test('an active container lacking them: the edit is undone to the fill, as a present leaf', () => {
        for (const key of ['cfg_scale', 'mirostat_tau', 'mirostat_lr']) {
            delete dbNai()[key]
        }
        for (const [path, key, fill, next] of [[CFG, 'cfg_scale', 1, 2], [TAU, 'mirostat_tau', 0, 3], [LR, 'mirostat_lr', 1, 0.5]] as const) {
            expect(read(ids[0], path)).toEqual({ had: true, value: fill })
            expect(value(keys[0], path, next)).toEqual({ ok: true })
            expect(dbNai()[key]).toBe(next)
            expect(service.undo(keys[0])).toEqual({ ok: true })
            expect(Object.hasOwn(dbNai(), key), key).toBe(true)
            expect(dbNai()[key], key).toBe(fill)
        }
    })

    test('an inactive own container lacking them: the undo stores the fill and does not delete the key', () => {
        delete slotNai(1).cfg_scale
        expect(read(ids[1], CFG)).toEqual({ had: true, value: 1 })
        expect(value(keys[1], CFG, 2)).toEqual({ ok: true })
        expect(slotNai(1).cfg_scale).toBe(2)
        expect(service.undo(keys[1])).toEqual({ ok: true })
        expect(Object.hasOwn(slotNai(1), 'cfg_scale')).toBe(true)
        expect(slotNai(1).cfg_scale).toBe(1)
        expect(JSON.stringify(slotNai(1))).not.toContain('undefined')
    })
})

describe('H-d1: an inactive own-container absent leaf reads not set and its undo deletes it', () => {
    test('edit, undo and a switch', () => {
        delete slotNai(1).topK
        expect(read(ids[1], TOP_K)).toEqual({ had: false })
        expect(value(keys[1], TOP_K, 50)).toEqual({ ok: true })
        expect(slotNai(1).topK).toBe(50)
        expect(service.undo(keys[1])).toEqual({ ok: true })
        expect(Object.hasOwn(slotNai(1), 'topK')).toBe(false)
        changeToPreset(1)
        expect(dbNai().topK).toBeUndefined()
    })

    test('a step recorded while inactive is refused once the preset is active (the keeps rule), the value unchanged', () => {
        delete slotNai(1).topK
        expect(value(keys[1], TOP_K, 50)).toEqual({ ok: true })
        changeToPreset(1)
        expect(dbNai().topK).toBe(50)
        expect(service.undo(keys[1])).toEqual({ ok: false, reason: 'precondition' })
        expect(dbNai().topK).toBe(50)
    })
})

describe('H-d1: the first write into an absent inactive container is undone to the leaf and keeps the container', () => {
    test('NovelAI block', () => {
        delete slotBag(2).NAISettings
        dbNai().topP = 0.5
        expect(read(ids[2], TOP_K)).toEqual({ had: true, value: 12 })
        expect(value(keys[2], TOP_K, 33)).toEqual({ ok: true })
        expect(slotNai(2).topK).toBe(33)
        expect(service.undo(keys[2])).toEqual({ ok: true })
        expect(slotNai(2).topK).toBe(12)
        expect(slotNai(2).topP, 'the container stays').toBe(0.5)
        expect(service.redo(keys[2])).toEqual({ ok: true })
        expect(slotNai(2).topK).toBe(33)
    })

    test('NovelList block', () => {
        delete slotBag(2).ainconfig
        expect(value(keys[2], AIN_TOP_K, 33)).toEqual({ ok: true })
        expect(service.undo(keys[2])).toEqual({ ok: true })
        const own = slotBag(2).ainconfig as Record<string, unknown>
        expect(own.top_k).toBe(140)
        expect(own.top_p).toBe(0.7)
    })
})

describe('H-d1: a foreign stored value is restored exactly', () => {
    test('a stored null on the active cfg_scale: the edit and its undo put the null back', () => {
        dbNai().cfg_scale = null
        expect(read(ids[0], CFG)).toEqual({ had: 'foreign', value: null })
        expect(value(keys[0], CFG, 2)).toEqual({ ok: true })
        expect(dbNai().cfg_scale).toBe(2)
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(Object.hasOwn(dbNai(), 'cfg_scale')).toBe(true)
        expect(dbNai().cfg_scale).toBeNull()
        expect(service.redo(keys[0])).toEqual({ ok: true })
        expect(dbNai().cfg_scale).toBe(2)
    })

    test('a stored string on an inactive cfg_scale and on a NovelList leaf go back byte for byte', () => {
        slotNai(1).cfg_scale = '1.5'
        expect(value(keys[1], CFG, 2)).toEqual({ ok: true })
        expect(service.undo(keys[1])).toEqual({ ok: true })
        expect(slotNai(1).cfg_scale).toBe('1.5')
        dbAin().top_k = null
        expect(value(keys[0], AIN_TOP_K, 9)).toEqual({ ok: true })
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(dbAin().top_k).toBeNull()
    })

    test('a stored non-boolean flag goes back as it was', () => {
        slotBag(1).NAIadventure = 'yes'
        expect(read(ids[1], ADVENTURE)).toEqual({ had: 'foreign', value: 'yes' })
        expect(value(keys[1], ADVENTURE, true)).toEqual({ ok: true })
        expect(service.undo(keys[1])).toEqual({ ok: true })
        expect(slotBag(1).NAIadventure).toBe('yes')
    })
})

describe('P-d3: a flag absent reads off and its undo deletes the key, never storing undefined', () => {
    test('an inactive slot without the key', () => {
        delete slotBag(1).NAIadventure
        expect(read(ids[1], ADVENTURE)).toEqual({ had: false })
        expect(value(keys[1], ADVENTURE, true)).toEqual({ ok: true })
        expect(slotBag(1).NAIadventure).toBe(true)
        expect(service.undo(keys[1])).toEqual({ ok: true })
        expect(Object.hasOwn(slotBag(1), 'NAIadventure')).toBe(false)
        expect(JSON.stringify(slotBag(1))).not.toContain('undefined')
    })

    test('the active preset', () => {
        delete dbBag().NAIadventure
        expect(value(keys[0], ADVENTURE, true)).toEqual({ ok: true })
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(Object.hasOwn(dbBag(), 'NAIadventure')).toBe(false)
        expect(service.redo(keys[0])).toEqual({ ok: true })
        expect(dbBag().NAIadventure).toBe(true)
    })
})

describe('P-d6: undo and redo across a switch', () => {
    test('an edit of the active leaf, a switch away, then undo and redo on the now inactive preset', () => {
        expect(value(keys[0], TOP_K, 50)).toEqual({ ok: true })
        changeToPreset(1)
        expect(slotNai(0).topK).toBe(50)
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(slotNai(0).topK).toBe(12)
        expect(dbNai().topK, 'the new active preset is untouched').toBe(12)
        expect(service.redo(keys[0])).toEqual({ ok: true })
        expect(slotNai(0).topK).toBe(50)
    })

    test('a cfg_scale edit undone while active, then a switch away, leaves the stored preset without the key', () => {
        const own = JSON.parse(JSON.stringify(dbNai())) as Record<string, unknown>
        for (const key of ['cfg_scale', 'mirostat_tau', 'mirostat_lr']) {
            delete own[key]
        }
        slotBag(0).NAISettings = own
        expect(value(keys[0], CFG, 2)).toEqual({ ok: true })
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(dbNai().cfg_scale).toBe(1)
        changeToPreset(1)
        expect(Object.hasOwn(slotNai(0), 'cfg_scale')).toBe(false)
    })

    test('a cfg_scale edit kept across a switch is undone on the inactive preset to the fill, as a present key', () => {
        expect(value(keys[0], CFG, 2)).toEqual({ ok: true })
        changeToPreset(1)
        expect(slotNai(0).cfg_scale).toBe(2)
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(slotNai(0).cfg_scale).toBe(1)
        expect(service.redo(keys[0])).toEqual({ ok: true })
        expect(slotNai(0).cfg_scale).toBe(2)
    })
})
