// @vitest-environment jsdom
/**
 * The restore sheet over a preset owner whose restore point holds an OpenRouter pick: the display name follows the model and
 * has no row of its own, while a point that holds the name alone shows it as its own row. Real history service on the memory
 * doubles, real preset adapter over a real `$state` database, real English `language`.
 */
import { flushSync, mount, unmount } from 'svelte'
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

vi.mock('src/ts/alert', () => ({ alertSelect: vi.fn(), alertError: vi.fn() }))
vi.mock('src/ts/alertPrompts', () => ({ pageCovered: () => false }))
vi.mock('src/ts/alertBack', () => ({ closeDialogForBack: vi.fn() }))
vi.mock('src/ts/caughtErrors', () => ({ recordCaughtError: vi.fn() }))
vi.mock('src/ts/process/moduleRefList', () => ({ moduleListOf: () => [] }))

import { languageEnglish } from 'src/lang/en'
import { resetOpenPresetFormForTests } from 'src/ts/studio/edit/openPresetForm.svelte'
import { openrouterPickBuild } from 'src/ts/studio/edit/presetOpenrouterPick'
import { presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../../ts/studio/history/ownerHistory.svelte'
import { resetStudioHistoryAccessorForTests, setStudioHistoryServiceForTests } from '../../ts/studio/history/studioHistoryService.svelte'
import { createFakeClock } from '../../ts/studio/history/tests/historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from '../../ts/studio/history/tests/studioStoreDoubles'
import { DBState } from 'src/ts/stores.svelte'
import StudioRestoreSheet from './StudioRestoreSheet.svelte'

let service: OwnerHistoryService
let ids: string[]
let mounted: { app: ReturnType<typeof mount>; host: HTMLElement }[] = []

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>

beforeEach(() => {
    h.marks = 0
    resetStudioScreenForTests()
    resetOpenPresetFormForTests()
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b')], 0, 'a')
    dbBag().openrouterRequestModel = 'working/model'
    dbBag().openrouterRequestModelName = 'Stale'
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
    setStudioHistoryServiceForTests(service)
})

afterEach(async () => {
    for (const entry of mounted.splice(0)) {
        await unmount(entry.app)
        entry.host.remove()
    }
    resetStudioHistoryAccessorForTests()
    resetStudioScreenForTests()
    resetOpenPresetFormForTests()
})

function openSheet(): void {
    const owner = presetOwnerKey(ids[0])
    studioScreen.open = true
    studioScreen.chaId = 'A'
    studioScreen.selectedOwnerKey = owner
    studioScreen.selectedPresetId = ids[0]
    studioScreen.historyOpen = true
    studioScreen.restoreSheetOpen = true
    const host = document.createElement('div')
    document.body.appendChild(host)
    mounted.push({ app: mount(StudioRestoreSheet, { target: host, props: {} }), host })
    flushSync()
}

const rows = (): { path: string; label: string }[] =>
    [...document.querySelectorAll<HTMLElement>('[data-part="studio-restore-field"]')].map((row) => ({ path: row.dataset.path ?? '', label: row.querySelector('span')?.textContent ?? '' }))

describe('T12: the restore sheet rows of an OpenRouter pick', () => {
    test('a pick of a new model shows the model row only', () => {
        expect(service.sessionEdit(presetOwnerKey(ids[0]), openrouterPickBuild('acme/one', 'Acme One'))).toEqual({ ok: true })
        openSheet()
        expect(rows()).toEqual([{ path: 'presetOpenrouterRequestModel', label: languageEnglish.studioPresetOpenrouterModel }])
    })

    test('T12b: a pick that changes the name alone shows exactly one row, the name as its own row', () => {
        expect(service.sessionEdit(presetOwnerKey(ids[0]), openrouterPickBuild('working/model', 'Renamed'))).toEqual({ ok: true })
        openSheet()
        expect(rows()).toEqual([{ path: 'presetOpenrouterRequestModelName', label: languageEnglish.studioPresetOpenrouterModel }])
    })
})
