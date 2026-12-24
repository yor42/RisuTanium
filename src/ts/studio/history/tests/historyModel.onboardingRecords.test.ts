// @vitest-environment jsdom
// The record the real service writes for onboarding steps (the `propSet` of the create step, text and value `propField`
// ops and their labels), the strict shape of that record, and the records older releases wrote. The produced record is
// compared with `fixtures/onboardingRecords.json`; the file is rewritten only with RISU_WRITE_ONBOARDING_RECORDS=1.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { selIdState } from 'src/ts/stores.svelte'
import { createOnboarding, createOnboardingQuestion } from 'src/ts/onboarding'
import { installCharacterSaveMarks, resetCharacterSaveMarksForTest } from 'src/ts/storage/characterSaveMarks'
import type { toSaveType } from 'src/ts/storage/risuSave'
import { resetStudioScreenForTests, studioScreen } from 'src/ts/studio/studioScreen.svelte'
import { COALESCE_MS, parseOwnerRecord, type OwnerRecord } from '../historyModel'
import { createOwnerHistoryService, type ObjBuildResult, type OwnerHistoryService } from '../ownerHistory.svelte'
import type { ObjEntry } from '../objectListOps'
import type { PropFieldValue } from '../propFieldChange'
import { characterOwnerKey, chatOwnerKey, moduleOwnerKey, type StoredOwnerKey } from '../ownerPhase'
import { createFakeClock } from './historyTestKit.test-helpers'
import { createClaimDouble, createMemoryStudioStore, seedOwner } from './studioStoreDoubles'
import { build, makeCharacter, putCharacter } from './objService.test-helpers'
import b0 from './fixtures/historyV2.b0.json'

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

const dir = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')
const FIXTURE = join(dir, 'onboardingRecords.json')
const tracker: toSaveType = { character: [], chat: [], botPreset: false, modules: false, loadouts: false, plugins: false, pluginCustomStorage: false }
const A = characterOwnerKey('A')

beforeEach(() => {
    h.marks = 0
    resetCharacterSaveMarksForTest()
    installCharacterSaveMarks({ tracker, schedule: () => { h.marks += 1 } })
    resetStudioScreenForTests()
    selIdState.selId = 0
    studioScreen.chaId = 'A'
})

afterEach(() => {
    resetCharacterSaveMarksForTest()
    resetStudioScreenForTests()
})

const field = (key: string, after: PropFieldValue) =>
    build([{ op: 'propField', prop: 'onboarding', key, after }], { kind: 'prop', prop: 'onboarding', field: key } satisfies Extract<ObjBuildResult, { ok: true }>['label'])
const set = (key: string, value: unknown) => field(key, { had: true, value: value as never })

async function produce(): Promise<OwnerRecord> {
    putCharacter(makeCharacter())
    const clock = createFakeClock(1000)
    const service: OwnerHistoryService = createOwnerHistoryService({
        store: createMemoryStudioStore(),
        claim: createClaimDouble(),
        clock,
        pageSession: 'p1',
        getVisitId: () => 'v1',
        registerLeaveFlush: () => () => {},
    })
    await service.whenReady(A)
    const question = { ...(createOnboardingQuestion() as unknown as Record<string, unknown>), id: 'q1' }
    const steps = [
        build([{ op: 'propSet', prop: 'onboarding', after: { had: true, value: createOnboarding() as unknown as ObjEntry } }], { kind: 'prop', prop: 'onboarding' }),
        set('title', 'Welcome'),
        set('html', '<p>"one"</p>\n'),
        set('enabled', false),
        set('questions', [question]),
        // An absent key and a wrong-typed one are recorded as values.
        field('description', { had: false }),
        set('description', 'Pick one'),
        set('html', '<p>"two"</p>\n'),
    ]
    for (const step of steps) {
        const result = service.objEdit(A, step)
        if (!result.ok) {
            throw new Error(`step refused: ${JSON.stringify(result)}`)
        }
        clock.tick(COALESCE_MS + 1)
    }
    const undone = service.undo(A)
    if (!undone.ok) {
        throw new Error('undo refused')
    }
    const view = service.view(A)
    return JSON.parse(JSON.stringify({ ownerKey: A, touchedAt: clock.now(), done: view.done, undone: view.undone, deleted: view.deleted, restore: view.restore }))
}

type Json = Record<string, unknown>

const committed = (): OwnerRecord & Json => JSON.parse(readFileSync(FIXTURE, 'utf8'))
const parse = (record: unknown, key: StoredOwnerKey = A): OwnerRecord | null => parseOwnerRecord(JSON.parse(JSON.stringify(record)), key)
const steps = (record: Json): Json[] => record.done as Json[]
const opAt = (record: Json, key: string): Json => steps(record).flatMap((step) => step.ops as Json[]).find((op) => op.key === key) as Json
const changeAt = (record: Json, key: string): Json => opAt(record, key).change as Json
const labelAt = (record: Json, field_: string): Json => steps(record).map((step) => step.label as Json).find((label) => label.field === field_) as Json

