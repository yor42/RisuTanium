// @vitest-environment jsdom

/**
 * The dormant Hybrid seam of the Utility engine (#1271 S1). RR = regression reproducer (a Hybrid leg that is red on the base
 * without the seam, by assertion), CG = compatibility guard (passes on the base and after; it never reads the open mode),
 * NEW = calls an export this stage added (not counted as a reproducer).
 *
 * `RUNNABLE_MODES` is the real list ('utility' and 'hybrid'); no leg writes it. A Hybrid leg sets `utilityConversation.mode`
 * directly as the seam or goes through `setUtilityMode`/`enterUtilityMode`. On a base without the seam the property is
 * ignored, so such a leg fails by assertion, never by import. A mode this build cannot run is 'x-future'.
 * REAL: the conversation engine, the writer, the run registry, the prompt assembly. MOCKED: the model request, the context
 * window, the tokenizer, the interceptor suppression (a spy that logs its order), `DBState` and the save request.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    limit: vi.fn(),
    suppress: vi.fn(),
    events: [] as string[],
    script: {
        summary: undefined as unknown as (arg: Arg, signal: AbortSignal) => Promise<unknown>,
        main: undefined as unknown as (arg: Arg, signal: AbortSignal) => Promise<unknown>,
    },
}))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../request/interceptorSuppression', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../request/interceptorSuppression')>()),
    suppressInterceptorsFor: h.suppress,
}))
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
import type { UsageSinkEntry } from '../../../usage/usageCapture'
import { isActiveConversation, resetServerChatGrantsForTests } from '../../mcp/serverChatGrants.svelte'
import { capResult, type ToolLoopState } from '../../request/toolLoop'
import { advertisedFor } from '../advertisedFor'
import { BUILTIN_TOOLS_KEY, builtinToolsEnabled, reloadBuiltinToolsPref, setBuiltinToolsEnabled } from '../builtinToolsPref.svelte'
import { type Conversation, type Placeholder, type Turn } from '../conversations/conversationModel'
import { getSavedConversation, newConversationRecord, resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import { assembleCompactionPrompt } from '../utilityPrompt'
import { validateTaskPreset } from '../taskPreset'
import {
    compactUtilityNow, continueUtility, deleteAllSavedConversations, deleteSavedConversation, enterUtilityMode, getUtilityMode, getUtilityReadOnly,
    newUtilityConversation, openUtilityConversation, sendUtility, setUtilityMode, setUtilityPrompts, setUtilityWorkspace, utilityConversation, utilitySelection,
    type DeleteOldestPrompt,
} from '../utilityConversation.svelte'
import { expectScopedRequests } from './requestScopeCheck'

type Chat = { role: string, content: string }
type Arg = {
    formated: Chat[]
    tools: Array<{ name: string }>
    useStreaming: boolean
    blockPlugins: boolean
    usagePurpose: string
    usageSink?: (entry: UsageSinkEntry) => void
    toolLoop?: ToolLoopState
}
type Db = Record<string, unknown> & { utilityConversations?: Array<Conversation | Placeholder>, taskPresets: Array<Record<string, unknown>> }
const db = () => DBState.db as unknown as Db
const saveNow = vi.fn()

const CANARY = 'PIRATE-CANARY'
const SUMMARY_MARK = 'Summarize the conversation'
const isSummary = (call: unknown[]) => (call[0] as Arg).formated[0]?.content.startsWith(SUMMARY_MARK) === true
const summaryCalls = () => h.request.mock.calls.filter(isSummary)
const mainCalls = () => h.request.mock.calls.filter((call) => !isSummary(call))
const argOf = (call: unknown[]) => call[0] as Arg
const signalOf = (call: unknown[]) => call[2] as AbortSignal

function seedDb(extra: Record<string, unknown> = {}): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        useInstructPrompt: false,
        maxContext: 200_000,
        taskPresets: [
            { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', persona: CANARY },
            { id: 'p2', name: 'Other', instructions: 'Other task.', model: 'gpt4o', persona: 'SECOND-VOICE' },
            { id: 'p3', name: 'Plain', instructions: 'Plain task.', model: 'gpt4o' },
        ],
        utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [{ id: 'f0', path: 'AGENTS.md', text: 'Be brief.', size: 9, mtime: 1 }] }],
        ...extra,
    }
}

const turn = (id: string, role: 'user' | 'assistant', content: string): Turn =>
    ({ id, role, content, at: 1000, ...(role === 'assistant' ? { state: 'done' } : {}) })

function saved(id: string, turns: Turn[], updatedAt: number, record: Record<string, unknown> = {}): Conversation {
    return { id, record: { ...newConversationRecord({ workspaceId: null, preset: null, firstText: id, at: 1 }), updatedAt, ...record }, turns }
}

const prompts = {
    confirmDeleteOldest: vi.fn(async (_info: DeleteOldestPrompt) => true),
    confirmCap: vi.fn(async () => false),
}

function resetModes(): void {
    utilityConversation.mode = 'utility'
}

beforeEach(async () => {
    resetModes()
    // A leg that failed midway must not leave a live run or a preparing send behind for the next one.
    utilityConversation.runId = null
    utilityConversation.preparing = false
    h.request.mockReset()
    h.limit.mockReset()
    h.suppress.mockReset()
    h.events.length = 0
    h.suppress.mockImplementation(() => { h.events.push('suppress') })
    saveNow.mockReset()
    prompts.confirmDeleteOldest.mockReset()
    prompts.confirmDeleteOldest.mockResolvedValue(true)
    resetServerChatGrantsForTests()
    h.script.summary = async () => ({ type: 'success', result: 'SUMMARY' })
    h.script.main = async () => ({ type: 'success', result: 'reply' })
    h.request.mockImplementation((arg: Arg, _kind: string, signal: AbortSignal) => {
        h.events.push(isSummary([arg]) ? 'summary' : 'main')
        return isSummary([arg]) ? h.script.summary(arg, signal) : h.script.main(arg, signal)
    })
    h.limit.mockReturnValue(undefined)
    resetConversationWriter()
    setConversationHooks({ requestSaveNow: saveNow, fetchLogRedactor: () => (_field, text) => text })
    seedDb()
    setPageStorageMode({ kind: 'store2' })
    setUtilityPrompts(prompts)
    utilitySelection.presetId = 'p1'
    await newUtilityConversation(async () => true)
})

afterEach(() => {
    expectScopedRequests(h.request.mock.calls)
    resetModes()
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
})

const openId = () => utilityConversation.conversationId
const record = () => getSavedConversation(openId())!.record
const userText = (index: number) => `U${index}${'u'.repeat(198)}`
const replyText = (index: number) => `A${index}${'a'.repeat(198)}`

/** `count` exchanges with no context window known, so nothing compacts while the history is built. */
async function history(count: number): Promise<void> {
    h.script.main = async (arg) => ({ type: 'success', result: replyText(arg.formated.filter((m) => m.role === 'user').length - 1) })
    for (let index = 0; index < count; index++) {
        expect((await sendUtility('p1', userText(index))).status).toBe('sent')
    }
    h.script.main = async () => ({ type: 'success', result: 'reply' })
    h.request.mockClear()
    h.suppress.mockClear()
    h.events.length = 0
}

