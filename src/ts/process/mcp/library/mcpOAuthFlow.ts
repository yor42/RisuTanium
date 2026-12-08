/**
 * Pure wire helpers for the library-server OAuth flow: no IO, no storage, no logging. Everything here takes
 * strings and returns plain values, so every rule can be tested without a network or a vault.
 */

export type ClientAuthMethod = 'none' | 'client_secret_post' | 'client_secret_basic'

export type RefreshFormInput = {
    refreshToken: string
    clientId: string
    clientSecret: string
    authMethod: ClientAuthMethod
    resource: string
}

export type RefreshRequest = {
    form: Record<string, string>
    /** Set only for `client_secret_basic`: the egress builds the `Authorization: Basic` header from it. */
    basic: { id: string, secret: string } | null
}

export type TokenSuccess = { ok: true, accessToken: string, tokenType: string, refreshToken?: string, expiresIn?: number }

export type TokenParse =
    | TokenSuccess
    | { ok: false, error: 'invalid_grant' | 'invalid_client' | 'other' | 'malformed' }

/** One `application/x-www-form-urlencoded` component: space is `+`, only `*-._` and alphanumerics stay. */
export function formEncode(value: string): string {
    return encodeURIComponent(value)
        .replace(/%20/g, '+')
        .replace(/[!'()~]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
}

/** RFC 6749 section 2.3.1: each part is form-encoded first, then the pair is base64 encoded. */
export function basicCredentials(id: string, secret: string): string {
    return btoa(`${formEncode(id)}:${formEncode(secret)}`)
}

export function refreshForm(input: RefreshFormInput): RefreshRequest {
    const form: Record<string, string> = {
        grant_type: 'refresh_token',
        refresh_token: input.refreshToken,
    }
    let basic: RefreshRequest['basic'] = null
    if (input.authMethod === 'client_secret_basic') {
        basic = { id: input.clientId, secret: input.clientSecret }
    } else {
        form.client_id = input.clientId
        if (input.authMethod === 'client_secret_post') {
            form.client_secret = input.clientSecret
        }
    }
    if (input.resource !== '') {
        form.resource = input.resource
    }
    return { form, basic }
}

function parseJsonObject(text: string): Record<string, unknown> | null {
    let value: unknown
    try {
        value = JSON.parse(text)
    } catch {
        return null
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return null
    }
    return value as Record<string, unknown>
}

export function parseTokenResponse(status: number, contentType: string | null, text: string): TokenParse {
    const isJson = contentType !== null && /(^|[/+])json\b/i.test(contentType.split(';')[0].trim())
    if (status >= 200 && status < 300) {
        if (!isJson) {
            return { ok: false, error: 'malformed' }
        }
        const body = parseJsonObject(text)
        if (body === null || typeof body.access_token !== 'string' || body.access_token === '') {
            return { ok: false, error: 'malformed' }
        }
        const rawType = body.token_type
        if (rawType !== undefined && (typeof rawType !== 'string' || rawType.toLowerCase() !== 'bearer')) {
            return { ok: false, error: 'malformed' }
        }
        const tokenType = typeof rawType === 'string' ? rawType : 'Bearer'
        const parsed: TokenSuccess = { ok: true, accessToken: body.access_token, tokenType }
        if (typeof body.refresh_token === 'string' && body.refresh_token !== '') {
            parsed.refreshToken = body.refresh_token
        }
        if (typeof body.expires_in === 'number' && Number.isFinite(body.expires_in) && body.expires_in > 0) {
            parsed.expiresIn = body.expires_in
        }
        return parsed
    }
    if ((status === 400 || status === 401) && isJson) {
        const body = parseJsonObject(text)
        if (body !== null && body.error === 'invalid_grant') {
            return { ok: false, error: 'invalid_grant' }
        }
        if (body !== null && body.error === 'invalid_client') {
            return { ok: false, error: 'invalid_client' }
        }
    }
    return { ok: false, error: 'other' }
}

function parseUrl(value: string): URL | null {
    if (value.includes('#')) {
        return null
    }
    try {
        const parsed = new URL(value)
        return parsed.username === '' && parsed.password === '' ? parsed : null
    } catch {
        return null
    }
}

/**
 * The one scheme and origin rule for metadata URLs, issuers and endpoints. An `http:` server keeps everything on
 * its own origin; any other server needs `https:`, and another origin is left to the confirmation.
 */
function addressAllowed(url: string, serverUrl: string): boolean {
    const parsed = parseUrl(url)
    const server = parseUrl(serverUrl)
    if (parsed === null || server === null) {
        return false
    }
    if (server.protocol === 'http:') {
        return parsed.origin === server.origin
    }
    return parsed.protocol === 'https:'
}

export function metadataUrlAllowed(url: string, serverUrl: string): boolean {
    return addressAllowed(url, serverUrl)
}

export function endpointAllowed(url: string, serverUrl: string): boolean {
    return addressAllowed(url, serverUrl)
}

/** The fixed return address of every sign-in. The app never listens on it: the user pastes the failed page's address. */
export const REDIRECT = 'http://127.0.0.1:53682/risutanium-oauth'

/** Every named way a sign-in can end without a token; the flow maps each to its notice. */
export type SignInFailure =
    | 'no-registration'
    | 'endpoint-refused'
    | 'unsupported-client'
    | 'wrong-address'
    | 'state-mismatch'
    | 'denied'
    | 'failed'

export type Challenge = { resourceMetadata?: string, scope?: string, error?: string }

/** Reads the first `Bearer` challenge of a `WWW-Authenticate` value; null when there is none. */
export function parseWwwAuthenticate(value: string | null): Challenge | null {
    if (value === null) {
        return null
    }
    const start = /(^|[\s,])Bearer(\s+|$)/i.exec(value)
    if (start === null) {
        return null
    }
    const challenge: Challenge = {}
    const params = /([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^\s,"]+))/g
    params.lastIndex = start.index + start[0].length
    let match: RegExpExecArray | null
    while ((match = params.exec(value)) !== null) {
        const raw = match[2] !== undefined ? match[2].replace(/\\(.)/g, '$1') : match[3]
        const name = match[1].toLowerCase()
        if (name === 'resource_metadata') {
            challenge.resourceMetadata ??= raw
        } else if (name === 'scope') {
            challenge.scope ??= raw
        } else if (name === 'error') {
            challenge.error ??= raw
        }
    }
    return challenge
}

function hostOf(url: string): string {
    try {
        return new URL(url).host
    } catch {
        return ''
    }
}

export type ResourceMetadataResult =
    | { ok: true, issuer: string }
    | { ok: false, reason: 'failed' }
    | { ok: false, reason: 'endpoint-refused', host: string }

/**
 * The protected-resource metadata must describe this server: its `resource` has the server's origin and is a path
 * prefix of the server URL, and its first authorization server passes the metadata scheme and origin rule.
 */
export function validateResourceMetadata(json: unknown, serverUrl: string): ResourceMetadataResult {
    if (typeof json !== 'object' || json === null || Array.isArray(json)) {
        return { ok: false, reason: 'failed' }
    }
    const body = json as Record<string, unknown>
    const server = parseUrl(serverUrl)
    const resource = typeof body.resource === 'string' ? parseUrl(body.resource) : null
    if (server === null || resource === null || resource.origin !== server.origin) {
        return { ok: false, reason: 'failed' }
    }
    const base = resource.pathname.replace(/\/+$/, '')
    if (server.pathname !== resource.pathname && server.pathname !== base && !server.pathname.startsWith(`${base}/`)) {
        return { ok: false, reason: 'failed' }
    }
    const servers = body.authorization_servers
    const issuer = Array.isArray(servers) ? servers[0] : undefined
    if (typeof issuer !== 'string' || issuer === '') {
        return { ok: false, reason: 'failed' }
    }
    if (!metadataUrlAllowed(issuer, serverUrl)) {
        return { ok: false, reason: 'endpoint-refused', host: hostOf(issuer) }
    }
    return { ok: true, issuer }
}

/** RFC 8414 section 3.1: the well-known segment goes between the host and the issuer's path. */
export function asMetadataUrl(issuer: string): string {
    const parsed = new URL(issuer)
    const path = parsed.pathname.replace(/\/+$/, '')
    return `${parsed.origin}/.well-known/oauth-authorization-server${path}`
}

/** Used when the 401 names no resource metadata: the server's own origin serves the authorization-server metadata. */
export function originMetadataUrl(serverUrl: string): string {
    return `${new URL(serverUrl).origin}/.well-known/oauth-authorization-server`
}

export type AsMetadata = {
    issuer: string
    authorizationEndpoint: string
    tokenEndpoint: string
    registrationEndpoint: string
}

export type AsMetadataResult =
    | { ok: true, metadata: AsMetadata }
    | { ok: false, reason: 'failed' | 'no-registration' }
    | { ok: false, reason: 'endpoint-refused', host: string }

/**
 * `originFallback` marks metadata fetched from the server's own origin because the 401 named no issuer; its
 * `issuer` then only has to share the server's origin instead of equalling `expectedIssuer`.
 */
export function validateAsMetadata(
    json: unknown,
    expectedIssuer: string,
    serverUrl: string,
    originFallback = false,
): AsMetadataResult {
    if (typeof json !== 'object' || json === null || Array.isArray(json)) {
        return { ok: false, reason: 'failed' }
    }
    const body = json as Record<string, unknown>
    const server = parseUrl(serverUrl)
    if (server === null || typeof body.issuer !== 'string') {
        return { ok: false, reason: 'failed' }
    }
    if (originFallback) {
        const issuer = parseUrl(body.issuer)
        if (issuer === null || issuer.origin !== server.origin) {
            return { ok: false, reason: 'failed' }
        }
    } else if (body.issuer !== expectedIssuer) {
        return { ok: false, reason: 'failed' }
    }
    const methods = body.code_challenge_methods_supported
    if (methods !== undefined && (!Array.isArray(methods) || !methods.includes('S256'))) {
        return { ok: false, reason: 'failed' }
    }
    const authorization = body.authorization_endpoint
    const token = body.token_endpoint
    if (typeof authorization !== 'string' || authorization === '' || typeof token !== 'string' || token === '') {
        return { ok: false, reason: 'failed' }
    }
    const registration = body.registration_endpoint
    const endpoints = [authorization, token]
    if (typeof registration === 'string' && registration !== '') {
        endpoints.push(registration)
    }
    for (const endpoint of endpoints) {
        if (!endpointAllowed(endpoint, serverUrl)) {
            return { ok: false, reason: 'endpoint-refused', host: hostOf(endpoint) }
        }
    }
    if (typeof registration !== 'string' || registration === '') {
        return { ok: false, reason: 'no-registration' }
    }
    return {
        ok: true,
        metadata: {
            issuer: body.issuer,
            authorizationEndpoint: authorization,
            tokenEndpoint: token,
            registrationEndpoint: registration,
        },
    }
}

function base64Url(bytes: Uint8Array): string {
    let binary = ''
    for (const byte of bytes) {
        binary += String.fromCharCode(byte)
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** RFC 7636 section 4.2: base64url of the SHA-256 of the ASCII verifier. */
export async function pkceChallenge(verifier: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
    return base64Url(new Uint8Array(digest))
}

function randomToken(): string {
    return base64Url(crypto.getRandomValues(new Uint8Array(32)))
}

export async function pkcePair(): Promise<{ verifier: string, challenge: string }> {
    const verifier = randomToken()
    return { verifier, challenge: await pkceChallenge(verifier) }
}

export function newState(): string {
    return randomToken()
}

export function registrationBody(redirectUri: string): Record<string, unknown> {
    return {
        client_name: 'RisuTanium',
        redirect_uris: [redirectUri],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
    }
}

export type RegistrationParse =
    | { ok: true, clientId: string, clientSecret?: string, authMethod: ClientAuthMethod }
    | { ok: false, reason: 'unsupported-client' | 'failed' }

/** A public client, or a secret that travels in the form; Basic and unnamed-method secrets are not supported. */
export function parseRegistration(status: number, text: string): RegistrationParse {
    if (status !== 200 && status !== 201) {
        return { ok: false, reason: 'failed' }
    }
    const body = parseJsonObject(text)
    if (body === null || typeof body.client_id !== 'string' || body.client_id === '') {
        return { ok: false, reason: 'failed' }
    }
    const secret = body.client_secret
    if (secret === undefined || secret === null || secret === '') {
        return { ok: true, clientId: body.client_id, authMethod: 'none' }
    }
    if (typeof secret !== 'string') {
        return { ok: false, reason: 'failed' }
    }
    if (body.token_endpoint_auth_method === 'client_secret_post') {
        return { ok: true, clientId: body.client_id, clientSecret: secret, authMethod: 'client_secret_post' }
    }
    return { ok: false, reason: 'unsupported-client' }
}

export type AuthorizationInput = {
    endpoint: string
    clientId: string
    redirectUri: string
    challenge: string
    state: string
    resource: string
    scope?: string
}

/** Parameters are set, not appended, so an endpoint that already carries one of them never repeats it. */
export function authorizationUrl(input: AuthorizationInput): string {
    const url = new URL(input.endpoint)
    url.searchParams.set('response_type', 'code')
    url.searchParams.set('client_id', input.clientId)
    url.searchParams.set('redirect_uri', input.redirectUri)
    url.searchParams.set('code_challenge', input.challenge)
    url.searchParams.set('code_challenge_method', 'S256')
    url.searchParams.set('state', input.state)
    url.searchParams.set('resource', input.resource)
    if (input.scope !== undefined && input.scope !== '') {
        url.searchParams.set('scope', input.scope)
    }
    return url.toString()
}

export type PastedAddress =
    | { ok: true, code: string }
    | { ok: false, reason: 'wrong-address' | 'denied' | 'state-mismatch' | 'failed' }

/** Checks run in order: address, server error, state, code, issuer. The text is never logged. */
export function parsePastedAddress(text: string, redirect: string, expectedState: string, issuer: string): PastedAddress {
    let pasted: URL
    let expected: URL
    try {
        pasted = new URL(text.trim())
        expected = new URL(redirect)
    } catch {
        return { ok: false, reason: 'wrong-address' }
    }
    if (pasted.origin !== expected.origin || pasted.pathname !== expected.pathname) {
        return { ok: false, reason: 'wrong-address' }
    }
    const params = pasted.searchParams
    const error = params.get('error')
    if (error !== null) {
        return { ok: false, reason: error === 'access_denied' ? 'denied' : 'failed' }
    }
    if (params.get('state') !== expectedState) {
        return { ok: false, reason: 'state-mismatch' }
    }
    const code = params.get('code')
    if (code === null || code === '') {
        return { ok: false, reason: 'failed' }
    }
    const iss = params.get('iss')
    if (iss !== null && iss !== issuer) {
        return { ok: false, reason: 'failed' }
    }
    return { ok: true, code }
}
