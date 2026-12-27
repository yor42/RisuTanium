import { language } from 'src/lang'
import { alertConfirm, alertInput, alertNormal } from '../../../alert'
import { ALERT_INPUT_CANCEL } from '../../../alertCancel'
import { connectionKey } from '../../../connections/keyAccess'
import { storedConnections } from '../../../connections/connections'
import { VaultKeyUnavailableError } from '../../../connections/keyVaultStore.svelte'
import { restoreInProgress } from '../../../drive/restoreInProgress'
import { openURL } from '../../../globalApi.svelte'
import { hasServerLanConsent } from '../../../network/mcpServerNetworkConsent'
import { getAllowPrivate } from '../../../network/privateNetworkConsent'
import { nodeLibraryCaps } from '../../../network/untrustedFetch'
import { isTauri as platformIsTauri } from '../../../platform'
import { DBState } from '../../../stores.svelte'
import { isPlainObject } from '../../utility/workspace/workspacePolicy'
import { createOAuthEgress, type OAuthEgressRequest, type OAuthEgressResult, type TransportSeams } from '../libraryTransport'
import {
    asMetadataUrl, authorizationUrl, metadataUrlAllowed, newState, originMetadataUrl, parsePastedAddress, parseRegistration,
    parseTokenResponse, parseWwwAuthenticate, pkcePair, REDIRECT, registrationBody, validateAsMetadata, validateResourceMetadata,
    type AsMetadata, type ClientAuthMethod, type SignInFailure,
} from './mcpOAuthFlow'
import { completeSignIn, ownerStamp, type SignInStart } from './mcpOAuthStore'
import { admitServerUrl, readServerList, vaultCarriers, type McpServerRecord } from './mcpServerRecord'

/**
 * The interactive sign-in of a library HTTP server: probe, credential-free discovery, the confirmations, client
 * registration or reuse, the browser, the pasted return address, the code exchange and the commit through the token
 * owner. Every request goes through `createOAuthEgress`. The code verifier, the state, the code and every token live in
 * this call only; nothing here logs, and a pasted address is never kept or shown.
 *
 * It runs in the app and on a Node page whose server offers the library route. On a Node page the server's own
 * private-address rule decides (`privateProxy`) and the page's toggle and consent are never read; a refused private
 * address ends with the server-LAN notice and nothing more is sent. Off the app, one confirm precedes each opening of the
 * provider's page.
 */

export type SignInUi = {
    confirm(text: string): Promise<boolean>
    /** The pasted text, or null when the person cancelled. */
    askAddress(text: string): Promise<string | null>
    open(url: string): void
    notice(text: string): void
}

export type SignInReason =
    | SignInFailure
    | 'app-only' | 'own-key' | 'secret-unavailable' | 'not-needed' | 'declined' | 'cancelled'
    | 'busy' | 'restoring' | 'read-only' | 'changed' | 'oversize' | 'timeout' | 'network' | 'needs-server-lan'

export type SignInOutcome = { ok: true } | { ok: false, reason: SignInReason }

const defaultUi: SignInUi = {
    confirm: (text) => alertConfirm(text),
    askAddress: async (text) => {
        const answer = await alertInput(text, undefined, undefined, { cancel: ALERT_INPUT_CANCEL })
        return answer === ALERT_INPUT_CANCEL ? null : answer
    },
    open: (url) => openURL(url),
    notice: (text) => alertNormal(text),
}

const busy = new Set<string>()
// Entries whose stored client must not be reused on this page: a paste was cancelled after a reused client, which a
// server that forgot the client usually causes.
const forceRegister = new Set<string>()

/** Clears the in-memory sets; for tests only. */
export function resetSignInForTests(): void {
    busy.clear()
    forceRegister.clear()
}

/** `lanOrigin` is the admitted server's origin on a Node page, where a private-address refusal of it means the host does not allow it; '' in the app. */
type Context = { name: string, host: string, lanOrigin: string }

