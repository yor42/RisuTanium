/**
 * The saved-conversation writer (#1266 S2): copy-on-write mutations, no-ops for absent, deleted and placeholder ids, the
 * identity-memoised byte totals, the entry and page guards, the stored error scrub and the stored step rule. The database
 * is a plain object here; the dirty-tracking behaviour over the real save loop is `saveOnHide.conversations.store2`.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { entryLengthBound, worstCaseEntry } from '../../../storage/store2/codec/conversations'
import { utf8Length } from '../../../storage/store2/codec/normalize'
import { canonicalJson } from '../../../storage/store2/format/canonicalJson'
import { DBState } from '../../../stores.svelte'
import { ENTRY_MAX_BYTES, ERROR_MAX_BYTES, readAssistantBinding, STEPS_MAX, STEP_NAME_MAX, type Conversation, type Placeholder, type Turn } from '../conversations/conversationModel'
import {
    appendUserTurn, bindConversationAssistant, conversationBytes, continueCapped, createConversation, deleteAllConversations, deleteConversation, deleteOldest, deletionCandidates,
    entryGuardTripped, getSavedConversation, isConversationTombstoned, newConversationRecord, pagesFit, placeholderConversations, readableConversations,
    resetConversationWriter, saveUnsavedWhole, scrubStoredError, setConversationHooks, setConversationWriterParams, settleAssistantTurn, storeRunCards, storeRunChecklist, storedAssistantTurn,
    storedStep, tombstoneConversation, totalSavedBytes, writeChecklist, writeRecordField, writeReminderCardOutcome, noteIrisCardLeft,
} from '../conversations/conversationStore'
import * as conversationStoreExports from '../conversations/conversationStore'
import { classifyTurns, fileContextBoundary } from '../conversations/memoryEligibility'
import { conversationGrantsOf, recordConversationGrant } from '../../mcp/appdata/appDataSessionGrants'

type Db = { utilityConversations?: Array<Conversation | Placeholder> }
const db = () => DBState.db as unknown as Db
const saveNow = vi.fn()

/** A redactor with the behaviour the writer relies on: one configured key replaced by a label. */
const KEY = 'sk-CONFIGUREDKEY-1234567890'
function stubRedactor(): (field: 'response', text: string) => string {
    return (_field, text) => text.split(KEY).join('[redacted key]')
}

const turn = (id: string, role: 'user' | 'assistant', content: string, extra: Partial<Turn> = {}): Turn => ({ id, role, content, at: 1000, ...(role === 'assistant' ? { state: 'done' } : {}), ...extra })

function conversation(id: string, turns: Turn[] = [], updatedAt = 10): Conversation {
    return { id, record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: 1 }), updatedAt }, turns }
}

function seed(...list: Array<Conversation | Placeholder>): void {
    db().utilityConversations = list
}

const placeholder = (id: string): Placeholder => ({ id, storedEntry: { id, record: ['u-aaaaaaaaaaaaaaaaaaaaaaaaaa', 1, 2], chunks: [] }, cause: 'damaged' })

/** The bytes the codec would store for a conversation: the record with its version, plus the sum of the canonical turns. */
function trueBytes(value: Conversation): number {
    return utf8Length(canonicalJson({ ...value.record, v: 1 })) + value.turns.reduce((sum, item) => sum + utf8Length(canonicalJson(item)), 0)
}

beforeEach(() => {
    DBState.db = {} as never
    saveNow.mockReset()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: saveNow, fetchLogRedactor: () => stubRedactor() })
})

afterEach(() => {
    setConversationHooks(null)
    resetConversationWriter()
})

describe('bind later: bindConversationAssistant', () => {
    test('T60: absent, deleted, placeholder, read-only and bound records are refused and the list is identical', () => {
        const newer = conversation('newer', [turn('t1', 'user', 'a')])
        newer.record = { ...newer.record, mode: 'future' }
        const bound = conversation('bound', [turn('t1', 'user', 'a')])
        bound.record = { ...bound.record, assistantId: 'a1' }
        const unreadable = conversation('unreadable', [turn('t1', 'user', 'a')])
        unreadable.record = { ...unreadable.record, assistantId: null }
        const gone = conversation('gone', [turn('t1', 'user', 'a')])
        seed(newer, bound, unreadable, placeholder('ph'), gone, conversation('free', [turn('t1', 'user', 'a')]))
        deleteConversation('gone')
        saveNow.mockReset()
        const listBefore = db().utilityConversations
        const heldBefore = readableConversations()

        expect(bindConversationAssistant('nope', 'a2', 5)).toEqual({ ok: false, reason: 'absent' })
        expect(bindConversationAssistant('gone', 'a2', 5)).toEqual({ ok: false, reason: 'absent' })
        expect(bindConversationAssistant('ph', 'a2', 5)).toEqual({ ok: false, reason: 'absent' })
        expect(bindConversationAssistant('newer', 'a2', 5)).toEqual({ ok: false, reason: 'read-only' })
        expect(bindConversationAssistant('bound', 'a2', 5)).toEqual({ ok: false, reason: 'bound' })
        expect(bindConversationAssistant('unreadable', 'a2', 5)).toEqual({ ok: false, reason: 'bound' })

        expect(db().utilityConversations).toBe(listBefore)
        expect(readableConversations()).toEqual(heldBefore)
        expect(readAssistantBinding(getSavedConversation('bound')!.record)).toEqual({ kind: 'bound', id: 'a1' })
        expect(saveNow).not.toHaveBeenCalled()
    })

    test('T61: a bind writes only assistantId and boundLater, keeps the turns by identity and updatedAt, and saves at once', () => {
        const held = conversation('c1', [turn('t1', 'user', 'a'), turn('t2', 'assistant', 'b')], 77)
        seed(held, conversation('c2', [turn('t1', 'user', 'a')]))
        const other = getSavedConversation('c2')

        expect(bindConversationAssistant('c1', 'a1', 500)).toEqual({ ok: true })

        const after = getSavedConversation('c1')!
        expect(after.turns).toBe(held.turns)
        expect(after.record.updatedAt).toBe(77)
        expect(after.record.assistantId).toBe('a1')
        expect(after.record.boundLater).toEqual({ v: 1, at: 500, afterTurn: 't2' })
        const { assistantId: _a, boundLater: _b, ...rest } = after.record
        expect(rest).toEqual(held.record)
        expect(readAssistantBinding(after.record)).toEqual({ kind: 'bound', id: 'a1' })
        expect(getSavedConversation('c2')).toBe(other)
        expect(saveNow).toHaveBeenCalledTimes(1)
        expect(bindConversationAssistant('c1', 'a2', 600)).toEqual({ ok: false, reason: 'bound' })
    })

    test('T61: a chat with no turns gets boundLater without an afterTurn key', () => {
        seed(conversation('c1', []))
        expect(bindConversationAssistant('c1', 'a1', 500)).toEqual({ ok: true })
        const stored = getSavedConversation('c1')!.record.boundLater!
        expect(stored).toEqual({ v: 1, at: 500 })
        expect(Object.hasOwn(stored, 'afterTurn')).toBe(false)
    })
})

