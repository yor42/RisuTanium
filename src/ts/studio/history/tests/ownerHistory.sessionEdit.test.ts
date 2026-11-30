// @vitest-environment jsdom
// The session multi-op entry of the history service (`sessionEdit`) through the real service, the real history model and the
// real preset adapter over a real `$state` database (S-m13): a builder's ops land as one step that never coalesces; a refusal
// by Rule K or by the adapter's `check` writes, marks and records nothing; a builder that reports `unchanged` lands nothing;
// the builder runs only for a session owner and reads the live state inside the call. The mode step the tests build is the
// shape Studio records (copies in classic order, then the pair), made with `setTaskMode` as the oracle.
// Mutants each test kills: M-s20 (the session write runs before the check), a builder run for a non-session owner, Rule K
// skipped, coalescing of a multi-op step.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { writable } from 'svelte/store'

const h = vi.hoisted(() => ({ marks: 0 }))

vi.mock(import('src/ts/stores.svelte'), () => {
    // A plain object: this file is not a rune file, and the adapter reads and writes the record the same way.
    const state = { db: {} as unknown as Record<string, unknown> }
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

import { DBState, selIdState } from 'src/ts/stores.svelte'
import { presetFromWorkingSettings, type Database } from 'src/ts/storage/database.svelte'
import { BLOCK_PARAMETERS, setTaskMode, type MainValueFields, type TaskKey, type TaskModeRecord } from 'src/ts/storage/taskParameterModes'
import { PRESET_FIELDS, PRESET_SEP_MODES_PATH, type PresetFieldPath } from 'src/ts/studio/edit/presetFields'
import { presetAdapter, presetModeRecord, presetOwnerKey } from 'src/ts/studio/edit/presetTarget'
import { presetNamed, seedPresetDb } from 'src/ts/studio/edit/tests/presetFixture.test-helpers'
import type { EditBuildResult } from 'src/ts/studio/edit/studioSetters'
import type { SessionTarget } from 'src/ts/studio/edit/sessionAdapters'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { createOwnerHistoryService, type OwnerHistoryService } from '../ownerHistory.svelte'
import type { FieldValue, LiveReader, Op, WriteOp } from '../historyModel'
import { characterOwnerKey, moduleOwnerKey, type OwnerKey } from '../ownerPhase'
import { createFakeClock, type FakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore } from './studioStoreDoubles'
import type { JsonValue } from 'src/ts/storage/blockFrame'

const PAIR = PRESET_SEP_MODES_PATH

const dbBag = (): Record<string, unknown> => DBState.db as unknown as Record<string, unknown>
const slotBag = (index: number): Record<string, unknown> => DBState.db.botPresets[index] as unknown as Record<string, unknown>
const plain = (value: unknown): string => JSON.stringify(value)
const FIVE = (): Record<string, unknown> => ({ memory: {}, emotion: {}, translate: {}, otherAx: {}, overrides: {} })

function rowPath(purpose: string, key: string): PresetFieldPath {
    const found = (Object.entries(PRESET_FIELDS) as [PresetFieldPath, (typeof PRESET_FIELDS)[PresetFieldPath]][]).find(([, spec]) => spec.subContainer === purpose && spec.key === key)
    if (found === undefined) {
        throw new Error(`no row for ${purpose}.${key}`)
    }
    return found[0]
}

let service: OwnerHistoryService
let clock: FakeClock
let ids: string[]
let keys: OwnerKey[]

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

function seed(): void {
    ids = seedPresetDb([presetNamed('A', 'a'), presetNamed('B', 'b'), presetNamed('C', 'c')], 0, 'a')
    keys = ids.map((id) => presetOwnerKey(id))
    dbBag().seperateParameters = FIVE()
    dbBag().seperateParametersEnabled = false
    dbBag().thinkingTokens = null
    for (const index of [1, 2]) {
        DBState.db.botPresets[index] = { ...presetFromWorkingSettings(DBState.db as unknown as Database, `P${index}`, ''), id: ids[index] }
    }
}

beforeEach(() => {
    h.marks = 0
    resetStudioScreenForTests()
    seed()
    build()
})

afterEach(() => {
    resetStudioScreenForTests()
})

// The mode step Studio builds, run inside the entry: the plain copy is read through the adapter at call time, `setTaskMode`
// runs on it, and the ops are the copies in classic order followed by the one pair op.
function modeStepBuilder(task: TaskKey, mode: 'own' | 'same') {
    return (live: LiveReader, target: SessionTarget): EditBuildResult => {
        const found = presetModeRecord(target.id)
        if (found === null) {
            return { ok: false, reason: 'precondition' }
        }
        const { record, source } = found
        const priorBlock = (record.seperateParameters as unknown as Record<string, Record<string, unknown> | undefined>)[task]
        const wasEmpty = priorBlock === undefined || Object.keys(priorBlock).length === 0
        const priorPair = live.field(PAIR)
        setTaskMode(record, task, mode, { copyIntoEmpty: source })
        const block = (record.seperateParameters as unknown as Record<string, Record<string, number | null>>)[task]
        const ops: Op[] = []
        if (mode === 'own' && wasEmpty) {
            for (const key of BLOCK_PARAMETERS) {
                if (Object.hasOwn(block, key)) {
                    const value = block[key]
                    const after: FieldValue = value === null ? { had: 'foreign', value: null } : { had: true, value }
                    ops.push({ op: 'set', path: rowPath(task, key), before: live.field(rowPath(task, key)), after })
                }
            }
        }
        const pairAfter: FieldValue = { had: 'foreign', value: { taskModes: record.seperateParameters.taskModes as unknown as JsonValue, flag: record.seperateParametersEnabled } }
        ops.push({ op: 'set', path: PAIR, before: priorPair, after: pairAfter })
        const writes: WriteOp[] = ops.map((op) => (op.op === 'set' ? { op: 'set', path: op.path, value: op.after } : { op: 'listRemove', index: 0 }))
        return { ok: true, label: { kind: 'field', field: PAIR }, ops, writes, coalesceKey: null, pageFm: null }
    }
}

describe('S-m13: a multi-op step on a session owner', () => {
    test('the builder\'s ops land as one step with the label and the ops in the builder\'s order, and one undo puts them all back', () => {
        const stored = plain(slotBag(1))
        expect(service.sessionEdit(keys[1], modeStepBuilder('memory', 'own'))).toEqual({ ok: true })
        const view = service.view(keys[1])
        expect(view.done).toHaveLength(1)
        expect(view.done[0].label).toEqual({ kind: 'field', field: PAIR })
        const paths = view.done[0].ops.map((op) => (op.op === 'set' ? op.path : op.op))
        expect(paths.at(-1)).toBe(PAIR)
        expect(paths.length).toBeGreaterThan(1)
        // The record equals the oracle.
        const oracle = JSON.parse(stored) as TaskModeRecord & MainValueFields
        setTaskMode(oracle, 'memory', 'own', { copyIntoEmpty: 'slot' })
        expect(plain(slotBag(1))).toBe(plain(oracle))
        expect(service.undo(keys[1])).toEqual({ ok: true })
        expect(plain(slotBag(1).seperateParameters)).toBe(plain(JSON.parse(stored).seperateParameters))
        expect(slotBag(1).seperateParametersEnabled).toBe(false)
        expect(service.redo(keys[1])).toEqual({ ok: true })
        expect(plain(slotBag(1))).toBe(plain(oracle))
    })

    test('two entries in a row are two steps: a multi-op step never joins a neighbour', () => {
        expect(service.sessionEdit(keys[1], modeStepBuilder('memory', 'own'))).toEqual({ ok: true })
        clock.tick(10)
        expect(service.sessionEdit(keys[1], modeStepBuilder('emotion', 'own'))).toEqual({ ok: true })
        expect(service.view(keys[1]).done).toHaveLength(2)
    })

    test('the builder runs inside the call with the preset id and a reader of the live state', () => {
        const seen: { id: string; session: string; pair: FieldValue }[] = []
        service.sessionEdit(keys[1], (live, target) => {
            seen.push({ id: target.id, session: target.session, pair: live.field(PAIR) })
            return { ok: false, reason: 'unchanged' }
        })
        expect(seen).toEqual([{ id: ids[1], session: 'preset', pair: { had: 'foreign', value: { flag: false } } }])
    })

    test('a builder that reports unchanged lands nothing and records nothing', () => {
        const stored = plain(DBState.db)
        expect(service.sessionEdit(keys[1], () => ({ ok: false, reason: 'unchanged' }))).toEqual({ ok: true, unchanged: true })
        expect(service.sessionEdit(keys[1], () => ({ ok: false, reason: 'precondition' }))).toEqual({ ok: false, reason: 'precondition' })
        expect(plain(DBState.db)).toBe(stored)
        expect(service.view(keys[1]).done).toHaveLength(0)
    })

    test('a builder op the owner kind\'s own record would refuse (Rule K) is never written, marked or recorded', () => {
        const stored = plain(DBState.db)
        const foreignOp: Op = { op: 'set', path: 'desc', before: { had: false }, after: { had: true, value: 'x' } }
        const result = service.sessionEdit(keys[1], () => ({
            ok: true,
            label: { kind: 'field', field: 'desc' },
            ops: [foreignOp],
            writes: [{ op: 'set', path: 'desc', value: { had: true, value: 'x' } }],
            coalesceKey: null,
            pageFm: null,
        }))
        expect(result).toEqual({ ok: false, reason: 'precondition' })
        expect(plain(DBState.db)).toBe(stored)
        expect(service.view(keys[1]).done).toHaveLength(0)
    })

    // A pair value `check` refuses with `precondition` before anything is written: a list of strings (`had:true`) and a foreign
    // object with a member that is neither `taskModes` nor `flag`, which the adapter's write alone would accept.
    const BAD_PAIRS: [string, FieldValue][] = [
        ['a string list', { had: true, value: ['own'] }],
        ['an extra member', { had: 'foreign', value: { flag: true, extra: 1 } }],
    ]

    test.each(BAD_PAIRS)('an adapter check refusal of one op (%s) refuses the whole step: a valid copy beside it is not written, nothing is recorded (M-s20)', (_name, badPair) => {
        const stored = plain(DBState.db)
        const marks = h.marks
        const copy = rowPath('memory', 'temperature')
        const writeSpy = vi.spyOn(presetAdapter, 'write')
        const result = service.sessionEdit(keys[1], () => ({
            ok: true,
            label: { kind: 'field', field: PAIR },
            ops: [
                { op: 'set', path: copy, before: { had: false }, after: { had: true, value: 50 } },
                { op: 'set', path: PAIR, before: { had: 'foreign', value: { flag: false } }, after: badPair },
            ],
            writes: [
                { op: 'set', path: copy, value: { had: true, value: 50 } },
                { op: 'set', path: PAIR, value: badPair },
            ],
            coalesceKey: null,
            pageFm: null,
        }))
        expect(result).toEqual({ ok: false, reason: 'precondition' })
        // The check runs before the write: the adapter's write is never reached for a refused batch (M-s20).
        expect(writeSpy).not.toHaveBeenCalled()
        writeSpy.mockRestore()
        expect(plain(DBState.db)).toBe(stored)
        expect(h.marks).toBe(marks)
        expect(service.view(keys[1]).done).toHaveLength(0)
        expect(service.view(keys[1]).undone).toHaveLength(0)
    })

    // Single-op steps on the one pair path inside the coalescing window: whatever key the builder names, none joins another.
    test('single-op session steps on one path inside the window stay separate steps, whatever key the builder names', () => {
        const keyed = (task: TaskKey, mode: 'own' | 'same') => (live: LiveReader, target: SessionTarget): EditBuildResult => {
            const built = modeStepBuilder(task, mode)(live, target)
            return built.ok ? { ...built, coalesceKey: 'one-key' } : built
        }
        expect(service.sessionEdit(keys[1], keyed('memory', 'own'))).toEqual({ ok: true })
        clock.tick(10)
        expect(service.sessionEdit(keys[1], keyed('memory', 'same'))).toEqual({ ok: true })
        clock.tick(10)
        expect(service.sessionEdit(keys[1], keyed('memory', 'own'))).toEqual({ ok: true })
        const done = service.view(keys[1]).done
        expect(done).toHaveLength(3)
        expect(done[1].ops).toHaveLength(1)
        expect(done[2].ops).toHaveLength(1)
    })

    test('a gone preset: the builder reports it and the step is refused, nothing is recorded', () => {
        const result = service.sessionEdit(presetOwnerKey('no-such-id'), modeStepBuilder('memory', 'own'))
        expect(result.ok).toBe(false)
    })

    test('a character owner and a module owner are refused precondition and the builder never runs', async () => {
        const module = moduleOwnerKey('M1')
        const character = characterOwnerKey('c1')
        ;(DBState.db.modules as unknown as Record<string, unknown>[]) = [{ id: 'M1', name: 'm', description: '', lowLevelAccess: false }]
        ;(DBState.db.characters as unknown as Record<string, unknown>[]) = [{ chaId: 'c1', type: 'character', name: 'c', desc: '', chats: [{ id: 'chat1', name: 'x', message: [], note: '', localLore: [] }], chatPage: 0, firstMessage: '', alternateGreetings: [] }]
        selIdState.selId = 0
        studioScreen.chaId = 'c1'
        await service.whenReady(module)
        await service.whenReady(character)
        const snapshot = plain(DBState.db)
        const builder = vi.fn((): EditBuildResult => ({ ok: false, reason: 'unchanged' }))
        for (const owner of [module, character]) {
            expect(service.sessionEdit(owner, builder), owner).toEqual({ ok: false, reason: 'precondition' })
        }
        expect(builder).not.toHaveBeenCalled()
        expect(plain(DBState.db)).toBe(snapshot)
    })
})
