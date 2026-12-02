// @vitest-environment jsdom
// A1: a session owner (a preset) never reaches the list writers: the reset draft is refused as a precondition and
// nothing is written.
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
}) as unknown as typeof import('src/ts/globalApi.svelte'))

vi.mock('src/ts/alert', () => ({ alertSelect: vi.fn() }))

import { DBState } from 'src/ts/stores.svelte'
import { presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../ownerHistory.svelte'
import type { OwnerKey } from '../ownerPhase'
import { createFakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from './studioStoreDoubles'

type Build = Parameters<OwnerHistoryService['objEdit']>[1]

let service: OwnerHistoryService
let key: OwnerKey

beforeEach(() => {
    h.marks = 0
    resetStudioScreenForTests()
    const ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b')], 0, 'a')
    key = presetOwnerKey(ids[1])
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

describe('A1: a session owner never reaches the list writers', () => {
    test.each(['trigger', 'regex', 'lore'] as const)('a reset of the %s list on a preset is refused as a precondition and writes nothing', (list) => {
        const reset: Build = () => ({ ok: true, label: { kind: 'obj', list, action: 'reset', name: null }, drafts: [{ op: 'objListSet', list, after: [] }], coalesceKey: null })
        const before = JSON.stringify(DBState.db.botPresets)
        expect(service.objEdit(key, reset)).toMatchObject({ ok: false, reason: 'precondition' })
        expect(JSON.stringify(DBState.db.botPresets)).toBe(before)
        expect(service.view(key).done).toHaveLength(0)
    })
})