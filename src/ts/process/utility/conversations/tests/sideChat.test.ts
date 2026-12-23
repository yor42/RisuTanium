/**
 * Side-chat rules over conversation lists: the key reading rules, finding the one side chat of a pair, the display facts,
 * the record target and the producer of the key. Records come from the real `newConversationRecord` producer; the member
 * under test is then added the way a newer build would write it.
 */
import { describe, expect, test, vi } from 'vitest'

vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { irisBucketKey, IRIS_GENERAL_KEY } from '../../../../iris/irisDialogue'
import {
    exemptFromCount, importedKeyOf, IRIS_IMPORT_GENERAL_KEY, isSideChatRecord, readImportedFrom, readSideChatKey, sameSideChatKey, type Conversation, type ImportedFromRead, type SideChatKey, type Turn,
} from '../conversationModel'
import { newConversationRecord } from '../conversationStore'
import { earlierSideChatIds, findSideChatIn, irisHistoryClassOf, recordTargetOf, sideChatSubjectOf, sideChatSubjectOfKey } from '../sideChat'

const turns: Turn[] = [{ id: 't1', role: 'user', content: 'q', at: 1 }]

function conv(id: string, fields: { sideChatOf?: SideChatKey, member?: unknown, assistantId?: string | null, at?: number, mode?: string, extra?: Record<string, unknown> } = {}): Conversation {
    const record = newConversationRecord({
        mode: fields.mode ?? 'hybrid', workspaceId: null, preset: null, firstText: id, at: fields.at ?? 1,
        assistantId: fields.assistantId === undefined ? 'A' : fields.assistantId, sideChatOf: fields.sideChatOf,
    })
    if ('member' in fields) {
        Reflect.set(record, 'sideChatOf', fields.member)
    }
    return { id, record: { ...record, ...fields.extra }, turns: [...turns] }
}

const K: SideChatKey = { k: 'general' }

describe('E2b-T32: reading the key', () => {
    test.each([
        ['character without id', { k: 'character' }],
        ['character with empty id', { k: 'character', id: '' }],
        ['group with a non-string id', { k: 'group', id: 5 }],
        ['a string', 'x'],
        ['null', null],
        ['an empty object', {}],
        ['an array', []],
        ['an unknown kind', { k: 'module', id: 'm' }],
    ])('%s is unreadable and still a side chat', (_name, member) => {
        const record = conv('r', { member }).record
        expect(readSideChatKey(record)).toEqual({ kind: 'unreadable' })
        expect(isSideChatRecord(record)).toBe(true)
        expect(exemptFromCount(record)).toBe(true)
    })

    test('a general key ignores an id, and extra members of a known kind are ignored when reading', () => {
        expect(readSideChatKey(conv('g', { member: { k: 'general', id: 'x' } }).record)).toEqual({ kind: 'key', key: { k: 'general' } })
        expect(readSideChatKey(conv('c', { member: { k: 'character', id: 'c', extra: 1 } }).record)).toEqual({ kind: 'key', key: { k: 'character', id: 'c' } })
    })

    test('a record without the member is none, and neither a side chat nor exempt', () => {
        const record = conv('plain').record
        expect(readSideChatKey(record)).toEqual({ kind: 'none' })
        expect(isSideChatRecord(record)).toBe(false)
        expect(exemptFromCount(record)).toBe(false)
    })

    test('an unreadable-keyed record is never found and never earlier, and is carried unchanged', () => {
        const unreadable = conv('u', { member: { k: 'module', id: 'm' } })
        const before = JSON.stringify(unreadable)
        const list = [unreadable, conv('a', { sideChatOf: K })]
        expect(findSideChatIn(list, K, 'A')?.id).toBe('a')
        expect(earlierSideChatIds(list)).toEqual([])
        expect(JSON.stringify(unreadable)).toBe(before)
    })

    test('sameSideChatKey: a group key never matches a character key with the same id; general ignores ids', () => {
        expect(sameSideChatKey({ k: 'group', id: 'x' }, { k: 'character', id: 'x' })).toBe(false)
        expect(sameSideChatKey({ k: 'character', id: 'x' }, { k: 'character', id: 'y' })).toBe(false)
        expect(sameSideChatKey({ k: 'general' }, { k: 'general' })).toBe(true)
    })

    test('an importedFrom record is exempt without being a side chat', () => {
        const record = conv('imp', { extra: { importedFrom: 'current_dialogue' } }).record
        expect(isSideChatRecord(record)).toBe(false)
        expect(exemptFromCount(record)).toBe(true)
    })
})

