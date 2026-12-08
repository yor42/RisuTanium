import { slotConnection, type Connection, type ConnectionHolder } from 'src/ts/connections/connections'
import { connectionKey, connectionNeedsReentry } from 'src/ts/connections/keyAccess'
import { resolveAdded } from 'src/ts/model/modelData/addedModels.svelte'
import { LLMModels } from 'src/ts/model/modellist'
import { LLMFormat, type LLMModel } from 'src/ts/model/types'
import { pickLine } from '../request/keyRing'
import type { KeyFieldId } from '../request/secretKey'

/**
 * The OpenAI-compatible route of a chat model for the approval judge (#1282): the URL, wire model and key a chat request of
 * that model would use, resolved from the database object passed in. It mirrors `requestOpenAI` and
 * `requestChatDataByFormat`; a model the judge cannot reproduce faithfully resolves to null and sends nothing.
 *
 * Invariants:
 *  - Null for: a plugin model, any non-OpenAI-compatible format, Ooba mode, `risu::` endpoints, `risu/free`, an empty wire
 *    model, an unknown id (never the api.openai.com fallback a chat request would take), an empty, relative or
 *    non-http(s) URL, a URL with userinfo, and a nanogpt route that carries an `X-Provider` header.
 *  - Fail closed: the route is non-null only when every input `requestOpenAI` reads for the model that can change the
 *    request body or headers is at a value known to be neutral. A key the resolver does not list is treated as able to
 *    steer the destination, because a gateway may route on any body key.
 *  - Additional parameters: the ones `requestOpenAI` would apply to the model (`getAdditionalParameters`: the proxy's
 *    always, a custom model's own `params`, any other model's only with apply-to-all) keep the route only when every
 *    applied entry is a non-header key whose first dotted segment is a generation key (`GENERATION_KEYS`). Any
 *    `header::` entry and any other body key make the route null.
 *  - OpenRouter: a non-empty `openrouterProvider` order, only or ignore list makes the route null, because chat sends it
 *    as `provider` and the judge request does not.
 *  - Headers: the judge sends Authorization and Content-Type only. The OpenRouter attribution headers (`X-Title`,
 *    `HTTP-Referer`) are dropped on purpose and declared in `droppedHeaders`.
 *  - The key is read from `route.connection`, the object the route was resolved against, never by slot name later, so a
 *    connection switched after the compare cannot change which key is sent.
 */

/** What the setting stores at opt-in and every decision compares against. Only the origin of the URL is kept. */
export interface JudgePin {
    model: string
    wireModel: string
    origin: string
}

export interface JudgeRoute {
    /** The chat model id the route was resolved for. */
    model: string
    wireModel: string
    /** The final chat-completions URL. */
    url: string
    origin: string
    keyField: KeyFieldId
    /** The connection that holds the key, resolved in the same step as the URL; undefined when the slot has none. */
    connection: Connection | undefined
    /** Headers a chat request of this model sends that the judge request leaves out. */
    droppedHeaders: readonly string[]
}

/** The database fields the resolver reads. The application database satisfies it. */
export interface RouteDb extends ConnectionHolder {
    customModels?: { id: string, internalId?: string, format?: number, connectionId?: string, params?: string }[]
    additionalParams?: [string, string][]
    applyAdditionalParamsToAll?: boolean
    openrouterProvider?: { order?: unknown[], only?: unknown[], ignore?: unknown[] }
    customAPIFormat?: number
    customProxyRequestModel?: string
    openrouterRequestModel?: string
    nanogptRequestModel?: string
    nanogptProvider?: string
    nanogptUseSubscriptionEndpoint?: boolean
    reverseProxyOobaMode?: boolean
    autofillRequestUrl?: boolean
}

export type RouteModel = Pick<LLMModel, 'id' | 'internalID' | 'format' | 'endpoint' | 'keyIdentifier'>

/** The catalog entry or added entry of an id, undefined for an id no model list knows. */
export function catalogModel(id: string): RouteModel | undefined {
    return LLMModels.find(model => model.id === id) ?? resolveAdded(id) ?? undefined
}

