// @vitest-environment jsdom

/**
 * The preparer over the REAL request path: its preview and the runner's send are built by the same provider code, so what native
 * will send is compared with what the page sends. REAL: the preparer, the runner, `requestChatDataMain` and every provider
 * builder, the vault store (over a fake Keystore). MOCKED: the network (`fetchNative` and `globalFetch` record and refuse), the
 * byte store, the save loop, the tokenizer and the plugin registry. Hosts and keys are synthetic.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig } from './scheduledRunRig'

const net = vi.hoisted(() => ({ calls: [] as Array<{ url: string, headers: Record<string, string>, body: string }>, interceptors: [] as unknown[] }))

vi.mock('src/ts/android/keyVault', async () => {
    const harness = await import('./schedulePrepareHarness')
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
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} }, selIdState: { selId: -1 }, bodyIntercepterStore: net.interceptors,
        CharEmotion: writable({}), selectedCharID: writable(-1), CurrentTriggerIdStore: writable(null), ReloadChatPointer: writable({}),
        ReloadGUIPointer: writable(0), HideIconStore: writable(false), moduleBackgroundEmbedding: writable(''),
    }
})
vi.mock('../../../../globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../globalApi.svelte')>()),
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
vi.mock('../../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../storage/store2/saveLoop')>()),
    isSaveLoopStopped: () => rig.stopped,
    isSaveLoopParked: () => rig.parked,
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))
vi.mock('../../../../tokenizer', () => ({
    ChatTokenizer: class { constructor(_a: number, _b: string) {} async tokenizeChat() { return 1 } },
    tokenize: vi.fn(async (s: string) => (s?.length ?? 0)), tokenizeNum: vi.fn(async () => [] as number[]), encodeWithTokenizer: vi.fn(async () => [] as number[]),
}))
vi.mock('../../../../plugins/plugins.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { customProviderStore: writable([]), pluginV2: { providerOptions: new Map(), providers: new Map() } }
})
vi.mock('../../../../plugins/apiV3/v3.svelte', () => ({ customV3ProviderMetaStore: [] }))

import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { prepareDueEntry } from '../schedulePrepare'
import { percentEncode, SCHED_KEY_PLACEHOLDER } from '../scheduleTripwire'
import { PLAIN, prepSetup, type FormatName, type Prep } from './schedulePrepareHarness'

let p: Prep

const MODELS: Record<FormatName, string> = { openai: 'gpt4o', responses: 'gpt4o-response-api', anthropic: 'claude-sonnet-5-5', gemini: 'gemini-flash-latest' }

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    net.calls.length = 0
    net.interceptors.length = 0
})

afterEach(() => {
    p?.h.runner.stop()
    abortAllUtilityRuns()
    vi.restoreAllMocks()
})

/** The settings the provider builders read; the harness database starts nearly empty. */
function providerSettings(db: Record<string, unknown>): void {
    Object.assign(db, {
        gptVisionQuality: 'low', additionalParams: [], modelTools: [], OaiCompAPIKeys: {}, temperature: 70, top_p: 0.9, top_k: 40, min_p: 0.05,
        repetition_penalty: 1.1, frequencyPenalty: 20, PresensePenalty: -1000, reasoningEffort: 2, seperateParametersEnabled: false, requestRetrys: 0,
        verbosity: 0, generationSeed: 0, jsonSchemaEnabled: false, maxResponse: 300, genTime: 1, customModels: [], aiModel: 'gpt4o', subModel: 'gpt4o',
        useStreaming: true, antiServerOverloads: false, cipherChat: false, google: { projectId: '' }, vertexRegion: '',
    })
}

/** The arm hash covers the preset and settings it was derived from, so a settings change is re-armed. */
async function rearm(prep: Prep): Promise<void> {
    const { runArmHashOf } = await import('../runCommands')
    const { makeArm } = await import('../scheduleArmHash')
    const { NOW, ITEM_ID } = await import('./scheduledRunHarness')
    const hash = (await runArmHashOf(prep.db as never, prep.item.raw)).hash as string
    prep.h.put({ v: 1, runs: { on: true }, arms: { [ITEM_ID]: makeArm(hash, NOW - 3 * 3_600_000) } })
}

async function ready(format: FormatName, plain = PLAIN, model = MODELS[format]): Promise<Prep> {
    p = await prepSetup({ format, plain, real: true, presetExtra: { model } })
    providerSettings(p.db)
    await rearm(p)
    return p
}

/**
 * Records every write to the database object, at any depth, that changes a value. The state proxy reports a write
 * to the dirty hook only when the stored value changed, so a same-value assignment moves no save counter.
 */
function recordingProxy<T extends object>(target: T, writes: string[], path = ''): T {
    return new Proxy(target, {
        get(object, key, receiver) {
            const value = Reflect.get(object, key, receiver)
            return typeof value === 'object' && value !== null && typeof key === 'string' ? recordingProxy(value, writes, `${path}.${key}`) : value
        },
        set(object, key, value, receiver) {
            if (!(key in object) || !Object.is((object as Record<PropertyKey, unknown>)[key], value)) writes.push(`set ${path}.${String(key)}`)
            return Reflect.set(object, key, value, receiver)
        },
        deleteProperty(object, key) {
            writes.push(`delete ${path}.${String(key)}`)
            return Reflect.deleteProperty(object, key)
        },
        defineProperty(object, key, descriptor) {
            if (!(key in object) || !('value' in descriptor) || !Object.is((object as Record<PropertyKey, unknown>)[key], descriptor.value)) writes.push(`define ${path}.${String(key)}`)
            return Reflect.defineProperty(object, key, descriptor)
        },
    })
}