describe('E2b-T11: the one side chat of a pair', () => {
    test('the later list position opens, regardless of createdAt', () => {
        const list = [conv('first', { sideChatOf: K, at: 50 }), conv('second', { sideChatOf: K, at: 1 })]
        expect(findSideChatIn(list, K, 'A')?.id).toBe('second')
        expect(earlierSideChatIds(list)).toEqual(['first'])
    })

    test('a later read-only record is skipped for the earlier writable one, and stays exempt', () => {
        const list = [conv('writable', { sideChatOf: K }), conv('newer', { sideChatOf: K, mode: 'future-mode' })]
        expect(findSideChatIn(list, K, 'A')?.id).toBe('writable')
        expect(earlierSideChatIds(list)).toEqual(['newer'])
        expect(exemptFromCount(list[1].record)).toBe(true)
    })

    test('another assistant\'s side chat is another pair', () => {
        const list = [conv('forA', { sideChatOf: K, assistantId: 'A' }), conv('forB', { sideChatOf: K, assistantId: 'B' })]
        expect(findSideChatIn(list, K, 'A')?.id).toBe('forA')
        expect(findSideChatIn(list, K, 'B')?.id).toBe('forB')
        expect(earlierSideChatIds(list)).toEqual([])
    })

    test('group and character keys with the same id are different pairs', () => {
        const list = [conv('ch', { sideChatOf: { k: 'character', id: 'x' } }), conv('gr', { sideChatOf: { k: 'group', id: 'x' } })]
        expect(findSideChatIn(list, { k: 'group', id: 'x' }, 'A')?.id).toBe('gr')
        expect(findSideChatIn(list, { k: 'character', id: 'x' }, 'A')?.id).toBe('ch')
    })
})

describe('E2b-T6: the display facts', () => {
    const slots = [{ chaId: 'here' }, { chaId: 'trashed', trashTime: 5 } as { chaId: string }]

    test('a purged character is removed; a trashed holder is not; the record stays listed and exempt', () => {
        const purged = conv('p', { sideChatOf: { k: 'character', id: 'gone' } })
        const trashed = conv('t', { sideChatOf: { k: 'character', id: 'trashed' } })
        expect(sideChatSubjectOf(purged, slots)).toEqual({ kind: 'character', chaId: 'gone', removed: true })
        expect(sideChatSubjectOf(trashed, slots)).toEqual({ kind: 'character', chaId: 'trashed', removed: false })
        expect(exemptFromCount(purged.record)).toBe(true)
    })

    test('group, general, unreadable and ordinary records', () => {
        expect(sideChatSubjectOf(conv('g', { sideChatOf: { k: 'group', id: 'x' } }), [{ chaId: 'x', type: 'group' }])).toEqual({ kind: 'group', id: 'x', removed: false })
        expect(sideChatSubjectOf(conv('n', { sideChatOf: K }), slots)).toEqual({ kind: 'general' })
        expect(sideChatSubjectOf(conv('u', { member: 3 }), slots)).toEqual({ kind: 'unreadable' })
        expect(sideChatSubjectOf(conv('o'), slots)).toBeNull()
    })

    test('T15: a group no slot holds is removed; a held one is not; the open state and the saved record read alike', () => {
        const key: SideChatKey = { k: 'group', id: 'x' }
        expect(sideChatSubjectOf(conv('g', { sideChatOf: key }), slots)).toEqual({ kind: 'group', id: 'x', removed: true })
        expect(sideChatSubjectOf(conv('g', { sideChatOf: key }), [{ chaId: 'x', type: 'group' }])).toEqual({ kind: 'group', id: 'x', removed: false })
        // The transient open state (an unsaved draft) and its later saved record are the same subject.
        expect(sideChatSubjectOfKey({ kind: 'key', key }, slots)).toEqual(sideChatSubjectOf(conv('g', { sideChatOf: key }), slots))
        expect(sideChatSubjectOfKey({ kind: 'none' }, slots)).toBeNull()
        expect(sideChatSubjectOfKey({ kind: 'unreadable' }, slots)).toEqual({ kind: 'unreadable' })
        expect(sideChatSubjectOfKey({ kind: 'key', key: { k: 'character', id: 'gone' } }, slots)).toEqual({ kind: 'character', chaId: 'gone', removed: true })
    })
})

