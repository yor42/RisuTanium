// @vitest-environment jsdom
// The prompt text fix rows beside the asset merge (#733). A revert across a merge stores one net `set` of the text
// beside the merge's row ops; that `set` names the fix path, and the replay rules that hold a step whole when its rows
// cannot replay (and that list a text left in place as `notRestored`) must still treat it as a text op of the
// step. Models come from `buildMergePreview` over the live character; the service, model and setters are real over the
// memory store double.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { groupDuplicates } from 'src/ts/studio/assets/duplicateGroups'
import { DEFAULT_SETTINGS, groupRow } from 'src/ts/studio/assets/assetFixtures.test-helpers'
import { buildMergePreview } from 'src/ts/studio/assets/mergePreview'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import type { SurvivorDeps } from '../../edit/assetSetters'
import { createOwnerHistoryService, type OwnerHistoryService } from '../ownerHistory.svelte'
import { characterOwnerKey } from '../ownerPhase'
import { createFakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from './studioStoreDoubles'
import { DEPTH_SLOT } from './depthPromptFix.records.test-helpers'
import { fixOf } from './textFix.records.test-helpers'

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

type Row = [string, string, string]

interface LiveCharacter {
    chaId: string
    desc: string
    exampleMessage: string
    alternateGreetings: string[]
    globalLore: { key: string; content: string }[]
    chats: { id: string; note: string; fmIndex?: number }[]
    chatPage: number
    additionalAssets: Row[]
    emotionImages: [string, string][]
    systemPrompt?: string
    replaceGlobalNote?: string
    depth_prompt?: { depth: number; prompt?: string }
}

const SMILE: Row = ['smile', 'assets/smile.png', 'png']
const WAVE: Row = ['wave', 'assets/wave.png', 'png']
const GRIN: Row = ['grin', 'assets/smile.png', 'png']

const SYS = 'sys {{image::grin}} end'
const SYS_MERGED = 'sys {{image::smile}} end'

const A = characterOwnerKey('A')
const byPathOnly: SurvivorDeps = { hashOf: () => undefined }
const live = (): LiveCharacter => (DBState.db.characters as unknown as LiveCharacter[])[0]
const snapshot = (): string => JSON.stringify(DBState.db.characters)
const rowNames = (): string[] => live().additionalAssets.map((row) => row[0])

function putCharacter(over: Partial<LiveCharacter> = {}): void {
    const character: LiveCharacter = {
        chaId: 'A',
        desc: 'd0',
        exampleMessage: 'ex0',
        alternateGreetings: [],
        globalLore: [],
        chats: [{ id: 'c1', note: '', fmIndex: -1 }],
        chatPage: 0,
        additionalAssets: [[...SMILE], [...WAVE], [...GRIN]],
        emotionImages: [],
        ...over,
    }
    DBState.db.characters = [character] as unknown as typeof DBState.db.characters
}

function modelOf() {
    const source = live()
    const group = groupDuplicates(source.additionalAssets.map((row, index) => groupRow(row[0], row[1], index)))
        .find((candidate) => candidate.cls === 'sameFileDifferentNames' && ['smile', 'grin'].every((name) => candidate.rows.some((row) => row.name === name)))
    if (!group) {
        throw new Error('no candidate group')
    }
    return buildMergePreview({ kind: 'character', source }, 'asset', group, 'smile', [], DEFAULT_SETTINGS)
}

let service: OwnerHistoryService
let clock: ReturnType<typeof createFakeClock>
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }

beforeEach(() => {
    h.marks = 0
    tracker.character.length = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    selIdState.selId = 0
    studioScreen.chaId = 'A'
    clock = createFakeClock()
    service = createOwnerHistoryService({
        store: createMemoryStudioStore(),
        claim: createClaimDouble(),
        clock,
        pageSession: 'p1',
        getVisitId: () => 'v1',
        registerLeaveFlush: () => () => {},
        openModuleId: () => null,
    })
})

afterEach(() => {
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
})

// A desc step, then a merge that rewrites the system prompt; `base` is the desc step. The revert of `base` holds the
// merge's row insert and the net system prompt `set`.
async function mergedAboveBase(): Promise<string> {
    putCharacter({ systemPrompt: SYS })
    await service.whenReady(A)
    expect(service.editField(A, 'desc', 'd1').ok).toBe(true)
    const base = service.view(A).done[0].id
    expect(service.assetMerge(A, modelOf(), byPathOnly).ok).toBe(true)
    expect(live().systemPrompt).toBe(SYS_MERGED)
    return base
}

