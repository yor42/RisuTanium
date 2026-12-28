// @vitest-environment jsdom

/**
 * What a scheduled run reads: the remembered notes and past chats that match the schedule's text, and the checklist
 * (read-only), on the page runner's request side. REAL: the runner, the claim port over the state chain, the conversation
 * engine and writer, the memory store, the recall, its index and the last check. MOCKED: the byte store, the model request,
 * the context window, the tokenizer of a typed send, `DBState`, the save loop and the clock. Synthetic data only.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig } from './scheduledRunRig'

const hoisted = vi.hoisted(() => ({ window: undefined as number | undefined }))

vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('../../../request/request', () => ({ requestChatDataMain: rig.request, requestChatData: rig.outer }))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../../../globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../globalApi.svelte')>()),
    afterNextSaveCommit: vi.fn(),
    getCommittedSaveMarkCount: vi.fn(() => 0),
    getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => {}),
    requestSaveNow: vi.fn(),
}))
vi.mock('../../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../storage/store2/saveLoop')>()),
    isSaveLoopStopped: () => rig.stopped,
    isSaveLoopParked: () => rig.parked,
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))
vi.mock('../../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: () => hoisted.window,
}))
vi.mock('../../../../tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))

import { DBState } from '../../../../stores.svelte'
import { toPlainJson } from '../../../../storage/store2/codec/normalize'
import { canonicalJson } from '../../../../storage/store2/format/canonicalJson'
import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { createNote, deleteNote, setCasualMemory } from '../../assistants/memoryStore'
import { CHECKLIST_READ_ONLY_PREFIX, CHECKLIST_PREFIX, checklistPromptBlock } from '../../conversations/checklist'
import { appendUserTurn, getSavedConversation, settleAssistantTurn, writeChecklist, writeIrisCardOutcome } from '../../conversations/conversationStore'
import { decidedItem, IRIS_SETTINGS_TOOL, irisCardsMember, readIrisCardShapes } from '../../conversations/irisCards'
import { readUsedMemory } from '../../conversations/usedMemory'
import { openUtilityConversation, sendUtility, setUtilityPrompts, utilityConversation, utilitySelection } from '../../utilityConversation.svelte'
import { abortAllUtilityRuns, utilityRunLive } from '../../utilityRuns.svelte'
import { abortScheduledRunsForRestore } from '../scheduleClaimRegistry'
import {
    ASSISTANT_ID, CONVERSATION_ID, MEMORY_MARK, NOTE_TEXT, PAST_CHAT, seedMemory, setup, streamOf, until,
    type Harness, type SetupOptions,
} from './scheduledRunHarness'

type Message = { role: string, content: string }
let h: Harness

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    hoisted.window = undefined
})

afterEach(() => {
    h?.runner.stop()
    abortAllUtilityRuns()
    setUtilityPrompts(null)
    vi.useRealTimers()
    vi.restoreAllMocks()
})

const sent = (call = 0): Message[] => (rig.request.mock.calls[call][0] as { formated: Message[] }).formated
const text = (call = 0): string => sent(call).map((message) => message.content).join('\n')
const replyTurn = () => getSavedConversation(CONVERSATION_ID)!.turns.at(-1)!
const usedItems = (): unknown[] => {
    const read = readUsedMemory(replyTurn())
    return read.kind === 'list' ? read.member.items : []
}
const TODAY = ['Do it.', 'earlier question', 'earlier answer', 'good morning']

async function run(options: SetupOptions = {}, memory?: Parameters<typeof seedMemory>[0] | null): Promise<void> {
    h = await setup(options)
    if (memory !== null) {
        await seedMemory(memory ?? {})
    }
    rig.request.mockImplementation(async () => streamOf(['ok']))
    await h.runner.trigger()
}

const bound = (mode: 'utility' | 'hybrid' = 'utility'): SetupOptions => ({ conversationExtra: { mode, assistantId: ASSISTANT_ID } })
const ITEMS = [{ text: 'water the plants', status: 'todo' as const }, { text: 'call home', status: 'done' as const }]

describe('notes and past chats reach the request', () => {
    test.each(['utility', 'hybrid'] as const)('a bound %s conversation: the note and the past chat', async (mode) => {
        await run(bound(mode), { mode })
        expect(text()).toContain(MEMORY_MARK)
        expect(text()).toContain(NOTE_TEXT)
        expect(text()).toContain(PAST_CHAT)
        expect(usedItems().length).toBeGreaterThan(0)
    })

    test.each(['utility', 'hybrid'] as const)('an unbound %s conversation with casual memory on: the past chat', async (mode) => {
        await run({ conversationExtra: { mode } }, { assistant: false, mode })
        expect(text()).toContain(PAST_CHAT)
        expect(readUsedMemory(replyTurn())).toMatchObject({ kind: 'list' })
    })

    test('the run\'s own appended message is no earlier query', async () => {
        h = await setup(bound())
        await seedMemory({ past: 'qqqq nothing here', note: 'earlier' })
        const spy = vi.spyOn(await import('../../memory/memoryRecall'), 'recallMemory')
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(spy.mock.calls[0][0].query).toEqual({ newest: 'good morning', earlier: ['earlier question'] })
    })

    test('the checklist reaches the request, read-only', async () => {
        h = await setup()
        expect(writeChecklist(CONVERSATION_ID, ITEMS).ok).toBe(true)
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        const block = sent().find((message) => message.content.startsWith(CHECKLIST_READ_ONLY_PREFIX))
        expect(block?.content).toContain('1. [todo] water the plants')
        expect(text()).not.toContain('update_checklist')
    })

    test('the default introduction of the block is the typed send\'s', () => {
        const state = { items: ITEMS }
        expect(checklistPromptBlock(state)).toBe(`${CHECKLIST_PREFIX}\n1. [todo] water the plants\n2. [done] call home`)
        expect(checklistPromptBlock(state, false)).toBe(`${CHECKLIST_READ_ONLY_PREFIX}\n1. [todo] water the plants\n2. [done] call home`)
    })
})

describe('the same data as a typed send', () => {
    test.each(['utility', 'hybrid'] as const)('bound %s: equal messages but for the checklist introduction', async (mode) => {
        const seed = async (): Promise<void> => {
            h = await setup(bound(mode))
            await seedMemory({ mode })
            expect(writeChecklist(CONVERSATION_ID, ITEMS).ok).toBe(true)
        }
        await seed()
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        const scheduled = sent()

        h.runner.stop()
        await seed()
        utilityConversation.conversationId = ''
        utilityConversation.runId = null
        utilityConversation.preparing = false
        setUtilityPrompts({ confirmDeleteOldest: async () => true, confirmCap: async () => false })
        expect(await openUtilityConversation(CONVERSATION_ID, async () => true)).toBe('opened')
        utilitySelection.presetId = 'p1'
        rig.request.mockImplementation(async () => ({ type: 'success', result: 'ok' }))
        rig.request.mockClear()
        expect((await sendUtility('p1', 'good morning')).status).toBe('sent')
        const typed = sent()

        expect(typed.map((message) => message.content).join('\n')).toContain(MEMORY_MARK)
        const swap = (messages: Message[]) => messages.map((message) => ({ role: message.role, content: message.content.replace(CHECKLIST_PREFIX, CHECKLIST_READ_ONLY_PREFIX) }))
        expect(swap(scheduled)).toEqual(swap(typed))
    })
})

describe('nothing to read leaves the request as it was', () => {
    const rows: Array<[string, SetupOptions, Parameters<typeof seedMemory>[0] | null, (() => void) | null]> = [
        ['memory off for the assistant', bound(), { memory: false }, null],
        ['casual memory off', {}, { assistant: false, memory: false }, null],
        ['no memory at all', {}, null, null],
        ['an inert memory container', bound(), {}, () => { (DBState.db as unknown as { utilityMemory: unknown }).utilityMemory = { v: 99 } }],
        ['an unreadable checklist', {}, null, () => {
            (getSavedConversation(CONVERSATION_ID)!.record as { checklist?: unknown }).checklist = { v: 2, items: ['x'] }
        }],
    ]
    test.each(rows)('%s', async (_name, options, memory, after) => {
        h = await setup(options)
        if (memory !== null) {
            await seedMemory(memory)
        }
        after?.()
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(sent().map((message) => message.content)).toEqual(TODAY)
        expect(readUsedMemory(replyTurn()).kind).not.toBe('list')
    })
})

describe('the outcome of an earlier reply\'s suggestion card reaches the request', () => {
    test('a chat with a decided card: the request carries its [Note] line, with no memory at all', async () => {
        h = await setup()
        const draft = { tool: IRIS_SETTINGS_TOOL, target: { k: 'settings' as const }, args: { temperature: 40 }, fp: 'x' }
        appendUserTurn(CONVERSATION_ID, { id: 'card-u', role: 'user', content: 'change it', at: Date.now() - 2000 }, null)
        settleAssistantTurn(CONVERSATION_ID, { id: 'card-a', role: 'assistant', content: 'Suggested.', at: Date.now() - 1000, state: 'done', irisCards: irisCardsMember([draft]) }, 100_000)
        const read = readIrisCardShapes(getSavedConversation(CONVERSATION_ID)!.turns.at(-1)!)
        const shape = read.kind === 'items' ? read.items[0] : undefined
        expect(shape?.kind).toBe('pending')
        if (shape?.kind === 'pending') {
            const stored = canonicalJson(toPlainJson((getSavedConversation(CONVERSATION_ID)!.turns.at(-1)!.irisCards as { items: unknown[] }).items[0]))
            expect(writeIrisCardOutcome(CONVERSATION_ID, 'card-a', 1, decidedItem(shape.item, 'applied', Date.now()), stored).ok).toBe(true)
        }
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(text()).toContain('[Note]')
    })
})

describe('every attempt checks the notes again', () => {
    const transient = { type: 'fail', result: 'x', failByServerError: true }

    test('a note deleted between the attempts is gone from the second, and the reply names only what that one sent', async () => {
        h = await setup(bound())
        const { noteId } = await seedMemory({})
        rig.request.mockImplementation(async () => {
            if (rig.request.mock.calls.length === 1) {
                expect(deleteNote(ASSISTANT_ID, noteId!).ok).toBe(true)
                return transient
            }
            return streamOf(['ok'])
        })
        await h.runner.trigger()
        expect(text(0)).toContain(NOTE_TEXT)
        expect(text(1)).not.toContain(NOTE_TEXT)
        expect(text(1)).toContain(PAST_CHAT)
        const read = readUsedMemory(replyTurn())
        expect(read.kind === 'list' ? read.member.items.map((item) => item.k) : null).toEqual(['turn'])
        expect(read.kind === 'list' ? read.member.total : 0).toBe(1)
    })

    test('casual memory switched off between the attempts leaves the second without a block', async () => {
        h = await setup({})
        await seedMemory({ assistant: false })
        rig.request.mockImplementation(async () => {
            if (rig.request.mock.calls.length === 1) {
                expect(setCasualMemory(false, 2).ok).toBe(true)
                return transient
            }
            return streamOf(['ok'])
        })
        await h.runner.trigger()
        expect(text(0)).toContain(MEMORY_MARK)
        expect(text(1)).not.toContain(MEMORY_MARK)
        expect(readUsedMemory(replyTurn()).kind).not.toBe('list')
    })

    test('a note added after the recall is not picked up by a retry', async () => {
        h = await setup(bound())
        await seedMemory({})
        rig.request.mockImplementation(async () => {
            if (rig.request.mock.calls.length === 1) {
                expect(createNote(ASSISTANT_ID, 'morning later note').ok).toBe(true)
                return transient
            }
            return streamOf(['ok'])
        })
        await h.runner.trigger()
        expect(text(1)).not.toContain('later note')
    })
})

describe('a run is never stopped by its memory', () => {
    test('a recall that throws sends the request without notes and the run replies', async () => {
        h = await setup(bound())
        await seedMemory({})
        h.seams.estimate = async (messages) => {
            if (messages.some((message) => message.content.includes(MEMORY_MARK))) {
                throw new Error('counting failed')
            }
            return 0
        }
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(text()).not.toContain(MEMORY_MARK)
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('a block over the model\'s window is left out and the run replies', async () => {
        hoisted.window = 300
        h = await setup(bound())
        await seedMemory({ note: `morning ${'n'.repeat(900)}` })
        h.seams.estimate = async (messages) => messages.reduce((sum, message) => sum + message.content.length, 0)
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(text()).not.toContain(MEMORY_MARK)
        expect(h.ledger()).toMatchObject({ state: 'done' })
    })

    test('a block that fits the window is sent', async () => {
        hoisted.window = 100_000
        h = await setup(bound())
        await seedMemory({ note: `morning ${'n'.repeat(900)}` })
        h.seams.estimate = async (messages) => messages.reduce((sum, message) => sum + message.content.length, 0)
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(text()).toContain(MEMORY_MARK)
    })
})

describe('the length check before a run counts the checklist and never the notes', () => {
    const lengthOf = async (messages: readonly Message[]) => messages.reduce((sum, message) => sum + message.content.length, 0)

    test('a long checklist skips the run as prompt-too-long', async () => {
        hoisted.window = 1_000
        h = await setup({})
        expect(writeChecklist(CONVERSATION_ID, Array.from({ length: 8 }, () => ({ text: 'x'.repeat(150), status: 'todo' as const }))).ok).toBe(true)
        h.seams.estimate = lengthOf
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'prompt-too-long' })
        expect(rig.request).not.toHaveBeenCalled()
    })

    test('notes that would pass the threshold do not skip the run', async () => {
        // The threshold is 80% of the window: the block passes it and still fits the window.
        hoisted.window = 900
        h = await setup(bound())
        await seedMemory({ note: `morning ${'n'.repeat(1_500)}` })
        h.seams.estimate = lengthOf
        rig.request.mockImplementation(async () => streamOf(['ok']))
        await h.runner.trigger()
        expect(h.ledger()).toMatchObject({ state: 'done' })
        expect(await lengthOf(sent())).toBeGreaterThan(720)
    })
})

describe('a run ended while its notes are read sends nothing', () => {
    async function held(options: SetupOptions = bound()) {
        h = await setup(options)
        await seedMemory({})
        const gate: { release: () => void, reached: boolean } = { release: () => {}, reached: false }
        const wait = new Promise<void>((resolve) => { gate.release = resolve })
        h.seams.estimate = async (messages) => {
            if (messages.some((message) => message.content.includes(MEMORY_MARK))) {
                gate.reached = true
                await wait
            }
            return 0
        }
        rig.request.mockImplementation(async () => streamOf(['ok']))
        return gate
    }

    test.each([
        ['a Stop', () => abortAllUtilityRuns(), 'stopped'],
        ['a restore', () => abortScheduledRunsForRestore(), 'interrupted'],
    ])('%s', async (_name, end, reason) => {
        const gate = await held()
        const passed = h.runner.trigger()
        await until(() => gate.reached)
        end()
        gate.release()
        await passed
        expect(rig.request).not.toHaveBeenCalled()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason })
        expect(utilityRunLive(CONVERSATION_ID)).toBe(false)
    })

    test('the end of the run\'s minutes', async () => {
        const gate = await held({ ...bound(), seed: { caps: { minutes: 1 } } })
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        const passed = h.runner.trigger()
        for (let i = 0; i < 200 && !gate.reached; i++) {
            await vi.advanceTimersByTimeAsync(0)
        }
        expect(gate.reached).toBe(true)
        vi.advanceTimersByTime(61_000)
        gate.release()
        await passed
        expect(rig.request).not.toHaveBeenCalled()
        expect(h.ledger()).toMatchObject({ state: 'failed', reason: 'timeout' })
        expect(utilityRunLive(CONVERSATION_ID)).toBe(false)
    })
})