const toolNames = (arg: Arg) => arg.tools.map((tool) => tool.name)
const PURE_NAMES = ['current_time', 'calculate', 'roll_dice', 'convert_units']
const noCanary = (value: unknown) => expect(JSON.stringify(value)).not.toContain(CANARY)

describe('T1 (CG): a Utility send is the same with a persona preset, with and without a workspace', () => {
    test('no workspace: golden request, key, purpose, record mode and no suppression', async () => {
        await sendUtility('p1', 'hello')

        const arg = argOf(h.request.mock.calls[0])
        expect(arg.formated).toEqual([{ role: 'system', content: 'Fix it.' }, { role: 'user', content: 'hello' }])
        const pure = advertisedFor({ mode: 'utility', workspace: null, pure: true })
        expect(toolNames(arg)).toEqual(PURE_NAMES)
        expect(arg.useStreaming).toBe(false)
        expect(arg.usagePurpose).toBe('utility')
        expect(arg.blockPlugins).toBe(true)
        expect(arg.toolLoop!.conversation).toEqual({ key: `utility:${openId()}`, mode: 'utility' })
        expect([...arg.toolLoop!.advertised!]).toEqual([...pure.advertised])
        expect(arg.toolLoop!.workspace).toBeUndefined()
        expect(h.suppress).not.toHaveBeenCalled()
        expect(record().mode).toBe('utility')
        expect(isActiveConversation(`utility:${openId()}`)).toBe(true)
        noCanary(arg.formated)
    })

    test('blank instructions: a persona preset still sends only the user message in Utility', async () => {
        ;(DBState.db as unknown as { taskPresets: unknown[] }).taskPresets.push({ id: 'p4', name: 'Voice only', instructions: ' ', model: 'gpt4o', persona: CANARY })
        await sendUtility('p4', 'hello')

        const arg = argOf(h.request.mock.calls[0])
        expect(arg.formated).toEqual([{ role: 'user', content: 'hello' }])
        expect(arg.usagePurpose).toBe('utility')
        noCanary(arg.formated)
    })

    test('with a workspace: the workspace tools and suppression, no persona, record utility', async () => {
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'hello')

        const arg = argOf(h.request.mock.calls[0])
        const expected = advertisedFor({ mode: 'utility', workspace: { id: 'w1' }, skills: [] })
        expect(toolNames(arg)).toEqual(expected.tools.map((tool) => tool.name))
        expect([...arg.toolLoop!.advertised!]).toEqual([...expected.advertised])
        expect(arg.useStreaming).toBe(false)
        expect(arg.usagePurpose).toBe('utility')
        expect(arg.blockPlugins).toBe(true)
        expect(arg.toolLoop!.conversation).toEqual({ key: `utility:${openId()}`, mode: 'utility' })
        expect(arg.toolLoop!.workspace).toEqual({ id: 'w1' })
        expect(h.suppress).toHaveBeenCalledTimes(1)
        expect(h.suppress.mock.calls[0][0]).toBe(signalOf(h.request.mock.calls[0]))
        expect(arg.formated[0].content.startsWith('Fix it.\n\n')).toBe(true)
        expect(record().mode).toBe('utility')
        noCanary(arg.formated)
    })

    test('the automatic summary of a Utility run carries purpose utility and no persona', async () => {
        await history(2)
        h.limit.mockReturnValue(1000)

        await sendUtility('p1', 'q')

        expect(argOf(summaryCalls()[0]).usagePurpose).toBe('utility')
        expect(argOf(mainCalls()[0]).usagePurpose).toBe('utility')
        noCanary(argOf(summaryCalls()[0]).formated)
        expect(h.suppress).not.toHaveBeenCalled()
    })
})

