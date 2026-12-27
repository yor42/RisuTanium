// @vitest-environment jsdom

/**
 * App-data reads of an opted-in assistant run (#2374 E3). Runs the real conversation engine, the real assistant store, the
 * real client and the real run registry; the model request, the tokenizer, the context window and the confirm dialog
 * (`alertConfirm`, a recording double) are the doubles. Each row reads through `AppDataClient.callTool` from inside the model
 * request, the way a tool round of the run does. Run-level rows set the raw flag on the stored record (the setter has its own
 * rows in `assistantManage.svelte.test.ts`).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { language } from 'src/lang'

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
// The permission file of the runs lives in memory.
vi.mock('../../../storage/store/appStore', async () => {
    const { createMemoryByteStore } = await import('../../files/tests/memoryByteStore')
    const store = createMemoryByteStore()
    return { getAppStore: async () => store }
})

import { openHybridEntry } from '../../../../lib/Utility/hybridEntry'
import { utilityOpen } from '../../../../lib/Utility/utilityGate'
import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState, selIdState } from '../../../stores.svelte'
import { AppDataClient } from '../../mcp/appdata/appDataClient'
import { isAppDataRun, PRIVATE, REFUSAL, SCOPE, UNAVAILABLE } from '../../mcp/appdata/appDataRun'
import { makeCharacter } from '../../mcp/appdata/tests/fixtures'
import { makePreset } from '../../mcp/appdata/tests/moduleFixtures'
import { conversationGrantsOf } from '../../mcp/appdata/appDataSessionGrants'
import { notePeerReads, peerReadsSettled, resetPeerReadsForTests } from '../../mcp/appdata/appDataPeerReads'
import { resetAutoApproveForTests, setAutoApprove } from '../../mcp/autoApprove.svelte'
import { resetReadGrantsForTests } from '../../mcp/appdata/appDataReadGrants'
import { resetServerChatGrantsForTests } from '../../mcp/serverChatGrants.svelte'
import type { ToolLoopState } from '../../request/toolLoop'
import { createAssistant, removeAssistantRecord, setAssistantReadsAppData } from '../assistants/assistantStore'
import { createConversation, deleteConversation, getSavedConversation, newConversationRecord, resetConversationWriter, setConversationHooks, setConversationWriterParams } from '../conversations/conversationStore'
import { appDataReadingEntry, bindAppDataReading, clearAppDataReading, readingChaId } from '../appDataReading.svelte'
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
    resetReadGrantsForTests()
    resetAutoApproveForTests()
    resetPeerReadsForTests()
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
    clearAppDataReading()
    utilityOpen.set(false)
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
    test('the five read tools and the open tool are offered, the run is registered, and the asker is not used', async () => {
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
        expect(seen.names.filter((name) => name.startsWith('app_')).sort()).toEqual(['app_list', 'app_open_character', 'app_read', 'app_read_chat', 'app_read_settings', 'app_search'])
        expect(reads[0]).toContain('ALICE-DESC')
        expect(reads[1]).toContain('Story preset')
        expect(reads[2]).toContain('"entries"')
        expect(reads[3]).toContain('"settings"')
        expect(h.confirm).not.toHaveBeenCalled()
    })
})

describe('the auto-approve choice of the assistant answers for another character (MC-17070)', () => {
    test('everything opens and reads its chat with no card, and a switch to Ask in the same reply ends it for both clients', async () => {
        const id = makeAssistant(true)
        expect(await setAutoApprove({ kind: 'assistant', id }, 'everything')).toBe('saved')
        h.confirm.mockResolvedValue(false)
        const reads: string[] = []
        let propose = ''
        await send(id, async (loop) => {
            reads.push(await call(loop, 'app_open_character', { id: bob.chaId }))
            reads.push(await call(loop, 'app_read_chat', {}))
            expect(h.confirm).not.toHaveBeenCalled()
            await setAutoApprove({ kind: 'assistant', id }, 'ask')
            const { IrisClient } = await import('../../mcp/irisclient')
            propose = textOf(await new IrisClient().callTool('iris-propose-character-edit', { id: bob.chaId, description: 'X' }, { toolLoop: loop }))
            reads.push(await call(loop, 'app_read_chat', {}))
        })
        expect(reads[0]).toContain('opened')
        expect(reads[1]).toContain('"entries"')
        expect(propose).toContain('Error')
        expect(reads[2]).toBe(REFUSAL)
    })
})

describe('E3b suggestion cards of a saved opted-in run', () => {
    const PROPOSE_NAMES = ['iris-propose-character-edit', 'iris-propose-lorebook-edit', 'iris-propose-regex-edit', 'iris-propose-greeting-edit', 'iris-propose-script-edit']

    /** Sends one reply that proposes through the Iris client from inside the request; the conversation stays saved. */
    async function proposeOnce(id: string): Promise<{ names: string[], text: string }> {
        await newUtilityConversation(async () => true)
        utilityConversation.mode = 'hybrid'
        expect(setUtilityAssistant(id)).toBe(true)
        const out = { names: [] as string[], text: '' }
        h.request.mockImplementation(async (arg: Arg) => {
            out.names = (arg.tools ?? []).map((tool) => tool.name)
            if (arg.toolLoop) {
                const { IrisClient } = await import('../../mcp/irisclient')
                out.text = textOf(await new IrisClient().callTool('iris-propose-character-edit', { description: 'PROPOSED-DESC' }, { toolLoop: arg.toolLoop }))
            }
            return { type: 'success', result: 'reply' }
        })
        expect((await sendUtility('p1', 'suggest')).status).toBe('sent')
        return out
    }

    test('T1 and T2 a saved opted-in run offers the propose tools; a propose stores a pending card with no id and leaves the field alone', async () => {
        const out = await proposeOnce(makeAssistant(true))
        for (const name of PROPOSE_NAMES) {
            expect(out.names).toContain(name)
        }
        expect(out.names).toContain('app_open_character')
        expect(out.names).not.toContain('risu-set-character-info')
        const saved = getSavedConversation(utilityConversation.conversationId)!
        const member = saved.turns.find((turn) => turn.role === 'assistant')!['irisCards'] as { v: number, items: Array<Record<string, unknown>> }
        expect(member.v).toBe(1)
        expect(member.items).toHaveLength(1)
        expect(member.items[0]).toMatchObject({ n: 1, state: 'pending', tool: 'iris-propose-character-edit', target: { k: 'character', id: alice.chaId } })
        expect(member.items[0].args).not.toHaveProperty('id')
        expect((alice as unknown as { desc: string }).desc).toBe('ALICE-DESC')
    })

    test('with auto-approve everything on the assistant the card is applied after the reply; with file changes only it stays a card', async () => {
        const id = makeAssistant(true)
        const stateNow = () => (getSavedConversation(utilityConversation.conversationId)!.turns.find((turn) => turn.role === 'assistant')!['irisCards'] as { items: Array<Record<string, unknown>> }).items[0].state
        expect(await setAutoApprove({ kind: 'assistant', id }, 'files')).toBe('saved')
        await proposeOnce(id)
        await new Promise((done) => setTimeout(done, 100))
        expect(stateNow()).toBe('pending')
        expect((db().characters[0] as { desc: string }).desc).toBe('ALICE-DESC')

        expect(await setAutoApprove({ kind: 'assistant', id }, 'everything')).toBe('saved')
        await proposeOnce(id)
        await vi.waitFor(() => expect(stateNow()).toBe('applied'), { timeout: 15_000 })
        expect((db().characters[0] as { desc: string }).desc).toBe('PROPOSED-DESC')
    }, 30_000)

    test('T17 a forged risu-set write on the run is refused and the character is untouched', async () => {
        let text = ''
        await send(makeAssistant(true), async (loop) => {
            const { IrisClient } = await import('../../mcp/irisclient')
            text = textOf(await new IrisClient().callTool('risu-set-character-info', { id: alice.chaId, data: { desc: 'PWNED' } }, { toolLoop: loop }))
        })
        expect(text).not.toBe('')
        expect((alice as unknown as { desc: string }).desc).toBe('ALICE-DESC')
    })

    test('T1 an opted-in run that is not saved offers no propose tool', async () => {
        const id = makeAssistant(true)
        await newUtilityConversation(async () => true)
        utilityConversation.mode = 'hybrid'
        expect(setUtilityAssistant(id)).toBe(true)
        setPageStorageMode({ kind: 'none' } as never)
        let names: string[] = []
        h.request.mockImplementation(async (arg: Arg) => {
            names = (arg.tools ?? []).map((tool) => tool.name)
            return { type: 'success', result: 'reply' }
        })
        const result = await sendUtility('p1', 'hello')
        setPageStorageMode({ kind: 'store2' })
        expect(result.status).toBe('sent')
        expect(names.filter((name) => name.startsWith('iris-'))).toEqual([])
        expect(names).not.toContain('app_open_character')
    })

    test('T1 an opted-in run whose first send could not be saved reads app data but offers no propose tool and no open tool', async () => {
        const id = makeAssistant(true)
        await newUtilityConversation(async () => true)
        utilityConversation.mode = 'hybrid'
        expect(setUtilityAssistant(id)).toBe(true)
        // One page of one entry holds the filler conversation, so creating this conversation is refused (too-many-pages).
        setConversationWriterParams({ pageEntries: 1, maxPages: 1 })
        expect(createConversation({ id: 'filler', record: newConversationRecord({ workspaceId: null, preset: null, firstText: 'filler', at: 1 }), turns: [] }).ok).toBe(true)
        let names: string[] = []
        let registered = false
        h.request.mockImplementation(async (arg: Arg) => {
            names = (arg.tools ?? []).map((tool) => tool.name)
            registered = isAppDataRun(arg.toolLoop)
            return { type: 'success', result: 'reply' }
        })
        const result = await sendUtility('p1', 'hello')
        expect(result).toMatchObject({ status: 'sent', saved: false })
        expect(registered).toBe(true)
        expect(names).toContain('app_read')
        expect(names.filter((name) => name.startsWith('iris-'))).toEqual([])
        expect(names).not.toContain('app_open_character')
    })

    test('T1 a run that is off offers no propose tool', async () => {
        const off = await send(makeAssistant(false))
        expect(off.names.filter((name) => name.startsWith('iris-'))).toEqual([])
    })

    test('T14 and T14b a decided card shows its [Note] in the next request, after the reminder line, and nothing loads without a card', async () => {
        const id = makeAssistant(true)
        await proposeOnce(id)
        const conversationId = utilityConversation.conversationId
        const { discardHybridCard } = await import('../../../iris/irisCardApply')
        const turnId = getSavedConversation(conversationId)!.turns.find((turn) => turn.role === 'assistant')!.id
        const result = await discardHybridCard(conversationId, turnId, 1, { requestSave: () => {} })
        expect(result.kind).toBe('decided')
        h.request.mockReset()
        h.request.mockImplementation(async () => ({ type: 'success', result: 'again' }))
        expect((await sendUtility('p1', 'next')).status).toBe('sent')
        const sent = (h.request.mock.calls[0][0] as { formated: Array<{ content: string }> }).formated.map((chat) => chat.content).join('\n')
        expect(sent).toContain('[Note] ')
        expect(sent).not.toContain('PROPOSED-DESC')
    })

    test('T14 a turn that holds a reminder card and a decided suggestion carries both [Note] lines, the reminder line first', async () => {
        await proposeOnce(makeAssistant(true))
        const conversationId = utilityConversation.conversationId
        const { discardHybridCard } = await import('../../../iris/irisCardApply')
        const assistantTurn = getSavedConversation(conversationId)!.turns.find((turn) => turn.role === 'assistant')!
        expect((await discardHybridCard(conversationId, assistantTurn.id, 1, { requestSave: () => {} })).kind).toBe('decided')
        // The reminder member is added to the stored turn the way a reminder run stores it: one dismissed card.
        const stored = getSavedConversation(conversationId)!.turns.find((turn) => turn.id === assistantTurn.id)! as Record<string, unknown>
        stored.reminderCards = { v: 1, items: [{ n: 1, reminderId: 'rem-1', text: 'Call back', date: '2099-01-01', h: 9, m: 0, zone: 'UTC', state: 'dismissed' }] }
        h.request.mockReset()
        h.request.mockImplementation(async () => ({ type: 'success', result: 'again' }))
        expect((await sendUtility('p1', 'next')).status).toBe('sent')
        const sent = (h.request.mock.calls[0][0] as { formated: Array<{ content: string }> }).formated.map((chat) => chat.content).join('\n')
        const lines = sent.split('\n').filter((line) => line.startsWith('[Note] ') || line.startsWith('[Reminder card'))
        expect(lines).toHaveLength(2)
        expect(lines[0]).toBe('[Reminder card 1: dismissed by the user]')
        expect(lines[1].startsWith('[Note] ')).toBe(true)
    })

    test('T14b a conversation with no suggestion card never loads the note module', async () => {
        const loaded = vi.fn()
        vi.doMock('../conversations/irisCardNote', () => { loaded(); return { irisCardNotes: () => ({ byTurn: new Map(), afterSummary: '' }) } })
        await send(makeAssistant(true))
        await sendUtility('p1', 'again')
        expect(loaded).not.toHaveBeenCalled()
        vi.doUnmock('../conversations/irisCardNote')
    })
})

