/**
 * Memory eligibility of stored Hybrid turns (Hybrid v2 M1): which turns may become automatic-memory sources. Every fixture
 * is built through the real store writers with the file-context mark as a turn extra, the way the producer will pass it.
 * There is no pre-existing defect: rows are new-contract tests (evidence: mutant kills), diagnostics that pin an accepted
 * limitation, or guards.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { DBState } from '../../../stores.svelte'
import { readCompaction, readFileContextMark, type Conversation, type ConversationRecord, type Placeholder, type Turn } from '../conversations/conversationModel'
import {
    appendUserTurn, createConversation, getSavedConversation, newConversationRecord, resetConversationWriter, setConversationHooks,
    settleAssistantTurn, storedStep, writeRecordField,
} from '../conversations/conversationStore'
import { classifyTurns, fileContextBoundary, placeOf, retrievalSources, type TurnClass } from '../conversations/memoryEligibility'

const CANARY = 'CANARY-7f3a91'
const CTX = { fileCtx: 'ctx' }
const TASK = { fileCtx: 'task' }

const turn = (id: string, role: 'user' | 'assistant', content: string, extra: Partial<Turn> = {}): Turn => ({ id, role, content, at: 1000, ...(role === 'assistant' ? { state: 'done' } : {}), ...extra })

type Spec = [role: 'user' | 'assistant', content: string, extra?: Partial<Turn>]

/**
 * A conversation written turn by turn by the store writers: `t0`, `t1`, ... Hybrid, bound to `a-1` and workspace-free unless
 * the record says otherwise; `assistantId: undefined` in `over` leaves the key out, as the producer does for an unbound chat.
 */
function build(id: string, spec: Spec[], over: Partial<ConversationRecord> = {}): Conversation {
    const record: ConversationRecord = { ...newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: id, at: 1, assistantId: 'a-1' }), ...over }
    if (Object.hasOwn(over, 'assistantId') && over.assistantId === undefined) {
        delete record.assistantId
    }
    expect(createConversation({ id, record, turns: [] }).ok).toBe(true)
    spec.forEach(([role, content, extra], index) => {
        const stored = turn(`t${index}`, role, content, extra)
        expect((role === 'user' ? appendUserTurn(id, stored, null) : settleAssistantTurn(id, stored, 0)).ok).toBe(true)
    })
    return getSavedConversation(id)!
}

const classesOf = (item: Conversation): TurnClass[] => classifyTurns(item)
const indexesOf = (item: Conversation): number[] => retrievalSources(item).map(source => source.index)

beforeEach(() => {
    DBState.db = {} as never
    resetConversationWriter()
    // A redactor that leaves the canary: the store keeps the stored error and steps as the runner would, so the tests prove the reader never exposes them.
    setConversationHooks({ requestSaveNow: vi.fn(), fetchLogRedactor: () => (_field, text) => text })
})

afterEach(() => {
    setConversationHooks(null)
    resetConversationWriter()
})

describe('T01 every rule, one fixture', () => {
    test('user turns of any mark and position are users; assistants split by the boundary and state', () => {
        const item = build('c1', [
            ['user', 'u0'],
            ['assistant', 'a1'],
            ['assistant', 'a2', { state: 'stopped' }],
            ['assistant', 'a3', { state: 'failed' }],
            ['assistant', 'a4', { state: undefined }],
            ['user', 'u5'],
            ['assistant', 'a6', CTX],
            ['user', 'u7', CTX],
            ['assistant', 'a8'],
            ['assistant', 'a9', { state: 'stopped' }],
            ['user', 'u10', TASK],
            ['user', 'u11', { fileCtx: 'future' }],
        ])
        expect(fileContextBoundary(item.turns)).toBe(6)
        expect(classesOf(item)).toEqual([
            'user', 'pre-assistant', 'interrupted', 'interrupted', 'pre-assistant', 'user', 'post-assistant',
            'user', 'post-assistant', 'post-assistant', 'user', 'unknown-mark',
        ])
        expect(indexesOf(item)).toEqual([0, 1, 4, 5, 7, 10])
    })

    test('a conversation with no mark anywhere: done and absent-state replies are sources, stopped and failed are not', () => {
        const item = build('c1', [['user', 'u0'], ['assistant', 'a1'], ['assistant', 'a2', { state: 'failed' }], ['user', 'u3']])
        expect(fileContextBoundary(item.turns)).toBeNull()
        expect(classesOf(item)).toEqual(['user', 'pre-assistant', 'interrupted', 'user'])
        expect(indexesOf(item)).toEqual([0, 1, 3])
    })
})

