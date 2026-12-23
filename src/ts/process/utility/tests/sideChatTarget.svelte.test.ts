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
import {
    deleteSavedConversation, enterUtilityMode, newUtilityConversation, openSideChat, openUtilityConversation, sendUtility, setSideChatTargetCleared,
    setUtilityAssistant, setUtilityMode, setUtilityPrompts, startFreshSideChat, utilityConversation, utilitySelection,
} from '../utilityConversation.svelte'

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

// The clear is the user's choice to stop a character side chat reading its character (#2647 A0). `sideChatTargetCleared` is
// written directly where a row needs the flag without a tap, as the tests write `mode`; the setter rows go through the setter.
describe('T32: a cleared character side chat sends with no target', () => {
    const keyOf = (): SideChatKey => ({ k: 'character', id: alice.chaId })

    test('(a) a fresh draft with another character selected, before and after the record exists', async () => {
        select(1)
        await startFreshSideChat(keyOf(), assistantId, async () => true)
        utilityConversation.sideChatTargetCleared = true

        expect(await readChatDuringSend()).toBe(REFUSAL)
        expect(utilityConversation.sideChatTargetCleared).toBe(true)
        expect(await readChatDuringSend()).toBe(REFUSAL)
    })

    test('(b) a saved side chat of another character, with the keyed character selected or not', async () => {
        select(0)
        await openSaved({ sideChatOf: { k: 'character', id: bob.chaId } })
        utilityConversation.sideChatTargetCleared = true

        expect(await readChatDuringSend()).toBe(REFUSAL)
    })

    test('(c) opening the side chat that is already open changes neither the id nor the clear', async () => {
        select(1)
        await openSaved({ sideChatOf: keyOf() })
        utilityConversation.sideChatTargetCleared = true

        expect(await openSideChat(keyOf(), assistantId, async () => true)).toBe('opened')

        expect(utilityConversation.conversationId).toBe('rec')
        expect(utilityConversation.sideChatTargetCleared).toBe(true)
        expect(await readChatDuringSend()).toBe(REFUSAL)
    })

    test('(d) the setter clears, and lifting the clear reads the character again', async () => {
        select(1)
        await startFreshSideChat(keyOf(), assistantId, async () => true)

        expect(setSideChatTargetCleared(true)).toBe(true)
        expect(await readChatDuringSend()).toBe(REFUSAL)
        expect(setSideChatTargetCleared(false)).toBe(true)
        expect(await readChatDuringSend()).toContain('ALICE-MSG')
    })
})

describe('T33: the clear never leaks into another conversation', () => {
    const keyX = (): SideChatKey => ({ k: 'character', id: alice.chaId })
    let otherAssistant: string

    async function clearedInX(): Promise<void> {
        select(1)
        await startFreshSideChat(keyX(), assistantId, async () => true)
        utilityConversation.sideChatTargetCleared = true
    }

    function pairRecord(id: string, boundTo: string): Conversation {
        const turns: Turn[] = [{ id: `${id}-1`, role: 'user', content: 'q', at: 1 }, { id: `${id}-2`, role: 'assistant', content: 'a', at: 2, state: 'done' }]
        const record = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: id, at: 1, assistantId: boundTo })
        return { id, record: { ...record, sideChatOf: keyX() }, turns }
    }

    beforeEach(() => {
        otherAssistant = (createAssistant({ presetId: 'p1' }) as { id: string }).id
        db().utilityAssistants.find((record) => record.id === otherAssistant)!.readsAppData = true
    })

    test('New with another character selected reads that character', async () => {
        await clearedInX()
        await newUtilityConversation(async () => true)
        expect(utilityConversation.sideChatTargetCleared).toBe(false)
        select(1)
        setUtilityMode('hybrid')
        setUtilityAssistant(assistantId)

        expect(await readChatDuringSend()).toContain('BOB-MSG')
    })

    test('a fresh side chat of the same pair reads its character', async () => {
        await clearedInX()
        expect(await startFreshSideChat(keyX(), assistantId, async () => true)).toBe('opened')

        expect(await readChatDuringSend()).toContain('ALICE-MSG')
    })

    test('the picker route: another assistant\'s saved side chat, and back, read the character', async () => {
        db().utilityConversations = [pairRecord('recA', assistantId), pairRecord('recB', otherAssistant)]
        expect(await openUtilityConversation('recA', async () => true)).toBe('opened')
        utilityConversation.sideChatTargetCleared = true

        expect(await openSideChat(keyX(), otherAssistant, async () => true)).toBe('opened')
        expect(utilityConversation.conversationId).toBe('recB')
        expect(utilityConversation.sideChatTargetCleared).toBe(false)
        utilityConversation.sideChatTargetCleared = true
        expect(await openSideChat(keyX(), assistantId, async () => true)).toBe('opened')
        expect(utilityConversation.conversationId).toBe('recA')
        expect(await readChatDuringSend()).toContain('ALICE-MSG')
    })

    test('an assistant with no saved side chat starts a fresh one that reads the character', async () => {
        await clearedInX()

        expect(await openSideChat(keyX(), otherAssistant, async () => true)).toBe('opened')

        expect(await readChatDuringSend()).toContain('ALICE-MSG')
    })

    test('delete of the open record, then a fresh side chat, reads the character', async () => {
        db().utilityConversations = [pairRecord('recA', assistantId)]
        expect(await openUtilityConversation('recA', async () => true)).toBe('opened')
        utilityConversation.sideChatTargetCleared = true

        expect(await deleteSavedConversation('recA', async () => true)).toBe(true)
        expect(utilityConversation.sideChatTargetCleared).toBe(false)
        select(1)
        await startFreshSideChat(keyX(), assistantId, async () => true)

        expect(await readChatDuringSend()).toContain('ALICE-MSG')
    })

    test('another saved side chat of the same character reads the character', async () => {
        db().utilityConversations = [pairRecord('recA', assistantId), pairRecord('recC', assistantId)]
        expect(await openUtilityConversation('recA', async () => true)).toBe('opened')
        utilityConversation.sideChatTargetCleared = true

        expect(await openUtilityConversation('recC', async () => true)).toBe('opened')

        expect(await readChatDuringSend()).toContain('ALICE-MSG')
    })

    test('entering Hybrid from a side chat makes an ordinary conversation that follows the selection', async () => {
        await clearedInX()
        expect(await enterUtilityMode('hybrid', async () => true)).toBe(true)
        expect(utilityConversation.sideChatTargetCleared).toBe(false)
        select(1)
        setUtilityAssistant(assistantId)

        expect(await readChatDuringSend()).toContain('BOB-MSG')
    })
})

