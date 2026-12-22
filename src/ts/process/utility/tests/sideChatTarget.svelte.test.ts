// @vitest-environment jsdom

/**
 * The app-data target of a send comes from the record, never from the selection or the reading binding (#2642 E2b). Runs the
 * real engine, assistant store, app-data client and run registry; the model request and the confirm dialog are the doubles.
 * The target is observed through `app_read_chat` from inside the model request, as `hybridAppDataRun.svelte.test.ts` does.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
    confirm: vi.fn(),
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: h.limit,
}))
vi.mock('../../../tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))
vi.mock('../../../alert', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../alert')>()), alertConfirm: h.confirm }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({ vaultKnownPlaintexts: () => [] }))

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState, selIdState } from '../../../stores.svelte'
import { AppDataClient } from '../../mcp/appdata/appDataClient'
import { REFUSAL } from '../../mcp/appdata/appDataRun'
import { makeCharacter, makeChat } from '../../mcp/appdata/tests/fixtures'
import { resetServerChatGrantsForTests } from '../../mcp/serverChatGrants.svelte'
import type { ToolLoopState } from '../../request/toolLoop'
import { createAssistant } from '../assistants/assistantStore'
import { newConversationRecord, resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import type { Conversation, SideChatKey, Turn } from '../conversations/conversationModel'
import { bindAppDataReading, clearAppDataReading } from '../appDataReading.svelte'
import { newUtilityConversation, openUtilityConversation, sendUtility, setUtilityPrompts, startFreshSideChat, utilityConversation, utilitySelection } from '../utilityConversation.svelte'

type Arg = { toolLoop?: ToolLoopState }
type Db = Record<string, unknown> & { characters: Array<{ chaId: string, trashTime?: number }>, utilityAssistants: Array<Record<string, unknown>>, utilityConversations?: Conversation[] }
const db = () => DBState.db as unknown as Db
const saveNow = vi.fn()
const client = new AppDataClient()
const select = (at: number) => { (selIdState as { selId: number }).selId = at }
const textOf = (parts: ReadonlyArray<{ type: string, text?: string }>) => parts.map((part) => part.text ?? '').join('\n')
const prompts = { confirmDeleteOldest: vi.fn(async () => true), confirmCap: vi.fn(async () => false) }

let alice: ReturnType<typeof makeCharacter>
let bob: ReturnType<typeof makeCharacter>
let assistantId: string

beforeEach(async () => {
    utilityConversation.mode = 'utility'
    utilityConversation.runId = null
    utilityConversation.preparing = false
    h.request.mockReset()
    h.limit.mockReset()
    h.limit.mockReturnValue(undefined)
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    saveNow.mockReset()
    resetServerChatGrantsForTests()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: saveNow, fetchLogRedactor: () => (_field, text) => text })
    alice = makeCharacter({ name: 'Alice', chats: [makeChat(['ALICE-MSG'])] })
    bob = makeCharacter({ name: 'Bob', chats: [makeChat(['BOB-MSG'])] })
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        maxContext: 200_000,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'VOICE' }],
        characters: [alice, bob],
        botPresets: [],
        modules: [],
        enabledModules: [],
        connections: [],
    }
    select(0)
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    utilitySelection.presetId = 'p1'
    await newUtilityConversation(async () => true)
    const made = createAssistant({ presetId: 'p1' })
    assistantId = (made as { id: string }).id
    db().utilityAssistants.find((record) => record.id === assistantId)!.readsAppData = true
})

afterEach(() => {
    utilityConversation.mode = 'utility'
    setConversationHooks(null)
    resetConversationWriter()
    select(-1)
    clearAppDataReading()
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

function savedRecord(extra: Record<string, unknown>): Conversation {
    const turns: Turn[] = [{ id: 't1', role: 'user', content: 'q', at: 1 }, { id: 't2', role: 'assistant', content: 'a', at: 2, state: 'done' }]
    const record = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: 'q', at: 1, assistantId })
    return { id: 'rec', record: { ...record, ...extra }, turns }
}

async function openSaved(extra: Record<string, unknown>): Promise<void> {
    db().utilityConversations = [savedRecord(extra)]
    expect(await openUtilityConversation('rec', async () => true)).toBe('opened')
}

describe('E2b-T9: a character side chat is read as its own character', () => {
    test('with another character selected, the chat read is the keyed character\'s', async () => {
        select(1)
        const key: SideChatKey = { k: 'character', id: alice.chaId }
        expect(await startFreshSideChat(key, assistantId, async () => true)).toBe('opened')

        const chat = await readChatDuringSend()

        expect(chat).toContain('ALICE-MSG')
        expect(chat).not.toContain('BOB-MSG')
    })

    test('a trashed keyed character gives no target', async () => {
        db().characters[0].trashTime = 5
        select(1)
        await startFreshSideChat({ k: 'character', id: alice.chaId }, assistantId, async () => true)

        expect(await readChatDuringSend()).toBe(REFUSAL)
    })
})

describe('E2b-T10: general and group side chats have no target', () => {
    test('a general draft ignores the reading binding', async () => {
        select(-1)
        bindAppDataReading(alice.chaId)
        await startFreshSideChat({ k: 'general' }, assistantId, async () => true)

        expect(await readChatDuringSend()).toBe(REFUSAL)
    })

    test('a group draft ignores the selected character', async () => {
        select(0)
        await startFreshSideChat({ k: 'group', id: 'g1' }, assistantId, async () => true)

        expect(await readChatDuringSend()).toBe(REFUSAL)
    })
})

describe('E2b-T17, T36, T37: a saved record names its own target', () => {
    test('T17: a saved character side chat opened while another character is selected reads its own character', async () => {
        select(0)
        await openSaved({ sideChatOf: { k: 'character', id: bob.chaId } })

        const chat = await readChatDuringSend()

        expect(chat).toContain('BOB-MSG')
        expect(chat).not.toContain('ALICE-MSG')
    })

    test('T36: a key this build cannot read gives no target', async () => {
        select(0)
        await openSaved({ sideChatOf: { k: 'module', id: 'm' } })

        expect(await readChatDuringSend()).toBe(REFUSAL)
    })

    test('T37: an Iris-history record (importedFrom) gives no target', async () => {
        select(0)
        await openSaved({ importedFrom: 'current_dialogue' })

        expect(await readChatDuringSend()).toBe(REFUSAL)
    })

    test('T10: an import of a character bucket reads that character while another is selected', async () => {
        select(1)
        await openSaved({ importedFrom: `dialogue:${alice.chaId}` })

        const chat = await readChatDuringSend()

        expect(chat).toContain('ALICE-MSG')
        expect(chat).not.toContain('BOB-MSG')
    })

    test('T10: an import of a trashed character, a group bucket or an unreadable marker gives no target', async () => {
        db().characters[0].trashTime = 5
        select(1)
        await openSaved({ importedFrom: `dialogue:${alice.chaId}` })
        expect(await readChatDuringSend()).toBe(REFUSAL)

        db().characters[0].trashTime = undefined
        await openSaved({ importedFrom: 'dialogue:a-group-id' })
        expect(await readChatDuringSend()).toBe(REFUSAL)

        await openSaved({ importedFrom: 42 })
        expect(await readChatDuringSend()).toBe(REFUSAL)
    })

    test('an ordinary saved record still follows the selection', async () => {
        select(1)
        await openSaved({})

        expect(await readChatDuringSend()).toContain('BOB-MSG')
    })
})
