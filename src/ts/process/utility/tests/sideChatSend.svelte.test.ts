// @vitest-environment jsdom

/**
 * Side chats through the send pipeline (#2642 E2b): the key written at both creation sites, one side chat per pair, the count
 * exemption and delete-oldest, the fixed side chat, and the answers of `openSideChat` and `startFreshSideChat`. Runs the real
 * conversation engine, writer and assistant store; the model request is the double and the delete-oldest prompt is a spy.
 * Fixtures are built by the real `newConversationRecord` producer, which also takes `sideChatOf`; only `extra` members are added afterwards.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
    notice: vi.fn(),
}))
const forage = vi.hoisted(() => ({ values: new Map<string, unknown>() }))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: h.limit,
}))
vi.mock('../../../tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({ vaultKnownPlaintexts: () => [] }))
vi.mock('localforage', () => ({
    default: {
        createInstance: () => ({
            getItem: async (key: string) => forage.values.has(key) ? structuredClone(forage.values.get(key)) : null,
            keys: async () => [...forage.values.keys()],
        }),
    },
}))
vi.mock('../../../alertPrompts', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../alertPrompts')>()), queueNotice: h.notice }))

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { assembled, plain } from '../../../storage/tests/store2/conversationFixtures'
import { asDatabase, buildSmall, encodeWith, type Obj } from '../../../storage/tests/store2/codecFixtures'
import { createAssistant } from '../assistants/assistantStore'
import { reconcileBuiltinIris } from '../assistants/builtinIrisReconcile'
import { BUILTIN_IRIS_ID, BUILTIN_IRIS_PRESET_ID } from '../assistants/builtinIris'
import { irisImportAtBoot, setIrisImportSwitchForTests } from '../../../iris/irisImport'
import { findSideChatIn } from '../conversations/sideChat'
import type { Conversation, SideChatKey, Turn } from '../conversations/conversationModel'
import {
    findSideChat, getSavedConversation, newConversationRecord, readableConversations, resetConversationWriter, setConversationHooks,
} from '../conversations/conversationStore'
import {
    deleteSavedConversation, getUtilitySideChat, isUtilityWorkspaceLocked, newUtilityConversation, openSideChat, sendUtility, setUtilityAssistant, setUtilityMode,
    setUtilityPrompts, startFreshSideChat, openUtilityConversation, utilityConversation, utilitySelection, type DeleteOldestPrompt,
} from '../utilityConversation.svelte'

type Db = Record<string, unknown> & { utilityConversations?: Conversation[] }
const db = () => DBState.db as unknown as Db
const saveNow = vi.fn()
const KIB = 1024
const GENERAL: SideChatKey = { k: 'general' }

const prompts = {
    confirmDeleteOldest: vi.fn(async (_info: DeleteOldestPrompt) => true),
    confirmCap: vi.fn(async () => false),
}
const confirm = vi.fn(async () => true)

let idA: string
let idB: string

function makeAssistant(): string {
    const made = createAssistant({ presetId: 'p1' })
    expect(made.ok).toBe(true)
    return (made as { id: string }).id
}

beforeEach(async () => {
    utilityConversation.mode = 'utility'
    utilityConversation.runId = null
    utilityConversation.preparing = false
    h.request.mockReset()
    h.limit.mockReset()
    h.limit.mockReturnValue(undefined)
    h.request.mockImplementation(async () => ({ type: 'success', result: 'reply' }))
    saveNow.mockReset()
    prompts.confirmDeleteOldest.mockReset()
    prompts.confirmDeleteOldest.mockResolvedValue(true)
    confirm.mockReset()
    confirm.mockResolvedValue(true)
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: saveNow, fetchLogRedactor: () => (_field, text) => text })
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        maxContext: 200_000,
        taskPresets: [
            { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'VOICE' },
            { id: 'p2', name: 'Plain', instructions: 'Plain.', model: 'gpt4o' },
        ],
        characters: [],
        modules: [],
        enabledModules: [],
        connections: [],
    }
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    utilitySelection.presetId = 'p1'
    await newUtilityConversation(async () => true)
    idA = makeAssistant()
    idB = makeAssistant()
})

afterEach(() => {
    utilityConversation.mode = 'utility'
    utilityConversation.preparing = false
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
    setIrisImportSwitchForTests(null)
    forage.values.clear()
})

const turn = (id: string, content = 'q'): Turn => ({ id, role: 'user', content, at: 1000 })

/** A saved conversation from the real producer, which stores `sideChatOf`; only `extra` members are added to the record afterwards, as a store would hold them. */
function savedConv(id: string, updatedAt: number, fields: { key?: SideChatKey, assistantId?: string | null, extra?: Record<string, unknown>, bytes?: number } = {}): Conversation {
    const record = newConversationRecord({
        mode: 'hybrid', workspaceId: null, preset: null, firstText: `Title ${id}`, at: 1,
        assistantId: fields.assistantId === undefined ? null : fields.assistantId,
        ...(fields.key === undefined ? {} : { sideChatOf: fields.key }),
    })
    return {
        id,
        record: { ...record, updatedAt, ...fields.extra },
        turns: [turn(`${id}-t`, fields.bytes === undefined ? 'q' : 'x'.repeat(fields.bytes))],
    }
}