describe('T02 the classifier decides readability and marks, not whose memory a conversation feeds', () => {
    const marked: Spec[] = [['user', 'u0'], ['assistant', 'a1', CTX], ['user', 'u2'], ['assistant', 'a3']]

    test.each([
        ['an unbound Utility conversation', { mode: 'utility', assistantId: undefined }],
        ['a workspace-bound conversation', { workspaceId: 'w' }],
    ])('%s is classified like a bound Hybrid one: the owner and place rules belong to the source rules', (_name, over) => {
        const item = build('c1', marked, over as Partial<ConversationRecord>)
        expect(classesOf(item)).toEqual(['user', 'post-assistant', 'user', 'post-assistant'])
        expect(indexesOf(item)).toEqual([0, 2])
    })

    test('a bound Utility conversation with no workspace is classified like a Hybrid one', () => {
        const utility = build('c1', marked, { mode: 'utility' })
        const hybrid = build('c2', marked)
        expect(classesOf(utility)).toEqual(['user', 'post-assistant', 'user', 'post-assistant'])
        expect(classesOf(utility)).toEqual(classesOf(hybrid))
        expect(indexesOf(utility)).toEqual(indexesOf(hybrid))
    })

    test('an unknown mark on a user turn beats eligibility and position', () => {
        const item = build('c1', [['user', 'u0', { fileCtx: 'future' }], ['assistant', 'a1'], ['user', 'u2', { fileCtx: 7 }]])
        expect(classesOf(item)).toEqual(['unknown-mark', 'post-assistant', 'unknown-mark'])
        expect(indexesOf(item)).toEqual([])
    })
})

describe('T03 the mark reader and fail-closed values', () => {
    const odd: Array<[string, unknown]> = [['null', null], ['empty string', ''], ['false', false], ['zero', 0], ['object', {}], ['wrong case', 'TASK'], ['future value', 'future']]

    test('known values read as themselves, absent as absent', () => {
        expect(readFileContextMark(turn('t', 'user', 'x'))).toBe('absent')
        expect(readFileContextMark(turn('t', 'assistant', 'x', CTX))).toBe('ctx')
        expect(readFileContextMark(turn('t', 'user', 'x', TASK))).toBe('task')
    })

    test.each(odd)('%s reads unknown, is never a source and sets the boundary, on either role', (_name, value) => {
        const onAssistant = build('c1', [['user', 'u0'], ['assistant', 'a1', { fileCtx: value }], ['user', 'u2']])
        expect(readFileContextMark(onAssistant.turns[1])).toBe('unknown')
        expect(fileContextBoundary(onAssistant.turns)).toBe(1)
        expect(classesOf(onAssistant)).toEqual(['user', 'unknown-mark', 'user'])

        const onUser = build('c2', [['user', 'u0', { fileCtx: value }], ['assistant', 'a1']])
        expect(readFileContextMark(onUser.turns[0])).toBe('unknown')
        expect(fileContextBoundary(onUser.turns)).toBe(0)
        expect(classesOf(onUser)).toEqual(['unknown-mark', 'post-assistant'])
    })
})

