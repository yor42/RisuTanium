// @vitest-environment jsdom

/**
 * A scheduled Responses or OpenRouter instruct reply in the Android background: the preparer over the REAL request path gives the entry native
 * sends, the page run sends the same request, and the stored reply reads with the entry's read rule. REAL: the preparer, the
 * runner, `requestChatDataMain`, the Responses builder, the vault store (over a fake Keystore) and the replay. MOCKED: the
 * network (`fetchNative` and `globalFetch` record and refuse), the byte store, the save loop, the tokenizer and the plugin
 * registry. Hosts and keys are synthetic.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig } from '../../utility/schedules/tests/scheduledRunRig'

const net = vi.hoisted(() => ({ calls: [] as Array<{ url: string, headers: Record<string, string>, body: string }>, interceptors: [] as unknown[] }))

vi.mock('src/ts/android/keyVault', async () => {
    const harness = await import('../../utility/schedules/tests/schedulePrepareHarness')
    return { wrapKey: harness.vaultFake.wrapKey, unwrapKey: harness.vaultFake.unwrapKey, watchdogFired: harness.vaultFake.watchdogFired }
})
vi.mock('src/ts/storage/store/appStore', () => {
    class AppStoreUnavailableError extends Error { }
    return {
        AppStoreUnavailableError,
        getAppStore: async (): Promise<ByteStore> => rig.store as ByteStore,
        getAppStoreKind: async () => rig.kind,
    }
})
vi.mock('../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} }, selIdState: { selId: -1 }, bodyIntercepterStore: net.interceptors,
        CharEmotion: writable({}), selectedCharID: writable(-1), CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}),
        ReloadGUIPointer: writable(0), HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})
vi.mock('../../../globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../globalApi.svelte')>()),
    afterNextSaveCommit: vi.fn(),
    getCommittedSaveMarkCount: vi.fn(() => 0),
    getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => {}),
    requestSaveNow: vi.fn(),
    fetchNative: vi.fn(async (url: string, init?: { headers?: Record<string, string>, body?: string }) => {
        net.calls.push({ url, headers: { ...(init?.headers ?? {}) }, body: String(init?.body ?? '') })
        return new Response('{"error":"synthetic"}', { status: 500, headers: { 'Content-Type': 'application/json' } })
    }),
    globalFetch: vi.fn(async (url: string, opts?: { headers?: Record<string, string>, body?: unknown }) => {
        net.calls.push({ url, headers: { ...(opts?.headers ?? {}) }, body: typeof opts?.body === 'string' ? opts.body : JSON.stringify(opts?.body ?? '') })
        return { ok: false, status: 500, data: { error: 'synthetic' } }
    }),
    addFetchLog: vi.fn(),
}))
vi.mock('../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../storage/store2/saveLoop')>()),
    isSaveLoopStopped: () => rig.stopped,
    isSaveLoopParked: () => rig.parked,
}))
vi.mock('../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))
vi.mock('../../../tokenizer', () => ({
    ChatTokenizer: class { constructor(_a: number, _b: string) {} async tokenizeChat() { return 1 } },
    tokenize: vi.fn(async (s: string) => (s?.length ?? 0)), tokenizeNum: vi.fn(async () => [] as number[]), encodeWithTokenizer: vi.fn(async () => [] as number[]),
}))
vi.mock('../../../plugins/plugins.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { customProviderStore: writable([]), pluginV2: { providerOptions: new Map(), providers: new Map() } }
})
vi.mock('../../../plugins/apiV3/v3.svelte', () => ({ customV3ProviderMetaStore: [] }))

import { getModelInfo } from '../../../model/modellist'
import { setPageStorageMode } from '../../../storage/pageStorageMode'
import { abortAllUtilityRuns } from '../../utility/utilityRuns.svelte'
import { setBuiltinToolsEnabled } from '../../utility/builtinToolsPref.svelte'
import { replayScheduledBody } from '../../utility/schedules/scheduleIntake'
import { prepareDueEntry } from '../../utility/schedules/schedulePrepare'
import { SCHED_KEY_PLACEHOLDER } from '../../utility/schedules/scheduleTripwire'
import { PLAIN, prepSetup, type Prep } from '../../utility/schedules/tests/schedulePrepareHarness'

const MODEL = 'gpt4o-response-api'
let p: Prep

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    setBuiltinToolsEnabled(true)
    net.calls.length = 0
    net.interceptors.length = 0
})

afterEach(() => {
    p?.h.runner.stop()
    abortAllUtilityRuns()
    setBuiltinToolsEnabled(false)
    vi.restoreAllMocks()
})

/** The settings the provider builders read; the harness database starts nearly empty. The web search switch is on. */
function providerSettings(db: Record<string, unknown>): void {
    Object.assign(db, {
        gptVisionQuality: 'low', additionalParams: [], modelTools: ['search'], OaiCompAPIKeys: {}, temperature: 70, top_p: 0.9, top_k: 40, min_p: 0.05,
        repetition_penalty: 1.1, frequencyPenalty: 20, PresensePenalty: -1000, reasoningEffort: 2, seperateParametersEnabled: false, requestRetrys: 0,
        verbosity: 0, generationSeed: 0, jsonSchemaEnabled: false, maxResponse: 300, genTime: 1, customModels: [], aiModel: 'gpt4o', subModel: 'gpt4o',
        useStreaming: true, antiServerOverloads: false, cipherChat: false, google: { projectId: '' }, vertexRegion: '',
    })
}