describe('copy-on-write and the saved list', () => {
    test('every mutation assigns a new list and new objects and leaves the stored ones as they were', () => {
        const first = conversation('c1', [turn('t1', 'user', 'hello'), turn('t2', 'assistant', 'hi')])
        seed(first)
        const listBefore = db().utilityConversations
        const turnsBefore = first.turns

        expect(appendUserTurn('c1', turn('t3', 'user', 'more'), { id: 'p1', name: 'P' }).ok).toBe(true)
        expect(db().utilityConversations).not.toBe(listBefore)
        const second = getSavedConversation('c1')!
        expect(second).not.toBe(first)
        expect(second.turns).not.toBe(turnsBefore)
        expect(second.record).not.toBe(first.record)
        expect(first.turns).toHaveLength(2)
        expect(first.record.preset).toBeNull()

        expect(settleAssistantTurn('c1', turn('t4', 'assistant', 'ok'), 0).ok).toBe(true)
        expect(second.turns).toHaveLength(3)
        expect(getSavedConversation('c1')!.turns.map(item => item.id)).toEqual(['t1', 't2', 't3', 't4'])

        const third = getSavedConversation('c1')!
        expect(writeRecordField('c1', { key: 'usage', value: { byModel: [] } }).ok).toBe(true)
        expect(getSavedConversation('c1')).not.toBe(third)
        expect(third.record.usage).toBeUndefined()
        expect(getSavedConversation('c1')!.turns).toBe(third.turns)
    })

    test('the byte total follows an append: a stale identity memo would under-count the limit', () => {
        seed(conversation('c1', [turn('t1', 'user', 'a'.repeat(1000))]))
        const before = conversationBytes(getSavedConversation('c1')!)
        expect(before).toBe(trueBytes(getSavedConversation('c1')!))

        appendUserTurn('c1', turn('t2', 'user', 'b'.repeat(5000)), null)
        settleAssistantTurn('c1', turn('t3', 'assistant', 'c'.repeat(7000)), 0)

        const after = getSavedConversation('c1')!
        expect(conversationBytes(after)).toBe(trueBytes(after))
        expect(conversationBytes(after)).toBeGreaterThan(before + 12000)
        expect(totalSavedBytes()).toBe(conversationBytes(after))
    })

    test('placeholders are not counted in the total and are never touched by delete all', () => {
        seed(conversation('c1', [turn('t1', 'user', 'a')]), placeholder('p1'), conversation('c2', [turn('t1', 'user', 'b')]))
        expect(totalSavedBytes()).toBe(conversationBytes(getSavedConversation('c1')!) + conversationBytes(getSavedConversation('c2')!))
        expect(readableConversations().map(item => item.id)).toEqual(['c1', 'c2'])

        expect(deleteAllConversations()).toBe(2)

        expect(db().utilityConversations).toEqual([placeholder('p1')])
        expect(placeholderConversations().map(item => item.id)).toEqual(['p1'])
    })

    test('the oldest candidates are ordered by last update, ties by creation order, and never name the open conversation', () => {
        seed(conversation('new', [], 300), conversation('old', [], 100), conversation('tie-a', [], 200), conversation('tie-b', [], 200))
        expect(deletionCandidates(null).map(item => item.id)).toEqual(['old', 'tie-a', 'tie-b', 'new'])
        expect(deletionCandidates('old').map(item => item.id)).toEqual(['tie-a', 'tie-b', 'new'])
    })
})

describe('no-ops for an absent, deleted or placeholder id', () => {
    const attempts: Array<[string, () => unknown]> = [
        ['appendUserTurn', () => appendUserTurn('x', turn('t', 'user', 'u'), null)],
        ['settleAssistantTurn', () => settleAssistantTurn('x', turn('t', 'assistant', 'u'), 0)],
        ['writeRecordField', () => writeRecordField('x', { key: 'cap', value: { tokens: 1 } })],
        ['continueCapped', () => continueCapped('x', 'u', 'a', turn('n', 'user', 'u'))],
        ['deleteConversation', () => deleteConversation('x')],
        ['deleteOldest', () => deleteOldest(['x'])],
    ]

    test.each(attempts)('%s on a placeholder changes nothing and asks for no save', (_name, attempt) => {
        seed(placeholder('x'), conversation('c1'))
        const list = db().utilityConversations
        attempt()
        expect(db().utilityConversations).toBe(list)
        expect(saveNow).not.toHaveBeenCalled()
        expect(isConversationTombstoned('x')).toBe(false)
    })

    test.each(attempts)('%s on an absent id changes nothing', (_name, attempt) => {
        seed(conversation('c1'))
        const list = db().utilityConversations
        attempt()
        expect(db().utilityConversations).toBe(list)
        expect(saveNow).not.toHaveBeenCalled()
    })

    test('after a delete, the late settle, record write and Continue of that id do nothing and the id stays tombstoned', () => {
        seed(conversation('c1', [turn('u1', 'user', 'a'), turn('a1', 'assistant', 'b', { state: 'failed', capped: 'rounds' })]))
        expect(deleteConversation('c1')).toBe(true)
        saveNow.mockClear()

        expect(settleAssistantTurn('c1', turn('late', 'assistant', 'x'), 0)).toEqual({ ok: false, reason: 'absent' })
        expect(writeRecordField('c1', { key: 'usage', value: { byModel: [] } })).toEqual({ ok: false, reason: 'absent' })
        expect(continueCapped('c1', 'u1', 'a1', turn('n', 'user', 'a'))).toEqual({ ok: false, reason: 'absent' })
        expect(createConversation(conversation('c1'))).toEqual({ ok: false, reason: 'absent' })
        expect(saveUnsavedWhole(conversation('c1'))).toEqual({ ok: false, reason: 'absent' })

        expect(db().utilityConversations).toEqual([])
        expect(isConversationTombstoned('c1')).toBe(true)
        expect(saveNow).not.toHaveBeenCalled()
    })
})

describe('a placeholder that shares its id with a readable conversation', () => {
    const repeat = (id: string, cause: 'damaged' | 'duplicate'): Placeholder => ({ ...placeholder(id), cause })
    const placeholdersOf = () => db().utilityConversations!.filter(item => !Array.isArray((item as Conversation).turns))

    test.each(['damaged', 'duplicate'] as const)('Delete one removes the readable conversation and keeps the %s repeat', (cause) => {
        seed(conversation('X'), repeat('X', cause), conversation('Y'))

        expect(deleteConversation('X')).toBe(true)

        expect(placeholdersOf()).toEqual([repeat('X', cause)])
        expect(readableConversations().map(item => item.id)).toEqual(['Y'])
    })

    test.each(['damaged', 'duplicate'] as const)('delete-oldest removes the readable conversation and keeps the %s repeat', (cause) => {
        seed(conversation('X'), repeat('X', cause), conversation('Y'))

        expect(deleteOldest(['X'])).toBe(1)

        expect(placeholdersOf()).toEqual([repeat('X', cause)])
        expect(readableConversations().map(item => item.id)).toEqual(['Y'])
    })
})

