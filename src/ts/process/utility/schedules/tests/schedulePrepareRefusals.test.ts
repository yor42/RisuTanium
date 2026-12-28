// @vitest-environment jsdom

/**
 * The due-entry preparer, the refusal side: one row per typed reason, and which reasons are transient. Same real and mocked
 * parts as schedulePrepare.test.ts. A refusal never writes: the database, the state file and the vault are unchanged by it.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rig } from './scheduledRunRig'

const hoisted = vi.hoisted(() => ({ interceptors: [] as unknown[], mcp: { enabled: false } }))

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
vi.mock('../../../request/request', () => ({ requestChatDataMain: rig.request, requestChatData: rig.outer }))
vi.mock('../../../../storage/tauriByteTransport', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../../storage/tauriByteTransport')>()), isDesktopTransport: () => true }))
vi.mock('../../../../stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: -1 }, bodyIntercepterStore: hoisted.interceptors }))
vi.mock('../../../mcp/library/mcpServerRecord', () => ({
    readServerList: () => ({ ok: true, entries: [{ index: 0, raw: {}, shared: false, read: { ok: true, record: { id: 'srv-1' } } }] }),
}))
vi.mock('../../../mcp/library/mcpServerModel.svelte', () => ({ workspacesReferencing: () => (hoisted.mcp.enabled ? [{ id: 'w1', name: 'W' }] : []) }))
vi.mock('../../../../globalApi.svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../globalApi.svelte')>()),
    afterNextSaveCommit: vi.fn(),
    getCommittedSaveMarkCount: vi.fn(() => 0),
    getSaveMarkCount: vi.fn(() => 0),
    isSavingStopped: vi.fn(() => false),
    onSavingStopped: vi.fn(() => () => {}),
    requestSaveNow: vi.fn(),
}))
vi.mock('../../../../storage/store2/saveLoop', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../../../storage/store2/saveLoop')>()),
    isSaveLoopStopped: () => rig.stopped,
    isSaveLoopParked: () => rig.parked,
}))
vi.mock('../../../../studio/edit/saveAck.svelte', () => ({ ACK_BOUND_MS: 30_000, ACK_CEILING_MS: 120_000 }))

import { LLMFormat } from 'src/ts/model/modellist'
import { setConnectionKey } from 'src/ts/connections/keyAccess'
import { setPageStorageMode } from '../../../../storage/pageStorageMode'
import { getSavedConversation } from '../../conversations/conversationStore'
import { abortAllUtilityRuns } from '../../utilityRuns.svelte'
import { prepareDueEntry } from '../schedulePrepare'
import { isTransientRefusal, type PrepareRefusal } from '../scheduledRequestRest'
import { ITEM_ID, NOW, SLOT, SLOT_AT } from './scheduledRunHarness'
import { PLAIN, prepSetup, releaseVault, vaultState, type FormatName, type PrepOptions, type Prep } from './schedulePrepareHarness'
import { SCHED_KEY_PLACEHOLDER } from '../scheduleTripwire'

let p: Prep

beforeEach(() => {
    setPageStorageMode({ kind: 'store2' })
    hoisted.interceptors.length = 0
    hoisted.mcp.enabled = false
})

afterEach(() => {
    p?.h.runner.stop()
    abortAllUtilityRuns()
    vi.restoreAllMocks()
})

async function ready(options: PrepOptions = {}): Promise<Prep> {
    p = await prepSetup(options)
    return p
}

const prepare = () => prepareDueEntry(p.item, p.ctx)
const final = (reason: PrepareRefusal) => ({ ok: false, reason })
const transient = (reason: PrepareRefusal) => ({ ok: false, reason, transient: true })
const tick = () => new Promise<void>((resolve) => { setTimeout(resolve, 0) })

async function heldVaultCall(): Promise<void> {
    for (let i = 0; i < 400 && vaultState.held.length === 0; i++) {
        await tick()
    }
    expect(vaultState.held.length).toBeGreaterThan(0)
}

describe('A2-T1 the refusals, one row each', () => {
    test('unarmed: no arm, and an arm of a definition that has since changed', async () => {
        await ready({ armed: false })
        expect(await prepare()).toEqual(final('unarmed'))
        await ready()
        ;(p.db.utilitySchedules as Array<Record<string, unknown>>)[0].text = 'edited after the arm'
        expect(await prepare()).toEqual(final('unarmed'))
    })

    test('unarmed: an item the list cannot read as a run item', async () => {
        await ready()
        expect(await prepareDueEntry({ id: ITEM_ID, raw: { v: 1, id: ITEM_ID } }, p.ctx)).toEqual(final('unarmed'))
    })

    test('paused', async () => {
        await ready({ paused: true })
        expect(await prepare()).toEqual(final('paused'))
    })

    test('conversation: gone, and a workspace conversation', async () => {
        await ready({ itemExtra: { target: { kind: 'utility', conversationId: 'nope' } } })
        expect(await prepare()).toEqual(final('conversation'))
        await ready()
        const saved = getSavedConversation('c1')!
        saved.record.workspaceId = 'w1'
        expect(await prepare()).toEqual(final('conversation'))
    })

    test('stamp-unknown', async () => {
        await ready({ stamp: 'unknown' })
        expect(await prepare()).toEqual(final('stamp-unknown'))
    })

    test('a known stamp is carried into the entry', async () => {
        await ready({ stamp: 'stamp-7' })
        const result = await prepare()
        expect(result.ok && result.entry.stamp).toBe('stamp-7')
    })

    test('http: a plain-text URL, or one that is only the scheme', async () => {
        await ready()
        p.script.edit = (preview) => { preview.url = 'http://api.example.invalid/v1/chat/completions' }
        expect(await prepare()).toEqual(final('http'))
        p.script.edit = (preview) => { preview.url = 'https://' }
        expect(await prepare()).toEqual(final('http'))
    })

    test('vertex, bedrock and every other format', async () => {
        await ready()
        p.script.modelInfo = { format: LLMFormat.VertexAIGemini }
        expect(await prepare()).toEqual(final('vertex'))
        p.script.modelInfo = { format: LLMFormat.AWSBedrockClaude }
        expect(await prepare()).toEqual(final('bedrock'))
        for (const format of [LLMFormat.Mistral, LLMFormat.Ollama, LLMFormat.Cohere, LLMFormat.AnthropicLegacy, LLMFormat.NanoGPT, LLMFormat.OpenAILegacyInstruct]) {
            p.script.modelInfo = { format }
            expect(await prepare()).toEqual(final('format'))
        }
        p.script.modelInfo = { format: LLMFormat.Plugin }
        expect(await prepare()).toEqual(final('needs-plugin'))
    })

    test('S2 needs-plugin: a preset on the Plugin Legacy model is accepted by the real resolve and refused by the preparer', async () => {
        await ready({ presetExtra: { model: 'custom' } })
        expect(await prepare()).toEqual(final('needs-plugin'))
        expect(rig.request).not.toHaveBeenCalled()
    })

    test('S2 needs-plugin: a preset on a registered plugin provider model is accepted by the real resolve and refused by the preparer', async () => {
        const { customV3ProviderMetaStore } = await import('src/ts/plugins/apiV3/v3.svelte')
        const { getModelInfo } = await import('src/ts/model/modellist')
        const base = getModelInfo('some-unknown-model')
        customV3ProviderMetaStore.push({ ...base, id: 'pluginmodel:::sched', name: 'sched', shortName: 'sched', fullName: 'sched', internalID: 'pluginmodel:::sched', format: LLMFormat.Plugin })
        try {
            await ready({ presetExtra: { model: 'pluginmodel:::sched' } })
            expect(await prepare()).toEqual(final('needs-plugin'))
            expect(rig.request).not.toHaveBeenCalled()
        } finally {
            customV3ProviderMetaStore.length = 0
        }
    })

    test('format: Claude batching posts elsewhere after the preview point', async () => {
        await ready({ format: 'anthropic' })
        p.db.claudeBatching = true
        expect(await prepare()).toEqual(final('format'))
    })

    test('format: a preview that is not the url, body and headers JSON, and a failed preview', async () => {
        await ready()
        rig.request.mockImplementation(async (arg: Record<string, unknown>) => {
            arg.modelInfo = { id: 'x', internalID: 'x', format: LLMFormat.OpenAICompatible, flags: [] }
            return { type: 'success', result: 'not json' }
        })
        expect(await prepare()).toEqual(final('format'))
        p.script.answer = { type: 'fail', result: 'blocked' }
        await p.arm()
        expect(await prepare()).toEqual(final('format'))
    })

    test('a failed preview that ends without a retry is a key the vault cannot read yet: transient', async () => {
        await ready()
        p.script.answer = { type: 'fail', result: 'key unavailable', noRetry: true }
        await p.arm()
        expect(await prepare()).toEqual(transient('key-unavailable'))
    })

    test('a pin refusal is final', async () => {
        await ready()
        p.script.answer = { type: 'fail', result: 'pin', noRetry: true, pinRefusal: 'mismatch' }
        await p.arm()
        expect(await prepare()).toEqual(final('format'))
    })

    test('secret-ref: a reference in a header, in the URL, or typed as the key', async () => {
        await ready()
        p.script.edit = (preview) => { preview.headers['X-Token'] = '${TOKEN}' }
        expect(await prepare()).toEqual(final('secret-ref'))
        p.script.edit = (preview) => { preview.url += '?q=${K}' }
        expect(await prepare()).toEqual(final('secret-ref'))
        p.script.edit = (preview) => { preview.headers['X-Token'] = 'Bearer ${TOKEN}' }
        expect(await prepare()).toEqual(final('secret-ref'))
        await ready({ plain: '${OPENAI_KEY}' })
        p.script.placedKey = '${OPENAI_KEY}'
        expect(await prepare()).toEqual(final('secret-ref'))
    })

    test('secret-ref: a reference in the URL path or in a header name', async () => {
        await ready()
        p.script.edit = (preview) => { preview.url = `${preview.url}/\${K}/chat` }
        expect(await prepare()).toEqual(final('secret-ref'))
        p.script.edit = (preview) => { preview.headers['X-${TOKEN}'] = 'v' }
        expect(await prepare()).toEqual(final('secret-ref'))
    })

    test('key-unknown: no field names a connection, or the connection is gone', async () => {
        await ready()
        p.script.keyField = null
        expect(await prepare()).toEqual(final('key-unknown'))
        p.script.keyField = 'openAIKey'
        p.db.connections = []
        expect(await prepare()).toEqual(final('key-unknown'))
    })

    test('key-not-wrapped: a plain key is never put in an entry', async () => {
        await ready()
        p.conn.key = PLAIN
        delete p.conn.keyWrapped
        expect(await prepare()).toEqual(final('key-not-wrapped'))
    })

    test('key-not-wrapped: a plain key beside an envelope is refused too', async () => {
        await ready()
        p.conn.key = PLAIN
        expect(typeof p.conn.keyWrapped).toBe('string')
        const result = await prepare()
        expect(result.ok).toBe(false)
        expect(result.ok === false && ['key-not-wrapped', 'key-pending']).toContain(result.ok === false ? result.reason : '')
    })

    test('secret-ref: a stored key that carries a reference opener the preview patterns miss', async () => {
        await ready({ plain: 'sk-${abc' })
        p.script.placedKey = 'sk-${abc'
        expect(await prepare()).toEqual(final('secret-ref'))
    })

    test('key-reentry: an envelope this device can never read', async () => {
        await ready()
        vaultState.codes.set(p.conn.keyWrapped as string, 'invalidated')
        expect(await prepare()).toEqual(final('key-reentry'))
    })

    test('multi-line-key: a control character in the stored key, CRLF included', async () => {
        for (const plain of ['sk-a\nsk-b', 'sk-abc\r\n', 'sk-a\u007fb', 'sk-a\u0001b']) {
            await ready({ plain })
            p.script.placedKey = plain.split(/\r?\n/)[0]
            expect(await prepare()).toEqual(final('multi-line-key'))
        }
    })

    test('key-mismatch: the preview placed another key than the connection holds', async () => {
        await ready()
        p.script.placedKey = 'sk-synthetic-OTHER'
        expect(await prepare()).toEqual(final('key-mismatch'))
        await ready({ format: 'gemini' })
        p.script.placedKey = 'sk-synthetic-OTHER'
        expect(await prepare()).toEqual(final('key-mismatch'))
        await ready({ format: 'anthropic' })
        p.script.placedKey = 'sk-synthetic-OTHER'
        expect(await prepare()).toEqual(final('key-mismatch'))
    })

    test('needs-plugin: a Hybrid run waits for the app only when a plugin the user allowed has an interceptor', async () => {
        const { setMayEditGuardedRequests } = await import('src/ts/plugins/apiV3/pluginRequestEdits.svelte')
        await ready({ conversationExtra: { mode: 'hybrid' } })
        setMayEditGuardedRequests('allowed', true)
        try {
            hoisted.interceptors.push({ scriptHash: 'other', callback: () => undefined })
            expect((await prepare()).ok).toBe(true)
            hoisted.interceptors.push({ scriptHash: 'allowed', callback: () => undefined })
            expect(await prepare()).toEqual(final('needs-plugin'))
            setMayEditGuardedRequests('allowed', false)
            expect((await prepare()).ok).toBe(true)
        } finally {
            setMayEditGuardedRequests('allowed', false)
        }
    })

    test('needs-plugin: an active body interceptor on an unbound Utility run, not on a Hybrid run', async () => {
        await ready()
        hoisted.interceptors.push({ callback: () => undefined })
        expect(await prepare()).toEqual(final('needs-plugin'))
        await ready({ conversationExtra: { mode: 'hybrid' } })
        const result = await prepare()
        expect(result.ok).toBe(true)
    })

    test('needs-tools: tools in the body; an MCP server ticked in some workspace refuses nothing (MC-17084)', async () => {
        await ready()
        p.script.edit = (preview) => { preview.body.tools = [{ type: 'function', function: { name: 'x' } }] }
        expect(await prepare()).toEqual(final('needs-tools'))
        p.script.edit = (preview) => { preview.body.tool_choice = 'auto' }
        expect(await prepare()).toEqual(final('needs-tools'))
        p.script.edit = (preview) => { preview.body.tools = [] }
        expect((await prepare()).ok).toBe(true)
        p.script.edit = undefined
        hoisted.mcp.enabled = true
        expect((await prepare()).ok).toBe(true)
    })

    const fn = { type: 'function', function: { name: 'x' } }
    test.each<[FormatName, string, Record<string, unknown>]>([
        ['anthropic', 'the dated search', { tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }] }],
        ['anthropic', 'two searches and a tool choice', { tools: [{ type: 'web_search_20250305' }, { type: 'web_search_20260209' }], tool_choice: { type: 'auto' } }],
        ['responses', 'the search', { tools: [{ type: 'web_search' }] }],
        ['responses', 'the preview search', { tools: [{ type: 'web_search_preview' }] }],
        ['responses', 'dated searches', { tools: [{ type: 'web_search_2025_08_26' }, { type: 'web_search_preview_2025_03_11' }], tool_choice: 'required' }],
        ['openai', 'the OpenRouter search', { tools: [{ type: 'openrouter:web_search' }] }],
        ['openai', 'the other two searches', { tools: [{ type: 'web_search' }, { type: 'browser_search' }], tool_choice: 'auto' }],
        ['gemini', 'one search object', { tools: { googleSearch: {} } }],
        ['gemini', 'a list in both spellings, with a tool config', { tools: [{ google_search: {} }, { googleSearchRetrieval: {} }, { google_search_retrieval: {} }], toolConfig: {}, tool_config: {} }],
        ['openai', 'empty functions', { functions: [] }],
    ])('allowed, %s: %s', async (format, _name, members) => {
        await ready({ format })
        p.script.edit = (preview) => { Object.assign(preview.body, members) }
        expect((await prepare()).ok).toBe(true)
    })

    test.each<[FormatName, string, Record<string, unknown>]>([
        ['anthropic', 'a search and a function', { tools: [{ type: 'web_search_20250305' }, { name: 'x', input_schema: {} }] }],
        ['anthropic', 'another format\'s search', { tools: [{ type: 'web_search' }] }],
        ['anthropic', 'the server fetch tool', { tools: [{ type: 'web_fetch_20250910' }] }],
        ['responses', 'a search and a function', { tools: [{ type: 'web_search' }, { type: 'function', name: 'x' }] }],
        ['responses', 'another format\'s search', { tools: [{ type: 'web_search_20250305' }] }],
        ['openai', 'a search and a function', { tools: [{ type: 'web_search' }, fn] }],
        ['openai', 'a builtin function the app has to answer', { tools: [{ type: 'builtin_function', function: { name: '$web_search' } }] }],
        ['openai', 'another format\'s search', { tools: [{ type: 'web_search_preview' }] }],
        ['openai', 'a single object', { tools: { type: 'web_search' } }],
        ['openai', 'functions beside a search', { tools: [{ type: 'web_search' }], functions: [{ name: 'x' }] }],
        ['openai', 'functions alone', { functions: [{ name: 'x' }] }],
        ['openai', 'a tool choice alone', { tool_choice: 'auto' }],
        ['openai', 'a tool choice beside an empty list', { tools: [], tool_choice: 'auto' }],
        ['gemini', 'a tool config alone', { toolConfig: {} }],
        ['gemini', 'a snake case tool config alone', { tool_config: {} }],
        ['gemini', 'a search and a function in one object', { tools: { googleSearch: {}, functionDeclarations: [] } }],
        ['gemini', 'a search and a function entry', { tools: [{ googleSearch: {} }, { functionDeclarations: [{ name: 'x' }] }] }],
        ['gemini', 'an empty object', { tools: [{}] }],
        ['gemini', 'code execution', { tools: [{ codeExecution: {} }] }],
        ['gemini', 'a text', { tools: 'googleSearch' }],
        ['openai', 'an entry that is not an object', { tools: ['web_search'] }],
    ])('needs-tools, %s: %s', async (format, _name, members) => {
        await ready({ format })
        p.script.edit = (preview) => { Object.assign(preview.body, members) }
        expect(await prepare()).toEqual(final('needs-tools'))
    })

    test('T3b-10b tools-marked: an armed tools item is refused before any preview or key read; without the member it prepares', async () => {
        await ready({ itemExtra: { tools: true, onException: 'skip' } })
        rig.request.mockClear()
        expect(await prepare()).toEqual(final('tools-marked'))
        expect(rig.request).not.toHaveBeenCalled()
        expect(isTransientRefusal('tools-marked')).toBe(false)
        await ready()
        expect((await prepare()).ok).toBe(true)
    })

    test('header-control: CR, LF, NUL, DEL, a bad name, a reserved name', async () => {
        await ready()
        for (const edit of [
            (headers: Record<string, string>) => { headers['X-A'] = 'a\r\nX-Evil: 1' },
            (headers: Record<string, string>) => { headers['X-A'] = 'a\u0000b' },
            (headers: Record<string, string>) => { headers['X-A'] = 'a\u007fb' },
            (headers: Record<string, string>) => { headers['X B'] = 'a' },
            (headers: Record<string, string>) => { headers['Host'] = 'example.invalid' },
            (headers: Record<string, string>) => { headers['content-length'] = '5' },
        ]) {
            p.script.edit = (preview) => { edit(preview.headers) }
            expect(await prepare()).toEqual(final('header-control'))
        }
    })

    test('placement: no key placement, two placements, a query form native would send differently', async () => {
        await ready()
        p.script.edit = (preview) => { delete preview.headers.Authorization }
        expect(await prepare()).toEqual(final('placement'))
        p.script.edit = (preview) => { preview.headers['x-api-key'] = PLAIN }
        expect(await prepare()).toEqual(final('placement'))
        await ready({ format: 'gemini', plain: 'sk a' })
        p.script.placedKey = 'sk a'
        expect(await prepare()).toEqual(final('placement'))
    })

    test('tripwire: a copy of the key left in the body, in any form', async () => {
        await ready()
        for (const copy of [PLAIN, btoa(PLAIN), btoa(PLAIN).replace(/=+$/, ''), encodeURIComponent(PLAIN)]) {
            p.script.edit = (preview) => { preview.body.leak = copy }
            expect(await prepare()).toEqual(final('tripwire'))
        }
        p.script.edit = (preview) => { preview.body.again = SCHED_KEY_PLACEHOLDER }
        expect(await prepare()).toEqual(final('tripwire'))
    })

    test('too-large: the entry must fit its share of the due file', async () => {
        await ready()
        p.script.edit = (preview) => { preview.body.padding = 'x'.repeat(600_000) }
        expect(await prepare()).toEqual(final('too-large'))
        p.script.edit = (preview) => { preview.body.padding = 'x'.repeat(300_000) }
        expect((await prepare()).ok).toBe(true)
    })

    /** Fills the list up to `count` runs: the prepared one and copies under other ids. */
    function storeRuns(count: number): void {
        const list = p.db.utilitySchedules as Array<Record<string, unknown>>
        p.db.utilitySchedules = [...list, ...Array.from({ length: count - list.length }, (_, n) => ({ ...structuredClone(list[0]), id: `more-${n}` }))]
    }

    test.each([
        ['a limit below 20 gives fewer, larger shares', 1, 1, 600_000, true],
        ['a large limit alone does not shrink the share', 1_000_000, 1, 300_000, true],
        ['with no limit a few runs share as 20 do', 0, 1, 300_000, true],
        ['with no limit 50 stored runs share the file', 0, 50, 200_000, false],
        ['50 stored runs share the file also under a lower limit', 1, 50, 200_000, false],
    ])('too-large: %s', async (_name, maxSchedules, stored, padding, fits) => {
        await ready({ seed: { caps: { maxSchedules } } })
        storeRuns(stored)
        p.script.edit = (preview) => { preview.body.padding = 'x'.repeat(padding) }
        const result = await prepare()
        expect(result.ok).toBe(fits)
        if (!fits) {
            expect(result).toEqual(final('too-large'))
        }
    })

    test('too-large at the exact bound: 159383 bytes fit 50 stored schedules, one more does not', async () => {
        const bound = Math.floor(0.95 * 8 * 1024 * 1024 / 50)
        expect(bound).toBe(159_383)
        const sizeFor = async (padding: number): Promise<{ ok: boolean, bytes: number }> => {
            await ready({ seed: { caps: { maxSchedules: 50 } } })
            storeRuns(50)
            p.script.edit = (preview) => { preview.body.padding = 'x'.repeat(padding) }
            const result = await prepare()
            return { ok: result.ok, bytes: result.ok ? new TextEncoder().encode(JSON.stringify(result.entry)).length : -1 }
        }
        const base = await sizeFor(1000)
        expect(base.ok).toBe(true)
        const fit = await sizeFor(1000 + bound - base.bytes)
        expect(fit).toEqual({ ok: true, bytes: bound })
        expect((await sizeFor(1000 + bound + 1 - base.bytes)).ok).toBe(false)
    })

    test('ledger-unreadable: an opaque ledger entry, and a ledger container that is not a map', async () => {
        await ready()
        const file = p.h.file()
        file.ledger = { [ITEM_ID]: 'garbage' }
        p.h.put(file)
        expect(await prepare()).toEqual(final('ledger-unreadable'))
        file.ledger = 5
        p.h.put(file)
        expect(await prepare()).toEqual(final('ledger-unreadable'))
    })

    test('no-slots: the window is empty, never an entry with slots []', async () => {
        await ready({ itemExtra: { trigger: { kind: 'wall', time: { h: 11, m: 55 }, repeat: { kind: 'once', date: '2026-12-18' } } } })
        expect(await prepare()).toEqual(final('no-slots'))
    })

    test('no-slots: a Once whose only slot the page itself claimed (guard: the input the claimed-revoke tests script)', async () => {
        await ready({ itemExtra: { trigger: { kind: 'wall', time: { h: 11, m: 55 }, repeat: { kind: 'once', date: '2026-12-19' } } } })
        expect((await prepare()).ok).toBe(true)
        const arms = p.h.file().arms as Record<string, { hash: string }>

        const claimed = await p.h.port.claim({ id: ITEM_ID, slot: SLOT, slotAt: SLOT_AT, armHash: arms[ITEM_ID].hash })

        expect(claimed.ok).toBe(true)
        expect(p.h.ledger()).toMatchObject({ state: 'claimed', slot: SLOT, slotAt: SLOT_AT })
        expect(await prepare()).toEqual(final('no-slots'))
    })
})