const OPENAI_URL = 'https://api.openai.com/v1/chat/completions'
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
const NANOGPT_URL = 'https://nano-gpt.com/api/v1/chat/completions'
const NANOGPT_SUBSCRIPTION_URL = 'https://nano-gpt.com/api/subscription/v1/chat/completions'
const OPENROUTER_DROPPED = ['X-Title', 'HTTP-Referer'] as const
const FREE_MODEL = 'risu/free'

/** The ids a request maps to their dated names before sending (`requestOpenAI`). */
export const WIRE_ALIASES: Readonly<Record<string, string>> = {
    gpt35: 'gpt-3.5-turbo',
    gpt35_0613: 'gpt-3.5-turbo-0613',
    gpt35_16k: 'gpt-3.5-turbo-16k',
    gpt35_16k_0613: 'gpt-3.5-turbo-16k-0613',
    gpt4: 'gpt-4',
    gpt45: 'gpt-4.5-preview',
    gpt4_32k: 'gpt-4-32k',
    gpt4_0613: 'gpt-4-0613',
    gpt4_32k_0613: 'gpt-4-32k-0613',
    gpt4_1106: 'gpt-4-1106-preview',
    gpt4_0125: 'gpt-4-0125-preview',
    gptvi4_1106: 'gpt-4-vision-preview',
    gpt35_0125: 'gpt-3.5-turbo-0125',
    gpt35_1106: 'gpt-3.5-turbo-1106',
    gpt35_0301: 'gpt-3.5-turbo-0301',
    gpt4_0314: 'gpt-4-0314',
    gpt4_turbo_20240409: 'gpt-4-turbo-2024-04-09',
    gpt4_turbo: 'gpt-4-turbo',
    gpt4o: 'gpt-4o',
    'gpt4o-2024-05-13': 'gpt-4o-2024-05-13',
    gpt4om: 'gpt-4o-mini',
    'gpt4om-2024-07-18': 'gpt-4o-mini-2024-07-18',
    'gpt4o-2024-08-06': 'gpt-4o-2024-08-06',
    'gpt4o-2024-11-20': 'gpt-4o-2024-11-20',
    'gpt4o-chatgpt': 'chatgpt-4o-latest',
    'gpt4o1-preview': 'o1-preview',
    'gpt4o1-mini': 'o1-mini',
}

export type UrlRefusal = 'empty' | 'invalid' | 'scheme' | 'userinfo' | 'query' | 'fragment'

export type UrlCheck = { ok: true, url: string, origin: string } | { ok: false, reason: UrlRefusal }

/**
 * The explicit judge URL: absolute http or https, with no userinfo, query or fragment. The text is returned trimmed and
 * otherwise unchanged; `joinChatCompletions` turns it into the endpoint.
 */
export function validateJudgeUrl(input: unknown): UrlCheck {
    if (typeof input !== 'string' || input.trim() === '') {
        return { ok: false, reason: 'empty' }
    }
    const text = input.trim()
    let parsed: URL
    try {
        parsed = new URL(text)
    } catch {
        return { ok: false, reason: 'invalid' }
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { ok: false, reason: 'scheme' }
    }
    // The raw text is checked too: an empty userinfo, query or fragment is invisible in the parsed parts.
    if (parsed.username !== '' || parsed.password !== '' || /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*@/i.test(text)) {
        return { ok: false, reason: 'userinfo' }
    }
    if (parsed.search !== '' || text.includes('?')) {
        return { ok: false, reason: 'query' }
    }
    if (parsed.hash !== '' || text.includes('#')) {
        return { ok: false, reason: 'fragment' }
    }
    return { ok: true, url: text, origin: parsed.origin }
}

/** One trailing slash dropped; a path already ending in `/chat/completions` is kept, else it is appended. No `/v1` is inserted. */
export function joinChatCompletions(url: string): string {
    const trimmed = url.endsWith('/') ? url.slice(0, -1) : url
    return trimmed.endsWith('/chat/completions') ? trimmed : trimmed + '/chat/completions'
}

/** The origin of an http(s) URL, or null for anything else; never throws. */
export function originOf(url: unknown): string | null {
    if (typeof url !== 'string') {
        return null
    }
    try {
        const parsed = new URL(url)
        return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : null
    } catch {
        return null
    }
}