/** The arm hash covers the preset and settings it was derived from, so a settings change is re-armed. */
async function rearm(prep: Prep): Promise<void> {
    const { runArmHashOf } = await import('../../utility/schedules/runCommands')
    const { makeArm } = await import('../../utility/schedules/scheduleArmHash')
    const { NOW, ITEM_ID } = await import('../../utility/schedules/tests/scheduledRunHarness')
    const hash = (await runArmHashOf(prep.db as never, prep.item.raw)).hash as string
    prep.h.put({ v: 1, runs: { on: true }, arms: { [ITEM_ID]: makeArm(hash, NOW - 3 * 3_600_000) } })
}

type Entry = {
    request: { url: string, headers: Record<string, string>, body: string, readRule: Parameters<typeof replayScheduledBody>[0] }
    credential: { placement: { kind: string, name: string } }
}

async function prepared(): Promise<Entry> {
    p = await prepSetup({ format: 'responses', real: true, presetExtra: { model: MODEL } })
    providerSettings(p.db)
    await rearm(p)
    const result = await prepareDueEntry(p.item, p.ctx)
    expect(result).toMatchObject({ ok: true })
    return (result.ok ? result.entry : {}) as unknown as Entry
}

describe('a scheduled Responses reply prepared for the Android background', () => {
    test('the entry is a streamed request with a bearer placeholder, no key, no tools and no web search', async () => {
        const entry = await prepared()

        expect(entry.credential.placement.kind).toBe('bearer')
        expect(JSON.stringify(entry.request.headers)).toContain(SCHED_KEY_PLACEHOLDER)
        expect(JSON.stringify(entry)).not.toContain(PLAIN)
        const body = JSON.parse(entry.request.body) as { stream: unknown, model: unknown, input: unknown, tools?: unknown }
        expect(body.stream).toBe(true)
        expect(body.model).toBe(getModelInfo(MODEL).internalID)
        const input = JSON.stringify(body.input)
        for (const text of ['Do it.', 'earlier question', 'earlier answer', 'good morning']) {
            expect(input).toContain(text)
        }
        expect(body.tools).toBeUndefined()
        expect(entry.request.body).not.toContain('web_search_preview')
        expect(entry.request.readRule).toMatchObject({ kind: 'openai-responses-stream', extractJson: null })
        expect(net.calls).toEqual([])
    })

    test('the page run of the same definition sends the same url and body', async () => {
        const entry = await prepared()

        await p.h.runner.trigger()

        expect(net.calls.length).toBeGreaterThan(0)
        expect(net.calls[0].url).toBe(entry.request.url)
        expect(JSON.parse(net.calls[0].body)).toEqual(JSON.parse(entry.request.body))
    })

    test('a Responses event stream read with the entry\'s rule gives the reply text', async () => {
        const entry = await prepared()
        const events = [
            { type: 'response.output_text.delta', delta: 'Good ' },
            { type: 'response.output_text.delta', delta: 'morning' },
            { type: 'response.completed', response: { status: 'completed' } },
        ]
        const stream = events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('')

        const replayed = await replayScheduledBody(entry.request.readRule, new TextEncoder().encode(stream))

        expect(replayed.modelText).toBe('Good morning')
    })
})

