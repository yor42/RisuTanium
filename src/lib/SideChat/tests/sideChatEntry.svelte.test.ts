// @vitest-environment jsdom

/**
 * The side-chat entries (#2647 stage A): the chat button, the Home button and History open a side chat over the open chat
 * and show the layer, and an entry over the side chat that is already open only shows it. REAL: the entries, the engine, the
 * writer, the assistant store, the app-data client and the layer state. MOCKED: the model request, the confirm and notice
 * dialogs and `DBState`. The app-data target of a send is observed through `app_read_chat` from inside the model request.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
    confirm: vi.fn(),
    notice: vi.fn(),
}))

vi.mock('src/ts/process/request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('src/ts/model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('src/ts/model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: h.limit,
}))
vi.mock('src/ts/tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))
vi.mock('src/ts/alert', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/alert')>()), alertConfirm: h.confirm, alertNormal: h.notice }))
vi.mock('src/ts/storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('src/ts/storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({ vaultKnownPlaintexts: () => [] }))

import { language } from 'src/lang'
import { LLMFormat } from 'src/ts/model/types'
import { setPageStorageMode } from 'src/ts/storage/pageStorageMode'
import { DBState, selIdState } from 'src/ts/stores.svelte'
import { AppDataClient } from 'src/ts/process/mcp/appdata/appDataClient'
import { REFUSAL } from 'src/ts/process/mcp/appdata/appDataRun'
import { makeCharacter, makeChat } from 'src/ts/process/mcp/appdata/tests/fixtures'
import { resetServerChatGrantsForTests } from 'src/ts/process/mcp/serverChatGrants.svelte'
import type { ToolLoopState } from 'src/ts/process/request/toolLoop'
import { createAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import { setSideChatAssistant } from 'src/ts/process/utility/assistants/assistantStore'
import type { Conversation, SideChatKey, Turn } from 'src/ts/process/utility/conversations/conversationModel'
import { newConversationRecord, resetConversationWriter, setConversationHooks } from 'src/ts/process/utility/conversations/conversationStore'
import { clearAppDataReading } from 'src/ts/process/utility/appDataReading.svelte'
import { setCompactLayerShown } from 'src/ts/quickChat/compactLayer'
import {
    getUtilitySideChat, isUtilityConversationSaved, newUtilityConversation, openUtilityConversation, sendUtility, setSideChatTargetCleared,
    setUtilityPrompts, startFreshSideChat, utilityConversation, utilitySelection,
} from 'src/ts/process/utility/utilityConversation.svelte'
import {
    openChatSideChat, openGeneralSideChat, openSideChatEntry, openSideChatRecord, sideChatKeyOfEntry,
} from '../sideChatEntry'
import { hideSideChatLayer, sideChatLayer } from '../sideChatLayerState.svelte'

type Arg = { toolLoop?: ToolLoopState }
type Db = Record<string, unknown> & { characters: Array<Record<string, unknown>>, utilityAssistants: Array<Record<string, unknown>>, utilityConversations?: Conversation[], taskPresets: Array<Record<string, unknown>> }
const db = () => DBState.db as unknown as Db
const client = new AppDataClient()
const select = (at: number) => { (selIdState as { selId: number }).selId = at }
const textOf = (parts: ReadonlyArray<{ type: string, text?: string }>) => parts.map((part) => part.text ?? '').join('\n')
const prompts = { confirmDeleteOldest: vi.fn(async () => true), confirmCap: vi.fn(async () => false) }
const KIB = 1024

let alice: ReturnType<typeof makeCharacter>
let bob: ReturnType<typeof makeCharacter>
let idA: string
let idC: string
let keyX: SideChatKey

beforeEach(async () => {
    utilityConversation.mode = 'utility'
    utilityConversation.runId = null
    utilityConversation.preparing = false
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
    h.limit.mockReset()
    h.limit.mockReturnValue(undefined)
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    h.notice.mockReset()
    resetServerChatGrantsForTests()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: vi.fn(), fetchLogRedactor: () => (_field, text) => text })
    alice = makeCharacter({ name: 'Alice', chats: [makeChat(['ALICE-MSG'])] })
    bob = makeCharacter({ name: 'Bob', chats: [makeChat(['BOB-MSG'])] })
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        maxContext: 200_000,
        taskPresets: [
            { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'VOICE' },
            { id: 'bare', name: 'Bare', instructions: 'Fix it.', model: 'gpt4o' },
        ],
        characters: [alice, bob, { chaId: 'grp1', type: 'group', name: 'Duo' }],
        botPresets: [],
        modules: [],
        enabledModules: [],
        connections: [],
    }
    select(0)
    keyX = { k: 'character', id: alice.chaId }
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    utilitySelection.presetId = 'p1'
    await newUtilityConversation(async () => true)
    idA = (createAssistant({ presetId: 'p1' }) as { id: string }).id
    idC = (createAssistant({ presetId: 'p1' }) as { id: string }).id
    for (const id of [idA, idC]) {
        db().utilityAssistants.find((record) => record.id === id)!.readsAppData = true
    }
    expect(setSideChatAssistant(idA).ok).toBe(true)
    hideSideChatLayer()
})

afterEach(() => {
    utilityConversation.mode = 'utility'
    utilityConversation.preparing = false
    setCompactLayerShown(false)
    hideSideChatLayer()
    setConversationHooks(null)
    resetConversationWriter()
    select(-1)
    clearAppDataReading()
    setUtilityPrompts(null)
})

/** What `app_read_chat` answers from inside the next send's model request. */
async function readChatDuringSend(): Promise<string> {
    let chat = ''
    h.request.mockImplementation(async (arg: Arg) => {
        if (arg.toolLoop) {
            chat = textOf(await client.callTool('app_read_chat', {}, { toolLoop: arg.toolLoop }))
        }
        return { type: 'success', result: 'reply' }
    })
    expect((await sendUtility('p1', 'hello')).status).toBe('sent')
    return chat
}

