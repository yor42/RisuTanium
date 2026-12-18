// @vitest-environment jsdom

/**
 * T6a/T6b/OD2: the grants step of the assistant delete, registered the way the app init registers it, over the real delete
 * contract and the folder commands answered at the invoke wire. The conversation engine and the writer are real; the model
 * request, the tokenizer and `DBState` are mocked, as in `assistantDelete.svelte.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../request/interceptorSuppression', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../request/interceptorSuppression')>()),
    suppressInterceptorsFor: vi.fn(),
}))
vi.mock('../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: vi.fn(() => undefined),
}))
vi.mock('../../../tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))

import { LLMFormat } from '../../../model/types'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../../storage/pageStorageMode'
import type { WireOs } from '../../../storage/tests/tauriWireFake'
import { DBState } from '../../../stores.svelte'
import { registerFolderGrantsDeleteStep, resetFolderGrantsForTests } from '../../mcp/folder/folderGrants'
import { defaultFolderReply, installFolderWire, RejectWith, type FolderWire } from '../../mcp/folder/tests/folderWire'
import { resetServerChatGrantsForTests } from '../../mcp/serverChatGrants.svelte'
import { deleteAssistant, resetAssistantDeleteSteps } from '../assistants/assistantLifecycle'
import { findAssistant } from '../assistants/assistantModel'
import { createAssistant } from '../assistants/assistantStore'
import { resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import { newUtilityConversation, setUtilityPrompts, utilityConversation, utilitySelection } from '../utilityConversation.svelte'

type Db = Record<string, unknown> & { utilityAssistants?: Array<Record<string, unknown>> }
const db = () => DBState.db as unknown as Db
let fw: FolderWire
let reply: (cmd: string) => unknown

const yes = async () => true

function install(os: WireOs): void {
    fw?.uninstall()
    fw = installFolderWire(os)
    fw.reply = (cmd) => reply(cmd)
}

function make(): string {
    return (createAssistant({ presetId: 'p1', name: 'Helper' }) as { id: string }).id
}

beforeEach(async () => {
    resetAssistantDeleteSteps()
    resetFolderGrantsForTests()
    resetPageStorageModeForTests()
    utilityConversation.mode = 'utility'
    utilityConversation.runId = null
    utilityConversation.preparing = false
    h.request.mockReset()
    h.request.mockImplementation(async () => ({ type: 'success', result: 'reply' }))
    resetServerChatGrantsForTests()
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: vi.fn(), fetchLogRedactor: () => (_field, text) => text })
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        maxContext: 200_000,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'VOICE' }],
    }
    reply = (cmd) => cmd === 'folder_grants_revoke_subject' ? { revoked: 2, kept: true } : defaultFolderReply(cmd)
    install('windows')
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts({ confirmDeleteOldest: vi.fn(async () => true), confirmCap: vi.fn(async () => false) })
    utilitySelection.presetId = 'p1'
    await newUtilityConversation(async () => true)
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    fw.uninstall()
    resetAssistantDeleteSteps()
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
    vi.restoreAllMocks()
})

describe('the grants step of an assistant delete', () => {
    test('T6a assistant_delete_cascade_revokes_subject', async () => {
        registerFolderGrantsDeleteStep()
        const id = make()

        expect(await deleteAssistant(id, yes)).toEqual({ ok: true })

        expect(fw.calls).toEqual([{ cmd: 'folder_grants_revoke_subject', args: { subject: { kind: 'assistant', id } } }])
        expect(findAssistant(id)).toBeUndefined()
        expect(db().utilityAssistants).toEqual([])
    })

    test.each([
        ['a rejected io', () => new RejectWith('io')],
        ['a revoke whose native write failed', () => ({ revoked: 1, kept: false })],
        ['a rejection that is not a code', () => new RejectWith({ weird: true })],
        ['a malformed reply', () => 'nonsense'],
    ])('T6b revoke_subject_failure_does_not_stop_delete (%s)', async (_name, answer) => {
        registerFolderGrantsDeleteStep()
        reply = (cmd) => cmd === 'folder_grants_revoke_subject' ? answer() : defaultFolderReply(cmd)
        const id = make()

        expect(await deleteAssistant(id, yes)).toEqual({ ok: true })

        expect(fw.callsOf('folder_grants_revoke_subject')).toHaveLength(1)
        expect(findAssistant(id)).toBeUndefined()
    })

    test.each([
        ['android + store2', 'android', { kind: 'store2' }],
        ['windows + unset', 'windows', { kind: 'unset' }],
        ['windows + read-only', 'windows', { kind: 'read-only' }],
    ] as const)('OD2 assistant_delete_off_desktop_or_off_store2_sends_no_grant_command (%s)', async (_name, os, mode) => {
        registerFolderGrantsDeleteStep()
        install(os)
        setPageStorageMode(mode as never)
        const id = make()

        expect(await deleteAssistant(id, yes)).toEqual({ ok: true })

        expect(fw.calls).toEqual([])
        expect(findAssistant(id)).toBeUndefined()
    })
})
