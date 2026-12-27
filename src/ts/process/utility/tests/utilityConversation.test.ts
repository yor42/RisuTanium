/**
 * The Utility conversation: how a request's result becomes turns, the refusals, the page gate and New. The request
 * itself is a stub here; the request body is covered by `request/tests/utilityOverrides.test.ts`.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    request: vi.fn(),
    desktop: true,
    android: false,
    models: {} as Record<string, { id: string, format: number }>,
    clearMemo: vi.fn(),
    saveStopped: false,
}))

vi.mock('../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../storage/store2/saveLoop')>()),
    isSaveLoopStopped: () => h.saveStopped,
}))
vi.mock('../library/libraryRead', async (importOriginal) => ({ ...(await importOriginal<typeof import('../library/libraryRead')>()), clearLibraryReadMemo: h.clearMemo }))

vi.mock('../../request/request', () => ({ requestChatDataMain: h.request }))
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => h.desktop, isAndroidTransport: () => h.android }))
vi.mock('../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 } }))
vi.mock('../../../model/modellist', async () => {
    const types = await import('../../../model/types')
    return {
        LLMFormat: types.LLMFormat,
        getModelInfo: (id: string) => h.models[id] ?? { id, format: types.LLMFormat.OpenAICompatible },
        isResolvedModelId: (id: string) => id === 'gpt4o' || id in h.models,
    }
})

import { language } from '../../../../lang'
import { LLMFormat, LLMProvider } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { resetNodeRunnerGateForTests, setNodeRunnerGateForTests } from '../schedules/nodeRunnerGate'
import { DBState } from '../../../stores.svelte'
import { setBuiltinToolsEnabled } from '../builtinToolsPref.svelte'
import { addServerConversationGrant, hasServerConversationGrant, noteActiveConversation } from '../../mcp/serverChatGrants.svelte'
import { inFlightKinds, subscribeInFlight } from '../../inFlightWork'
import { advertisedToolKey, capResult, reportToolStep, toolCallStartOf, type ToolLoopState } from '../../request/toolLoop'
import { TOOL_ROUND_KEY } from '../../request/finishReason'
import { replyLineOf } from '../runActivity'
import { reminderSinkOf } from '../../mcp/reminderSink'
import { createAssistant } from '../assistants/assistantStore'
import { getSavedConversation, newConversationRecord, resetConversationWriter, setConversationHooks } from '../conversations/conversationStore'
import {
    continueUtility, deleteSavedConversation, newUtilityConversation, openUtilityConversation, quietLiveReply, reloadOpenConversation, resetSpeechEventsForTests, sendUtility, setUtilityAssistant, setUtilityPrompts,
    setUtilityWorkspace, stopUtility, subscribeFinalReplies, utilityAvailable, utilityConversation, utilityRefusal, type FinalReplyEvent, type SendResult,
} from '../utilityConversation.svelte'
import { setInTray } from '../../../desktopShell/trayState.svelte'
import { attachAutoReading, resetReadAloudForTests } from '../../../../lib/Utility/readAloudState.svelte'
import { onUtilityReplyEnd } from '../utilityReplyEnd'

type Db = { taskPresets?: Array<Record<string, unknown>>, customAPIFormat?: number, useInstructPrompt?: boolean, utilityConversations?: unknown[] }
const db = () => DBState.db as unknown as Db

function preset(extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { id: 'p1', name: 'Fixer', instructions: 'Fix it.', model: 'gpt4o', ...extra }
}

function lastTurn() {
    return utilityConversation.turns[utilityConversation.turns.length - 1]
}

function streamOf(chunks: Array<Record<string, string>>, hold?: Promise<void>): ReadableStream<Record<string, string>> {
    let index = 0
    return new ReadableStream({
        async pull(controller) {
            if (index < chunks.length) {
                controller.enqueue(chunks[index])
                index += 1
                return
            }
            if (hold) {
                await hold
            }
            controller.close()
        },
    })
}

// A prompt stub installed by one test never reaches the next, even when that test fails early.
afterEach(() => setUtilityPrompts(null))

beforeEach(async () => {
    h.request.mockReset()
    h.clearMemo.mockClear()
    h.desktop = true
    h.android = false
    h.saveStopped = false
    h.models = {}
    DBState.db = { taskPresets: [preset()], customAPIFormat: LLMFormat.OpenAICompatible, useInstructPrompt: false } as never
    setPageStorageMode({ kind: 'store2' })
    await newUtilityConversation(async () => true)
})

describe('result handling', () => {
    test('a success result is one assistant turn', async () => {
        h.request.mockResolvedValue({ type: 'success', result: 'fixed' })

        await sendUtility('p1', 'broken')

        expect(utilityConversation.turns).toEqual([
            { role: 'user', content: 'broken' },
            { role: 'assistant', content: 'fixed', state: 'done' },
        ])
        expect(utilityConversation.runId).toBeNull()
    })

    test('a streamed reply shows the cumulative text of the last chunk', async () => {
        h.request.mockResolvedValue({ type: 'streaming', result: streamOf([{ '0': 'fi' }, { '0': 'fixed' }]) })

        await sendUtility('p1', 'broken')

        expect(lastTurn()).toMatchObject({ content: 'fixed', state: 'done' })
    })

    test('a failed reply is left out of the next request', async () => {
        h.request.mockResolvedValue({ type: 'fail', result: 'boom' })
        await sendUtility('p1', 'first')
        h.request.mockResolvedValue({ type: 'success', result: 'ok' })

        await sendUtility('p1', 'second')

        expect(h.request.mock.calls[1][0].formated.map((message: { role: string }) => message.role)).toEqual(['system', 'user', 'user'])
    })

    test('stopping a streamed reply keeps the partial text and marks it stopped', async () => {
        let release: () => void = () => {}
        const hold = new Promise<void>((resolve) => { release = resolve })
        h.request.mockResolvedValue({ type: 'streaming', result: streamOf([{ '0': 'par' }], hold) })

        const sending = sendUtility('p1', 'broken')
        await vi.waitFor(() => expect(lastTurn().content).toBe('par'))
        stopUtility()
        await sending
        release()

        expect(lastTurn()).toMatchObject({ content: 'par', state: 'stopped' })
        expect(utilityConversation.runId).toBeNull()
    })

    test('a non-streamed reply that arrives after a stop is discarded and shown as stopped', async () => {
        let deliver: (value: unknown) => void = () => {}
        h.request.mockReturnValue(new Promise((resolve) => { deliver = resolve }))

        const sending = sendUtility('p1', 'broken')
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        stopUtility()
        deliver({ type: 'success', result: 'late text' })
        await sending

        expect(lastTurn()).toMatchObject({ content: '', state: 'stopped' })
    })

    test('a failure result is an inline failure on the turn', async () => {
        h.request.mockResolvedValue({ type: 'fail', result: 'rate limited' })

        await sendUtility('p1', 'broken')

        expect(lastTurn()).toMatchObject({ state: 'failed', error: 'rate limited' })
    })

    test('a multi-line result cannot be produced by a Utility request and is a failure', async () => {
        h.request.mockResolvedValue({ type: 'multiline', result: [['user', 'a']] })

        await sendUtility('p1', 'broken')

        expect(lastTurn().state).toBe('failed')
    })

    test('a throw becomes an inline failure with its message and frees the conversation', async () => {
        h.request.mockRejectedValue(new Error('separate parameters missing for x'))

        await sendUtility('p1', 'broken')

        expect(lastTurn()).toMatchObject({ state: 'failed', error: 'separate parameters missing for x' })
        expect(utilityConversation.runId).toBeNull()
    })

    test('a throw after a stop is shown as stopped', async () => {
        let fail: (error: Error) => void = () => {}
        h.request.mockReturnValue(new Promise((_resolve, reject) => { fail = reject }))

        const sending = sendUtility('p1', 'broken')
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        stopUtility()
        fail(new Error('aborted fetch'))
        await sending

        expect(lastTurn().state).toBe('stopped')
    })
})

describe('the request', () => {
    test('the request carries the preset snapshot, the pinned model and only the pure tools, no schema or extraction', async () => {
        db().taskPresets = [preset({ temperature: 0.4, maxTokens: 500, model: 'claude-x' })]
        h.models['claude-x'] = { id: 'claude-x', format: LLMFormat.Anthropic }
        h.request.mockResolvedValue({ type: 'success', result: 'ok' })

        await sendUtility('p1', 'text')

        const [arg, mode] = h.request.mock.calls[0]
        expect(mode).toBe('model')
        expect(arg).toMatchObject({
            formated: [{ role: 'system', content: 'Fix it.' }, { role: 'user', content: 'text' }],
            staticModel: 'claude-x',
            maxTokens: 500,
            temperatureOverride: 0.4,
            extractJson: '',
            noJsonSchema: true,
            noMultiGen: true,
        })
        expect(arg.blockPlugins).toBeUndefined()
        expect(arg.tools.map((tool: { name: string }) => tool.name)).toEqual(['current_time', 'calculate', 'roll_dice', 'convert_units', 'update_checklist'])
    })

    describe('a plugin model', () => {
        beforeEach(() => {
            h.models['plug'] = { id: 'plug', format: LLMFormat.Plugin }
            db().taskPresets = [preset({ model: 'plug' })]
            h.request.mockResolvedValue({ type: 'success', result: 'ok' })
        })

        afterEach(() => setBuiltinToolsEnabled(true))

        test('U1 R: with the built-in switch on the run offers no tool, streams, and says so with the shared notice text', async () => {
            await sendUtility('p1', 'text')

            const arg = h.request.mock.calls[0][0]
            expect(arg.tools).toEqual([])
            expect(arg.useStreaming).toBe(true)
            expect(arg.blockPlugins).toBeUndefined()
            expect(lastTurn()).toMatchObject({ state: 'done', content: 'ok' })
            expect(utilityConversation.serverNotices).toEqual([{ key: 'plugin-model-no-tools', text: language.pluginModelNoTools }])
        })

        test('U2 R: with the switch off, unbound and without a workspace, the run is the same and there is no notice', async () => {
            setBuiltinToolsEnabled(false)

            await sendUtility('p1', 'text')

            expect(h.request.mock.calls[0][0].tools).toEqual([])
            expect(lastTurn()).toMatchObject({ state: 'done', content: 'ok' })
            expect(utilityConversation.serverNotices).toEqual([])
        })
    })

    test('later sends carry the earlier turns', async () => {
        h.request.mockResolvedValue({ type: 'success', result: 'first answer' })
        await sendUtility('p1', 'first')
        h.request.mockResolvedValue({ type: 'success', result: 'second answer' })

        await sendUtility('p1', 'second')

        expect(h.request.mock.calls[1][0].formated).toEqual([
            { role: 'system', content: 'Fix it.' },
            { role: 'user', content: 'first' },
            { role: 'assistant', content: 'first answer' },
            { role: 'user', content: 'second' },
        ])
    })

    test('a send while a run is live is ignored', async () => {
        let deliver: (value: unknown) => void = () => {}
        h.request.mockReturnValue(new Promise((resolve) => { deliver = resolve }))
        const first = sendUtility('p1', 'one')
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())

        await sendUtility('p1', 'two')
        deliver({ type: 'success', result: 'ok' })
        await first

        expect(h.request).toHaveBeenCalledTimes(1)
        expect(utilityConversation.turns).toHaveLength(2)
    })
})

describe('refusals', () => {
    test('a preset that was deleted refuses the send, by name', async () => {
        h.request.mockResolvedValue({ type: 'success', result: 'ok' })
        await sendUtility('p1', 'hello')
        db().taskPresets = []

        const result = await sendUtility('p1', 'again')

        expect(result).toMatchObject({ status: 'refused', reason: 'preset-gone' })
        expect(result.status === 'refused' ? result.message : '').toContain('Fixer')
        expect(utilityConversation.turns).toHaveLength(2)
        expect(h.request).toHaveBeenCalledTimes(1)
    })

    test('the send uses the preset as it was when the send started', async () => {
        let deliver: (value: unknown) => void = () => {}
        h.request.mockReturnValue(new Promise((resolve) => { deliver = resolve }))
        const sending = sendUtility('p1', 'one')
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        db().taskPresets = []
        deliver({ type: 'success', result: 'ok' })
        await sending

        expect(lastTurn()).toMatchObject({ state: 'done', content: 'ok' })
    })

    test('formats outside the allowlist and a blank model are refused', () => {
        h.models['kobold-m'] = { id: 'kobold-m', format: LLMFormat.Kobold }
        const base = { customAPIFormat: LLMFormat.OpenAICompatible, useInstructPrompt: false }

        expect(utilityRefusal({ model: 'kobold-m' }, base)).not.toBeNull()
        expect(utilityRefusal({ model: '' }, base)).not.toBeNull()
        expect(utilityRefusal({ model: 'gpt4o' }, base)).toBeNull()
    })

    test('a registered plugin model is accepted and an unregistered plugin id is refused as not available', () => {
        h.models['pluginmodel:::a'] = { id: 'pluginmodel:::a', format: LLMFormat.Plugin }
        h.models['plugin-legacy'] = { id: 'plugin-legacy', format: LLMFormat.Plugin }
        const base = { customAPIFormat: LLMFormat.OpenAICompatible, useInstructPrompt: false }

        expect(utilityRefusal({ model: 'pluginmodel:::a' }, base)).toBeNull()
        expect(utilityRefusal({ model: 'plugin-legacy' }, base)).toBeNull()
        expect(utilityRefusal({ model: 'pluginmodel:::gone' }, base)).toBe(language.pluginProviderNotFound)
    })

    test('each allowlisted format is accepted', () => {
        for (const format of [LLMFormat.OpenAICompatible, LLMFormat.Anthropic, LLMFormat.GoogleCloud, LLMFormat.VertexAIGemini, LLMFormat.OpenAIResponseAPI, LLMFormat.AWSBedrockClaude, LLMFormat.Cohere]) {
            h.models['m'] = { id: 'm', format }
            expect(utilityRefusal({ model: 'm' }, { customAPIFormat: 0, useInstructPrompt: false })).toBeNull()
        }
    })

    test('a reverse proxy is judged by the configured API format, not by its catalog entry', () => {
        h.models['reverse_proxy'] = { id: 'reverse_proxy', format: LLMFormat.OpenAICompatible }

        expect(utilityRefusal({ model: 'reverse_proxy' }, { customAPIFormat: LLMFormat.Kobold, useInstructPrompt: false })).not.toBeNull()
        expect(utilityRefusal({ model: 'reverse_proxy' }, { customAPIFormat: LLMFormat.Anthropic, useInstructPrompt: false })).toBeNull()
    })

    test('OpenRouter with the instruct prompt on is refused and accepted with it off', () => {
        h.models['openrouter'] = { id: 'openrouter', format: LLMFormat.OpenAICompatible }

        expect(utilityRefusal({ model: 'openrouter' }, { customAPIFormat: 0, useInstructPrompt: true })).not.toBeNull()
        expect(utilityRefusal({ model: 'openrouter' }, { customAPIFormat: 0, useInstructPrompt: false })).toBeNull()
    })

    test('a send the model check refuses makes no request, adds no turn and returns the reason for the screen', async () => {
        h.models['kobold-m'] = { id: 'kobold-m', format: LLMFormat.Kobold }
        db().taskPresets = [preset({ model: 'kobold-m' })]

        const result = await sendUtility('p1', 'hello')

        expect(h.request).not.toHaveBeenCalled()
        expect(utilityConversation.turns).toEqual([])
        expect(result).toMatchObject({ status: 'refused', reason: 'model-refused' })
        expect(result.status === 'refused' && result.message).toBe(utilityRefusal({ model: 'kobold-m' }, { customAPIFormat: LLMFormat.OpenAICompatible, useInstructPrompt: false }))
    })

    test('a first send refused by the model check creates no saved conversation', async () => {
        db().taskPresets = [preset({ model: '' })]

        await sendUtility('p1', 'hello')

        expect(h.request).not.toHaveBeenCalled()
        expect(db().utilityConversations ?? []).toEqual([])
    })

    test('at the count limit a model-refused send asks no delete-oldest question and deletes nothing', async () => {
        const confirm = vi.fn(async () => true)
        setUtilityPrompts({ confirmDeleteOldest: confirm })
        ;(db() as Record<string, unknown>).utilityHistoryLimits = { count: 1 }
        db().utilityConversations = [{ id: 'old', record: newConversationRecord({ workspaceId: null, preset: null, firstText: 'old', at: 1 }), turns: [] }]
        db().taskPresets = [preset({ model: '' })]

        await sendUtility('p1', 'hello')

        expect(confirm).not.toHaveBeenCalled()
        expect((db().utilityConversations as Array<{ id: string }>).map((item) => item.id)).toEqual(['old'])
        setUtilityPrompts(null)
    })
})

describe('the page gate', () => {
    test('only the desktop or Android app on a store2 page may use Utility', () => {
        expect(utilityAvailable()).toBe(true)

        h.desktop = false
        h.android = true
        expect(utilityAvailable()).toBe(true)

        h.android = false
        expect(utilityAvailable()).toBe(false)

        h.desktop = true
        setPageStorageMode({ kind: 'unset' })
        expect(utilityAvailable()).toBe(false)
        setPageStorageMode({ kind: 'read-only', reason: 'too-new', source: 'manifest' } as never)
        expect(utilityAvailable()).toBe(false)
    })

    test('T4-14 a Node server page may use Utility with the runner gate closed or open, on a store2 page only', () => {
        const nodeGlobal = globalThis as typeof globalThis & { __NODE__?: boolean }
        h.desktop = false
        h.android = false
        nodeGlobal.__NODE__ = true
        try {
            setNodeRunnerGateForTests(false)
            expect(utilityAvailable()).toBe(true)
            setNodeRunnerGateForTests(true)
            expect(utilityAvailable()).toBe(true)
            setPageStorageMode({ kind: 'unset' })
            expect(utilityAvailable()).toBe(false)
        } finally {
            delete nodeGlobal.__NODE__
            resetNodeRunnerGateForTests()
        }
    })

    test('a send outside the gate makes no request', async () => {
        h.desktop = false
        h.android = false

        await sendUtility('p1', 'hello')

        expect(h.request).not.toHaveBeenCalled()
        expect(lastTurn().state).toBe('failed')
    })
})

describe('New', () => {
    test('a decline keeps the conversation and its live run', async () => {
        h.request.mockResolvedValue({ type: 'success', result: 'ok' })
        await sendUtility('p1', 'hello')
        // A saved conversation clears without asking; drop its stored copy so this one is unsaved and not empty.
        db().utilityConversations = []

        const cleared = await newUtilityConversation(async () => false)

        expect(cleared).toBe(false)
        expect(utilityConversation.turns).toHaveLength(2)
    })

    test('accepting ends a server allowed for the conversation; a decline keeps it (TS-6)', async () => {
        h.request.mockResolvedValue({ type: 'success', result: 'ok' })
        await sendUtility('p1', 'hello')
        // A saved conversation clears without asking; drop its stored copy so the decline below is asked.
        db().utilityConversations = []
        noteActiveConversation('utility:c1')
        expect(addServerConversationGrant('utility:c1', 'https://mcp.example.invalid/x')).toBe(true)

        await newUtilityConversation(async () => false)
        expect(hasServerConversationGrant('utility:c1', 'https://mcp.example.invalid/x')).toBe(true)

        await newUtilityConversation(async () => true)
        noteActiveConversation('utility:c1')
        expect(hasServerConversationGrant('utility:c1', 'https://mcp.example.invalid/x')).toBe(false)
    })

    test('an empty conversation clears without asking', async () => {
        const confirmDiscard = vi.fn(async () => false)

        expect(await newUtilityConversation(confirmDiscard)).toBe(true)
        expect(confirmDiscard).not.toHaveBeenCalled()
    })

    test('accepting aborts the live run, and its late text never reaches the new conversation', async () => {
        let signal: AbortSignal | undefined
        let deliver: (value: unknown) => void = () => {}
        h.request.mockImplementation((_arg: unknown, _mode: string, given: AbortSignal) => {
            signal = given
            return new Promise((resolve) => { deliver = resolve })
        })
        const sending = sendUtility('p1', 'hello')
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())

        const cleared = await newUtilityConversation(async () => true)
        deliver({ type: 'success', result: 'late text' })
        await sending

        expect(cleared).toBe(true)
        expect(signal?.aborted).toBe(true)
        expect(utilityConversation.turns).toEqual([])
        expect(utilityConversation.runId).toBeNull()
    })

    test('a new send may start as soon as New has aborted the old run', async () => {
        let deliver: (value: unknown) => void = () => {}
        h.request.mockReturnValueOnce(new Promise((resolve) => { deliver = resolve }))
        const old = sendUtility('p1', 'old')
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        await newUtilityConversation(async () => true)
        h.request.mockResolvedValue({ type: 'success', result: 'fresh' })

        await sendUtility('p1', 'new')
        deliver({ type: 'success', result: 'late' })
        await old

        expect(utilityConversation.turns).toEqual([
            { role: 'user', content: 'new' },
            { role: 'assistant', content: 'fresh', state: 'done' },
        ])
    })

    test('the old run unwinding late does not release the new run', async () => {
        let deliverOld: (value: unknown) => void = () => {}
        let deliverNew: (value: unknown) => void = () => {}
        h.request.mockReturnValueOnce(new Promise((resolve) => { deliverOld = resolve }))
        h.request.mockReturnValueOnce(new Promise((resolve) => { deliverNew = resolve }))
        const old = sendUtility('p1', 'old')
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        await newUtilityConversation(async () => true)
        const fresh = sendUtility('p1', 'new')
        await vi.waitFor(() => expect(utilityConversation.runId).not.toBeNull())
        const freshRun = utilityConversation.runId

        deliverOld({ type: 'success', result: 'late' })
        await old

        expect(utilityConversation.runId).toBe(freshRun)
        deliverNew({ type: 'success', result: 'fresh' })
        await fresh
        expect(utilityConversation.runId).toBeNull()
    })
})

describe('library skills in a run (#1267 S4)', () => {
    const HASH = 'a'.repeat(64)

    function seedWorkspaceWithSkill(): void {
        Object.assign(db(), {
            utilityWorkspaces: [{ id: 'w1', name: 'W', createdAt: 1, files: [], config: { v: 1, enabledSkills: [{ src: 'user', id: 'u1', hash: HASH, at: 1 }] } }],
            utilityLibrary: [{
                v: 1, id: 'u1', kind: 'skill', name: 'my-skill', description: 'Does the thing.', hash: HASH, bytes: 1, files: 1, importedAt: 1,
                source: { type: 'zip', name: 'x.zip' }, asset: `assets/sk-${HASH}.risuskill`,
            }],
        })
        expect(setUtilityWorkspace('w1')).toBe(true)
    }

    test('a workspace with an enabled library skill offers read_skill and lists the skill in the instructions', async () => {
        seedWorkspaceWithSkill()
        h.request.mockResolvedValue({ type: 'success', result: 'ok' })

        await sendUtility('p1', 'hello')

        const arg = h.request.mock.calls[0][0]
        expect(arg.tools.map((tool: { name: string }) => tool.name)).toContain('read_skill')
        expect([...arg.toolLoop.advertised]).toContain(advertisedToolKey('read_skill', 'internal:workspace'))
        expect(arg.formated[0].content).toContain('- my-skill: Does the thing.')
    })

    test('a stored agentsMd toggle that is off keeps AGENTS.md out of the run, while the library skill is still listed', async () => {
        seedWorkspaceWithSkill()
        const workspace = (db() as unknown as { utilityWorkspaces: Array<{ files: unknown[], config: Record<string, unknown> }> }).utilityWorkspaces[0]
        workspace.files = [{ id: 'f1', path: 'AGENTS.md', text: 'AGENTS-SENTINEL', size: 15, mtime: 1 }]
        h.request.mockResolvedValue({ type: 'success', result: 'ok' })

        await sendUtility('p1', 'hello')
        expect(h.request.mock.calls[0][0].formated[0].content).toContain('AGENTS-SENTINEL')

        workspace.config = { ...workspace.config, instructions: { agentsMd: false } }
        await sendUtility('p1', 'again')
        const content = h.request.mock.calls[1][0].formated[0].content
        expect(content).not.toContain('AGENTS-SENTINEL')
        expect(content).toContain('- my-skill: Does the thing.')
    })

    test('a workspace run clears the remembered library zip when it ends, after a success and after a failure', async () => {
        seedWorkspaceWithSkill()
        h.request.mockResolvedValue({ type: 'success', result: 'ok' })
        await sendUtility('p1', 'hello')
        // The run's end does not await the clear, so it lands once the reader module has loaded.
        await vi.waitFor(() => expect(h.clearMemo).toHaveBeenCalledTimes(1))

        h.request.mockRejectedValue(new Error('boom'))
        await sendUtility('p1', 'again')
        await vi.waitFor(() => expect(h.clearMemo).toHaveBeenCalledTimes(2))
    })
})

describe('no workspace (T20)', () => {
    test('a conversation without a workspace sends only the pure built-in tools, an advertised set of exactly them and a request that is not streamed', async () => {
        h.request.mockResolvedValue({ type: 'success', result: 'ok' })

        await sendUtility('p1', 'hello')

        const arg = h.request.mock.calls[0][0]
        expect(arg.tools.map((tool: { name: string }) => tool.name)).toEqual(['current_time', 'calculate', 'roll_dice', 'convert_units', 'update_checklist'])
        // The loop state exists with no workspace: the gate holds every call to the advertised pure tools.
        expect(arg.toolLoop?.workspace).toBeUndefined()
        expect(arg.toolLoop?.advertised).toEqual(new Set([...['current_time', 'calculate', 'roll_dice', 'convert_units'].map((name) => advertisedToolKey(name, 'internal:pure')), advertisedToolKey('update_checklist', 'internal:checklist')]))
        expect(arg.useStreaming).toBe(false)
        expect(arg.formated).toEqual([{ role: 'system', content: 'Fix it.' }, { role: 'user', content: 'hello' }])
        expect(utilityConversation.workspaceId).toBeNull()
    })

    test('guard: an id that resolves to no catalog or added model sends no tools and streams', async () => {
        db().taskPresets = [preset({ model: 'unlisted-model' })]
        h.request.mockResolvedValue({ type: 'success', result: 'ok' })

        await sendUtility('p1', 'hello')

        const arg = h.request.mock.calls[0][0]
        expect(arg.tools).toEqual([])
        expect(arg.toolLoop?.advertised).toEqual(new Set())
        expect(arg.useStreaming).toBe(true)
    })

    test('guard: the Custom API endpoint sends no tools and streams', async () => {
        h.models['reverse_proxy'] = { id: 'reverse_proxy', format: LLMFormat.OpenAICompatible }
        db().taskPresets = [preset({ model: 'reverse_proxy' })]
        h.request.mockResolvedValue({ type: 'success', result: 'ok' })

        await sendUtility('p1', 'hello')

        const arg = h.request.mock.calls[0][0]
        expect(arg.tools).toEqual([])
        expect(arg.useStreaming).toBe(true)
    })
})

/**
 * The final-reply observer (T8 to T12 of the HV-TTS-06 plan). NEW: every test here calls an export this stage added, so its
 * red-before-green evidence is the scratch mutant named per test, not a base run. REAL: the conversation engine, the writer,
 * the assistant store and the in-flight registry. MOCKED: the request, `DBState` and the save loop's stopped flag.
 */