describe('recordTargetOf', () => {
    const NONE: ImportedFromRead = { kind: 'none' }

    test('a character key names its character; group, general and unreadable name none; the rule applies to neither', () => {
        expect(recordTargetOf({ kind: 'key', key: { k: 'character', id: 'x' } }, NONE, false)).toEqual({ kind: 'character', chaId: 'x' })
        expect(recordTargetOf({ kind: 'key', key: { k: 'group', id: 'x' } }, NONE, false)).toEqual({ kind: 'none' })
        expect(recordTargetOf({ kind: 'key', key: K }, NONE, false)).toEqual({ kind: 'none' })
        expect(recordTargetOf({ kind: 'unreadable' }, NONE, false)).toEqual({ kind: 'none' })
        expect(recordTargetOf({ kind: 'none' }, NONE, false)).toEqual({ kind: 'rule' })
    })

    test('T31: the clear turns a character key into none and changes no other branch', () => {
        expect(recordTargetOf({ kind: 'key', key: { k: 'character', id: 'x' } }, NONE, true)).toEqual({ kind: 'none' })
        expect(recordTargetOf({ kind: 'key', key: { k: 'character', id: 'x' } }, NONE, false)).toEqual({ kind: 'character', chaId: 'x' })
        expect(recordTargetOf({ kind: 'key', key: { k: 'group', id: 'x' } }, NONE, true)).toEqual({ kind: 'none' })
        expect(recordTargetOf({ kind: 'key', key: K }, NONE, true)).toEqual({ kind: 'none' })
        expect(recordTargetOf({ kind: 'unreadable' }, NONE, true)).toEqual({ kind: 'none' })
        // An import and the selection rule are never affected by the clear (guard half: passes on a base that ignores the argument).
        expect(recordTargetOf({ kind: 'none' }, { kind: 'entry', id: 'x' }, true)).toEqual({ kind: 'character', chaId: 'x' })
        expect(recordTargetOf({ kind: 'none' }, { kind: 'general' }, true)).toEqual({ kind: 'none' })
        expect(recordTargetOf({ kind: 'none' }, NONE, true)).toEqual({ kind: 'rule' })
    })

    test('T23: an import of a character bucket names that character; a general or unreadable import names none', () => {
        expect(recordTargetOf({ kind: 'none' }, { kind: 'entry', id: 'x' }, false)).toEqual({ kind: 'character', chaId: 'x' })
        expect(recordTargetOf({ kind: 'none' }, { kind: 'general' }, false)).toEqual({ kind: 'none' })
        expect(recordTargetOf({ kind: 'none' }, { kind: 'unreadable' }, false)).toEqual({ kind: 'none' })
    })

    test('T23: a side-chat key decides before an import, and an unreadable key names none even beside an entry import', () => {
        expect(recordTargetOf({ kind: 'key', key: K }, { kind: 'entry', id: 'x' }, false)).toEqual({ kind: 'none' })
        expect(recordTargetOf({ kind: 'key', key: { k: 'character', id: 'a' } }, { kind: 'entry', id: 'x' }, false)).toEqual({ kind: 'character', chaId: 'a' })
        expect(recordTargetOf({ kind: 'unreadable' }, { kind: 'entry', id: 'x' }, false)).toEqual({ kind: 'none' })
    })
})

