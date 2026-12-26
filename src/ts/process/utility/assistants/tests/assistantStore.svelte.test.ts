/**
 * T2: the writer of the Hybrid assistants (guard for a new API). Every record here is made by `createAssistant`, the real
 * producer, except the newer-build fixtures, which are data a later build writes. The mutants M13 (rename rebuilds the record),
 * M14 (create overwrites a container), M15 (duplicate keeps the id or copies extras) and M22 (mutators ignore `deleting`) turn
 * these red.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
const grantsFile = vi.hoisted(() => ({ store: null as import('src/ts/storage/store/contract').ByteStore | null }))
vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => grantsFile.store }))

import type { Database } from 'src/ts/storage/database.svelte'
import { BUILTIN_IRIS_VOICE } from '../builtinIrisVoice'
import { DBState } from '../../../../stores.svelte'
import { BUILTIN_IRIS_ID, BUILTIN_IRIS_PRESET_ID } from '../builtinIris'
import { clearAssistantDeleting, findAssistant, markAssistantDeleting, MAX_ASSISTANTS, sideChatAssistant } from '../assistantModel'
import {
    clearDefaultAssistant, clearSideChatAssistant, createAssistant, duplicateAssistant, removeAssistantRecord, renameAssistant, seedBuiltinIris,
    setAssistantEmotionMethod, setAssistantMemory, setAssistantPersona, setAssistantPreset, setAssistantReadsAppData, setDefaultAssistant, setSideChatAssistant,
} from '../assistantStore'
import { addReadGrant, readGrantsOf } from '../../../mcp/appdata/appDataReadGrants'
import { createMemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import { conversationGrantsOf, recordConversationGrant } from '../../../mcp/appdata/appDataSessionGrants'

const PRESETS = [{ id: 'p-1', name: 'One' }, { id: 'p-2', name: 'Two' }]

function page(extra: Record<string, unknown> = {}): void {
    DBState.db = { taskPresets: PRESETS, ...extra } as unknown as Database
}

function listOf(): Array<Record<string, unknown>> {
    return DBState.db.utilityAssistants as unknown as Array<Record<string, unknown>>
}

function idOf(result: { ok: boolean, id?: string }): string {
    expect(result.ok).toBe(true)
    return result.id as string
}

// The writers above leave permission writes running; each test starts after the ones before it have finished.
beforeEach(async () => {
    grantsFile.store = createMemoryByteStore()
    await readGrantsOf('a-1', 'e1')
    page()
})
afterEach(() => {
    DBState.db = {} as unknown as Database
})

describe('createAssistant', () => {
    test('writes a v1 record with a fresh id, and the name only when given', () => {
        const named = idOf(createAssistant({ presetId: 'p-1', name: '  Helper ' }))
        const bare = idOf(createAssistant({ presetId: 'p-1' }))
        expect(named).not.toBe(bare)
        expect(listOf()[0]).toEqual({ v: 1, id: named, presetId: 'p-1', name: 'Helper' })
        expect(listOf()[1]).toEqual({ v: 1, id: bare, presetId: 'p-1' })
    })

    test('two assistants may share one preset', () => {
        createAssistant({ presetId: 'p-1' })
        createAssistant({ presetId: 'p-1' })
        expect(listOf().map((record) => record.presetId)).toEqual(['p-1', 'p-1'])
    })

    test('the preset must exist, and nothing is written when it does not', () => {
        expect(createAssistant({ presetId: 'nope' })).toEqual({ ok: false, reason: 'preset-gone' })
        expect(DBState.db.utilityAssistants).toBeUndefined()
    })

    test('M14: a container that is not an array is never overwritten', () => {
        const container = { v: 9, future: ['x'] }
        page({ utilityAssistants: container })
        expect(createAssistant({ presetId: 'p-1' })).toEqual({ ok: false, reason: 'container' })
        expect(DBState.db.utilityAssistants).toBe(container)
    })

    test('the list is capped', () => {
        page({ utilityAssistants: Array.from({ length: MAX_ASSISTANTS }, (_, at) => ({ v: 1, id: `a${at}`, presetId: 'p-1' })) })
        expect(createAssistant({ presetId: 'p-1' })).toEqual({ ok: false, reason: 'limit' })
        expect(listOf()).toHaveLength(MAX_ASSISTANTS)
    })

    test('unreadable entries stay in place when a record is added', () => {
        const newer = { v: 2, id: 'future', presetId: 'p-9', extra: { n: [1] } }
        page({ utilityAssistants: [newer, 5] })
        const id = idOf(createAssistant({ presetId: 'p-1' }))
        expect(listOf()[0]).toBe(newer)
        expect(listOf()[1]).toBe(5)
        expect(listOf()[2].id).toBe(id)
    })
})

describe('renameAssistant and setAssistantPreset', () => {
    test('M13: rename keeps the identity and every unknown key; an empty name removes the key', () => {
        page({ utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1', name: 'Old', memory: true, future: { deep: [1] } }] })
        expect(renameAssistant('a-1', 'New')).toEqual({ ok: true, id: 'a-1' })
        expect(listOf()[0]).toEqual({ v: 1, id: 'a-1', presetId: 'p-1', name: 'New', memory: true, future: { deep: [1] } })
        renameAssistant('a-1', '')
        expect(Object.hasOwn(listOf()[0], 'name')).toBe(false)
        expect(listOf()[0].future).toEqual({ deep: [1] })
    })

    test('repointing keeps the identity and the other keys, and needs an existing preset', () => {
        page({ utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'gone', name: 'N', keep: 1 }] })
        expect(setAssistantPreset('a-1', 'nope')).toEqual({ ok: false, reason: 'preset-gone' })
        expect(listOf()[0].presetId).toBe('gone')
        expect(setAssistantPreset('a-1', 'p-2')).toEqual({ ok: true, id: 'a-1' })
        expect(listOf()[0]).toEqual({ v: 1, id: 'a-1', presetId: 'p-2', name: 'N', keep: 1 })
    })

    test('an absent id, an unreadable record and a container are refused and change nothing', () => {
        const newer = { v: 2, id: 'future', presetId: 'p-1' }
        page({ utilityAssistants: [newer] })
        expect(renameAssistant('nope', 'x')).toEqual({ ok: false, reason: 'absent' })
        expect(renameAssistant('future', 'x')).toEqual({ ok: false, reason: 'unreadable' })
        expect(listOf()[0]).toBe(newer)
        page({ utilityAssistants: { v: 9 } })
        expect(renameAssistant('a', 'x')).toEqual({ ok: false, reason: 'container' })
    })
})

describe('duplicateAssistant', () => {
    test('M15: a fresh id, only v, presetId, name and memory copied, the original untouched', () => {
        page({ utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1', name: 'Helper', memory: true, scoped: { grants: ['x'] } }] })
        const original = listOf()[0]
        const copyId = idOf(duplicateAssistant('a-1'))
        expect(copyId).not.toBe('a-1')
        expect(listOf()[0]).toBe(original)
        expect(listOf()[1]).toEqual({ v: 1, id: copyId, presetId: 'p-1', name: 'Helper', memory: true })
        expect(Object.hasOwn(listOf()[1], 'scoped')).toBe(false)
    })

    test('T-A6 guard: the copy carries the memory flag only, and no note, suppression or choice of the original', () => {
        page({
            utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1', memory: true }],
            utilityMemory: {
                v: 1,
                notes: [{ v: 1, id: 'n1', assistantId: 'a-1', audience: 'private', author: { kind: 'user' }, text: 'x', createdAt: 1, updatedAt: 1 }],
                suppressed: [{ v: 1, assistantId: 'a-1', conversationId: 'c', rawHash: 'h', at: 1 }],
                legacyChats: { v: 1, choice: 'include', at: 1 },
            },
        })
        const before = JSON.stringify(DBState.db.utilityMemory)
        const copyId = idOf(duplicateAssistant('a-1'))
        expect(listOf()[1]).toEqual({ v: 1, id: copyId, presetId: 'p-1', memory: true })
        expect(JSON.stringify(DBState.db.utilityMemory)).toBe(before)
    })

    test('T20 guard: a copy of an After reply assistant carries no voice setting, so it reads nothing aloud until set up', () => {
        page({ utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1', name: 'Helper', mode: 'after-reply', voice: { mode: 'after-reply' } }] })
        const copyId = idOf(duplicateAssistant('a-1'))
        expect(Object.keys(listOf()[1]).sort()).toEqual(['id', 'name', 'presetId', 'v'])
        expect(listOf()[1].id).toBe(copyId)
    })

    test('a given name replaces the copied one', () => {
        page({ utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1', name: 'Helper' }] })
        duplicateAssistant('a-1', 'Second')
        expect(listOf()[1].name).toBe('Second')
    })
})

describe('E2-T5: duplicate of the built-in Iris', () => {
    test('the copy has a new id and no readsAppData (compatibility guard: pins the existing rule)', () => {
        page({ taskPresets: [{ id: BUILTIN_IRIS_PRESET_ID, name: 'Iris' }] })
        expect(seedBuiltinIris({ readsAppData: true }).ok).toBe(true)
        const copyId = idOf(duplicateAssistant(BUILTIN_IRIS_ID, 'Iris (Copy)'))
        expect(copyId).not.toBe(BUILTIN_IRIS_ID)
        const copy = listOf().find((entry) => entry.id === copyId)!
        expect(Object.hasOwn(copy, 'readsAppData')).toBe(false)
        expect(copy.presetId).toBe(BUILTIN_IRIS_PRESET_ID)
    })
})

describe('E2-T5b: duplicate of the built-in stores the shipped persona (MC-15240)', () => {
    // The base run substitutes a record shaped as `seedBuiltinIris` writes it, with the id literal repeated here.
    const LITERAL_ID = '0f3c9a52-7d1e-4b8a-9c21-5e6f4a7b8c90'
    const LITERAL_PRESET = '6a2d4e81-3b5c-4f97-a0d8-1c2e3f4a5b6d'
    const literalRecord = { v: 1, id: LITERAL_ID, presetId: LITERAL_PRESET, name: 'Iris', readsAppData: true }

    test('no own persona: the copy holds the shipped Iris persona', () => {
        page({ taskPresets: [{ id: LITERAL_PRESET, name: 'Iris' }], utilityAssistants: [literalRecord] })
        const copyId = idOf(duplicateAssistant(LITERAL_ID))
        expect(listOf().find((entry) => entry.id === copyId)!.persona).toBe(BUILTIN_IRIS_VOICE)
    })

    test('a blank own persona counts as none; an own persona is copied as it is', () => {
        page({ taskPresets: [{ id: LITERAL_PRESET, name: 'Iris' }], utilityAssistants: [{ ...literalRecord, persona: '  ' }] })
        const blankCopy = idOf(duplicateAssistant(LITERAL_ID))
        expect(listOf().find((entry) => entry.id === blankCopy)!.persona).toBe(BUILTIN_IRIS_VOICE)
        page({ taskPresets: [{ id: LITERAL_PRESET, name: 'Iris' }], utilityAssistants: [{ ...literalRecord, persona: 'own' }] })
        const ownCopy = idOf(duplicateAssistant(LITERAL_ID))
        expect(listOf().find((entry) => entry.id === ownCopy)!.persona).toBe('own')
    })

    test('a non-built-in without a persona gets no persona key', () => {
        page({ utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1', name: 'Helper' }] })
        const copyId = idOf(duplicateAssistant('a-1'))
        expect(Object.hasOwn(listOf().find((entry) => entry.id === copyId)!, 'persona')).toBe(false)
    })
})

describe('the default', () => {
    test('set needs a readable assistant; clear deletes the key rather than writing undefined', () => {
        page({ utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1' }, { v: 2, id: 'f', presetId: 'p-1' }] })
        expect(setDefaultAssistant('nope')).toEqual({ ok: false, reason: 'absent' })
        expect(setDefaultAssistant('f')).toEqual({ ok: false, reason: 'absent' })
        expect(Object.hasOwn(DBState.db, 'defaultUtilityAssistantId')).toBe(false)
        expect(setDefaultAssistant('a-1')).toEqual({ ok: true, id: 'a-1' })
        expect(DBState.db.defaultUtilityAssistantId).toBe('a-1')
        clearDefaultAssistant()
        expect(Object.hasOwn(DBState.db, 'defaultUtilityAssistantId')).toBe(false)
    })
})

describe('E2b-T14: the side-chat assistant pointer is deleted with its assistant', () => {
    test('removing the pointed-at assistant deletes the key; removing another keeps it', () => {
        page({ utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1' }, { v: 1, id: 'a-2', presetId: 'p-1' }] })
        Reflect.set(DBState.db, 'sideChatAssistantId', 'a-1')
        removeAssistantRecord('a-2')
        expect(Reflect.get(DBState.db, 'sideChatAssistantId')).toBe('a-1')
        removeAssistantRecord('a-1')
        expect(Object.hasOwn(DBState.db, 'sideChatAssistantId')).toBe(false)
    })

    test('set needs a readable assistant; clear deletes the key rather than writing undefined', () => {
        page({ utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1' }, { v: 2, id: 'f', presetId: 'p-1' }] })
        expect(setSideChatAssistant('nope')).toEqual({ ok: false, reason: 'absent' })
        expect(setSideChatAssistant('f')).toEqual({ ok: false, reason: 'absent' })
        expect(Object.hasOwn(DBState.db, 'sideChatAssistantId')).toBe(false)
        expect(setSideChatAssistant('a-1')).toEqual({ ok: true, id: 'a-1' })
        expect(DBState.db.sideChatAssistantId).toBe('a-1')
        clearSideChatAssistant()
        expect(Object.hasOwn(DBState.db, 'sideChatAssistantId')).toBe(false)
    })
})

describe('E2b-T39: sideChatAssistant reads the pointer with the built-in as fallback', () => {
    test('absent and stale ids give the built-in and write nothing; a readable id gives it', () => {
        page({ taskPresets: [{ id: BUILTIN_IRIS_PRESET_ID, name: 'Iris' }, ...PRESETS] })
        expect(seedBuiltinIris({ readsAppData: false }).ok).toBe(true)
        const other = idOf(createAssistant({ presetId: 'p-1' }))
        expect(sideChatAssistant()?.id).toBe(BUILTIN_IRIS_ID)
        Reflect.set(DBState.db, 'sideChatAssistantId', 'gone')
        expect(sideChatAssistant()?.id).toBe(BUILTIN_IRIS_ID)
        expect(Reflect.get(DBState.db, 'sideChatAssistantId')).toBe('gone')
        Reflect.set(DBState.db, 'sideChatAssistantId', 7)
        expect(sideChatAssistant()?.id).toBe(BUILTIN_IRIS_ID)
        expect(Reflect.get(DBState.db, 'sideChatAssistantId')).toBe(7)
        Reflect.set(DBState.db, 'sideChatAssistantId', other)
        expect(sideChatAssistant()?.id).toBe(other)
    })

    test('absent with no built-in gives undefined', () => {
        page({ utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1' }] })
        expect(sideChatAssistant()).toBeUndefined()
        Reflect.set(DBState.db, 'sideChatAssistantId', 'gone')
        expect(sideChatAssistant()).toBeUndefined()
    })
})

describe('G1-1: an assistant whose deletion has begun accepts no edit', () => {
    test('M22: rename, repoint, duplicate and set default refuse as deleting; create is unaffected', () => {
        page({ utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1', name: 'N' }] })
        markAssistantDeleting('a-1')
        try {
            expect(renameAssistant('a-1', 'x')).toEqual({ ok: false, reason: 'deleting' })
            expect(setAssistantPreset('a-1', 'p-2')).toEqual({ ok: false, reason: 'deleting' })
            expect(duplicateAssistant('a-1')).toEqual({ ok: false, reason: 'deleting' })
            expect(setDefaultAssistant('a-1')).toEqual({ ok: false, reason: 'deleting' })
            expect(listOf()[0]).toEqual({ v: 1, id: 'a-1', presetId: 'p-1', name: 'N' })
            expect(createAssistant({ presetId: 'p-1' }).ok).toBe(true)
        }
        finally {
            clearAssistantDeleting('a-1')
        }
        expect(findAssistant('a-1')?.name).toBe('N')
    })
})

describe('E9 conversation grants follow the assistant record', () => {
    const seed = () => page({ utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1', readsAppData: true }, { v: 1, id: 'a-2', presetId: 'p-1', readsAppData: true }] })

    test('E9-T4b: removing the record empties that assistant\'s entries and leaves another assistant\'s entry', () => {
        seed()
        recordConversationGrant('c-1', 'a-1', 'bob', '')
        recordConversationGrant('c-2', 'a-2', 'bob', '')
        removeAssistantRecord('a-1')
        expect([...conversationGrantsOf('c-1', 'a-1', '')]).toEqual([])
        expect([...conversationGrantsOf('c-2', 'a-2', '')]).toEqual(['bob'])
        removeAssistantRecord('a-2')
    })

    test('E9-T14: turning another assistant off leaves these entries, and turning the switch on clears nothing (compatibility guard)', () => {
        seed()
        recordConversationGrant('c-1', 'a-1', 'bob', '')
        expect(setAssistantReadsAppData('a-2', false).ok).toBe(true)
        expect([...conversationGrantsOf('c-1', 'a-1', '')]).toEqual(['bob'])
        expect(setAssistantReadsAppData('a-1', true).ok).toBe(true)
        expect([...conversationGrantsOf('c-1', 'a-1', '')]).toEqual(['bob'])
        expect(setAssistantReadsAppData('a-1', false).ok).toBe(true)
        expect([...conversationGrantsOf('c-1', 'a-1', '')]).toEqual([])
    })

    test('E9-T14: a refused off-write still ends the grants of that id', () => {
        seed()
        recordConversationGrant('c-1', 'a-1', 'bob', '')
        expect(setAssistantReadsAppData('a-1', false).ok).toBe(true)
        recordConversationGrant('c-3', 'gone', 'bob', '')
        expect(setAssistantReadsAppData('gone', false)).toEqual({ ok: false, reason: 'absent' })
        expect([...conversationGrantsOf('c-3', 'gone', '')]).toEqual([])
    })
})

describe('remembered read permissions follow the assistant record', () => {
    const seed = () => page({ utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1', readsAppData: true }, { v: 1, id: 'a-2', presetId: 'p-1', readsAppData: true }] })
    const allowed = async (id: string) => [...(await readGrantsOf(id, 'e1')).entries.keys()]
    async function remember(): Promise<void> {
        expect(await addReadGrant('a-1', 'bob', 'e1')).toBe(true)
        expect(await addReadGrant('a-2', 'bob', 'e1')).toBe(true)
    }

    test('H2 turning the switch off and on again forgets that assistant\'s permissions and no other\'s', async () => {
        seed()
        await remember()
        expect(setAssistantReadsAppData('a-1', false).ok).toBe(true)
        expect(await allowed('a-1')).toEqual([])
        expect(setAssistantReadsAppData('a-1', true).ok).toBe(true)
        expect(await allowed('a-1')).toEqual([])
        expect(await allowed('a-2')).toEqual(['bob'])
    })

    test('H2 turning the switch on alone forgets what was stored before', async () => {
        seed()
        await remember()
        expect(setAssistantReadsAppData('a-1', true).ok).toBe(true)
        expect(await allowed('a-1')).toEqual([])
    })

    test('H2 removing the record forgets its permissions', async () => {
        seed()
        await remember()
        removeAssistantRecord('a-1')
        expect(await allowed('a-1')).toEqual([])
        expect(await allowed('a-2')).toEqual(['bob'])
    })
})

describe('the reads epoch', () => {
    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    const seed = () => page({ utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1', readsAppData: true, futureKey: { n: 1 } }] })

    test('R9 every write of the switch stores a distinct fresh token and keeps the unknown keys', () => {
        seed()
        expect(setAssistantReadsAppData('a-1', false).ok).toBe(true)
        const off = listOf()[0].readsEpoch
        expect(off).toMatch(UUID)
        expect(setAssistantReadsAppData('a-1', true).ok).toBe(true)
        const on = listOf()[0].readsEpoch
        expect(on).toMatch(UUID)
        expect(on).not.toBe(off)
        expect(listOf()[0]).toMatchObject({ readsAppData: true, futureKey: { n: 1 } })
    })

    test('R9 two copies of one list turned off separately get different tokens (not a counter)', () => {
        seed()
        const snapshot = structuredClone(listOf())
        setAssistantReadsAppData('a-1', false)
        const first = listOf()[0].readsEpoch
        DBState.db.utilityAssistants = structuredClone(snapshot) as unknown as typeof DBState.db.utilityAssistants
        setAssistantReadsAppData('a-1', false)
        expect(listOf()[0].readsEpoch).not.toBe(first)
    })

    test('R12 the toggle seed (reading on) stores a token and the boot seed (reading off) stores no key', () => {
        page({ taskPresets: [{ id: BUILTIN_IRIS_PRESET_ID, name: 'Iris' }, ...PRESETS] })
        expect(seedBuiltinIris({ readsAppData: true }).ok).toBe(true)
        expect(listOf()[0].readsEpoch).toMatch(UUID)
        page({ taskPresets: [{ id: BUILTIN_IRIS_PRESET_ID, name: 'Iris' }, ...PRESETS] })
        expect(seedBuiltinIris({ readsAppData: false }).ok).toBe(true)
        expect(Object.hasOwn(listOf()[0], 'readsEpoch')).toBe(false)
    })

    test('G2 every other editor keeps the token byte-equal (compatibility guard)', () => {
        const token = '0f3c9a52-7d1e-4b8a-9c21-5e6f4a7b8c90'
        page({ utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1', readsAppData: true, readsEpoch: token }] })
        expect(renameAssistant('a-1', 'New').ok).toBe(true)
        expect(setAssistantPreset('a-1', 'p-2').ok).toBe(true)
        expect(setAssistantPersona('a-1', 'A persona').ok).toBe(true)
        expect(setAssistantMemory('a-1', true).ok).toBe(true)
        expect(setDefaultAssistant('a-1').ok).toBe(true)
        expect(listOf()[0].readsEpoch).toBe(token)
    })

    test('G6 a duplicate carries no token (compatibility guard)', () => {
        page({ utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1', readsAppData: true, readsEpoch: 'e-1' }] })
        const made = duplicateAssistant('a-1')
        expect(made.ok).toBe(true)
        expect(Object.hasOwn(listOf()[1], 'readsEpoch')).toBe(false)
    })

    test('G7 a refused off writes nothing, changes no token and clears the local grants (compatibility guard)', () => {
        const container = { v: 9 }
        page({ utilityAssistants: container })
        recordConversationGrant('c-9', 'a-1', 'bob', '')
        expect(setAssistantReadsAppData('a-1', false)).toEqual({ ok: false, reason: 'container' })
        expect(DBState.db.utilityAssistants).toBe(container)
        expect([...conversationGrantsOf('c-9', 'a-1', '')]).toEqual([])
        const list = [{ v: 1, id: 'a-1', presetId: 'p-1', readsAppData: true }]
        page({ utilityAssistants: list })
        expect(setAssistantReadsAppData('gone', false)).toEqual({ ok: false, reason: 'absent' })
        expect(DBState.db.utilityAssistants).toBe(list)
        expect(Object.hasOwn(list[0], 'readsEpoch')).toBe(false)
    })
})

describe('T5 (new API): the emotion method setter and its copy', () => {
    const STORED = { v: 1, id: 'a-1', presetId: 'p-1', name: 'Helper', memory: true, future: { deep: [1] } }

    test('set, change and off keep every other key, and off removes the key', () => {
        page({ utilityAssistants: [{ ...STORED }] })
        expect(setAssistantEmotionMethod('a-1', 'device')).toEqual({ ok: true, id: 'a-1' })
        expect(listOf()[0]).toEqual({ ...STORED, emotionMethod: 'device' })
        expect(setAssistantEmotionMethod('a-1', 'decision').ok).toBe(true)
        expect(listOf()[0]).toEqual({ ...STORED, emotionMethod: 'decision' })
        expect(setAssistantEmotionMethod('a-1', 'off').ok).toBe(true)
        expect(listOf()[0]).toEqual(STORED)
        expect(Object.hasOwn(listOf()[0], 'emotionMethod')).toBe(false)
    })

    test('off on an absent key writes nothing, and a known method replaces an unknown stored value', () => {
        const list = [{ ...STORED }]
        page({ utilityAssistants: list })
        expect(setAssistantEmotionMethod('a-1', 'off').ok).toBe(true)
        expect(DBState.db.utilityAssistants).toBe(list)
        page({ utilityAssistants: [{ ...STORED, emotionMethod: 'later' }] })
        expect(setAssistantEmotionMethod('a-1', 'model').ok).toBe(true)
        expect(listOf()[0].emotionMethod).toBe('model')
    })

    test('a container, an absent or unreadable record and a delete in progress are refused and change nothing', () => {
        const container = { v: 9 }
        page({ utilityAssistants: container })
        expect(setAssistantEmotionMethod('a-1', 'device')).toEqual({ ok: false, reason: 'container' })
        expect(DBState.db.utilityAssistants).toBe(container)
        const list = [{ v: 2, id: 'future', presetId: 'p-1' }, { ...STORED }]
        page({ utilityAssistants: list })
        expect(setAssistantEmotionMethod('future', 'device')).toEqual({ ok: false, reason: 'unreadable' })
        expect(setAssistantEmotionMethod('gone', 'device')).toEqual({ ok: false, reason: 'absent' })
        markAssistantDeleting('a-1')
        expect(setAssistantEmotionMethod('a-1', 'device')).toEqual({ ok: false, reason: 'deleting' })
        clearAssistantDeleting('a-1')
        expect(DBState.db.utilityAssistants).toBe(list)
    })

    test('duplicate copies a known method and drops an unknown one', () => {
        page({ utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1', emotionMethod: 'decision' }, { v: 1, id: 'a-2', presetId: 'p-1', emotionMethod: 'later' }] })
        const known = idOf(duplicateAssistant('a-1'))
        expect(listOf()[2]).toEqual({ v: 1, id: known, presetId: 'p-1', emotionMethod: 'decision' })
        const unknown = idOf(duplicateAssistant('a-2'))
        expect(listOf()[3]).toEqual({ v: 1, id: unknown, presetId: 'p-1' })
    })
})

describe('T6 guard: other edits keep a method this build does not know', () => {
    test('rename and the reads switch keep emotionMethod later', () => {
        page({ utilityAssistants: [{ v: 1, id: 'a-1', presetId: 'p-1', emotionMethod: 'later' }] })
        expect(renameAssistant('a-1', 'New').ok).toBe(true)
        expect(setAssistantReadsAppData('a-1', true).ok).toBe(true)
        expect(listOf()[0].emotionMethod).toBe('later')
    })
})