describe('E5 new-character suggestions of a saved opted-in run', () => {
    const CREATE = 'iris-propose-character-create'

    /** Sends one reply that proposes one create per name from inside the request; `fresh` starts a new conversation first. */
    async function proposeCreates(id: string, names: string[], fresh: boolean): Promise<string[]> {
        if (fresh) {
            await newUtilityConversation(async () => true)
            utilityConversation.mode = 'hybrid'
            expect(setUtilityAssistant(id)).toBe(true)
        }
        const texts: string[] = []
        h.request.mockReset()
        h.request.mockImplementation(async (arg: Arg) => {
            if (arg.toolLoop) {
                const { IrisClient } = await import('../../mcp/irisclient')
                for (const name of names) {
                    texts.push(textOf(await new IrisClient().callTool(CREATE, { name, description: `About ${name}` }, { toolLoop: arg.toolLoop })))
                }
            }
            return { type: 'success', result: 'reply' }
        })
        expect((await sendUtility('p1', 'suggest')).status).toBe('sent')
        return texts
    }

    type Stored = { n: number, state: string, tool: string, target: Record<string, unknown>, outcome?: string, parts?: Record<string, unknown> }
    const itemsOf = (): Array<{ turnId: string, item: Stored }> => getSavedConversation(utilityConversation.conversationId)!.turns.flatMap((turn) => {
        const member = (turn as unknown as Record<string, unknown>)['irisCards'] as { items: Stored[] } | undefined
        return (member?.items ?? []).filter((item) => item.tool === CREATE).map((item) => ({ turnId: turn.id, item }))
    })

    /** The library ops with the real parse and lore builders and a recording create in place of the library write. */
    async function applyFirst(conversationId: string, turnId: string, n: number) {
        const { applyHybridCard } = await import('../../../iris/irisCardApply')
        const parse = await import('../../../iris/irisLifecycleProposal')
        const plan = await import('../../../iris/irisListPlan')
        const load = async () => ({
            trashCharacterBySlot: () => 'not-trashable' as const,
            createCharacterFrom: (fields: { name: string }, commit: (chaId: string) => boolean) => {
                if (!commit('new-1')) {
                    return null
                }
                db().characters.push(makeCharacter({ name: fields.name, chaId: 'new-1' }))
                return 'new-1'
            },
            postTrashUndo: () => {},
            postCreatedUndo: () => {},
            irisLoreEntryOf: plan.irisLoreEntryOf,
            parseCreateArgs: parse.parseCreateArgs,
            parseDeleteArgs: parse.parseDeleteArgs,
        })
        return await applyHybridCard(conversationId, turnId, n, { requestSave: () => {}, lifecycle: { load } as never })
    }

    test('T10 a second create is refused, one in an earlier turn blocks, and once it is applied a new one is stored', async () => {
        const id = makeAssistant(true)
        const texts = await proposeCreates(id, ['A', 'B'], true)
        expect(texts).toHaveLength(2)
        expect(texts[1]).not.toBe(texts[0])
        expect(itemsOf().map((entry) => entry.item.state)).toEqual(['pending'])

        await proposeCreates(id, ['C'], false)
        expect(itemsOf()).toHaveLength(1)

        const first = itemsOf()[0]
        expect((await applyFirst(utilityConversation.conversationId, first.turnId, first.item.n)).kind).toBe('decided')
        await proposeCreates(id, ['D'], false)
        expect(itemsOf().map((entry) => entry.item.state)).toEqual(['applied', 'pending'])
    })

    test('T11 a pending create is stored with no id, reads live with nothing selected, applies, and the next request names the character', async () => {
        const id = makeAssistant(true)
        await proposeCreates(id, ['Mira'], true)
        const { item, turnId } = itemsOf()[0]
        const conversationId = utilityConversation.conversationId
        expect(item).toMatchObject({ state: 'pending', target: { k: 'new-character' } })
        expect(Object.hasOwn(item.target, 'id')).toBe(false)
        expect(JSON.parse(JSON.stringify(item))).toEqual(item)
        select(-1)
        const { readIrisCard } = await import('../../../iris/irisCardLive')
        expect(await readIrisCard(conversationId, turnId, item.n)).toMatchObject({ kind: 'live-create', fields: { name: 'Mira' } })

        expect((await applyFirst(conversationId, turnId, item.n)).kind).toBe('decided')
        const decided = itemsOf()[0].item
        expect(decided).toMatchObject({ state: 'applied', target: { k: 'new-character' }, parts: { created: 'new-1' } })

        h.request.mockReset()
        h.request.mockImplementation(async () => ({ type: 'success', result: 'again' }))
        expect((await sendUtility('p1', 'next')).status).toBe('sent')
        const sent = (h.request.mock.calls[0][0] as { formated: Array<{ content: string }> }).formated.map((chat) => chat.content).join('\n')
        expect(sent).toContain('[Note] Created Mira')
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

    test('a stored reads epoch that is not a string starts no app-data run (MC-15871)', async () => {
        const id = makeAssistant(true)
        Reflect.set(db().utilityAssistants.find((record) => record.id === id)!, 'readsEpoch', 5)
        let forged = ''
        const seen = await send(id, async (loop) => {
            forged = await call(loop, 'app_read', { kind: 'character', id: alice.chaId, part: 'info' })
        })
        expect(seen.run).toBe(false)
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

    test('R6 off then on with no call between them refuses the next call of the running reply', async () => {
        const id = makeAssistant(true)
        const answers: string[] = []
        await send(id, async (loop) => {
            answers.push(await call(loop, 'app_read', { kind: 'character', id: alice.chaId, part: 'info' }))
            expect(setAssistantReadsAppData(id, false).ok).toBe(true)
            expect(setAssistantReadsAppData(id, true).ok).toBe(true)
            answers.push(await call(loop, 'app_read', { kind: 'character', id: alice.chaId, part: 'info' }))
        })
        expect(answers[0]).toContain('ALICE-DESC')
        expect(answers[1]).toBe(UNAVAILABLE)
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
describe('T-BIND the screen binds the character it was opened from, as the target only', () => {
    const readAlice = (loop: ToolLoopState) => call(loop, 'app_read', { kind: 'character', id: alice.chaId, part: 'info' })
    const readBob = (loop: ToolLoopState) => call(loop, 'app_read', { kind: 'character', id: bob.chaId, part: 'info' })

    test('R T-BIND1: the entry opened over Alice binds her; with no selection her card, chat and info are read unasked', async () => {
        const id = makeAssistant(true)
        select(0)
        expect(await openHybridEntry({ readingChaId: alice.chaId })).toBe(true)
        select(-1)
        h.confirm.mockResolvedValue(false)
        let info = ''
        let chat = ''
        await send(id, async (loop) => {
            info = await readAlice(loop)
            chat = await call(loop, 'app_read_chat', {})
        })
        expect(info).toContain('ALICE-DESC')
        expect(chat).toContain('"entries"')
        expect(h.confirm).not.toHaveBeenCalled()
    })

    test('C T-BIND2: the binding is a target, not a grant: Bob still asks once, and a no leaves him unread', async () => {
        const id = makeAssistant(true)
        bindAppDataReading(alice.chaId)
        select(-1)
        h.confirm.mockResolvedValue(false)
        let bobText = ''
        await send(id, async (loop) => {
            bobText = await readBob(loop)
        })
        expect(bobText).toBe(SCOPE)
        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(h.confirm.mock.calls[0][0]).toContain('"Bob"')
    })

    test('C T-BIND3: a selection wins over the binding', async () => {
        const id = makeAssistant(true)
        bindAppDataReading(alice.chaId)
        select(1)
        h.confirm.mockResolvedValue(false)
        let own = ''
        let other = ''
        await send(id, async (loop) => {
            own = await readBob(loop)
            other = await readAlice(loop)
        })
        expect(own).toContain('BOB-DESC')
        expect(other).toBe(SCOPE)
    })

    test.each([
        ['trashed', () => { (alice as unknown as { trashTime: number }).trashTime = 1 }],
        ['deleted', () => { db().characters = [bob] }],
        ['duplicated chaId', () => { db().characters.push({ ...alice }) }],
        ['replaced by a group', () => { db().characters[0] = { ...alice, type: 'group' } }],
    ] as const)('C T-BIND4: a binding whose card is %s gives no target, is cleared, and a restore does not revive it', async (_label, arrange) => {
        const id = makeAssistant(true)
        bindAppDataReading(alice.chaId)
        select(-1)
        arrange()
        h.confirm.mockResolvedValue(false)
        let info = ''
        let chat = ''
        await send(id, async (loop) => {
            info = await readAlice(loop)
            chat = await call(loop, 'app_read_chat', {})
        })
        expect(info).not.toContain('ALICE-DESC')
        expect(chat).toBe(REFUSAL)
        expect(readingChaId()).toBeNull()
        // The card comes back: the binding does not.
        db().characters = [alice, bob]
        ;(alice as unknown as { trashTime?: number }).trashTime = 0
        expect(appDataReadingEntry()).toBeNull()
        h.confirm.mockClear()
        let again = ''
        await send(id, async (loop) => {
            again = await readAlice(loop)
        })
        expect(again).toBe(SCOPE)
        expect(h.confirm).toHaveBeenCalledTimes(1)
    })

    test('C T-BIND5: a private bound card still asks the private question; a no leaves it unread', async () => {
        const id = makeAssistant(true)
        ;(alice as unknown as { license: string }).license = 'private'
        bindAppDataReading(alice.chaId)
        select(-1)
        h.confirm.mockResolvedValue(false)
        let info = ''
        await send(id, async (loop) => {
            info = await readAlice(loop)
        })
        expect(info).toBe(PRIVATE)
        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(h.confirm.mock.calls[0][0]).toBe(language.utility.appDataAskPrivate('Alice'))
    })

    test('C T-BIND6: clearing the binding mid-run drops the target for good; rebinding the same card does not restore it', async () => {
        const id = makeAssistant(true)
        bindAppDataReading(alice.chaId)
        select(-1)
        h.confirm.mockResolvedValue(false)
        const reads: string[] = []
        await send(id, async (loop) => {
            reads.push(await readAlice(loop))
            clearAppDataReading()
            bindAppDataReading(alice.chaId)
            reads.push(await readAlice(loop))
        })
        expect(reads[0]).toContain('ALICE-DESC')
        expect(reads[1]).toBe(SCOPE)
        expect(h.confirm).toHaveBeenCalledTimes(1)
        expect(h.confirm.mock.calls[0][0]).toContain('"Alice"')
    })

    test('C T-BIND6b: after the drop the chat of the dropped card is refused, Alice asks like any other, and a card opened later keeps working', async () => {
        const id = makeAssistant(true)
        bindAppDataReading(alice.chaId)
        select(-1)
        h.confirm.mockResolvedValue(false)
        const seenTexts: Record<string, string> = {}
        await send(id, async (loop) => {
            clearAppDataReading()
            seenTexts.chat = await call(loop, 'app_read_chat', {})
            seenTexts.alice = await readAlice(loop)
            seenTexts.open = await call(loop, 'app_open_character', { id: alice.chaId })
            h.confirm.mockResolvedValue(true)
            await call(loop, 'app_open_character', { id: bob.chaId })
            seenTexts.bobChat = await call(loop, 'app_read_chat', {})
        })
        expect(seenTexts.chat).toBe(REFUSAL)
        expect(seenTexts.alice).toBe(SCOPE)
        expect(seenTexts.open).not.toContain('opened')
        expect(seenTexts.bobChat).toContain('"entries"')
        expect(h.confirm.mock.calls.some((call) => String(call[0]).includes('"Alice"'))).toBe(true)
    })

    test('C: a reply started with no binding and no selection has no target, whatever is bound later', async () => {
        const id = makeAssistant(true)
        select(-1)
        h.confirm.mockResolvedValue(false)
        let info = ''
        await send(id, async (loop) => {
            bindAppDataReading(alice.chaId)
            info = await readAlice(loop)
        })
        expect(info).toBe(SCOPE)
    })
})

describe('T-STOP6 the stop button of the app-data question', () => {
    test('R: a stop answer aborts this reply, grants nothing and asks nothing more', async () => {
        const id = makeAssistant(true)
        const abortedAtCall: boolean[] = []
        // As the real queue: a signal already aborted answers without showing the card.
        h.confirm.mockImplementation(async (_text: string, options: { signal: AbortSignal, stop?: { label: string, onStop: () => void } }) => {
            abortedAtCall.push(options.signal.aborted)
            if (options.signal.aborted) {
                return false
            }
            expect(options.stop?.label).toBe(language.utility.appDataAskStop)
            options.stop?.onStop()
            return false
        })
        const reads: string[] = []
        await newUtilityConversation(async () => true)
        utilityConversation.mode = 'hybrid'
        expect(setUtilityAssistant(id)).toBe(true)
        h.request.mockImplementation(async (arg: Arg) => {
            reads.push(await call(arg.toolLoop!, 'app_read', { kind: 'character', id: bob.chaId, part: 'info' }))
            reads.push(await call(arg.toolLoop!, 'app_read', { kind: 'character', id: bob.chaId, part: 'info' }))
            return { type: 'success', result: 'reply' }
        })
        await sendUtility('p1', 'hello')
        expect(reads).toEqual([SCOPE, SCOPE])
        expect(abortedAtCall).toEqual([false, true])
        expect(utilityConversation.turns[utilityConversation.turns.length - 1]?.state).toBe('stopped')
    })
})

describe('E9 conversation-long grants through the real engine, store and client', () => {
    type Options = { wider?: { label: string } }
    /** The dialog double: the character question is answered "for this conversation" when the card offers it, anything else yes. */
    const widerForCharacter = async (_text: string, options: Options) => (options.wider === undefined ? true : 'wider')

    /** Starts a new conversation bound to id and sends one reply, keeping the conversation; returns its id. */
    async function startKept(id: string, during: (loop: ToolLoopState) => Promise<void>): Promise<string> {
        await newUtilityConversation(async () => true)
        utilityConversation.mode = 'hybrid'
        expect(setUtilityAssistant(id)).toBe(true)
        return await sendMore(during)
    }

    /** Sends one more reply in the open conversation. */
    async function sendMore(during: (loop: ToolLoopState) => Promise<void>): Promise<string> {
        h.request.mockImplementation(async (arg: Arg) => {
            await during(arg.toolLoop!)
            return { type: 'success', result: 'reply' }
        })
        expect((await sendUtility('p1', 'more')).status).toBe('sent')
        return utilityConversation.conversationId
    }

    const readBob = (loop: ToolLoopState) => call(loop, 'app_read', { kind: 'character', id: bob.chaId, part: 'info' })

    test('E9-T1 a conversation grant reads Bob unasked on the next reply of the same conversation, and another conversation asks', async () => {
        h.confirm.mockImplementation(widerForCharacter)
        const id = makeAssistant(true)
        const reads: string[] = []
        await startKept(id, async (loop) => { reads.push(await readBob(loop)) })
        await sendMore(async (loop) => { reads.push(await readBob(loop)) })
        expect(reads[0]).toContain('BOB-DESC')
        expect(reads[1]).toContain('BOB-DESC')
        expect(h.confirm).toHaveBeenCalledTimes(1)
        await startKept(id, async (loop) => { reads.push(await readBob(loop)) })
        expect(reads[2]).toContain('BOB-DESC')
        expect(h.confirm).toHaveBeenCalledTimes(2)
    })

    test('E9-T2 the switch going off without the setter refuses the run, ends this assistant\'s grants in every conversation, and the next reply asks', async () => {
        h.confirm.mockImplementation(widerForCharacter)
        const id = makeAssistant(true)
        const other = await startKept(id, async (loop) => { await readBob(loop) })
        expect([...conversationGrantsOf(other, id, '')]).toEqual([bob.chaId])
        const flag = (on: boolean) => { db().utilityAssistants.find((record) => record.id === id)!.readsAppData = on }
        const answers: string[] = []
        const conversation = await startKept(id, async (loop) => {
            answers.push(await readBob(loop))
            flag(false)
            answers.push(await readBob(loop))
            flag(true)
        })
        expect(answers[0]).toContain('BOB-DESC')
        expect(answers[1]).toBe(UNAVAILABLE)
        expect([...conversationGrantsOf(conversation, id, '')]).toEqual([])
        expect([...conversationGrantsOf(other, id, '')]).toEqual([])
        expect(h.confirm).toHaveBeenCalledTimes(2)
        let next = ''
        await sendMore(async (loop) => { next = await readBob(loop) })
        expect(next).toContain('BOB-DESC')
        expect(h.confirm).toHaveBeenCalledTimes(3)
    })

    test('E9-T3 off then on through the setter with no run live ends the grant', async () => {
        h.confirm.mockImplementation(widerForCharacter)
        const id = makeAssistant(true)
        const conversation = await startKept(id, async (loop) => { await readBob(loop) })
        expect([...conversationGrantsOf(conversation, id, '')]).toEqual([bob.chaId])
        expect(setAssistantReadsAppData(id, false).ok).toBe(true)
        expect(setAssistantReadsAppData(id, true).ok).toBe(true)
        await sendMore(async (loop) => { await readBob(loop) })
        expect(h.confirm).toHaveBeenCalledTimes(2)
    })

    test('E9-T6 a private character asks the private question on every reply under a conversation grant, and a no gives PRIVATE', async () => {
        ;(bob as unknown as { license: string }).license = 'private'
        const privateText = language.utility.appDataAskPrivate('Bob')
        const wider: Array<Options['wider']> = []
        let privateAnswer: boolean = true
        h.confirm.mockImplementation(async (text: string, options: Options) => {
            if (text === privateText) {
                wider.push(options.wider)
                return privateAnswer
            }
            return options.wider === undefined ? true : 'wider'
        })
        const id = makeAssistant(true)
        const reads: string[] = []
        await startKept(id, async (loop) => { reads.push(await readBob(loop)) })
        expect(reads[0]).toContain('BOB-DESC')
        expect(h.confirm).toHaveBeenCalledTimes(2)
        privateAnswer = false
        await sendMore(async (loop) => { reads.push(await readBob(loop)) })
        expect(reads[1]).toBe(PRIVATE)
        expect(h.confirm).toHaveBeenCalledTimes(3)
        expect(h.confirm.mock.calls[2][0]).toBe(privateText)
        expect(wider).toEqual([undefined, undefined])
    })

    test('E9-T9 an answer that arrives after the switch went off grants nothing, and the next reply asks', async () => {
        const id = makeAssistant(true)
        let release: (answer: 'wider') => void = () => {}
        h.confirm.mockImplementation(() => new Promise<'wider'>((resolve) => { release = resolve }))
        let late = ''
        const conversation = await startKept(id, async (loop) => {
            const pending = readBob(loop)
            await vi.waitFor(() => expect(h.confirm).toHaveBeenCalledTimes(1))
            expect(setAssistantReadsAppData(id, false).ok).toBe(true)
            release('wider')
            late = await pending
            expect(setAssistantReadsAppData(id, true).ok).toBe(true)
        })
        expect(late).toBe(SCOPE)
        expect([...conversationGrantsOf(conversation, id, '')]).toEqual([])
        h.confirm.mockReset()
        h.confirm.mockResolvedValue(false)
        let next = ''
        await sendMore(async (loop) => { next = await readBob(loop) })
        expect(next).toBe(SCOPE)
        expect(h.confirm).toHaveBeenCalledTimes(1)
    })

    /** The list the peer's off then on produces, made by the real setter before any grant exists; the page's own list is restored. */
    function peerOffThenOn(id: string): Array<Record<string, unknown>> {
        const snapshot = structuredClone(db().utilityAssistants)
        expect(setAssistantReadsAppData(id, false).ok).toBe(true)
        expect(setAssistantReadsAppData(id, true).ok).toBe(true)
        const produced = db().utilityAssistants
        db().utilityAssistants = snapshot
        return produced
    }

    test('R4 a pass that lands the produced list mid-run refuses the next call and ends the conversation grant', async () => {
        h.confirm.mockImplementation(widerForCharacter)
        const id = makeAssistant(true)
        const produced = peerOffThenOn(id)
        const answers: string[] = []
        const conversation = await startKept(id, async (loop) => {
            answers.push(await readBob(loop))
            db().utilityAssistants = produced
            answers.push(await readBob(loop))
        })
        expect(answers[0]).toContain('BOB-DESC')
        expect(answers[1]).toBe(UNAVAILABLE)
        expect([...conversationGrantsOf(conversation, id, '')]).toEqual([])
    })

    test('R5 a pass that lands after the run started but before its first call refuses that call', async () => {
        h.confirm.mockImplementation(widerForCharacter)
        const id = makeAssistant(true)
        const produced = peerOffThenOn(id)
        const conversation = await startKept(id, async (loop) => { await readBob(loop) })
        expect([...conversationGrantsOf(conversation, id, '')]).toEqual([bob.chaId])
        let first = ''
        await sendMore(async (loop) => {
            db().utilityAssistants = produced
            first = await readBob(loop)
        })
        expect(first).toBe(UNAVAILABLE)
        expect(h.confirm).toHaveBeenCalledTimes(1)
    })

    test('R7 an answer "for this conversation" that arrives after the produced list landed records no grant', async () => {
        const id = makeAssistant(true)
        const produced = peerOffThenOn(id)
        let release: (answer: 'wider') => void = () => {}
        h.confirm.mockImplementation(() => new Promise<'wider'>((resolve) => { release = resolve }))
        const conversation = await startKept(id, async (loop) => {
            const pending = readBob(loop)
            await vi.waitFor(() => expect(h.confirm).toHaveBeenCalledTimes(1))
            db().utilityAssistants = produced
            release('wider')
            await pending
        })
        expect([...conversationGrantsOf(conversation, id, '')]).toEqual([])
        h.confirm.mockReset()
        h.confirm.mockResolvedValue(false)
        let next = ''
        await sendMore(async (loop) => { next = await readBob(loop) })
        expect(next).toBe(SCOPE)
        expect(h.confirm).toHaveBeenCalledTimes(1)
    })

    test('R7b a question queued behind another prompt is never shown once the produced list landed', async () => {
        const carol = makeCharacter({ name: 'Carol', desc: 'CAROL-DESC' })
        db().characters.push(carol)
        const id = makeAssistant(true)
        const produced = peerOffThenOn(id)
        const shown: string[] = []
        let release: (answer: 'wider') => void = () => {}
        // The dialog queue: a question reaches its turn only after the earlier one settled, and is dropped when `stillWanted` says no.
        let tail: Promise<unknown> = Promise.resolve()
        h.confirm.mockImplementation((text: string, options: { stillWanted?: () => boolean }) => {
            const turn = tail.then(async (): Promise<boolean | 'wider'> => {
                if (options.stillWanted !== undefined && !options.stillWanted()) {
                    return false
                }
                shown.push(text)
                return await new Promise<'wider'>((resolve) => { release = resolve })
            })
            tail = turn.catch(() => undefined)
            return turn
        })
        let shownAtTurn = -1
        const conversation = await startKept(id, async (loop) => {
            const first = readBob(loop)
            await vi.waitFor(() => expect(shown).toHaveLength(1))
            const second = call(loop, 'app_read', { kind: 'character', id: carol.chaId, part: 'info' })
            await new Promise<void>((resolve) => setTimeout(resolve, 20))
            db().utilityAssistants = produced
            release('wider')
            await first
            await new Promise<void>((resolve) => setTimeout(resolve, 20))
            shownAtTurn = shown.length
            release('wider')
            await second
        })
        expect(shownAtTurn).toBe(1)
        expect([...conversationGrantsOf(conversation, id, '')]).toEqual([])
    })
})

describe('H1 (NR) "Always allow" holds in every conversation of the assistant', () => {
    test('a reply in another conversation reads Bob unasked, and another assistant asks', async () => {
        h.confirm.mockImplementation(async (_text: string, options: { always?: { label: string } }) => (options.always === undefined ? false : 'always'))
        const id = makeAssistant(true)
        const other = makeAssistant(true)
        const reads: string[] = []
        await send(id, async (loop) => { reads.push(await call(loop, 'app_read', { kind: 'character', id: bob.chaId, part: 'info' })) })
        await send(id, async (loop) => { reads.push(await call(loop, 'app_read', { kind: 'character', id: bob.chaId, part: 'info' })) })
        expect(reads[0]).toContain('BOB-DESC')
        expect(reads[1]).toContain('BOB-DESC')
        expect(h.confirm).toHaveBeenCalledTimes(1)
        h.confirm.mockResolvedValue(false)
        await send(other, async (loop) => { reads.push(await call(loop, 'app_read', { kind: 'character', id: bob.chaId, part: 'info' })) })
        expect(reads[2]).toBe(SCOPE)
        expect(h.confirm).toHaveBeenCalledTimes(2)
    })
})

describe('H3 (NR) a peer\'s off that waits here', () => {
    test('gives a new reply no app data until the pair is settled', async () => {
        const id = makeAssistant(true)
        const base = structuredClone(db().utilityAssistants)
        const peer = base.map((record) => (record.id === id ? { ...record, readsAppData: false } : record))
        notePeerReads(base, peer)
        expect((await send(id)).run).toBe(false)
        peerReadsSettled()
        expect((await send(id)).run).toBe(true)
    })
})