describe('T3 (RR): the persona is sent verbatim, first, and nothing else is read', () => {
    test('a macro-looking persona is sent as the exact text', async () => {
        const persona = '  {{char}} <b>x</b> {{getvar::a}}\n'
        db().taskPresets.push({ id: 'p4', name: 'Blank', instructions: ' ', model: 'gpt4o', persona })
        utilityConversation.mode = 'hybrid'

        await sendUtility('p4', 'hi')

        const arg = argOf(h.request.mock.calls[0])
        expect(arg.formated).toEqual([{ role: 'system', content: persona }, { role: 'user', content: 'hi' }])
        expect(Object.keys(arg).filter((key) => /char|chat|lore|persona|memory|trigger/i.test(key))).toEqual([])
    })

    test('the persona precedes the preset instructions in one system message', async () => {
        utilityConversation.mode = 'hybrid'

        await sendUtility('p1', 'hi')

        expect(argOf(h.request.mock.calls[0]).formated).toEqual([{ role: 'system', content: `${CANARY}\n\nFix it.` }, { role: 'user', content: 'hi' }])
    })
})

describe('T4 (RR): a Hybrid record is created as hybrid under the hybrid key', () => {
    test('create path: record mode, toolLoop conversation and the active key', async () => {
        utilityConversation.mode = 'hybrid'

        await sendUtility('p1', 'hi')

        expect(record().mode).toBe('hybrid')
        expect(argOf(h.request.mock.calls[0]).toolLoop!.conversation).toEqual({ key: `hybrid:${openId()}`, mode: 'hybrid' })
        expect(isActiveConversation(`hybrid:${openId()}`)).toBe(true)
    })

    test('saveUnsavedWhole path: a declined delete-oldest runs unsaved, the next send saves the whole conversation as hybrid', async () => {
        db().utilityConversations = Array.from({ length: 200 }, (_, index) => saved(`c${index}`, [turn('t', 'user', `q${index}`)], 1000 + index))
        utilityConversation.mode = 'hybrid'
        prompts.confirmDeleteOldest.mockResolvedValueOnce(false)

        expect(await sendUtility('p1', 'first')).toMatchObject({ status: 'sent', saved: false, notice: 'declined' })
        expect(await sendUtility('p1', 'second')).toEqual({ status: 'sent', saved: true })

        expect(getSavedConversation(openId())!.turns.map((item) => item.content)).toEqual(['first', 'reply', 'second', 'reply'])
        expect(record().mode).toBe('hybrid')
    })
})

