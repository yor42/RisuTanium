// @vitest-environment jsdom

/**
 * Entries over a side chat (#2642 E2b, I11): the Utility, Hybrid, Quick Chat and Home entries leave a side chat through New
 * with the usual ask, show-only entries keep it, and the workspace stays fixed. REAL: the entries, the engine, the writer, the
 * assistant store and the workspace picker. MOCKED: the model request, the desktop-transport probe, the confirm dialog and
 * `DBState`. Records come from the real `newConversationRecord` producer with the member under test added.
 */
import { get } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Database } from 'src/ts/storage/database.svelte'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    confirm: vi.fn(async (_message: string) => true),
}))

vi.mock(import('src/ts/stores.svelte'), () => {
    const state = $state({ db: {} as unknown as Database })
    return { DBState: state, selIdState: { selId: -1 } } as unknown as typeof import('src/ts/stores.svelte')
})
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()),
    isDesktopTransport: () => true,
}))
vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/alert', () => ({ alertConfirm: h.confirm }))
vi.mock('src/ts/model/modellist', async () => {
    const types = await import('src/ts/model/types')
    return { LLMFormat: types.LLMFormat, getModelInfo: (id: string) => ({ id, format: types.LLMFormat.OpenAICompatible }), isResolvedModelId: () => true }
})

import { resetPageStorageModeForTests, setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { sideChatAssistant } from 'src/ts/process/utility/assistants/assistantModel'
import { createAssistant, setDefaultAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import type { Conversation, SideChatKey, Turn } from 'src/ts/process/utility/conversations/conversationModel'
import { findSideChat, getSavedConversation, newConversationRecord, resetConversationWriter } from 'src/ts/process/utility/conversations/conversationStore'
import {
    getUtilitySideChat, isUtilityWorkspaceLocked, newUtilityConversation, openSideChat, openUtilityConversation, sendUtility, setUtilityWorkspace,
    setUtilityPrompts, startFreshSideChat, utilityConversation, utilitySelection,
} from 'src/ts/process/utility/utilityConversation.svelte'
import { DBState } from 'src/ts/stores.svelte'
import { clearAppDataReading, readingChaId } from 'src/ts/process/utility/appDataReading.svelte'
import { enterQuickChatConversation, openHybridEntry, openUtilityEntry, openUtilityHistory, openUtilityScreen, startHomeConversation } from '../hybridEntry'
import { pickUtilityWorkspace } from '../workspacePick'
import { utilityOpen } from '../utilityGate'

type Db = Record<string, unknown> & { utilityConversations?: Conversation[], taskPresets: unknown[] }
const db = () => DBState.db as unknown as Db
const KIB = 1024
const GENERAL: SideChatKey = { k: 'general' }

let idA: string
let idD: string

beforeEach(async () => {
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    resetPageStorageModeForTests()
    resetConversationWriter()
    DBState.db = {
        customAPIFormat: 0,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'Voice.' }],
        utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [] }],
    } as never
    setPageStorageMode({ kind: 'store2' })
    utilityConversation.mode = 'utility'
    utilityConversation.preparing = false
    await newUtilityConversation(async () => true)
    utilitySelection.presetId = 'p1'
    utilityOpen.set(false)
    idA = (createAssistant({ presetId: 'p1' }) as { id: string }).id
    idD = (createAssistant({ presetId: 'p1' }) as { id: string }).id
    expect(setDefaultAssistant(idD).ok).toBe(true)
})

afterEach(() => {
    utilityConversation.mode = 'utility'
    utilityConversation.preparing = false
    utilityOpen.set(false)
    clearAppDataReading()
    resetPageStorageModeForTests()
})

function savedRecord(id: string, member: { value: unknown } | null, assistantId: string | null = idA): Conversation {
    const record = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: id, at: 1, assistantId })
    const turns: Turn[] = [{ id: `${id}-1`, role: 'user', content: 'q', at: 1 }, { id: `${id}-2`, role: 'assistant', content: 'a', at: 2, state: 'done' }]
    return { id, record: member === null ? record : { ...record, sideChatOf: member.value }, turns }
}

