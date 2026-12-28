// @vitest-environment jsdom

/**
 * The due-entry preparer with memory and a checklist: the entry native fires holds both, its content token is stable over the
 * same data, and its prompt estimate counts the messages it holds. REAL: the preparer, the claim port, the conversation engine,
 * the memory store, the recall and the vault store (over a fake Keystore). MOCKED as in schedulePrepare.test.ts. Synthetic data only.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig } from './scheduledRunRig'

const hoisted = vi.hoisted(() => ({ interceptors: [] as unknown[], mcp: { enabled: false } }))

vi.mock('src/ts/android/keyVault', async () => {
    const harness = await import('./schedulePrepareHarness')
    return { wrapKey: harness.vaultFake.wrapKey, unwrapKey: harness.vaultFake.unwrapKey, watchdogFired: harness.vaultFake.watchdogFired }
})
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
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 }, bodyIntercepterStore: hoisted.interceptors }))
vi.mock('../../../mcp/library/mcpServerRecord', () => ({
    readServerList: () => ({ ok: true, entries: [{ index: 0, raw: {}, shared: false, read: { ok: true, record: { id: 'srv-1' } } }] }),
}))
vi.mock('../../../mcp/library/mcpServerModel.svelte', () => ({ workspacesReferencing: () => (hoisted.mcp.enabled ? [{ id: 'w1', name: 'W' }] : []) }))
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

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { createNote, editNote } from '../../assistants/memoryStore'
import { CHECKLIST_READ_ONLY_PREFIX } from '../../conversations/checklist'
import { appendUserTurn, writeChecklist } from '../../conversations/conversationStore'
import * as memoryRecall from '../../memory/memoryRecall'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { scheduleRunModel } from '../scheduleRunTarget'
import { makeArm, scheduleArmHash } from '../scheduleArmHash'
import { prepareDueEntry, resetKeptNotesForTests } from '../schedulePrepare'
import { SCHEDULE_STATE_KEY } from '../scheduleState'
import { ASSISTANT_ID, CONVERSATION_ID, MEMORY_MARK, NOTE_TEXT, PAST_CHAT, seedMemory } from './scheduledRunHarness'
import { prepSetup, type Prep } from './schedulePrepareHarness'
import type { TaskPreset } from '../../taskPreset'

let p: Prep

beforeEach(() => {
    resetKeptNotesForTests()
    setPageStorageMode({ kind: 'store2' })
    hoisted.interceptors.length = 0
    hoisted.mcp.enabled = false
})

afterEach(() => {
    p?.h.runner.stop()
    abortAllUtilityRuns()
    vi.restoreAllMocks()
})

type Entry = Record<string, any>

async function ready(): Promise<{ noteId: string }> {
    p = await prepSetup({ conversationExtra: { assistantId: ASSISTANT_ID } })
    const { noteId } = await seedMemory({})
    return { noteId: noteId! }
}

async function prepared(): Promise<{ entry: Entry, token: string, messages: Array<{ content: string }> }> {
    const result = await prepareDueEntry(p.item, p.ctx)
    if (result.ok === false) {
        throw new Error(`refused: ${result.reason}`)
    }
    const entry = result.entry as Entry
    return { entry, token: result.token, messages: (JSON.parse(entry.request.body) as { messages: Array<{ content: string }> }).messages }
}

const textOf = (messages: Array<{ content: string }>): string => messages.map((message) => message.content).join('\n')
const count = async (messages: readonly { content: string }[]): Promise<number> => messages.reduce((sum, message) => sum + message.content.length, 0)

describe('the prepared entry holds the notes and the checklist', () => {
    test('note, past chat and the read-only checklist are in the request body', async () => {
        await ready()
        expect(writeChecklist(CONVERSATION_ID, [{ text: 'water the plants', status: 'todo' }]).ok).toBe(true)
        const body = textOf((await prepared()).messages)
        expect(body).toContain(NOTE_TEXT)
        expect(body).toContain(PAST_CHAT)
        expect(body).toContain(CHECKLIST_READ_ONLY_PREFIX)
        expect(body).toContain('water the plants')
    })

    test('the token is the same over unchanged data and different after a note changed', async () => {
        const { noteId } = await ready()
        const first = await prepared()
        const second = await prepared()
        expect(second.token).toBe(first.token)
        expect(editNote(ASSISTANT_ID, noteId, 'Say something good in formal speech.').ok).toBe(true)
        expect((await prepared()).token).not.toBe(first.token)
    })

    test('the prompt estimate counts the messages sent, the block among them', async () => {
        await ready()
        p.ctx.estimate = count
        const withMemory = await prepared()
        expect(withMemory.entry.promptTokensEstimate).toBe(await count(withMemory.messages))
        const block = withMemory.messages.find((message) => message.content.includes(MEMORY_MARK))!
        ;(p.db.utilityAssistants as Array<{ memory: boolean }>)[0].memory = false
        const without = await prepared()
        expect(withMemory.entry.promptTokensEstimate - without.entry.promptTokensEstimate).toBe(block.content.length)
    })
})

/** Arms the stored schedule again as it reads now and takes it as the item to prepare, as after an edit and a new consent. */
async function rearm(): Promise<void> {
    const item = (p.db.utilitySchedules as Array<Record<string, unknown>>)[0]
    const hash = await scheduleArmHash(item, scheduleRunModel(p.db as never, (p.db.taskPresets as TaskPreset[])[0]))
    p.h.store.files.set(SCHEDULE_STATE_KEY, new TextEncoder().encode(JSON.stringify({
        v: 1, runs: { on: true }, arms: { [p.item.id]: makeArm(hash as string, p.ctx.now - 3 * 3_600_000) },
    })))
    p.item = { id: p.item.id, raw: item as typeof p.item.raw }
}

