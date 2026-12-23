import { describe, expect, test } from 'vitest'
import { readOnlyReason, type Conversation, type Placeholder, type SavedConversation } from 'src/ts/process/utility/conversations/conversationModel'
import type { TaskPreset } from 'src/ts/process/utility/taskPreset'
import type { UtilityWorkspace } from 'src/ts/storage/database.svelte'
import { HYBRID_CHIP_LIMIT, HYBRID_RECENT_LIMIT, hasReadableConversation, personaChips, recentHybridRows, recentModeRows, workspaceChips } from './homeHybrid'

/**
 * The pure lists behind the Hybrid Home. Class N (new API, no pre-change base): their value is the scratch mutants they kill
 * (filter, order, limit, note mapping, chip rules). Conversation fixtures carry every `ConversationRecord` field and turns
 * the way the engine saves them, and each runnable fixture is asserted runnable so a malformed fixture cannot pass vacuously.
 */

function conversation(id: string, updatedAt: number, overrides: Record<string, unknown> = {}): Conversation {
    return {
        id,
        record: { mode: 'hybrid', workspaceId: null, preset: null, title: `title ${id}`, createdAt: 1, updatedAt, ...overrides },
        turns: [
            { id: `${id}u`, role: 'user', content: 'q', at: 1 },
            { id: `${id}a`, role: 'assistant', content: 'a', at: 2, state: 'done' },
        ],
    }
}

const placeholder = (id: string): Placeholder => ({ id, storedEntry: {}, cause: 'damaged', title: 'broken' })
const workspace = (id: string, createdAt: number): UtilityWorkspace => ({ id, name: `ws ${id}`, createdAt, files: [] })
const preset = (id: string, persona?: unknown): TaskPreset => ({ id, name: `preset ${id}`, instructions: 'x', model: 'm', ...(persona === undefined ? {} : { persona }) } as TaskPreset)
const none: ReadonlySet<string> = new Set()
const ids = (rows: Array<{ id: string }>): string[] => rows.map((row) => row.id)