describe('final reply delivery', () => {
    type Listener = Parameters<typeof subscribeFinalReplies>[0]
    type FinalEvent = Extract<FinalReplyEvent, { kind: 'final' }>

    const saveNow = vi.fn()
    let assistantId = ''
    let errors: ReturnType<typeof vi.spyOn>

    beforeEach(async () => {
        errors = vi.spyOn(console, 'error').mockImplementation(() => { })
        resetSpeechEventsForTests()
        resetConversationWriter()
        setConversationHooks({ requestSaveNow: saveNow, fetchLogRedactor: () => (_field, text) => text })
        db().taskPresets = [preset({ persona: 'VOICE' })]
        const made = createAssistant({ presetId: 'p1' })
        expect(made.ok).toBe(true)
        assistantId = (made as { id: string }).id
        h.request.mockResolvedValue({ type: 'success', result: 'fixed' })
        await startHybrid()
    })

    afterEach(() => {
        resetSpeechEventsForTests()
        utilityConversation.mode = 'utility'
        setConversationHooks(null)
        resetConversationWriter()
        errors.mockRestore()
    })

    /** An empty conversation in Hybrid, bound to the assistant unless `bound` is false. */
    async function startHybrid(bound = true): Promise<void> {
        expect(await newUtilityConversation(async () => true)).toBe(true)
        utilityConversation.mode = 'hybrid'
        if (bound) {
            expect(setUtilityAssistant(assistantId)).toBe(true)
        }
    }

    const HYBRID = { surface: 'hybrid' } as const

    /** Records every event; `onEvent` runs inside the emit, as a real listener does. */
    function record(onEvent?: Listener): FinalReplyEvent[] {
        const events: FinalReplyEvent[] = []
        subscribeFinalReplies((event) => {
            events.push(event)
            return onEvent?.(event)
        })
        return events
    }

    const finalsOf = (events: FinalReplyEvent[]): FinalEvent[] => events.filter((event): event is FinalEvent => event.kind === 'final')
    const kindsOf = (events: FinalReplyEvent[]): string[] => events.map((event) => event.kind === 'cancel' ? `cancel:${event.reason}` : 'final')

    /** What a send leaves behind that a listener must not change. */
    function outcomeOf(result: SendResult) {
        const stored = getSavedConversation(utilityConversation.conversationId)
        return {
            result,
            shown: JSON.parse(JSON.stringify(utilityConversation.turns)) as unknown,
            stored: stored?.turns.map((turn) => ({ role: turn.role, content: turn.content, state: turn.state })),
            usage: JSON.parse(JSON.stringify(utilityConversation.usage)) as unknown,
            cap: JSON.parse(JSON.stringify(utilityConversation.cap)) as unknown,
            checklist: JSON.parse(JSON.stringify(utilityConversation.checklist)) as unknown,
            runId: utilityConversation.runId,
            preparing: utilityConversation.preparing,
            inFlight: inFlightKinds(),
        }
    }

    /** A fresh hybrid send with `listener` subscribed first (none when absent). */
    async function sendWith(listener?: Listener) {
        resetSpeechEventsForTests()
        if (listener !== undefined) {
            subscribeFinalReplies(listener)
        }
        await startHybrid()
        return outcomeOf(await sendUtility('p1', 'broken', HYBRID))
    }

    describe('delivery (T9)', () => {
        test('one final, after the stored turn and the release of the in-flight work, naming the stored turn', async () => {
            let atFire: { storedLast: string | undefined, inFlight: string[], current: boolean } | null = null
            const events = record((event) => {
                if (event.kind === 'final') {
                    atFire = {
                        storedLast: getSavedConversation(event.owner.conversationId)?.turns.at(-1)?.id,
                        inFlight: inFlightKinds(),
                        current: event.isCurrent(),
                    }
                }
            })

            const result = await sendUtility('p1', 'broken', HYBRID)

            expect(result).toEqual({ status: 'sent', saved: true })
            const finals = finalsOf(events)
            expect(finals).toHaveLength(1)
            expect(finals[0].text).toBe('fixed')
            expect(finals[0].owner).toMatchObject({ conversationId: utilityConversation.conversationId, assistantId, mode: 'hybrid' })
            expect(finals[0].owner.turnId).toBe(utilityConversation.turnMeta.at(-1)?.id)
            expect(atFire).toEqual({ storedLast: finals[0].owner.turnId, inFlight: [], current: true })
            expect(kindsOf(events)).toEqual(['cancel:new-send', 'final'])
        })

        test('the owner carries the epoch the send began in, so the run\'s own reply is current', async () => {
            await sendUtility('p1', 'first', HYBRID)
            const events = record()

            await sendUtility('p1', 'second', HYBRID)

            const [final] = finalsOf(events)
            expect(final.isCurrent()).toBe(true)
            expect(final.owner.epoch).toBeGreaterThan(0)
        })

        test('a tool-advertising run delivers only the final prose, never its step or reminder text', async () => {
            h.request.mockImplementation(async (arg: { tools: unknown[], toolLoop: ToolLoopState }) => {
                expect(arg.tools.length).toBeGreaterThan(0)
                arg.toolLoop.onStep?.({ name: 'current_time', summary: 'CANARY-STEP-SUMMARY', redacted: '', outcome: 'ran' })
                reminderSinkOf(arg.toolLoop)?.propose({ text: 'CANARY-REMINDER-TEXT', date: '2030-01-01', h: 9, m: 0, zone: 'UTC' })
                return { type: 'success', result: 'the final prose' }
            })
            const events = record()

            await sendUtility('p1', 'broken', HYBRID)

            const finals = finalsOf(events)
            expect(finals).toHaveLength(1)
            expect(finals[0].text).toBe('the final prose')
            expect(JSON.stringify(finals[0])).not.toContain('CANARY')
            // The step and the reminder card exist on the turn's own data, apart from the delivered text.
            expect(utilityConversation.steps.map((step) => step.summary)).toEqual(['CANARY-STEP-SUMMARY'])
            const stored = getSavedConversation(utilityConversation.conversationId)?.turns.at(-1)
            expect(JSON.stringify(stored)).toContain('CANARY-REMINDER-TEXT')
            expect(stored?.content).toBe('the final prose')
            expect(lastTurn().content).toBe('the final prose')
        })
    })

    describe('a stopped stream records what it was doing before the turn is stored (C15)', () => {
        /** A stream that stays open; `cancel` runs when the reader is cancelled. */
        function openStream(cancel: () => Promise<void>): ReadableStream<Record<string, string>> {
            let sent = false
            return new ReadableStream({
                pull(controller) {
                    if (!sent) {
                        sent = true
                        controller.enqueue({ '0': 'par' })
                        return
                    }
                    return new Promise<void>(() => {})
                },
                cancel,
            })
        }

        test('the stored turn holds the step the cancel recorded', async () => {
            h.request.mockImplementation(async (arg: { toolLoop: ToolLoopState }) => ({
                type: 'streaming',
                result: openStream(async () => {
                    await new Promise((resolve) => setTimeout(resolve, 30))
                    arg.toolLoop.onStep?.({ name: 'current_time', summary: '', redacted: 'STOPPED-STEP', outcome: 'stopped' })
                }),
            }))

            const sending = sendUtility('p1', 'broken', HYBRID)
            await vi.waitFor(() => expect(lastTurn().content).toBe('par'))
            stopUtility()
            await sending

            const stored = getSavedConversation(utilityConversation.conversationId)?.turns.at(-1)
            expect(stored?.state).toBe('stopped')
            expect(stored?.steps?.map((step) => step.summary)).toEqual(['STOPPED-STEP'])
        })

        test('a cancel that never settles is waited for at most 1 s', async () => {
            h.request.mockImplementation(async () => ({ type: 'streaming', result: openStream(() => new Promise<void>(() => {})) }))
            const sending = sendUtility('p1', 'broken', HYBRID)
            await vi.waitFor(() => expect(lastTurn().content).toBe('par'))
            vi.useFakeTimers()
            try {
                let done = false
                const settled = sending.then(() => { done = true })
                stopUtility()
                await vi.advanceTimersByTimeAsync(999)
                expect(done).toBe(false)
                await vi.advanceTimersByTimeAsync(2)
                expect(done).toBe(true)
                await settled
                expect(lastTurn().state).toBe('stopped')
            } finally {
                vi.useRealTimers()
            }
        })
    })

    describe('a listener cannot change the outcome (T8)', () => {
        test('the outcome is the same with no listener, a throwing one on final or cancel, and one that never settles', async () => {
            const baseline = await sendWith()
            const never: Listener = () => new Promise<void>(() => { }) as unknown as void

            expect(await sendWith((event) => { if (event.kind === 'final') { throw new Error('final boom') } })).toEqual(baseline)
            expect(await sendWith((event) => { if (event.kind === 'cancel') { throw new Error('cancel boom') } })).toEqual(baseline)
            expect(await sendWith(() => { throw new Error('boom') })).toEqual(baseline)
            expect(await sendWith(never)).toEqual(baseline)
            expect(baseline.inFlight).toEqual([])
            expect(errors).toHaveBeenCalled()
        })

        test('a throwing listener does not keep the next listener from the final or the cancel', async () => {
            subscribeFinalReplies(() => { throw new Error('boom') })
            const next = record()

            await sendUtility('p1', 'broken', HYBRID)
            await newUtilityConversation(async () => true)

            expect(kindsOf(next)).toEqual(['cancel:new-send', 'final', 'cancel:cleared'])
        })

        test('a listener that never settles does not hold the send', async () => {
            subscribeFinalReplies(() => new Promise<void>(() => { }) as unknown as void)

            const raced = await Promise.race([
                sendUtility('p1', 'broken', HYBRID).then(() => 'done'),
                new Promise<string>((resolve) => setTimeout(() => resolve('held'), 500)),
            ])

            expect(raced).toBe('done')
        })

        test('New and Open complete although the cancel listener throws', async () => {
            await sendUtility('p1', 'broken', HYBRID)
            const idA = utilityConversation.conversationId
            expect(getSavedConversation(idA)).toBeDefined()
            subscribeFinalReplies((event) => { if (event.kind === 'cancel') { throw new Error('cancel boom') } })

            expect(await newUtilityConversation(async () => true)).toBe(true)
            expect(utilityConversation.conversationId).not.toBe(idA)
            expect(utilityConversation.turns).toEqual([])

            expect(await openUtilityConversation(idA, async () => true)).toBe('opened')
            expect(utilityConversation.conversationId).toBe(idA)
            expect(utilityConversation.turns).toHaveLength(2)
            expect(errors).toHaveBeenCalled()
        })

        test('a throwing cancel listener at an accepted send leaves the reply stored and done', async () => {
            const throwing = record((event) => { if (event.kind === 'cancel') { throw new Error('cancel boom') } })

            const result = await sendUtility('p1', 'broken', HYBRID)

            expect(result).toEqual({ status: 'sent', saved: true })
            expect(utilityConversation.turns.at(-1)).toMatchObject({ content: 'fixed', state: 'done' })
            expect(getSavedConversation(utilityConversation.conversationId)?.turns.at(-1)).toMatchObject({ content: 'fixed', state: 'done' })
            expect(finalsOf(throwing)).toHaveLength(1)
        })

        test('a listener subscribed during an emit misses that event and sees the next', async () => {
            const late: FinalReplyEvent[] = []
            let added = false
            const first = record(() => {
                if (!added) {
                    added = true
                    subscribeFinalReplies((event) => { late.push(event) })
                }
            })

            await sendUtility('p1', 'broken', HYBRID)

            expect(kindsOf(first)).toEqual(['cancel:new-send', 'final'])
            expect(kindsOf(late)).toEqual(['final'])
        })
    })

    describe('what is delivered (T10)', () => {
        test('a failed reply delivers no final', async () => {
            h.request.mockResolvedValue({ type: 'fail', result: 'boom' })
            const events = record()

            await sendUtility('p1', 'broken', HYBRID)

            expect(finalsOf(events)).toEqual([])
            expect(utilityConversation.turns.at(-1)?.state).toBe('failed')
        })

        test('a stopped reply delivers no final', async () => {
            let release: () => void = () => { }
            const hold = new Promise<void>((resolve) => { release = resolve })
            h.request.mockResolvedValue({ type: 'streaming', result: streamOf([{ '0': 'par' }], hold) })
            const events = record()

            const sending = sendUtility('p1', 'broken', HYBRID)
            await vi.waitFor(() => expect(lastTurn().content).toBe('par'))
            stopUtility()
            await sending
            release()

            expect(finalsOf(events)).toEqual([])
            expect(lastTurn().state).toBe('stopped')
        })

        test('a capped reply delivers no final', async () => {
            h.request.mockImplementation(async (arg: { toolLoop: { capped?: boolean } }) => {
                arg.toolLoop.capped = true
                return capResult()
            })
            const events = record()

            await sendUtility('p1', 'long job', HYBRID)

            expect(finalsOf(events)).toEqual([])
            expect(lastTurn().capped).toBeDefined()
        })

        test('a refused send delivers nothing and cancels nothing', async () => {
            db().taskPresets = []
            const events = record()

            const result = await sendUtility('p1', 'broken', HYBRID)

            expect(result).toMatchObject({ status: 'refused', reason: 'preset-gone' })
            expect(events).toEqual([])
        })

        test('a send the page cannot save is refused and delivers nothing', async () => {
            h.saveStopped = true
            const events = record()

            const result = await sendUtility('p1', 'broken', HYBRID)

            expect(result).toMatchObject({ status: 'refused', reason: 'saving-stopped' })
            expect(events).toEqual([])
        })

        test('an empty reply delivers no final', async () => {
            h.request.mockResolvedValue({ type: 'success', result: '   ' })
            const events = record()

            await sendUtility('p1', 'broken', HYBRID)

            expect(finalsOf(events)).toEqual([])
        })

        test('a Utility-mode send delivers no final', async () => {
            await newUtilityConversation(async () => true)
            utilityConversation.mode = 'utility'
            const events = record()

            await sendUtility('p1', 'broken', HYBRID)

            expect(finalsOf(events)).toEqual([])
            expect(lastTurn().state).toBe('done')
        })

        test('a Hybrid send bound to no assistant delivers no final', async () => {
            await startHybrid(false)
            expect(utilityConversation.assistantId).toBeNull()
            const events = record()

            await sendUtility('p1', 'broken', HYBRID)

            expect(finalsOf(events)).toEqual([])
            expect(lastTurn().state).toBe('done')
        })

        test('a send with no surface delivers no final; a Quick Chat send delivers one', async () => {
            const events = record()

            await sendUtility('p1', 'broken')
            expect(finalsOf(events)).toEqual([])

            await sendUtility('p1', 'again', { surface: 'quick-chat' })
            expect(finalsOf(events)).toHaveLength(1)
        })
    })

    describe('a reply that is made quiet', () => {
        const quietOf = (events: FinalReplyEvent[]) => events.flatMap((event) => event.kind === 'final' || event.kind === 'streaming' ? [[event.kind, event.quiet, event.isCurrent()]] : [])

        /** The finished replies the run reports, which the notice of a finished reply listens to. */
        function announced(): () => number {
            const seen = vi.fn()
            const stop = onUtilityReplyEnd(seen)
            announcements.push(stop)
            return () => seen.mock.calls.length
        }
        const announcements: Array<() => void> = []
        afterEach(() => { for (const stop of announcements.splice(0)) stop() })

        test('while the send is preparing: the reply is delivered quiet, saved and announced once, and the result is that of an undisturbed run', async () => {
            const undisturbed = await sendUtility('p1', 'broken', HYBRID)
            const events = record()
            const count = announced()

            const sending = sendUtility('p1', 'broken', HYBRID)
            // Still before the request: the send has only been accepted.
            quietLiveReply()
            const result = await sending

            expect(result).toEqual(undisturbed)
            expect(quietOf(events)).toEqual([['final', true, true]])
            expect(lastTurn().state).toBe('done')
            expect(getSavedConversation(utilityConversation.conversationId)?.turns.at(-1)?.content).toBe('fixed')
            expect(count()).toBe(1)
        })

        test.each<[string, { type: 'streaming' | 'success', quiet: Array<[string, boolean]> }]>([
            ['streamed', { type: 'streaming', quiet: [['streaming', true], ['final', true]] }],
            ['not streamed', { type: 'success', quiet: [['final', true]] }],
        ])('while the request is out, %s: the events say quiet and the next send is not quiet', async (_name, { type, quiet }) => {
            setBuiltinToolsEnabled(false)
            h.models['gpt4o'] = { id: 'gpt4o', format: LLMFormat.OpenAICompatible, provider: LLMProvider.OpenAI } as never
            const answer = () => (type === 'streaming'
                ? { type, result: streamOf([{ '0': 'text' }]) }
                : { type, result: 'text' })
            h.request.mockImplementation(async () => { quietLiveReply(); return answer() })
            const events = record()
            try {
                expect((await sendUtility('p1', 'go', { surface: 'quick-chat' })).status).toBe('sent')
                expect(quietOf(events).map(([kind, value]) => [kind, value])).toEqual(quiet)

                events.length = 0
                h.request.mockImplementation(async () => answer())
                await sendUtility('p1', 'again', HYBRID)
                expect(quietOf(events).map(([, value]) => value)).toEqual(quiet.map(() => false))
            } finally {
                setBuiltinToolsEnabled(true)
                delete h.models['gpt4o']
            }
        })

        test('the tray during a send, shown before it ends: the reply is written and saved, and its final is still current and quiet', async () => {
            resetReadAloudForTests()
            const detach = attachAutoReading(subscribeFinalReplies, { surface: 'hybrid', quiet: quietLiveReply })
            const events = record()
            const count = announced()
            h.request.mockImplementation(async () => {
                setInTray(true)
                setInTray(false)
                return { type: 'success', result: 'fixed' }
            })
            try {
                expect(await sendUtility('p1', 'go', HYBRID)).toEqual({ status: 'sent', saved: true })
            } finally {
                detach()
                resetReadAloudForTests()
                setInTray(false)
            }

            expect(quietOf(events)).toEqual([['final', true, true]])
            expect(getSavedConversation(utilityConversation.conversationId)?.turns.at(-1)?.content).toBe('fixed')
            expect(count()).toBe(1)
        })

        test('a scheduled run writing into the open conversation emits no speech event', async () => {
            await sendUtility('p1', 'go', HYBRID)
            const events = record()

            expect(reloadOpenConversation(utilityConversation.conversationId)).toBe(true)

            expect(events).toEqual([])
        })
    })

    describe('a New from the end of the run (T11)', () => {
        test('a New started when the in-flight work ends delivers no final into the new conversation', async () => {
            const events = record()
            let began = false
            let started = false
            const idA = utilityConversation.conversationId
            const unsubscribe = subscribeInFlight(() => {
                if (inFlightKinds().includes('utility')) {
                    began = true
                }
                else if (began && !started) {
                    started = true
                    void newUtilityConversation(async () => true)
                }
            })

            try {
                await sendUtility('p1', 'broken', HYBRID)
            }
            finally {
                unsubscribe()
            }

            expect(started).toBe(true)
            expect(utilityConversation.conversationId).not.toBe(idA)
            expect(getSavedConversation(idA)?.turns.at(-1)).toMatchObject({ content: 'fixed', state: 'done' })
            expect(finalsOf(events)).toEqual([])
            expect(kindsOf(events)).toEqual(['cancel:new-send', 'cancel:cleared'])
        })
    })

    describe('cancel events (T12)', () => {
        test('an accepted send cancels with new-send and a refused send cancels nothing', async () => {
            const events = record()

            await sendUtility('p1', 'first', HYBRID)
            expect(kindsOf(events)).toEqual(['cancel:new-send', 'final'])

            events.length = 0
            utilityConversation.runId = 'someone-else'
            expect(await sendUtility('p1', 'second', HYBRID)).toMatchObject({ status: 'refused', reason: 'busy' })
            utilityConversation.runId = null
            expect(events).toEqual([])
        })

        test('an accepted continue cancels with new-send and delivers the new reply', async () => {
            h.request.mockImplementationOnce(async (arg: { toolLoop: { capped?: boolean } }) => {
                arg.toolLoop.capped = true
                return capResult()
            })
            await sendUtility('p1', 'long job', HYBRID)
            const events = record()

            const result = await continueUtility('p1', HYBRID)

            expect(result.status).toBe('sent')
            expect(kindsOf(events)).toEqual(['cancel:new-send', 'final'])
            expect(finalsOf(events)[0].owner.turnId).toBe(utilityConversation.turnMeta.at(-1)?.id)
            expect(finalsOf(events)[0].isCurrent()).toBe(true)
        })

        test('a continue with nothing capped is refused and cancels nothing', async () => {
            await sendUtility('p1', 'first', HYBRID)
            const events = record()

            expect(await continueUtility('p1', HYBRID)).toMatchObject({ status: 'refused', reason: 'stale' })

            expect(events).toEqual([])
        })

        test('New and a delete of the open conversation cancel with cleared', async () => {
            await sendUtility('p1', 'first', HYBRID)
            const events = record()

            await newUtilityConversation(async () => true)
            expect(kindsOf(events)).toEqual(['cancel:cleared'])

            await startHybrid()
            await sendUtility('p1', 'second', HYBRID)
            events.length = 0
            expect(await deleteSavedConversation(utilityConversation.conversationId, async () => true)).toBe(true)
            expect(kindsOf(events)).toEqual(['cancel:cleared'])
        })

        test('Open of another conversation cancels with opened; a same-id or unknown open cancels nothing', async () => {
            await sendUtility('p1', 'first', HYBRID)
            const idA = utilityConversation.conversationId
            await startHybrid()
            await sendUtility('p1', 'second', HYBRID)
            const events = record()

            expect(await openUtilityConversation(utilityConversation.conversationId, async () => true)).toBe('opened')
            expect(await openUtilityConversation('no-such-conversation', async () => true)).toBe('unavailable')
            expect(events).toEqual([])

            expect(await openUtilityConversation(idA, async () => true)).toBe('opened')
            expect(kindsOf(events)).toEqual(['cancel:opened'])
        })

        test.each([
            ['a new send', async () => { await sendUtility('p1', 'next', HYBRID) }],
            ['New', async () => { await newUtilityConversation(async () => true) }],
            ['Open', async () => {
                const other = utilityConversation.conversationId
                await startHybrid()
                await sendUtility('p1', 'other', HYBRID)
                await openUtilityConversation(other, async () => true)
            }],
        ])('a reply is no longer current after %s', async (_name, act) => {
            const events = record()
            await sendUtility('p1', 'first', HYBRID)
            const [final] = finalsOf(events)
            expect(final.isCurrent()).toBe(true)

            await act()

            expect(final.isCurrent()).toBe(false)
        })

        test('a reply is no longer current once its assistant or mode changes', async () => {
            const events = record()
            await sendUtility('p1', 'first', HYBRID)
            const [final] = finalsOf(events)

            utilityConversation.mode = 'utility'
            expect(final.isCurrent()).toBe(false)
            utilityConversation.mode = 'hybrid'
            expect(final.isCurrent()).toBe(true)
            utilityConversation.assistantId = null
            expect(final.isCurrent()).toBe(false)
        })
    })

    describe('streamed replies (T8 to T11)', () => {
        const eligibleModel = () => ({ id: 'gpt4o', format: LLMFormat.OpenAICompatible, provider: LLMProvider.OpenAI })
        const googleModel = () => ({ id: 'gem', format: LLMFormat.GoogleCloud, provider: LLMProvider.GoogleCloud })
        const names = (events: FinalReplyEvent[]): string[] => events.map((event) => event.kind === 'cancel' ? `cancel:${event.reason}` : event.kind)
        type StreamingEvent = Extract<FinalReplyEvent, { kind: 'streaming' }>
        const streamingOf = (events: FinalReplyEvent[]): StreamingEvent[] => events.filter((event): event is StreamingEvent => event.kind === 'streaming')
        const thoughtsSetting = (on: boolean) => { (db() as Record<string, unknown>).streamGeminiThoughts = on }

        /** A reply stream the test writes, ends or fails itself. */
        function held() {
            let controller!: ReadableStreamDefaultController<Record<string, string>>
            const stream = new ReadableStream<Record<string, string>>({ start(c) { controller = c } })
            return {
                stream,
                push: (text: string) => controller.enqueue({ '0': text }),
                close: () => controller.close(),
                fail: (error: Error) => controller.error(error),
            }
        }

        /** Answers the next request with a held stream and keeps the request argument. */
        function answerHeld() {
            const reply = held()
            const seen: { arg?: { tools: unknown[], useStreaming: boolean, toolLoop: ToolLoopState } } = {}
            h.request.mockImplementation(async (arg: { tools: unknown[], useStreaming: boolean, toolLoop: ToolLoopState }) => {
                seen.arg = arg
                return { type: 'streaming', result: reply.stream }
            })
            return { reply, seen }
        }

        async function shownText(text: string): Promise<void> {
            await vi.waitFor(() => expect(lastTurn().content).toBe(text))
        }

        beforeEach(() => {
            setBuiltinToolsEnabled(false)
            h.models['gpt4o'] = eligibleModel()
        })

        afterEach(() => setBuiltinToolsEnabled(true))

        test('T30 (RR) a reply of an OpenAI model that offers tools streams: early reading starts before the tool and grows across the follow-up', async () => {
            setBuiltinToolsEnabled(true)
            const reply = held()
            let loop: ToolLoopState | undefined
            h.request.mockImplementation(async (arg: { useStreaming: boolean, toolLoop: ToolLoopState }) => {
                loop = arg.toolLoop
                return arg.useStreaming ? { type: 'streaming', result: reply.stream } : { type: 'success', result: 'One. Two.' }
            })
            const events = record()

            const sending = sendUtility('p1', 'go', HYBRID)
            reply.push('One.')
            await shownText('One.')
            expect(names(events)).toEqual(['cancel:new-send', 'streaming'])
            const [streaming] = streamingOf(events)
            const endCall = toolCallStartOf(loop)
            expect(streaming.read()).toBe('One.')
            endCall()
            reply.push('One.\n\nTwo.')
            await shownText('One.\n\nTwo.')
            expect(streaming.read()).toBe('One.\n\nTwo.')
            reply.close()
            await sending

            expect(names(events)).toEqual(['cancel:new-send', 'streaming', 'final'])
        })

        test('T26 (RR) a reply of a Google model that offers tools streams and is announced', async () => {
            setBuiltinToolsEnabled(true)
            h.models['gpt4o'] = { ...googleModel(), id: 'gpt4o' }
            h.request.mockImplementation(async (arg: { useStreaming: boolean }) => arg.useStreaming
                ? { type: 'streaming', result: streamOf([{ '0': 'One.' }]) }
                : { type: 'success', result: 'One.' })
            const events = record()

            await sendUtility('p1', 'go', HYBRID)

            expect(names(events)).toEqual(['cancel:new-send', 'streaming', 'final'])
        })

        test('an eligible stream is announced once, its text is readable while it is written, and only a final follows', async () => {
            const { reply, seen } = answerHeld()
            const events = record()

            const sending = sendUtility('p1', 'go', HYBRID)
            reply.push('One.')
            await shownText('One.')
            const [streaming] = streamingOf(events)
            expect(seen.arg).toMatchObject({ tools: [], useStreaming: true })
            expect(streaming.read()).toBe('One.')
            expect(streaming.isCurrent()).toBe(true)
            reply.push('One. Two.')
            await shownText('One. Two.')
            expect(streaming.read()).toBe('One. Two.')
            reply.close()
            await sending

            expect(names(events)).toEqual(['cancel:new-send', 'streaming', 'final'])
            expect(streaming.owner).toEqual(finalsOf(events)[0].owner)
            expect(streaming.read()).toBeNull()
        })

        test.each([
            ['an ineligible model', async () => { delete h.models['gpt4o'] }, HYBRID],
            ['a send with no surface', async () => { }, undefined],
            ['an unbound Hybrid chat', async () => { await startHybrid(false) }, HYBRID],
            ['a Utility-mode send', async () => { await startHybrid(); utilityConversation.mode = 'utility' }, HYBRID],
        ])('%s gets no streaming and no ended', async (_name, arrange, options) => {
            await arrange()
            h.request.mockImplementation(async () => ({ type: 'streaming', result: streamOf([{ '0': 'text' }]) }))
            const events = record()

            await sendUtility('p1', 'go', options)

            expect(lastTurn()).toMatchObject({ state: 'done', content: 'text' })
            expect(names(events).filter((name) => name === 'streaming' || name === 'ended')).toEqual([])
        })

        test('a Quick Chat send is announced and delivered like a Hybrid one', async () => {
            h.request.mockImplementation(async () => ({ type: 'streaming', result: streamOf([{ '0': 'text' }]) }))
            const events = record()

            await sendUtility('p1', 'go', { surface: 'quick-chat' })

            expect(names(events)).toEqual(['cancel:new-send', 'streaming', 'final'])
        })

        test('an eligible stream that is stopped or fails after a quick chat send stays silent too', async () => {
            h.request.mockImplementation(async () => ({ type: 'fail', result: 'boom' }))
            const events = record()

            await sendUtility('p1', 'go', { surface: 'quick-chat' })

            expect(names(events)).toEqual(['cancel:new-send'])
        })

        test('a reply that did not stream, a throw before the request answers and a refusal give the events of before', async () => {
            const events = record()
            h.request.mockResolvedValue({ type: 'success', result: 'whole' })
            await sendUtility('p1', 'go', HYBRID)
            expect(names(events)).toEqual(['cancel:new-send', 'final'])

            events.length = 0
            h.request.mockRejectedValue(new Error('boom'))
            await sendUtility('p1', 'go', HYBRID)
            expect(names(events)).toEqual(['cancel:new-send'])

            events.length = 0
            db().taskPresets = []
            await sendUtility('p1', 'go', HYBRID)
            expect(events).toEqual([])
        })

        test('Stop makes the text unreadable in the same tick, and ends the announced stream', async () => {
            const { reply } = answerHeld()
            const events = record()

            const sending = sendUtility('p1', 'go', HYBRID)
            reply.push('par')
            await shownText('par')
            const [streaming] = streamingOf(events)
            stopUtility()
            expect(lastTurn().state).toBe('streaming')
            expect(streaming.read()).toBeNull()
            await sending

            expect(names(events)).toEqual(['cancel:new-send', 'streaming', 'ended'])
        })

        test.each([
            ['a stream error', async (reply: ReturnType<typeof held>) => { reply.fail(new Error('broken')) }, { state: 'failed' }],
            ['the round cap', async (reply: ReturnType<typeof held>, loop: ToolLoopState) => { loop.capped = true; reply.fail(new Error('cap')) }, { state: 'failed', capped: 'rounds' }],
            ['the error cap', async (reply: ReturnType<typeof held>, loop: ToolLoopState) => { loop.capped = true; loop.errorCapped = true; reply.fail(new Error('cap')) }, { state: 'failed', capped: 'errors' }],
            ['the save stop, called as a tool gate would', async (_reply: ReturnType<typeof held>, loop: ToolLoopState) => { h.saveStopped = true; expect(await loop.budget?.()).toBe('stop') }, { state: 'failed', error: language.utility.failureCannotSave }],
        ])('%s ends the announced stream with one ended and no final', async (_name, end, expected) => {
            const { reply, seen } = answerHeld()
            const events = record()

            const sending = sendUtility('p1', 'go', HYBRID)
            reply.push('par')
            await shownText('par')
            await end(reply, seen.arg!.toolLoop)
            await sending

            expect(lastTurn()).toMatchObject(expected)
            expect(names(events)).toEqual(['cancel:new-send', 'streaming', 'ended'])
        })

        test('a settled write that throws after the announcement ends the stream and still rejects the send', async () => {
            const { reply } = answerHeld()
            const events = record((event) => {
                if (event.kind === 'streaming') {
                    saveNow.mockImplementation(() => { throw new Error('write boom') })
                }
            })

            const sending = sendUtility('p1', 'go', HYBRID)
            reply.push('par')
            reply.close()
            try {
                await expect(sending).rejects.toThrow('write boom')
            }
            finally {
                saveNow.mockReset()
            }

            expect(names(events)).toEqual(['cancel:new-send', 'streaming', 'ended'])
        })

        test('a blank reply that is done ends the stream without a final', async () => {
            h.request.mockImplementation(async () => ({ type: 'streaming', result: streamOf([{ '0': '   ' }]) }))
            const events = record()

            await sendUtility('p1', 'go', HYBRID)

            expect(lastTurn().state).toBe('done')
            expect(names(events)).toEqual(['cancel:new-send', 'streaming', 'ended'])
        })

        test('a reply that is no longer current when done ends the stream without a final', async () => {
            const { reply } = answerHeld()
            const events = record()

            const sending = sendUtility('p1', 'go', HYBRID)
            reply.push('text')
            await shownText('text')
            const [streaming] = streamingOf(events)
            utilityConversation.mode = 'utility'
            expect(streaming.read()).toBeNull()
            reply.close()
            await sending

            expect(names(events)).toEqual(['cancel:new-send', 'streaming', 'ended'])
        })

        test('New during the stream cancels, makes the text unreadable and is followed by ended', async () => {
            const { reply } = answerHeld()
            const events = record()

            const sending = sendUtility('p1', 'go', HYBRID)
            reply.push('text')
            await shownText('text')
            const [streaming] = streamingOf(events)
            await newUtilityConversation(async () => true)
            expect(streaming.read()).toBeNull()
            await sending

            expect(names(events)).toEqual(['cancel:new-send', 'streaming', 'cancel:cleared', 'ended'])
        })

        test.each([
            ['off at both ends', false, false, ['cancel:new-send', 'streaming', 'final']],
            ['switched off while the request was in flight', true, false, ['cancel:new-send', 'final']],
            ['switched on while the request was in flight', false, true, ['cancel:new-send', 'final']],
        ])('"Stream Gemini thoughts" %s', async (_name, atRequest, atResponse, expected) => {
            h.models['gem'] = googleModel()
            db().taskPresets = [preset({ persona: 'VOICE', model: 'gem' })]
            thoughtsSetting(atRequest)
            h.request.mockImplementation(async () => {
                thoughtsSetting(atResponse)
                return { type: 'streaming', result: streamOf([{ '0': 'text' }]) }
            })
            const events = record()

            await sendUtility('p1', 'go', HYBRID)

            expect(names(events)).toEqual(expected)
        })

        test('a model entry whose endpoint cannot be read leaves the send as it was, with no announcement', async () => {
            h.models['gpt4o'] = Object.defineProperty(eligibleModel(), 'endpoint', { get: () => { throw new Error('endpoint boom') } })
            h.request.mockImplementation(async () => ({ type: 'streaming', result: streamOf([{ '0': 'text' }]) }))
            const events = record()

            const result = await sendUtility('p1', 'go', HYBRID)

            expect(result).toEqual({ status: 'sent', saved: true })
            expect(lastTurn()).toMatchObject({ state: 'done', content: 'text' })
            expect(names(events)).toEqual(['cancel:new-send', 'final'])
            expect(errors).toHaveBeenCalled()
        })

        /** One hybrid send of a streamed reply that ends as `ending`, with `listener` subscribed first. */
        async function streamedOutcome(ending: 'done' | 'stopped' | 'failed' | 'capped', listener?: Listener) {
            resetSpeechEventsForTests()
            if (listener !== undefined) {
                subscribeFinalReplies(listener)
            }
            await startHybrid()
            const { reply, seen } = answerHeld()
            const sending = sendUtility('p1', 'go', HYBRID)
            reply.push('par')
            await shownText('par')
            if (ending === 'done') reply.close()
            else if (ending === 'stopped') stopUtility()
            else {
                if (ending === 'capped') seen.arg!.toolLoop.capped = true
                reply.fail(new Error('broken'))
            }
            const outcome = outcomeOf(await sending)
            return { ...outcome, request: { tools: seen.arg!.tools, useStreaming: seen.arg!.useStreaming } }
        }

        test.each(['done', 'stopped', 'failed', 'capped'] as const)('a %s stream leaves the same turn, storage and usage with a listener and for both kinds of model (compatibility guard)', async (ending) => {
            const ignores: Listener = (event) => { if (event.kind === 'final') { return } }
            const baseline = await streamedOutcome(ending)
            expect(baseline.request).toEqual({ tools: [], useStreaming: true })
            expect(await streamedOutcome(ending, ignores)).toEqual(baseline)

            delete h.models['gpt4o']
            expect(await streamedOutcome(ending, ignores)).toEqual(baseline)
        })

        test.each(['done', 'stopped', 'failed', 'capped'] as const)('a %s stream has the same outcome with a throwing, a never settling and a reading listener', async (ending) => {
            const baseline = await streamedOutcome(ending)
            const never: Listener = () => new Promise<void>(() => { }) as unknown as void
            const reads: Listener = (event) => { if (event.kind === 'streaming') { event.read(); event.read(); event.read() } }
            const readsThenThrows: Listener = (event) => { if (event.kind === 'streaming') { event.read(); throw new Error('read boom') } }

            expect(await streamedOutcome(ending, () => { throw new Error('boom') })).toEqual(baseline)
            expect(await streamedOutcome(ending, never)).toEqual(baseline)
            expect(await streamedOutcome(ending, reads)).toEqual(baseline)
            expect(await streamedOutcome(ending, readsThenThrows)).toEqual(baseline)
        })

        test.each([
            ['done', 'final'],
            ['stopped', 'ended'],
        ] as const)('a listener that throws on every kind does not keep the next one from any event of a %s stream', async (ending, terminal) => {
            let next: FinalReplyEvent[] = []
            resetSpeechEventsForTests()
            subscribeFinalReplies(() => { throw new Error('boom') })
            next = record()
            const { reply } = answerHeld()

            const sending = sendUtility('p1', 'go', HYBRID)
            reply.push('par')
            await shownText('par')
            if (ending === 'done') reply.close()
            else stopUtility()
            await sending

            expect(names(next)).toEqual(['cancel:new-send', 'streaming', terminal])
        })
    })
})