describe('T733-ROWS: a revert step that crossed a merge holds the row ops and a set of the fix path', () => {
    test('the revert step holds the asset row insert beside a `set` of the system prompt fix path', async () => {
        const base = await mergedAboveBase()
        expect(service.revertTo(A, base)).toMatchObject({ ok: true })
        expect(live().systemPrompt).toBe(SYS)
        const ops = service.view(A).done.at(-1)?.ops ?? []
        expect(ops.some((op) => op.op === 'assetRowInsert')).toBe(true)
        expect(ops.filter((op) => op.op === 'set').map((op) => (op as { path: string }).path)).toEqual([fixOf('systemPrompt')])
    })

    test('ROWS-t: the undo of that revert applies the rows, skips a text changed elsewhere and lists it as not restored', async () => {
        const base = await mergedAboveBase()
        expect(service.revertTo(A, base)).toMatchObject({ ok: true })
        live().systemPrompt = 'edited elsewhere'

        expect(service.undo(A)).toEqual({ ok: true, skipped: 1, notRestored: ['systemPrompt'] })

        expect(live().systemPrompt).toBe('edited elsewhere')
        expect(rowNames()).toEqual(['smile', 'wave'])
    })

    test('ROWS-i: the undo of that revert is refused whole when a row was changed elsewhere, and writes nothing', async () => {
        const base = await mergedAboveBase()
        expect(service.revertTo(A, base)).toMatchObject({ ok: true })
        // A second row of the reverted name: the undo's row removal no longer meets the count it recorded.
        live().additionalAssets.push([...GRIN])
        const before = snapshot()
        const marks = h.marks

        expect(service.undo(A)).toEqual({ ok: false, reason: 'precondition' })

        expect(snapshot()).toBe(before)
        expect(h.marks).toBe(marks)
        expect(live().systemPrompt).toBe(SYS)
    })

    test('ROWS-ii: the redo of that revert is refused whole when its row insert no longer fits, and writes nothing', async () => {
        const base = await mergedAboveBase()
        expect(service.revertTo(A, base)).toMatchObject({ ok: true })
        expect(service.undo(A)).toEqual({ ok: true })
        expect(live().systemPrompt).toBe(SYS_MERGED)
        live().additionalAssets.splice(1, 1)
        const before = snapshot()
        const marks = h.marks

        expect(service.redo(A)).toEqual({ ok: false, reason: 'precondition' })

        expect(snapshot()).toBe(before)
        expect(h.marks).toBe(marks)
    })

    test('ROWS-iii: a later revert leaves that revert step whole when its rows cannot go back, and does not revert its text', async () => {
        const base = await mergedAboveBase()
        const merge = service.view(A).done[1].id
        expect(service.revertTo(A, base)).toMatchObject({ ok: true })
        expect(service.editField(A, 'exampleMessage', 'ex1').ok).toBe(true)
        live().additionalAssets.unshift(['x', 'assets/x.png', 'png'])

        expect(service.revertTo(A, merge)).toMatchObject({ ok: true })

        expect(live().exampleMessage).toBe('ex0')
        expect(live().systemPrompt).toBe(SYS)
        expect(rowNames()).toEqual(['x', 'smile', 'wave', 'grin'])
    })
})

describe('T733-MIX: form edits through the fix path and a merge on one field stay consistent', () => {
    test('undo all, redo all, revert and the undo of the revert over replaceGlobalNote', async () => {
        putCharacter()
        await service.whenReady(A)
        expect(service.editText(A, fixOf('replaceGlobalNote'), 'x {{image::grin}}', 'single')).toEqual({ ok: true })
        clock.tick(60_000)
        const first = service.view(A).done[0].id
        expect(service.assetMerge(A, modelOf(), byPathOnly).ok).toBe(true)
        expect(live().replaceGlobalNote).toBe('x {{image::smile}}')
        clock.tick(60_000)
        expect(service.editText(A, fixOf('replaceGlobalNote'), 'x {{image::smile}} y', 'single')).toEqual({ ok: true })
        const MERGED_TYPED = 'x {{image::smile}} y'

        for (let step = 0; step < 3; step += 1) {
            expect(service.undo(A)).toEqual({ ok: true })
        }
        expect(live()).not.toHaveProperty('replaceGlobalNote')
        expect(rowNames()).toEqual(['smile', 'wave', 'grin'])
        for (let step = 0; step < 3; step += 1) {
            expect(service.redo(A)).toEqual({ ok: true })
        }
        expect(live().replaceGlobalNote).toBe(MERGED_TYPED)
        expect(rowNames()).toEqual(['smile', 'wave'])

        expect(service.revertTo(A, first)).toMatchObject({ ok: true })
        expect(live().replaceGlobalNote).toBe('x {{image::grin}}')
        expect(rowNames()).toEqual(['smile', 'wave', 'grin'])

        expect(service.undo(A)).toEqual({ ok: true })
        expect(live().replaceGlobalNote).toBe(MERGED_TYPED)
        expect(rowNames()).toEqual(['smile', 'wave'])
    })
})

