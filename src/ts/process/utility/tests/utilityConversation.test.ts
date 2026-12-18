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

import { LLMFormat } from '../../../model/types'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { addServerConversationGrant, hasServerConversationGrant, noteActiveConversation } from '../../mcp/serverChatGrants.svelte'
import { advertisedToolKey } from '../../request/toolLoop'
import { newConversationRecord } from '../conversations/conversationStore'
import { newUtilityConversation, sendUtility, setUtilityPrompts, setUtilityWorkspace, stopUtility, utilityAvailable, utilityConversation, utilityRefusal } from '../utilityConversation.svelte'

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
            blockPlugins: true,
        })
        expect(arg.tools.map((tool: { name: string }) => tool.name)).toEqual(['current_time', 'calculate', 'roll_dice', 'convert_units', 'update_checklist'])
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

    test('formats outside the allowlist, plugin models and a blank model are refused', () => {
        h.models['mistral-m'] = { id: 'mistral-m', format: LLMFormat.Mistral }
        h.models['pluginmodel:::a'] = { id: 'pluginmodel:::a', format: LLMFormat.Plugin }
        const base = { customAPIFormat: LLMFormat.OpenAICompatible, useInstructPrompt: false }

        expect(utilityRefusal({ model: 'mistral-m' }, base)).not.toBeNull()
        expect(utilityRefusal({ model: 'pluginmodel:::a' }, base)).toContain('plugin')
        expect(utilityRefusal({ model: '' }, base)).not.toBeNull()
        expect(utilityRefusal({ model: 'gpt4o' }, base)).toBeNull()
    })

    test('each allowlisted format is accepted', () => {
        for (const format of [LLMFormat.OpenAICompatible, LLMFormat.Anthropic, LLMFormat.GoogleCloud, LLMFormat.VertexAIGemini]) {
            h.models['m'] = { id: 'm', format }
            expect(utilityRefusal({ model: 'm' }, { customAPIFormat: 0, useInstructPrompt: false })).toBeNull()
        }
    })

    test('a reverse proxy is judged by the configured API format, not by its catalog entry', () => {
        h.models['reverse_proxy'] = { id: 'reverse_proxy', format: LLMFormat.OpenAICompatible }

        expect(utilityRefusal({ model: 'reverse_proxy' }, { customAPIFormat: LLMFormat.Cohere, useInstructPrompt: false })).not.toBeNull()
        expect(utilityRefusal({ model: 'reverse_proxy' }, { customAPIFormat: LLMFormat.Anthropic, useInstructPrompt: false })).toBeNull()
    })

    test('OpenRouter with the instruct prompt on is refused and accepted with it off', () => {
        h.models['openrouter'] = { id: 'openrouter', format: LLMFormat.OpenAICompatible }

        expect(utilityRefusal({ model: 'openrouter' }, { customAPIFormat: 0, useInstructPrompt: true })).not.toBeNull()
        expect(utilityRefusal({ model: 'openrouter' }, { customAPIFormat: 0, useInstructPrompt: false })).toBeNull()
    })

    test('a send the model check refuses makes no request, adds no turn and returns the reason for the screen', async () => {
        h.models['mistral-m'] = { id: 'mistral-m', format: LLMFormat.Mistral }
        db().taskPresets = [preset({ model: 'mistral-m' })]

        const result = await sendUtility('p1', 'hello')

        expect(h.request).not.toHaveBeenCalled()
        expect(utilityConversation.turns).toEqual([])
        expect(result).toMatchObject({ status: 'refused', reason: 'model-refused' })
        expect(result.status === 'refused' && result.message).toBe(utilityRefusal({ model: 'mistral-m' }, { customAPIFormat: LLMFormat.OpenAICompatible, useInstructPrompt: false }))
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