class Stop extends Error {
    readonly reason: SignInReason

    constructor(reason: SignInReason) {
        super('sign-in stopped')
        this.reason = reason
    }
}

function egressReason(error: unknown): SignInReason {
    const kind = typeof error === 'object' && error !== null && 'kind' in error ? error.kind : undefined
    if (kind === 'app-only' || kind === 'oversize' || kind === 'timeout') {
        return kind
    }
    return 'network'
}

function hostOf(url: string): string {
    try {
        return new URL(url).host
    } catch {
        return ''
    }
}

function originOf(url: string): string {
    try {
        return new URL(url).origin
    } catch {
        return ''
    }
}

type LiveEntry = { record: McpServerRecord, shared: boolean } | null

function liveEntry(entryId: string): LiveEntry {
    const list = readServerList(DBState.db.utilityMcpServers)
    if (list.ok === false) {
        return null
    }
    const entry = list.entries.find(item => isPlainObject(item.raw) && item.raw.id === entryId)
    if (entry === undefined || entry.read.ok === false) {
        return null
    }
    return { record: entry.read.record, shared: entry.shared }
}

function rawName(entryId: string): string {
    const list = readServerList(DBState.db.utilityMcpServers)
    if (list.ok === false) {
        return ''
    }
    const entry = list.entries.find(item => isPlainObject(item.raw) && item.raw.id === entryId)
    return entry !== undefined && isPlainObject(entry.raw) && typeof entry.raw.name === 'string' ? entry.raw.name : ''
}

function noticeFor(reason: SignInReason | 'done', context: Context): string | null {
    const servers = language.utility.servers
    switch (reason) {
        case 'done': return servers.signIn.done(context.name)
        case 'own-key': return servers.signIn.ownKey(context.name)
        case 'app-only': return servers.signIn.appOnly
        case 'secret-unavailable': return servers.secretUnavailable(context.name)
        case 'not-needed': return servers.signIn.notNeeded(context.name)
        case 'no-registration':
        case 'unsupported-client': return servers.signIn.noRegistration(context.name)
        case 'endpoint-refused': return context.host === '' ? servers.signIn.failed(context.name) : servers.signIn.endpointRefused(context.name, context.host)
        case 'needs-server-lan': return servers.needsServerLan(context.name)
        case 'wrong-address': return servers.signIn.wrongAddress
        case 'state-mismatch': return servers.signIn.stateMismatch
        case 'denied': return servers.signIn.denied(context.name)
        case 'declined':
        case 'cancelled':
        case 'busy':
        case 'restoring': return null
        default: return servers.signIn.failed(context.name)
    }
}

type Egress = ReturnType<typeof createOAuthEgress>

async function call(egress: Egress, url: string, init: OAuthEgressRequest, signal: AbortSignal, context: Context): Promise<OAuthEgressResult> {
    const origin = originOf(url)
    try {
        return await egress.request(url, init, { allowed: (candidate) => candidate === origin, signal })
    } catch (error) {
        const kind = typeof error === 'object' && error !== null && 'kind' in error ? error.kind : undefined
        throw new Stop(kind === 'blocked-private' && context.lanOrigin !== '' && origin === context.lanOrigin ? 'needs-server-lan' : egressReason(error))
    }
}

async function getJson(egress: Egress, url: string, signal: AbortSignal, context: Context): Promise<unknown> {
    const response = await call(egress, url, { method: 'GET' }, signal, context)
    if (response.status !== 200) {
        throw new Stop('failed')
    }
    try {
        return JSON.parse(response.text)
    } catch {
        throw new Stop('failed')
    }
}

type Discovery = { metadata: AsMetadata, metadataHosts: string[], scope?: string }