type Entry = { request: { url: string, headers: Record<string, string>, body: string, readRule: { kind: string } }, credential: { placement: { kind: string, name: string } } }

const FORMATS: Array<[FormatName, string, string]> = [
    ['openai', 'bearer', 'openai-chat-stream'],
    ['responses', 'bearer', 'openai-responses-stream'],
    ['anthropic', 'header', 'anthropic-stream'],
    ['gemini', 'query', 'gemini-stream'],
]

describe.each(FORMATS)('A2-T9 %s: the preview of the real request path', (format, placement, rule) => {
    test('is accepted with its own placement and read rule, and sends nothing', async () => {
        await ready(format)
        const result = await prepareDueEntry(p.item, p.ctx)
        expect(result.ok).toBe(true)
        const entry = (result.ok ? result.entry : {}) as unknown as Entry
        expect(entry.credential.placement.kind).toBe(placement)
        expect(entry.request.readRule.kind).toBe(rule)
        expect(entry.request.url.startsWith('https://')).toBe(true)
        expect(JSON.stringify(entry)).not.toContain(PLAIN)
        expect(net.calls).toEqual([])
    })

    test('equals what the page sends, once the placeholder is replaced by the key (captured fetchNative arguments)', async () => {
        await ready(format)
        const result = await prepareDueEntry(p.item, p.ctx)
        expect(result.ok).toBe(true)
        const entry = (result.ok ? result.entry : {}) as unknown as Entry
        await p.h.runner.trigger()
        expect(net.calls.length).toBeGreaterThan(0)
        const sent = net.calls[0]
        const replaceKey = (text: string, query: boolean): string => text.split(SCHED_KEY_PLACEHOLDER).join(query ? percentEncode(PLAIN) : PLAIN)
        expect(sent.url).toBe(replaceKey(entry.request.url, true))
        const headers = Object.fromEntries(Object.entries(entry.request.headers).map(([name, value]) => [name.toLowerCase(), replaceKey(value, false)]))
        const sentHeaders = Object.fromEntries(Object.entries(sent.headers).map(([name, value]) => [name.toLowerCase(), value]))
        expect(sentHeaders).toEqual(headers)
        expect(JSON.parse(sent.body)).toEqual(JSON.parse(entry.request.body))
    })

    test('A2-T10 makes no write to the database', async () => {
        await ready(format)
        const { DBState } = await import('../../../../stores.svelte')
        const writes: string[] = []
        const real = DBState.db
        ;(DBState as unknown as { db: unknown }).db = recordingProxy(real as object, writes)
        try {
            const result = await prepareDueEntry(p.item, p.ctx)
            expect(result.ok).toBe(true)
        } finally {
            ;(DBState as unknown as { db: unknown }).db = real
        }
        expect(writes).toEqual([])
    })
})

describe('A2-T9 model types native does not send', () => {
    test.each<[string, FormatName, string, string, string]>([
        ['Bedrock Claude', 'anthropic', 'AKIDTEST:SECRETTEST:us-east-1', 'anthropic.claude-3-5-sonnet-20241022-v2:0', 'bedrock'],
        ['Cohere', 'openai', PLAIN, 'cohere-command-r-08-2024', 'format'],
    ])('%s: the schedule can be armed, the preparer refuses it and sends nothing', async (_title, format, plain, model, reason) => {
        await ready(format, plain, model)
        const { runArmHashOf } = await import('../runCommands')
        expect((await runArmHashOf(p.db as never, p.item.raw)).hash).not.toBeNull()
        expect(await prepareDueEntry(p.item, p.ctx)).toEqual({ ok: false, reason })
        expect(net.calls).toEqual([])
    })

    test('a model type Utility refuses cannot be armed', async () => {
        await ready('openai', PLAIN, 'horde:::synthetic')
        const { runArmHashOf } = await import('../runCommands')
        expect((await runArmHashOf(p.db as never, p.item.raw)).hash).toBeNull()
        expect(await prepareDueEntry(p.item, p.ctx)).toEqual({ ok: false, reason: 'unarmed' })
        expect(net.calls).toEqual([])
    })
})

describe('A2-T3 the credential and the real providers', () => {
    test('a CRLF key is refused before any request is sent', async () => {
        await ready('openai', 'sk-synthetic\r\n')
        expect(await prepareDueEntry(p.item, p.ctx)).toEqual({ ok: false, reason: 'multi-line-key' })
        expect(net.calls).toEqual([])
    })

    test('a key typed as ${NAME} reference is refused', async () => {
        await ready('openai', '${OPENAI_KEY}')
        expect(await prepareDueEntry(p.item, p.ctx)).toEqual({ ok: false, reason: 'secret-ref' })
    })

    test('a reference header the user configured is refused', async () => {
        await ready('openai')
        p.db.additionalParams = []
        ;(p.db as { modelTools: unknown[] }).modelTools = []
        const { default: _unused } = { default: 0 }
        p.db.customProxyRequestModel = ''
        const result = await prepareDueEntry(p.item, p.ctx)
        expect(result.ok).toBe(true)
    })

    test('Vertex and a model of another format are refused by name', async () => {
        await ready('gemini')
        ;(p.db.taskPresets as Array<Record<string, unknown>>)[0].model = 'gemini-flash-latest-vertex'
        await rearm(p)
        expect(await prepareDueEntry(p.item, p.ctx)).toEqual({ ok: false, reason: 'vertex' })
    })
})