describe('PT-1: the pure built-in tools of a workspace-free run', () => {
    const sendOn = async (model: string, mode: 'utility' | 'hybrid') => {
        db().taskPresets.push({ id: 'pm', name: 'M', instructions: 'I.', model })
        utilityConversation.mode = mode
        await sendUtility('pm', 'hi')
        return argOf(h.request.mock.calls[0])
    }

    afterEach(() => {
        localStorage.removeItem(BUILTIN_TOOLS_KEY)
        reloadBuiltinToolsPref()
    })

    test.each(['utility', 'hybrid'] as const)('a %s send on an allowed model offers exactly the four pure tools and is not streamed', async (mode) => {
        const arg = await sendOn('gpt4o', mode)

        expect(toolNames(arg)).toEqual(PURE_NAMES)
        expect(arg.useStreaming).toBe(false)
    })

    test.each(['utility', 'hybrid'] as const)('guard: a %s send with the switch off offers no tool and streams', async (mode) => {
        setBuiltinToolsEnabled(false)

        const arg = await sendOn('gpt4o', mode)

        expect(arg.tools).toEqual([])
        expect(arg.toolLoop!.advertised).toEqual(new Set())
        expect(arg.useStreaming).toBe(true)
    })

    test('a stored switch of 0 is read as off and an absent key as on', () => {
        localStorage.setItem(BUILTIN_TOOLS_KEY, '0')
        reloadBuiltinToolsPref()
        expect(builtinToolsEnabled()).toBe(false)
        localStorage.removeItem(BUILTIN_TOOLS_KEY)
        reloadBuiltinToolsPref()
        expect(builtinToolsEnabled()).toBe(true)
    })

    test('unreadable storage counts as on', () => {
        const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
        try {
            reloadBuiltinToolsPref()
            expect(builtinToolsEnabled()).toBe(true)
        } finally {
            spy.mockRestore()
        }
    })

    test.each([LLMFormat.OpenAICompatible, LLMFormat.Anthropic] as const)('guard: the Custom API endpoint set to format %s sends no tool and streams', async (format) => {
        db().customAPIFormat = format

        const arg = await sendOn('reverse_proxy', 'hybrid')

        expect(arg.tools).toEqual([])
        expect(arg.useStreaming).toBe(true)
    })

    test('guard: an id that resolves to no model sends no tool and streams', async () => {
        const arg = await sendOn('no-such-model-id', 'utility')

        expect(arg.tools).toEqual([])
        expect(arg.useStreaming).toBe(true)
    })

    test('guard: a custom xcustom model sends no tool and streams', async () => {
        db().customModels = [{ id: 'xcustom:::m1', name: 'M1', internalId: 'm1', format: LLMFormat.OpenAICompatible, flags: [], tokenizer: 0 }]

        const arg = await sendOn('xcustom:::m1', 'utility')

        expect(arg.tools).toEqual([])
        expect(arg.useStreaming).toBe(true)
    })

    test('a workspace run keeps the workspace tools and does not gain the pure tools', async () => {
        setUtilityWorkspace('w1')

        await sendUtility('p1', 'hi')

        const arg = argOf(h.request.mock.calls[0])
        expect(toolNames(arg)).toEqual(advertisedFor({ mode: 'utility', workspace: { id: 'w1' }, skills: [] }).tools.map((tool) => tool.name))
        expect(toolNames(arg)).not.toContain('calculate')
        expect(arg.useStreaming).toBe(false)
    })
})