describe('save requests', () => {
    test('a save is requested after settle, delete one, delete all, delete oldest, save whole and Continue, and not after a plain append or create', () => {
        createConversation(conversation('c1'))
        appendUserTurn('c1', turn('u1', 'user', 'a'), null)
        writeRecordField('c1', { key: 'usage', value: { byModel: [] } })
        writeRecordField('c1', { key: 'lastPrompt', value: { tokens: 1, source: 'reported' } })
        writeRecordField('c1', { key: 'cap', value: { tokens: 5 } })
        expect(saveNow).not.toHaveBeenCalled()

        settleAssistantTurn('c1', turn('a1', 'assistant', 'b', { state: 'failed', capped: 'rounds' }), 0)
        expect(saveNow).toHaveBeenCalledTimes(1)

        continueCapped('c1', 'u1', 'a1', turn('u2', 'user', 'a'))
        expect(saveNow).toHaveBeenCalledTimes(2)

        writeRecordField('c1', { key: 'compaction', value: { summary: 's', through: 'u2', createdAt: 1, modelKey: 'm' } })
        expect(saveNow).toHaveBeenCalledTimes(3)

        saveUnsavedWhole(conversation('c2', [turn('t', 'user', 'x')]))
        expect(saveNow).toHaveBeenCalledTimes(4)

        deleteOldest(['c2'])
        expect(saveNow).toHaveBeenCalledTimes(5)

        deleteConversation('c1')
        expect(saveNow).toHaveBeenCalledTimes(6)

        seed(conversation('c3'))
        saveNow.mockClear()
        deleteAllConversations()
        expect(saveNow).toHaveBeenCalledTimes(1)
    })

    test('a streaming turn is never written: it is stored as stopped', () => {
        seed(conversation('c1'))
        settleAssistantTurn('c1', turn('a1', 'assistant', 'partial', { state: 'streaming' }), 0)
        expect(getSavedConversation('c1')!.turns[0].state).toBe('stopped')
    })
})

describe('Continue on a capped turn (mutation 14)', () => {
    const capped = () => conversation('c1', [
        turn('u0', 'user', 'first'), turn('a0', 'assistant', 'fine'),
        turn('u1', 'user', 'ask'), turn('a1', 'assistant', 'x', { state: 'failed', error: 'e', capped: 'errors' }),
    ])

    test('removes the pair and appends the resend with a new id in one assignment, leaving earlier turns untouched', () => {
        const held = capped()
        seed(held)
        const earlier = held.turns.slice(0, 2)

        const result = continueCapped('c1', 'u1', 'a1', turn('u2', 'user', 'ask'))

        expect(result.ok).toBe(true)
        const next = getSavedConversation('c1')!
        expect(next.turns.map(item => item.id)).toEqual(['u0', 'a0', 'u2'])
        expect(next.turns.slice(0, 2)).toEqual(earlier)
        expect(next.turns.map(item => item.id)).not.toContain('u1')
        expect(next.turns.map(item => item.id)).not.toContain('a1')
        expect(saveNow).toHaveBeenCalledTimes(1)
    })

    test.each([
        ['stale user id', 'ux', 'a1'],
        ['stale assistant id', 'u1', 'ax'],
        ['swapped ids', 'a1', 'u1'],
    ])('a %s is a no-op', (_name, userId, assistantId) => {
        seed(capped())
        const list = db().utilityConversations
        expect(continueCapped('c1', userId, assistantId, turn('u2', 'user', 'ask')).ok).toBe(false)
        expect(db().utilityConversations).toBe(list)
        expect(saveNow).not.toHaveBeenCalled()
    })

    test('an unknown capped value, a done last turn or a non-failed pair is a no-op', () => {
        for (const last of [
            turn('a1', 'assistant', 'x', { state: 'failed', capped: 'future-cap' }),
            turn('a1', 'assistant', 'x', { state: 'done', capped: 'rounds' }),
            turn('a1', 'assistant', 'x', { state: 'stopped' }),
        ]) {
            seed(conversation('c1', [turn('u1', 'user', 'ask'), last]))
            const list = db().utilityConversations
            expect(continueCapped('c1', 'u1', 'a1', turn('u2', 'user', 'ask')).ok).toBe(false)
            expect(db().utilityConversations).toBe(list)
        }
        expect(saveNow).not.toHaveBeenCalled()
    })
})

describe('guards', () => {
    test('the entry guard refuses an append whose page entry would pass ENTRY_MAX_BYTES and writes nothing', () => {
        // A one-byte chunk cap makes every turn its own chunk, so a list of small turns reaches the guard.
        setConversationWriterParams({ chunkCapBytes: 1 })
        let low = 1
        let high = 40000
        while (low < high) {
            const mid = Math.ceil((low + high) / 2)
            if (entryLengthBound('c1', mid) <= ENTRY_MAX_BYTES) {
                low = mid
            }
            else {
                high = mid - 1
            }
        }
        const fits = low
        const many = (count: number) => conversation('c1', Array.from({ length: count }, (_, index) => turn(`t${index}`, 'user', 'x')))
        expect(entryGuardTripped(many(fits))).toBe(false)
        expect(entryGuardTripped(many(fits + 1))).toBe(true)
        expect(saveUnsavedWhole(many(fits + 1))).toEqual({ ok: false, reason: 'entry-full' })
        expect(getSavedConversation('c1')).toBeUndefined()

        seed(many(fits - 1))
        expect(appendUserTurn('c1', turn('last', 'user', 'x'), null).ok).toBe(true)
        const list = db().utilityConversations
        expect(appendUserTurn('c1', turn('over', 'user', 'x'), null)).toEqual({ ok: false, reason: 'entry-full' })
        expect(settleAssistantTurn('c1', turn('over2', 'assistant', 'x'), 0)).toEqual({ ok: false, reason: 'entry-full' })
        expect(db().utilityConversations).toBe(list)
        expect(entryGuardTripped(getSavedConversation('c1')!, 1)).toBe(true)
    })

    test('with the default chunk cap a long list of small turns stays under the guard', () => {
        const turns = Array.from({ length: 3000 }, (_, index) => turn(`t${index}`, 'user', 'x'))
        expect(entryGuardTripped(conversation('c1', turns))).toBe(false)
    })

    test('a conversation that would need a page past maxPages is refused: creating, saving whole and growing', () => {
        setConversationWriterParams({ pageEntries: 1, maxPages: 2 })
        expect(createConversation(conversation('c1')).ok).toBe(true)
        expect(createConversation(conversation('c2')).ok).toBe(true)

        expect(createConversation(conversation('c3'))).toEqual({ ok: false, reason: 'too-many-pages' })
        expect(saveUnsavedWhole(conversation('c4', [turn('t', 'user', 'x')]))).toEqual({ ok: false, reason: 'too-many-pages' })
        expect(readableConversations().map(item => item.id)).toEqual(['c1', 'c2'])
        expect(saveNow).not.toHaveBeenCalled()
    })

    test('growth that needs a page past maxPages is refused, so the pass never drops a saved conversation', () => {
        // One page holds exactly the two empty entries, with room for less than one chunk Ref; a turn then needs a second page.
        const entry = utf8Length(canonicalJson(worstCaseEntry('c1', 0)))
        setConversationWriterParams({ pageEntries: 64, pageCapBytes: 26 + 2 * entry + 1 + 40, maxPages: 1, chunkCapBytes: 1 })
        expect(createConversation(conversation('c1')).ok).toBe(true)
        expect(createConversation(conversation('c2')).ok).toBe(true)
        const list = db().utilityConversations

        expect(appendUserTurn('c1', turn('t1', 'user', 'x'), null)).toEqual({ ok: false, reason: 'too-many-pages' })
        expect(settleAssistantTurn('c1', turn('t2', 'assistant', 'x'), 0)).toEqual({ ok: false, reason: 'too-many-pages' })
        expect(db().utilityConversations).toBe(list)
        expect(pagesFit(db().utilityConversations!)).toBe(true)
    })
})