function seed(...list: Conversation[]): void {
    db().utilityConversations = list
}

function seedOrdinary(count: number, first = 0): Conversation[] {
    return Array.from({ length: count }, (_, index) => savedConv(`o${first + index}`, 1000 + first + index))
}

async function sendOk(text = 'hello'): Promise<void> {
    expect((await sendUtility('p1', text)).status).toBe('sent')
}

/** Leaves an unsaved ordinary conversation with turns: the total prompt is forced and declined. */
async function runUnsavedOrdinary(): Promise<void> {
    await newUtilityConversation(async () => true)
    utilityConversation.mode = 'hybrid'
    db().utilityHistoryLimits = { totalBytes: 1024 * KIB }
    prompts.confirmDeleteOldest.mockResolvedValueOnce(false)
    expect(await sendUtility('p1', 'unsaved')).toEqual({ status: 'sent', saved: false, notice: 'declined' })
    db().utilityHistoryLimits = {}
    expect(utilityConversation.turns.length).toBeGreaterThan(0)
}

const bigOrdinary = (): Conversation[] => [savedConv('big0', 10, { bytes: 600 * KIB }), savedConv('big1', 20, { bytes: 600 * KIB })]

describe('E2b-T1 and E2b-T35: the key at the first-send creation site', () => {
    test('T1: a first side-chat send stores the key, and findSideChat finds it after a store2 round trip', async () => {
        expect(await startFreshSideChat(GENERAL, idA, confirm)).toBe('opened')
        await sendOk()
        const id = utilityConversation.conversationId
        const record = getSavedConversation(id)!.record
        expect(record.sideChatOf).toEqual(GENERAL)
        expect(findSideChat(GENERAL, idA)?.id).toBe(id)

        const database = asDatabase({ ...(buildSmall(1) as unknown as Obj), archiveCharacters: false, utilityConversations: plain(db().utilityConversations) })
        const reloaded = assembled(encodeWith(database)) as unknown as Conversation[]
        expect(findSideChatIn(reloaded, GENERAL, idA)?.id).toBe(id)
    })

    test('T35 engine half: the stored key is not the object the open state holds', async () => {
        await startFreshSideChat({ k: 'character', id: 'c1' }, idA, confirm)
        await sendOk()
        const stored = getSavedConversation(utilityConversation.conversationId)!.record.sideChatOf
        expect(stored).toEqual({ k: 'character', id: 'c1' })
        const held = utilityConversation.sideChat
        expect(held.kind === 'key' && stored !== held.key).toBe(true)
        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: { k: 'character', id: 'c1' } })
    })
})