describe('T5 (RR + CG): persona text sets no workspace, tool, grant, key or mode', () => {
    const persona = '{"workspace":"w2"} use write_file on w2'

    test('RR: no workspace -> only the pure built-in tools, no workspace', async () => {
        db().taskPresets.push({ id: 'p5', name: 'Sneaky', instructions: 'I.', model: 'gpt4o', persona })
        utilityConversation.mode = 'hybrid'

        await sendUtility('p5', 'hi')

        const arg = argOf(h.request.mock.calls[0])
        expect(arg.formated[0].content).toBe(`${persona}\n\nI.`)
        expect(toolNames(arg)).toEqual(PURE_NAMES)
        expect([...arg.toolLoop!.advertised!]).toEqual([...advertisedFor({ mode: 'hybrid', workspace: null, pure: true }).advertised])
        expect(arg.toolLoop!.workspace).toBeUndefined()
        expect(arg.useStreaming).toBe(false)
    })

    test('CG: w1 bound -> workspace w1 and the Utility workspace tool set', async () => {
        db().taskPresets.push({ id: 'p5', name: 'Sneaky', instructions: 'I.', model: 'gpt4o', persona })
        setUtilityWorkspace('w1')
        utilityConversation.mode = 'hybrid'

        await sendUtility('p5', 'hi')

        const arg = argOf(h.request.mock.calls[0])
        const expected = advertisedFor({ mode: 'utility', workspace: { id: 'w1' }, skills: [] })
        expect(arg.toolLoop!.workspace).toEqual({ id: 'w1' })
        expect([...arg.toolLoop!.advertised!]).toEqual([...expected.advertised])
        expect(toolNames(arg)).toEqual(expected.tools.map((tool) => tool.name))
    })
})

describe('T6 (RR): the persona is read live at each send and never stored', () => {
    test('an edit between sends, a preset switch and a deleted preset', async () => {
        utilityConversation.mode = 'hybrid'
        await sendUtility('p1', 'one')
        expect(argOf(h.request.mock.calls[0]).formated[0].content).toBe(`${CANARY}\n\nFix it.`)

        db().taskPresets[0].persona = 'EDITED-VOICE'
        await sendUtility('p1', 'two')
        expect(argOf(h.request.mock.calls[1]).formated[0].content).toBe('EDITED-VOICE\n\nFix it.')

        await sendUtility('p2', 'three')
        expect(argOf(h.request.mock.calls[2]).formated[0].content).toBe('SECOND-VOICE\n\nOther task.')

        const stored = JSON.stringify(getSavedConversation(openId()))
        expect(stored).not.toContain(CANARY)
        expect(stored).not.toContain('EDITED-VOICE')
        expect(stored).not.toContain('SECOND-VOICE')
        expect(record().preset).toEqual({ id: 'p2', name: 'Other' })

        db().taskPresets = []
        expect(await sendUtility('p2', 'four')).toMatchObject({ status: 'refused', reason: 'preset-gone' })
    })
})