describe('a scheduled OpenRouter reply with the instruct prompt prepared for the Android background', () => {
    async function preparedInstruct(): Promise<Entry> {
        p = await prepSetup({ format: 'openai', real: true, presetExtra: { model: 'openrouter' } })
        providerSettings(p.db)
        Object.assign(p.db, {
            username: 'GlobalUser', useInstructPrompt: true, instructChatTemplate: 'jinja',
            JinjaTemplate: '{{ risu_char }}|{{ risu_user }}|{% for message in messages %}{{ message.content }};{% endfor %}',
            openrouterRequestModel: 'vendor/model', openrouterProvider: {}, openrouterMiddleOut: false, openrouterFallback: false,
            reverseProxyOobaArgs: {}, reverseProxyOobaMode: false,
        })
        p.conn.provider = 'openrouter'
        await rearm(p)
        const result = await prepareDueEntry(p.item, p.ctx)
        expect(result).toMatchObject({ ok: true })
        return (result.ok ? result.entry : {}) as unknown as Entry
    }

    test('the entry is a streamed prompt request with a placeholder, no name and no tools, equal to the page run', async () => {
        const entry = await preparedInstruct()

        expect(JSON.stringify(entry.request.headers)).toContain(SCHED_KEY_PLACEHOLDER)
        expect(JSON.stringify(entry)).not.toContain(PLAIN)
        const body = JSON.parse(entry.request.body) as { prompt: string, messages?: unknown, stream: unknown, tools?: unknown }
        expect(body.stream).toBe(true)
        expect(body.messages).toBeUndefined()
        expect(body.tools).toBeUndefined()
        expect(body.prompt).toContain('Assistant|User|')
        expect(body.prompt).toContain('good morning')
        expect(body.prompt).not.toContain('GlobalUser')
        expect(net.calls).toEqual([])

        await p.h.runner.trigger()

        expect(net.calls.length).toBeGreaterThan(0)
        expect(net.calls[0].url).toBe(entry.request.url)
        expect(JSON.parse(net.calls[0].body)).toEqual(body)
    })

    test('a stream of text pieces read with the entry\'s rule gives the reply text', async () => {
        const entry = await preparedInstruct()
        const stream = ['Good ', 'morning'].map((text) => `data: ${JSON.stringify({ choices: [{ index: 0, text }] })}\n\n`).join('') + 'data: [DONE]\n\n'

        const replayed = await replayScheduledBody(entry.request.readRule, new TextEncoder().encode(stream))

        expect(replayed.modelText).toBe('Good morning')
    })
})

describe('the local server types, which Android does not send in the background', () => {
    test.each(['kobold', 'ooba'])('%s: the schedule can be armed, the preparer refuses the format and sends nothing', async (model) => {
        p = await prepSetup({ format: 'openai', real: true, presetExtra: { model } })
        providerSettings(p.db)
        Object.assign(p.db, {
            instructChatTemplate: 'chatml', koboldURL: 'https://kobold.example.invalid', textgenWebUIBlockingURL: 'https://ooba.example.invalid',
            maxContext: 4000, reverseProxyOobaArgs: {},
        })
        await rearm(p)
        const { runArmHashOf } = await import('../../utility/schedules/runCommands')
        expect((await runArmHashOf(p.db as never, p.item.raw)).hash).not.toBeNull()

        expect(await prepareDueEntry(p.item, p.ctx)).toEqual({ ok: false, reason: 'format' })
        expect(net.calls).toEqual([])
    })
})
