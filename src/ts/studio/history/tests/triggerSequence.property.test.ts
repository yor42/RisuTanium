// @vitest-environment jsdom
// Seeded bounded random sequences of trigger edits through the real service: mode switches, tagged row deletes, appends
// and restores from History. With no outside change, no step is ever refused as changed; undoing every step returns the
// starting bytes and redoing every step returns the final bytes; every listed item carries the span of the ops that made it.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { modeTemplate, v1RowTemplate, v2EventTemplate } from 'src/ts/studio/edit/triggerTemplates'
import { liveSpanOf } from 'src/ts/studio/scriptMode'
import { createOwnerHistoryService, type ObjBuildResult, type OwnerHistoryService } from '../ownerHistory.svelte'
import type { ObjDeletedItem, ObjDraft } from '../objectListOps'
import { characterOwnerKey } from '../ownerPhase'
import { createFakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from './studioStoreDoubles'
import { makeCharacter, putCharacter } from './objService.test-helpers'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock('src/ts/globalApi.svelte', () => ({ getSaveMarkCount: () => h.marks }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: { characters: [] } },
        selIdState: { selId: 0 },
        MobileGUI: writable(false),
        settingsOpen: writable(false),
    }
})

type Row = Record<string, unknown>
type Build = Parameters<OwnerHistoryService['objEdit']>[1]

const A = characterOwnerKey('A')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }

beforeEach(() => {
    h.marks = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    selIdState.selId = 0
    studioScreen.chaId = 'A'
})

afterEach(() => {
    DBState.db = { characters: [] } as unknown as typeof DBState.db
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
})

function prng(seed: number): () => number {
    let state = seed >>> 0
    return () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        return state / 0x100000000
    }
}

const live = (): Row[] => (DBState.db.characters as unknown as { triggerscript: Row[] }[])[0].triggerscript
const bytes = (): string => JSON.stringify(live())
const label = (action: string, extra: Record<string, unknown> = {}): never => ({ kind: 'obj', list: 'trigger', action, name: null, ...extra }) as never

function switchTo(mode: 'lua' | 'v2' | 'v1'): Build {
    return (id, reader): ObjBuildResult => {
        const rows = reader.objList?.('trigger') ?? []
        const drafts: ObjDraft[] = []
        for (let index = rows.length - 1; index >= 0; index--) {
            drafts.push({ op: 'objRemove', list: 'trigger', index, deletedId: id, span: 'list' })
        }
        modeTemplate(mode).forEach((row, index) => drafts.push({ op: 'objInsert', list: 'trigger', index, entry: row }))
        return { ok: true, label: label('replace', { name: mode }), drafts, coalesceKey: null }
    }
}

function deleteLast(span: 'v1' | 'v2'): Build {
    return (id, reader): ObjBuildResult => {
        const rows = reader.objList?.('trigger') ?? []
        return { ok: true, label: label('delete', { count: 1 }), drafts: [{ op: 'objRemove', list: 'trigger', index: rows.length - 1, deletedId: id, span }], coalesceKey: null }
    }
}

function appendRow(row: Row): Build {
    return (_id, reader): ObjBuildResult => ({
        ok: true,
        label: label('add'),
        drafts: [{ op: 'objInsert', list: 'trigger', index: reader.objList?.('trigger')?.length ?? 0, entry: row as never }],
        coalesceKey: null,
    })
}

async function run(seed: number): Promise<void> {
    putCharacter({ ...makeCharacter(), triggerscript: modeTemplate('v1').map((row) => ({ ...(row as unknown as Row) })) })
    const service = createOwnerHistoryService({
        store: createMemoryStudioStore(),
        claim: createClaimDouble(),
        clock: createFakeClock(),
        pageSession: `p${seed}`,
        getVisitId: () => 'v1',
        registerLeaveFlush: () => () => {},
    })
    await service.whenReady(A)
    const start = bytes()
    const random = prng(seed)
    const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)]
    const items = (): ObjDeletedItem[] => service.view(A).deleted.filter((item): item is ObjDeletedItem => 'entries' in item)
    for (let i = 0; i < 24; i++) {
        const kind = pick(['switch', 'delete', 'append', 'restore'] as const)
        const before = bytes()
        const modeBefore = liveSpanOf(live())
        let result: { ok: boolean; reason?: string; obj?: { kind?: string } }
        if (kind === 'switch') {
            result = service.objEdit(A, switchTo(pick(['lua', 'v2', 'v1'] as const)))
        } else if (kind === 'delete') {
            const span = liveSpanOf(live())
            if (span === null || live().length < 2) continue
            result = service.objEdit(A, deleteLast(span))
        } else if (kind === 'append') {
            const span = liveSpanOf(live())
            if (span === null) continue
            result = service.objEdit(A, appendRow(span === 'v2' ? (v2EventTemplate() as unknown as Row) : (v1RowTemplate() as unknown as Row)))
        } else {
            const listed = items()
            if (listed.length === 0) continue
            result = service.restoreDeleted(A, pick(listed).id)
        }
        // Without an outside change no step is refused as changed elsewhere; a restore may be refused only on a mode rule or because an identical row now exists.
        if (!result.ok) {
            expect(result.reason, `${seed}/${i}/${kind}`).toBe('precondition')
            expect(['modeDiffers', 'modeWouldChange', 'idTaken'], `${seed}/${i}/${kind}`).toContain(result.obj?.kind)
            expect(bytes()).toBe(before)
        }
        if (kind === 'append' || kind === 'delete') {
            expect(liveSpanOf(live()), `${seed}/${i}/${kind} mode`).toBe(modeBefore)
        }
        for (const item of items()) {
            expect(item.span === 'list' || item.span === 'v1' || item.span === 'v2').toBe(true)
        }
    }
    const final = bytes()
    let undone = 0
    while (service.view(A).done.length > 0) {
        expect(service.undo(A), `${seed} undo ${undone}`).toMatchObject({ ok: true })
        undone += 1
    }
    expect(bytes()).toBe(start)
    for (let i = 0; i < undone; i++) {
        expect(service.redo(A), `${seed} redo ${i}`).toMatchObject({ ok: true })
    }
    expect(bytes()).toBe(final)
}

describe('TS15d: bounded random trigger sequences', () => {
    test.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])('seed %i', async (seed) => {
        await run(seed)
    })
})