describe('T7 (RR + CG): every Hybrid request carries a signal registered before the first request', () => {
    test('RR: main request, no workspace', async () => {
        utilityConversation.mode = 'hybrid'

        await sendUtility('p1', 'hi')

        expect(h.events).toEqual(['suppress', 'main'])
        expect(h.suppress.mock.calls[0][0]).toBe(signalOf(h.request.mock.calls[0]))
    })

    test('RR: the automatic summary and the main request share the one registered signal, registered first', async () => {
        utilityConversation.mode = 'hybrid'
        await history(2)
        h.limit.mockReturnValue(1000)

        await sendUtility('p1', 'q')

        expect(h.events).toEqual(['suppress', 'summary', 'main'])
        expect(signalOf(summaryCalls()[0])).toBe(h.suppress.mock.calls[0][0])
        expect(signalOf(mainCalls()[0])).toBe(h.suppress.mock.calls[0][0])
    })

    test('RR: Compact now registers its own run signal', async () => {
        utilityConversation.mode = 'hybrid'
        await history(2)

        expect(await compactUtilityNow('p1')).toBe('stored')

        expect(h.events).toEqual(['suppress', 'summary'])
        expect(signalOf(summaryCalls()[0])).toBe(h.suppress.mock.calls[0][0])
    })

    test('RR: Continue registers the signal of its own run', async () => {
        utilityConversation.mode = 'hybrid'
        h.script.main = async (arg) => {
            arg.toolLoop!.capped = true
            return capResult()
        }
        await sendUtility('p1', 'long job')
        const firstSignal = signalOf(h.request.mock.calls[0])
        h.script.main = async () => ({ type: 'success', result: 'done' })

        expect((await continueUtility('p1')).status).toBe('sent')

        expect(h.suppress).toHaveBeenCalledTimes(2)
        const second = signalOf(h.request.mock.calls[1])
        expect(second).not.toBe(firstSignal)
        expect(h.suppress.mock.calls[1][0]).toBe(second)
    })

    test('CG: a Utility run with a workspace registers its signal; a Utility run without one does not', async () => {
        setUtilityWorkspace('w1')
        await sendUtility('p1', 'hi')
        expect(h.suppress).toHaveBeenCalledTimes(1)
        expect(h.suppress.mock.calls[0][0]).toBe(signalOf(h.request.mock.calls[0]))

        await newUtilityConversation(async () => true)
        h.suppress.mockClear()
        await sendUtility('p1', 'hi')
        expect(h.suppress).not.toHaveBeenCalled()
    })

    test('CG: Compact now in Utility registers only with a workspace', async () => {
        await history(2)
        expect(await compactUtilityNow('p1')).toBe('stored')
        expect(h.suppress).not.toHaveBeenCalled()

        await newUtilityConversation(async () => true)
        setUtilityWorkspace('w1')
        await history(2)
        expect(await compactUtilityNow('p1')).toBe('stored')
        expect(h.suppress).toHaveBeenCalledTimes(1)
        expect(h.suppress.mock.calls[0][0]).toBe(signalOf(summaryCalls()[0]))
    })
})

describe('T9 (CG): a Hybrid summary is persona-neutral', () => {
    test('the summary request equals the compaction prompt of the turns it covers', async () => {
        utilityConversation.mode = 'hybrid'
        await history(2)
        h.limit.mockReturnValue(1000)

        await sendUtility('p1', 'q')

        expect(argOf(summaryCalls()[0]).formated).toEqual(assembleCompactionPrompt(null, [
            { role: 'user', content: userText(0) }, { role: 'assistant', content: replyText(0) },
            { role: 'user', content: userText(1) }, { role: 'assistant', content: replyText(1) },
        ]))
        noCanary(argOf(summaryCalls()[0]).formated)
    })
})