describe('the chosen notes are reused while nothing they come from changed', () => {
    test('an unrelated change does no second recall and keeps the token', async () => {
        await ready()
        const recall = vi.spyOn(memoryRecall, 'recallMemory')
        const first = await prepared()
        p.db.username = 'someone else'
        const second = await prepared()
        expect(recall).toHaveBeenCalledTimes(1)
        expect(second.token).toBe(first.token)
    })

    test('a new note chooses again', async () => {
        await ready()
        const recall = vi.spyOn(memoryRecall, 'recallMemory')
        await prepared()
        expect(createNote(ASSISTANT_ID, 'Greet with good morning and sunshine.').ok).toBe(true)
        expect(textOf((await prepared()).messages)).toContain('good morning and sunshine')
        expect(recall).toHaveBeenCalledTimes(2)
    })

    test('a new turn in a source chat chooses again', async () => {
        await ready()
        const recall = vi.spyOn(memoryRecall, 'recallMemory')
        await prepared()
        expect(appendUserTurn('past', { id: 'past-u2', role: 'user', content: 'good morning means tea first', at: p.ctx.now - 1000 }, null).ok).toBe(true)
        expect(textOf((await prepared()).messages)).toContain('good morning means tea first')
        expect(recall).toHaveBeenCalledTimes(2)
    })

    test('an edited schedule text chooses again', async () => {
        await ready()
        const recall = vi.spyOn(memoryRecall, 'recallMemory')
        await prepared()
        const list = p.db.utilitySchedules as Array<Record<string, unknown>>
        list[0] = { ...list[0], text: 'good evening' }
        await rearm()
        await prepared()
        expect(recall).toHaveBeenCalledTimes(2)
        expect(recall.mock.calls[1][0].query.newest).toBe('good evening')
    })

    // None of these changes replaces a list the notes come from, so only the values of the request itself tell the choices apart.
    test.each<[string, () => void, (input: memoryRecall.RecallInput) => unknown, unknown]>([
        ['another conversation', () => {
            const list = p.db.utilitySchedules as Array<Record<string, unknown>>
            list[0] = { ...list[0], target: { kind: 'utility', conversationId: 'past' } }
        }, (input) => input.askingConversationId, 'past'],
        ['another assistant', () => {
            const list = p.db.utilityConversations as Array<{ id: string, record: { assistantId?: string } }>
            list.find((item) => item.id === CONVERSATION_ID)!.record.assistantId = 'a2'
        }, (input) => (input.reader.owner.kind === 'assistant' ? input.reader.owner.assistantId : null), 'a2'],
        ['another model', () => {
            ;(p.db.taskPresets as TaskPreset[])[0].model = 'gpt4o-mini'
        }, () => (p.db.taskPresets as TaskPreset[])[0].model, 'gpt4o-mini'],
    ])('%s chooses again', async (_name, change, read, expected) => {
        await ready()
        ;(p.db.utilityAssistants as unknown[]).push({ v: 1, id: 'a2', name: 'B', presetId: 'p1', memory: true })
        const recall = vi.spyOn(memoryRecall, 'recallMemory')
        await prepared()
        change()
        await rearm()
        await prepared()
        expect(recall).toHaveBeenCalledTimes(2)
        expect(read(recall.mock.calls[1][0])).toBe(expected)
    })

    test('a note switched off in place is left out of the reused choice', async () => {
        await ready()
        const recall = vi.spyOn(memoryRecall, 'recallMemory')
        expect(textOf((await prepared()).messages)).toContain(NOTE_TEXT)
        ;(p.db.utilityMemory as { notes: Array<{ disabled?: boolean }> }).notes[0].disabled = true
        expect(textOf((await prepared()).messages)).not.toContain(NOTE_TEXT)
        expect(recall).toHaveBeenCalledTimes(1)
    })

    test('memory turned off in place leaves the reused choice out', async () => {
        await ready()
        const recall = vi.spyOn(memoryRecall, 'recallMemory')
        expect(textOf((await prepared()).messages)).toContain(NOTE_TEXT)
        ;(p.db.utilityAssistants as Array<{ memory: boolean }>)[0].memory = false
        const body = textOf((await prepared()).messages)
        expect(body).not.toContain(MEMORY_MARK)
        expect(body).not.toContain(NOTE_TEXT)
        expect(recall).toHaveBeenCalledTimes(1)
    })

    test('a change during the recall is picked up by the next preparation', async () => {
        await ready()
        const original = memoryRecall.recallMemory
        const recall = vi.spyOn(memoryRecall, 'recallMemory')
        recall.mockImplementationOnce(async (input) => {
            const result = await original(input)
            expect(createNote(ASSISTANT_ID, 'Greet with good morning and sunshine.').ok).toBe(true)
            return result
        })
        expect(textOf((await prepared()).messages)).not.toContain('good morning and sunshine')
        expect(textOf((await prepared()).messages)).toContain('good morning and sunshine')
        expect(recall).toHaveBeenCalledTimes(2)
    })
})
