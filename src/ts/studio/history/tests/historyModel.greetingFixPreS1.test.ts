// @vitest-environment jsdom
// Records written before the first message and example message fix rows still load and replay (#980). They name the base
// path: an ordinary form edit with a base restore key, and a restore point step whose `before` is the absent reading the
// base row gives a missing or non-string value. The service, setters and model are real over the memory store double.
// G2a and G2b are compatibility guards (they pass before and after). R4 is a regression reproducer: on the base the redo
// reads a stored 5 as the absent `before` and overwrites it; with the keep-foreign slot it is refused and writes nothing.
// LIM pins the accepted limitation of a pre-fix base restore key whose `before` is absent: restoring now deletes the key.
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
import { ABSENT, GREETING_BASES, GREETING_OWNER, baseOf, greetingRecordOf, preFixRestorePointStep, textOf, type GreetingBase } from './greetingFix.records.test-helpers'

async function open(record: OwnerRecord, base: GreetingBase, stored: unknown) {
    const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    selIdState.selId = 0
    studioScreen.chaId = 'c1'
    putCharacter({ ...makeCharacter(), chaId: 'c1', name: 'Alice', viewScreen: 'none', type: 'character', [base]: stored })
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
    await service.whenReady(GREETING_OWNER)
    return { service, value: (): unknown => (liveCharacter() as unknown as Record<string, unknown>)[base] }
}

describe.each(GREETING_BASES)('a record written before the %s fix row', (base) => {
    // A form edit built the way the build before the fix rows built it: the base path and its own restore key.
    function oldEdit(): OwnerRecord {
        const built = buildFieldEdit(baseOf(base), 'x', createLiveReader({ character: { [base]: 'a' } as never, chat: null }))
        if (built.ok === false) {
            throw new Error('no edit')
        }
        const step = { id: 'p:1', at: 1, label: built.label, ops: built.ops }
        return greetingRecordOf([step], [], { visitId: 'v0', at: 1, fields: { [baseOf(base)]: { before: textOf('a'), last: textOf('x') } } })
    }

    test('G2a (guard): an old-path edit with the base restore key undoes, and a restore returns the recorded text', async () => {
        const undone = await open(oldEdit(), base, 'x')
        expect(undone.service.undo(GREETING_OWNER)).toMatchObject({ ok: true })
        expect(undone.value()).toBe('a')

        const restored = await open(oldEdit(), base, 'x')
        expect(restored.service.restore(GREETING_OWNER, new Set())).toMatchObject({ ok: true })
        expect(restored.value()).toBe('a')
    })

    test('G2b (guard): the undo of a restore point step that recorded an absent reading leaves the value, as before', async () => {
        const { service, value } = await open(greetingRecordOf([preFixRestorePointStep(base)]), base, 's1')
        expect(service.undo(GREETING_OWNER)).toMatchObject({ ok: true })
        expect(value()).toBe('s1')
    })

    test('R4: the redo of that step against a stored 5 is refused and writes nothing', async () => {
        const { service, value } = await open(greetingRecordOf([], [preFixRestorePointStep(base)]), base, 5)
        const marks = h.marks
        expect(service.redo(GREETING_OWNER)).toEqual({ ok: false, reason: 'precondition' })
        expect(value()).toBe(5)
        expect(h.marks).toBe(marks)
        expect(service.view(GREETING_OWNER).undone).toHaveLength(1)
    })

    test('LIM (diagnostic): a base restore key whose before is absent restores as a deletion of the key', async () => {
        const record = greetingRecordOf([], [], { visitId: 'v0', at: 1, fields: { [baseOf(base)]: { before: ABSENT, last: textOf('x') } } })
        const { service, value } = await open(record, base, 'x')
        expect(service.restore(GREETING_OWNER, new Set())).toMatchObject({ ok: true })
        expect(value()).toBeUndefined()
        expect(liveCharacter()).not.toHaveProperty(base)
    })
})