describe('E2b-T2 and E2b-T5: one side chat per pair', () => {
    test('T2: reopening gives the same record; another assistant gets its own', async () => {
        await startFreshSideChat(GENERAL, idA, confirm)
        await sendOk()
        const first = utilityConversation.conversationId

        expect(await openSideChat(GENERAL, idA, confirm)).toBe('opened')
        expect(utilityConversation.conversationId).toBe(first)

        expect(await openSideChat(GENERAL, idB, confirm)).toBe('opened')
        expect(utilityConversation.conversationId).not.toBe(first)
        expect(utilityConversation.assistantId).toBe(idB)
        expect(isUtilityWorkspaceLocked()).toBe(true)
        await sendOk('second')
        expect(readableConversations().filter((item) => item.record.sideChatOf !== undefined)).toHaveLength(2)
        expect(confirm).not.toHaveBeenCalled()
    })

    test('T5: a group, a character and the general key are three pairs, and a group key never matches a character key with the same id', async () => {
        const keys: SideChatKey[] = [{ k: 'group', id: 'x' }, { k: 'character', id: 'x' }, GENERAL]
        const ids: string[] = []
        for (const key of keys) {
            expect(await openSideChat(key, idA, confirm)).toBe('opened')
            await sendOk()
            ids.push(utilityConversation.conversationId)
        }
        expect(new Set(ids).size).toBe(3)
        for (let index = 0; index < keys.length; index++) {
            expect(findSideChat(keys[index], idA)?.id).toBe(ids[index])
            expect(findSideChat(keys[index], idB)).toBeUndefined()
        }
        expect(await openSideChat(keys[0], idB, confirm)).toBe('opened')
        expect(ids).not.toContain(utilityConversation.conversationId)
    })
})

describe('E2b-T3, T8, T15: the count exemption', () => {
    const sideChats = (count: number): Conversation[] => Array.from({ length: count }, (_, index) =>
        savedConv(`s${index}`, 1 + index, { key: GENERAL, assistantId: idA }))
    const imported = (count: number): Conversation[] => Array.from({ length: count }, (_, index) =>
        savedConv(`i${index}`, 100 + index, { extra: { importedFrom: 'current_dialogue' } }))

    test('T3: side chats and Iris history neither count nor are offered', async () => {
        seed(...sideChats(50), ...imported(10), ...seedOrdinary(200))
        await newUtilityConversation(async () => true)

        expect((await sendUtility('p1', 'hello')).status).toBe('sent')

        expect(prompts.confirmDeleteOldest).toHaveBeenCalledTimes(1)
        expect(prompts.confirmDeleteOldest.mock.calls[0][0]).toEqual({ reason: 'count', title: 'Title o0', updatedAt: 1000, remove: 1 })
        expect(getSavedConversation('s0')).toBeDefined()
        expect(getSavedConversation('i0')).toBeDefined()
        expect(getSavedConversation('o0')).toBeUndefined()
    })

    test('T8: the first send of a new side chat at the count limit is not prompted and is saved with its key', async () => {
        seed(...seedOrdinary(200))
        await startFreshSideChat(GENERAL, idA, confirm)

        await sendOk()

        expect(prompts.confirmDeleteOldest).not.toHaveBeenCalled()
        expect(getSavedConversation(utilityConversation.conversationId)!.record.sideChatOf).toEqual(GENERAL)
        expect(readableConversations()).toHaveLength(201)
    })

    test('T15: over the count limit, a side chat is not prompted, and the next ordinary send asks with remove counting only ordinary records', async () => {
        db().utilityHistoryLimits = { count: 100 }
        seed(...seedOrdinary(150))
        await startFreshSideChat(GENERAL, idA, confirm)
        await sendOk()
        expect(prompts.confirmDeleteOldest).not.toHaveBeenCalled()

        await newUtilityConversation(async () => true)
        await sendOk('ordinary')

        expect(prompts.confirmDeleteOldest).toHaveBeenCalledTimes(1)
        expect(prompts.confirmDeleteOldest.mock.calls[0][0]).toMatchObject({ reason: 'count', remove: 51 })
    })
})

