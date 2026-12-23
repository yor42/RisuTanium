// @vitest-environment jsdom

/**
 * T7/T5: the deletion contract of a Hybrid assistant (guard class for a new API; the mutants M8 to M12, M21 to M23 turn these
 * red). The conversation engine, the writer and the run registry are real; the model request, the tokenizer and `DBState` are
 * mocked, as in `assistantBinding.svelte.test.ts`. The delete steps are fakes that log their calls into one list.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../request/interceptorSuppression', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../request/interceptorSuppression')>()),
    suppressInterceptorsFor: vi.fn(),
}))
vi.mock('../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: vi.fn(() => undefined),
}))
vi.mock('../../../tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { resetServerChatGrantsForTests } from '../../mcp/serverChatGrants.svelte'
import { assistantAcceptsWork, findAssistant } from '../assistants/assistantModel'
import {
    ASSISTANT_DELETE_PREPARE_MS, assistantDeleteConfirmText, deleteAssistant, registerAssistantDeleteStep, resetAssistantDeleteSteps, type AssistantDeleteInfo, type AssistantDeleteStep,
} from '../assistants/assistantLifecycle'
import { createAssistant, renameAssistant, setDefaultAssistant } from '../assistants/assistantStore'
import { assistantDeleteStepsInOrder } from '../assistants/assistantDeleteSteps'
import { registerAssistantMemoryDeleteStep } from '../assistants/memoryLifecycle'
import { MAX_NOTE_CODE_POINTS, MAX_NOTES } from '../assistants/memoryModel'
import { getSavedConversation, resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import {
    getUtilityAssistant, getUtilityReadOnly, newUtilityConversation, sendUtility, setUtilityAssistant, setUtilityPrompts, utilityConversation, utilitySelection,
    type DeleteOldestPrompt,
} from '../utilityConversation.svelte'
import { language } from 'src/lang'

type Db = Record<string, unknown> & { utilityAssistants?: Array<Record<string, unknown>>, taskPresets: Array<Record<string, unknown>> }
const db = () => DBState.db as unknown as Db
const log: string[] = []

const prompts = {
    confirmDeleteOldest: vi.fn(async (_info: DeleteOldestPrompt) => true),
    confirmCap: vi.fn(async () => false),
}

beforeEach(async () => {
    log.length = 0
    resetAssistantDeleteSteps()
    utilityConversation.mode = 'utility'
    utilityConversation.runId = null
    utilityConversation.preparing = false
    h.request.mockReset()
    h.request.mockImplementation(async () => ({ type: 'success', result: 'reply' }))
    resetServerChatGrantsForTests()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: vi.fn(), fetchLogRedactor: () => (_field, text) => text })
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        maxContext: 200_000,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'VOICE' }],
    }
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    utilitySelection.presetId = 'p1'
    await newUtilityConversation(async () => true)
})

afterEach(() => {
    resetAssistantDeleteSteps()
    utilityConversation.mode = 'utility'
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
})

function make(name?: string): string {
    const made = createAssistant({ presetId: 'p1', name })
    return (made as { id: string }).id
}

/** A step whose calls land in `log`; `remove` may be replaced to fail or to wait. */
function step(key: string, order: number, remove?: AssistantDeleteStep['remove'], describe: AssistantDeleteStep['describe'] = () => null): AssistantDeleteStep {
    return {
        key,
        order,
        describe,
        invalidate: (id) => { log.push(`invalidate:${key}:${id}`) },
        remove: remove ?? ((id) => { log.push(`remove:${key}:${id}`) }),
    }
}

const yes = async (_info: AssistantDeleteInfo): Promise<boolean> => { log.push('confirm'); return true }

function memoryNote(id: string, assistantId: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { v: 1, id, assistantId, audience: 'private', author: { kind: 'user' }, text: `text ${id}`, createdAt: 1, updatedAt: 1, ...extra }
}

async function memoryLines(id: string): Promise<string[]> {
    let lines: string[] = []
    await deleteAssistant(id, async (info) => { lines = info.lines; return false })
    return lines
}