describe('the stored error', () => {
    test('a configured key and a Bearer token are gone from the stored error', () => {
        const text = `request failed for ${KEY}: Authorization Bearer abc.def-ghi_jkl123 rejected`
        const stored = scrubStoredError(text)
        expect(stored).not.toContain(KEY)
        expect(stored).not.toContain('abc.def-ghi_jkl123')
        expect(stored).toContain('Bearer [redacted]')
    })

    test('the scrub runs before the cut: a token that straddles the cut never leaves a fragment', () => {
        const token = 'sk-TOKEN0123456789abcdefghijkl'
        const filler = 'x'.repeat(ERROR_MAX_BYTES - 'Bearer '.length - 12)
        const error = `${filler}Bearer ${token} and more text after`
        const stored = storedAssistantTurn(turn('a', 'assistant', 'c', { state: 'failed', error }), 0)
        expect(stored.error!.length).toBeLessThanOrEqual(ERROR_MAX_BYTES)
        expect(stored.error).not.toContain('TOKEN')
        expect(stored.error).not.toContain('sk-')
        const keyed = storedAssistantTurn(turn('a', 'assistant', 'c', { state: 'failed', error: `${'y'.repeat(ERROR_MAX_BYTES - 10)}${KEY}` }), 0)
        expect(keyed.error).not.toContain('CONFIGUREDKEY')
        expect(keyed.error).not.toContain('sk-CONF')
    })

    test('without the redactor installed the stored error is replaced whole, never stored unscrubbed', () => {
        setConversationHooks(null)
        expect(scrubStoredError(`oops ${KEY}`)).toBe('[redacted]')
    })

    test('a failed settle stores the scrubbed error through the writer', () => {
        seed(conversation('c1'))
        settleAssistantTurn('c1', turn('a1', 'assistant', '', { state: 'failed', error: `bad ${KEY} Bearer zzz999` }), 0)
        const stored = getSavedConversation('c1')!.turns[0]
        expect(JSON.stringify(stored)).not.toContain('CONFIGUREDKEY')
        expect(JSON.stringify(stored)).not.toContain('zzz999')
    })
})

describe('stored steps (redacted step summary)', () => {
    const canary = 'CANARY-ARGUMENT-TEXT'

    test('a stored step keeps the redacted text only, never the live summary', () => {
        expect(storedStep({ name: 'read_file', redacted: 'notes/a.md', outcome: 'ran' }).summary).toBe('notes/a.md')
        expect(storedStep({ name: 'move_file', redacted: 'a.md -> b.md', outcome: 'ran' }).summary).toBe('a.md -> b.md')
        const withLiveSummary = { name: 'web_search', redacted: '', summary: canary, outcome: 'ran' }
        expect(storedStep(withLiveSummary).summary).toBe('')
        expect(JSON.stringify(storedStep(withLiveSummary))).not.toContain(canary)
    })

    test('the name is cut, `via` travels and an absent via is not invented', () => {
        const stored = storedStep({ name: 'n'.repeat(500), redacted: '', outcome: 'ran', via: 'internal:workspace' } as { name: string, redacted: string, outcome: string })
        expect(Array.from(stored.name)).toHaveLength(STEP_NAME_MAX)
        expect(stored.via).toBe('internal:workspace')
        expect(Object.hasOwn(storedStep({ name: 'a', redacted: '', outcome: 'ran' }), 'via')).toBe(false)
    })

    test('(T80 G) a refused step of a changed server keeps its outcome and no reason, so the stored shape is unchanged', () => {
        const live = { name: 'echo', redacted: '', summary: canary, outcome: 'refused', reason: 'server-changed' }

        const stored = storedStep(live)

        expect(stored).toEqual({ name: 'echo', summary: '', outcome: 'refused' })
        expect(Object.hasOwn(stored, 'reason')).toBe(false)
        expect(JSON.stringify(stored)).not.toContain('server-changed')
    })

    test('(NR) W6 a step with an undo reference is stored without it', () => {
        const live = { name: 'write_file', redacted: 'a.md', outcome: 'ran', undo: { id: 'entry-1', ws: 'ws1', run: 'run-1' } }

        const stored = storedStep(live)

        expect(stored).toEqual({ name: 'write_file', summary: 'a.md', outcome: 'ran' })
        expect(Object.hasOwn(stored, 'undo')).toBe(false)
        expect(JSON.stringify(stored)).not.toContain('entry-1')
    })

    test('(guard) a step with a grant undo reference is stored without its subject, folder key, alias or entry', () => {
        const live = { name: 'folder_write', redacted: '', outcome: 'ran', undo: { kind: 'grant', id: 'entry-2', sub: { kind: 'assistant', id: 'asst-secret' }, rootKey: 'rootkey-secret', run: 'run-2', alias: 'alias-secret' } }

        const stored = storedStep(live)

        expect(stored).toEqual({ name: 'folder_write', summary: '', outcome: 'ran' })
        for (const word of ['entry-2', 'asst-secret', 'rootkey-secret', 'run-2', 'alias-secret']) {
            expect(JSON.stringify(stored)).not.toContain(word)
        }
    })

    test('a turn keeps at most STEPS_MAX steps and counts the rest', () => {
        const steps = Array.from({ length: STEPS_MAX + 40 }, (_, index) => storedStep({ name: `read_file`, redacted: `f${index}.md`, outcome: 'ran' }))
        const stored = storedAssistantTurn(turn('a', 'assistant', 'done', { steps }), 0)
        expect(stored.steps).toHaveLength(STEPS_MAX)
        expect(stored.stepsOmitted).toBe(40)
        expect(stored.truncated).toBe(true)
        expect(JSON.stringify(stored)).not.toContain(canary)
    })
})

