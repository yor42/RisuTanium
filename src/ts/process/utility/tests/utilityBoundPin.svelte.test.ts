// @vitest-environment jsdom

/**
 * T4.17: a Utility conversation bound to an assistant sends and compacts through the assistant's preset connection pin, not
 * the pin of the selected preset. REAL: the conversation engine, the preset resolver, the assistant store and the pin
 * judgement. MOCKED: the model request (a spy that reads its argument), the context window, the tokenizer, `DBState` and
 * the save request. (R) = regression reproducer: red when a Utility chat cannot bind an assistant (the pre-M4 base with the
 * preset resolver merged), where the selected preset's pin is sent instead.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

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
import { createAssistant } from '../assistants/assistantStore'
import { resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import { compactUtilityNow, newUtilityConversation, sendUtility, setUtilityPrompts, utilityConversation, utilitySelection } from '../utilityConversation.svelte'

type Arg = Record<string, unknown> & { formated: Array<{ role: string, content: string }> }
const saveNow = vi.fn()

const conn1 = { id: 'conn-1', name: 'One', provider: 'reverse_proxy', key: 'sk-T-ONE', url: 'https://one.invalid/v1/chat/completions' }
const conn2 = { id: 'conn-2', name: 'Two', provider: 'reverse_proxy', key: 'sk-T-TWO', url: 'https://two.invalid/v1/chat/completions' }

function seedDb(): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        customProxyRequestModel: 'global-model',
        useInstructPrompt: false,
        maxContext: 200_000,
        connections: [conn1, conn2],
        taskPresets: [
            { id: 'sel', name: 'Selected', instructions: 'Selected task.', model: 'reverse_proxy', connectionId: 'conn-1', connectionLabel: 'One' },
            { id: 'own', name: 'Assistant preset', instructions: 'Assistant task.', model: 'reverse_proxy', connectionId: 'conn-2', connectionLabel: 'Two' },
        ],
        utilityWorkspaces: [],
        characters: [],
    }
}

const prompts = { confirmDeleteOldest: vi.fn(async () => true), confirmCap: vi.fn(async () => false) }
const pinIds = () => h.request.mock.calls.map((call) => ((call[0] as Arg).connectionPin as { id: string } | undefined)?.id)

beforeEach(async () => {
    utilityConversation.mode = 'utility'
    utilityConversation.runId = null
    utilityConversation.preparing = false
    h.request.mockReset()
    h.limit.mockReset()
    h.limit.mockReturnValue(undefined)
    h.request.mockImplementation(async () => ({ type: 'success', result: 'reply' }))
    saveNow.mockReset()
    resetServerChatGrantsForTests()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: saveNow, fetchLogRedactor: () => (_field, text) => text })
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    utilitySelection.presetId = 'sel'
    await newUtilityConversation(async () => true)
})

afterEach(() => {
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
})

describe('T4.17: a Utility chat bound to an assistant uses the assistant preset pin', () => {
    async function bound(): Promise<void> {
        const made = createAssistant({ presetId: 'own' })
        expect(made.ok).toBe(true)
        // Bound as state, so a base that refuses the setter in Utility goes red on the pin assertion, not on this setup.
        utilityConversation.assistantId = (made as { id: string }).id
        expect(utilityConversation.mode).toBe('utility')
    }

    test('T4.17 (R): row 1 sendUtility goes to conn-2 and row 2 compactUtilityNow goes to conn-2, never the selected preset conn-1', async () => {
        await bound()

        expect((await sendUtility('sel', 'one')).status).toBe('sent')
        expect(pinIds()).toEqual(['conn-2'])
        expect((await sendUtility('sel', 'two')).status).toBe('sent')
        h.request.mockClear()

        expect(await compactUtilityNow('sel')).toBe('stored')

        expect(pinIds()).toEqual(['conn-2'])
    })

    test('T4.17 (G): unbound, the same chat keeps the selected preset conn-1 pin on both rows', async () => {
        expect((await sendUtility('sel', 'one')).status).toBe('sent')
        expect((await sendUtility('sel', 'two')).status).toBe('sent')
        expect(pinIds()).toEqual(['conn-1', 'conn-1'])
        h.request.mockClear()

        expect(await compactUtilityNow('sel')).toBe('stored')

        expect(pinIds()).toEqual(['conn-1'])
    })
})