describe('the memory step (order 200)', () => {
    test('registration is idempotent and takes order 200', () => {
        registerAssistantMemoryDeleteStep()
        registerAssistantMemoryDeleteStep()
        expect(assistantDeleteStepsInOrder().map((held) => `${held.key}:${held.order}`)).toEqual(['memory:200'])
    })

    test('a delete removes the id\'s readable notes and suppressions and the unreadable ones carrying the id, and keeps the rest', async () => {
        registerAssistantMemoryDeleteStep()
        const id = make('Gone')
        const other = make('Other')
        const foreignJunk = { v: 2, id: 'f-other', assistantId: other }
        db().utilityMemory = {
            v: 1,
            notes: [memoryNote('n1', id), memoryNote('n2', other), { v: 2, id: 'f-mine', assistantId: id }, foreignJunk, 'text'],
            suppressed: [
                { v: 1, assistantId: id, conversationId: 'c', rawHash: 'h', at: 1 },
                { v: 1, assistantId: other, conversationId: 'c', rawHash: 'h', at: 1 },
                { v: 5, assistantId: id },
            ],
            legacyChats: { v: 1, choice: 'include', at: 1 },
        }
        expect(await deleteAssistant(id, yes)).toEqual({ ok: true })
        expect(db().utilityMemory).toEqual({
            v: 1,
            notes: [memoryNote('n2', other), foreignJunk, 'text'],
            suppressed: [{ v: 1, assistantId: other, conversationId: 'c', rawHash: 'h', at: 1 }],
            legacyChats: { v: 1, choice: 'include', at: 1 },
        })
    })

    test.each([
        ['a v2 container', { v: 2, notes: [{ assistantId: 'x' }] }],
        ['a v1 container with object notes', { v: 1, notes: { a: 1 } }],
    ])('an inert container (%s) stays untouched and the delete succeeds', async (_label, container) => {
        registerAssistantMemoryDeleteStep()
        const id = make()
        db().utilityMemory = container
        const before = JSON.stringify(container)
        expect(await deleteAssistant(id, yes)).toEqual({ ok: true })
        expect(JSON.stringify(db().utilityMemory)).toBe(before)
        expect(findAssistant(id)).toBeUndefined()
    })

    test('an over-cap raw-seeded container: the delete succeeds', async () => {
        registerAssistantMemoryDeleteStep()
        const id = make()
        db().utilityMemory = {
            v: 1,
            notes: Array.from({ length: MAX_NOTES + 10 }, (_, index) => memoryNote(`n${index}`, id, { text: 'q'.repeat(MAX_NOTE_CODE_POINTS) })),
        }
        expect(await deleteAssistant(id, yes)).toEqual({ ok: true })
        expect(db().utilityMemory).toEqual({ v: 1, notes: [] })
    })

    test('a delete stopped by a later step keeps the memory, and the retry removes it (invalidate is idempotent)', async () => {
        registerAssistantMemoryDeleteStep()
        let fail = true
        registerAssistantDeleteStep(step('later', 300, () => { if (fail) { throw new Error('boom') } }))
        const id = make()
        db().utilityMemory = { v: 1, notes: [memoryNote('n1', id)] }
        expect(await deleteAssistant(id, yes)).toEqual({ ok: false, reason: 'failed', failed: 'later' })
        expect(findAssistant(id)).toBeDefined()
        fail = false
        expect(await deleteAssistant(id, yes)).toEqual({ ok: true })
        expect((db().utilityMemory as { notes: unknown[] }).notes).toEqual([])
    })

    test('describe: no line without notes, the exact count when all are readable, no count when an unreadable one carries the id', async () => {
        registerAssistantMemoryDeleteStep()
        const id = make('Described')
        const other = make('Neighbour')
        expect(await memoryLines(id)).toEqual([])
        db().utilityMemory = { v: 1, notes: [memoryNote('n1', other)] }
        expect(await memoryLines(id)).toEqual([])
        db().utilityMemory = { v: 1, notes: [memoryNote('n1', id), memoryNote('n2', id), memoryNote('n3', other)], suppressed: [{ v: 1, assistantId: id, conversationId: 'c', rawHash: 'h', at: 1 }] }
        expect(await memoryLines(id)).toEqual([language.utility.assistantDeleteMemoryLine(2)])
        db().utilityMemory = { v: 1, notes: [memoryNote('n1', id), { v: 2, id: 'f', assistantId: id }] }
        expect(await memoryLines(id)).toEqual([language.utility.assistantDeleteMemoryLine(null)])
        db().utilityMemory = { v: 1, notes: [memoryNote('n1', id)], suppressed: [{ v: 3, assistantId: id }] }
        expect(await memoryLines(id)).toEqual([language.utility.assistantDeleteMemoryLine(null)])
        db().utilityMemory = { v: 1, notes: [{ v: 2, id: 'f', assistantId: other }] }
        expect(await memoryLines(id)).toEqual([])
    })

    test('the confirmation lines are the exact count and the no-count wording', () => {
        expect(language.utility.assistantDeleteMemoryLine(1)).toBe('Its 1 memory note will be deleted.')
        expect(language.utility.assistantDeleteMemoryLine(3)).toBe('Its 3 memory notes will be deleted.')
        expect(language.utility.assistantDeleteMemoryLine(null)).toBe('Its memory notes will be deleted.')
    })
})