async function openSaved(id: string, member: { value: unknown } | null): Promise<string> {
    db().utilityConversations = [savedRecord(id, member)]
    expect(await openUtilityConversation(id, async () => true)).toBe('opened')
    return id
}

/** A side chat with unsaved turns: the total prompt is forced and declined, then the limit is lifted. */
async function unsavedSideChat(): Promise<void> {
    const big = (id: string): Conversation => ({ ...savedRecord(id, null, null), turns: [{ id: `${id}-t`, role: 'user', content: 'x'.repeat(600 * KIB), at: 1 }] })
    db().utilityConversations = [big('big0'), big('big1')]
    db().utilityHistoryLimits = { totalBytes: 1024 * KIB }
    expect(await startFreshSideChat(GENERAL, idA, async () => true)).toBe('opened')
    setUtilityPrompts({ confirmDeleteOldest: async () => false, confirmCap: async () => false })
    expect(await sendUtility('p1', 'unsaved')).toMatchObject({ status: 'sent', saved: false })
    setUtilityPrompts(null)
    db().utilityHistoryLimits = {}
}

describe('E2b-T22: the Utility and Hybrid entries leave a side-chat draft', () => {
    test('the Utility entry makes a Utility conversation with no ask and opens the screen', async () => {
        await startFreshSideChat(GENERAL, idA, async () => true)

        expect(await openUtilityEntry('utility')).toBe(true)

        expect(utilityConversation.mode).toBe('utility')
        expect(getUtilitySideChat()).toEqual({ kind: 'none' })
        expect(get(utilityOpen)).toBe(true)
        expect(h.confirm).not.toHaveBeenCalled()
    })

    test('the Hybrid entry leaves the draft with no ask and keeps the reading character it was made from', async () => {
        await startFreshSideChat(GENERAL, idA, async () => true)
        const before = utilityConversation.conversationId

        expect(await openHybridEntry({ readingChaId: 'cha-x' })).toBe(true)

        expect(utilityConversation.conversationId).not.toBe(before)
        expect(getUtilitySideChat()).toEqual({ kind: 'none' })
        expect(readingChaId()).toBe('cha-x')
        expect(h.confirm).not.toHaveBeenCalled()
    })
})

describe('E2b-T21 and E2b-T7 (Quick Chat half): Quick Chat leaves a side chat and binds the default', () => {
    test('side-chat assistant A, default D: a fresh conversation bound to D whose first send stores no key', async () => {
        await startFreshSideChat(GENERAL, idA, async () => true)
        const before = utilityConversation.conversationId
        Reflect.set(db(), 'sideChatAssistantId', idA)

        expect(await enterQuickChatConversation()).toBe(true)

        expect(h.confirm).not.toHaveBeenCalled()
        expect(utilityConversation.conversationId).not.toBe(before)
        expect(getUtilitySideChat()).toEqual({ kind: 'none' })
        expect(utilityConversation.assistantId).toBe(idD)
        expect((await sendUtility('p1', 'hello')).status).toBe('sent')
        const record = getSavedConversation(utilityConversation.conversationId)!.record
        expect(Object.hasOwn(record, 'sideChatOf')).toBe(false)
        expect(record.assistantId).toBe(idD)
        expect(findSideChat(GENERAL, idA)).toBeUndefined()
    })

    test('the default is the side-chat assistant itself: the key is still not stored', async () => {
        await startFreshSideChat(GENERAL, idD, async () => true)

        expect(await enterQuickChatConversation()).toBe(true)

        expect(utilityConversation.assistantId).toBe(idD)
        expect((await sendUtility('p1', 'hello')).status).toBe('sent')
        expect(Object.hasOwn(getSavedConversation(utilityConversation.conversationId)!.record, 'sideChatOf')).toBe(false)
        expect(findSideChat(GENERAL, idD)).toBeUndefined()
    })

    test('a side-chat pointer to another assistant never replaces the default in Quick Chat', async () => {
        Reflect.set(db(), 'sideChatAssistantId', idA)

        expect(sideChatAssistant()?.id).toBe(idA)

        expect(await enterQuickChatConversation()).toBe(true)

        expect(utilityConversation.assistantId).toBe(idD)
        expect(utilityConversation.assistantId).not.toBe(sideChatAssistant()?.id)
    })
})

