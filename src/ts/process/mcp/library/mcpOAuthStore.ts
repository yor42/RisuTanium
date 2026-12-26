import { connectionKey, connectionKeyForUi } from '../../../connections/keyAccess'
import { storedConnections } from '../../../connections/connections'
import { VaultKeyUnavailableError, wrappedOf } from '../../../connections/keyVaultStore.svelte'
import { restoreInProgress } from '../../../drive/restoreInProgress'
import { DBState } from '../../../stores.svelte'
import { getPageStorageMode } from '../../../storage/pageStorageMode'
import { isRunnerPage } from '../../utility/schedules/runnerPage'
import { isPlainObject } from '../../utility/workspace/workspacePolicy'
import { createOAuthEgress, type BearerOutcome, type BearerSource } from '../libraryTransport'
import { onServerInvalidated, readServerStamp } from '../runServerClients'
import { parseTokenResponse, refreshForm } from './mcpOAuthFlow'
import {
    forgetNodeTokens, nodeTokensAvailable, requestNodeSync, requestNodeToken, type NodeSignInItem,
} from './mcpOAuthNode'
import {
    oauthWriteRefusal, writeOAuthSlotValue, writeServerRecord,
    type ModelRefusalReason, type ModelResult, type OAuthBinding, type OAuthSlotUse, type OAuthValues,
} from './mcpServerModel.svelte'
import { oauthBoundShape, readServerList, SERVER_LIMITS, vaultCarriers, type McpServerRecord } from './mcpServerRecord'

/**
 * The one owner of a library server's OAuth state at run time. The access token lives here, in memory, per entry; the
 * refresh token and the client secret stay in their vault slots and are read only by a refresh and by the copy of the
 * newest tokens. A refresh is single-flight per entry and its result is applied only if, in one synchronous step, nothing
 * moved since it started: the entry's counters, the live binding and the restore and read-only guard
 * (`oauthWriteRefusal`). Where the Node server keeps sign-ins it renews (`mcpOAuthNode`); otherwise the request goes only
 * to the stored token address, through `createOAuthEgress` (no slot, no bearer, no fetch log). The runner page never
 * renews by itself and never writes a slot. Every slot value write goes through `writeOAuthSlotValue`. Nothing here opens
 * a browser, a dialog or a helper, and nothing is logged.
 */

const EXPIRY_MARGIN_MS = 30_000

const FAIL_AUTH: BearerOutcome = { fail: 'auth-required' }
const FAIL_SECRET: BearerOutcome = { fail: 'secret-unavailable' }
/** The attempt failed and may succeed later: nothing about the sign-in is changed. */
const FAIL_RETRY: BearerOutcome = { fail: 'auth-required', retry: true }
/** The most sign-ins one copy request may name. */
const SYNC_ITEM_LIMIT = 64

type CachedToken = {
    binding: OAuthBinding
    token: string
    /** Null when the server named no lifetime: the token is used until a 401. */
    expiresAt: number | null
    /** The lifetime the server granted; the reuse margin never exceeds half of it. */
    lifetimeMs: number
    fromRefresh: boolean
    proven: boolean
}

type Flight = {
    binding: OAuthBinding
    gen: number
    epoch: number
    controller: AbortController
    promise: Promise<BearerOutcome>
}

const cache = new Map<string, CachedToken>()
const generations = new Map<string, number>()
const flights = new Map<string, Flight>()

function genOf(entryId: string): number {
    return generations.get(entryId) ?? 0
}

/** Ends everything held for the entry: a cached token and a pending refresh, whose result is then discarded. */
function dropEntry(entryId: string): void {
    generations.set(entryId, genOf(entryId) + 1)
    cache.delete(entryId)
    const flight = flights.get(entryId)
    if (flight !== undefined) {
        flights.delete(entryId)
        flight.controller.abort()
    }
}

function sameBindingFields(a: OAuthBinding, b: OAuthBinding): boolean {
    return a.url === b.url && a.clientId === b.clientId && a.tokenUrl === b.tokenUrl && a.at === b.at
}

type LiveShape = { record: McpServerRecord, binding: OAuthBinding }