describe('E2-T4: the built-in Iris is never deleted', () => {
    // The fixed id is persisted identity; the literal is repeated here on purpose so a changed constant fails this test.
    const BUILTIN_ID = '0f3c9a52-7d1e-4b8a-9c21-5e6f4a7b8c90'

    test('the delete is refused as builtin before any confirm, and the record stays', async () => {
        db().utilityAssistants = [{ v: 1, id: BUILTIN_ID, presetId: 'p1', name: 'Iris' }]
        const confirm = vi.fn(yes)
        const result = await deleteAssistant(BUILTIN_ID, confirm)
        expect(result).toEqual({ ok: false, reason: 'builtin' })
        expect(confirm).not.toHaveBeenCalled()
        expect(findAssistant(BUILTIN_ID)).toBeDefined()
        expect(db().utilityAssistants).toHaveLength(1)
    })

    test('the guard keys on the id: an ordinary assistant named Iris is deletable', async () => {
        const id = make('Iris')
        const result = await deleteAssistant(id, yes)
        expect(result.ok).toBe(true)
        expect(findAssistant(id)).toBeUndefined()
    })
})

describe('registration', () => {
    test('a repeated key or order throws, and the returned function unregisters', async () => {
        const off = registerAssistantDeleteStep(step('grants', 100))
        expect(() => registerAssistantDeleteStep(step('grants', 150))).toThrow()
        expect(() => registerAssistantDeleteStep(step('other', 100))).toThrow()
        off()
        expect(() => registerAssistantDeleteStep(step('grants', 100))).not.toThrow()
    })
})