describe('T04 boundary shapes', () => {
    test('(a) Design X: an unmarked trigger user turn, the first marked turn is the reply', () => {
        const item = build('c1', [['user', 'u0'], ['assistant', 'a1'], ['user', 'u2'], ['assistant', 'a3', CTX], ['user', 'u4'], ['assistant', 'a5', CTX]])
        expect(fileContextBoundary(item.turns)).toBe(3)
        expect(classesOf(item)).toEqual(['user', 'pre-assistant', 'user', 'post-assistant', 'user', 'post-assistant'])
    })

    test('(b) a marked first user turn is the boundary, and is itself a user source', () => {
        const item = build('c1', [['user', 'u0', TASK], ['assistant', 'a1', CTX]])
        expect(fileContextBoundary(item.turns)).toBe(0)
        expect(classesOf(item)).toEqual(['user', 'post-assistant'])
    })

    test('(c) an unmarked first user turn then a marked reply: boundary is the reply, same sources as (b)', () => {
        const item = build('c1', [['user', 'u0'], ['assistant', 'a1', CTX]])
        expect(fileContextBoundary(item.turns)).toBe(1)
        expect(classesOf(item)).toEqual(['user', 'post-assistant'])
        const marked = build('c2', [['user', 'u0', TASK], ['assistant', 'a1', CTX]])
        expect(indexesOf(item)).toEqual(indexesOf(marked))
    })
})

describe('T05 older-writer shapes after the boundary', () => {
    test('unmarked assistant after the boundary is post, unmarked user after it is a user', () => {
        const item = build('c1', [['user', 'u0'], ['assistant', 'a1', CTX], ['user', 'u2'], ['assistant', 'a3']])
        expect(classesOf(item)).toEqual(['user', 'post-assistant', 'user', 'post-assistant'])
    })

    test('two marked exchanges: the boundary is the first, not the last', () => {
        const item = build('c1', [['user', 'u0'], ['assistant', 'a1', CTX], ['user', 'u2'], ['assistant', 'a3', CTX], ['assistant', 'a4']])
        expect(fileContextBoundary(item.turns)).toBe(1)
        expect(classesOf(item)).toEqual(['user', 'post-assistant', 'user', 'post-assistant', 'post-assistant'])
    })

    test('a marked user turn then an unmarked reply: the reply is at or after the boundary and is post', () => {
        const item = build('c1', [['user', 'u0', CTX], ['assistant', 'a1']])
        expect(fileContextBoundary(item.turns)).toBe(0)
        expect(classesOf(item)).toEqual(['user', 'post-assistant'])
    })
})

describe('T06 workspace conversations: replies are sources unless a mark says otherwise', () => {
    test('assistant turns at or after the file-context boundary and unknown marks are excluded; user turns stay users; unmarked replies are sources', () => {
        const item = build('c1', [
            ['user', 'u0'],
            ['assistant', 'unmarked reply'],
            ['user', 'u2', CTX],
            ['assistant', 'marked reply', CTX],
            ['assistant', 'unmarked after the boundary'],
            ['user', 'u5', { fileCtx: 'future' }],
        ], { workspaceId: 'w' })
        expect(classesOf(item)).toEqual(['user', 'pre-assistant', 'user', 'post-assistant', 'post-assistant', 'unknown-mark'])
        expect(indexesOf(item)).toEqual([0, 1, 2])
    })

    test('an unmarked workspace reply that quotes file text is a source (MC-14498 item 7)', () => {
        const item = build('c1', [['user', 'read my file'], ['assistant', `the file says ${CANARY}`]], { workspaceId: 'w' })
        expect(retrievalSources(item)[1].text).toContain(CANARY)
    })

    test('placeOf: null is outside workspaces, a non-empty string is a workspace, anything else is unreadable', () => {
        const place = (workspaceId: unknown) => placeOf({ ...newConversationRecord({ workspaceId: null, preset: null, firstText: 'x', at: 1 }), workspaceId: workspaceId as never })
        expect(place(null)).toEqual({ kind: 'none' })
        expect(place('w')).toEqual({ kind: 'workspace', id: 'w' })
        for (const odd of ['', 0, 7, {}, [], false, undefined]) {
            expect(place(odd)).toEqual({ kind: 'unreadable' })
        }
    })
})