function liveRecordOf(entryId: string): McpServerRecord | null {
    const list = readServerList(DBState.db.utilityMcpServers)
    if (list.ok === false) {
        return null
    }
    const entry = list.entries.find(item => isPlainObject(item.raw) && item.raw.id === entryId)
    if (entry === undefined || entry.read.ok === false || entry.shared) {
        return null
    }
    return entry.read.record
}

function liveShape(entryId: string): LiveShape | null {
    const record = liveRecordOf(entryId)
    if (record === null || record.kind !== 'http' || record.http === undefined || record.oauth === undefined) {
        return null
    }
    return { record, binding: { ...record.oauth } }
}

/**
 * The live binding when the record may use OAuth right now, else null. Synchronous: the record is readable, not shared,
 * has the `oauthBoundShape`, and its `oauth.url` equals `boundUrl`, the address the caller built its transport for.
 */
export function liveCheck(entryId: string, boundUrl: string): OAuthBinding | null {
    const shape = liveShape(entryId)
    if (shape === null || !oauthBoundShape(shape.record) || shape.binding.url !== boundUrl) {
        return null
    }
    return shape.binding
}

function fresh(cached: CachedToken): boolean {
    return cached.expiresAt === null || Date.now() < cached.expiresAt - Math.min(EXPIRY_MARGIN_MS, cached.lifetimeMs / 2)
}

function slotId(entryId: string, use: OAuthSlotUse): string {
    return `mcp:${entryId}:${use}`
}

/** The live slot carrier, or null when a stored connection holds the id (it would take the value) or no slot exists. */
function slotCarrier(entryId: string, use: OAuthSlotUse): Parameters<typeof connectionKey>[0] | null {
    const id = slotId(entryId, use)
    if (storedConnections(DBState.db).some(connection => connection.id === id)) {
        return null
    }
    return vaultCarriers(DBState.db).find(carrier => carrier.id === id) ?? null
}

/** Whether nothing the refresh depends on has moved: the sync settle step. */
function unmoved(entryId: string, flight: Flight): boolean {
    return !flight.controller.signal.aborted
        && genOf(entryId) === flight.gen
        && readServerStamp(entryId, '').epoch === flight.epoch
        && oauthWriteRefusal(entryId, flight.binding) === null
}

/**
 * Puts `value` in the live refresh slot only while it still holds exactly `sent`, in one synchronous step. The runner page
 * writes nothing.
 */
function adoptSlot(entryId: string, binding: OAuthBinding, sent: string, value: string): void {
    if (isRunnerPage()) {
        return
    }
    const slot = slotCarrier(entryId, 'oauth-refresh')
    if (slot === null || connectionKeyForUi(slot) !== sent) {
        return
    }
    writeOAuthSlotValue(entryId, binding, 'oauth-refresh', value)
}

/** The server renews and keeps the newest refresh token; this page takes what it is given. */
async function refreshThroughServer(entryId: string, flight: Flight, refreshToken: string, clientSecret: string, stale: string | undefined): Promise<BearerOutcome> {
    const { binding } = flight
    const answer = await requestNodeToken({
        id: entryId,
        url: binding.url,
        clientId: binding.clientId,
        tokenUrl: binding.tokenUrl,
        at: binding.at,
        refresh: refreshToken,
        secret: clientSecret,
        ...(stale === undefined ? {} : { stale }),
    }, flight.controller.signal)
    if (!unmoved(entryId, flight)) {
        return FAIL_AUTH
    }
    if (answer.kind === 'retry') {
        return FAIL_RETRY
    }
    if (answer.kind === 'dead') {
        // Only the value the provider refused is cleared.
        cache.delete(entryId)
        adoptSlot(entryId, binding, refreshToken, '')
        return FAIL_AUTH
    }
    if (answer.kind === 'refused') {
        return FAIL_AUTH
    }
    // A refused slot write keeps the token: the server holds the refresh token.
    if (answer.refresh !== undefined && answer.refresh !== refreshToken) {
        adoptSlot(entryId, binding, refreshToken, answer.refresh)
    }
    cache.set(entryId, {
        binding,
        token: answer.token,
        expiresAt: answer.expiresInMs === null ? null : Date.now() + answer.expiresInMs,
        lifetimeMs: answer.lifetimeMs,
        fromRefresh: answer.minted,
        proven: false,
    })
    return { token: answer.token }
}

