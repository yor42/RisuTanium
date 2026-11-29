// @vitest-environment jsdom
// The trigger list in the journal and the restore sheet: its ops journal under 'trigger' and the restore line reverts
// only that list; a range holding a `trigger/<i>/...` text edit is refused as mixed.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { TEXT_TARGET } from 'src/ts/studio/assets/referenceTargets'
import { v1RowTemplate } from 'src/ts/studio/edit/triggerTemplates'
import { parseOwnerRecord, planRevert, type LiveReader, type OwnerRecord } from '../historyModel'
import { createOwnerHistoryService, type ObjBuildResult, type OwnerHistoryService } from '../ownerHistory.svelte'
import { completeObjOps, type ObjFamilyOp } from '../objectListOps'
import { characterOwnerKey, moduleOwnerKey } from '../ownerPhase'
import { createFakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from './studioStoreDoubles'
import { makeCharacter, putCharacter, rows } from './objService.test-helpers'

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

type Row = Record<string, unknown>

const A = characterOwnerKey('A')
const M1 = moduleOwnerKey('M1')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
let service: OwnerHistoryService

const V1 = (name: string): Row => ({ ...(v1RowTemplate() as unknown as Row), comment: name })

async function start(): Promise<void> {
    putCharacter({ ...makeCharacter({ globalLore: rows(2) }), triggerscript: [V1('x')] })
    DBState.db.modules = [{ id: 'M1', name: 'M1', assets: [] }] as unknown as typeof DBState.db.modules
    service = createOwnerHistoryService({
        store: createMemoryStudioStore(),
        claim: createClaimDouble(),
        clock: createFakeClock(),
        pageSession: 'p1',
        getVisitId: () => 'v1',
        registerLeaveFlush: () => () => {},
        openModuleId: () => 'M1',
    })
    await service.whenReady(A)
    await service.whenReady(M1)
}

beforeEach(() => {
    h.marks = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    selIdState.selId = 0
    studioScreen.chaId = 'A'
})

afterEach(() => {
    DBState.db = { characters: [], modules: [] } as unknown as typeof DBState.db
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
})

const appendTrigger = (entry: Row): Parameters<OwnerHistoryService['objEdit']>[1] => (_id, reader) => ({
    ok: true,
    label: { kind: 'obj', list: 'trigger', action: 'add', name: null } as never,
    drafts: [{ op: 'objInsert', list: 'trigger', index: reader.objList?.('trigger')?.length ?? 0, entry: entry as never }],
    coalesceKey: null,
}) satisfies ObjBuildResult

describe('TS23j: trigger ops journal under trigger', () => {
    test('a trigger step and a lore step journal under their own lists; the trigger line reverts only trigger', async () => {
        await start()
        expect(service.objEdit(A, appendTrigger(V1('y')))).toEqual({ ok: true })
        const lore = service.objEdit(A, (_id, reader) => ({
            ok: true,
            label: { kind: 'obj', list: 'lore', action: 'add', name: null } as never,
            drafts: [{ op: 'objInsert', list: 'lore', index: reader.objList?.('lore')?.length ?? 0, entry: { ...(rows(1)[0] as Row), comment: 'new' } as never }],
            coalesceKey: null,
        }))
        expect(lore).toEqual({ ok: true })
        const journal = service.journalForTests(A)
        expect(journal.get('trigger')).toHaveLength(1)
        expect(journal.get('lore')).toHaveLength(1)
        const chars = DBState.db.characters as unknown as { triggerscript: Row[]; globalLore: unknown[] }[]
        const loreAfter = JSON.stringify(chars[0].globalLore)
        expect(service.restore(A, new Set(), { lines: ['trigger'] }).ok).toBe(true)
        expect(chars[0].triggerscript).toEqual([V1('x')])
        expect(JSON.stringify(chars[0].globalLore)).toBe(loreAfter)
    })
})

describe('TS24m: a revert range holding a trigger text edit is refused as mixed', () => {
    function world(list: unknown[]): LiveReader {
        return {
            field: () => ({ had: false }),
            greetings: () => null,
            fmIndex: () => null,
            objList: (name) => (name === 'trigger' ? list : null),
            prop: () => ({ had: false }),
        }
    }

    test('the text target of a trigger effect is a text target, and the revert is refused with kind mixed', () => {
        const target = 'trigger/0/effect/0/code'
        expect(TEXT_TARGET.test(target)).toBe(true)
        const base = [V1('x')]
        const done = completeObjOps([{ op: 'objInsert', list: 'trigger', index: 1, entry: V1('y') as never }], world(base))
        if (!done.ok) throw new Error('completion refused')
        const ops: ObjFamilyOp[] = done.ops
        const key = characterOwnerKey('c1')
        const text = { op: 'textEdit', target, offset: 0, from: '', to: 'x' }
        const step = (id: string, stepOps: unknown[], label: unknown) => ({ id, at: 1, label, ops: stepOps })
        const parsed: OwnerRecord | null = parseOwnerRecord(JSON.parse(JSON.stringify({
            ownerKey: key,
            touchedAt: 1,
            done: [
                step('s1', [], { kind: 'obj', list: 'trigger', action: 'add', name: null }),
                step('s2', ops, { kind: 'obj', list: 'trigger', action: 'add', name: null }),
                step('s3', [text], { kind: 'field', field: 'desc' }),
            ],
            undone: [],
            deleted: [],
            restore: null,
        })), key)
        if (parsed === null) throw new Error('the test record does not parse')
        const live = [V1('x'), V1('y')]
        const before = JSON.stringify(live)
        expect(planRevert(parsed, 's1', world(live))).toEqual({ ok: false, reason: 'precondition', obj: { list: 'trigger', kind: 'mixed' } })
        expect(JSON.stringify(live)).toBe(before)
    })
})
