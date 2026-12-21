// @vitest-environment jsdom

/**
 * App-data reads of an opted-in assistant run (#2374 E3). Runs the real conversation engine, the real assistant store, the
 * real client and the real run registry; the model request, the tokenizer, the context window and the confirm dialog
 * (`alertConfirm`, a recording double) are the doubles. Each row reads through `AppDataClient.callTool` from inside the model
 * request, the way a tool round of the run does. Run-level rows set the raw flag on the stored record (the setter has its own
 * rows in `assistantManage.svelte.test.ts`).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
    confirm: vi.fn(),
    onListing: null as null | (() => void),
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../model/modelData/modelDataService.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../model/modelData/modelDataService.svelte')>()),
    getModelContextLimit: h.limit,
}))
vi.mock('../../../tokenizer', () => ({ tokenizeNum: async (text: string) => new Array<number>(text.length).fill(0) }))
vi.mock('../runScriptTools', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../runScriptTools')>()
    return { ...actual, listWorkspaceScriptTools: async (workspaceId: string) => { h.onListing?.(); return actual.listWorkspaceScriptTools(workspaceId) } }
})
vi.mock('../../../alert', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../alert')>()), alertConfirm: h.confirm }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('src/ts/connections/keyVaultStore.svelte', () => ({ vaultKnownPlaintexts: () => [] }))

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState, selIdState } from '../../../stores.svelte'
import { AppDataClient } from '../../mcp/appdata/appDataClient'
import { isAppDataRun, REFUSAL, SCOPE, UNAVAILABLE } from '../../mcp/appdata/appDataRun'
import { makeCharacter } from '../../mcp/appdata/tests/fixtures'
import { makePreset } from '../../mcp/appdata/tests/moduleFixtures'
import { resetServerChatGrantsForTests } from '../../mcp/serverChatGrants.svelte'
import type { ToolLoopState } from '../../request/toolLoop'
import { createAssistant, removeAssistantRecord, setAssistantReadsAppData } from '../assistants/assistantStore'
import { deleteConversation, resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import { newUtilityConversation, sendUtility, setUtilityAssistant, setUtilityPrompts, setUtilityWorkspace, utilityConversation, utilitySelection, type DeleteOldestPrompt } from '../utilityConversation.svelte'

type Arg = { tools: Array<{ name: string }>, toolLoop?: ToolLoopState }
type Db = Record<string, unknown> & { characters: unknown[], utilityAssistants: Array<Record<string, unknown>> }
const db = () => DBState.db as unknown as Db
const saveNow = vi.fn()
const client = new AppDataClient()
const select = (at: number) => { (selIdState as { selId: number }).selId = at }
const textOf = (parts: ReadonlyArray<{ type: string, text?: string }>) => parts.map((part) => part.text ?? '').join('\n')

const prompts = {
    confirmDeleteOldest: vi.fn(async (_info: DeleteOldestPrompt) => true),
    confirmCap: vi.fn(async () => false),
}

let alice: ReturnType<typeof makeCharacter>
let bob: ReturnType<typeof makeCharacter>
let preset: ReturnType<typeof makePreset>

beforeEach(async () => {
    utilityConversation.mode = 'utility'
    utilityConversation.runId = null
    utilityConversation.preparing = false
    h.request.mockReset()
    h.limit.mockReset()
    h.confirm.mockReset()
    h.confirm.mockResolvedValue(true)
    h.onListing = null
    saveNow.mockReset()
    resetServerChatGrantsForTests()
    h.request.mockImplementation(async () => ({ type: 'success', result: 'reply' }))
    h.limit.mockReturnValue(undefined)
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: saveNow, fetchLogRedactor: () => (_field, text) => text })
    alice = makeCharacter({ name: 'Alice', desc: 'ALICE-DESC' })
    bob = makeCharacter({ name: 'Bob', desc: 'BOB-DESC' })
    preset = makePreset('Story preset')
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        maxContext: 200_000,
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: 'VOICE' }],
        characters: [alice, bob],
        botPresets: [preset],
        modules: [],
        enabledModules: [],
        connections: [],
    }
    select(0)
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    utilitySelection.presetId = 'p1'
    await newUtilityConversation(async () => true)
})

afterEach(() => {
    utilityConversation.mode = 'utility'
    setConversationHooks(null)
    resetConversationWriter()
    select(-1)
})

function makeAssistant(flag?: unknown): string {
    const made = createAssistant({ presetId: 'p1' })
    expect(made.ok).toBe(true)
    const id = (made as { id: string }).id
    if (flag !== undefined) {
        db().utilityAssistants.find((record) => record.id === id)!.readsAppData = flag
    }
    return id
}

type Seen = { names: string[], run: boolean, loop: ToolLoopState | undefined }

/** Sends one reply bound to `id` (or unbound) and runs `during` inside the model request, where a tool round would run. */
async function send(id: string | null, during?: (loop: ToolLoopState, seen: Seen) => Promise<void>): Promise<Seen> {
    await newUtilityConversation(async () => true)
    utilityConversation.mode = 'hybrid'
    if (id !== null) {
        expect(setUtilityAssistant(id)).toBe(true)
    }
    const seen: Seen = { names: [], run: false, loop: undefined }
    h.request.mockImplementation(async (arg: Arg) => {
        seen.names = (arg.tools ?? []).map((tool) => tool.name)
        seen.loop = arg.toolLoop
        seen.run = isAppDataRun(arg.toolLoop)
        if (during && arg.toolLoop) {
            await during(arg.toolLoop, seen)
        }
        return { type: 'success', result: 'reply' }
    })
    const result = await sendUtility('p1', 'hello')
    expect(result.status).toBe('sent')
    deleteConversation(utilityConversation.conversationId)
    return seen
}