async function runRefresh(entryId: string, flight: Flight, stale: string | undefined): Promise<BearerOutcome> {
    const { binding } = flight
    // The app never spends a refresh token it could not save: a restore, a read-only page or a moved binding ends it here.
    if (!unmoved(entryId, flight)) {
        return FAIL_AUTH
    }
    const onServer = await nodeTokensAvailable()
    if (!onServer && isRunnerPage()) {
        return FAIL_RETRY
    }
    const refreshCarrier = slotCarrier(entryId, 'oauth-refresh')
    const secretCarrier = slotCarrier(entryId, 'oauth-client-secret')
    if (refreshCarrier === null || secretCarrier === null) {
        return FAIL_AUTH
    }
    let refreshToken: string
    let clientSecret: string
    try {
        refreshToken = await connectionKey(refreshCarrier)
        clientSecret = await connectionKey(secretCarrier)
    } catch (error) {
        return error instanceof VaultKeyUnavailableError ? FAIL_SECRET : FAIL_AUTH
    }
    if (refreshToken === '' || !unmoved(entryId, flight)) {
        return FAIL_AUTH
    }
    if (onServer) {
        return await refreshThroughServer(entryId, flight, refreshToken, clientSecret, stale)
    }

    let tokenOrigin: string
    try {
        tokenOrigin = new URL(binding.tokenUrl).origin
    } catch {
        return FAIL_AUTH
    }
    const request = refreshForm({
        refreshToken,
        clientId: binding.clientId,
        clientSecret,
        authMethod: clientSecret === '' ? 'none' : 'client_secret_post',
        resource: binding.url,
    })
    let parsed: ReturnType<typeof parseTokenResponse>
    try {
        const response = await createOAuthEgress(entryId).request(
            binding.tokenUrl,
            { method: 'POST', form: request.form, basic: request.basic ?? undefined },
            { allowed: origin => origin === tokenOrigin, signal: flight.controller.signal },
        )
        parsed = parseTokenResponse(response.status, response.contentType, response.text)
    } catch {
        return FAIL_AUTH
    }

    if (!unmoved(entryId, flight)) {
        return FAIL_AUTH
    }
    if (parsed.ok === false) {
        if (parsed.error === 'invalid_grant') {
            // The grant is gone: only the refresh value is cleared, so the user can sign in again against the same client.
            cache.delete(entryId)
            void writeOAuthSlotValue(entryId, binding, 'oauth-refresh', '')
        }
        return FAIL_AUTH
    }
    if (parsed.refreshToken !== undefined && parsed.refreshToken !== refreshToken) {
        if (writeOAuthSlotValue(entryId, binding, 'oauth-refresh', parsed.refreshToken) !== null) {
            return FAIL_AUTH
        }
    }
    cache.set(entryId, {
        binding,
        token: parsed.accessToken,
        expiresAt: parsed.expiresIn === undefined ? null : Date.now() + parsed.expiresIn * 1000,
        lifetimeMs: (parsed.expiresIn ?? 0) * 1000,
        fromRefresh: true,
        proven: false,
    })
    return { token: parsed.accessToken }
}

/**
 * Joins the entry's pending refresh for this binding or starts one. A run Stop does not abort it. `stale` is an access
 * token the server rejected.
 */
function refreshFor(entryId: string, binding: OAuthBinding, stale?: string): Promise<BearerOutcome> {
    const pending = flights.get(entryId)
    if (pending !== undefined && sameBindingFields(pending.binding, binding)) {
        return pending.promise
    }
    const flight: Flight = {
        binding,
        gen: genOf(entryId),
        epoch: readServerStamp(entryId, '').epoch,
        controller: new AbortController(),
        promise: Promise.resolve(FAIL_AUTH),
    }
    const finished = runRefresh(entryId, flight, stale).finally(() => {
        if (flights.get(entryId) === flight) {
            flights.delete(entryId)
        }
    })
    flight.promise = finished
    flights.set(entryId, flight)
    return finished
}

function raceSignal(promise: Promise<BearerOutcome>, signal: AbortSignal): Promise<BearerOutcome> {
    if (signal.aborted) {
        return Promise.resolve(FAIL_AUTH)
    }
    return new Promise<BearerOutcome>((resolve) => {
        const onAbort = () => resolve(FAIL_AUTH)
        signal.addEventListener('abort', onAbort, { once: true })
        promise.then(
            (outcome) => { signal.removeEventListener('abort', onAbort); resolve(outcome) },
            () => { signal.removeEventListener('abort', onAbort); resolve(FAIL_AUTH) },
        )
    })
}