describe('A7: the order of a delete', () => {
    test('M12: confirm first, then every invalidate, then every remove in step order, and only then the record goes (M8)', async () => {
        const id = make('Helper')
        registerAssistantDeleteStep(step('memory', 200, (target) => { log.push(`remove:memory:${target}:record=${findAssistant(target) !== undefined}`) }))
        registerAssistantDeleteStep(step('grants', 100, (target) => { log.push(`remove:grants:${target}:record=${findAssistant(target) !== undefined}`) }))

        expect(await deleteAssistant(id, yes)).toEqual({ ok: true })

        expect(log).toEqual([
            'confirm',
            `invalidate:grants:${id}`, `invalidate:memory:${id}`,
            `remove:grants:${id}:record=true`, `remove:memory:${id}:record=true`,
        ])
        expect(findAssistant(id)).toBeUndefined()
        expect(db().utilityAssistants).toEqual([])
    })

    test('M12: nothing is invalidated before the answer, and a decline changes nothing', async () => {
        const id = make()
        registerAssistantDeleteStep(step('grants', 100))

        expect(await deleteAssistant(id, async () => { log.push(`asked:accepts=${assistantAcceptsWork(id)}`); return false })).toEqual({ ok: false, reason: 'declined' })

        expect(log).toEqual(['asked:accepts=true'])
        expect(findAssistant(id)).toBeDefined()
    })

    test('an unknown id is absent and asks nothing', async () => {
        expect(await deleteAssistant('nope', yes)).toEqual({ ok: false, reason: 'absent' })
        expect(log).toEqual([])
    })

    test('M9: the default key goes with its assistant, and stays when another assistant is the default', async () => {
        const first = make('One')
        const second = make('Two')
        setDefaultAssistant(first)
        await deleteAssistant(second, yes)
        expect(db().defaultUtilityAssistantId).toBe(first)
        await deleteAssistant(first, yes)
        expect(Object.hasOwn(db(), 'defaultUtilityAssistantId')).toBe(false)
    })

    test('the info names the assistant, the default mark, the bound readable conversations and each step line in order', async () => {
        const id = make('Helper')
        setDefaultAssistant(id)
        utilityConversation.mode = 'hybrid'
        setUtilityAssistant(id)
        await sendUtility('p1', 'hello')
        registerAssistantDeleteStep(step('memory', 200, undefined, () => 'memory line'))
        registerAssistantDeleteStep(step('grants', 100, undefined, () => 'grants line'))
        registerAssistantDeleteStep(step('quiet', 300))
        let seen: AssistantDeleteInfo | null = null

        await deleteAssistant(id, async (info) => { seen = info; return false })

        expect(seen).toEqual({ name: 'Helper', isDefault: true, conversations: 1, running: false, lines: ['grants line', 'memory line'] })
        const text = assistantDeleteConfirmText(seen as unknown as AssistantDeleteInfo)
        expect(text).toBe([language.utility.assistantDeleteConfirm('Helper'), language.utility.assistantDeleteDefault, language.utility.assistantDeleteHistory(1), 'grants line', 'memory line'].join('\n'))
    })
})

