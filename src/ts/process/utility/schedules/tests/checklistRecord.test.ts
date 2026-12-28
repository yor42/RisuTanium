/**
 * The outbox record of a checklist a run changed on the server: the digest of a list, the header line, the reader of a listed
 * record and what a conversation can take of it. Pure; nothing is faked.
 */
import { describe, expect, test } from 'vitest'
import { CHECKLIST_TEXT_MAX, type ChecklistItem } from '../../conversations/checklist'
import type { Conversation, Turn } from '../../conversations/conversationModel'
import { checklistHeader, isChecklistItem, listBasis, listState, readChecklistRecord, replyTurnOf, tookSteps, type ChecklistBlob } from '../checklistRecord'

const EMPTY = '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'
const ONE_TODO = 'f1078c865cd79c65f7100e4d692b1398b407b7f45d640a5ba2989026ddf41b47'
const OLD: ChecklistItem[] = [{ text: 'water the plants', status: 'todo' }]
const NEW: ChecklistItem[] = [{ text: 'water the plants', status: 'done' }]
const KEY = '00000000-0000-4000-8000-000000000001'
const REPLY = '00000000-0000-4000-8000-000000000002'

const blob = (over: Partial<ChecklistBlob> = {}): ChecklistBlob => ({
    conversationId: 'c1', reply: REPLY, basis: ONE_TODO, createdAt: 1_797_681_600_000, policy: 'deny', items: NEW, ...over,
})
const line = (over: Partial<ChecklistBlob> = {}): string => checklistHeader({ key: KEY, restoreGen: 0, at: 1_797_681_600_000, blob: blob(over) })
const listed = (header: Record<string, unknown>) => ({ key: KEY, class: 'deliver', header })
const headerOf = () => JSON.parse(line()) as Record<string, unknown> & { blob: Record<string, unknown> }

describe('B1 the digest', () => {
    test('pins the digest of an empty list and of one item', () => {
        expect(listBasis([])).toBe(EMPTY)
        expect(listBasis(OLD)).toBe(ONE_TODO)
    })

    test('counts text, status, order and count only', () => {
        const two: ChecklistItem[] = [{ text: 'a', status: 'todo' }, { text: 'b', status: 'todo' }]
        expect(listBasis([{ status: 'todo', text: 'water the plants' } as ChecklistItem])).toBe(ONE_TODO)
        for (const other of [NEW, [{ text: 'water the plant', status: 'todo' }] as ChecklistItem[], [...OLD, ...OLD], [two[1], two[0]]]) {
            expect(listBasis(other)).not.toBe(ONE_TODO)
        }
        expect(listBasis(two)).not.toBe(listBasis([two[1], two[0]]))
    })
})

