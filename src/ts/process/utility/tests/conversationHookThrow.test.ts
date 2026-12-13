/**
 * The send path when a hook rule cannot be judged (#1270 H2b): the rule matcher throws, every other part is real (the H1
 * mutators, the reader, the conversation engine and the tool audit over an in-memory byte store). MOCKED: the model
 * request, `DBState` (a plain object), the save request, the prompts and the audit's byte store.
 *
 * (R) = regression reproducer: its first assertion is the base observable. (G) = compatibility guard: passes before and
 * after. A throwing matcher makes "no evaluation ran" observable as a sent message with no rule block.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from '../../../storage/store/contract'
import type { UtilityWorkspace } from '../../../storage/database.svelte'
import { createMemoryByteStore } from '../../files/tests/memoryByteStore'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    store: null as ByteStore | null,
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../../storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('../../../alertPrompts', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../alertPrompts')>()), queueNotice: () => { } }))
vi.mock('../../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('../workspace/hookRules', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../workspace/hookRules')>()),
    matchRule: () => { throw new Error('x') },
}))

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { flushAudit, listAudit, resetToolAuditForTests } from '../../mcp/toolAudit'
import { resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import { newUtilityConversation, sendUtility, setUtilityPrompts, setUtilityWorkspace, utilityConversation } from '../utilityConversation.svelte'
import { addHookRule, type HookRuleInput } from '../workspace/workspaceConfig'

const W = 'w1'
const saveNow = vi.fn()
const prompts = { confirmDeleteOldest: vi.fn(async () => true), confirmCap: vi.fn(async () => false) }

function seedDb(): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'PERSONA' }],
        utilityWorkspaces: [{ id: W, name: 'W', createdAt: 1, files: [] }],
    }
}

function addRule(input: HookRuleInput): string {
    expect(addHookRule(W, input)).toEqual({ ok: true })
    const workspace = (DBState.db.utilityWorkspaces ?? []).find((item: UtilityWorkspace) => item.id === W)
    const config = workspace?.config as unknown as { hooks: { rules: Array<{ id: string }> } }
    return config.hooks.rules[config.hooks.rules.length - 1].id
}

beforeEach(async () => {
    utilityConversation.mode = 'utility'
    h.request.mockReset()
    h.request.mockResolvedValue({ type: 'success', result: 'reply' })
    saveNow.mockReset()
    h.store = createMemoryByteStore()
    resetToolAuditForTests()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: saveNow, fetchLogRedactor: () => (_field, text) => text })
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    await newUtilityConversation(async () => true)
})

afterEach(() => {
    utilityConversation.mode = 'utility'
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
})

describe('S4: a before-send rule that throws refuses the send', () => {
    test('(R) the send resolves refused with the unreadable words, sends nothing and audits the error key', async () => {
        setUtilityWorkspace(W)
        const id = addRule({ label: 'Rule', on: 'before-send', do: 'deny', when: { textContains: ['x'] } })

        await expect(sendUtility('p1', 'x')).resolves.toEqual({
            status: 'refused', reason: 'hooks-unreadable', message: "Workspace rules can't be checked: open Hooks to review them.",
        })
        expect(h.request).not.toHaveBeenCalled()

        await flushAudit()
        const entries = (await listAudit()).filter((entry) => entry.why === 'hook')
        expect(entries.map((entry) => entry.hook)).toEqual(['before-send:error'])
        expect(id).not.toBe('')
    })
})

describe('S11 leg 2: a conversation without a workspace evaluates no rule', () => {
    test('(G) Utility and Hybrid sends go through with no rule block, though the workspace holds every-occurrence rules', async () => {
        addRule({ label: 'Every send', on: 'before-send', do: 'context', text: 'S.' })
        addRule({ label: 'Every start', on: 'run-start', do: 'context', text: 'R.' })
        setUtilityWorkspace(null)

        for (const mode of ['utility', 'hybrid'] as const) {
            utilityConversation.mode = mode
            await newUtilityConversation(async () => true)
            setUtilityWorkspace(null)
            h.request.mockClear()

            const result = await sendUtility('p1', 'hello')

            expect(result).toEqual({ status: 'sent', saved: true })
            const first = (h.request.mock.calls[0][0] as { formated: Array<{ content: string }> }).formated[0].content
            expect(first).not.toContain('Workspace rules set by the user')
        }
    })
})
