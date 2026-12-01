// @vitest-environment jsdom
// Compatibility guard (passes before and after #980): the bytes the real history writer produced before the first message
// and example message fix rows (`fixtures/storeBytes.pre980.golden.json`, taken from the base) still load, their base
// restore keys fold onto the slots (asserted through `restoreSlotOf`), and a restore returns the recorded first message
// and example message. The fixture is the real producer's output for one edit per registered field, an undo, a restore
// point and a greeting add and delete.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { restoreSlotOf } from '../fieldAccess'
import { createOwnerHistoryService } from '../ownerHistory.svelte'
import { characterOwnerKey } from '../ownerPhase'
import { createFakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from './studioStoreDoubles'
import { EX_BASE, FM_BASE } from './greetingFix.records.test-helpers'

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

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'storeBytes.pre980.golden.json')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
const A = characterOwnerKey('A')

beforeEach(() => {
    h.marks = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    // The live character as the recorded session left it: every field edited, the greeting list as the undo left it.
    DBState.db.characters = [
        {
            chaId: 'A',
            name: 'A',
            desc: 'd1',
            firstMessage: 'f1',
            exampleMessage: 'e1',
            customModuleToggle: 't1',
            hideChatIcon: true,
            risutanium_render_when_complete: true,
            alternateGreetings: ['g0', 'g1', 'g2', ''],
            chats: [{ id: 'c1', note: 'n0', fmIndex: 2 }],
            chatPage: 0,
        },
    ] as unknown as typeof DBState.db.characters
    selIdState.selId = 0
    studioScreen.chaId = 'A'
})

afterEach(() => {
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
})

describe('G5: the pre-#980 golden bytes load and restore through the slots', () => {
    test('the stored restore point names the base paths, which fold onto the slots, and a restore returns f0 and e0', async () => {
        const entries = JSON.parse(readFileSync(FIXTURE, 'utf8')) as [string, string][]
        const shared = new Map<string, string>(entries)
        const service = createOwnerHistoryService({
            store: createMemoryStudioStore({ shared, pageSession: 'p1' }),
            claim: createClaimDouble(),
            clock: createFakeClock(1000),
            pageSession: 'p1',
            getVisitId: () => 'v1',
            registerLeaveFlush: () => () => {},
            openModuleId: () => null,
        })
        await service.whenReady(A)

        const fields = service.view(A).restore?.fields ?? {}
        expect(Object.keys(fields)).toContain(restoreSlotOf(FM_BASE))
        expect(Object.keys(fields)).toContain(restoreSlotOf(EX_BASE))
        expect(service.view(A).done.length).toBeGreaterThan(0)

        expect(service.restore(A, new Set(['alternateGreetings']))).toMatchObject({ ok: true })
        const live = DBState.db.characters[0] as unknown as Record<string, unknown>
        expect(live.firstMessage).toBe('f0')
        expect(live.exampleMessage).toBe('e0')
    })
})