describe('B1 the record', () => {
    test('the line has its members in a fixed order and no occurrence', () => {
        expect(line()).toBe('{"v":1,"kind":"checklist","key":"' + KEY + '","restoreGen":0,"at":1797681600000,"needs":["checklist"],"bodyBytes":0,"blob":{"kind":"sched-checklist","v":1,"conversationId":"c1","reply":"' + REPLY + '","basis":"' + ONE_TODO + '","createdAt":1797681600000,"policy":"deny","checklist":{"v":1,"items":[{"text":"water the plants","status":"done"}]}}}')
    })

    test('a record as built is read back', () => {
        expect(readChecklistRecord(listed(headerOf()))).toEqual({ key: KEY, blob: blob() })
        expect(isChecklistItem(listed(headerOf()))).toBe(true)
        expect(isChecklistItem({ header: { kind: 'summary' } })).toBe(false)
    })

    test.each([
        ['another header version', (h: ReturnType<typeof headerOf>) => { h.v = 2 }],
        ['no need', (h) => { h.needs = [] }],
        ['a second need', (h) => { h.needs = ['checklist', 'tool-outcomes'] }],
        ['another need', (h) => { h.needs = ['summary'] }],
        ['a body', (h) => { h.bodyBytes = 1 }],
        ['another blob kind', (h) => { h.blob.kind = 'sched' }],
        ['another blob version', (h) => { h.blob.v = 2 }],
        ['no conversation', (h) => { h.blob.conversationId = '' }],
        ['no reply', (h) => { delete h.blob.reply }],
        ['a short basis', (h) => { h.blob.basis = 'ab' }],
        ['a time that is no number', (h) => { h.blob.createdAt = '1' }],
        ['an unknown policy', (h) => { h.blob.policy = 'ask' }],
        ['no list', (h) => { delete h.blob.checklist }],
        ['a list of another version', (h) => { h.blob.checklist = { v: 2, items: [] } }],
        ['a list with an unknown member', (h) => { h.blob.checklist = { v: 1, items: [], later: 1 } }],
        ['an item with an unknown member', (h) => { h.blob.checklist = { v: 1, items: [{ text: 'a', status: 'todo', note: 'n' }] } }],
    ] as Array<[string, (h: ReturnType<typeof headerOf>) => void]>)('refuses %s', (_name, change) => {
        const header = headerOf()
        change(header)
        expect(readChecklistRecord(listed(header))).toBeNull()
    })

    test('a record that is not deliverable is not read', () => {
        expect(readChecklistRecord({ ...listed(headerOf()), class: 'dropped' })).toBeNull()
    })

    test('the largest list the model may write stays under the header limit', () => {
        const big: ChecklistItem[] = Array.from({ length: 20 }, () => ({ text: '\u{1f600}'.repeat(CHECKLIST_TEXT_MAX), status: 'in_progress' }))
        expect(new TextEncoder().encode(line({ items: big, conversationId: 'c'.repeat(64) })).length).toBeLessThan(32 * 1024)
    })
})

describe('B1 what a conversation can take', () => {
    const turn = (steps?: Turn['steps']): Turn => ({ id: `${REPLY}/a`, role: 'assistant', content: 'r', at: 1, ...(steps === undefined ? {} : { steps }) })
    const chat = (items: ChecklistItem[] | unknown, turns: Turn[] = [turn()]): Conversation => ({
        id: 'c1', turns, record: (items === undefined ? {} : { checklist: Array.isArray(items) ? { v: 1, items } : items }) as Conversation['record'],
    })
    const step = (name: string, outcome: string) => ({ name, summary: '', outcome })

    test.each([
        ['no reply turn', chat(OLD, []), 'no-reply'],
        ['an unreadable stored list', chat({ v: 2, items: [] }), 'unreadable'],
        ['a step that already ran', chat(OLD, [turn([step('update_checklist', 'ran')])]), 'taken'],
        ['the list the run started from', chat(OLD), 'fits'],
        ['the run\'s own list', chat(NEW), 'fits'],
        ['another list', chat([{ text: 'x', status: 'todo' }]), 'changed'],
        ['another tool that ran', chat(OLD, [turn([step('folder_write', 'ran'), step('update_checklist', 'refused')])]), 'fits'],
    ] as Array<[string, Conversation, string]>)('%s', (_name, saved, state) => {
        expect(listState(saved, blob())).toBe(state)
    })

    test('absent, null and empty lists are one', () => {
        for (const stored of [undefined, null, []]) {
            expect(listState(chat(stored), blob({ basis: EMPTY }))).toBe('fits')
        }
    })

    test('the reply turn is the one of the reply key, and its refused checklist calls read as run', () => {
        const held = turn([step('update_checklist', 'refused'), step('folder_write', 'refused'), step('update_checklist', 'refused')])
        expect(replyTurnOf(chat(OLD, [held]), blob())).toBe(held)
        expect(tookSteps(held)!.map((each) => each.outcome)).toEqual(['ran', 'refused', 'ran'])
        expect(tookSteps(turn())).toBeUndefined()
        expect(tookSteps(turn([step('folder_write', 'ran')]))).toBeUndefined()
    })
})
