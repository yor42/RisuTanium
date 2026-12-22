// @vitest-environment jsdom

/**
 * What a peer's change does to this page's Utility engine when the store2 fast-forward takes it (#2571 S3): the open view is
 * re-derived from the merged record, a peer's deletion tombstones the id and closes the view, and a confirm that was open
 * while the take happened deletes only what it showed. REAL: the conversation engine and writer and the run registry.
 * MOCKED: the model request, `DBState` (a plain object), the save request, the prompts and the audit's byte store. A take is
 * written as the fast-forward step writes it: one new list, kept conversations by reference, a changed one as a fresh object.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from '../../../storage/store/contract'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    store: null as ByteStore | null,
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../../storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('../../../alertPrompts', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../alertPrompts')>()), queueNotice: () => { } }))
vi.mock('../../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('../../mcp/toolApproval', () => ({ TOOL_SUMMARY_LIMIT: 800, askToolApproval: vi.fn(async () => 'once') }))

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { resetToolAuditForTests } from '../../mcp/toolAudit'
import { resetToolGrantsForTests } from '../../mcp/toolGrants'
import type { Conversation, Placeholder, Turn } from '../conversations/conversationModel'
import {
    createConversation, getSavedConversation, isConversationTombstoned, newConversationRecord, resetConversationWriter, setConversationHooks,
} from '../conversations/conversationStore'
import {
    conversationBusyHere, deleteAllSavedConversations, deleteSavedConversation, forgetConversationDeletedElsewhere, newUtilityConversation,
    openUtilityConversation, reloadOpenConversation, sendUtility, setUtilityPrompts, setUtilityWorkspace, utilityConversation, type CapPrompt, type DeleteOldestPrompt,
} from '../utilityConversation.svelte'
import { startUtilityRun } from '../utilityRuns.svelte'
import { addHookRule, type HookRuleInput } from '../workspace/workspaceConfig'
import type { UtilityWorkspace } from '../../../storage/database.svelte'

type Db = Record<string, unknown> & { utilityConversations?: Array<Conversation | Placeholder>, utilityWorkspaces?: UtilityWorkspace[] }
type Chat = { role: string, content: string }
const db = () => DBState.db as unknown as Db
const W = 'w1'

function seedDb(): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o' }],
        utilityWorkspaces: [{ id: W, name: 'W', createdAt: 1, files: [] }],
    }
}

const turn = (id: string, role: 'user' | 'assistant', content: string): Turn =>
    ({ id, role, content, at: 1000, ...(role === 'assistant' ? { state: 'done' } : {}) })

function saved(id: string, turns: Turn[], updatedAt: number, record: Record<string, unknown> = {}): Conversation {
    return { id, record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: 1 }), updatedAt, ...record }, turns }
}

function seedSaved(...list: Array<Conversation | Placeholder>): void {
    db().utilityConversations = list
}

/** The fast-forward's take of a changed conversation: a new list, every other conversation by reference, this one fresh. */
function takeChange(id: string, change: (held: Conversation) => Conversation): void {
    db().utilityConversations = db().utilityConversations!.map(item => item.id === id ? change(item as Conversation) : item)
}

/** The fast-forward's take of an added conversation. */
function takeAdd(added: Conversation): void {
    db().utilityConversations = [...db().utilityConversations!, added]
}

const peerAppend = (held: Conversation): Conversation => ({ ...held, turns: [...held.turns, turn('peer1', 'assistant', 'the peer answered')] })

const prompts = {
    confirmDeleteOldest: vi.fn(async (_info: DeleteOldestPrompt) => true),
    confirmCap: vi.fn(async (_info: CapPrompt) => false),
}

beforeEach(async () => {
    utilityConversation.mode = 'utility'
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
    prompts.confirmDeleteOldest.mockReset()
    prompts.confirmDeleteOldest.mockResolvedValue(true)
    prompts.confirmCap.mockReset()
    prompts.confirmCap.mockResolvedValue(false)
    h.store = createMemoryByteStore()
    resetToolAuditForTests()
    resetToolGrantsForTests()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: vi.fn(), fetchLogRedactor: () => (_field, text) => text })
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    await newUtilityConversation(async () => true)
})

afterEach(() => {
    utilityConversation.mode = 'utility'
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
})

const openId = () => utilityConversation.conversationId
const ids = () => db().utilityConversations!.map(item => item.id)