describe('E2b-T19: a Home start leaves a side-chat draft', () => {
    test('the next first send stores no key', async () => {
        await startFreshSideChat(GENERAL, idA, async () => true)

        expect(await startHomeConversation('hybrid', { assistantId: idD })).toBe(true)

        expect(getUtilitySideChat()).toEqual({ kind: 'none' })
        expect(utilityConversation.assistantId).toBe(idD)
        expect((await sendUtility('p1', 'hello')).status).toBe('sent')
        expect(Object.hasOwn(getSavedConversation(utilityConversation.conversationId)!.record, 'sideChatOf')).toBe(false)
    })
})

describe('E2b-T23: no workspace on a side chat', () => {
    test('setUtilityWorkspace and pickUtilityWorkspace are refused, and the first send stores no workspace', async () => {
        await startFreshSideChat(GENERAL, idA, async () => true)

        expect(setUtilityWorkspace('w1')).toBe(false)
        expect(pickUtilityWorkspace('w1')).toBe('refused')

        expect(utilityConversation.workspaceId).toBeNull()
        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: GENERAL })
        expect((await sendUtility('p1', 'hello')).status).toBe('sent')
        expect(getSavedConversation(utilityConversation.conversationId)!.record.workspaceId).toBeNull()
    })
})

describe('E2b-T24: unsaved turns of a side chat are asked about', () => {
    test('declined changes nothing; accepted starts a fresh conversation', async () => {
        await unsavedSideChat()
        const open = utilityConversation.conversationId
        const turns = utilityConversation.turns.length

        h.confirm.mockResolvedValueOnce(false)
        expect(await enterQuickChatConversation()).toBe(false)
        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(utilityConversation.conversationId).toBe(open)
        expect(utilityConversation.turns).toHaveLength(turns)
        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: GENERAL })

        h.confirm.mockResolvedValueOnce(true)
        expect(await enterQuickChatConversation()).toBe(true)
        expect(h.confirm).toHaveBeenCalledTimes(2)
        expect(utilityConversation.conversationId).not.toBe(open)
        expect(getUtilitySideChat()).toEqual({ kind: 'none' })
    })
})

describe('E2b-T25 and E2b-T38: a saved side chat, readable or not, is left by the entries (MC-15371)', () => {
    test.each([
        ['a readable key', { value: { k: 'general' } }],
        ['a key this build cannot read', { value: { k: 'module', id: 'm' } }],
    ])('%s: the Hybrid and Quick Chat entries leave it with no ask and the record is untouched', async (_name, member) => {
        const id = await openSaved('side', member)
        const before = JSON.stringify(getSavedConversation(id))
        expect(isUtilityWorkspaceLocked()).toBe(true)

        expect(await openHybridEntry()).toBe(true)
        expect(utilityConversation.conversationId).not.toBe(id)
        expect(getUtilitySideChat()).toEqual({ kind: 'none' })

        expect(await openUtilityConversation(id, async () => true)).toBe('opened')
        expect(await enterQuickChatConversation()).toBe(true)
        expect(utilityConversation.conversationId).not.toBe(id)
        expect(getUtilitySideChat()).toEqual({ kind: 'none' })

        expect(h.confirm).not.toHaveBeenCalled()
        expect(JSON.stringify(getSavedConversation(id))).toBe(before)
    })

    test('the readable one is reopened by openSideChat with the same id', async () => {
        const id = await openSaved('side', { value: { k: 'general' } })
        expect(await openHybridEntry()).toBe(true)

        expect(await openSideChat(GENERAL, idA, async () => true)).toBe('opened')

        expect(utilityConversation.conversationId).toBe(id)
    })
})

describe('E2b-T26: show-only entries keep a side chat', () => {
    test('the screen and the history open over a draft and change nothing', async () => {
        await startFreshSideChat({ k: 'group', id: 'g' }, idA, async () => true)
        const open = utilityConversation.conversationId

        openUtilityScreen()
        openUtilityHistory()

        expect(get(utilityOpen)).toBe(true)
        expect(utilityConversation.conversationId).toBe(open)
        expect(utilityConversation.assistantId).toBe(idA)
        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: { k: 'group', id: 'g' } })
    })
})