describe('T23: reading importedFrom and producing it', () => {
    test.each([
        ['current_dialogue', { kind: 'general' }],
        ['dialogue:abc', { kind: 'entry', id: 'abc' }],
        ['dialogue:', { kind: 'unreadable' }],
        ['unreadable:current_dialogue', { kind: 'unreadable' }],
        [42, { kind: 'unreadable' }],
        [null, { kind: 'unreadable' }],
    ])('%o reads as %o', (member, expected) => {
        expect(readImportedFrom(conv('i', { extra: { importedFrom: member } }).record)).toEqual(expected)
    })

    test('an absent member is none, and a present one makes the record exempt', () => {
        expect(readImportedFrom(conv('plain').record)).toEqual({ kind: 'none' })
        expect(exemptFromCount(conv('i', { extra: { importedFrom: 42 } }).record)).toBe(true)
    })

    test('the producer writes the member once, as a string, and only when given', () => {
        const base = { mode: 'hybrid', workspaceId: null, preset: null, firstText: 'x', at: 1, assistantId: 'A' }
        expect(newConversationRecord({ ...base, importedFrom: 'dialogue:c' })).toEqual({ ...newConversationRecord(base), importedFrom: 'dialogue:c' })
        expect(Object.hasOwn(newConversationRecord(base), 'importedFrom')).toBe(false)
    })

    test('the model keys are the keys irisDialogue writes', () => {
        expect(IRIS_IMPORT_GENERAL_KEY).toBe(IRIS_GENERAL_KEY)
        expect(importedKeyOf(readImportedFrom({ ...conv('e').record, importedFrom: irisBucketKey({ chaId: 'abc' }) }))).toBe(irisBucketKey({ chaId: 'abc' }))
        expect(importedKeyOf({ kind: 'general' })).toBe(irisBucketKey(null))
    })
})

describe('T2: the display class of an import', () => {
    const slots = [{ chaId: 'char', type: 'character' }, { chaId: 'grp', type: 'group' }, { chaId: 'trashed', type: 'character', trashTime: 5 } as { chaId: string }]
    const imported = (member: unknown) => conv('i', { extra: { importedFrom: member } })

    test('general, group, character, removed, trashed-holder and unreadable', () => {
        expect(irisHistoryClassOf(imported('current_dialogue'), slots)).toEqual({ kind: 'general' })
        expect(irisHistoryClassOf(imported('dialogue:grp'), slots)).toEqual({ kind: 'group', id: 'grp' })
        expect(irisHistoryClassOf(imported('dialogue:char'), slots)).toEqual({ kind: 'character', chaId: 'char' })
        expect(irisHistoryClassOf(imported('dialogue:trashed'), slots)).toEqual({ kind: 'character', chaId: 'trashed' })
        expect(irisHistoryClassOf(imported('dialogue:gone'), slots)).toEqual({ kind: 'removed', chaId: 'gone' })
        expect(irisHistoryClassOf(imported(7), slots)).toEqual({ kind: 'unreadable' })
        expect(irisHistoryClassOf(conv('plain'), slots)).toBeNull()
    })
})

describe('E2b-T35: the producer of the key', () => {
    const base = { mode: 'hybrid', workspaceId: null, preset: null, firstText: 'x', at: 1, assistantId: 'A' }

    test.each<SideChatKey>([{ k: 'character', id: 'c' }, { k: 'group', id: 'g' }, { k: 'general' }])('%o is the only added member, as a fresh plain object', (key) => {
        const input = structuredClone(key)
        const record = newConversationRecord({ ...base, sideChatOf: input })
        expect(record).toEqual({ ...newConversationRecord(base), sideChatOf: key })
        expect(record.sideChatOf).not.toBe(input)
        if (input.k !== 'general') {
            input.id = 'changed'
        }
        expect(record.sideChatOf).toEqual(key)
    })

    test('without a key the member is absent, not undefined', () => {
        expect(Object.hasOwn(newConversationRecord(base), 'sideChatOf')).toBe(false)
    })
})
