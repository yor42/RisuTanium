// @vitest-environment jsdom

/**
 * GUARD: the roleplay stores never reach a Hybrid request and a recall leaves them untouched. The canary assertions hold before
 * and after the feature; the positive control (the block is built from the assistant's own memory) needs it, so a base without
 * the feature fails this test as a whole. The roleplay data is in its real stored shapes (characters with chats and lorebooks, a long-term-memory field, the global
 * lorebook) and shares its vocabulary with the query, so a corpus that wrongly included it would put the canary in the block.
 * The positive control is that the same send carries a block built from the assistant's own memory.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ request: vi.fn(), limit: vi.fn() }))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: h.limit,
}))
vi.mock('../../../tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { resetServerChatGrantsForTests } from '../../mcp/serverChatGrants.svelte'
import { createAssistant, setAssistantMemory } from '../assistants/assistantStore'
import { appendUserTurn, createConversation, newConversationRecord, resetConversationWriter, setConversationHooks, settleAssistantTurn } from '../conversations/conversationStore'
import { newUtilityConversation, sendUtility, setUtilityAssistant, setUtilityPrompts, utilityConversation, utilitySelection } from '../utilityConversation.svelte'

type Chat = { role: string, content: string }
const RP = 'RPCANARYVAULT'
const FACT = 'zebra marmalade'

function seedDb(): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        maxContext: 200_000,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'VOICE' }],
        characters: [{
            type: 'character',
            chaId: 'c1',
            name: `${RP} hero`,
            firstMessage: `${RP} ${FACT} greeting`,
            desc: `${RP} ${FACT} description`,
            chats: [{ id: 'chat1', name: 'rp', message: [{ role: 'user', data: `${RP} ${FACT} said by user`, chatId: 'm1' }, { role: 'char', data: `${RP} ${FACT} reply`, chatId: 'm2' }], localLore: [{ key: FACT, content: `${RP} ${FACT} lore` }] }],
            globalLore: [{ key: FACT, comment: 'x', content: `${RP} ${FACT} character lore`, alwaysActive: false }],
            ltmEntries: [{ text: `${RP} ${FACT} long term memory` }],
        }],
        loreBook: [{ name: 'global', entries: [{ key: FACT, content: `${RP} ${FACT} global lore` }] }],
        ltmSettings: { note: `${RP} ${FACT}` },
    }
}

const prompts = { confirmDeleteOldest: vi.fn(async () => true), confirmCap: vi.fn(async () => false) }

beforeEach(async () => {
    utilityConversation.mode = 'utility'
    utilityConversation.runId = null
    utilityConversation.preparing = false
    h.request.mockReset()
    h.limit.mockReset()
    resetServerChatGrantsForTests()
    h.request.mockImplementation(async () => ({ type: 'success', result: 'reply' }))
    h.limit.mockReturnValue(undefined)
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: () => { }, fetchLogRedactor: () => (_field, text) => text })
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    utilitySelection.presetId = 'p1'
    await newUtilityConversation(async () => true)
})

describe('T-B10: roleplay data and the Hybrid request', () => {
    test('no roleplay text reaches the request, the recall reads from the assistant memory only, and the roleplay stores are unchanged', async () => {
        const made = createAssistant({ presetId: 'p1' })
        const id = (made as { id: string }).id
        expect(setAssistantMemory(id, true).ok).toBe(true)
        const record = newConversationRecord({ mode: 'hybrid', workspaceId: null, preset: null, firstText: 'x', at: 1, assistantId: id })
        expect(createConversation({ id: 'src', record, turns: [] }).ok).toBe(true)
        expect(appendUserTurn('src', { id: 'src-u', role: 'user', content: `I want ${FACT} facts in pirate speech`, at: 2 }, null).ok).toBe(true)
        expect(settleAssistantTurn('src', { id: 'src-a', role: 'assistant', content: 'ok', at: 3, state: 'done' }, 1_000_000).ok).toBe(true)
        ;(DBState.db as unknown as { utilityMemory: unknown }).utilityMemory = { v: 1, legacyChats: { v: 1, choice: 'include', at: 1 } }
        const roleplay = () => JSON.stringify([DBState.db.characters, (DBState.db as unknown as Record<string, unknown>).loreBook, (DBState.db as unknown as Record<string, unknown>).ltmSettings])
        const before = roleplay()
        await newUtilityConversation(async () => true)
        utilityConversation.mode = 'hybrid'
        expect(setUtilityAssistant(id)).toBe(true)

        expect((await sendUtility('p1', `tell me about ${FACT}`)).status).toBe('sent')

        const formated = (h.request.mock.calls[0][0] as { formated: Chat[] }).formated
        const block = formated.find((message) => message.content.includes('<assistant_memory>'))
        expect(block?.content).toContain('pirate speech')
        expect(JSON.stringify(formated)).not.toContain(RP)
        expect(roleplay()).toBe(before)
    })
})