describe('Stop in a streamed reply', () => {
    beforeEach(() => {
        resetConversationWriter()
        setConversationHooks({ requestSaveNow: () => {}, fetchLogRedactor: () => (_field, text) => text })
    })

    afterEach(() => {
        vi.useRealTimers()
        setConversationHooks(null)
        resetConversationWriter()
    })

    const stored = () => getSavedConversation(utilityConversation.conversationId)!.turns.at(-1)!
    /** A cancel that reports the stopped step of the running call a little after it is asked to. */
    async function reportLater(loop: ToolLoopState | undefined): Promise<void> {
        await new Promise((resolve) => setTimeout(resolve, 30))
        reportToolStep(loop, 'calculate', {}, 'stopped')
    }

    test('T6a (RR) a Stop during the read stores the step the stream reports while it cancels', async () => {
        let loop: ToolLoopState | undefined
        h.request.mockImplementation(async (arg: { toolLoop: ToolLoopState }) => {
            loop = arg.toolLoop
            return { type: 'streaming', result: new ReadableStream<Record<string, string>>({ start(c) { c.enqueue({ '0': 'par' }) }, cancel: () => reportLater(loop) }) }
        })

        const sending = sendUtility('p1', 'go')
        await vi.waitFor(() => expect(lastTurn().content).toBe('par'))
        stopUtility()
        await sending

        expect(stored()).toMatchObject({ state: 'stopped', content: 'par' })
        expect(stored().steps).toEqual([expect.objectContaining({ outcome: 'stopped' })])
    })

    test('T6b (RR) a stream that arrives after the Stop is cancelled and waited for', async () => {
        const cancelled = vi.fn()
        h.request.mockImplementation(async (arg: { toolLoop: ToolLoopState }) => {
            stopUtility()
            return { type: 'streaming', result: new ReadableStream<Record<string, string>>({ cancel: () => { cancelled(); return reportLater(arg.toolLoop) } }) }
        })

        await sendUtility('p1', 'go')

        expect(cancelled).toHaveBeenCalledTimes(1)
        expect(stored().state).toBe('stopped')
        expect(stored().steps).toEqual([expect.objectContaining({ outcome: 'stopped' })])
    })

    test('a stream that had already failed when the Stop landed still ends as stopped', async () => {
        h.request.mockImplementation(async () => {
            stopUtility()
            return { type: 'streaming', result: new ReadableStream<Record<string, string>>({ start(c) { c.error(new Error('broke')) } }) }
        })

        await sendUtility('p1', 'go')

        expect(lastTurn().state).toBe('stopped')
        expect(lastTurn().error).toBeUndefined()
    })

    test('T7 a cancel that never settles holds the run for one second, not longer', async () => {
        h.request.mockResolvedValue({ type: 'streaming', result: new ReadableStream<Record<string, string>>({ start(c) { c.enqueue({ '0': 'par' }) }, cancel: () => new Promise<void>(() => {}) }) })
        const sending = sendUtility('p1', 'go')
        await vi.waitFor(() => expect(lastTurn().content).toBe('par'))

        vi.useFakeTimers()
        stopUtility()
        await vi.advanceTimersByTimeAsync(999)
        expect(utilityConversation.runId).not.toBeNull()
        await vi.advanceTimersByTimeAsync(2)
        expect(utilityConversation.runId).toBeNull()
        await sending
        expect(lastTurn().state).toBe('stopped')
    })

    test('T38 the tool line is gone at once after a Stop, while the run still waits, and a late end of the call changes nothing', async () => {
        let endCall: () => void = () => {}
        h.request.mockImplementation(async (arg: { toolLoop: ToolLoopState }) => {
            endCall = toolCallStartOf(arg.toolLoop)
            return { type: 'streaming', result: new ReadableStream<Record<string, string>>({ start(c) { c.enqueue({ '0': 'par', [TOOL_ROUND_KEY]: '1' }) }, cancel: () => new Promise<void>(() => {}) }) }
        })
        const sending = sendUtility('p1', 'go')
        await vi.waitFor(() => expect(lastTurn().content).toBe('par'))
        expect(replyLineOf(lastTurn(), utilityConversation.activity)).toBe('tools')

        vi.useFakeTimers()
        stopUtility()
        expect(lastTurn().state).toBe('streaming')
        expect(replyLineOf(lastTurn(), utilityConversation.activity)).toBeNull()
        await vi.advanceTimersByTimeAsync(500)
        expect(utilityConversation.runId).not.toBeNull()
        endCall()
        expect(utilityConversation.activity).toBeNull()
        await vi.advanceTimersByTimeAsync(600)
        await sending
        expect(replyLineOf(lastTurn(), utilityConversation.activity)).toBeNull()
    })
})