describe('T07a conversations that are never eligible', () => {
    const spec: Spec[] = [['user', 'u0'], ['assistant', 'a1'], ['user', 'u2']]

    test.each<[string, Partial<ConversationRecord>]>([
        ['an unknown mode', { mode: 'future' }],
        ['an object workspace id', { workspaceId: {} as never }],
        ['a zero workspace id', { workspaceId: 0 as never }],
        ['an empty workspace id', { workspaceId: '' }],
        ['a record needing a newer build', { req: ['future-token'] }],
    ])('%s: every turn is excluded and user turns are present', (_name, over) => {
        const item = build('c1', spec, over)
        expect(item.turns.filter(stored => stored.role === 'user')).toHaveLength(2)
        expect(classesOf(item)).toEqual(['excluded', 'excluded', 'excluded'])
        expect(retrievalSources(item)).toEqual([])
    })

    test('a turn the build cannot read (no id, unknown role, unknown state) makes the conversation read-only and excluded', () => {
        const noId = { role: 'user', content: 'u0', at: 1 } as unknown as Turn
        const oddRole = turn('t1', 'user', 'u1', { role: 'system' })
        const oddState = turn('t2', 'assistant', 'a2', { state: 'future' })
        for (const [name, bad] of [['id', noId], ['role', oddRole], ['state', oddState]] as const) {
            const record = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: name, at: 1 })
            expect(createConversation({ id: name, record, turns: [turn('ok', 'user', 'typed'), bad] }).ok).toBe(true)
            const item = getSavedConversation(name)!
            expect(classesOf(item)).toEqual(['excluded', 'excluded'])
            expect(retrievalSources(item)).toEqual([])
        }
    })

    test('a placeholder yields nothing', () => {
        const placeholder: Placeholder = { id: 'p', storedEntry: { id: 'p' }, cause: 'damaged' }
        expect(classifyTurns(placeholder)).toEqual([])
        expect(retrievalSources(placeholder)).toEqual([])
    })
})

describe('T07 interrupted replies before the boundary', () => {
    test('stopped and failed replies are never sources even without any mark', () => {
        const item = build('c1', [['user', 'u0'], ['assistant', 'a1', { state: 'stopped' }], ['user', 'u2'], ['assistant', 'a3', { state: 'failed', capped: 'rounds' }]])
        expect(classesOf(item)).toEqual(['user', 'interrupted', 'user', 'interrupted'])
        expect(indexesOf(item)).toEqual([0, 2])
    })
})

describe('T08 only content is exposed', () => {
    test('error, steps and the compaction summary never reach a source text', () => {
        const carriers = { error: `request failed ${CANARY}`, steps: [storedStep({ name: 'read_file', redacted: `${CANARY}.txt`, outcome: 'ran' })] }
        const item = build('c1', [
            ['user', 'earlier question'],
            ['assistant', 'plain reply one', carriers],
            ['assistant', 'plain reply two', { ...carriers, state: undefined }],
            ['user', 'next question'],
            ['assistant', 'tail', CTX],
        ])
        expect(writeRecordField('c1', { key: 'compaction', value: { summary: `summary of ${CANARY}`, through: 't3', createdAt: 5, modelKey: 'm' } }).ok).toBe(true)
        const stored = getSavedConversation('c1')!

        // The stored turns still hold the canary in the carrier fields, so a clean result is the reader's doing.
        for (const index of [1, 2]) {
            expect(stored.turns[index].error).toContain(CANARY)
            expect(stored.turns[index].steps?.[0].summary).toContain(CANARY)
        }
        expect(readCompaction(stored)?.summary).toContain(CANARY)

        const sources = retrievalSources(stored)
        expect(sources.map(source => source.index)).toEqual([0, 1, 2, 3])
        for (const source of sources) {
            expect(source.text).toBe(stored.turns[source.index].content)
            expect(Object.keys(source).sort()).toEqual(['conversationId', 'index', 'role', 'text', 'turnId'])
        }
        expect(JSON.stringify(sources)).not.toContain(CANARY)
    })
})