describe('A7: history, a live run and failure', () => {
    test('M10: bound conversations stay, their raw history is untouched, and the open one becomes read-only', async () => {
        const id = make('Helper')
        utilityConversation.mode = 'hybrid'
        setUtilityAssistant(id)
        await sendUtility('p1', 'hello')
        const conversationId = utilityConversation.conversationId
        const before = JSON.stringify(getSavedConversation(conversationId)!.turns)

        expect(await deleteAssistant(id, yes)).toEqual({ ok: true })

        expect(JSON.stringify(getSavedConversation(conversationId)!.turns)).toBe(before)
        expect(getSavedConversation(conversationId)!.record.assistantId).toBe(id)
        expect(getUtilityReadOnly()).toBe('assistant')
        expect(await sendUtility('p1', 'more')).toMatchObject({ status: 'refused', reason: 'read-only' })
    })

    test('a bound open run is stopped before any remove, and the info says a reply is running', async () => {
        const id = make('Helper')
        utilityConversation.mode = 'hybrid'
        setUtilityAssistant(id)
        let aborted = false
        h.request.mockImplementation((_arg: unknown, _kind: string, signal: AbortSignal) => new Promise((resolve) => {
            signal.addEventListener('abort', () => { aborted = true; resolve({ type: 'success', result: 'partial' }) })
        }))
        registerAssistantDeleteStep(step('grants', 100, () => { log.push(`remove:aborted=${aborted}`) }))
        const sending = sendUtility('p1', 'hello')
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        let running: boolean | null = null

        expect(await deleteAssistant(id, async (info) => { running = info.running; return true })).toEqual({ ok: true })
        await sending

        expect(running).toBe(true)
        expect(log.filter((line) => line.startsWith('remove:'))).toEqual(['remove:aborted=true'])
    })

    test('M11, M23: a failing step keeps the assistant and the default, clears deleting and leaves the conversation usable', async () => {
        const id = make('Helper')
        setDefaultAssistant(id)
        utilityConversation.mode = 'hybrid'
        setUtilityAssistant(id)
        await sendUtility('p1', 'hello')
        registerAssistantDeleteStep(step('grants', 100, () => { throw new Error('grants store failed') }))
        registerAssistantDeleteStep(step('memory', 200))
        const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})

        expect(await deleteAssistant(id, yes)).toEqual({ ok: false, reason: 'failed', failed: 'grants' })
        quiet.mockRestore()

        expect(findAssistant(id)).toBeDefined()
        expect(db().defaultUtilityAssistantId).toBe(id)
        expect(assistantAcceptsWork(id)).toBe(true)
        expect(getUtilityReadOnly()).toBeNull()
        expect(getUtilityAssistant()).toBe(id)
        expect(renameAssistant(id, 'Renamed').ok).toBe(true)
        expect(await sendUtility('p1', 'again')).toMatchObject({ status: 'sent' })
    })

    test('a throwing invalidate fails the delete with its key, clears deleting and lets a retry succeed', async () => {
        const id = make()
        let broken = true
        registerAssistantDeleteStep({
            key: 'grants',
            order: 100,
            describe: () => null,
            invalidate: () => { if (broken) { throw new Error('invalidate failed') } },
            remove: () => {},
        })
        const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
        expect(await deleteAssistant(id, yes)).toEqual({ ok: false, reason: 'failed', failed: 'grants' })
        quiet.mockRestore()
        expect(findAssistant(id)).toBeDefined()
        expect(assistantAcceptsWork(id)).toBe(true)
        broken = false
        expect(await deleteAssistant(id, yes)).toEqual({ ok: true })
        expect(findAssistant(id)).toBeUndefined()
    })

    test('a rejected promise from a step fails the delete the same way', async () => {
        const id = make()
        registerAssistantDeleteStep(step('grants', 100, async () => { throw new Error('async failure') }))
        const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
        expect(await deleteAssistant(id, yes)).toEqual({ ok: false, reason: 'failed', failed: 'grants' })
        quiet.mockRestore()
        expect(findAssistant(id)).toBeDefined()
    })
})

describe('A7: re-entrancy and edits while the steps run', () => {
    test('a second delete of the id that is mid-removal is busy, and the id accepts no work meanwhile', async () => {
        const id = make()
        let release: () => void = () => {}
        registerAssistantDeleteStep(step('grants', 100, () => new Promise<void>((resolve) => { release = resolve })))

        const first = deleteAssistant(id, yes)
        await vi.waitFor(() => expect(assistantAcceptsWork(id)).toBe(false))

        expect(await deleteAssistant(id, yes)).toEqual({ ok: false, reason: 'busy' })
        expect(setUtilityAssistant(id)).toBe(false)
        release()
        expect(await first).toEqual({ ok: true })
    })

    test('M21: an assistant created or renamed while a step waits survives the final assign', async () => {
        const id = make('Doomed')
        const keep = make('Keep')
        let release: () => void = () => {}
        registerAssistantDeleteStep(step('grants', 100, () => new Promise<void>((resolve) => { release = resolve })))

        const pending = deleteAssistant(id, yes)
        await vi.waitFor(() => expect(assistantAcceptsWork(id)).toBe(false))
        const fresh = make('Fresh')
        expect(renameAssistant(keep, 'Kept and renamed').ok).toBe(true)
        expect(renameAssistant(id, 'late edit')).toEqual({ ok: false, reason: 'deleting' })
        release()
        await pending

        expect(db().utilityAssistants!.map((record) => record.id)).toEqual([keep, fresh])
        expect(findAssistant(keep)?.name).toBe('Kept and renamed')
    })

    test('two deletes that are both waiting on their answers: one wins, the other is absent or busy, never a double removal', async () => {
        const id = make()
        const other = make('Other')
        let answer: (value: boolean) => void = () => {}
        const slow = (): Promise<boolean> => new Promise<boolean>((resolve) => { answer = resolve })
        const first = deleteAssistant(id, slow)
        const firstAnswer = answer
        const second = deleteAssistant(id, slow)
        firstAnswer(true)
        expect(await first).toEqual({ ok: true })
        answer(true)
        expect(await second).toMatchObject({ ok: false })
        expect(db().utilityAssistants!.map((record) => record.id)).toEqual([other])
    })
})