/** Steps 2 and 3: the unauthenticated probe, then the credential-free metadata reads. */
async function discover(egress: Egress, serverUrl: string, context: Context, signal: AbortSignal): Promise<Discovery> {
    const probe = await call(egress, serverUrl, {
        method: 'POST',
        accept: 'application/json, text/event-stream',
        json: {
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'RisuTanium', version: '1' } },
        },
    }, signal, context)
    if (probe.status >= 200 && probe.status < 300) {
        throw new Stop('not-needed')
    }
    if (probe.status !== 401) {
        throw new Stop('failed')
    }
    const challenge = parseWwwAuthenticate(probe.wwwAuthenticate)
    const serverOrigin = originOf(serverUrl)
    const metadataHosts: string[] = []
    let issuer = ''
    let asUrl: string
    let originFallback = false
    if (challenge?.resourceMetadata !== undefined) {
        const resourceUrl = challenge.resourceMetadata
        if (!metadataUrlAllowed(resourceUrl, serverUrl)) {
            context.host = hostOf(resourceUrl)
            throw new Stop('endpoint-refused')
        }
        if (originOf(resourceUrl) !== serverOrigin) {
            metadataHosts.push(hostOf(resourceUrl))
        }
        const resource = validateResourceMetadata(await getJson(egress, resourceUrl, signal, context), serverUrl)
        if (resource.ok === false) {
            if (resource.reason === 'endpoint-refused') {
                context.host = resource.host
            }
            throw new Stop(resource.reason)
        }
        issuer = resource.issuer
        asUrl = asMetadataUrl(issuer)
        if (!metadataUrlAllowed(asUrl, serverUrl)) {
            context.host = hostOf(asUrl)
            throw new Stop('endpoint-refused')
        }
    } else {
        originFallback = true
        asUrl = originMetadataUrl(serverUrl)
    }
    if (originOf(asUrl) !== serverOrigin) {
        metadataHosts.push(hostOf(asUrl))
    }
    const validated = validateAsMetadata(await getJson(egress, asUrl, signal, context), issuer, serverUrl, originFallback)
    if (validated.ok === false) {
        if (validated.reason === 'endpoint-refused') {
            context.host = validated.host
        }
        throw new Stop(validated.reason)
    }
    return { metadata: validated.metadata, metadataHosts, scope: challenge?.scope }
}

/** Step 4: every host other than the server's own is named before anything more is sent; an http server gets the clear-text question. */
async function confirmHosts(ui: SignInUi, serverUrl: string, discovery: Discovery, context: Context): Promise<void> {
    if (new URL(serverUrl).protocol === 'http:') {
        if (!(await ui.confirm(language.utility.servers.signIn.clearText(context.name)))) {
            throw new Stop('declined')
        }
        return
    }
    const serverHost = new URL(serverUrl).host
    const hosts = new Set<string>()
    for (const host of [
        ...discovery.metadataHosts,
        hostOf(discovery.metadata.authorizationEndpoint),
        hostOf(discovery.metadata.registrationEndpoint),
        hostOf(discovery.metadata.tokenEndpoint),
    ]) {
        if (host !== serverHost) {
            hosts.add(host)
        }
    }
    if (hosts.size > 0 && !(await ui.confirm(language.utility.servers.signIn.otherHosts(context.name, [...hosts].join(', '))))) {
        throw new Stop('declined')
    }
}

type Client = { clientId: string, clientSecret: string, authMethod: ClientAuthMethod, reused: boolean }

/** The stored client secret value, read from its slot; '' when it has none. A reused secret that cannot be read stops the sign-in. */
async function storedSecret(entryId: string): Promise<string | null> {
    const id = `mcp:${entryId}:oauth-client-secret`
    if (storedConnections(DBState.db).some(connection => connection.id === id)) {
        return null
    }
    const carrier = vaultCarriers(DBState.db).find(candidate => candidate.id === id)
    if (carrier === undefined) {
        return null
    }
    try {
        return await connectionKey(carrier)
    } catch (error) {
        throw new Stop(error instanceof VaultKeyUnavailableError ? 'secret-unavailable' : 'failed')
    }
}

