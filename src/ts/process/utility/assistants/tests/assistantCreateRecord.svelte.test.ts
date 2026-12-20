/**
 * `createAssistantRecord` and `precheckCreateAssistant`: the one-write creation of a record from a draft. Neighbour records come
 * from `createAssistant`; entries this build cannot read are written directly, as an older or newer build leaves them. All of
 * this is new API, so each test is a guard; the scratch mutants named in the plan are the evidence that each can fail.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../../translator/translator', () => ({}))
vi.mock('../../../../parser/parser.svelte', () => ({ risuChatParser: vi.fn() }))
vi.mock('../../../modules', () => ({ moduleUpdate: vi.fn() }))

import type { Database } from '../../../../storage/database.svelte'
import { DBState } from '../../../../stores.svelte'
import { MAX_ASSISTANT_STATE_IMAGES, MAX_ASSISTANTS } from '../assistantModel'
import {
    createAssistant,
    createAssistantRecord,
    duplicateAssistant,
    precheckCreateAssistant,
    removeAssistantRecord,
    type AssistantDraft,
} from '../assistantStore'

const KEY = (letter: string, ext = 'png') => `assets/${letter.repeat(64)}.${ext}`
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function page(extra: Record<string, unknown> = {}): void {
    DBState.db = { taskPresets: [{ id: 'p-1', name: 'One', instructions: 'x', model: 'm' }], ...extra } as unknown as Database
}

function list(): Array<Record<string, unknown>> {
    return DBState.db.utilityAssistants as unknown as Array<Record<string, unknown>>
}

function created(draft: AssistantDraft): Record<string, unknown> {
    const result = createAssistantRecord(draft)
    expect(result.ok).toBe(true)
    return list().find((entry) => entry.id === (result as { id: string }).id)!
}

beforeEach(() => page())
afterEach(() => {
    DBState.db = {} as unknown as Database
})

describe('T7: the record that is written', () => {
    test('a full draft writes exactly v, id, presetId, name, persona, icon and states', () => {
        const record = created({ presetId: 'p-1', name: 'Mira', persona: 'a persona', icon: KEY('a'), states: { idle: KEY('b'), done: KEY('c', 'gif') } })
        expect(Object.keys(record).sort()).toEqual(['icon', 'id', 'name', 'persona', 'presetId', 'states', 'v'])
        expect(record).toMatchObject({ v: 1, presetId: 'p-1', name: 'Mira', persona: 'a persona', icon: KEY('a'), states: { idle: KEY('b'), done: KEY('c', 'gif') } })
        expect(record.id).toMatch(UUID_V4)
    })

    test('a text-only draft with blank optional fields writes only v, id and presetId', () => {
        const record = created({ presetId: 'p-1', name: '   ', persona: ' \n ', states: {} })
        expect(Object.keys(record).sort()).toEqual(['id', 'presetId', 'v'])
    })

    test('the name is trimmed and the persona is stored as given, whitespace included', () => {
        const record = created({ presetId: 'p-1', name: '  Mira  ', persona: '  keep me \n' })
        expect(record.name).toBe('Mira')
        expect(record.persona).toBe('  keep me \n')
    })

    test('nothing else the draft carries is written, memory included', () => {
        const draft = { presetId: 'p-1', name: 'M', memory: true, credentials: 'secret', future: { a: 1 }, id: 'chosen-id', v: 7 } as unknown as AssistantDraft
        const record = created(draft)
        expect(Object.keys(record).sort()).toEqual(['id', 'name', 'presetId', 'v'])
        expect(Object.hasOwn(record, 'memory')).toBe(false)
        expect(record.id).not.toBe('chosen-id')
        expect(record.v).toBe(1)
    })

    test('the states object is a fresh object, so changing the draft afterwards leaves the record alone', () => {
        const states: Record<string, string> = { idle: KEY('b') }
        const record = created({ presetId: 'p-1', states })
        expect(record.states).not.toBe(states)
        states.extra = KEY('c')
        expect(record.states).toEqual({ idle: KEY('b') })
    })

    test('the new list is one whole replacement; existing entries stay by reference, unreadable ones included', () => {
        const first = createAssistant({ presetId: 'p-1', name: 'First' })
        expect(first.ok).toBe(true)
        const unreadable = { v: 9, id: 'future', presetId: 'p-1', extra: [1] }
        ;(DBState.db.utilityAssistants as unknown as unknown[]).push(unreadable, 5)
        const before = list()
        const entries = [...before]
        const made = createAssistantRecord({ presetId: 'p-1', name: 'New' })
        expect(made.ok).toBe(true)
        expect(list()).not.toBe(before)
        expect(list()).toHaveLength(entries.length + 1)
        entries.forEach((entry, at) => expect(list()[at]).toBe(entry))
        expect(list()[entries.length].id).toBe((made as { id: string }).id)
    })

    test('a profile with no list yet gets one, and two creations get distinct ids', () => {
        expect(DBState.db.utilityAssistants).toBeUndefined()
        const one = created({ presetId: 'p-1' })
        const two = created({ presetId: 'p-1' })
        expect(one.id).not.toBe(two.id)
        expect(list()).toHaveLength(2)
    })

    test('a record from the engine passes through duplicate and remove like any record', () => {
        const record = created({ presetId: 'p-1', name: 'Mira', persona: 'P', icon: KEY('a'), states: { idle: KEY('b') } })
        const other = created({ presetId: 'p-1', name: 'Other' })
        const copy = duplicateAssistant(record.id as string, 'Copy')
        expect(copy.ok).toBe(true)
        const copied = list().find((entry) => entry.id === (copy as { id: string }).id)!
        expect(copied).toMatchObject({ v: 1, presetId: 'p-1', name: 'Copy', persona: 'P', icon: KEY('a'), states: { idle: KEY('b') } })
        expect(copied.id).not.toBe(record.id)
        removeAssistantRecord(record.id as string)
        expect(list().map((entry) => entry.id)).toEqual([other.id, copied.id])
        expect(list().find((entry) => entry.id === copied.id)).toBe(copied)
    })
})

describe('T8: a refusal leaves the container and the list as they were', () => {
    function expectUntouched(draft: AssistantDraft, reason: string): void {
        const reference = DBState.db.utilityAssistants
        const snapshot = JSON.stringify(reference)
        expect(createAssistantRecord(draft)).toEqual({ ok: false, reason })
        expect(DBState.db.utilityAssistants).toBe(reference)
        expect(JSON.stringify(DBState.db.utilityAssistants)).toBe(snapshot)
    }

    test('a container that is not a list is refused and never overwritten', () => {
        const container = { v: 9, keep: [1] }
        page({ utilityAssistants: container })
        expectUntouched({ presetId: 'p-1' }, 'container')
        expect(DBState.db.utilityAssistants as unknown).toEqual({ v: 9, keep: [1] })
        for (const stored of [null, 'text', 3]) {
            page({ utilityAssistants: stored })
            expectUntouched({ presetId: 'p-1' }, 'container')
        }
    })

    test('a full list is refused, and entries this build cannot read count toward the limit', () => {
        page()
        for (let at = 0; at < MAX_ASSISTANTS; at++) {
            expect(createAssistant({ presetId: 'p-1' }).ok).toBe(true)
        }
        expectUntouched({ presetId: 'p-1' }, 'limit')
        const mixed: unknown[] = []
        for (let at = 0; at < MAX_ASSISTANTS; at++) {
            mixed.push(at % 3 === 0 ? { v: 9, id: `f${at}`, presetId: 'p-1' } : at % 3 === 1 ? 5 : null)
        }
        page({ utilityAssistants: mixed })
        expectUntouched({ presetId: 'p-1' }, 'limit')
        expect(precheckCreateAssistant('p-1')).toBe('limit')
    })

    test('a preset that does not exist is refused, and the preset check comes before the image checks', () => {
        createAssistant({ presetId: 'p-1' })
        expectUntouched({ presetId: 'gone' }, 'preset-gone')
        expectUntouched({ presetId: 'gone', icon: 'not-a-key' }, 'preset-gone')
        page({ taskPresets: undefined })
        expectUntouched({ presetId: 'p-1' }, 'preset-gone')
    })

    test('an icon or state key that is not an asset path is refused as bad-key', () => {
        createAssistant({ presetId: 'p-1' })
        for (const bad of ['', 'assets/x', 'https://a.invalid/b.png', '../assets/a.png']) {
            expectUntouched({ presetId: 'p-1', icon: bad }, 'bad-key')
            expectUntouched({ presetId: 'p-1', states: { idle: bad } }, 'bad-key')
        }
    })

    test('a state name that is not valid is refused as bad-name', () => {
        createAssistant({ presetId: 'p-1' })
        for (const bad of ['', ' idle', 'idle ', 'a\nb', 'x'.repeat(65), '__proto__', 'constructor', 'prototype']) {
            expectUntouched({ presetId: 'p-1', states: { [bad]: KEY('a') } }, 'bad-name')
        }
    })

    test('more than the state limit is refused as state-limit and exactly the limit is written', () => {
        createAssistant({ presetId: 'p-1' })
        const states = (count: number): Record<string, string> => Object.fromEntries(Array.from({ length: count }, (_, at) => [`s${at}`, KEY('a')]))
        expectUntouched({ presetId: 'p-1', states: states(MAX_ASSISTANT_STATE_IMAGES + 1) }, 'state-limit')
        const record = created({ presetId: 'p-1', states: states(MAX_ASSISTANT_STATE_IMAGES) })
        expect(Object.keys(record.states as object)).toHaveLength(MAX_ASSISTANT_STATE_IMAGES)
    })
})

describe('precheckCreateAssistant', () => {
    test('gives the refusal a creation would give now and writes nothing', () => {
        expect(precheckCreateAssistant('p-1')).toBeNull()
        expect(precheckCreateAssistant('gone')).toBe('preset-gone')
        page({ utilityAssistants: { v: 9 } })
        expect(precheckCreateAssistant('p-1')).toBe('container')
        expect(DBState.db.utilityAssistants as unknown).toEqual({ v: 9 })
        page()
        expect(DBState.db.utilityAssistants).toBeUndefined()
        expect(precheckCreateAssistant('p-1')).toBeNull()
        expect(DBState.db.utilityAssistants).toBeUndefined()
    })
})