describe('writeChecklist (T22) and the checklist field through the other mutations (T11)', () => {
    /** A conversation whose stored checklist is a value this build never writes (a newer build's, or damaged). */
    const withChecklist = (id: string, checklist: unknown, turns: Turn[] = []): Conversation => ({
        id, record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: 1 }), updatedAt: 10, checklist } as Conversation['record'], turns,
    })
    const stored = (id = 'c1') => (getSavedConversation(id)!.record as { checklist?: unknown }).checklist
    const ITEMS = [{ text: 'a', status: 'in_progress' as const }, { text: 'b', status: 'todo' as const }]

    test('absent: a first write stores {v:1, items} (producer path: createConversation then writeChecklist)', () => {
        expect(createConversation(conversation('c1', [turn('u1', 'user', 'hi')])).ok).toBe(true)
        const turnsBefore = getSavedConversation('c1')!.turns
        const written = writeChecklist('c1', ITEMS)
        expect(written).toEqual({ ok: true, value: { v: 1, items: ITEMS } })
        expect(stored()).toEqual({ v: 1, items: ITEMS })
        expect(getSavedConversation('c1')!.turns).toBe(turnsBefore)
        expect(saveNow).not.toHaveBeenCalled()
    })

    test('copy-on-write: a new list and a new record, the previous items array is untouched', () => {
        createConversation(conversation('c1'))
        writeChecklist('c1', ITEMS)
        const listBefore = db().utilityConversations
        const recordBefore = getSavedConversation('c1')!.record
        const itemsBefore = (stored() as { items: unknown[] }).items
        writeChecklist('c1', [{ text: 'z', status: 'done' }])
        expect(db().utilityConversations).not.toBe(listBefore)
        expect(getSavedConversation('c1')!.record).not.toBe(recordBefore)
        expect(itemsBefore).toEqual(ITEMS)
        expect((stored() as { items: unknown[] }).items).not.toBe(itemsBefore)
    })

    test('the stored items are copies, not the caller\'s objects', () => {
        createConversation(conversation('c1'))
        const given = [{ text: 'a', status: 'todo' as const }]
        writeChecklist('c1', given)
        expect((stored() as { items: unknown[] }).items[0]).not.toBe(given[0])
    })

    test('clear stores {v:1, items:[]} and keeps the top-level extras', () => {
        seed(withChecklist('c1', { v: 1, items: [{ text: 'a', status: 'todo' }], future: { k: 1 } }))
        expect(writeChecklist('c1', []).ok).toBe(true)
        expect(stored()).toEqual({ future: { k: 1 }, v: 1, items: [] })
    })

    test('a readable value is written with its top-level extras kept', () => {
        seed(withChecklist('c1', { v: 1, items: [], note: 'x' }))
        expect(writeChecklist('c1', ITEMS).ok).toBe(true)
        expect(stored()).toEqual({ note: 'x', v: 1, items: ITEMS })
    })

    test.each([
        ['version 2', { v: 2, items: [{ text: 'a', status: 'todo' }] }],
        ['an item member outside text and status', { v: 1, items: [{ text: 'a', status: 'todo', activeForm: 'b' }] }],
        ['an unknown status', { v: 1, items: [{ text: 'a', status: 'blocked' }] }],
        ['garbage', 'garbage'],
    ])('an unreadable stored value (%s) is refused and nothing is assigned', (_name, value) => {
        seed(withChecklist('c1', value, [turn('u1', 'user', 'hi')]))
        const list = db().utilityConversations
        const before = canonicalJson(getSavedConversation('c1')!)
        expect(writeChecklist('c1', ITEMS)).toEqual({ ok: false, reason: 'unreadable' })
        expect(db().utilityConversations).toBe(list)
        expect(canonicalJson(getSavedConversation('c1')!)).toBe(before)
    })

    test('absent id, tombstoned id and an id held only by a placeholder are absent and change nothing', () => {
        seed(placeholder('p'), conversation('c1'))
        const list = db().utilityConversations
        expect(writeChecklist('missing', ITEMS)).toEqual({ ok: false, reason: 'absent' })
        expect(writeChecklist('p', ITEMS)).toEqual({ ok: false, reason: 'absent' })
        expect(db().utilityConversations).toBe(list)
        expect(db().utilityConversations![0]).toEqual(placeholder('p'))
        deleteConversation('c1')
        expect(writeChecklist('c1', ITEMS)).toEqual({ ok: false, reason: 'absent' })
        expect(isConversationTombstoned('c1')).toBe(true)
    })

    test('a readable conversation that shares its id with a placeholder is the one written', () => {
        seed(placeholder('X'), conversation('X'))
        expect(writeChecklist('X', ITEMS).ok).toBe(true)
        expect(db().utilityConversations![0]).toEqual(placeholder('X'))
        expect((readableConversations()[0].record as { checklist?: unknown }).checklist).toEqual({ v: 1, items: ITEMS })
    })

    test('T11 guard: every other mutation keeps the checklist field (including unreadable and extras)', () => {
        const value = { v: 1, items: [{ text: 'a', status: 'todo' }], extra: 1 }
        seed(withChecklist('c1', value, [turn('u0', 'user', 'a'), turn('a1', 'assistant', 'b', { state: 'failed', capped: 'rounds' })]))
        const steps: Array<[string, () => unknown]> = [
            ['appendUserTurn', () => appendUserTurn('c1', turn('u2', 'user', 'c'), null)],
            ['settleAssistantTurn', () => settleAssistantTurn('c1', turn('a3', 'assistant', 'd', { state: 'failed', capped: 'rounds' }), 0)],
            ['usage', () => writeRecordField('c1', { key: 'usage', value: { byModel: [] } })],
            ['lastPrompt', () => writeRecordField('c1', { key: 'lastPrompt', value: { tokens: 3 } })],
            ['cap', () => writeRecordField('c1', { key: 'cap', value: { tokens: 1 } })],
            ['compaction', () => writeRecordField('c1', { key: 'compaction', value: { summary: 's', through: 'u0', createdAt: 1, modelKey: 'm' } })],
            ['continueCapped', () => continueCapped('c1', 'u2', 'a3', turn('u2b', 'user', 'c'))],
        ]
        for (const [name, run] of steps) {
            expect(run(), name).toMatchObject({ ok: true })
            expect(stored(), name).toEqual(value)
        }
    })
})

