/**
 * The Utility send pipeline over saved conversations (#1266 S2): the send order and its refusals, the count and total
 * prompts, keyed conversations (New, open, delete), persisted Continue and the stored step log. The request is a stub; the
 * database is a plain object and the save request is a spy. The real store2 loop is `saveOnHide.conversations.store2`.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { language } from 'src/lang'
import { holdUtilityPrompts } from '../utilityPromptHost'
import { resetParkedQuestions } from '../utilityParkedQuestions.svelte'
import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { assembled, plain } from '../../../storage/tests/store2/conversationFixtures'
import { asDatabase, buildSmall, encodeWith, type Obj } from '../../../storage/tests/store2/codecFixtures'
import { entryLengthBound } from '../../../storage/store2/codec/conversations'
import { addServerConversationGrant, hasServerConversationGrant, isActiveConversation, resetServerChatGrantsForTests } from '../../mcp/serverChatGrants.svelte'
import { capResult, reportToolStep, type ToolLoopState } from '../../request/toolLoop'
import { ENTRY_MAX_BYTES, type Conversation, type Placeholder, type Turn } from '../conversations/conversationModel'
import {
    conversationBytes, getSavedConversation, newConversationRecord, resetConversationWriter, setConversationHooks, setConversationWriterParams,
} from '../conversations/conversationStore'
import {
    continueUtility, deleteAllSavedConversations, deleteSavedConversation, getUtilityReadOnly, isUtilityConversationSaved, isUtilityInterrupted,
    newUtilityConversation, openUtilityConversation, restoreUtilitySelection, sendUtility, setUtilityPrompts, setUtilityWorkspace, utilityConversation, utilitySelection,
    type DeleteOldestPrompt,
} from '../utilityConversation.svelte'

type Arg = { toolLoop?: ToolLoopState, formated: Array<{ role: string, content: string }> }
type Db = Record<string, unknown> & { utilityConversations?: Array<Conversation | Placeholder> }
const db = () => DBState.db as unknown as Db
const saveNow = vi.fn()
const KIB = 1024

function seedDb(extra: Record<string, unknown> = {}): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [] }],
        ...extra,
    }
}

const turn = (id: string, role: 'user' | 'assistant', content: string, extra: Partial<Turn> = {}): Turn =>
    ({ id, role, content, at: 1000, ...(role === 'assistant' ? { state: 'done' } : {}), ...extra })

function saved(id: string, turns: Turn[], updatedAt: number, record: Record<string, unknown> = {}): Conversation {
    return { id, record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: 1 }), updatedAt, ...record }, turns }
}

function seedSaved(...list: Conversation[]): void {
    db().utilityConversations = list
}

function ok(content = 'reply'): void {
    h.request.mockResolvedValue({ type: 'success', result: content })
}

function failsOnRounds(): void {
    h.request.mockImplementation(async (arg: Arg) => {
        if (arg.toolLoop) {
            arg.toolLoop.capped = true
        }
        return capResult()
    })
}

const prompts = { confirmDeleteOldest: vi.fn(async (_info: DeleteOldestPrompt) => true) }

beforeEach(async () => {
    // New keeps the open mode, so a test that sets it must not leak it into the next.
    utilityConversation.mode = 'utility'
    h.request.mockReset()
    saveNow.mockReset()
    prompts.confirmDeleteOldest.mockReset()
    prompts.confirmDeleteOldest.mockResolvedValue(true)
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: saveNow, fetchLogRedactor: () => (_field, text) => text })
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    await newUtilityConversation(async () => true)
    ok()
})

afterEach(() => {
    utilityConversation.mode = 'utility'
    resetParkedQuestions()
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
})

function openId(): string {
    return utilityConversation.conversationId
}

describe('T26: the send order refuses before it creates anything', () => {
    test('an over-limit user message is refused with no record, no turn and no request', async () => {
        db().utilityHistoryLimits = { turnBytes: 16 * KIB }

        const result = await sendUtility('p1', 'a'.repeat(20 * KIB))

        expect(result).toEqual({ status: 'refused', reason: 'turn-over-limit', message: language.utility.refusalTurnOverLimit })
        expect(utilityConversation.turns).toEqual([])
        expect(db().utilityConversations).toBeUndefined()
        expect(h.request).not.toHaveBeenCalled()
        expect(prompts.confirmDeleteOldest).not.toHaveBeenCalled()
    })

    test('with the turn limit off, a message over the backstop ceiling is still refused', async () => {
        db().utilityHistoryLimits = { turnBytes: 0 }

        const result = await sendUtility('p1', 'a'.repeat(4 * 1024 * KIB + 10))

        expect(result).toEqual({ status: 'refused', reason: 'turn-over-ceiling', message: language.utility.refusalTurnTooLong })
        expect(db().utilityConversations).toBeUndefined()
        expect(h.request).not.toHaveBeenCalled()
    })

    test('an empty message, a deleted preset and a deleted workspace each refuse a first send and create nothing', async () => {
        expect(await sendUtility('p1', '   ')).toMatchObject({ status: 'refused', reason: 'empty' })
        expect(await sendUtility('gone', 'hello')).toMatchObject({ status: 'refused', reason: 'preset-gone' })
        setUtilityWorkspace('missing')
        expect(await sendUtility('p1', 'hello')).toMatchObject({ status: 'refused', reason: 'workspace-gone' })

        expect(utilityConversation.turns).toEqual([])
        expect(db().utilityConversations).toBeUndefined()
        expect(h.request).not.toHaveBeenCalled()
        expect(prompts.confirmDeleteOldest).not.toHaveBeenCalled()
    })

    test('a full conversation refuses the next send, also after appends (the byte total follows each append)', async () => {
        db().utilityHistoryLimits = { conversationBytes: 64 * KIB }
        ok('r'.repeat(20 * KIB))

        const results = []
        for (let index = 0; index < 5; index++) {
            results.push(await sendUtility('p1', `question ${index}`))
        }

        expect(results.slice(0, 4).map(result => result.status)).toEqual(['sent', 'sent', 'sent', 'sent'])
        expect(results[4]).toEqual({ status: 'refused', reason: 'conversation-full', message: language.utility.refusalConversationFull })
        expect(h.request).toHaveBeenCalledTimes(4)
        expect(getSavedConversation(openId())!.turns).toHaveLength(8)
    })

    test('with the per-conversation limit off the same conversation is never refused', async () => {
        db().utilityHistoryLimits = { conversationBytes: 0 }
        ok('r'.repeat(20 * KIB))

        for (let index = 0; index < 6; index++) {
            expect((await sendUtility('p1', `question ${index}`)).status).toBe('sent')
        }
    })

    test('lowering a limit deletes and rewrites nothing', async () => {
        seedSaved(saved('a', [turn('t1', 'user', 'x')], 10), saved('b', [turn('t1', 'user', 'y')], 20), saved('c', [turn('t1', 'user', 'z')], 30))
        const list = db().utilityConversations
        const objects = [...list!]

        db().utilityHistoryLimits = { count: 1, totalBytes: 1024 * KIB, conversationBytes: 64 * KIB, turnBytes: 16 * KIB }

        expect(db().utilityConversations).toBe(list)
        expect(db().utilityConversations!.every((item, index) => item === objects[index])).toBe(true)
    })
})

describe('T24 and T33: the count and total prompts', () => {
    const seedMany = (count: number): void => seedSaved(...Array.from({ length: count }, (_, index) =>
        saved(`c${index}`, [turn('t', 'user', `q${index}`)], 1000 + index, { createdAt: 5000 - index, title: `Title ${index}` })))

    test('count off: the 201st conversation is saved and the prompt is never asked', async () => {
        db().utilityHistoryLimits = { count: 0 }
        seedMany(200)

        const result = await sendUtility('p1', 'hello')

        expect(result).toEqual({ status: 'sent', saved: true })
        expect(db().utilityConversations).toHaveLength(201)
        expect(prompts.confirmDeleteOldest).not.toHaveBeenCalled()
    })

    test('at the count limit the prompt names the least recently updated conversation, and Yes deletes it before saving the new one', async () => {
        seedMany(200)

        const result = await sendUtility('p1', 'hello')

        expect(prompts.confirmDeleteOldest).toHaveBeenCalledTimes(1)
        // Oldest by last update: c0 (updatedAt 1000), though it was created last.
        expect(prompts.confirmDeleteOldest.mock.calls[0][0]).toEqual({ reason: 'count', title: 'Title 0', updatedAt: 1000, remove: 1 })
        expect(result).toEqual({ status: 'sent', saved: true })
        expect(getSavedConversation('c0')).toBeUndefined()
        expect(db().utilityConversations).toHaveLength(200)
        expect(getSavedConversation(openId())!.turns.map(item => item.role)).toEqual(['user', 'assistant'])
    })

    test('a limit lowered below the saved count names how many go', async () => {
        db().utilityHistoryLimits = { count: 3 }
        seedMany(5)

        await sendUtility('p1', 'hello')

        expect(prompts.confirmDeleteOldest.mock.calls[0][0]).toMatchObject({ reason: 'count', remove: 3 })
        expect(db().utilityConversations!.map(item => item.id)).toEqual(['c3', 'c4', openId()])
    })

    test('No runs the chat unsaved with nothing stored, asks again at the next send, and a later Yes saves the whole conversation', async () => {
        seedMany(200)
        prompts.confirmDeleteOldest.mockResolvedValueOnce(false)

        const first = await sendUtility('p1', 'first')

        expect(first).toEqual({ status: 'sent', saved: false, notice: 'declined' })
        expect(db().utilityConversations).toHaveLength(200)
        expect(getSavedConversation('c0')).toBeDefined()
        expect(isUtilityConversationSaved()).toBe(false)
        expect(utilityConversation.turns).toHaveLength(2)

        const second = await sendUtility('p1', 'second')

        expect(prompts.confirmDeleteOldest).toHaveBeenCalledTimes(2)
        expect(second).toEqual({ status: 'sent', saved: true })
        const stored = getSavedConversation(openId())!
        expect(stored.turns.map(item => item.content)).toEqual(['first', 'reply', 'second', 'reply'])
        expect(new Set(stored.turns.map(item => item.id)).size).toBe(4)
        expect(getSavedConversation('c0')).toBeUndefined()
        expect(saveNow).toHaveBeenCalled()
    })

    test('with no prompt installed the question waits for a holder: nothing is deleted unasked, and the No of a later holder keeps everything', async () => {
        setUtilityPrompts(null)
        seedMany(200)

        let settled = false
        const sent = sendUtility('p1', 'hello').then((result) => { settled = true; return result })
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        expect(settled).toBe(false)
        expect(db().utilityConversations).toHaveLength(200)

        const release = holdUtilityPrompts({ confirmDeleteOldest: async () => false, confirmCap: async () => false })
        const result = await sent
        release()

        expect(result).toMatchObject({ status: 'sent', saved: false, notice: 'declined' })
        expect(db().utilityConversations).toHaveLength(200)
    })

    test('the total limit never offers the open conversation: only it left gives the storage-full refusal', async () => {
        db().utilityHistoryLimits = { totalBytes: 1024 * KIB }
        const big = (id: string, updatedAt: number) => saved(id, Array.from({ length: 6 }, (_, index) =>
            turn(`t${index}`, index % 2 === 0 ? 'user' : 'assistant', 'b'.repeat(200 * KIB))), updatedAt)
        seedSaved(big('only', 5))
        expect(await openUtilityConversation('only', async () => true)).toBe('opened')

        const result = await sendUtility('p1', 'more')

        expect(result).toEqual({ status: 'refused', reason: 'storage-full', message: language.utility.refusalStorageFull })
        expect(prompts.confirmDeleteOldest).not.toHaveBeenCalled()
        expect(getSavedConversation('only')!.turns).toHaveLength(6)
        expect(h.request).not.toHaveBeenCalled()
    })

    test('the total prompt offers the oldest other conversation and Yes deletes only that one', async () => {
        db().utilityHistoryLimits = { totalBytes: 1024 * KIB }
        const mid = (id: string, updatedAt: number) => saved(id, Array.from({ length: 3 }, (_, index) =>
            turn(`t${index}`, index % 2 === 0 ? 'user' : 'assistant', 'b'.repeat(200 * KIB))), updatedAt, { title: id })
        seedSaved(mid('older', 5), mid('open', 50))
        expect(conversationBytes(getSavedConversation('older')!) + conversationBytes(getSavedConversation('open')!)).toBeGreaterThan(1024 * KIB)
        await openUtilityConversation('open', async () => true)

        const result = await sendUtility('p1', 'more')

        expect(prompts.confirmDeleteOldest.mock.calls[0][0]).toMatchObject({ reason: 'total', title: 'older', remove: 1 })
        expect(result).toEqual({ status: 'sent', saved: true })
        expect(getSavedConversation('older')).toBeUndefined()
        expect(getSavedConversation('open')!.turns).toHaveLength(5)
    })

    test('with the total limit off, a full total never prompts', async () => {
        db().utilityHistoryLimits = { totalBytes: 0 }
        const mid = (id: string) => saved(id, Array.from({ length: 5 }, (_, index) =>
            turn(`t${index}`, index % 2 === 0 ? 'user' : 'assistant', 'b'.repeat(200 * KIB))), 5)
        seedSaved(mid('a'), mid('b'), mid('c'))

        expect(await sendUtility('p1', 'hello')).toEqual({ status: 'sent', saved: true })
        expect(prompts.confirmDeleteOldest).not.toHaveBeenCalled()
    })

    test('a turn limit off stores a 1 MiB reply whole', async () => {
        db().utilityHistoryLimits = { turnBytes: 0 }
        const reply = 'r'.repeat(1024 * KIB)
        ok(reply)

        await sendUtility('p1', 'hello')

        const stored = getSavedConversation(openId())!.turns[1]
        expect(stored.content).toBe(reply)
        expect(stored.truncated).toBeUndefined()
    })

    test('a reply over the turn limit is stored cut and marked truncated while the full text stays on screen', async () => {
        db().utilityHistoryLimits = { turnBytes: 16 * KIB }
        ok('r'.repeat(40 * KIB))

        await sendUtility('p1', 'hello')

        const stored = getSavedConversation(openId())!.turns[1]
        expect(stored.truncated).toBe(true)
        expect(stored.content.length).toBeLessThan(16 * KIB)
        expect(utilityConversation.turns[1].content).toHaveLength(40 * KIB)
    })
})

describe('keyed conversations: New, open and delete', () => {
    test('a send saves under the open id; New starts another and a saved conversation clears without asking', async () => {
        await sendUtility('p1', 'hello')
        const first = openId()
        expect(isUtilityConversationSaved()).toBe(true)
        const confirm = vi.fn(async () => false)

        expect(await newUtilityConversation(confirm)).toBe(true)

        expect(confirm).not.toHaveBeenCalled()
        expect(openId()).not.toBe(first)
        expect(getSavedConversation(first)!.turns).toHaveLength(2)
        expect(utilityConversation.turns).toEqual([])
    })

    test('New and open-other ask first for an unsaved non-empty conversation, and No keeps everything', async () => {
        await sendUtility('p1', 'hello')
        const first = openId()
        db().utilityConversations = []
        seedSaved(saved('other', [turn('t', 'user', 'x')], 5))
        const confirm = vi.fn(async () => false)

        expect(await newUtilityConversation(confirm)).toBe(false)
        expect(await openUtilityConversation('other', confirm)).toBe('declined')

        expect(confirm).toHaveBeenCalledTimes(2)
        expect(openId()).toBe(first)
        expect(utilityConversation.turns).toHaveLength(2)
    })

    test('New and open-other ask first while a run is live, and Yes aborts it and stores the partial turn of a saved conversation', async () => {
        let signal: AbortSignal | undefined
        let deliver: (value: unknown) => void = () => {}
        h.request.mockImplementation((_arg: unknown, _mode: string, given: AbortSignal) => {
            signal = given
            return new Promise((resolve) => { deliver = resolve })
        })
        seedSaved(saved('other', [turn('t', 'user', 'x')], 5))
        const sending = sendUtility('p1', 'hello')
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        const first = openId()
        const confirm = vi.fn(async () => true)

        expect(await openUtilityConversation('other', confirm)).toBe('opened')
        deliver({ type: 'success', result: 'late' })
        await sending

        expect(confirm).toHaveBeenCalledTimes(1)
        expect(signal?.aborted).toBe(true)
        expect(openId()).toBe('other')
        expect(utilityConversation.turns.map(item => item.content)).toEqual(['x'])
        expect(getSavedConversation(first)!.turns.map(item => item.role)).toEqual(['user', 'assistant'])
        expect(getSavedConversation(first)!.turns[1].state).toBe('stopped')
    })

    test('Resume restores the workspace lock, the preset and the shown turns of a saved conversation', async () => {
        seedSaved(saved('c1', [turn('u', 'user', 'ask'), turn('a', 'assistant', 'answer', { truncated: true })], 5,
            { workspaceId: 'w1', preset: { id: 'p1', name: 'Fixer' } }))

        expect(await openUtilityConversation('c1', async () => true)).toBe('opened')

        expect(openId()).toBe('c1')
        expect(utilityConversation.workspaceId).toBe('w1')
        expect(setUtilityWorkspace(null)).toBe(false)
        expect(utilitySelection.presetId).toBe('p1')
        expect(utilityConversation.turns).toEqual([
            { role: 'user', content: 'ask' },
            { role: 'assistant', content: 'answer', state: 'done', truncated: true },
        ])
        expect(getUtilityReadOnly()).toBeNull()
    })

    test('restoreUtilitySelection refills an empty choice from the newest saved conversation whose preset still exists (regression for #1355)', () => {
        seedDb({ taskPresets: [
            { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' },
            { id: 'p2', name: 'Other', instructions: 'Other.', model: 'gpt4o' },
        ] })
        seedSaved(
            saved('old', [turn('t', 'user', 'x')], 5, { preset: { id: 'p1', name: 'Fixer' } }),
            saved('new', [turn('t', 'user', 'x')], 9, { preset: { id: 'p2', name: 'Other' } }),
            saved('gone', [turn('t', 'user', 'x')], 20, { preset: { id: 'deleted', name: 'Gone' } }),
        )
        utilitySelection.presetId = ''

        restoreUtilitySelection()
        expect(utilitySelection.presetId).toBe('p2')

        utilitySelection.presetId = 'p1'
        restoreUtilitySelection()
        expect(utilitySelection.presetId).toBe('p1')
    })

    test('restoreUtilitySelection leaves the choice empty when no saved conversation names an existing preset', () => {
        seedSaved(saved('c', [turn('t', 'user', 'x')], 5, { preset: { id: 'deleted', name: 'Gone' } }), saved('d', [turn('t', 'user', 'x')], 6))
        utilitySelection.presetId = ''
        restoreUtilitySelection()
        expect(utilitySelection.presetId).toBe('')
    })

    test('a conversation of an unknown mode, or of a deleted workspace, opens read-only and refuses sends; an unknown capped shows as failed with no Continue', async () => {
        seedSaved(
            saved('future', [turn('u', 'user', 'x')], 5, { mode: 'x-future' }),
            saved('gone-ws', [turn('u', 'user', 'x')], 6, { workspaceId: 'missing' }),
            saved('odd-cap', [turn('u', 'user', 'x'), turn('a', 'assistant', 'y', { state: 'failed', capped: 'future-cap' })], 7),
        )

        await openUtilityConversation('future', async () => true)
        expect(getUtilityReadOnly()).toBe('mode')
        expect(await sendUtility('p1', 'hello')).toMatchObject({ status: 'refused', reason: 'read-only' })

        await openUtilityConversation('gone-ws', async () => true)
        expect(getUtilityReadOnly()).toBe('workspace')

        await openUtilityConversation('odd-cap', async () => true)
        expect(getUtilityReadOnly()).toBeNull()
        expect(utilityConversation.turns[1]).toMatchObject({ state: 'failed' })
        expect(utilityConversation.turns[1].capped).toBeUndefined()
        expect(await continueUtility('p1')).toMatchObject({ status: 'refused' })
        expect(h.request).not.toHaveBeenCalled()
    })

    test('an interrupted conversation shows the marker, writes nothing, and the next request carries no empty assistant entry', async () => {
        seedSaved(saved('c1', [turn('u', 'user', 'unanswered')], 5))
        const list = db().utilityConversations
        await openUtilityConversation('c1', async () => true)

        expect(isUtilityInterrupted()).toBe(true)
        expect(db().utilityConversations).toBe(list)

        await sendUtility('p1', 'again')

        const sent = h.request.mock.calls[0][0] as Arg
        expect(sent.formated.map(message => message.role)).toEqual(['system', 'user', 'user'])
        expect(sent.formated.every(message => message.content !== '')).toBe(true)
        expect(isUtilityInterrupted()).toBe(false)
    })

    test('the run belongs to the conversation: the loop carries utility:<id>', async () => {
        await sendUtility('p1', 'hello')

        expect((h.request.mock.calls[0][0] as Arg).toolLoop).toMatchObject({ conversation: { key: `utility:${openId()}`, mode: 'utility' } })
    })
})

describe('the conversation server grant follows the open conversation (X6)', () => {
    const URL_X = 'https://mcp.example.invalid/x'

    beforeEach(() => {
        resetServerChatGrantsForTests()
    })

    test('a run makes its own conversation the active one', async () => {
        await sendUtility('p1', 'hello')

        expect(isActiveConversation(`utility:${openId()}`)).toBe(true)
    })

    test('a grant of A is gone after A -> B -> A with no run in B', async () => {
        await sendUtility('p1', 'in A')
        const a = openId()
        expect(addServerConversationGrant(`utility:${a}`, URL_X)).toBe(true)
        await newUtilityConversation(async () => true)
        await sendUtility('p1', 'in B')
        const b = openId()
        expect(await openUtilityConversation(a, async () => true)).toBe('opened')
        await sendUtility('p1', 'A again')
        expect(addServerConversationGrant(`utility:${a}`, URL_X)).toBe(true)

        // Leave A for B without running anything in B, then come back to A.
        expect(await openUtilityConversation(b, async () => true)).toBe('opened')
        expect(await openUtilityConversation(a, async () => true)).toBe('opened')

        expect(hasServerConversationGrant(`utility:${a}`, URL_X)).toBe(false)
        expect(isActiveConversation(`utility:${a}`)).toBe(false)
    })

    test('deleting the open conversation drops its grant', async () => {
        await sendUtility('p1', 'in A')
        const a = openId()
        expect(addServerConversationGrant(`utility:${a}`, URL_X)).toBe(true)

        expect(await deleteSavedConversation(a, async () => true)).toBe(true)

        expect(isActiveConversation(`utility:${a}`)).toBe(false)
        expect(hasServerConversationGrant(`utility:${a}`, URL_X)).toBe(false)
    })
})

describe('the send-level entry guard of a saved conversation (R5)', () => {
    test('a send that would take the page entry past its limit is refused with the R5 text, before any request', async () => {
        // A one-byte chunk cap makes every turn its own chunk, so small turns reach the guard.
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
        // One turn short of the writer's own limit: the user turn alone would still fit, the exchange (two turns) does not.
        const turns = Array.from({ length: low - 1 }, (_, index) => turn(`t${index}`, index % 2 === 0 ? 'user' : 'assistant', 'x'))
        db().utilityHistoryLimits = { turnBytes: 0, conversationBytes: 0, totalBytes: 0 }
        seedSaved(saved('c1', turns, 5))
        expect(await openUtilityConversation('c1', async () => true)).toBe('opened')
        const before = getSavedConversation('c1')

        const result = await sendUtility('p1', 'one more')

        expect(result).toEqual({ status: 'refused', reason: 'entry-full', message: language.utility.refusalEntryFull })
        expect(h.request).not.toHaveBeenCalled()
        expect(getSavedConversation('c1')).toBe(before)
    })
})

describe('T35: delete during a live run', () => {
    async function liveRun(): Promise<{ id: string, signal: () => AbortSignal | undefined, deliver: (value: unknown) => void, sending: Promise<unknown> }> {
        let signal: AbortSignal | undefined
        let deliver: (value: unknown) => void = () => {}
        h.request.mockImplementation((_arg: unknown, _mode: string, given: AbortSignal) => {
            signal = given
            return new Promise((resolve) => { deliver = resolve })
        })
        const sending = sendUtility('p1', 'hello')
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        return { id: openId(), signal: () => signal, deliver: (value) => deliver(value), sending }
    }

    test('Yes aborts the run and removes the conversation at once; a late settle never brings it back', async () => {
        const run = await liveRun()
        expect(getSavedConversation(run.id)).toBeDefined()
        const confirm = vi.fn(async (_info: { title: string, running: boolean }) => true)

        const deleted = await deleteSavedConversation(run.id, confirm)

        expect(confirm).toHaveBeenCalledWith({ title: 'hello', running: true })
        expect(deleted).toBe(true)
        expect(run.signal()?.aborted).toBe(true)
        expect(getSavedConversation(run.id)).toBeUndefined()
        expect(db().utilityConversations).toEqual([])
        saveNow.mockClear()

        run.deliver({ type: 'success', result: 'late reply' })
        await run.sending

        expect(db().utilityConversations).toEqual([])
        expect(getSavedConversation(run.id)).toBeUndefined()
        expect(saveNow).not.toHaveBeenCalled()
        expect(utilityConversation.turns).toEqual([])
    })

    test('No keeps the run and the conversation', async () => {
        const run = await liveRun()

        expect(await deleteSavedConversation(run.id, async () => false)).toBe(false)
        run.deliver({ type: 'success', result: 'fine' })
        await run.sending

        expect(run.signal()?.aborted).toBe(false)
        expect(getSavedConversation(run.id)!.turns.map(item => item.content)).toEqual(['hello', 'fine'])
    })

    test('Delete all aborts every run, leaves placeholders and asks with the live run flagged', async () => {
        const run = await liveRun()
        const kept: Placeholder = { id: 'bad', storedEntry: { id: 'bad', record: ['u-aaaaaaaaaaaaaaaaaaaaaaaaaa', 1, 2], chunks: [] }, cause: 'damaged' }
        db().utilityConversations = [...db().utilityConversations!, kept, saved('other', [turn('t', 'user', 'x')], 5)]
        const confirm = vi.fn(async (_info: { count: number, running: boolean }) => true)

        const removed = await deleteAllSavedConversations(confirm)
        run.deliver({ type: 'success', result: 'late' })
        await run.sending

        expect(confirm).toHaveBeenCalledWith({ count: 2, running: true })
        expect(removed).toBe(2)
        expect(db().utilityConversations).toEqual([kept])
    })
})

describe('T25f: the History delete paths mark the Iris history imports they remove', () => {
    const markers = () => (DBState.db as unknown as { irisHistoryImports?: Record<string, { at: number }> }).irisHistoryImports
    const imported = (id: string, member: string) => saved(id, [turn('t', 'user', 'x')], 5, { importedFrom: member })

    test('Delete one through deleteSavedConversation marks the bucket', async () => {
        seedSaved(imported('imp', 'dialogue:abc'), saved('plain', [turn('t', 'user', 'x')], 6))

        expect(await deleteSavedConversation('imp', async () => true)).toBe(true)

        expect(Object.keys(markers()!)).toEqual(['dialogue:abc'])
        expect(typeof markers()!['dialogue:abc'].at).toBe('number')
    })

    test('Delete one that is declined marks nothing', async () => {
        seedSaved(imported('imp', 'dialogue:abc'))

        expect(await deleteSavedConversation('imp', async () => false)).toBe(false)

        expect(markers()).toBeUndefined()
    })

    test('Delete all through deleteAllSavedConversations marks every counted import and no ordinary record', async () => {
        seedSaved(imported('gen', 'current_dialogue'), imported('ent', 'dialogue:abc'), saved('plain', [turn('t', 'user', 'x')], 6))

        expect(await deleteAllSavedConversations(async () => true)).toBe(3)

        expect(Object.keys(markers()!).sort()).toEqual(['current_dialogue', 'dialogue:abc'])
    })
})

describe('T41 and R3-E5: persisted Continue on a capped turn', () => {
    test('a saved capped turn is continued: the pair is gone, the resend appears once, earlier ids are unchanged and a save is requested', async () => {
        await sendUtility('p1', 'earlier')
        failsOnRounds()
        await sendUtility('p1', 'go')
        const before = getSavedConversation(openId())!
        const earlierIds = before.turns.slice(0, 2).map(item => item.id)
        const [cappedUser, cappedAssistant] = before.turns.slice(2)
        expect(cappedAssistant).toMatchObject({ state: 'failed', capped: 'rounds' })
        ok('fixed')
        saveNow.mockClear()

        const result = await continueUtility('p1')

        expect(result).toMatchObject({ status: 'sent', saved: true })
        const after = getSavedConversation(openId())!
        expect(after.turns.map(item => item.content)).toEqual(['earlier', 'reply', 'go', 'fixed'])
        expect(after.turns.slice(0, 2).map(item => item.id)).toEqual(earlierIds)
        const ids = after.turns.map(item => item.id)
        expect(ids).not.toContain(cappedUser.id)
        expect(ids).not.toContain(cappedAssistant.id)
        expect(after.turns[3]).toMatchObject({ state: 'done' })
        expect(saveNow).toHaveBeenCalled()
        expect(utilityConversation.turns.map(item => item.content)).toEqual(['earlier', 'reply', 'go', 'fixed'])
    })

    test('a refused resend keeps the stored pair: the preset is gone, one request in total', async () => {
        failsOnRounds()
        await sendUtility('p1', 'go')
        const before = getSavedConversation(openId())!
        db().taskPresets = []

        const result = await continueUtility('p1')

        expect(result).toMatchObject({ status: 'refused', reason: 'preset-gone' })
        expect(getSavedConversation(openId())).toBe(before)
        expect(h.request).toHaveBeenCalledTimes(1)
        expect(utilityConversation.turns).toHaveLength(2)
    })

    test('Continue checks fullness on the conversation as it will be: the pair is not counted, the resend is', async () => {
        db().utilityHistoryLimits = { conversationBytes: 64 * KIB }
        const history = [turn('u0', 'user', 'q0'), turn('a0', 'assistant', 'h'.repeat(35 * KIB)), turn('u1', 'user', 'ask')]
        const capped = turn('a1', 'assistant', 'c'.repeat(35 * KIB), { state: 'failed', error: 'e', capped: 'rounds' })
        seedSaved(saved('c1', [...history, capped], 5))
        expect(conversationBytes(getSavedConversation('c1')!)).toBeGreaterThanOrEqual(64 * KIB)
        await openUtilityConversation('c1', async () => true)

        const result = await continueUtility('p1')

        // The pair alone would have made the conversation full; without it and with the resend it is not.
        expect(result).toMatchObject({ status: 'sent', saved: true })
        expect(getSavedConversation('c1')!.turns.map(item => item.role)).toEqual(['user', 'assistant', 'user', 'assistant'])
    })

    test('when the conversation without the pair and with the resend is still full, Continue is refused and the pair stays', async () => {
        db().utilityHistoryLimits = { conversationBytes: 64 * KIB }
        const history = [turn('u0', 'user', 'q0'), turn('a0', 'assistant', 'h'.repeat(66 * KIB)), turn('u1', 'user', 'ask')]
        const capped = turn('a1', 'assistant', 'c', { state: 'failed', error: 'e', capped: 'errors' })
        seedSaved(saved('c1', [...history, capped], 5))
        const held = getSavedConversation('c1')!
        await openUtilityConversation('c1', async () => true)

        const result = await continueUtility('p1')

        expect(result).toMatchObject({ status: 'refused', reason: 'conversation-full' })
        expect(getSavedConversation('c1')).toBe(held)
        expect(h.request).not.toHaveBeenCalled()
    })

    test('an unsaved conversation\'s Continue splices in memory, and the send saves it whole when the send order allows', async () => {
        failsOnRounds()
        await sendUtility('p1', 'go')
        db().utilityConversations = []
        ok('fixed')

        const result = await continueUtility('p1')

        expect(result).toMatchObject({ status: 'sent' })
        expect(utilityConversation.turns.map(item => item.content)).toEqual(['go', 'fixed'])
        expect(db().utilityConversations).toHaveLength(1)
    })
})

describe('T38: turn ids', () => {
    test('stored ids are unique strings, survive a real encode and decode, and a removed id never reappears', async () => {
        await sendUtility('p1', 'one')
        failsOnRounds()
        await sendUtility('p1', 'two')
        const removed = getSavedConversation(openId())!.turns.slice(2).map(item => item.id)
        ok('fixed')
        await continueUtility('p1')

        const stored = getSavedConversation(openId())!
        const ids = stored.turns.map(item => item.id)
        expect(ids.every(id => typeof id === 'string' && id !== '')).toBe(true)
        expect(new Set(ids).size).toBe(ids.length)
        expect(ids.some(id => removed.includes(id))).toBe(false)

        const database = asDatabase({ ...(buildSmall(1) as unknown as Obj), archiveCharacters: false, utilityConversations: plain(db().utilityConversations) })
        const tree = encodeWith(database)
        expect(plain(assembled(tree))).toEqual(plain(db().utilityConversations))
        const again = encodeWith(asDatabase({ ...(buildSmall(1) as unknown as Obj), archiveCharacters: false, utilityConversations: plain(assembled(tree)) }))
        expect(plain(assembled(again))).toEqual(plain(assembled(tree)))
    })
})

describe('T39: the stored step log', () => {
    const canary = 'CANARY-ARGUMENT-TEXT'

    test('a workspace run stores the file path only, never argument text, and counts steps past the cap', async () => {
        setUtilityWorkspace('w1')
        h.request.mockImplementation(async (arg: Arg) => {
            const ws = 'internal:workspace'
            reportToolStep(arg.toolLoop, 'write_file', { path: 'notes/a.md', content: canary }, 'ran', undefined, undefined, ws)
            reportToolStep(arg.toolLoop, 'write_file', { content: canary }, 'ran', undefined, undefined, ws)
            reportToolStep(arg.toolLoop, 'web_search', { path: 'looks/like/a.path', query: canary }, 'ran', undefined, undefined, 'https://search.example/mcp')
            reportToolStep(arg.toolLoop, 'move_file', { from: 'a.md', to: 'b.md' }, 'ran', undefined, undefined, ws)
            reportToolStep(arg.toolLoop, 'write_file', { path: `CANARY-${canary}`, content: canary }, 'ran', undefined, undefined, 'stdio:{"command":"x","args":["y"]}')
            reportToolStep(arg.toolLoop, 'risu-set-character-info', { id: canary, data: { name: canary } }, 'ran', undefined, undefined, 'internal:risuai')
            for (let index = 0; index < 120; index++) {
                reportToolStep(arg.toolLoop, 'read_file', { path: `f${index}.md` }, 'ran', undefined, undefined, ws)
            }
            return { type: 'success', result: 'done' }
        })

        await sendUtility('p1', 'go')

        const stored = getSavedConversation(openId())!.turns[1]
        expect(stored.steps).toHaveLength(100)
        expect(stored.stepsOmitted).toBe(26)
        expect(stored.truncated).toBe(true)
        // The stored text is the redacted summary: normalized paths of a workspace file tool, an invalid path as the fixed
        // marker, and nothing for a third-party, stdio or risuai call.
        expect(stored.steps!.slice(0, 6).map(step => [step.name, step.summary])).toEqual([
            ['write_file', 'notes/a.md'], ['write_file', '<invalid path>'], ['web_search', ''], ['move_file', 'a.md -> b.md'], ['write_file', ''], ['risu-set-character-info', ''],
        ])
        expect(JSON.stringify(db().utilityConversations)).not.toContain(canary)
    })
})