describe('R6: depth prompt edits through the fix path and a merge on depth_prompt/prompt stay consistent', () => {
    // Regression reproducer (#979): on the base the first edit over `{depth: 3}` is refused `precondition`.
    test('undo all, redo all, revert and the undo of the revert from a container with no prompt key', async () => {
        putCharacter({ depth_prompt: { depth: 3 } })
        await service.whenReady(A)
        expect(service.editText(A, DEPTH_SLOT, 'x {{image::grin}}', 'single')).toEqual({ ok: true })
        clock.tick(60_000)
        const first = service.view(A).done[0].id
        expect(service.assetMerge(A, modelOf(), byPathOnly).ok).toBe(true)
        expect(live().depth_prompt).toStrictEqual({ depth: 3, prompt: 'x {{image::smile}}' })
        clock.tick(60_000)
        expect(service.editText(A, DEPTH_SLOT, 'x {{image::smile}} y', 'single')).toEqual({ ok: true })
        const MERGED_TYPED = { depth: 3, prompt: 'x {{image::smile}} y' }

        for (let step = 0; step < 3; step += 1) {
            expect(service.undo(A)).toEqual({ ok: true })
        }
        expect(live().depth_prompt).toStrictEqual({ depth: 3 })
        expect(rowNames()).toEqual(['smile', 'wave', 'grin'])
        for (let step = 0; step < 3; step += 1) {
            expect(service.redo(A)).toEqual({ ok: true })
        }
        expect(live().depth_prompt).toStrictEqual(MERGED_TYPED)
        expect(rowNames()).toEqual(['smile', 'wave'])

        expect(service.revertTo(A, first)).toMatchObject({ ok: true })
        expect(live().depth_prompt).toStrictEqual({ depth: 3, prompt: 'x {{image::grin}}' })
        expect(rowNames()).toEqual(['smile', 'wave', 'grin'])

        expect(service.undo(A)).toEqual({ ok: true })
        expect(live().depth_prompt).toStrictEqual(MERGED_TYPED)
        expect(rowNames()).toEqual(['smile', 'wave'])
    })

    // The alias `set` names `depth_prompt/prompt` as a text target, so the revert's replay rules treat it as a text op.
    test('ROWS-t analogue: the undo of a revert across an alias edit and a merge lists a prompt changed elsewhere as not restored', async () => {
        putCharacter({ depth_prompt: { depth: 3 } })
        await service.whenReady(A)
        expect(service.editField(A, 'desc', 'd1').ok).toBe(true)
        const base = service.view(A).done[0].id
        clock.tick(60_000)
        expect(service.editText(A, DEPTH_SLOT, 'x {{image::grin}}', 'single')).toEqual({ ok: true })
        clock.tick(60_000)
        expect(service.assetMerge(A, modelOf(), byPathOnly).ok).toBe(true)
        expect(service.revertTo(A, base)).toMatchObject({ ok: true })
        expect(live().depth_prompt).toStrictEqual({ depth: 3 })
        expect(rowNames()).toEqual(['smile', 'wave', 'grin'])
        live().depth_prompt = { depth: 3, prompt: 'edited elsewhere' }

        expect(service.undo(A)).toEqual({ ok: true, skipped: 1, notRestored: ['depth_prompt/prompt'] })

        expect(live().depth_prompt).toStrictEqual({ depth: 3, prompt: 'edited elsewhere' })
        expect(rowNames()).toEqual(['smile', 'wave'])
    })
})