describe('M1: file-context marks through the writers (memory eligibility)', () => {
    const CTX = { fileCtx: 'ctx' }
    const hybridConversation = (turns: Turn[]): Conversation => ({
        id: 'c1',
        record: { ...newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: 'c1', at: 1, assistantId: 'a-1' }), updatedAt: 10 },
        turns,
    })
    const classesOf = () => classifyTurns(getSavedConversation('c1')!)

    test('T10 (i) Continue of a later marked pair keeps the earlier boundary; the re-sent user turn is a user, a later unmarked reply is post', () => {
        seed(hybridConversation([
            turn('u0', 'user', 'ask'), turn('a1', 'assistant', 'read it', CTX), turn('u2', 'user', 'more'),
            turn('a3', 'assistant', 'cut', { ...CTX, state: 'failed', capped: 'rounds' }),
        ]))
        expect(continueCapped('c1', 'u2', 'a3', turn('u2b', 'user', 'more')).ok).toBe(true)
        expect(fileContextBoundary(getSavedConversation('c1')!.turns)).toBe(1)
        expect(classesOf()).toEqual(['user', 'post-assistant', 'user'])
        expect(settleAssistantTurn('c1', turn('a4', 'assistant', 'later'), 0).ok).toBe(true)
        expect(classesOf()).toEqual(['user', 'post-assistant', 'user', 'post-assistant'])
    })

    test('T10 (ii) Continue of the boundary pair removes the boundary: the remaining turns are eligible', () => {
        seed(hybridConversation([
            turn('u0', 'user', 'ask'), turn('a1', 'assistant', 'fine'), turn('u2', 'user', 'read it'),
            turn('a3', 'assistant', 'cut', { ...CTX, state: 'failed', capped: 'rounds' }),
        ]))
        expect(continueCapped('c1', 'u2', 'a3', turn('u2b', 'user', 'read it')).ok).toBe(true)
        expect(fileContextBoundary(getSavedConversation('c1')!.turns)).toBeNull()
        expect(classesOf()).toEqual(['user', 'pre-assistant', 'user'])
    })

    test('T11 an unsaved conversation saved whole keeps the marks on both roles and the same classes', () => {
        const whole = hybridConversation([
            turn('u0', 'user', 'ask'), turn('a1', 'assistant', 'fine'), turn('u2', 'user', 'read it', { fileCtx: 'task' }),
            turn('a3', 'assistant', 'quoted', CTX), turn('u4', 'user', 'then', CTX), turn('a5', 'assistant', 'odd', { fileCtx: 'future' }),
        ])
        expect(saveUnsavedWhole(whole).ok).toBe(true)
        const stored = getSavedConversation('c1')!
        expect(stored.turns.map(item => item.fileCtx)).toEqual([undefined, undefined, 'task', 'ctx', 'ctx', 'future'])
        expect(fileContextBoundary(stored.turns)).toBe(2)
        expect(classesOf()).toEqual(['user', 'pre-assistant', 'user', 'post-assistant', 'user', 'unknown-mark'])
    })

    test('T13 guard: every mutation keeps the marks of surviving turns and rewrites no earlier turn', () => {
        const marks = (turns: readonly Turn[]) => turns.map(item => item.fileCtx)
        seed(hybridConversation([turn('u0', 'user', 'a'), turn('a1', 'assistant', 'b', CTX), turn('u2', 'user', 'c', { fileCtx: 'task' }), turn('a3', 'assistant', 'd', { ...CTX, state: 'failed', capped: 'errors' })]))
        const before = getSavedConversation('c1')!.turns
        const steps: Array<[string, () => unknown]> = [
            ['appendUserTurn', () => appendUserTurn('c1', turn('u4', 'user', 'e', CTX), null)],
            ['settleAssistantTurn', () => settleAssistantTurn('c1', turn('a5', 'assistant', 'f', { ...CTX, state: 'failed', capped: 'rounds' }), 0)],
            ['writeRecordField', () => writeRecordField('c1', { key: 'usage', value: { byModel: [] } })],
            ['writeChecklist', () => writeChecklist('c1', [{ text: 'step', status: 'todo' }])],
            ['writeRecordField compaction', () => writeRecordField('c1', { key: 'compaction', value: { summary: 's', through: 'u0', createdAt: 1, modelKey: 'm' } })],
            ['continueCapped', () => continueCapped('c1', 'u4', 'a5', turn('u4b', 'user', 'e', CTX))],
        ]
        let held = before
        for (const [name, run] of steps) {
            expect(run(), name).toMatchObject({ ok: true })
            const next = getSavedConversation('c1')!.turns
            const common = Math.min(held.length, next.length) - (name === 'continueCapped' ? 2 : 0)
            expect(next.slice(0, common), name).toEqual(held.slice(0, common))
            expect(marks(next.slice(0, 4)), name).toEqual([undefined, 'ctx', 'task', 'ctx'])
            held = next
        }
        expect(marks(getSavedConversation('c1')!.turns)).toEqual([undefined, 'ctx', 'task', 'ctx', 'ctx'])
    })

    test('T13 guard: the writer exports are a closed list, so a new mutation needs its own mark guard', () => {
        expect(Object.keys(conversationStoreExports).sort()).toEqual([
            'appendUserTurn', 'bindConversationAssistant', 'canAddConversation', 'continueCapped', 'conversationBytes', 'createConversation', 'deleteAllConversations',
            'deleteConversation', 'deleteOldest', 'deletionCandidates', 'entryGuardTripped', 'findSideChat', 'getSavedConversation', 'importScheduledPair', 'irisOutcomeFits', 'isConversationTombstoned',
            'newConversationRecord', 'nonExemptReadableCount', 'noteIrisCardLeft', 'pagesFit', 'placeholderConversations', 'readableConversations', 'recordPresetOf', 'resetConversationWriter',
            'saveUnsavedWhole', 'scrubStoredError', 'setConversationHooks', 'setConversationWriterParams', 'settleAssistantTurn',
            'storeRunCards', 'storeRunChecklist', 'storedAssistantTurn', 'storedStep', 'titleOf', 'tombstoneConversation', 'totalSavedBytes', 'untombstoneConversation', 'withdrawScheduledTurn', 'writeChecklist', 'writeIrisCardOutcome', 'writeRecordField', 'writeReminderCardOutcome',
        ])
    })

    test('T13 guard: a list that waited on the server changes the steps of its reply only: every turn mark and other turn stays', () => {
        const steps = [{ name: 'update_checklist', summary: '', outcome: 'refused' }]
        seed(hybridConversation([turn('u0', 'user', 'a', { fileCtx: 'task' }), turn('a1', 'assistant', 'b', { fileCtx: 'ctx', steps }), turn('u2', 'user', 'c')]))
        const before = getSavedConversation('c1')!.turns
        const items = [{ text: 'step', status: 'done' as const }]
        expect(storeRunChecklist('c1', items, 'gone', undefined).ok).toBe(false)
        expect(getSavedConversation('c1')!.turns).toBe(before)
        expect(storeRunChecklist('c1', items, 'a1', [{ ...steps[0], outcome: 'ran' }])).toEqual({ ok: true })
        const held = getSavedConversation('c1')!
        expect(held.record.checklist).toEqual({ v: 1, items })
        expect(held.turns.map(item => item.fileCtx)).toEqual(['task', 'ctx', undefined])
        expect(held.turns).toEqual([before[0], { ...before[1], steps: [{ ...steps[0], outcome: 'ran' }] }, before[2]])
    })

    test('T16: cards that waited on the server are written with their fitted steps in one assignment; other turns and cards stay', () => {
        const steps = [{ name: 'a', summary: '', outcome: 'ran' }, { name: 'b', summary: '', outcome: 'ran' }]
        const member = { v: 1, items: [{ n: 1, state: 'pending', tool: 'iris-propose-settings-edit', target: { k: 'settings' }, args: { temperature: 90 }, fp: 'f' }] }
        const held = { v: 1, items: [{ ...member.items[0], args: { temperature: 10 } }] }
        seed(hybridConversation([turn('u0', 'user', 'a'), turn('a1', 'assistant', 'b', { fileCtx: 'ctx', steps }), turn('a2', 'assistant', 'c', { irisCards: held })]))
        const before = getSavedConversation('c1')!
        expect(storeRunCards('c1', 'gone', member, undefined)).toEqual({ ok: false, reason: 'absent' })
        expect(storeRunCards('c1', 'u0', member, undefined)).toEqual({ ok: false, reason: 'absent' })
        expect(storeRunCards('c1', 'a2', member, undefined)).toEqual({ ok: true })
        expect(getSavedConversation('c1')).toBe(before)

        expect(storeRunCards('c1', 'a1', member, { steps: [steps[0]], stepsOmitted: 1 })).toEqual({ ok: true })

        const next = getSavedConversation('c1')!
        expect(next.record).toBe(before.record)
        expect(next.turns[1]).toEqual({ ...before.turns[1], irisCards: member, steps: [steps[0]], stepsOmitted: 1 })
        expect([next.turns[0], next.turns[2]]).toEqual([before.turns[0], before.turns[2]])
    })

    test('T16: a chat this build may only read takes no cards', () => {
        const chat = hybridConversation([turn('a1', 'assistant', 'b')])
        seed({ ...chat, record: { ...chat.record, mode: 'a-newer-mode' } })
        const before = getSavedConversation('c1')!
        expect(storeRunCards('c1', 'a1', { v: 1, items: [] }, undefined)).toEqual({ ok: false, reason: 'absent' })
        expect(getSavedConversation('c1')).toBe(before)
    })

    test('T13 guard: a left note on a suggestion card changes that item only: every turn mark and other turn stays, a decided item is refused', () => {
        const cards = { v: 1, full: true, items: [
            { n: 1, state: 'pending', tool: 'iris-propose-settings-edit', target: { k: 'settings' }, args: { temperature: 90 }, fp: 'f', extra: 'kept' },
            { n: 2, state: 'discarded', at: 1, tool: 'iris-propose-settings-edit', target: { k: 'settings' }, parts: {}, outcome: 'discarded' },
        ] }
        seed(hybridConversation([turn('u0', 'user', 'a', { fileCtx: 'task' }), turn('a1', 'assistant', 'b', { fileCtx: 'ctx', irisCards: cards }), turn('u2', 'user', 'c')]))
        const before = getSavedConversation('c1')!.turns
        expect(noteIrisCardLeft('c1', 'a1', 2, 'busy', canonicalJson(cards.items[1]))).toEqual({ ok: false, reason: 'not-pending' })
        expect(noteIrisCardLeft('c1', 'a1', 1, 'busy', 'something else')).toEqual({ ok: false, reason: 'not-expected' })
        expect(getSavedConversation('c1')!.turns).toBe(before)
        expect(noteIrisCardLeft('c1', 'a1', 1, 'busy', canonicalJson(cards.items[0]))).toEqual({ ok: true })
        const next = getSavedConversation('c1')!.turns
        expect(next.map(item => item.fileCtx)).toEqual(['task', 'ctx', undefined])
        expect(next[0]).toBe(before[0])
        expect(next[2]).toBe(before[2])
        expect(next[1].irisCards).toEqual({ v: 1, full: true, items: [{ ...cards.items[0], left: 'busy' }, cards.items[1]] })
    })

    test('T13 guard: a reminder card outcome leaves every turn mark and every other turn as it was', () => {
        const card = { v: 1, items: [{ n: 1, reminderId: 'r1', text: 't', date: '2026-06-11', h: 9, m: 0, zone: 'Asia/Seoul', state: 'pending' }] }
        seed(hybridConversation([turn('u0', 'user', 'a', { fileCtx: 'task' }), turn('a1', 'assistant', 'b', { fileCtx: 'ctx', reminderCards: card }), turn('u2', 'user', 'c')]))
        const before = getSavedConversation('c1')!.turns
        expect(writeReminderCardOutcome('c1', 'a1', 1, { state: 'confirmed', decidedAt: 5 })).toEqual({ ok: true })
        const next = getSavedConversation('c1')!.turns
        expect(next.map(item => item.fileCtx)).toEqual(['task', 'ctx', undefined])
        expect(next[0]).toBe(before[0])
        expect(next[2]).toBe(before[2])
        expect(next[1]).toMatchObject({ content: 'b', fileCtx: 'ctx' })
    })
})