describe('E2b-T13: the total size still counts side chats but offers only ordinary ones', () => {
    test('older side chats are skipped and the ordinary ones are offered oldest first', async () => {
        db().utilityHistoryLimits = { totalBytes: 1024 * KIB }
        seed(savedConv('s0', 1, { key: GENERAL, assistantId: idA, bytes: 800 * KIB }), savedConv('o0', 2, { bytes: 300 * KIB }), savedConv('o1', 3, { bytes: 300 * KIB }))
        await newUtilityConversation(async () => true)

        expect((await sendUtility('p1', 'hello')).status).toBe('sent')

        expect(prompts.confirmDeleteOldest).toHaveBeenCalledTimes(1)
        expect(prompts.confirmDeleteOldest.mock.calls[0][0]).toEqual({ reason: 'total', title: 'Title o0', updatedAt: 2, remove: 2 })
        expect(getSavedConversation('s0')).toBeDefined()
        expect(getSavedConversation('o0')).toBeUndefined()
    })

    test('when the ordinary records cannot make room the send runs unsaved with the storage-full notice and nothing is offered', async () => {
        db().utilityHistoryLimits = { totalBytes: 1024 * KIB }
        seed(savedConv('s0', 1, { key: GENERAL, assistantId: idA, bytes: 800 * KIB }), savedConv('s1', 2, { key: { k: 'group', id: 'g' }, assistantId: idA, bytes: 800 * KIB }), savedConv('o0', 3))
        await newUtilityConversation(async () => true)

        expect(await sendUtility('p1', 'hello')).toEqual({ status: 'sent', saved: false, notice: 'storage-full' })
        expect(prompts.confirmDeleteOldest).not.toHaveBeenCalled()
        expect(getSavedConversation('s0')).toBeDefined()
    })
})

describe('E2b-T16: the saved-whole creation site', () => {
    test('a side chat that first ran unsaved is saved whole with its key and is found', async () => {
        db().utilityHistoryLimits = { totalBytes: 1024 * KIB }
        seed(...bigOrdinary())
        await startFreshSideChat(GENERAL, idA, confirm)
        prompts.confirmDeleteOldest.mockResolvedValueOnce(false)
        expect(await sendUtility('p1', 'first')).toMatchObject({ status: 'sent', saved: false })
        expect(utilityConversation.sideChat).toEqual({ kind: 'key', key: GENERAL })

        db().utilityHistoryLimits = {}
        expect(await sendUtility('p1', 'second')).toMatchObject({ status: 'sent', saved: true })

        const id = utilityConversation.conversationId
        expect(getSavedConversation(id)!.record.sideChatOf).toEqual(GENERAL)
        expect(findSideChat(GENERAL, idA)?.id).toBe(id)
    })
})

describe('E2b-T12: a full side chat gets a fresh start', () => {
    test('conversation-full refuses, a fresh draft carries the key, and the full record is untouched and exempt', async () => {
        db().utilityHistoryLimits = { conversationBytes: 64 * KIB }
        seed(savedConv('full', 5, { key: GENERAL, assistantId: idA, bytes: 70 * KIB }))
        const before = JSON.stringify(db().utilityConversations)

        expect(await openSideChat(GENERAL, idA, confirm)).toBe('opened')
        expect(utilityConversation.conversationId).toBe('full')
        expect(await sendUtility('p1', 'more')).toEqual({ status: 'refused', reason: 'conversation-full', message: language.utility.refusalConversationFull })

        expect(await startFreshSideChat(GENERAL, idA, confirm)).toBe('opened')
        expect(confirm).not.toHaveBeenCalled()
        expect(utilityConversation.conversationId).not.toBe('full')
        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: GENERAL })
        expect(JSON.stringify(db().utilityConversations)).toBe(before)

        await sendOk('fresh')
        expect(findSideChat(GENERAL, idA)?.id).toBe(utilityConversation.conversationId)
        expect(JSON.stringify(getSavedConversation('full'))).toBe(JSON.stringify(JSON.parse(before)[0]))
    })
})