describe('T09 no classification cache', () => {
    test('classifying again after an append reflects the new turn', () => {
        const first = build('c1', [['user', 'u0'], ['assistant', 'a1']])
        expect(classesOf(first)).toEqual(['user', 'pre-assistant'])
        expect(settleAssistantTurn('c1', turn('t2', 'assistant', 'a2', CTX), 0).ok).toBe(true)
        const second = getSavedConversation('c1')!
        expect(classesOf(second)).toEqual(['user', 'pre-assistant', 'post-assistant'])
        expect(fileContextBoundary(second.turns)).toBe(2)
        expect(indexesOf(second)).toEqual([0, 1])
    })
})

describe('T14 the canary end to end', () => {
    test('no canary reaches a source; every user turn does', () => {
        const item = build('c1', [
            ['user', 'typed turn zero'],
            ['user', 'please read my file'],
            ['assistant', `The file says ${CANARY}`, CTX],
            ['user', 'a typed follow-up'],
            ['assistant', `again ${CANARY}`, CTX],
            ['assistant', `cut off ${CANARY}`, { ...CTX, state: 'stopped' }],
            ['assistant', '', { ...CTX, state: 'failed', error: `boom ${CANARY}` }],
            ['assistant', 'ok', { ...CTX, steps: [storedStep({ name: 'read_file', redacted: `${CANARY}.txt`, outcome: 'ran' })] }],
        ])
        expect(writeRecordField('c1', { key: 'compaction', value: { summary: `about ${CANARY}`, through: 't3', createdAt: 5, modelKey: 'm' } }).ok).toBe(true)
        const stored = getSavedConversation('c1')!

        expect(fileContextBoundary(stored.turns)).toBe(2)
        expect(JSON.stringify(stored)).toContain(CANARY)
        const sources = retrievalSources(stored)
        expect(sources.map(source => source.index)).toEqual([0, 1, 3])
        expect(sources.every(source => source.role === 'user')).toBe(true)
        expect(JSON.stringify(sources)).not.toContain(CANARY)
    })
})

describe('T19 a token only in the checklist never reaches a source (compatibility guard, passes on the base too)', () => {
    test('the checklist is a record field, not a turn: no source carries its text', () => {
        const stored = build('c1', [['user', 'typed turn'], ['assistant', 'a reply']], { checklist: { v: 1, items: [{ text: `item ${CANARY}`, status: 'todo' }] } })

        expect(JSON.stringify(stored)).toContain(CANARY)
        expect(JSON.stringify(retrievalSources(stored))).not.toContain(CANARY)
        expect(retrievalSources(stored).length).toBeGreaterThan(0)
    })
})

describe('T15 and T16 accepted limitations (diagnostics)', () => {
    test('T15: file text pasted before any file task is a user source', () => {
        const item = build('c1', [['user', `pasted ${CANARY}`], ['assistant', 'noted'], ['user', 'now read my file'], ['assistant', 'done', CTX]])
        expect(indexesOf(item)).toEqual([0, 1, 2])
        expect(retrievalSources(item)[0].text).toContain(CANARY)
    })

    test('T16: a producer that omits every reply mark is invisible to the classifier', () => {
        const item = build('c1', [['user', 'read my file'], ['assistant', `the file says ${CANARY}`]])
        expect(fileContextBoundary(item.turns)).toBeNull()
        expect(classesOf(item)).toEqual(['user', 'pre-assistant'])
        expect(retrievalSources(item)[1].text).toContain(CANARY)
    })
})

describe('T17 user text after the boundary is retrieved', () => {
    test('pasted text on a user turn with an absent, ctx or task mark is a source; an unknown mark is not', () => {
        const item = build('c1', [
            ['user', 'u0'],
            ['assistant', 'a1', CTX],
            ['user', `paste ${CANARY}`],
            ['user', `paste ${CANARY}`, CTX],
            ['user', `paste ${CANARY}`, TASK],
            ['user', `paste ${CANARY}`, { fileCtx: 'future' }],
        ])
        expect(indexesOf(item)).toEqual([0, 2, 3, 4])
        expect(retrievalSources(item).slice(1).every(source => source.text.includes(CANARY))).toBe(true)
    })
})
