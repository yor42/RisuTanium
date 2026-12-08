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
