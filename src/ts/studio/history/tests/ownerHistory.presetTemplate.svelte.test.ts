// @vitest-environment jsdom
// The preset prompt template list through the real history service, the real history model and the real preset adapter
// over a real `$state` database and the real `changeToPreset`: each list operation is one whole-list step that undo puts
// back exactly, a recorded list never aliases the live array, entries and fields the form never offers are carried as
// stored, only the enabling switch creates the list, the write marks the save, a gated preset is refused, and the session
// history of a 100-item template stays within a measured heap bound.
import { appendFileSync } from 'node:fs'
import * as v8 from 'node:v8'
import * as vm from 'node:vm'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi, type Mock } from 'vitest'
import { writable } from 'svelte/store'
import type { toSaveType } from 'src/ts/storage/risuSave'

v8.setFlagsFromString('--expose-gc')
const gc = vm.runInNewContext('gc') as () => void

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
import { changeToPreset, presetFromWorkingSettings, type Database } from 'src/ts/storage/database.svelte'
import { setBeforeInactivePresetWrite } from 'src/ts/storage/presetOverwriteHook'
import { registerDbChangeEffects } from 'src/ts/storage/dbChangeEffects.svelte'
import { rebaselineActivePreset, syncActivePresetSlot } from 'src/ts/storage/presetSlotSync.svelte'
import { publishOpenPresetId, resetOpenPresetFormForTests, withdrawOpenPresetId } from 'src/ts/studio/edit/openPresetForm.svelte'
import { presetAdapter, presetOwnerKey, readPresetField } from 'src/ts/studio/edit/presetTarget'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import { templateAdd, templateEdit, templateEnableEdit, templateMove, templateRemove, templateSetFields, TEMPLATE_PATH } from 'src/ts/studio/edit/promptTemplateOps'
import { changedFieldTarget } from 'src/ts/studio/historyFocus'
import { readOwnerFields } from 'src/ts/studio/ownerFields'
import { resetStudioScreenForTests } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../ownerHistory.svelte'
import { COALESCE_MS, type WriteOp } from '../historyModel'
import type { PromptTemplateEntry } from '../fieldAccess'
import type { OwnerKey } from '../ownerPhase'
import { createFakeClock, type FakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from './studioStoreDoubles'

let service: OwnerHistoryService
let clock: FakeClock
let ids: string[]
let keys: OwnerKey[]

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const plain = (text: string, role = 'system'): PromptTemplateEntry => ({ type: 'plain', type2: 'normal', text, role })
const textOfItem = (list: unknown, index: number): unknown => (list as Record<string, unknown>[])[index].text

function build(): void {
    clock = createFakeClock(1000)
    service = createOwnerHistoryService({
        store: createMemoryStudioStore({ pageSession: 'p1' }),
        claim: createClaimDouble(),
        clock,
        pageSession: 'p1',
        getVisitId: () => 'v1',
        getMarkCount: () => h.marks,
        registerLeaveFlush: () => () => {},
        openModuleId: () => 'M1',
    })
}

// Preset 0 is active. Presets 0 and 1 hold a template; preset 2 holds none.
function seed(): void {
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b'), presetNamed('C', 'c')], 0, 'a')
    keys = ids.map((id) => presetOwnerKey(id))
    dbBag().promptTemplate = [plain('a0'), plain('a1')]
    slotBag(1).promptTemplate = [plain('b0'), plain('b1')]
    delete slotBag(2).promptTemplate
}

beforeEach(() => {
    h.marks = 0
    resetStudioScreenForTests()
    resetOpenPresetFormForTests()
    seed()
    build()
})

afterEach(() => {
    resetStudioScreenForTests()
    resetOpenPresetFormForTests()
})

const readList = (index: number): unknown => {
    const read = readPresetField(ids[index], 'presetPromptTemplate')
    return read.had === true ? read.value : undefined
}

function edit(owner: OwnerKey, compute: Parameters<typeof templateEdit>[0]) {
    const result = service.sessionEdit(owner, templateEdit(compute))
    service.closeOpenStep(owner)
    return result
}

// A field write the way a card does it: the guard runs on the live list, then the whole list goes through `editField`.
function editText(owner: OwnerKey, id: string, index: number, text: string, coalesceKey?: string | null) {
    const read = readPresetField(id, 'presetPromptTemplate')
    if (read.had !== true || !Array.isArray(read.value)) {
        throw new Error('no list')
    }
    const result = templateSetFields(read.value, index, read.value[index], { text })
    if (result.ok === false) {
        return result
    }
    return service.editField(owner, TEMPLATE_PATH, result.list, coalesceKey === undefined ? {} : { coalesceKey })
}

describe('T-a2: routing by the live copy', () => {
    test('an edit of an inactive preset writes only its slot; switching applies it', () => {
        expect(edit(keys[1], (list) => templateAdd(list, 'jailbreak'))).toEqual({ ok: true })
        expect((slotBag(1).promptTemplate as unknown[]).length).toBe(3)
        expect((dbBag().promptTemplate as unknown[]).length).toBe(2)
        changeToPreset(1)
        expect((dbBag().promptTemplate as unknown[]).length).toBe(3)
    })

    test('an edit of the active preset writes db.promptTemplate and survives a switch round trip', () => {
        expect(edit(keys[0], (list) => templateRemove(list, 0, list[0]))).toEqual({ ok: true })
        expect(dbBag().promptTemplate).toEqual([plain('a1')])
        changeToPreset(1)
        changeToPreset(0)
        expect(dbBag().promptTemplate).toEqual([plain('a1')])
    })

    test('an undo after another preset became active writes the slot only; an undo of a step recorded while inactive writes the working copy', () => {
        expect(edit(keys[0], (list) => templateAdd(list, 'plain'))).toEqual({ ok: true })
        expect(edit(keys[1], (list) => templateAdd(list, 'plain'))).toEqual({ ok: true })
        changeToPreset(1)
        const working = JSON.stringify(dbBag().promptTemplate)
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(JSON.stringify(dbBag().promptTemplate)).toBe(working)
        expect((slotBag(0).promptTemplate as unknown[]).length).toBe(2)
        // Preset 1 became active after its step was recorded while inactive: the undo writes the working copy.
        expect(service.undo(keys[1])).toEqual({ ok: true })
        expect((dbBag().promptTemplate as unknown[]).length).toBe(2)
    })
})

describe('T-a3: a recorded list never aliases the live list', () => {
    test('an outside in-place edit of the live list makes the undo refuse, and reverting it lets the undo land', () => {
        expect(edit(keys[0], (list) => templateAdd(list, 'plain'))).toEqual({ ok: true })
        const live = dbBag().promptTemplate as Record<string, unknown>[]
        live[0].text = 'outside'
        expect(service.undo(keys[0])).toMatchObject({ ok: false, reason: 'precondition' })
        live[0].text = 'a0'
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(dbBag().promptTemplate).toEqual([plain('a0'), plain('a1')])
    })

    test('the reading is a copy: changing it never changes the stored list', () => {
        const read = readPresetField(ids[0], 'presetPromptTemplate')
        expect(read.had).toBe(true)
        if (read.had === true && Array.isArray(read.value)) {
            ;(read.value[0] as Record<string, unknown>).text = 'changed'
        }
        expect(textOfItem(dbBag().promptTemplate, 0)).toBe('a0')
    })
})

describe('T-a4: values the form never writes are carried as stored', () => {
    const odd = (): PromptTemplateEntry[] => [
        plain('first'),
        plain('second'),
        { type: 'chat', rangeStart: 0, rangeEnd: '7', stale: { nested: [1] } },
        { type: 'plain', type2: 'sideways', text: 'kept', role: 'narrator' },
        { type: 'cache', name: 'c', depth: 1, role: 'char', innerFormat: null },
        null,
        true,
        [1, 2, 3],
        'text',
        { type: 'mystery', payload: { deep: [1, { a: 2 }] } },
    ]

    test('an edit, its undo and its redo land on a list holding unknown and legacy values, and the stored list is each side recorded', () => {
        dbBag().promptTemplate = odd()
        const before = JSON.stringify(dbBag().promptTemplate)
        expect(editText(keys[0], ids[0], 0, 'changed', null)).toEqual({ ok: true })
        service.closeOpenStep(keys[0])
        const after = JSON.stringify(dbBag().promptTemplate)
        expect(after).not.toBe(before)
        expect(JSON.parse(after).slice(1)).toEqual(JSON.parse(before).slice(1))
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(JSON.stringify(dbBag().promptTemplate)).toBe(before)
        expect(service.redo(keys[0])).toEqual({ ok: true })
        expect(JSON.stringify(dbBag().promptTemplate)).toBe(after)
    })

    test('a move, a remove and an undo carry non-object entries and unknown objects unchanged', () => {
        dbBag().promptTemplate = odd()
        const before = JSON.stringify(dbBag().promptTemplate)
        expect(edit(keys[0], (list) => templateMove(list, 0, 9, list[0]))).toEqual({ ok: true })
        expect(edit(keys[0], (list) => templateRemove(list, 9, list[9]))).toEqual({ ok: true })
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(JSON.stringify(dbBag().promptTemplate)).toBe(before)
    })

    test('a top-level NaN and a hole read as null, and an edit of another item, its undo and its redo land', () => {
        const holey: unknown[] = [plain('x'), Number.NaN, plain('y')]
        holey[5] = plain('z')
        dbBag().promptTemplate = holey
        const read = readPresetField(ids[0], 'presetPromptTemplate')
        expect(read.had === true && Array.isArray(read.value) ? [read.value[1], read.value[3], 3 in read.value] : null).toEqual([null, null, true])
        expect(editText(keys[0], ids[0], 0, 'edited', null)).toEqual({ ok: true })
        service.closeOpenStep(keys[0])
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(service.redo(keys[0])).toEqual({ ok: true })
        expect(textOfItem(readList(0), 0)).toBe('edited')
    })

    test('compatibility: a stored template with unknown roles, a string rangeEnd, non-object entries and unknown keys is byte-identical through a read and an unrelated edit', () => {
        dbBag().promptTemplate = odd()
        const stored = JSON.stringify(odd())
        expect(JSON.stringify(readList(0))).toBe(stored)
        expect(editText(keys[0], ids[0], 0, 'first, edited', null)).toEqual({ ok: true })
        expect(JSON.stringify((dbBag().promptTemplate as unknown[]).slice(1))).toBe(JSON.stringify(odd().slice(1)))
        expect(editText(keys[0], ids[0], 0, 'first', null)).toEqual({ ok: true })
        expect(JSON.stringify(dbBag().promptTemplate)).toBe(stored)
        expect(edit(keys[0], (list) => templateAdd(list, 'plain'))).toEqual({ ok: true })
        expect(JSON.stringify((dbBag().promptTemplate as unknown[]).slice(0, 10))).toBe(stored)
    })
})

describe('T-a5: the history focus never picks a template that did not change', () => {
    test('an undo of the bias of a preset holding a template of object entries focuses the bias', () => {
        slotBag(1).bias = [['t', 1]]
        expect(service.editField(keys[1], 'presetBias', [['t', 2]], { coalesceKey: null })).toEqual({ ok: true })
        service.closeOpenStep(keys[1])
        const before = readOwnerFields(keys[1])
        expect(service.undo(keys[1])).toEqual({ ok: true })
        const after = readOwnerFields(keys[1])
        if (before === null || after === null) {
            throw new Error('no fields')
        }
        expect(changedFieldTarget(before, after)).toEqual({ kind: 'presetBias' })
        expect(changedFieldTarget(after, after)).toBeNull()
        // Two separate reads hold separate object entries: only the deep comparison finds the template unchanged.
        const again = readOwnerFields(keys[1])
        if (again === null) {
            throw new Error('no fields')
        }
        expect(changedFieldTarget(after, again)).toBeNull()
    })
})

describe('T-a7: only the enabling switch creates the list', () => {
    test('a bare edit of a preset with no template, a null template or a string is refused and writes nothing', () => {
        for (const stored of [undefined, null, 'text']) {
            if (stored === undefined) {
                delete slotBag(2).promptTemplate
            } else {
                slotBag(2).promptTemplate = stored
            }
            const before = JSON.stringify(slotBag(2).promptTemplate ?? null)
            expect(service.editField(keys[2], TEMPLATE_PATH, [plain('x')], { coalesceKey: null })).toMatchObject({ ok: false, reason: 'precondition' })
            expect(JSON.stringify(slotBag(2).promptTemplate ?? null)).toBe(before)
            expect(service.view(keys[2]).done).toHaveLength(0)
        }
    })

    test('the switch writes an empty list as one step and its undo writes null on a slot and on the working copy', () => {
        slotBag(2).promptTemplate = null
        expect(service.sessionEdit(keys[2], templateEnableEdit())).toEqual({ ok: true })
        service.closeOpenStep(keys[2])
        expect(slotBag(2).promptTemplate).toEqual([])
        expect(service.view(keys[2]).done).toHaveLength(1)
        expect(service.undo(keys[2])).toEqual({ ok: true })
        expect(slotBag(2).promptTemplate).toBeNull()
        dbBag().promptTemplate = null
        expect(service.sessionEdit(keys[0], templateEnableEdit())).toEqual({ ok: true })
        service.closeOpenStep(keys[0])
        expect(dbBag().promptTemplate).toEqual([])
        expect(service.undo(keys[0])).toEqual({ ok: true })
        expect(dbBag().promptTemplate).toBeNull()
    })

    test('the switch is refused while the preset already holds a list', () => {
        expect(service.sessionEdit(keys[1], templateEnableEdit())).toMatchObject({ ok: false, reason: 'precondition' })
    })
})

describe('T-a8: add, remove and move are steps of their own', () => {
    test('add, remove and move never coalesce within the coalesce window', () => {
        expect(service.sessionEdit(keys[1], templateEdit((list) => templateAdd(list, 'chatML')))).toEqual({ ok: true })
        expect(service.sessionEdit(keys[1], templateEdit((list) => templateMove(list, 2, 0, list[2])))).toEqual({ ok: true })
        expect(service.sessionEdit(keys[1], templateEdit((list) => templateRemove(list, 0, list[0])))).toEqual({ ok: true })
        expect(service.view(keys[1]).done).toHaveLength(3)
        expect(slotBag(1).promptTemplate).toEqual([plain('b0'), plain('b1')])
    })
})

function makeTracker(): toSaveType {
    return { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
}

describe('T-a9: a template write marks the save through the real change effects', () => {
    let tracker: toSaveType
    let markChanged: Mock<(markDirty: boolean) => void>
    let cleanup: (() => void) | undefined

    beforeEach(() => {
        Object.assign(dbBag(), { modules: [], loadouts: [], plugins: [], pluginCustomStorage: {} })
        for (const index of [1, 2]) {
            DBState.db.botPresets[index] = { ...presetFromWorkingSettings(DBState.db as unknown as Database, `P${index}`, ''), id: ids[index] }
        }
        tracker = makeTracker()
        markChanged = vi.fn()
        cleanup = $effect.root(() => {
            registerDbChangeEffects({ tracker, markChanged })
        })
        flushSync()
        tracker.botPreset = false
        markChanged.mockClear()
    })

    afterEach(() => {
        cleanup?.()
        cleanup = undefined
    })

    const setOp = (value: PromptTemplateEntry[]): WriteOp => ({ op: 'set', path: TEMPLATE_PATH, value: { had: true, value } })

    test('the working list marks a save, a second write too', () => {
        expect(presetAdapter.write(ids[0], [setOp([plain('one')])])).toBe(true)
        flushSync()
        expect(markChanged).toHaveBeenCalled()
        markChanged.mockClear()
        expect(presetAdapter.write(ids[0], [setOp([plain('one'), plain('two')])])).toBe(true)
        flushSync()
        expect(markChanged).toHaveBeenCalled()
    })

    test('a slot list sets the preset flag, also when the slot held none', () => {
        delete (DBState.db.botPresets[1] as unknown as Record<string, unknown>).promptTemplate
        tracker.botPreset = false
        expect(presetAdapter.write(ids[1], [setOp([plain('one')])])).toBe(true)
        flushSync()
        expect(tracker.botPreset).toBe(true)
    })
})

describe('T-a10: the write gate and the restore point', () => {
    test('while the preset is gated every template write is refused and writes nothing', () => {
        publishOpenPresetId(ids[1])
        withdrawOpenPresetId(ids[1])
        const before = JSON.stringify(slotBag(1).promptTemplate)
        const result = service.sessionEdit(keys[1], templateEdit((list) => templateAdd(list, 'plain')))
        expect(result.ok).toBe(false)
        expect(editText(keys[1], ids[1], 0, 'typed', null).ok).toBe(false)
        expect(JSON.stringify(slotBag(1).promptTemplate)).toBe(before)
    })

    test('the first template write into an inactive preset calls the restore-point hook once with the slot as it was', () => {
        const seen: { id: unknown; slot: string }[] = []
        setBeforeInactivePresetWrite((id, slot) => { seen.push({ id, slot: JSON.stringify(slot) }) })
        try {
            const before = JSON.stringify(slotBag(1))
            expect(edit(keys[1], (list) => templateAdd(list, 'plain'))).toEqual({ ok: true })
            expect(seen).toEqual([{ id: ids[1], slot: before }])
            // A write into the active preset needs no restore point.
            expect(edit(keys[0], (list) => templateAdd(list, 'plain'))).toEqual({ ok: true })
            expect(seen).toHaveLength(1)
        } finally {
            setBeforeInactivePresetWrite(null)
        }
    })
})

// ---------------------------------------------------------------- T-a6: the session history of a 100-item template
const MIB = 1024 * 1024
const ITEMS = 100
const EDITS = 200
const BOUND = 12 * MIB

function heap(): number {
    for (let pass = 0; pass < 4; pass++) {
        gc()
    }
    return process.memoryUsage().heapUsed
}

// A fresh 2000-char ASCII text, built by join so it is a flat string of its own.
const bigText = (seed: number): string => Array.from({ length: 2000 }, (_, at) => String.fromCharCode(97 + ((seed * 7 + at) % 26))).join('')

function memoryItems(): PromptTemplateEntry[] {
    return Array.from({ length: ITEMS }, (_, at): PromptTemplateEntry => {
        const text = bigText(at)
        return at % 3 === 0 ? { type: 'plain', type2: 'normal', text, role: 'system' } : at % 3 === 1 ? { type: 'persona', innerFormat: text, role2: 'system' } : { type: 'authornote', defaultText: text, innerFormat: null, role2: 'system' }
    })
}

// Every edit replaces one item's text through the live reading, as a card does, and the clock passes the coalesce window
// between edits so each edit is a step of its own. Returns the list as it stood after edit 100.
function runEdits(owner: OwnerKey, id: string, sync: () => void): unknown {
    let afterHundred: unknown = null
    for (let edit = 0; edit < EDITS; edit++) {
        const read = readPresetField(id, 'presetPromptTemplate')
        if (read.had !== true || !Array.isArray(read.value)) {
            throw new Error('no list')
        }
        const at = edit % ITEMS
        const item = read.value[at] as Record<string, unknown>
        const key = typeof item.text === 'string' ? 'text' : typeof item.innerFormat === 'string' ? 'innerFormat' : 'defaultText'
        const next = read.value.map((entry, position) => (position === at ? { ...(entry as Record<string, unknown>), [key]: bigText(1000 + edit) } : entry))
        expect(service.editField(owner, TEMPLATE_PATH, next as PromptTemplateEntry[], { coalesceKey: null })).toEqual({ ok: true })
        sync()
        if (edit === 99) {
            afterHundred = structuredClone(readList(id === ids[0] ? 0 : 1))
        }
        clock.tick(COALESCE_MS + 1)
    }
    return afterHundred
}

// The measured span is its own frame, so nothing it allocated stays reachable from the caller's locals: what stays on the
// heap afterwards is what the history service retains.
function measuredSpan(active: boolean, sync: () => void): void {
    const owner = active ? keys[0] : keys[1]
    const id = active ? ids[0] : ids[1]
    let afterHundred: unknown = runEdits(owner, id, sync)
    expect(service.view(owner).done).toHaveLength(100)
    for (let undo = 0; undo < 100; undo++) {
        expect(service.undo(owner)).toEqual({ ok: true })
    }
    const view = service.view(owner)
    expect(view.done).toHaveLength(0)
    expect(view.undone).toHaveLength(100)
    expect(readList(active ? 0 : 1)).toEqual(afterHundred)
    afterHundred = null
}

// Returns the retained MiB of the span; the service stays alive while the second heap is read.
function measureCase(active: boolean): number {
    const items = memoryItems()
    let synced = 0
    let sync = (): void => {}
    if (active) {
        dbBag().promptTemplate = items
        rebaselineActivePreset()
        sync = () => {
            if (syncActivePresetSlot()) {
                synced++
            }
        }
    } else {
        DBState.db.botPresets[1] = { ...presetFromWorkingSettings(DBState.db as unknown as Database, 'P1', ''), id: ids[1] }
        slotBag(1).promptTemplate = items
    }
    // Warm-up on a third owner, then dropped.
    slotBag(2).promptTemplate = [plain('w')]
    for (let round = 0; round < 5; round++) {
        service.editField(keys[2], TEMPLATE_PATH, [plain(`w${round}`)], { coalesceKey: null })
        clock.tick(COALESCE_MS + 1)
    }
    for (let round = 0; round < 5; round++) {
        service.undo(keys[2])
    }
    const base = heap()
    measuredSpan(active, sync)
    const grown = (heap() - base) / MIB
    if (active) {
        expect(synced).toBeGreaterThan(0)
    }
    // One keystroke's write on the full template: the service edit alone, on this machine.
    const started = performance.now()
    const keystroke = editText(active ? keys[0] : keys[1], active ? ids[0] : ids[1], 0, 'typed', undefined)
    const elapsed = performance.now() - started
    expect(keystroke.ok).toBe(true)
    if (process.env.T_A6_LOG) {
        appendFileSync(process.env.T_A6_LOG, `T-a6 keystroke (service edit, ${active ? 'active' : 'inactive'}): ${elapsed.toFixed(2)} ms\n`)
    }
    return grown
}

describe('T-a6: 200 edits of a 100-item, 2000-character template stay within the measured bound', () => {
    test.each([
        ['inactive', false],
        ['active', true],
    ] as const)('%s preset', (name, active) => {
        const mib = measureCase(active)
        if (process.env.T_A6_LOG) {
            appendFileSync(process.env.T_A6_LOG, `T-a6 ${name}: ${mib.toFixed(2)} MiB retained\n`)
        }
        expect(mib * MIB).toBeLessThanOrEqual(BOUND)
    })
})
