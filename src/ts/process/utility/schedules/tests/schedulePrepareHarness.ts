import { vi } from 'vitest'
import type { LLMFormat } from 'src/ts/model/modellist'
import type { Connection } from 'src/ts/connections/connections'
import type { PrepareContext, PrepareItem } from '../scheduledRequestRest'
import type { Harness, SetupOptions } from './scheduledRunHarness'
import { rig } from './scheduledRunRig'

/**
 * The fixture of the due-entry preparer tests. It imports nothing the preparer imports at load time: the vault fake is built
 * here so a `vi.mock` factory can load this file, and everything that reaches the code under test is imported on demand.
 *
 * The preview is scripted like the real request path scripts it: the request mock sets the fields the real attempt sets on its
 * argument object (`modelInfo`, `aiModel`, `keyField`, `sentKeyField`, `customURL`) and answers the JSON of
 * `{url, body, headers}` that every provider's `previewBody` branch returns. Keys, envelopes and hosts are synthetic.
 */

export const PLAIN = 'sk-synthetic-key-1234'

/** The fake Keystore: envelopes follow the real v1 layout (`[0x01][keyId 8][IV 12][ciphertext||tag]`, base64). */
export const vaultState = { n: 0, unwraps: [] as string[], codes: new Map<string, string>(), hold: false, held: [] as Array<() => void>, wraps: [] as string[] }
export const encodeEnvelope = (plain: string): string => {
    vaultState.n += 1
    return Buffer.concat([Buffer.from([1]), Buffer.alloc(8, vaultState.n), Buffer.alloc(12, 7), Buffer.from(plain, 'utf8'), Buffer.alloc(16, 9)]).toString('base64')
}
const decodeEnvelope = (envelope: string): string => {
    const body = Buffer.from(envelope, 'base64')
    return body.subarray(21, body.length - 16).toString('utf8')
}
const gate = <T,>(value: T): Promise<T> => (vaultState.hold ? new Promise<T>((resolve) => { vaultState.held.push(() => resolve(value)) }) : Promise.resolve(value))
export const vaultFake = {
    wrapKey: vi.fn(async (plain: string) => {
        vaultState.wraps.push(plain)
        return gate({ ok: true as const, value: encodeEnvelope(plain) })
    }),
    unwrapKey: vi.fn(async (envelope: string) => {
        vaultState.unwraps.push(envelope)
        const code = vaultState.codes.get(envelope)
        return gate(code === undefined ? { ok: true as const, value: decodeEnvelope(envelope) } : { ok: false as const, code })
    }),
    watchdogFired: () => false,
}

export function resetVaultFake(): void {
    vaultState.n = 0
    vaultState.unwraps.length = 0
    vaultState.wraps.length = 0
    vaultState.codes.clear()
    vaultState.hold = false
    vaultState.held.length = 0
    vaultFake.wrapKey.mockClear()
    vaultFake.unwrapKey.mockClear()
}

export async function releaseVault(): Promise<void> {
    vaultState.hold = false
    for (const fn of vaultState.held.splice(0)) {
        fn()
    }
    await new Promise<void>((resolve) => { setTimeout(resolve, 0) })
}

export type FormatName = 'openai' | 'responses' | 'anthropic' | 'gemini'

export type Scripted = {
    format: FormatName
    /** Replaces the preview url, headers and body after the default is built. */
    edit?: (preview: { url: string, headers: Record<string, string>, body: Record<string, unknown> }) => void
    /** The model info the attempt resolves; the default is the format's own. */
    modelInfo?: Partial<{ id: string, internalID: string, format: LLMFormat, flags: number[] }>
    /** The key the preview places; the default is the connection's plain key. */
    placedKey?: string
    /** Fields the attempt leaves on the argument: the credential source. */
    keyField?: string | null
    /** A response that replaces the preview: a refusal as the entry gate or the vault would give it. */
    answer?: { type: 'fail', result: string, noRetry?: boolean, pinRefusal?: string }
    /** Keeps the arguments the request mock was called with. */
    seen?: unknown[]
}

const PROVIDER: Record<FormatName, { provider: Connection['provider'], field: string }> = {
    openai: { provider: 'openai', field: 'openAIKey' },
    responses: { provider: 'openai', field: 'openAIKey' },
    anthropic: { provider: 'anthropic', field: 'claudeAPIKey' },
    gemini: { provider: 'google', field: 'google.accessToken' },
}

export type Prep = {
    h: Harness
    db: Record<string, unknown>
    conn: Connection
    item: PrepareItem
    ctx: PrepareContext
    script: Scripted
    /** Installs the request mock for the current `script`. */
    arm(): Promise<void>
}

