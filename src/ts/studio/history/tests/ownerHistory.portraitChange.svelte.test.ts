// @vitest-environment jsdom
// The `onPortraitChange` dependency of the history service: called once, with the owner, after a portrait intent that landed and
// changed the main image (add, make main, remove main). Removing an alternate, a refused intent, Undo and Redo never call it.
// The real model and writer run over a live character that is a `$state` proxy; the setup is that of
// ownerHistory.portrait.svelte.test.ts. All rows are new-rule tests with no pre-fix base; each is accepted by the named mutant it fails.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../ownerHistory.svelte'
import { characterOwnerKey, type OwnerKey } from '../ownerPhase'
import { createFakeClock, drainMicrotasks } from './historyTestKit.test-helpers'
import { createClaimDouble } from './studioStoreDoubles'
import { createControlStudioStore } from './studioStoreControlDouble'

vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => 0 }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: { characters: [], modules: [] } },
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
        clearCharEmotionCache: () => {},
    }
})

const hash = (letter: string): string => `assets/${letter.repeat(64)}.png`
const M = hash('m')
const N = hash('n')
const P = hash('p')
const Q = hash('q')
const ROW_P = { type: 'icon', name: 'iconx', uri: P, ext: 'png' }
const ROW_Q = { type: 'x-risu-asset', name: 'second', uri: Q, ext: 'png' }

interface LiveCharacter {
    chaId: string
    desc: string
    alternateGreetings: string[]
    chats: { id: string; note: string; fmIndex: number }[]
    chatPage: number
    image?: string
    ccAssets?: { type: string; uri: string; name: string; ext: string }[]
}

function makeCharacter(over: Partial<LiveCharacter> = {}): LiveCharacter {
    const character = $state<LiveCharacter>({
        chaId: 'A',
        desc: 'd0',
        alternateGreetings: [],
        chats: [{ id: 'c1', note: '', fmIndex: 0 }],
        chatPage: 0,
        image: M,
        ccAssets: [{ ...ROW_P }, { ...ROW_Q }],
        ...over,
    })
    return character
}

const A = characterOwnerKey('A')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
const onPortraitChange = vi.fn<(owner: OwnerKey) => void>()

function open(withDep = true): OwnerHistoryService {
    return createOwnerHistoryService({
        store: createControlStudioStore({}),
        claim: createClaimDouble(),
        clock: createFakeClock(),
        pageSession: 'p1',
        getVisitId: () => 'v1',
        registerLeaveFlush: () => () => {},
        ...(withDep ? { onPortraitChange } : {}),
    })
}

let service: OwnerHistoryService

beforeEach(async () => {
    onPortraitChange.mockClear()
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => {} })
    resetStudioScreenForTests()
    DBState.db.characters = [makeCharacter()] as unknown as typeof DBState.db.characters
    selIdState.selId = 0
    studioScreen.chaId = 'A'
    service = open()
    await service.whenReady(A)
})

afterEach(() => {
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
})

describe('onPortraitChange', () => {
    test('T3-N8: add, make main and remove main each call it once with the owner', () => {
        expect(service.portraitAdd(A, N, {}).ok).toBe(true)
        expect(onPortraitChange).toHaveBeenCalledTimes(1)
        expect(onPortraitChange).toHaveBeenLastCalledWith(A)

        expect(service.portraitMakeMain(A, 1).ok).toBe(true)
        expect(onPortraitChange).toHaveBeenCalledTimes(2)

        expect(service.portraitRemove(A, 'main').ok).toBe(true)
        expect(onPortraitChange).toHaveBeenCalledTimes(3)
        expect(onPortraitChange.mock.calls.every(([owner]) => owner === A)).toBe(true)
    })

    test('T3-N8: removing an alternate, a refused intent, Undo and Redo never call it', async () => {
        expect(service.portraitRemove(A, 1).ok).toBe(true)
        expect(service.portraitMakeMain(A, 9)).toEqual({ ok: false, reason: 'precondition' })
        expect(service.portraitRemove(A, 7)).toEqual({ ok: false, reason: 'precondition' })
        expect(onPortraitChange).not.toHaveBeenCalled()

        expect(service.portraitAdd(A, N, {}).ok).toBe(true)
        expect(onPortraitChange).toHaveBeenCalledTimes(1)
        expect(service.undo(A).ok).toBe(true)
        expect(service.redo(A).ok).toBe(true)
        await drainMicrotasks()
        expect(onPortraitChange, 'only the add itself called it').toHaveBeenCalledTimes(1)
    })

    test('T3-N8: a service built without the dep changes the portrait as before', async () => {
        service = open(false)
        await service.whenReady(A)

        expect(service.portraitAdd(A, N, {}).ok).toBe(true)
        expect((DBState.db.characters as unknown as LiveCharacter[])[0].image).toBe(N)
        expect(onPortraitChange).not.toHaveBeenCalled()
    })
})