describe('recentHybridRows', () => {
    test('fixtures are runnable conversations', () => {
        expect(readOnlyReason(conversation('a', 1))).toBeNull()
    })

    test('keeps only Hybrid conversations and skips placeholders', () => {
        const saved: SavedConversation[] = [
            conversation('h1', 10),
            conversation('u1', 20, { mode: 'utility' }),
            placeholder('p1'),
            conversation('h2', 5),
        ]
        expect(ids(recentHybridRows(saved, none))).toEqual(['h1', 'h2'])
    })

    // Regression reproducer (fails on the base, which lists the newer side chats first; passes after).
    test('T16: side chats are never listed and never use up a row of the limit', () => {
        const ordinary = Array.from({ length: 6 }, (_, index) => conversation(`o${index}`, 10 + index))
        const sideChats = [
            conversation('s1', 100, { sideChatOf: { k: 'general' } }),
            conversation('s2', 101, { sideChatOf: { k: 'character', id: 'x' } }),
            conversation('s3', 102, { sideChatOf: { k: 'module', id: 'unreadable' } }),
        ]

        expect(ids(recentHybridRows([...ordinary, ...sideChats], none))).toEqual(['o5', 'o4', 'o3', 'o2', 'o1'])
    })

    test('lists the newest first by updatedAt, not by createdAt or list order', () => {
        const saved = [
            conversation('old', 10, { createdAt: 900 }),
            conversation('new', 30, { createdAt: 1 }),
            conversation('mid', 20, { createdAt: 500 }),
        ]
        expect(ids(recentHybridRows(saved, none))).toEqual(['new', 'mid', 'old'])
    })

    test('lists at most five of seven', () => {
        const saved = Array.from({ length: 7 }, (_, index) => conversation(`c${index}`, index))
        const rows = recentHybridRows(saved, none)
        expect(HYBRID_RECENT_LIMIT).toBe(5)
        expect(ids(rows)).toEqual(['c6', 'c5', 'c4', 'c3', 'c2'])
    })

    test('the input list is not modified', () => {
        const saved = [conversation('a', 1), conversation('b', 3), conversation('c', 2)]
        const before = JSON.stringify(saved)
        recentHybridRows(saved, none)
        expect(JSON.stringify(saved)).toBe(before)
        expect(saved.map((item) => item.id)).toEqual(['a', 'b', 'c'])
    })

    test('a title that is absent or not a string reads as the empty string', () => {
        const rows = recentHybridRows([
            conversation('n', 3, { title: 42 }),
            conversation('u', 2, { title: undefined }),
            conversation('s', 1, { title: 'Real' }),
        ], none)
        expect(rows.map((row) => row.title)).toEqual(['', '', 'Real'])
    })

    test('notes: a newer build marks needsNewer, a deleted workspace marks workspace, a live workspace has none', () => {
        const rows = recentHybridRows([
            conversation('newer', 4, { req: ['future-feature'] }),
            conversation('gone', 3, { workspaceId: 'w-missing' }),
            conversation('live', 2, { workspaceId: 'w1' }),
            conversation('plain', 1),
        ], new Set(['w1']))
        expect(rows.map((row) => [row.id, row.note])).toEqual([
            ['newer', 'newer'],
            ['gone', 'workspace'],
            ['live', null],
            ['plain', null],
        ])
    })

    test('a read-only conversation that also lost its workspace shows the newer note', () => {
        const rows = recentHybridRows([conversation('both', 1, { req: ['future-feature'], workspaceId: 'w-missing' })], none)
        expect(rows[0].note).toBe('newer')
    })

    test('notes: a bound row whose assistant is not in the readable set, or whose binding is unreadable, is marked assistant; exact id only', () => {
        const rows = recentHybridRows([
            conversation('orphan', 6, { assistantId: 'a-gone' }),
            conversation('junk', 5, { assistantId: '' }),
            conversation('live', 3, { assistantId: 'a1' }),
            conversation('unbound', 2),
            conversation('both', 1, { assistantId: 'a-gone', workspaceId: 'w-missing' }),
        ], none, new Set(['a1']))
        expect(rows.map((row) => [row.id, row.note])).toEqual([
            ['orphan', 'assistant'], ['junk', 'assistant'], ['live', null], ['unbound', null], ['both', 'assistant'],
        ])
    })

    test('without the assistant set no row is marked, and a newer-build row keeps the newer note', () => {
        expect(recentHybridRows([conversation('orphan', 2, { assistantId: 'a-gone' })], none)[0].note).toBeNull()
        expect(recentHybridRows([conversation('n', 1, { assistantId: 'a-gone', req: ['future-feature'] })], none, none)[0].note).toBe('newer')
    })

    test('a Utility row bound to an assistant is marked by the assistant set like a Hybrid one', () => {
        const rows = recentModeRows([
            conversation('orphan', 4, { mode: 'utility', assistantId: 'a-gone' }),
            conversation('junk', 3, { mode: 'utility', assistantId: 7 }),
            conversation('live', 2, { mode: 'utility', assistantId: 'a1' }),
            conversation('unbound', 1, { mode: 'utility' }),
        ], none, 'utility', new Set(['a1']))
        expect(rows.map((row) => [row.id, row.note])).toEqual([['orphan', 'assistant'], ['junk', 'assistant'], ['live', null], ['unbound', null]])
    })

    test('a Utility row is not marked without the assistant set', () => {
        expect(recentModeRows([conversation('u', 1, { mode: 'utility', assistantId: 'a-gone' })], none, 'utility')[0].note).toBeNull()
    })

    test('the row carries the id and the updated time', () => {
        expect(recentHybridRows([conversation('x', 77)], none)).toEqual([{ id: 'x', title: 'title x', updatedAt: 77, note: null }])
    })
})

describe('hasReadableConversation', () => {
    test('is true for a conversation of either mode and false for none or only placeholders', () => {
        expect(hasReadableConversation([])).toBe(false)
        expect(hasReadableConversation([placeholder('p')])).toBe(false)
        expect(hasReadableConversation([placeholder('p'), conversation('u', 1, { mode: 'utility' })])).toBe(true)
        expect(hasReadableConversation([conversation('h', 1)])).toBe(true)
    })
})

describe('workspaceChips', () => {
    test('lists the four newest by createdAt of five', () => {
        const list = [workspace('a', 1), workspace('e', 5), workspace('c', 3), workspace('b', 2), workspace('d', 4)]
        expect(HYBRID_CHIP_LIMIT).toBe(4)
        expect(ids(workspaceChips(list))).toEqual(['e', 'd', 'c', 'b'])
    })

    test('the input list is not modified', () => {
        const list = [workspace('a', 1), workspace('b', 2)]
        workspaceChips(list)
        expect(ids(list)).toEqual(['a', 'b'])
    })
})

describe('personaChips', () => {
    test('keeps list order, drops presets without persona text and lists the first four of six', () => {
        const list = [
            preset('p1', 'voice'),
            preset('plain'),
            preset('p2', 'voice'),
            preset('blank', '   '),
            preset('p3', 'voice'),
            preset('later', 42),
            preset('p4', 'voice'),
            preset('p5', 'voice'),
            preset('p6', 'voice'),
        ]
        expect(ids(personaChips(list))).toEqual(['p1', 'p2', 'p3', 'p4'])
    })

    test('presets that are all non-persona give none', () => {
        expect(personaChips([preset('plain'), preset('blank', '')])).toEqual([])
    })
})