/** A chat URL the judge may send to: absolute http(s), no userinfo, not a `risu::` endpoint. */
function sendableUrl(url: string): { url: string, origin: string } | null {
    if (url.startsWith('risu::')) {
        return null
    }
    const check = validateJudgeUrl(url.replace(/[?#].*$/s, ''))
    if (!check.ok || /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*@/i.test(url)) {
        return null
    }
    return { url, origin: check.origin }
}

/** `requestOpenAI` completes a bare proxy URL when the autofill setting is on. */
function autofill(url: string): string {
    if (url.endsWith('v1')) {
        return url + '/chat/completions'
    }
    if (url.endsWith('v1/')) {
        return url + 'chat/completions'
    }
    if (!(url.endsWith('completions') || url.endsWith('completions/'))) {
        return url.endsWith('/') ? url + 'v1/chat/completions' : url + '/v1/chat/completions'
    }
    return url
}

function aliasOf(requested: string): string {
    return Object.hasOwn(WIRE_ALIASES, requested) ? WIRE_ALIASES[requested] : requested
}

/** The body keys an additional parameter may set without affecting where or as which model a request is served. */
export const GENERATION_KEYS: ReadonlySet<string> = new Set([
    'temperature', 'top_p', 'top_k', 'min_p', 'top_a', 'repetition_penalty', 'frequency_penalty', 'presence_penalty',
    'max_tokens', 'max_completion_tokens', 'seed', 'stop', 'stream', 'stream_options', 'n', 'logit_bias',
    'reasoning_effort', 'reasoning', 'verbosity', 'thinking', 'response_format',
])

/** The additional parameters `requestOpenAI` applies to `modelId` (`getAdditionalParameters`). */
function additionalParamsOf(modelId: string, db: RouteDb): [string, string][] {
    if (modelId === 'reverse_proxy') {
        return Array.isArray(db.additionalParams) ? db.additionalParams : []
    }
    if (!modelId.startsWith('xcustom:::')) {
        return db.applyAdditionalParamsToAll && Array.isArray(db.additionalParams) ? db.additionalParams : []
    }
    const found = Array.isArray(db.customModels) ? db.customModels.find(model => model.id === modelId) : undefined
    if (typeof found?.params !== 'string') {
        return []
    }
    const params: [string, string][] = []
    for (const line of found.params.split('\n')) {
        const split = line.split('=')
        if (split.length >= 2) {
            params.push([split[0], split.slice(1).join('=')])
        }
    }
    return params
}

/** Whether an applied additional parameter is a header or a body key outside `GENERATION_KEYS`. */
function paramsChangeDestination(modelId: string, db: RouteDb): boolean {
    for (const entry of additionalParamsOf(modelId, db)) {
        if (!Array.isArray(entry)) {
            continue
        }
        const [key, value] = entry
        // `applyAdditionalParameters` skips an empty key or value.
        if (typeof key !== 'string' || !key || !value) {
            continue
        }
        if (key.startsWith('header::') || !GENERATION_KEYS.has(key.split('.')[0])) {
            return true
        }
    }
    return false
}

/** Whether the OpenRouter provider setting names any provider; chat sends it as `provider`, the judge request does not. */
function providerListed(db: RouteDb): boolean {
    const provider = db.openrouterProvider
    if (provider === undefined || provider === null || typeof provider !== 'object') {
        return false
    }
    // `order` is a preference, not a restriction; it is included to stay fail-closed.
    return [provider.order, provider.only, provider.ignore].some(list => list !== undefined && list !== null && (!Array.isArray(list) || list.length > 0))
}

function build(model: string, wireModel: unknown, url: unknown, keyField: KeyFieldId, db: RouteDb, dropped: readonly string[]): JudgeRoute | null {
    if (typeof wireModel !== 'string' || wireModel.trim() === '' || typeof url !== 'string') {
        return null
    }
    const target = sendableUrl(url)
    if (target === null) {
        return null
    }
    return { model, wireModel, url: target.url, origin: target.origin, keyField, connection: slotConnection(db, keyField), droppedHeaders: dropped }
}

/**
 * The route a chat request of `modelId` would take, or null. `lookup` resolves catalog ids; the default reads the model
 * lists. A custom model (`xcustom:::`) and the reverse proxy are resolved from `db`.
 */
export function openAICompatibleRoute(modelId: string, db: RouteDb, lookup: (id: string) => RouteModel | undefined = catalogModel): JudgeRoute | null {
    if (typeof modelId !== 'string' || modelId === '' || modelId.startsWith('pluginmodel:::')) {
        return null
    }
    if (paramsChangeDestination(modelId, db)) {
        return null
    }
    if (modelId === 'reverse_proxy') {
        if (db.reverseProxyOobaMode || db.customAPIFormat !== LLMFormat.OpenAICompatible) {
            return null
        }
        const connection = slotConnection(db, 'proxyKey')
        const base = typeof connection?.url === 'string' ? connection.url : ''
        const url = db.autofillRequestUrl ? autofill(base) : base
        const requested = db.customProxyRequestModel ?? ''
        return build(modelId, requested === '' ? '' : aliasOf(requested), url, 'proxyKey', db, [])
    }
    if (modelId.startsWith('xcustom:::')) {
        const found = Array.isArray(db.customModels) ? db.customModels.find(model => model.id === modelId) : undefined
        if (found === undefined || found.format !== LLMFormat.OpenAICompatible) {
            return null
        }
        const field: KeyFieldId = `customModels:${modelId}`
        return build(modelId, found.internalId ?? '', slotConnection(db, field)?.url, field, db, [])
    }
    const info = lookup(modelId)
    if (info === undefined) {
        return null
    }
    if (modelId === 'nanogpt') {
        if (info.format !== LLMFormat.NanoGPT || (db.nanogptProvider ?? '') !== '') {
            return null
        }
        const url = info.endpoint ?? (db.nanogptUseSubscriptionEndpoint ? NANOGPT_SUBSCRIPTION_URL : NANOGPT_URL)
        return build(modelId, db.nanogptRequestModel ?? '', url, 'nanogptKey', db, [])
    }
    if (info.format !== LLMFormat.OpenAICompatible) {
        return null
    }
    if (modelId === 'openrouter') {
        const requested = db.openrouterRequestModel ?? ''
        if (requested === FREE_MODEL || providerListed(db)) {
            return null
        }
        return build(modelId, requested, info.endpoint ?? OPENROUTER_URL, 'openrouterKey', db, OPENROUTER_DROPPED)
    }
    const field: KeyFieldId = info.keyIdentifier ? `OaiCompAPIKeys:${info.keyIdentifier}` : 'openAIKey'
    const wire = Object.hasOwn(WIRE_ALIASES, modelId) ? WIRE_ALIASES[modelId] : (info.internalID || modelId)
    return build(modelId, wire, info.endpoint ?? OPENAI_URL, field, db, [])
}

export function pinOf(route: JudgeRoute): JudgePin {
    return { model: route.model, wireModel: route.wireModel, origin: route.origin }
}

/**
 * Whether `route` is the pinned destination: the same model, wire model and origin. A null route, a malformed pin or a URL
 * that does not parse never match, and nothing here throws.
 */
export function routeMatchesPin(route: JudgeRoute | null, pin: JudgePin | null | undefined): boolean {
    if (route === null || pin === null || pin === undefined) {
        return false
    }
    try {
        const origin = originOf(route.url)
        return origin !== null
            && typeof pin.origin === 'string' && origin === pin.origin
            && typeof pin.model === 'string' && route.model === pin.model
            && typeof pin.wireModel === 'string' && route.wireModel === pin.wireModel
    } catch {
        return false
    }
}

/**
 * The key line of the connection `route` was resolved against: read from that object, so a later change of which
 * connection a slot names cannot redirect it. Empty when the slot had no connection. A key that must be typed again
 * (an envelope this page can never read) and a transiently unreadable key both reject, so no keyless request is sent.
 * The re-entry state is checked again after the read, because the read itself can find a permanent unwrap failure and
 * return an empty key.
 */
export async function readRouteKey(route: JudgeRoute): Promise<string> {
    if (route.connection === undefined) {
        return ''
    }
    if (connectionNeedsReentry(route.connection)) {
        throw new Error('The judge connection key needs to be entered again')
    }
    const key = await connectionKey(route.connection)
    if (connectionNeedsReentry(route.connection)) {
        throw new Error('The judge connection key needs to be entered again')
    }
    const line: string | undefined = pickLine(undefined, route.keyField, key)
    return line ?? ''
}