function pairRecord(id: string, key: SideChatKey, assistantId: string, extra: Record<string, unknown> = {}): Conversation {
    const turns: Turn[] = [{ id: `${id}-1`, role: 'user', content: 'q', at: 1 }, { id: `${id}-2`, role: 'assistant', content: 'a', at: 2, state: 'done' }]
    const record = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: id, at: 1, assistantId, sideChatOf: key })
    return { id, record: { ...record, ...extra }, turns }
}

async function openSaved(list: Conversation[], id: string): Promise<void> {
    db().utilityConversations = list
    expect(await openUtilityConversation(id, async () => true)).toBe('opened')
}

/** An open conversation with unsaved turns: the total prompt is forced and declined, then the limit is lifted. */
async function unsavedTurns(open: () => Promise<unknown>): Promise<void> {
    const big = (id: string): Conversation => ({
        id,
        record: newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: id, at: 1, assistantId: null }),
        turns: [{ id: `${id}-t`, role: 'user', content: 'x'.repeat(600 * KIB), at: 1 }],
    })
    db().utilityConversations = [big('big0'), big('big1')]
    db().utilityHistoryLimits = { totalBytes: 1024 * KIB }
    await open()
    setUtilityPrompts({ confirmDeleteOldest: async () => false, confirmCap: async () => false })
    expect(await sendUtility('p1', 'unsaved')).toMatchObject({ status: 'sent', saved: false })
    setUtilityPrompts(prompts)
    db().utilityHistoryLimits = {}
}

describe('T1: the key of an entry', () => {
    test('a character slot, a group slot and no slot', () => {
        expect(sideChatKeyOfEntry({ chaId: 'c1', type: 'character' })).toEqual({ k: 'character', id: 'c1' })
        expect(sideChatKeyOfEntry({ chaId: 'c1' })).toEqual({ k: 'character', id: 'c1' })
        expect(sideChatKeyOfEntry({ chaId: 'g1', type: 'group' })).toEqual({ k: 'group', id: 'g1' })
        expect(sideChatKeyOfEntry(undefined)).toBeNull()
        expect(sideChatKeyOfEntry(null)).toBeNull()
        expect(sideChatKeyOfEntry({ type: 'group' })).toBeNull()
        expect(sideChatKeyOfEntry({ chaId: '' })).toBeNull()
    })
})

describe('T2: the compact layer refuses the entry', () => {
    test('nothing opens, nothing is asked and the open conversation stays', async () => {
        const before = utilityConversation.conversationId
        setCompactLayerShown(true)

        expect(await openChatSideChat()).toBe('refused')

        expect(sideChatLayer.shown).toBe(false)
        expect(utilityConversation.conversationId).toBe(before)
        expect(getUtilitySideChat()).toEqual({ kind: 'none' })
        expect(h.confirm).not.toHaveBeenCalled()
        expect(h.notice).not.toHaveBeenCalled()
    })
})