describe('H1/H2/H4: a taken peer deletion', () => {
    test('H1 the id is tombstoned before its runs are aborted, no write re-creates it, and the open view closes', async () => {
        seedSaved(saved('a', [turn('t1', 'user', 'q'), turn('t2', 'assistant', 'r')], 10), saved('b', [turn('t1', 'user', 'q')], 20))
        expect(await openUtilityConversation('a', async () => true)).toBe('opened')
        const run = startUtilityRun('a')
        const tombstonedAtAbort: boolean[] = []
        run?.signal.addEventListener('abort', () => { tombstonedAtAbort.push(isConversationTombstoned('a')) })
        // The merge step has already assigned the list without the id when the hook runs.
        db().utilityConversations = db().utilityConversations!.filter(item => item.id !== 'a')

        forgetConversationDeletedElsewhere('a')

        expect(tombstonedAtAbort).toEqual([true])
        expect(isConversationTombstoned('a')).toBe(true)
        expect(getSavedConversation('a')).toBeUndefined()
        expect(createConversation(saved('a', [turn('t1', 'user', 'again')], 30))).toEqual({ ok: false, reason: 'absent' })
        expect(openId()).not.toBe('a')
        expect(utilityConversation.turns).toEqual([])
        expect(utilityConversation.runId).toBeNull()
        const result = await sendUtility('p1', 'after the delete')
        expect(result.status).toBe('sent')
        expect(ids()).not.toContain('a')
        expect(ids()).toContain(openId())
    })

    test('H2 a conversation that is not open keeps the open view; its runs still stop', async () => {
        seedSaved(saved('a', [turn('t1', 'user', 'q')], 10), saved('b', [turn('t1', 'user', 'q'), turn('t2', 'assistant', 'r')], 20))
        await openUtilityConversation('b', async () => true)
        const other = startUtilityRun('a')

        forgetConversationDeletedElsewhere('a')

        expect(other?.signal.aborted).toBe(true)
        expect(openId()).toBe('b')
        expect(utilityConversation.turns).toHaveLength(2)
    })

    test('H4 a run that is live in a conversation makes it busy here; no other conversation, and not after the run ends', () => {
        seedSaved(saved('a', [turn('t1', 'user', 'q')], 10), saved('b', [turn('t1', 'user', 'q')], 20))
        expect(conversationBusyHere('a')).toBe(false)

        const run = startUtilityRun('a')

        expect(conversationBusyHere('a')).toBe(true)
        expect(conversationBusyHere('b')).toBe(false)
        run?.end()
        expect(conversationBusyHere('a')).toBe(false)
    })

    test('H4b a send waiting on a prompt makes the open conversation busy with no live run, and not after it ends', async () => {
        db().utilityHistoryLimits = { count: 2 }
        seedSaved(
            saved('c0', [turn('t1', 'user', 'q0')], 1000),
            saved('c1', [turn('t1', 'user', 'q1')], 1001),
            saved('c2', [turn('t1', 'user', 'q2')], 1002),
        )
        let answer: (yes: boolean) => void = () => { }
        prompts.confirmDeleteOldest.mockImplementationOnce(() => new Promise<boolean>((resolve) => { answer = resolve }))
        const id = openId()
        const sending = sendUtility('p1', 'hello')
        await vi.waitFor(() => expect(prompts.confirmDeleteOldest).toHaveBeenCalledTimes(1))

        try {
            expect(utilityConversation.preparing).toBe(true)
            expect(conversationBusyHere(id)).toBe(true)
            expect(conversationBusyHere('c0')).toBe(false)
        }
        finally {
            answer(true)
            await sending
        }
        expect(conversationBusyHere(id)).toBe(false)
    })

    test('H4c a run id held by the open conversation makes it busy with no live run', () => {
        seedSaved(saved('a', [turn('t1', 'user', 'q')], 10), saved('b', [turn('t1', 'user', 'q')], 20))
        const id = openId()
        expect(conversationBusyHere(id)).toBe(false)

        utilityConversation.runId = 'r-held'
        try {
            expect(conversationBusyHere(id)).toBe(true)
            expect(conversationBusyHere('a')).toBe(false)
        }
        finally {
            utilityConversation.runId = null
        }
        expect(conversationBusyHere(id)).toBe(false)
    })
})