describe('T-LC1 the prepare wait before the confirmation', () => {
    /** A step with a `prepare`; its calls land in `log`. */
    function preparing(key: string, order: number, prepare: NonNullable<AssistantDeleteStep['prepare']>): AssistantDeleteStep {
        return { ...step(key, order), prepare }
    }

    afterEach(() => {
        vi.useRealTimers()
    })

    test('(NR) every prepare is awaited before the confirmation is asked', async () => {
        const id = make()
        registerAssistantDeleteStep(preparing('a', 10, async (assistant) => { await Promise.resolve(); log.push(`prepare:a:${assistant}`) }))
        registerAssistantDeleteStep(preparing('b', 20, async (assistant) => { log.push(`prepare:b:${assistant}`) }))

        expect(await deleteAssistant(id, yes)).toEqual({ ok: true })

        expect(log).toContain(`prepare:a:${id}`)
        expect(log).toContain(`prepare:b:${id}`)
        expect(log.indexOf('confirm')).toBeGreaterThan(log.indexOf(`prepare:a:${id}`))
        expect(log.indexOf('confirm')).toBeGreaterThan(log.indexOf(`prepare:b:${id}`))
    })

    test('(NR) a rejecting prepare is tolerated and the delete goes on', async () => {
        const id = make()
        registerAssistantDeleteStep(preparing('a', 10, () => Promise.reject(new Error('read failed'))))

        expect(await deleteAssistant(id, yes)).toEqual({ ok: true })
        expect(findAssistant(id)).toBeUndefined()
    })

    test('(NR) a prepare that throws synchronously is tolerated and the delete goes on', async () => {
        const id = make()
        registerAssistantDeleteStep(preparing('a', 10, () => { throw new Error('sync boom') }))

        expect(await deleteAssistant(id, yes)).toEqual({ ok: true })
        expect(findAssistant(id)).toBeUndefined()
    })

    test('(NR) a prepare that never settles holds the confirmation for ASSISTANT_DELETE_PREPARE_MS and no longer', async () => {
        const id = make()
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        registerAssistantDeleteStep(preparing('a', 10, () => new Promise<void>(() => { })))

        const pending = deleteAssistant(id, yes)
        await vi.advanceTimersByTimeAsync(ASSISTANT_DELETE_PREPARE_MS - 1)
        expect(log).not.toContain('confirm')
        await vi.advanceTimersByTimeAsync(1)
        expect(await pending).toEqual({ ok: true })
        expect(log).toContain('confirm')
        expect(vi.getTimerCount()).toBe(0)
    })

    test('(NR) the confirmation describes the assistant as it is after the wait', async () => {
        const id = make('Before')
        registerAssistantDeleteStep(preparing('a', 10, async (assistant) => { renameAssistant(assistant, 'After') }))
        let shown = ''

        await deleteAssistant(id, async (info) => { shown = info.name; return false })

        expect(shown).toBe('After')
    })

    test('(NR) an assistant that went away during the wait is absent and nothing is asked', async () => {
        const id = make()
        registerAssistantDeleteStep(preparing('a', 10, async () => { db().utilityAssistants = [] }))

        expect(await deleteAssistant(id, yes)).toEqual({ ok: false, reason: 'absent' })
        expect(log).not.toContain('confirm')
    })

    test('(CG) with no prepare the confirmation is still asked in the same synchronous stretch', async () => {
        const id = make()
        registerAssistantDeleteStep(step('a', 10))
        let asked = false

        const pending = deleteAssistant(id, async () => { asked = true; return false })

        expect(asked).toBe(true)
        await pending
    })
})