const call = (loop: ToolLoopState, tool: string, args: Record<string, unknown>) => client.callTool(tool, args, { toolLoop: loop }).then(textOf)

describe('T-RUN1 an opted-in run reads its open character, a preset and the settings unasked', () => {
    test('the five read tools are offered, the run is registered, and the asker is not used', async () => {
        const id = makeAssistant(true)
        let reads: string[] = []
        const seen = await send(id, async (loop) => {
            reads = [
                await call(loop, 'app_read', { kind: 'character', id: alice.chaId, part: 'info' }),
                await call(loop, 'app_read', { kind: 'preset', id: preset.id, part: 'info' }),
                await call(loop, 'app_read_chat', {}),
                await call(loop, 'app_read_settings', {}),
            ]
        })
        expect(seen.run).toBe(true)
        expect(seen.names.filter((name) => name.startsWith('app_')).sort()).toEqual(['app_list', 'app_read', 'app_read_chat', 'app_read_settings', 'app_search'])
        expect(reads[0]).toContain('ALICE-DESC')
        expect(reads[1]).toContain('Story preset')
        expect(reads[2]).toContain('"entries"')
        expect(reads[3]).toContain('"settings"')
        expect(h.confirm).not.toHaveBeenCalled()
    })
})

describe('T-RUN2 anything but an opted-in assistant offers and registers nothing', () => {
    test.each([['off', false], ['absent', undefined], ['string', 'true'], ['number', 1], ['unbound', null]] as const)('%s', async (_label, flag) => {
        const id = flag === null ? null : makeAssistant(flag)
        let forged = ''
        const seen = await send(id, async (loop) => {
            forged = await call(loop, 'app_read', { kind: 'character', id: alice.chaId, part: 'info' })
        })
        expect(seen.run).toBe(false)
        expect(seen.names.filter((name) => name.startsWith('app_'))).toEqual([])
        expect(forged).toBe(UNAVAILABLE)
    })
})

