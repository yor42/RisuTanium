// @vitest-environment jsdom

/**
 * A Utility task preset's connection pin and sampler overrides, from the preset to the request. REAL: the conversation
 * engine, the preset resolver and the pin judgement. MOCKED: the model request (a spy that reads its argument), the
 * context window, the tokenizer, `DBState` and the save request.
 *
 * RR = regression reproducer (red without the pin seam), CG = compatibility guard (passes before and after).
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
import { delegateSinkOf } from '../../mcp/delegateSink'
import { toPlainJson } from '../../../storage/store2/codec/normalize'
import { setSubTasksEnabled } from '../subTasksPref.svelte'
import { resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import {
    compactUtilityNow, getUtilityCompaction, newUtilityConversation, sendUtility, setUtilityPrompts, utilityConversation, utilitySelection,
} from '../utilityConversation.svelte'
import { expectScopedRequests } from './requestScopeCheck'

type Arg = Record<string, unknown> & { formated: Array<{ role: string, content: string }> }
type Db = Record<string, unknown> & { taskPresets: Array<Record<string, unknown>>, connections: Array<Record<string, unknown>> }
const db = () => DBState.db as unknown as Db
const saveNow = vi.fn()

const conn = { id: 'conn-1', name: 'Proxy', provider: 'reverse_proxy', key: 'sk-test-AAAA', url: 'https://p.invalid/v1/chat/completions' }

function seedDb(preset: Record<string, unknown> = {}): void {
    ;(DBState as unknown as { db: unknown }).db = {
        customAPIFormat: LLMFormat.OpenAICompatible,
        customProxyRequestModel: 'global-model',
        useInstructPrompt: false,
        maxContext: 200_000,
        connections: [conn],
        taskPresets: [{ id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'reverse_proxy', ...preset }],
        utilityWorkspaces: [],
    }
}

const prompts = { confirmDeleteOldest: vi.fn(async () => true), confirmCap: vi.fn(async () => false) }

beforeEach(async () => {
    utilityConversation.mode = 'utility'
    utilityConversation.runId = null
    utilityConversation.preparing = false
    h.request.mockReset()
    h.limit.mockReset()
    h.limit.mockReturnValue(undefined)
    h.request.mockImplementation(async () => ({ type: 'success', result: 'reply' }))
    saveNow.mockReset()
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
    setUtilityPrompts(null)
    setConversationHooks(null)
    resetConversationWriter()
})

const firstArg = () => h.request.mock.calls[0][0] as Arg

describe('the request carries the preset pin and samplers', () => {
    test('T2.2 (RR): a pinned preset sends its pin, samplers and thinking overrides with no staticModel conflict', async () => {
        seedDb({ connectionId: 'conn-1', connectionLabel: 'Proxy', proxyRequestModel: 'm-x', proxyFormat: LLMFormat.Anthropic, topP: 0.3, thinkingType: 'budget', verbosity: 1 })

        expect((await sendUtility('p1', 'hello')).status).toBe('sent')

        const arg = firstArg()
        expect(arg.staticModel).toBe('reverse_proxy')
        expect(arg.connectionPin).toEqual({ presetId: 'p1', id: 'conn-1', proxyRequestModel: 'm-x', proxyFormat: LLMFormat.Anthropic })
        expect(arg.parameterOverrides).toEqual({ top_p: 0.3, verbosity: 1 })
        expect(arg.thinkingOverrides).toEqual({ thinkingType: 'budget' })
    })

    test('T2.2b (CG): an unpinned preset sends no pin value, even with samplers set', async () => {
        seedDb({ topP: 0.3 })

        await sendUtility('p1', 'hello')

        const arg = firstArg()
        expect(arg.connectionPin).toBeUndefined()
        expect(arg.parameterOverrides).toEqual({ top_p: 0.3 })
    })

    test('T2.3 (CG): a key holding undefined reads as no pin', async () => {
        seedDb({ connectionId: undefined })

        expect((await sendUtility('p1', 'hello')).status).toBe('sent')
        expect(firstArg().connectionPin).toBeUndefined()
    })

    test('T2.3b (RR, A12f): the resolver reads no pin from undefined, before and after a save round trip, and sends instead of refusing', async () => {
        const live = { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'reverse_proxy', connectionId: undefined, connectionLabel: undefined, proxyRequestModel: undefined }
        for (const preset of [live, toPlainJson(live) as Record<string, unknown>]) {
            h.request.mockClear()
            seedDb(preset)

            expect((await sendUtility('p1', 'hello')).status).toBe('sent')
            expect(firstArg().connectionPin).toBeUndefined()
        }
    })

    test('T2.14 (RR): the copy is taken once; the live preset changing after the send began does not alter that request', async () => {
        seedDb({ connectionId: 'conn-1' })
        h.request.mockImplementationOnce(async () => {
            db().taskPresets[0].connectionId = 'other'
            return { type: 'success', result: 'reply' }
        })

        await sendUtility('p1', 'hello')

        expect((firstArg().connectionPin as { id: string }).id).toBe('conn-1')
    })
})

describe('a delegate_task sub-request goes through the preset wrapper', () => {
    afterEach(() => { setSubTasksEnabled(false) })

    test('T2.12e (RR): the sink request carries the preset model and sampler and thinking overrides, and no caller can name them', async () => {
        seedDb({ model: 'gpt4o', topP: 0.5, thinkingType: 'off' })
        setSubTasksEnabled(true)

        expect((await sendUtility('p1', 'hello')).status).toBe('sent')
        const main = firstArg()
        const sink = delegateSinkOf(main.toolLoop as never)
        expect(sink).toBeDefined()
        h.request.mockClear()

        await sink!.request({ formated: [{ role: 'user', content: 'child task' }], bias: {} } as never, null)

        const child = firstArg()
        expect(child.staticModel).toBe('gpt4o')
        expect(child.parameterOverrides).toEqual({ top_p: 0.5 })
        expect(child.thinkingOverrides).toEqual({ thinkingType: 'off' })
        expect(child.connectionPin).toEqual(main.connectionPin)
        expect((child.formated as Array<{ content: string }>)[0].content).toBe('child task')
    })

    test('T2.12e (RR): a rest that tries to carry its own model or overrides is overwritten by the preset copy', async () => {
        seedDb({ model: 'gpt4o', topP: 0.5 })
        setSubTasksEnabled(true)
        await sendUtility('p1', 'hello')
        const sink = delegateSinkOf(firstArg().toolLoop as never)!
        h.request.mockClear()

        await sink.request({ formated: [], bias: {}, staticModel: 'claude-3-5-sonnet-latest', parameterOverrides: { top_p: 0.99 }, connectionPin: { presetId: 'x', id: 'other' } } as never, null)

        const child = firstArg()
        expect(child.staticModel).toBe('gpt4o')
        expect(child.parameterOverrides).toEqual({ top_p: 0.5 })
        expect(child.connectionPin).toBeUndefined()
    })
})

describe('a refused pin sends nothing and names the preset to fix', () => {
    async function refusal(preset: Record<string, unknown>, dbExtra: Record<string, unknown> = {}) {
        seedDb(preset)
        Object.assign(DBState.db as unknown as object, dbExtra)
        const out = await sendUtility('p1', 'hello')
        expect(h.request).not.toHaveBeenCalled()
        return out
    }

    test('T2.12 (RR): a removed connection (empty id) refuses as pin-missing', async () => {
        const out = await refusal({ connectionId: '', connectionLabel: 'Proxy' })
        expect(out).toMatchObject({ status: 'refused', reason: 'pin-missing', fixPresetId: 'p1' })
        expect(out.status === 'refused' && out.message).toContain('Proxy')
    })

    test('T2.12b (RR): a pin naming a connection that does not exist refuses as pin-missing', async () => {
        expect(await refusal({ connectionId: 'gone' })).toMatchObject({ status: 'refused', reason: 'pin-missing', fixPresetId: 'p1' })
    })

    test('T2.12c (RR): a pin on a model that cannot be pinned refuses as pin-mismatch', async () => {
        expect(await refusal({ connectionId: 'conn-1', model: 'gpt4o' })).toMatchObject({ status: 'refused', reason: 'pin-mismatch', fixPresetId: 'p1' })
    })

    test('T2.12d (RR): a pinned proxy whose own format is not pinnable refuses as pin-mismatch', async () => {
        expect(await refusal({ connectionId: 'conn-1', proxyFormat: LLMFormat.Ooba })).toMatchObject({ status: 'refused', reason: 'pin-mismatch', fixPresetId: 'p1' })
    })

    test('T2.12e (RR): a malformed pin value refuses as preset-damaged, never as no pin', async () => {
        for (const connectionId of [5, null, {}, true]) {
            expect(await refusal({ connectionId })).toMatchObject({ status: 'refused', reason: 'preset-damaged', fixPresetId: 'p1' })
        }
    })

    test('T2.12f (RR): an out-of-range sampler value refuses as preset-damaged', async () => {
        expect(await refusal({ topP: 7 })).toMatchObject({ status: 'refused', reason: 'preset-damaged', fixPresetId: 'p1' })
    })

    test('T2.12g (CG): a refusal that is not about the preset carries no fix target', async () => {
        const out = await refusal({ model: '' })
        expect(out).toMatchObject({ status: 'refused', reason: 'model-refused' })
        expect(out.status === 'refused' && 'fixPresetId' in out).toBe(false)
    })
})

describe('Compact now', () => {
    async function twoExchanges(): Promise<void> {
        for (const text of ['one', 'two']) {
            expect((await sendUtility('p1', text)).status).toBe('sent')
        }
        h.request.mockClear()
    }

    test('T2.16 (RR): the summary request carries the pin and the samplers of the preset', async () => {
        seedDb({ connectionId: 'conn-1', topP: 0.3 })
        await twoExchanges()

        expect(await compactUtilityNow('p1')).toBe('stored')

        const arg = firstArg()
        expect((arg.connectionPin as { id: string }).id).toBe('conn-1')
        expect(arg.parameterOverrides).toEqual({ top_p: 0.3 })
    })

    test('T2.18 (RR): a pin that has gone refuses Compact now, names the preset and sends nothing', async () => {
        seedDb({ connectionId: 'conn-1' })
        await twoExchanges()
        db().connections = []

        expect(await compactUtilityNow('p1')).toBe('refused')
        expect(h.request).not.toHaveBeenCalled()
        const view = getUtilityCompaction()
        expect(view.canCompactNow).toBe(false)
        expect(view.compactNowReason).toBe('pin')
        expect(view.refusal).toMatchObject({ presetId: 'p1' })
    })

    test('T2.19 (RR): a damaged preset names itself as the reason Compact now is off', async () => {
        seedDb({ connectionId: 'conn-1' })
        await twoExchanges()
        db().taskPresets[0].topP = 9

        const view = getUtilityCompaction()
        expect(view.compactNowReason).toBe('preset-damaged')
        expect(view.refusal).toMatchObject({ presetId: 'p1' })
    })

    test('T2.20 (CG): an unpinned healthy preset leaves Compact now on with no refusal', async () => {
        seedDb({})
        await twoExchanges()

        const view = getUtilityCompaction()
        expect(view.canCompactNow).toBe(true)
        expect(view.refusal).toBeNull()
    })
})