describe('H5-H7: a confirm deletes what it showed', () => {
    test('H5 delete all: a conversation added while the question is open is kept and not tombstoned', async () => {
        const kept: Placeholder = { id: 'bad', storedEntry: { id: 'bad', record: ['u-aaaaaaaaaaaaaaaaaaaaaaaaaa', 1, 2], chunks: [] }, cause: 'damaged' }
        seedSaved(saved('a', [turn('t1', 'user', 'q')], 10), saved('b', [turn('t1', 'user', 'q')], 20), kept)
        let answer: (yes: boolean) => void = () => { }
        const confirm = vi.fn((_info: { count: number, running: boolean }) => new Promise<boolean>((resolve) => { answer = resolve }))
        const asked = deleteAllSavedConversations(confirm)
        expect(confirm).toHaveBeenCalledWith({ count: 2, running: false })

        takeAdd(saved('z', [turn('t1', 'user', 'from the peer')], 30))
        answer(true)

        expect(await asked).toBe(2)
        expect(ids()).toEqual(['bad', 'z'])
        expect(getSavedConversation('z')).toBeDefined()
        expect(isConversationTombstoned('z')).toBe(false)
        expect(isConversationTombstoned('a')).toBe(true)
        expect(isConversationTombstoned('b')).toBe(true)
    })

    test('H6 delete oldest: a candidate the take replaced while the question is open is kept, an untouched one goes', async () => {
        db().utilityHistoryLimits = { count: 2 }
        seedSaved(
            saved('c0', [turn('t1', 'user', 'q0')], 1000),
            saved('c1', [turn('t1', 'user', 'q1')], 1001),
            saved('c2', [turn('t1', 'user', 'q2')], 1002),
        )
        let answer: (yes: boolean) => void = () => { }
        prompts.confirmDeleteOldest.mockImplementationOnce(() => new Promise<boolean>((resolve) => { answer = resolve }))
        const sending = sendUtility('p1', 'hello')
        await vi.waitFor(() => expect(prompts.confirmDeleteOldest).toHaveBeenCalledTimes(1))
        expect(prompts.confirmDeleteOldest.mock.calls[0][0]).toMatchObject({ reason: 'count', title: 'c0', remove: 2 })

        takeChange('c0', peerAppend)
        answer(true)
        await sending

        expect(ids()).toEqual(['c0', 'c2', openId()])
        expect(getSavedConversation('c0')?.turns).toHaveLength(2)
        expect(isConversationTombstoned('c0')).toBe(false)
        expect(isConversationTombstoned('c1')).toBe(true)
    })

    test('H7 delete one: a conversation the take replaced while the question is open is deleted as it is now', async () => {
        seedSaved(saved('x', [turn('t1', 'user', 'q')], 10), saved('y', [turn('t1', 'user', 'q')], 20))
        let answer: (yes: boolean) => void = () => { }
        const confirm = vi.fn((_info: { title: string, running: boolean }) => new Promise<boolean>((resolve) => { answer = resolve }))
        const asked = deleteSavedConversation('x', confirm)

        takeChange('x', peerAppend)
        answer(true)

        expect(await asked).toBe(true)
        expect(ids()).toEqual(['y'])
        expect(getSavedConversation('x')).toBeUndefined()
        expect(isConversationTombstoned('x')).toBe(true)
    })
})