describe('A2-T15 a throw is a typed refusal', () => {
    test('a request that throws is prepare-threw, final', async () => {
        await ready()
        rig.request.mockImplementation(async () => { throw new Error('boom') })
        expect(await prepare()).toEqual(final('prepare-threw'))
    })

    test('an invalid zone is prepare-threw', async () => {
        await ready()
        p.ctx = { ...p.ctx, zone: 'Not/AZone' }
        expect(await prepare()).toEqual(final('prepare-threw'))
    })

    test('a refusal is a value: it never throws to the caller', async () => {
        await ready({ armed: false })
        await expect(prepare()).resolves.toMatchObject({ ok: false })
    })
})

describe('A2-T2 the transient refusals keep the old entry: pending, unavailable, changed', () => {
    test('key-pending: a typed key being wrapped is a key change in flight, transient', async () => {
        await ready()
        vaultState.hold = true
        void setConnectionKey(p.conn, 'sk-synthetic-typed-777')
        await tick()
        expect(await prepare()).toEqual(transient('key-pending'))
        await releaseVault()
    })

    test('key-unavailable: a transient vault failure, transient', async () => {
        await ready()
        vaultState.codes.set(p.conn.keyWrapped as string, 'unavailable')
        expect(await prepare()).toEqual(transient('key-unavailable'))
    })

    test('key-changed: the envelope is replaced while the vault read is in flight', async () => {
        await ready()
        vaultState.hold = true
        const run = prepare()
        await heldVaultCall()
        p.conn.keyWrapped = 'AAAA'
        await releaseVault()
        expect(await run).toEqual(transient('key-changed'))
    })

    test('key-changed: a key typed while the vault read is in flight', async () => {
        await ready()
        vaultState.hold = true
        const run = prepare()
        await heldVaultCall()
        void setConnectionKey(p.conn, 'sk-synthetic-typed-888')
        await tick()
        await releaseVault()
        const result = await run
        expect(result).toEqual(transient('key-changed'))
        await releaseVault()
    })

    test('exactly these three reasons are transient, and the classifier is the one the preparer uses', () => {
        const all: PrepareRefusal[] = [
            'unarmed', 'paused', 'conversation', 'stamp-unknown', 'format', 'vertex', 'bedrock', 'http', 'secret-ref', 'key-unknown', 'key-pending',
            'key-not-wrapped', 'key-unavailable', 'key-changed', 'key-reentry', 'multi-line-key', 'key-mismatch', 'needs-plugin', 'needs-tools',
            'header-control', 'placement', 'tripwire', 'too-large', 'ledger-unreadable', 'no-slots', 'prepare-threw',
        ]
        expect(all.filter((reason) => isTransientRefusal(reason))).toEqual(['key-pending', 'key-unavailable', 'key-changed'])
    })
})

describe('a refusal writes nothing', () => {
    test('the state file, the database and the vault are unchanged by a refused preparation', async () => {
        await ready()
        const file = JSON.stringify(p.h.file())
        const db = JSON.stringify(p.db)
        p.script.edit = (preview) => { preview.url = 'http://api.example.invalid' }
        expect(await prepare()).toEqual(final('http'))
        expect(JSON.stringify(p.h.file())).toBe(file)
        expect(JSON.stringify(p.db)).toBe(db)
        expect(vaultState.wraps).toEqual([])
        expect(p.h.loop.marks).toBe(0)
        expect(NOW).toBe(p.ctx.now)
    })
})