describe('T3: no assistant can start a side chat', () => {
    test('no readable side-chat assistant: the notice shows and nothing changes', async () => {
        delete (DBState.db as unknown as Record<string, unknown>).sideChatAssistantId
        const before = utilityConversation.conversationId

        expect(await openChatSideChat()).toBe('refused')

        expect(h.notice).toHaveBeenCalledWith(language.utility.sideChatNoAssistant)
        expect(sideChatLayer.shown).toBe(false)
        expect(utilityConversation.conversationId).toBe(before)
    })

    test('a persona-less pointer with no open side chat: refused and the notice shows', async () => {
        const bare = (createAssistant({ presetId: 'bare' }) as { id: string }).id
        expect(setSideChatAssistant(bare).ok).toBe(true)

        expect(await openChatSideChat()).toBe('refused')

        expect(h.notice).toHaveBeenCalledWith(language.utility.sideChatNoAssistant)
        expect(sideChatLayer.shown).toBe(false)
        expect(getUtilitySideChat()).toEqual({ kind: 'none' })
    })

    test('F10: a refusal while a send is preparing shows no notice', async () => {
        utilityConversation.preparing = true

        expect(await openChatSideChat()).toBe('refused')

        expect(h.notice).not.toHaveBeenCalled()
        expect(sideChatLayer.shown).toBe(false)
    })
})

describe('T4: the chat entry', () => {
    test('opens the character\'s side chat with the pointer assistant, shows the layer and keeps the selection', async () => {
        select(0)

        expect(await openChatSideChat()).toBe('opened')

        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: keyX })
        expect(utilityConversation.assistantId).toBe(idA)
        expect(sideChatLayer.shown).toBe(true)
        expect(selIdState.selId).toBe(0)
    })

    test('a group slot opens the group key', async () => {
        select(2)

        expect(await openChatSideChat()).toBe('opened')

        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: { k: 'group', id: 'grp1' } })
    })

    test('a second entry after the first send keeps the conversation', async () => {
        await openChatSideChat()
        expect((await sendUtility('p1', 'hi')).status).toBe('sent')
        const id = utilityConversation.conversationId
        hideSideChatLayer()

        expect(await openChatSideChat()).toBe('opened')

        expect(utilityConversation.conversationId).toBe(id)
        expect(sideChatLayer.shown).toBe(true)
    })

    test('no open chat slot opens nothing', async () => {
        select(-1)

        expect(await openChatSideChat()).toBe('refused')

        expect(sideChatLayer.shown).toBe(false)
    })
})

describe('T5: the discard ask', () => {
    test('over an ordinary unsaved conversation with turns: declined changes nothing, accepted opens', async () => {
        await unsavedTurns(async () => undefined)
        const id = utilityConversation.conversationId
        expect(isUtilityConversationSaved()).toBe(false)
        h.confirm.mockResolvedValue(false)

        expect(await openChatSideChat()).toBe('declined')

        expect(utilityConversation.conversationId).toBe(id)
        expect(sideChatLayer.shown).toBe(false)
        expect(h.confirm).toHaveBeenCalledWith(language.utility.history.leaveConfirm)

        h.confirm.mockResolvedValue(true)
        expect(await openChatSideChat()).toBe('opened')

        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: keyX })
        expect(sideChatLayer.shown).toBe(true)
    })
})

describe('T6: the general entry and the History entry', () => {
    test('the Home entry opens the general side chat', async () => {
        expect(await openGeneralSideChat()).toBe('opened')

        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: { k: 'general' } })
        expect(sideChatLayer.shown).toBe(true)
    })

    test('History shows the layer only when the record opened', async () => {
        db().utilityConversations = [pairRecord('rec', { k: 'general' }, idA)]

        expect(await openSideChatRecord('missing')).toBe('unavailable')
        expect(sideChatLayer.shown).toBe(false)

        h.confirm.mockResolvedValue(true)
        expect(await openSideChatRecord('rec')).toBe('opened')
        expect(utilityConversation.conversationId).toBe('rec')
        expect(sideChatLayer.shown).toBe(true)
    })

    test('a declined leave ask does not show the layer', async () => {
        await unsavedTurns(async () => undefined)
        db().utilityConversations = [pairRecord('rec', { k: 'general' }, idA)]
        h.confirm.mockResolvedValue(false)

        expect(await openSideChatRecord('rec')).toBe('declined')

        expect(sideChatLayer.shown).toBe(false)
    })
})