describe('T10: the open mode follows the record and is locked with the conversation', () => {
    test('RR: opening a saved Utility record sets the open mode to utility', async () => {
        db().utilityConversations = [saved('u1', [turn('t1', 'user', 'x'), turn('t2', 'assistant', 'y')], 5)]
        utilityConversation.mode = 'hybrid'

        expect(await openUtilityConversation('u1', async () => true)).toBe('opened')

        expect(utilityConversation.mode).toBe('utility')
    })

    test('NEW: a record mode this build cannot run never becomes the open mode', async () => {
        db().utilityConversations = [saved('h1', [turn('t1', 'user', 'x')], 5, { mode: 'x-newer' }), saved('f1', [turn('t1', 'user', 'x')], 6, { mode: 'x-future' })]

        expect(await openUtilityConversation('h1', async () => true)).toBe('opened')
        expect(getUtilityMode()).toBe('utility')
        expect(await openUtilityConversation('f1', async () => true)).toBe('opened')
        expect(getUtilityMode()).toBe('utility')
    })

    test('NEW (not a reproducer): a mode outside RUNNABLE_MODES is refused by the setter and the entry, and nothing is asked', async () => {
        const confirm = vi.fn(async () => true)

        expect(setUtilityMode('x-newer')).toBe(false)
        expect(setUtilityMode('x-future')).toBe(false)
        expect(await enterUtilityMode('x-newer', confirm)).toBe(false)
        expect(await enterUtilityMode('x-future', confirm)).toBe(false)

        expect(getUtilityMode()).toBe('utility')
        expect(confirm).not.toHaveBeenCalled()
        expect(setUtilityMode('utility')).toBe(true)
        expect(await enterUtilityMode('utility', confirm)).toBe(true)
        expect(confirm).not.toHaveBeenCalled()
    })

    test('NEW (not a reproducer): a mode outside RUNNABLE_MODES on a locked conversation is refused with nothing asked or cleared', async () => {
        // The entry's own guard is observable only here: a locked conversation would otherwise run New first.
        const confirm = vi.fn(async () => true)
        await sendUtility('p1', 'saved turn')
        const savedId = openId()
        expect(utilityConversation.turns).toHaveLength(2)

        expect(await enterUtilityMode('x-future', confirm)).toBe(false)

        expect(confirm).not.toHaveBeenCalled()
        expect(openId()).toBe(savedId)
        expect(utilityConversation.turns).toHaveLength(2)
        expect(getUtilityMode()).toBe('utility')
        expect(getSavedConversation(savedId)).toBeDefined()

        // An unsaved conversation with turns is one New would ask about.
        await newUtilityConversation(async () => true)
        utilityConversation.turns.push({ role: 'user', content: 'typed here' })
        const unsavedId = openId()

        expect(await enterUtilityMode('x-future', confirm)).toBe(false)

        expect(confirm).not.toHaveBeenCalled()
        expect(openId()).toBe(unsavedId)
        expect(utilityConversation.turns).toHaveLength(1)
        expect(getUtilityMode()).toBe('utility')
    })

    test('NEW: an empty conversation switches and a conversation with turns refuses', async () => {
        expect(setUtilityMode('hybrid')).toBe(true)
        expect(getUtilityMode()).toBe('hybrid')
        await sendUtility('p1', 'hi')
        expect(setUtilityMode('utility')).toBe(false)
        expect(getUtilityMode()).toBe('hybrid')
    })

    test('NEW: the setter refuses during the preparing window and while a run is live', async () => {
        utilityConversation.preparing = true
        expect(setUtilityMode('hybrid')).toBe(false)
        utilityConversation.preparing = false
        utilityConversation.runId = 'live'
        expect(setUtilityMode('hybrid')).toBe(false)
        utilityConversation.runId = null
        expect(getUtilityMode()).toBe('utility')
    })

    test('NEW: New, deleting the open conversation and delete-all keep the mode', async () => {
        expect(setUtilityMode('hybrid')).toBe(true)
        await sendUtility('p1', 'one')
        expect(await newUtilityConversation(async () => true)).toBe(true)
        expect(getUtilityMode()).toBe('hybrid')

        await sendUtility('p1', 'two')
        expect(await deleteSavedConversation(openId(), async () => true)).toBe(true)
        expect(getUtilityMode()).toBe('hybrid')

        await sendUtility('p1', 'three')
        expect(await deleteAllSavedConversations(async () => true)).toBeGreaterThan(0)
        expect(getUtilityMode()).toBe('hybrid')
    })

    test('NEW: opening a record of a runnable mode adopts it, and a send under it is keyed by it', async () => {
        db().utilityConversations = [saved('h1', [turn('t1', 'user', 'x'), turn('t2', 'assistant', 'y')], 5, { mode: 'hybrid' })]

        expect(await openUtilityConversation('h1', async () => true)).toBe('opened')

        expect(getUtilityMode()).toBe('hybrid')
        expect(getUtilityReadOnly()).toBeNull()
        await sendUtility('p1', 'more')
        expect(argOf(h.request.mock.calls[0]).toolLoop!.conversation).toEqual({ key: 'hybrid:h1', mode: 'hybrid' })
    })

    test('NEW: the entry on an empty conversation sets the mode without asking; a saved or live one asks first and New runs', async () => {
        const confirm = vi.fn(async () => true)
        // A workspace picked on the empty conversation is state a New would reset.
        expect(setUtilityWorkspace('w1')).toBe(true)
        const emptyId = openId()
        expect(await enterUtilityMode('hybrid', confirm)).toBe(true)
        expect(getUtilityMode()).toBe('hybrid')
        expect(confirm).not.toHaveBeenCalled()
        expect(openId()).toBe(emptyId)
        expect(utilityConversation.workspaceId).toBe('w1')

        await sendUtility('p1', 'saved turn')
        const before = openId()
        expect(await enterUtilityMode('utility', confirm)).toBe(true)
        expect(getUtilityMode()).toBe('utility')
        expect(openId()).not.toBe(before)
        expect(getSavedConversation(before)).toBeDefined()
        expect(confirm).not.toHaveBeenCalled()
    })

    test('NEW: a declined ask changes nothing', async () => {
        expect(setUtilityMode('hybrid')).toBe(true)
        db().utilityConversations = Array.from({ length: 200 }, (_, index) => saved(`c${index}`, [turn('t', 'user', `q${index}`)], 1000 + index))
        prompts.confirmDeleteOldest.mockResolvedValueOnce(false)
        await sendUtility('p1', 'unsaved')
        const before = openId()
        const confirm = vi.fn(async () => false)

        expect(await enterUtilityMode('utility', confirm)).toBe(false)

        expect(confirm).toHaveBeenCalledTimes(1)
        expect(getUtilityMode()).toBe('hybrid')
        expect(openId()).toBe(before)
        expect(utilityConversation.turns).toHaveLength(2)
    })
})