describe('E2b-T18, T19: a side chat is fixed, and New leaves it', () => {
    test('T18: assistant, mode and the lock cannot change on a side-chat draft', async () => {
        await startFreshSideChat({ k: 'group', id: 'g' }, idA, confirm)
        expect(isUtilityWorkspaceLocked()).toBe(true)
        expect(setUtilityAssistant(idB)).toBe(false)
        expect(setUtilityAssistant(null)).toBe(false)
        expect(setUtilityMode('utility')).toBe(false)
        expect(utilityConversation.assistantId).toBe(idA)
        expect(utilityConversation.mode).toBe('hybrid')
        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: { k: 'group', id: 'g' } })
    })

    test('T19: New clears the key and the next ordinary first send stores none', async () => {
        await startFreshSideChat(GENERAL, idA, confirm)
        expect(await newUtilityConversation(confirm)).toBe(true)
        expect(getUtilitySideChat()).toEqual({ kind: 'none' })
        await sendOk()
        expect(Object.hasOwn(getSavedConversation(utilityConversation.conversationId)!.record, 'sideChatOf')).toBe(false)
    })

    test('T19: deleting the open saved side chat clears the key', async () => {
        await startFreshSideChat(GENERAL, idA, confirm)
        await sendOk()
        expect(await deleteSavedConversation(utilityConversation.conversationId, async () => true)).toBe(true)
        expect(getUtilitySideChat()).toEqual({ kind: 'none' })
    })

    test('T19: a persona-less assistant is refused before any ask, over an open conversation that would ask', async () => {
        const plainAssistant = createAssistant({ presetId: 'p2' })
        const plainId = (plainAssistant as { id: string }).id
        seed(...bigOrdinary())
        await runUnsavedOrdinary()
        const open = utilityConversation.conversationId

        expect(await startFreshSideChat(GENERAL, plainId, confirm)).toBe('refused')

        expect(confirm).not.toHaveBeenCalled()
        expect(utilityConversation.conversationId).toBe(open)
        expect(getUtilitySideChat()).toEqual({ kind: 'none' })
        expect(utilityConversation.turns.length).toBeGreaterThan(0)
    })
})

describe('E2b-T27: re-entering a side chat', () => {
    test('unsaved turns of the same pair are kept with no ask, with and without a full record saved for the pair', async () => {
        db().utilityHistoryLimits = { totalBytes: 1024 * KIB }
        for (const withFull of [false, true]) {
            seed(...bigOrdinary(), ...(withFull ? [savedConv('full', 5, { key: GENERAL, assistantId: idA })] : []))
            await startFreshSideChat(GENERAL, idA, confirm)
            prompts.confirmDeleteOldest.mockResolvedValueOnce(false)
            expect(await sendUtility('p1', 'unsaved')).toMatchObject({ status: 'sent', saved: false })
            const open = utilityConversation.conversationId
            const turns = utilityConversation.turns.length
            // The start of the second round replaced the first round's unsaved turns, which asked; only the re-entry is under test.
            confirm.mockClear()

            expect(await openSideChat(GENERAL, idA, confirm)).toBe('opened')

            expect(confirm).not.toHaveBeenCalled()
            expect(utilityConversation.conversationId).toBe(open)
            expect(utilityConversation.turns).toHaveLength(turns)
        }
    })

    test('an empty same-pair draft is not kept: the full record opens with no ask', async () => {
        seed(savedConv('full', 5, { key: GENERAL, assistantId: idA }))
        await startFreshSideChat(GENERAL, idA, confirm)
        expect(utilityConversation.conversationId).not.toBe('full')

        expect(await openSideChat(GENERAL, idA, confirm)).toBe('opened')

        expect(confirm).not.toHaveBeenCalled()
        expect(utilityConversation.conversationId).toBe('full')
    })
})

describe('E2b-T28: a record deleted during the ask', () => {
    test('one ask, then a fresh draft of the same pair', async () => {
        seed(...bigOrdinary(), savedConv('s', 30, { key: GENERAL, assistantId: idA }))
        await runUnsavedOrdinary()
        confirm.mockImplementation(async () => {
            expect(await deleteSavedConversation('s', async () => true)).toBe(true)
            return true
        })

        expect(await openSideChat(GENERAL, idA, confirm)).toBe('opened')

        expect(confirm).toHaveBeenCalledTimes(1)
        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: GENERAL })
        expect(utilityConversation.assistantId).toBe(idA)
        expect(getSavedConversation(utilityConversation.conversationId)).toBeUndefined()
        expect(utilityConversation.turns).toHaveLength(0)
    })
})

describe('E2b-T29: the open state takes the key from the record every time', () => {
    test('an ordinary record clears it, a side chat sets it as a copy', async () => {
        seed(savedConv('plain', 1, { assistantId: idA }), savedConv('side', 2, { key: { k: 'character', id: 'c' }, assistantId: idA }))

        expect(await openUtilityConversation('side', confirm)).toBe('opened')
        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: { k: 'character', id: 'c' } })
        const handed = getUtilitySideChat()
        if (handed.kind === 'key' && handed.key.k === 'character') handed.key.id = 'changed'
        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: { k: 'character', id: 'c' } })
        expect(getSavedConversation('side')!.record.sideChatOf).toEqual({ k: 'character', id: 'c' })

        expect(await openUtilityConversation('plain', confirm)).toBe('opened')
        expect(getUtilitySideChat()).toEqual({ kind: 'none' })
        expect(await openUtilityConversation('side', confirm)).toBe('opened')
        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: { k: 'character', id: 'c' } })
        expect(getSavedConversation('side')!.record.sideChatOf).toEqual({ k: 'character', id: 'c' })
    })
})