describe('H8-H10: the open view after a take', () => {
    const peerRecord = {
        checklist: { v: 1, items: [{ text: 'peer item', status: 'done' }] },
        lastPrompt: { tokens: 321, source: 'reported' },
        usage: { byModel: [{ modelKey: 'm', i: 40, o: 2, cr: 0, cw: 0, ei: 0, eo: 0 }] },
        cap: { tokens: 777_000, allowance: 900_000 },
        compaction: { summary: 'peer summary', through: 't2', createdAt: 5, modelKey: 'm' },
    }

    async function openIdle(record: Record<string, unknown> = {}): Promise<void> {
        seedSaved(saved('x', [turn('t1', 'user', 'q'), turn('t2', 'assistant', 'r')], 10, record))
        expect(await openUtilityConversation('x', async () => true)).toBe('opened')
    }

    test('H8 the checklist and the last prompt equal the merged record', async () => {
        await openIdle({ checklist: { v: 1, items: [{ text: 'old item', status: 'todo' }] }, lastPrompt: { tokens: 10, source: 'estimate' } })
        expect(utilityConversation.checklist.items).toEqual([{ text: 'old item', status: 'todo' }])

        takeChange('x', held => ({ ...held, record: { ...held.record, ...peerRecord }, turns: [...held.turns, turn('peer1', 'user', 'peer')] }))
        expect(reloadOpenConversation('x')).toBe(true)

        expect(utilityConversation.checklist.items).toEqual([{ text: 'peer item', status: 'done' }])
        expect(utilityConversation.lastPrompt).toEqual({ tokens: 321, source: 'reported' })
    })

    test('H8 a merged record without a last prompt clears the shown one', async () => {
        await openIdle({ lastPrompt: { tokens: 10, source: 'estimate' } })
        expect(utilityConversation.lastPrompt).toEqual({ tokens: 10, source: 'estimate' })

        takeChange('x', held => ({ ...held, record: { ...held.record, lastPrompt: undefined } }))
        expect(reloadOpenConversation('x')).toBe(true)

        expect(utilityConversation.lastPrompt).toBeNull()
    })

    test('H9 a peer record this build cannot run turns the view read-only and a send is refused', async () => {
        await openIdle()
        expect(utilityConversation.readOnly).toBeNull()

        takeChange('x', held => ({ ...held, record: { ...held.record, req: ['future'] } }))
        expect(reloadOpenConversation('x')).toBe(true)

        expect(utilityConversation.readOnly).not.toBeNull()
        expect(await sendUtility('p1', 'more')).toMatchObject({ status: 'refused', reason: 'read-only' })
    })

    test('H9 a turn state this build does not know does the same', async () => {
        await openIdle()

        takeChange('x', held => ({ ...held, turns: [...held.turns, { ...turn('peer1', 'assistant', 'queued reply'), state: 'queued' }] }))
        expect(reloadOpenConversation('x')).toBe(true)

        expect(utilityConversation.readOnly).not.toBeNull()
        expect(await sendUtility('p1', 'more')).toMatchObject({ status: 'refused', reason: 'read-only' })
    })

    /** What of the view a record decides is compared; these members are run-derived, transient or kept on purpose. */
    const NOT_RECORD_DERIVED = [
        'steps', 'instructions', 'serverNotices', 'compactionNote', 'promptTooLong', 'compacting', 'presetName', 'runId', 'activity', 'preparing',
    ]
    const recordDerived = (): Record<string, unknown> => {
        const view = JSON.parse(JSON.stringify(utilityConversation)) as Record<string, unknown>
        for (const key of NOT_RECORD_DERIVED) {
            delete view[key]
        }
        return view
    }

    test('H10 after a take the record-derived view equals the view a fresh open of the merged record shows', async () => {
        await openIdle({ checklist: { v: 1, items: [{ text: 'old item', status: 'todo' }] }, lastPrompt: { tokens: 10, source: 'estimate' }, cap: { tokens: 1 } })
        const before = recordDerived()

        takeChange('x', held => ({
            ...held,
            record: { ...held.record, ...peerRecord, req: ['future'], createdAt: 77 },
            turns: [...held.turns, turn('peer1', 'user', 'peer question'), turn('peer2', 'assistant', 'peer answer')],
        }))
        expect(reloadOpenConversation('x')).toBe(true)
        const taken = recordDerived()
        await newUtilityConversation(async () => true)
        expect(await openUtilityConversation('x', async () => true)).toBe('opened')
        const reopened = recordDerived()

        expect(taken).not.toEqual(before)
        expect(taken).toEqual(reopened)
        expect(taken).toMatchObject({ createdAt: 77, readOnly: 'req', lastPrompt: { tokens: 321, source: 'reported' } })
    })

    test('H10 a context queued by an older reply does not join the next request after a take', async () => {
        const rule: HookRuleInput = { label: 'After', on: 'after-reply', do: 'context', text: 'Recap.' }
        setUtilityWorkspace(W)
        expect(addHookRule(W, rule)).toEqual({ ok: true })
        await sendUtility('p1', 'one')
        const id = openId()
        takeChange(id, peerAppend)

        expect(reloadOpenConversation(id)).toBe(true)
        await sendUtility('p1', 'two')

        const sent = h.request.mock.calls[h.request.mock.calls.length - 1][0] as { formated: Chat[] }
        expect(sent.formated[0].content).not.toContain('- After: Recap.')
    })
})