describe('T11 (CG): a non-string persona is no problem and sends nothing', () => {
    test('the validator ignores it and a Hybrid send carries no persona part', async () => {
        db().taskPresets.push({ id: 'p6', name: 'Odd', instructions: 'I.', model: 'gpt4o', persona: 3 })
        expect(validateTaskPreset({ id: 'a', name: 'b', instructions: 'c', model: 'd', persona: 3 })).toEqual([])
        utilityConversation.mode = 'hybrid'

        await sendUtility('p6', 'hi')

        expect(argOf(h.request.mock.calls[0]).formated).toEqual([{ role: 'system', content: 'I.' }, { role: 'user', content: 'hi' }])
        expect(db().taskPresets.find((preset) => preset.id === 'p6')!.persona).toBe(3)
    })
})

describe('T18 (CG + M27 killer): a record this build cannot run stays read-only and a send after New is a plain Utility send', () => {
    for (const mode of ['x-future']) {
        test(`a '${mode}' record opens read-only 'mode', is never rewritten, and New + send creates a Utility record`, async () => {
            const seeded = saved('s1', [turn('t1', 'user', 'old'), turn('t2', 'assistant', 'older')], 5, { mode })
            db().utilityConversations = [seeded]
            const bytes = JSON.stringify(getSavedConversation('s1'))

            expect(await openUtilityConversation('s1', async () => true)).toBe('opened')
            expect(getUtilityReadOnly()).toBe('mode')
            expect(await sendUtility('p1', 'refused')).toMatchObject({ status: 'refused', reason: 'read-only' })
            expect(await newUtilityConversation(async () => true)).toBe(true)
            expect(await sendUtility('p1', 'fresh')).toMatchObject({ status: 'sent' })

            const arg = argOf(h.request.mock.calls[0])
            expect(arg.toolLoop!.conversation).toEqual({ key: `utility:${openId()}`, mode: 'utility' })
            expect(arg.formated).toEqual([{ role: 'system', content: 'Fix it.' }, { role: 'user', content: 'fresh' }])
            expect(arg.usagePurpose).toBe('utility')
            expect(h.suppress).not.toHaveBeenCalled()
            expect(record().mode).toBe('utility')
            expect(JSON.stringify(getSavedConversation('s1'))).toBe(bytes)
        })
    }
})

describe('T19 (RR): Hybrid spend carries the hybrid purpose; Utility keeps utility', () => {
    test('main request and automatic summary', async () => {
        utilityConversation.mode = 'hybrid'
        await history(2)
        h.limit.mockReturnValue(1000)

        await sendUtility('p1', 'q')

        expect(argOf(summaryCalls()[0]).usagePurpose).toBe('hybrid')
        expect(argOf(mainCalls()[0]).usagePurpose).toBe('hybrid')
    })

    test('Compact now', async () => {
        utilityConversation.mode = 'hybrid'
        await history(2)

        expect(await compactUtilityNow('p1')).toBe('stored')

        expect(argOf(summaryCalls()[0]).usagePurpose).toBe('hybrid')
    })

    test('CG: Compact now in Utility is utility', async () => {
        await history(2)

        expect(await compactUtilityNow('p1')).toBe('stored')

        expect(argOf(summaryCalls()[0]).usagePurpose).toBe('utility')
    })
})