export type PrepOptions = SetupOptions & {
    format?: FormatName, plain?: string, envelope?: string, estimate?: number, stamp?: string | null | 'unknown'
    /** Leaves the model request alone: the test runs the real request path (its preview and its send). */
    real?: boolean
}

/** The real harness plus a vault host over one wrapped connection and a scripted preview. */
export async function prepSetup(options: PrepOptions = {}): Promise<Prep> {
    const { setup, ITEM_ID, NOW } = await import('./scheduledRunHarness')
    const { DBState } = await import('../../../../stores.svelte')
    const { LLMFormat } = await import('src/ts/model/modellist')
    const { installVaultHost, resetVaultStoreForTest } = await import('src/ts/connections/keyVaultStore.svelte')
    const { recordBootBaseline, resetBootBaselineForTests } = await import('src/ts/storage/store2/baselineStamp')
    const format = options.format ?? 'openai'
    resetVaultFake()
    resetVaultStoreForTest()
    resetBootBaselineForTests()
    const h = await setup(options)
    const db = DBState.db as unknown as Record<string, unknown>
    const conn: Connection = {
        id: 'conn-1', name: 'Synthetic', provider: PROVIDER[format].provider, key: '', keyWrapped: options.envelope ?? encodeEnvelope(options.plain ?? PLAIN),
    }
    db.connections = [conn]
    const state = db as { connections: Connection[] }
    installVaultHost({
        platform: 'vault',
        findConnection: (id) => state.connections.find((candidate) => candidate.id === id),
        listConnections: () => state.connections,
        requestSaveNow: () => { },
        markBootWrite: () => { },
        isReadOnlyPage: () => false,
        notify: { keepPlain: () => { }, wrapped: () => { }, reentry: () => { } },
        messages: { keyUnavailable: () => 'unavailable' },
    })
    if (options.stamp === 'unknown') {
        recordBootBaseline('unknown')
    } else {
        recordBootBaseline({ stamp: options.stamp === undefined ? null : options.stamp })
    }
    const script: Scripted = { format }
    const prep: Prep = {
        h, db, conn,
        item: { id: ITEM_ID, raw: (db.utilitySchedules as Array<Record<string, unknown>>)[0] as PrepareItem['raw'] },
        ctx: { now: NOW, zone: 'UTC', port: h.port, estimate: async () => options.estimate ?? 42 },
        script,
        async arm() {
            const formats: Record<FormatName, LLMFormat> = {
                openai: LLMFormat.OpenAICompatible, responses: LLMFormat.OpenAIResponseAPI, anthropic: LLMFormat.Anthropic, gemini: LLMFormat.GoogleCloud,
            }
            rig.request.mockImplementation(async (arg: Record<string, unknown>) => {
                script.seen?.push(arg)
                const base = { id: script.format, internalID: `${script.format}-model`, format: formats[script.format], flags: [] as number[] }
                arg.modelInfo = { ...base, ...script.modelInfo }
                arg.aiModel = arg.staticModel
                arg.extractJson = typeof arg.extractJson === 'string' ? arg.extractJson : ''
                arg.useStreaming = true
                const field = script.keyField === undefined ? PROVIDER[script.format].field : script.keyField
                if (field !== null) {
                    arg.keyField = field
                    arg.sentKeyField = field
                }
                if (script.answer !== undefined) {
                    return script.answer
                }
                const key = script.placedKey ?? options.plain ?? PLAIN
                const preview = defaultPreview(script.format, key, arg)
                script.edit?.(preview)
                return { type: 'success', result: JSON.stringify(preview) }
            })
        },
    }
    if (options.real !== true) {
        await prep.arm()
    }
    return prep
}

function defaultPreview(format: FormatName, key: string, arg: Record<string, unknown>): { url: string, headers: Record<string, string>, body: Record<string, unknown> } {
    const messages = arg.formated
    switch (format) {
        case 'openai':
            return {
                url: 'https://api.example.invalid/v1/chat/completions',
                headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
                body: { model: 'synthetic', messages, stream: true, max_tokens: arg.maxTokens },
            }
        case 'responses':
            return {
                url: 'https://api.example.invalid/v1/responses',
                headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
                body: { model: 'synthetic', input: messages, max_output_tokens: arg.maxTokens },
            }
        case 'anthropic':
            return {
                url: 'https://api.example.invalid/v1/messages',
                headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', accept: 'application/json' },
                body: { model: 'synthetic', messages, stream: true, max_tokens: arg.maxTokens },
            }
        case 'gemini':
            return {
                url: `https://api.example.invalid/v1beta/models/synthetic:streamGenerateContent?key=${key}&alt=sse`,
                headers: { 'Content-Type': 'application/json' },
                body: { contents: messages },
            }
    }
}