describe('T34: the setter', () => {
    test('refuses and writes nothing without a character side chat, while preparing and while a run is live', async () => {
        expect(setSideChatTargetCleared(true)).toBe(false)
        await startFreshSideChat({ k: 'general' }, assistantId, async () => true)
        expect(setSideChatTargetCleared(true)).toBe(false)
        await startFreshSideChat({ k: 'group', id: 'g1' }, assistantId, async () => true)
        expect(setSideChatTargetCleared(true)).toBe(false)
        await openSaved({ sideChatOf: { k: 'module', id: 'm' } })
        expect(setSideChatTargetCleared(true)).toBe(false)
        expect(utilityConversation.sideChatTargetCleared).toBe(false)

        await startFreshSideChat({ k: 'character', id: alice.chaId }, assistantId, async () => true)
        utilityConversation.preparing = true
        expect(setSideChatTargetCleared(true)).toBe(false)
        utilityConversation.preparing = false
        utilityConversation.runId = 'live-run'
        expect(setSideChatTargetCleared(true)).toBe(false)
        utilityConversation.runId = null
        expect(utilityConversation.sideChatTargetCleared).toBe(false)
    })

    test('writes on an idle character side chat, both ways', async () => {
        await startFreshSideChat({ k: 'character', id: alice.chaId }, assistantId, async () => true)

        expect(setSideChatTargetCleared(true)).toBe(true)
        expect(utilityConversation.sideChatTargetCleared).toBe(true)
        expect(setSideChatTargetCleared(false)).toBe(true)
        expect(utilityConversation.sideChatTargetCleared).toBe(false)
    })
})

describe('T35: a send reads the clear once, before its first write', () => {
    test('(a) set at the start and lifted inside the request: the run still has no target', async () => {
        select(1)
        await startFreshSideChat({ k: 'character', id: alice.chaId }, assistantId, async () => true)
        utilityConversation.sideChatTargetCleared = true
        let chat = ''
        h.request.mockImplementation(async (arg: Arg) => {
            utilityConversation.sideChatTargetCleared = false
            if (arg.toolLoop) {
                chat = textOf(await client.callTool('app_read_chat', {}, { toolLoop: arg.toolLoop }))
            }
            return { type: 'success', result: 'reply' }
        })

        expect((await sendUtility('p1', 'hello')).status).toBe('sent')

        expect(chat).toBe(REFUSAL)
    })

    test('(b) lifted at the start and set inside the request: the run keeps its target (guard half)', async () => {
        select(1)
        await startFreshSideChat({ k: 'character', id: alice.chaId }, assistantId, async () => true)
        let chat = ''
        h.request.mockImplementation(async (arg: Arg) => {
            utilityConversation.sideChatTargetCleared = true
            if (arg.toolLoop) {
                chat = textOf(await client.callTool('app_read_chat', {}, { toolLoop: arg.toolLoop }))
            }
            return { type: 'success', result: 'reply' }
        })

        expect((await sendUtility('p1', 'hello')).status).toBe('sent')

        expect(chat).toContain('ALICE-MSG')
    })
})

describe('T36: the clear changes only a character side chat', () => {
    test('an ordinary record with the flag set still follows the selection (guard half)', async () => {
        select(1)
        await openSaved({})
        utilityConversation.sideChatTargetCleared = true

        expect(await readChatDuringSend()).toContain('BOB-MSG')
    })

    test('the Utility binding of an ordinary conversation stays the target with the flag set (guard half)', async () => {
        select(-1)
        setUtilityMode('hybrid')
        setUtilityAssistant(assistantId)
        bindAppDataReading(bob.chaId)
        utilityConversation.sideChatTargetCleared = true

        expect(await readChatDuringSend()).toContain('BOB-MSG')
    })
})