describe('T13: the records the onboarding writer produces', () => {
    test('they equal the committed fixture and read back through the strict parser', async () => {
        const produced = await produce()
        if (process.env.RISU_WRITE_ONBOARDING_RECORDS === '1') {
            writeFileSync(FIXTURE, JSON.stringify(produced, null, 2) + '\n')
        }
        const stored = committed()
        expect(produced).toEqual(stored)
        expect(parse(stored)).toEqual(stored)
        const text = JSON.stringify(stored)
        for (const needle of ['"propSet"', '"propField"', '"kind":"text"', '"kind":"value"', '"field":"html"']) {
            expect(text, needle).toContain(needle)
        }
        expect(Object.hasOwn(parse(stored)?.done[0].label as object, 'field')).toBe(false)
    })

    test.each([
        ['an unknown key', (record: Json) => { opAt(record, 'title').key = 'nope' }],
        // A value change is one every known key takes, so only the key can refuse it.
        ['an unknown key on a value change', (record: Json) => { opAt(record, 'enabled').key = 'nope' }],
        ['an unknown change kind', (record: Json) => { changeAt(record, 'title').kind = 'patch' }],
        ['an op with an extra key', (record: Json) => { opAt(record, 'title').extra = true }],
        ['a change with an extra key', (record: Json) => { changeAt(record, 'html').extra = true }],
        ['a negative offset', (record: Json) => { changeAt(record, 'html').at = -1 }],
        ['a hash that is not one', (record: Json) => { changeAt(record, 'html').before = 'abc' }],
        ['a text change on a value key', (record: Json) => { opAt(record, 'enabled').change = changeAt(record, 'html') }],
        ['a propField on the lore settings', (record: Json) => { opAt(record, 'title').prop = 'loreSettings' }],
        ['a label with an unknown field', (record: Json) => { labelAt(record, 'title').field = 'nope' }],
        ['a value side with no value', (record: Json) => { delete (changeAt(record, 'enabled').after as Json).value }],
    ])('%s is refused whole', (_name, break_) => {
        const record = committed() as Json
        break_(record)
        expect(parse(record)).toBeNull()
    })

    test('a chat or module owner holding onboarding is refused whole', () => {
        for (const key of [chatOwnerKey('A', 'c1'), moduleOwnerKey('M1')]) {
            const record = committed() as Json
            record.ownerKey = key
            record.restore = null
            expect(parse(record, key)).toBeNull()
        }
    })

    test('a refused record keeps its bytes aside', async () => {
        const good = committed()
        const shared = new Map<string, string>()
        seedOwner(shared, good, 'w1')
        const bad = [...shared].find(([, value]) => value.includes('"propField"'))
        if (bad === undefined) {
            throw new Error('no stored step')
        }
        const broken = bad[1].replace('"propField"', '"propNope"')
        shared.set(bad[0], broken)
        const store = createMemoryStudioStore({ shared })
        expect((await store.load(A)).kind).not.toBe('ok')
        const saved = await store.save(A, { ...good, done: good.done.slice(0, 1) }, new Set([A]))
        expect(saved.kind).toBe('ok')
        expect([...shared.values()]).toContain(broken)
    })
})

describe('C5: a text change with no text in a stored record', () => {
    test('reads back and survives a store round trip', async () => {
        const record = committed() as Json
        const change = changeAt(record, 'title')
        Object.assign(change, { from: '', to: '', after: change.before })
        expect(parse(record)).toEqual(record)
        const shared = new Map<string, string>()
        seedOwner(shared, record as unknown as OwnerRecord, 'w1')
        const store = createMemoryStudioStore({ shared })
        expect(await store.load(A)).toEqual({ kind: 'ok', record })
    })
})

// Records written by the released writers, which this build reads with nothing rewritten.
describe('T12: records of earlier releases', () => {
    const file = (name: string): unknown => JSON.parse(readFileSync(join(dir, name), 'utf8'))
    const s7 = file('s7Records.json') as Record<string, OwnerRecord>
    const released: [string, OwnerRecord][] = [
        ['s7 character', s7.character],
        ['s7 chat', s7.chat],
        ['s7 module', s7.module],
        ['s3a', file('s3aRecords.json') as OwnerRecord],
        ['s3b', file('s3bRecords.json') as OwnerRecord],
        ['sc1', file('sc1Records.json') as OwnerRecord],
    ]

    test.each(released)('%s loads deep-equal and writes nothing', async (_name, record) => {
        const key = record.ownerKey as StoredOwnerKey
        const shared = new Map<string, string>()
        seedOwner(shared, record, 'w1')
        const before = new Map(shared)
        const store = createMemoryStudioStore({ shared })
        const result = await store.load(key)
        expect(result).toEqual({ kind: 'ok', record })
        expect(store.writes).toEqual([])
        expect(shared).toEqual(before)
    })

    test('the version 2 bytes load deep-equal and write nothing', async () => {
        const stored = b0 as unknown as { record: OwnerRecord; entries: [string, string][] }
        const shared = new Map<string, string>(stored.entries)
        const before = new Map(shared)
        const store = createMemoryStudioStore({ shared })
        expect(await store.load(characterOwnerKey('c1'))).toEqual({ kind: 'ok', record: stored.record })
        expect(shared).toEqual(before)
        expect(store.writes).toEqual([])
    })

    test('a parsed property label has no own field key', () => {
        const parsed = parse(s7.character)
        const labels = [...(parsed?.done ?? [])].map((step) => step.label).filter((label) => label.kind === 'prop')
        expect(labels.length).toBeGreaterThan(0)
        for (const label of labels) {
            expect(Object.hasOwn(label, 'field')).toBe(false)
        }
    })
})