async function clientFor(
    egress: Egress, entryId: string, start: SignInStart, metadata: AsMetadata, allowReuse: boolean, signal: AbortSignal, context: Context,
): Promise<Client> {
    const stored = start.binding
    if (allowReuse && stored !== null && stored.url === start.httpUrl && stored.tokenUrl === metadata.tokenEndpoint && !forceRegister.has(entryId)) {
        const secret = await storedSecret(entryId)
        if (secret !== null) {
            return { clientId: stored.clientId, clientSecret: secret, authMethod: secret === '' ? 'none' : 'client_secret_post', reused: true }
        }
    }
    const response = await call(egress, metadata.registrationEndpoint, { method: 'POST', json: registrationBody(REDIRECT) }, signal, context)
    const registered = parseRegistration(response.status, response.text)
    if (registered.ok === false) {
        throw new Stop(registered.reason)
    }
    return {
        clientId: registered.clientId,
        clientSecret: registered.clientSecret ?? '',
        authMethod: registered.authMethod,
        reused: false,
    }
}

type Tokens = { accessToken: string, refreshToken?: string, expiresIn?: number }

function stillCurrent(entryId: string, start: SignInStart): SignInReason | null {
    if (restoreInProgress()) {
        return 'restoring'
    }
    const stamp = ownerStamp(entryId)
    const live = liveEntry(entryId)
    if (
        stamp.epoch !== start.epoch || stamp.gen !== start.gen
        || live === null || live.shared || live.record.kind !== 'http' || live.record.http?.url !== start.httpUrl
    ) {
        return 'changed'
    }
    return null
}