describe('T-RUN4 and T-RUN5 the target is the open character when the send started', () => {
    test('a group, no selection or an empty slot gives no target, so the chat has none and the character is only asked about', async () => {
        const id = makeAssistant(true)
        for (const arrange of [() => select(-1), () => { db().characters.push({ ...makeCharacter({ name: 'Grp' }), type: 'group' }); select(2) }, () => select(9)]) {
            arrange()
            let chat = ''
            let other = ''
            h.confirm.mockResolvedValue(false)
            const seen = await send(id, async (loop) => {
                chat = await call(loop, 'app_read_chat', {})
                other = await call(loop, 'app_read', { kind: 'character', id: alice.chaId, part: 'info' })
            })
            expect(seen.run).toBe(true)
            expect(chat).toBe(REFUSAL)
            expect(other).toBe(SCOPE)
            select(0)
        }
    })

    test('a selection made after the send started does not move the target', async () => {
        const id = makeAssistant(true)
        h.confirm.mockResolvedValue(false)
        let own = ''
        let moved = ''
        await send(id, async (loop) => {
            select(1)
            own = await call(loop, 'app_read', { kind: 'character', id: alice.chaId, part: 'info' })
            moved = await call(loop, 'app_read', { kind: 'character', id: bob.chaId, part: 'info' })
        })
        expect(own).toContain('ALICE-DESC')
        expect(moved).toBe(SCOPE)
    })
})

describe('T-RUN5 the target is fixed before the run awaits anything', () => {
    test('a selection that changes while the workspace tools are listed does not move the target', async () => {
        const id = makeAssistant(true)
        db().utilityWorkspaces = [{ id: 'w1', name: 'W', createdAt: 1, files: [] }]
        h.confirm.mockResolvedValue(false)
        h.onListing = () => select(1)
        await newUtilityConversation(async () => true)
        utilityConversation.mode = 'hybrid'
        expect(setUtilityAssistant(id)).toBe(true)
        setUtilityWorkspace('w1')
        let own = ''
        let moved = ''
        h.request.mockImplementation(async (arg: Arg) => {
            own = await call(arg.toolLoop!, 'app_read', { kind: 'character', id: alice.chaId, part: 'info' })
            moved = await call(arg.toolLoop!, 'app_read', { kind: 'character', id: bob.chaId, part: 'info' })
            return { type: 'success', result: 'reply' }
        })
        expect((await sendUtility('p1', 'hello')).status).toBe('sent')
        expect(own).toContain('ALICE-DESC')
        expect(moved).toBe(SCOPE)
    })
})

describe('T-RUN7 another character is asked once per run and again on the next send', () => {
    test('the card names Bob, a yes reads for this run, and the next send asks again', async () => {
        const id = makeAssistant(true)
        const reads: string[] = []
        await send(id, async (loop) => {
            reads.push(await call(loop, 'app_read', { kind: 'character', id: bob.chaId, part: 'info' }))
            reads.push(await call(loop, 'app_read', { kind: 'character', id: bob.chaId, part: 'info' }))
        })
        expect(reads[0]).toContain('BOB-DESC')
        expect(reads[1]).toContain('BOB-DESC')
        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(h.confirm.mock.calls[0][0]).toContain('"Bob"')
        h.confirm.mockResolvedValue(false)
        let again = ''
        await send(id, async (loop) => {
            again = await call(loop, 'app_read', { kind: 'character', id: bob.chaId, part: 'info' })
        })
        expect(again).toBe(SCOPE)
        expect(h.confirm).toHaveBeenCalledTimes(2)
    })
})

describe('T-REV1 the switch or the assistant going away refuses the next call of the running reply', () => {
    test('switching off mid-run refuses, and switching on again does not restore the run', async () => {
        const id = makeAssistant(true)
        const answers: string[] = []
        await send(id, async (loop) => {
            answers.push(await call(loop, 'app_read', { kind: 'character', id: alice.chaId, part: 'info' }))
            expect(setAssistantReadsAppData(id, false).ok).toBe(true)
            answers.push(await call(loop, 'app_read', { kind: 'character', id: alice.chaId, part: 'info' }))
            expect(setAssistantReadsAppData(id, true).ok).toBe(true)
            answers.push(await call(loop, 'app_read', { kind: 'character', id: alice.chaId, part: 'info' }))
        })
        expect(answers[0]).toContain('ALICE-DESC')
        expect(answers[1]).toBe(UNAVAILABLE)
        expect(answers[2]).toBe(UNAVAILABLE)
    })

    test('a deleted assistant refuses the next call', async () => {
        const id = makeAssistant(true)
        let after = ''
        await send(id, async (loop) => {
            removeAssistantRecord(id)
            after = await call(loop, 'app_read', { kind: 'character', id: alice.chaId, part: 'info' })
        })
        expect(after).toBe(UNAVAILABLE)
    })
})