/**
 * The bearer source for one run client of server `entryId` bound to `boundUrl`, or null when the live record may not use
 * OAuth. `current`, `renew` and a refresh start check the live record again, so a record that moved after this call
 * yields no bearer and no refresh.
 */
export function bearerFor(entryId: string, boundUrl: string): BearerSource | null {
    if (liveCheck(entryId, boundUrl) === null) {
        return null
    }
    return {
        async current(signal) {
            const binding = liveCheck(entryId, boundUrl)
            if (binding === null) {
                dropEntry(entryId)
                return FAIL_AUTH
            }
            const cached = cache.get(entryId)
            if (cached !== undefined) {
                if (sameBindingFields(cached.binding, binding) && fresh(cached)) {
                    return { token: cached.token }
                }
                cache.delete(entryId)
            }
            return await raceSignal(refreshFor(entryId, binding), signal)
        },
        async renew(stale, signal) {
            const binding = liveCheck(entryId, boundUrl)
            if (binding === null) {
                dropEntry(entryId)
                return FAIL_AUTH
            }
            const cached = cache.get(entryId)
            if (cached !== undefined && sameBindingFields(cached.binding, binding)) {
                if (cached.token !== stale && fresh(cached)) {
                    return { token: cached.token }
                }
                if (cached.token === stale && cached.fromRefresh && !cached.proven) {
                    // A token this owner just minted was rejected before it ever worked: one refresh per token.
                    cache.delete(entryId)
                    return FAIL_AUTH
                }
            }
            cache.delete(entryId)
            return await raceSignal(refreshFor(entryId, binding, stale), signal)
        },
        markProven(token) {
            const cached = cache.get(entryId)
            if (cached !== undefined && cached.token === token) {
                cached.proven = true
            }
        },
    }
}

/** The counters a sign-in records when it starts and `completeSignIn` compares at its commit. */
export function ownerStamp(entryId: string): { epoch: number, gen: number } {
    return { epoch: readServerStamp(entryId, '').epoch, gen: genOf(entryId) }
}

export type SignInStart = {
    epoch: number
    gen: number
    httpUrl: string
    /** The live `oauth` when the sign-in began; null when the record had none. */
    binding: OAuthBinding | null
}

export type SignInResult = {
    binding: OAuthBinding
    values: OAuthValues
    accessToken: string
    expiresIn?: number
}

export type CompleteSignInOutcome = { ok: true } | { ok: false, reason: 'changed' | ModelRefusalReason }

/**
 * The commit of an interactive sign-in, in one synchronous step: the entry's counters, the live record (readable, not
 * shared, still at `start.httpUrl`) and its `oauth` (field by field against `start.binding`, both absent counting as
 * equal) must be as the sign-in found them, then the model writes the binding and both slot values (it refuses in every
 * restore phase). On success the access token is cached against the new binding. It does not invalidate: only a re-sign-in
 * on a transport that was built with a bearer source is picked up through `current`; after a first sign-in a running
 * reply keeps its bearer-less transport until the next reply.
 */
export function completeSignIn(entryId: string, start: SignInStart, result: SignInResult): CompleteSignInOutcome {
    if (readServerStamp(entryId, '').epoch !== start.epoch || genOf(entryId) !== start.gen) {
        return { ok: false, reason: 'changed' }
    }
    const record = liveRecordOf(entryId)
    if (record === null || record.kind !== 'http' || record.http === undefined || record.http.url !== start.httpUrl) {
        return { ok: false, reason: 'changed' }
    }
    const liveBinding = record.oauth
    const same = liveBinding === undefined || start.binding === null
        ? liveBinding === undefined && start.binding === null
        : sameBindingFields(liveBinding, start.binding)
    if (!same) {
        return { ok: false, reason: 'changed' }
    }
    const written = writeServerRecord(entryId, { oauth: result.binding, values: result.values }, 'oauth-write')
    if (written.ok === false) {
        return { ok: false, reason: written.reason }
    }
    dropEntry(entryId)
    // The server's older sign-ins end; `at` keeps this one.
    void forgetNodeTokens(entryId, result.binding.at, true)
    cache.set(entryId, {
        binding: { ...result.binding },
        token: result.accessToken,
        expiresAt: result.expiresIn === undefined ? null : Date.now() + result.expiresIn * 1000,
        lifetimeMs: (result.expiresIn ?? 0) * 1000,
        fromRefresh: false,
        proven: false,
    })
    return { ok: true }
}