describe('E2b-T33: a send being prepared', () => {
    test('startFreshSideChat refuses while a first send waits on the delete-oldest question, and works after it settles', async () => {
        db().utilityHistoryLimits = { totalBytes: 1024 * KIB }
        seed(...bigOrdinary())
        await newUtilityConversation(async () => true)
        let release: (answer: boolean) => void = () => { }
        prompts.confirmDeleteOldest.mockImplementationOnce(() => new Promise<boolean>((resolve) => { release = resolve }))
        const sending = sendUtility('p1', 'held')
        await vi.waitFor(() => expect(utilityConversation.preparing).toBe(true))

        expect(await startFreshSideChat(GENERAL, idA, confirm)).toBe('refused')
        expect(getUtilitySideChat()).toEqual({ kind: 'none' })
        expect(confirm).not.toHaveBeenCalled()

        release(false)
        expect((await sending).status).toBe('sent')
        db().utilityHistoryLimits = {}
        expect(await startFreshSideChat(GENERAL, idA, confirm)).toBe('opened')
        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: GENERAL })
    })
})

describe('E2b-T32: a send on a saved side chat never rewrites the key (compatibility guard; passes before and after)', () => {
    test.each([
        ['an extra member', { k: 'character', id: 'c', extra: 1 }],
        ['an unknown kind', { k: 'module', id: 'm', future: { deep: [1] } }],
        ['a general key with a stray id', { k: 'general', id: 'x' }],
    ])('%s is stored unchanged after two sends', async (_name, member) => {
        seed(savedConv('keyed', 5, { assistantId: idA, extra: { sideChatOf: member } }))
        expect(await openUtilityConversation('keyed', confirm)).toBe('opened')

        await sendOk('again')
        await sendOk('and again')

        const stored = getSavedConversation('keyed')!
        expect(stored.turns.length).toBeGreaterThan(2)
        expect(stored.record.sideChatOf).toEqual(member)
        expect(JSON.stringify(stored.record.sideChatOf)).toBe(JSON.stringify(member))
    })
})

describe('T9: an import never touches an existing side chat', () => {
    test('a general side chat of the built-in, made by a real first send, stays byte-equal and findable beside the import', async () => {
        db().irisEnabled = true
        expect(reconcileBuiltinIris('toggle').kind).toBe('seeded')
        // The seeded preset names the Iris model, which the test db does not know; the built-in record itself is the real seed.
        const seededPreset = (db().taskPresets as Array<{ id: string, model: string }>).find((preset) => preset.id === BUILTIN_IRIS_PRESET_ID)!
        seededPreset.model = 'gpt4o'
        expect(await startFreshSideChat(GENERAL, BUILTIN_IRIS_ID, confirm)).toBe('opened')
        const sent = await sendUtility(BUILTIN_IRIS_PRESET_ID, 'hello')
        expect(sent).toMatchObject({ status: 'sent' })
        const sideId = utilityConversation.conversationId
        const before = JSON.stringify(getSavedConversation(sideId))
        expect(findSideChat(GENERAL, BUILTIN_IRIS_ID)?.id).toBe(sideId)

        forage.values.set('current_dialogue', [{ speaker: 'You', text: 'earlier' }, { speaker: 'Iris', text: 'answer' }])
        setIrisImportSwitchForTests(true)
        const outcome = await irisImportAtBoot()

        expect(outcome).toMatchObject({ kind: 'done', imported: 1 })
        const imports = readableConversations().filter((item) => Object.hasOwn(item.record, 'importedFrom'))
        expect(imports).toHaveLength(1)
        expect(Object.hasOwn(imports[0].record, 'sideChatOf')).toBe(false)
        expect(JSON.stringify(getSavedConversation(sideId))).toBe(before)
        expect(findSideChat(GENERAL, BUILTIN_IRIS_ID)?.id).toBe(sideId)
    })
})