describe('T3: the Hybrid assistant binding on a record', () => {
    const hybridRecord = (assistantId: string | null | undefined) => newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: 'c1', at: 1, ...(assistantId === undefined ? {} : { assistantId }) })
    const bound = (turns: Turn[]): Conversation => ({ id: 'c1', record: { ...hybridRecord('a-1'), updatedAt: 10 }, turns })

    test('reproducer: newConversationRecord writes the id it is given, once, and no key otherwise', () => {
        expect(hybridRecord('a-1').assistantId).toBe('a-1')
        expect(Object.hasOwn(hybridRecord(undefined), 'assistantId')).toBe(false)
        expect(Object.hasOwn(hybridRecord(null), 'assistantId')).toBe(false)
    })

    test('guard: append, settle, record-field and continue writers keep the stored id and never add one', () => {
        seed(bound([turn('u1', 'user', 'ask'), turn('a1', 'assistant', 'x', { state: 'failed', capped: 'rounds' })]))
        const idOf = () => getSavedConversation('c1')!.record.assistantId
        expect(appendUserTurn('c1', turn('u2', 'user', 'more'), { id: 'p1', name: 'P' }).ok).toBe(true)
        expect(idOf()).toBe('a-1')
        expect(settleAssistantTurn('c1', turn('a2', 'assistant', 'ok', { state: 'failed', capped: 'rounds' }), 0).ok).toBe(true)
        expect(idOf()).toBe('a-1')
        expect(writeRecordField('c1', { key: 'usage', value: { byModel: [] } }).ok).toBe(true)
        expect(idOf()).toBe('a-1')
        expect(continueCapped('c1', 'u2', 'a2', turn('u3', 'user', 'again')).ok).toBe(true)
        expect(idOf()).toBe('a-1')
    })

    test('guard: the writers do not add an assistantId key to an unbound record', () => {
        seed(conversation('c1', [turn('u1', 'user', 'ask')]))
        appendUserTurn('c1', turn('u2', 'user', 'more'), { id: 'p1', name: 'P' })
        settleAssistantTurn('c1', turn('a2', 'assistant', 'ok'), 0)
        writeRecordField('c1', { key: 'usage', value: { byModel: [] } })
        expect(Object.hasOwn(getSavedConversation('c1')!.record, 'assistantId')).toBe(false)
    })

    test('readAssistantBinding reads none, a usable id and anything else as unreadable, without writing', () => {
        const record = hybridRecord(undefined)
        expect(readAssistantBinding(record)).toEqual({ kind: 'none' })
        for (const value of ['', 7, null, { id: 'a' }, ['a']]) {
            expect(readAssistantBinding({ ...record, assistantId: value })).toEqual({ kind: 'unreadable' })
        }
        expect(readAssistantBinding({ ...record, assistantId: 'a-1' })).toEqual({ kind: 'bound', id: 'a-1' })
        expect(Object.hasOwn(record, 'assistantId')).toBe(false)
    })
})