describe('T37: an entry over the side chat that is already open only shows the layer', () => {
    test('(a) an empty draft keeps its id and its clear, and the next send has no target', async () => {
        select(1)
        expect(await openSideChatEntry(keyX)).toBe('opened')
        const id = utilityConversation.conversationId
        expect(setSideChatTargetCleared(true)).toBe(true)
        hideSideChatLayer()

        expect(await openSideChatEntry(keyX)).toBe('opened')

        expect(sideChatLayer.shown).toBe(true)
        expect(utilityConversation.conversationId).toBe(id)
        expect(utilityConversation.sideChatTargetCleared).toBe(true)
        expect(await readChatDuringSend()).toBe(REFUSAL)
    })

    test('(b) a saved pair and an unsaved pair with turns keep the clear', async () => {
        await openSaved([pairRecord('rec', keyX, idA)], 'rec')
        expect(setSideChatTargetCleared(true)).toBe(true)
        hideSideChatLayer()

        expect(await openSideChatEntry(keyX)).toBe('opened')

        expect(utilityConversation.conversationId).toBe('rec')
        expect(utilityConversation.sideChatTargetCleared).toBe(true)

        await newUtilityConversation(async () => true)
        await unsavedTurns(() => startFreshSideChat(keyX, idA, async () => true))
        const id = utilityConversation.conversationId
        expect(isUtilityConversationSaved()).toBe(false)
        expect(setSideChatTargetCleared(true)).toBe(true)
        hideSideChatLayer()

        expect(await openSideChatEntry(keyX)).toBe('opened')

        expect(utilityConversation.conversationId).toBe(id)
        expect(utilityConversation.sideChatTargetCleared).toBe(true)
    })

    test('(c) after "Start a fresh side chat" on a full record, a re-tap returns to the fresh draft', async () => {
        await openSaved([pairRecord('full', keyX, idA)], 'full')
        expect(await startFreshSideChat(keyX, idA, async () => true)).toBe('opened')
        const draft = utilityConversation.conversationId
        expect(draft).not.toBe('full')
        hideSideChatLayer()

        expect(await openSideChatEntry(keyX)).toBe('opened')

        expect(utilityConversation.conversationId).toBe(draft)
        expect(isUtilityConversationSaved()).toBe(false)
    })

    test('(d) a side chat of another assistant opened from History gives way to the pointer assistant\'s, clear gone', async () => {
        await openSaved([pairRecord('withC', keyX, idC)], 'withC')
        utilityConversation.sideChatTargetCleared = true

        expect(await openSideChatEntry(keyX)).toBe('opened')

        expect(utilityConversation.assistantId).toBe(idA)
        expect(utilityConversation.conversationId).not.toBe('withC')
        expect(utilityConversation.sideChatTargetCleared).toBe(false)
        expect(sideChatLayer.shown).toBe(true)
    })

    test('(e) another key is another side chat: general to character, character to general', async () => {
        expect(await openGeneralSideChat()).toBe('opened')
        expect(await openChatSideChat()).toBe('opened')
        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: keyX })

        expect(await openGeneralSideChat()).toBe('opened')
        expect(getUtilitySideChat()).toEqual({ kind: 'key', key: { k: 'general' } })
    })

    test('(f)(i) with a send preparing and the layer hidden, an empty draft only shows the layer', async () => {
        expect(await openSideChatEntry(keyX)).toBe('opened')
        const id = utilityConversation.conversationId
        expect(setSideChatTargetCleared(true)).toBe(true)
        hideSideChatLayer()
        utilityConversation.preparing = true

        expect(await openChatSideChat()).toBe('opened')

        expect(sideChatLayer.shown).toBe(true)
        expect(utilityConversation.conversationId).toBe(id)
        expect(utilityConversation.sideChatTargetCleared).toBe(true)
        expect(h.notice).not.toHaveBeenCalled()
    })

    test('(f)(ii) with a send preparing, the fresh draft after a full record stays the open one', async () => {
        await openSaved([pairRecord('full', keyX, idA)], 'full')
        expect(await startFreshSideChat(keyX, idA, async () => true)).toBe('opened')
        const draft = utilityConversation.conversationId
        expect(setSideChatTargetCleared(true)).toBe(true)
        hideSideChatLayer()
        utilityConversation.preparing = true

        expect(await openChatSideChat()).toBe('opened')

        expect(sideChatLayer.shown).toBe(true)
        expect(utilityConversation.conversationId).toBe(draft)
        expect(utilityConversation.conversationId).not.toBe('full')
        expect(utilityConversation.sideChatTargetCleared).toBe(true)
        expect(h.notice).not.toHaveBeenCalled()
    })

    test('(g) an earlier writable record and a read-only record of the pair stay open on a re-tap', async () => {
        await openSaved([pairRecord('earlier', keyX, idA), pairRecord('newer', keyX, idA)], 'earlier')
        expect(setSideChatTargetCleared(true)).toBe(true)
        hideSideChatLayer()

        expect(await openChatSideChat()).toBe('opened')

        expect(utilityConversation.conversationId).toBe('earlier')
        expect(utilityConversation.sideChatTargetCleared).toBe(true)

        await openSaved([pairRecord('ro', keyX, idA, { req: ['future'] })], 'ro')
        expect(utilityConversation.readOnly).not.toBeNull()
        hideSideChatLayer()

        expect(await openChatSideChat()).toBe('opened')

        expect(utilityConversation.conversationId).toBe('ro')
        expect(sideChatLayer.shown).toBe(true)
    })
})