/** Ends the entry's sign-in: counters bumped, token and pending refresh dropped, then the model removes `oauth` and its slots. */
export function signOutServer(entryId: string): ModelResult {
    dropEntry(entryId)
    return writeServerRecord(entryId, {}, 'sign-out')
}

type SentSignIn = { binding: OAuthBinding, refresh: string }

/** The copy request's item for one OAuth record, or null when the page cannot say what it holds. */
async function signInItem(record: McpServerRecord): Promise<NodeSignInItem | null> {
    const binding = record.oauth
    if (binding === undefined || !oauthBoundShape(record)) {
        return null
    }
    const slot = slotCarrier(record.id, 'oauth-refresh')
    if (slot === null) {
        return null
    }
    let refresh: string
    try {
        refresh = await connectionKey(slot)
    } catch {
        return null
    }
    // A sealed value this page cannot read is not an empty slot.
    if (refresh === '' && slot.key === '' && wrappedOf(slot) !== undefined) {
        return null
    }
    if (binding.url.length > SERVER_LIMITS.url || binding.clientId.length > 1024
        || binding.tokenUrl.length > SERVER_LIMITS.slotValue || refresh.length > SERVER_LIMITS.slotValue) {
        return null
    }
    return { id: record.id, url: binding.url, clientId: binding.clientId, tokenUrl: binding.tokenUrl, at: binding.at, refresh }
}

async function copyTokens(limitMs: number, sweep: boolean): Promise<void> {
    if (isRunnerPage() || restoreInProgress() || getPageStorageMode().kind === 'read-only' || !(await nodeTokensAvailable())) {
        return
    }
    const list = readServerList(DBState.db.utilityMcpServers)
    if (list.ok === false) {
        return
    }
    const items: NodeSignInItem[] = []
    const sent = new Map<string, SentSignIn>()
    let skipped = false
    for (const entry of list.entries) {
        if (entry.read.ok === false || entry.shared) {
            skipped = true
            continue
        }
        const record = entry.read.record
        if (record.oauth === undefined) {
            continue
        }
        const item = items.length < SYNC_ITEM_LIMIT ? await signInItem(record) : null
        if (item === null) {
            skipped = true
            continue
        }
        items.push(item)
        sent.set(item.id, { binding: { ...record.oauth }, refresh: item.refresh })
    }
    // A sweep drops every sign-in that is not named, so it is asked only with every record named.
    for (const change of await requestNodeSync(items, sweep && !skipped, limitMs)) {
        const from = sent.get(change.id)
        if (from === undefined) {
            continue
        }
        if ('dead' in change) {
            cache.delete(change.id)
            adoptSlot(change.id, from.binding, from.refresh, '')
        } else {
            adoptSlot(change.id, from.binding, from.refresh, change.refresh)
        }
    }
}

/**
 * Copies the newest refresh token of each sign-in from the Node server into its slot, and clears a slot whose value the
 * provider refused. `sweep` also lets the server drop sign-ins the page no longer has. Does nothing on the runner page, a
 * read-only page, during a restore or without the route. Never rejects.
 */
export async function copyNodeTokens(limitMs: number, sweep: boolean): Promise<void> {
    try {
        await copyTokens(limitMs, sweep)
    } catch {
        // The slots keep what they hold; the server still has the newest token.
    }
}

// An unscoped invalidation (a definition change, a removal, a sign-out) ends the cached token and any pending refresh, and
// the server's copy of any sign-in the live record no longer has; a scoped one (a workspace disabling the server) changes
// nothing here.
onServerInvalidated((entryId, scope) => {
    if (scope === undefined) {
        dropEntry(entryId)
        void forgetNodeTokens(entryId, liveShape(entryId)?.binding.at)
    }
})

/** Forgets every cached token and pending refresh; for tests only. */
export function resetOAuthStoreForTests(): void {
    for (const flight of flights.values()) {
        flight.controller.abort()
    }
    flights.clear()
    cache.clear()
    generations.clear()
}