describe('E9-T8 a conversation ends its conversation-long grants wherever it goes', () => {
    const grantsOf = (id: string) => [...conversationGrantsOf(id, 'as-1', '')]
    const seedGrants = () => {
        seed(conversation('g1', [turn('u1', 'user', 'hi')]), conversation('g2', [turn('u2', 'user', 'hi')]))
        recordConversationGrant('g1', 'as-1', 'bob', '')
        recordConversationGrant('g2', 'as-1', 'bob', '')
    }

    test('E9-T8a deleteConversation', () => {
        seedGrants()
        expect(deleteConversation('g1')).toBe(true)
        expect(grantsOf('g1')).toEqual([])
        expect(grantsOf('g2')).toEqual(['bob'])
    })

    test('E9-T8b deleteAllConversations(only)', () => {
        seedGrants()
        expect(deleteAllConversations(new Set(['g1']))).toBe(1)
        expect(grantsOf('g1')).toEqual([])
        expect(grantsOf('g2')).toEqual(['bob'])
    })

    test('E9-T8c deleteOldest', () => {
        seedGrants()
        expect(deleteOldest(['g1'])).toBe(1)
        expect(grantsOf('g1')).toEqual([])
        expect(grantsOf('g2')).toEqual(['bob'])
    })

    test('E9-T8d tombstoneConversation (a peer\'s delete)', () => {
        seedGrants()
        tombstoneConversation('g1')
        expect(grantsOf('g1')).toEqual([])
        expect(grantsOf('g2')).toEqual(['bob'])
    })
})

describe('T25: a removal marks the Iris history imports it removes', () => {
    type Marked = { irisHistoryImports?: unknown }
    const marked = () => DBState.db as unknown as Marked
    const imported = (id: string, member: unknown): Conversation => {
        const base = conversation(id, [turn('t1', 'user', 'q')])
        return { ...base, record: { ...base.record, importedFrom: member } }
    }
    const general = () => imported('gen', 'current_dialogue')
    const entry = () => imported('ent', 'dialogue:abc')

    test('T25a: deleteConversation of an entry import writes the key with a numeric at, at once, and keeps unknown and existing entries', () => {
        marked().irisHistoryImports = { 'dialogue:old': { at: 1 }, 'dialogue:abc': { at: 5, extra: 'kept' }, future: { newer: true } }
        seed(entry(), conversation('plain'))

        expect(deleteConversation('ent')).toBe(true)

        const map = marked().irisHistoryImports as Record<string, unknown>
        expect(map['dialogue:abc']).toEqual({ at: 5, extra: 'kept' })
        expect(map['dialogue:old']).toEqual({ at: 1 })
        expect(map.future).toEqual({ newer: true })
        seed(general())
        deleteConversation('gen')
        const next = marked().irisHistoryImports as Record<string, { at: number }>
        expect(typeof next.current_dialogue.at).toBe('number')
        expect(Object.keys(next).sort()).toEqual(['current_dialogue', 'dialogue:abc', 'dialogue:old', 'future'])
    })

    test('T25a: the marker is written in the same synchronous stretch as the removal', () => {
        seed(entry())
        let seen: unknown
        queueMicrotask(() => { seen = marked().irisHistoryImports })
        deleteConversation('ent')
        expect(Object.keys(marked().irisHistoryImports as object)).toEqual(['dialogue:abc'])
        expect(readableConversations()).toHaveLength(0)
        return Promise.resolve().then(() => expect(seen).toEqual(marked().irisHistoryImports))
    })

    test('T25a: an ordinary or side-chat removal never creates the root key', () => {
        seed(conversation('plain'), { ...conversation('side'), record: { ...conversation('side').record, sideChatOf: { k: 'general' } } })
        deleteConversation('plain')
        deleteConversation('side')
        expect(Object.hasOwn(DBState.db, 'irisHistoryImports')).toBe(false)
        seed(conversation('a'), conversation('b'))
        deleteAllConversations()
        deleteOldest(['nothing'])
        expect(Object.hasOwn(DBState.db, 'irisHistoryImports')).toBe(false)
    })

    test('T25b: deleteAllConversations marks the imports it removes, and only those in `only`', () => {
        seed(general(), entry(), conversation('plain'))
        expect(deleteAllConversations(new Set(['gen', 'plain']))).toBe(2)
        expect(Object.keys(marked().irisHistoryImports as object)).toEqual(['current_dialogue'])

        DBState.db = {} as never
        seed(general(), entry(), conversation('plain'))
        expect(deleteAllConversations()).toBe(3)
        expect(Object.keys(marked().irisHistoryImports as object).sort()).toEqual(['current_dialogue', 'dialogue:abc'])
    })

    test('T25c: deleteOldest of an import id marks it', () => {
        seed(entry(), conversation('plain'))
        expect(deleteOldest(['ent'])).toBe(1)
        expect(Object.keys(marked().irisHistoryImports as object)).toEqual(['dialogue:abc'])
    })

    test.each([['a string', 'broken'], ['an array', [1, 2]]])('T25d: %s container: the delete proceeds and the container is byte-equal', (_name, container) => {
        marked().irisHistoryImports = container
        const before = JSON.stringify(container)
        seed(entry(), general())
        expect(deleteConversation('ent')).toBe(true)
        expect(deleteAllConversations()).toBe(1)
        expect(readableConversations()).toHaveLength(0)
        expect(JSON.stringify(marked().irisHistoryImports)).toBe(before)
        expect(marked().irisHistoryImports).toBe(container)
    })

    test('T25e: an unreadable importedFrom is removed and marks nothing (compatibility guard; passes before and after)', () => {
        seed(imported('bad', 42), imported('bad2', 'dialogue:'))
        expect(deleteConversation('bad')).toBe(true)
        expect(deleteAllConversations()).toBe(1)
        expect(Object.hasOwn(DBState.db, 'irisHistoryImports')).toBe(false)
    })

    test('a placeholder is never removed and marks nothing', () => {
        seed(placeholder('ph'), entry())
        expect(deleteConversation('ph')).toBe(false)
        expect(Object.hasOwn(DBState.db, 'irisHistoryImports')).toBe(false)
    })
})
