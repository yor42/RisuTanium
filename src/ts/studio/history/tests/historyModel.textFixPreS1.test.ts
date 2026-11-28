// @vitest-environment jsdom
// Records written before the prompt text fix rows still load and replay (#733). They name the base paths: an ordinary
// form edit with a base restore key, and a restore point step whose `before` is the absent reading the base row gives
// an absent or non-string value. The service, setters and model are real over the memory store double.
// V2a and V2b are compatibility guards (they pass before and after). V2c is a regression reproducer: on the base the
// redo reads a stored 5 as the absent `before` and overwrites it; with the keep-foreign slot it is refused and writes
// nothing.
import { describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ marks: 0 }))
vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => h.marks }))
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

import { selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { buildFieldEdit, createLiveReader } from 'src/ts/studio/edit/studioSetters'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import type { OwnerRecord } from '../historyModel'
import { createOwnerHistoryService } from '../ownerHistory.svelte'
import { createFakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore, seedOwner } from './studioStoreDoubles'
import { liveCharacter, makeCharacter, putCharacter } from './objService.test-helpers'
import { asPath, preS1RestorePointStep, recordOf, TEXT_FIX_OWNER, textOf } from './textFix.records.test-helpers'

async function open(record: OwnerRecord, stored: unknown) {
    const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    selIdState.selId = 0
    studioScreen.chaId = 'c1'
    putCharacter({ ...makeCharacter(), chaId: 'c1', name: 'Alice', viewScreen: 'none', type: 'character', systemPrompt: stored })
    const shared = new Map<string, string>()
    seedOwner(shared, record, 'w:1')
    const service = createOwnerHistoryService({
        store: createMemoryStudioStore({ shared }),
        claim: createClaimDouble(),
        clock: createFakeClock(1000),
        pageSession: 'p1',
        getVisitId: () => 'v9',
        registerLeaveFlush: () => () => {},
    })
    await service.whenReady(TEXT_FIX_OWNER)
    return { service, value: (): unknown => (liveCharacter() as unknown as Record<string, unknown>).systemPrompt }
}

describe('T733-V2: a record written before the fix rows', () => {
    // A form edit built the way the build before the fix rows built it: the base path and its own restore key.
    function oldEdit(): OwnerRecord {
        const built = buildFieldEdit(asPath('systemPrompt'), 'x', createLiveReader({ character: { systemPrompt: 's0' } as never, chat: null }))
        if (built.ok === false) {
            throw new Error('no edit')
        }
        const step = { id: 'p:1', at: 1, label: built.label, ops: built.ops }
        return recordOf([step], [], { visitId: 'v0', at: 1, fields: { [asPath('systemPrompt')]: { before: textOf('s0'), last: textOf('x') } } })
    }

    test('V2a (guard): an old-path edit with the base restore key undoes, and a restore returns the recorded text', async () => {
        const undone = await open(oldEdit(), 'x')
        expect(undone.service.undo(TEXT_FIX_OWNER)).toMatchObject({ ok: true })
        expect(undone.value()).toBe('s0')

        const restored = await open(oldEdit(), 'x')
        expect(restored.service.restore(TEXT_FIX_OWNER, new Set())).toMatchObject({ ok: true })
        expect(restored.value()).toBe('s0')
    })

    test('V2b (guard): the undo of a restore point step that recorded an absent reading leaves the key, as before', async () => {
        const { service, value } = await open(recordOf([preS1RestorePointStep()]), 's1')
        expect(service.undo(TEXT_FIX_OWNER)).toMatchObject({ ok: true })
        expect(value()).toBe('s1')
    })

    test('V2c: the redo of that step against a stored 5 is refused and writes nothing', async () => {
        const { service, value } = await open(recordOf([], [preS1RestorePointStep()]), 5)
        const marks = h.marks
        expect(service.redo(TEXT_FIX_OWNER)).toEqual({ ok: false, reason: 'precondition' })
        expect(value()).toBe(5)
        expect(h.marks).toBe(marks)
        expect(service.view(TEXT_FIX_OWNER).undone).toHaveLength(1)
    })
})