async function run(entryId: string, ui: SignInUi, seams: TransportSeams, context: Context): Promise<SignInOutcome> {
    // Step 1: guards. Off the app the page needs a server that offers the library route; its answer is read before the
    // start snapshot so nothing interleaves between the snapshot and the admission.
    const tauri = seams.isTauri ?? platformIsTauri
    const caps = tauri ? null : await nodeLibraryCaps()
    if (!tauri && caps === null) {
        return { ok: false, reason: 'app-only' }
    }
    const initial = liveEntry(entryId)
    if (initial === null || initial.shared || initial.record.kind !== 'http' || initial.record.http === undefined) {
        return { ok: false, reason: 'failed' }
    }
    context.name = initial.record.name
    const httpUrl = initial.record.http.url
    if ((initial.record.secrets ?? []).some(slot => slot.use === 'header' || slot.use === 'bearer')) {
        return { ok: false, reason: 'own-key' }
    }
    const stamp = ownerStamp(entryId)
    const start: SignInStart = {
        epoch: stamp.epoch,
        gen: stamp.gen,
        httpUrl,
        binding: initial.record.oauth === undefined ? null : { ...initial.record.oauth },
    }
    const lan = caps !== null ? caps.privateProxy === true : (await getAllowPrivate()) || await hasServerLanConsent(entryId, httpUrl)
    let admission = admitServerUrl(httpUrl, lan)
    if (admission.ok === false && admission.reason === 'needs-consent') {
        admission = admitServerUrl(httpUrl, lan, await hasServerLanConsent(entryId, httpUrl))
    }
    if (admission.ok === false) {
        context.host = hostOf(httpUrl)
        return { ok: false, reason: caps !== null && admission.reason === 'needs-lan' ? 'needs-server-lan' : 'endpoint-refused' }
    }
    const serverUrl = admission.url
    if (caps !== null) {
        context.lanOrigin = originOf(serverUrl)
    }
    const signal = new AbortController().signal
    const egress = createOAuthEgress(entryId, seams)

    // Steps 2 to 4.
    const discovery = await discover(egress, serverUrl, context, signal)
    await confirmHosts(ui, serverUrl, discovery, context)
    const { metadata } = discovery

    // Steps 5 to 7: a reused client the server rejects at the exchange is replaced by one new registration.
    let allowReuse = true
    let client: Client
    let tokens: Tokens
    for (;;) {
        client = await clientFor(egress, entryId, start, metadata, allowReuse, signal, context)
        const pair = await pkcePair()
        const state = newState()
        const authorization = authorizationUrl({
            endpoint: metadata.authorizationEndpoint,
            clientId: client.clientId,
            redirectUri: REDIRECT,
            challenge: pair.challenge,
            state,
            resource: httpUrl,
            scope: discovery.scope,
        })
        // Off the app the tab opens from this confirm's click, so a pop-up blocker does not stop it. It precedes every
        // opening, including the one after a replaced client; declining opens nothing and keeps the stored client.
        if (!tauri && !(await ui.confirm(language.utility.servers.signIn.openPage(context.name)))) {
            return { ok: false, reason: 'declined' }
        }
        ui.open(authorization)
        const pasted = await ui.askAddress(language.utility.servers.signIn.pastePrompt)
        if (pasted === null) {
            if (client.reused) {
                forceRegister.add(entryId)
            }
            return { ok: false, reason: 'cancelled' }
        }
        const address = parsePastedAddress(pasted, REDIRECT, state, metadata.issuer)
        if (address.ok === false) {
            return { ok: false, reason: address.reason }
        }
        const moved = stillCurrent(entryId, start)
        if (moved !== null) {
            return { ok: false, reason: moved }
        }
        const form: Record<string, string> = {
            grant_type: 'authorization_code',
            code: address.code,
            redirect_uri: REDIRECT,
            client_id: client.clientId,
            code_verifier: pair.verifier,
            resource: httpUrl,
        }
        if (client.authMethod === 'client_secret_post') {
            form.client_secret = client.clientSecret
        }
        const response = await call(egress, metadata.tokenEndpoint, { method: 'POST', form }, signal, context)
        const parsed = parseTokenResponse(response.status, response.contentType, response.text)
        if (parsed.ok === true) {
            tokens = { accessToken: parsed.accessToken, refreshToken: parsed.refreshToken, expiresIn: parsed.expiresIn }
            break
        }
        if (parsed.error === 'invalid_client' && client.reused) {
            allowReuse = false
            continue
        }
        return { ok: false, reason: 'failed' }
    }

    // Step 8: the commit, in one synchronous step inside the owner.
    const committed = completeSignIn(entryId, start, {
        binding: { url: httpUrl, clientId: client.clientId, tokenUrl: metadata.tokenEndpoint, at: Date.now() },
        values: { refresh: tokens.refreshToken ?? '', clientSecret: client.authMethod === 'none' ? '' : client.clientSecret },
        accessToken: tokens.accessToken,
        expiresIn: tokens.expiresIn,
    })
    if (committed.ok === false) {
        const reason = committed.reason
        return { ok: false, reason: reason === 'restoring' || reason === 'read-only' || reason === 'changed' ? reason : 'failed' }
    }
    forceRegister.delete(entryId)
    return { ok: true }
}

/**
 * Signs in to the library HTTP server `entryId` and shows the outcome's notice through `ui.notice`. One sign-in per entry
 * runs at a time. `seams` replaces the egress's network and platform check in tests.
 */
export async function signInServer(entryId: string, ui: SignInUi = defaultUi, seams: TransportSeams = {}): Promise<SignInOutcome> {
    if (busy.has(entryId)) {
        return { ok: false, reason: 'busy' }
    }
    busy.add(entryId)
    const context: Context = { name: rawName(entryId), host: '', lanOrigin: '' }
    let outcome: SignInOutcome
    try {
        outcome = await run(entryId, ui, seams, context)
    } catch (error) {
        outcome = { ok: false, reason: error instanceof Stop ? error.reason : 'failed' }
    } finally {
        busy.delete(entryId)
    }
    const text = noticeFor(outcome.ok === false ? outcome.reason : 'done', context)
    if (text !== null) {
        ui.notice(text)
    }
    return outcome
}
