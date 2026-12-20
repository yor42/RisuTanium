import { invoke } from '@tauri-apps/api/core'
import { language } from 'src/lang'
import { isNodeServer, isTauri } from 'src/ts/platform'
import { isSecretRef, secretRefName } from 'src/ts/secretRefPattern'
import { splitKeys } from 'src/ts/process/request/keyRing'

export { isSecretRef, secretRefName }

/**
 * Environment-variable references in secret fields.
 *
 * A secret field whose trimmed value, or any trimmed line of a multi-line key
 * field, is `${NAME}` (uppercase only) names an environment variable of the
 * machine that runs the server or the desktop app. The desktop app resolves the
 * reference at use time, in memory only. A Node server page never receives the
 * value: its proxied requests carry the reference and the server substitutes it.
 * The resolved value is never stored in the database, a save, a backup, a preset
 * or an export. The fetch log stores the reference in its place, except that a
 * resolved value shorter than `MIN_REDACTED_LENGTH` is not redacted, because
 * replacing it would shred unrelated text. Every other value is used exactly as typed.
 */

/**
 * Auth-scheme prefixes a header value may carry in front of a reference. The Node server
 * (`server/node/envSecretRef.cjs`) substitutes the same set; `secretRefParity.test.ts` holds them equal.
 */
const SCHEME_PREFIX_PATTERN = /^(?:Bearer|DeepL-Auth-Key|Key|Token)\s+/i

/** Starts a deferred token: `risu-deferred-<nonce>-<NAME>`. */
const DEFERRED_PREFIX = 'risu-deferred-'

const RESOLVE_TTL_MS = 5 * 60 * 1000

/** Shortest resolved value the log redaction replaces; shorter values would shred unrelated text. */
const MIN_REDACTED_LENGTH = 8

export type SecretRefErrorKind = 'unavailable' | 'unsupported' | 'inRequest' | 'foreign'

/** A reference that could not be used. Carries the variable name, never a value. */
export class SecretRefError extends Error {
    readonly variable: string
    readonly kind: SecretRefErrorKind

    constructor(variable: string, kind: SecretRefErrorKind) {
        super(secretRefMessage(variable, kind))
        this.name = 'SecretRefError'
        this.variable = variable
        this.kind = kind
    }
}

function secretRefMessage(variable: string, kind: SecretRefErrorKind): string {
    const name = '${' + variable + '}'
    switch (kind) {
        case 'unsupported': return language.errors.secretRefUnsupported(name)
        case 'inRequest': return language.errors.secretRefInRequest(name)
        case 'foreign': return language.errors.secretRefNotForeign(name)
        default: return language.errors.secretRefUnavailable(name)
    }
}

/**
 * '' when the value, or any line of a multi-line value, is a whole reference, else the value
 * unchanged. A key field holds one key per line and every line resolves on its own.
 */
export function blankSecretRef<T>(value: T): T | '' {
    return splitKeys(value).some((line) => isSecretRef(line)) ? '' : value
}

//#region resolution

const cache = new Map<string, { value: string, expires: number }>()
const inFlight = new Map<string, Promise<string>>()
/** Every sensitive value seen this page session, with the label that replaces it. Feeds `redactResolved`. */
const resolvedValues = new Map<string, string>()

/** A Node server page never reads the server's environment: the server substitutes a reference into the proxied request. */
function onNodeServerPage(): boolean {
    return isNodeServer && !isTauri
}

async function readEnv(name: string): Promise<string> {
    if (isTauri) {
        return await invoke<string>('read_env_secret', { name })
    }
    throw new SecretRefError(name, 'unsupported')
}

async function fetchSecret(name: string): Promise<string> {
    let raw: unknown
    try {
        raw = await readEnv(name)
    }
    catch (error) {
        if (error instanceof SecretRefError) {
            throw error
        }
        throw new SecretRefError(name, 'unavailable')
    }
    const value = typeof raw === 'string' ? raw.trim() : ''
    if (value === '' || /[\r\n]/.test(value)) {
        throw new SecretRefError(name, 'unavailable')
    }
    return value
}

/**
 * The value to send for a secret field. A value that is not a reference is
 * returned unchanged. A reference is read from the desktop app's environment;
 * any failure throws a `SecretRefError` and is never cached. On a Node server
 * page this throws `unsupported`: the page never holds the server's value, and
 * only `resolveSecretForProxy` serves the requests the server substitutes into.
 */
export async function resolveSecret(value: string): Promise<string> {
    const name = secretRefName(value)
    if (name === null) {
        return value
    }
    if (onNodeServerPage()) {
        throw new SecretRefError(name, 'unsupported')
    }
    const hit = cache.get(name)
    if (hit && hit.expires > Date.now()) {
        return hit.value
    }
    const pending = inFlight.get(name)
    if (pending) {
        return await pending
    }
    const attempt = (async () => {
        try {
            const resolved = await fetchSecret(name)
            cache.set(name, { value: resolved, expires: Date.now() + RESOLVE_TTL_MS })
            registerSensitive(resolved, '${' + name + '}')
            return resolved
        }
        finally {
            inFlight.delete(name)
        }
    })()
    inFlight.set(name, attempt)
    return await attempt
}

/**
 * Like `resolveSecret`, for a request that leaves through the page's proxy transports (`globalFetch`
 * and `fetchNative`). On a Node server page a reference becomes a deferred token that those transports
 * turn back into `${NAME}` on a copy of the request, and the server substitutes the value; nowhere else
 * does a token mean anything. Tauri and a plain web page behave as `resolveSecret`.
 */
export async function resolveSecretForProxy(value: string): Promise<string> {
    const name = secretRefName(value)
    if (name === null || !onNodeServerPage()) {
        return await resolveSecret(value)
    }
    const token = DEFERRED_PREFIX + deferredNonce() + '-' + name
    registerSensitive(token, '${' + name + '}')
    return token
}

/**
 * Registers a value derived from a resolved secret (for example a token minted from a referenced
 * key) so `redactResolved` replaces it with `label`. Values shorter than `MIN_REDACTED_LENGTH`
 * are ignored.
 */
export function registerSensitive(value: string, label: string) {
    if (typeof value === 'string' && value.length >= MIN_REDACTED_LENGTH) {
        resolvedValues.set(value, label)
    }
}

/** Drops cached resolutions and the redaction registry. Test seam. */
export function resetSecretRefState() {
    cache.clear()
    inFlight.clear()
    resolvedValues.clear()
    nonce = null
}

//#endregion

//#region deferred tokens

/**
 * Random per page session, created on first use and never exported or logged. A token made without it
 * (a plugin's guess, a value from another session) is ordinary text and is sent as it is.
 */
let nonce: string | null = null

function deferredNonce(): string {
    if (nonce === null) {
        const bytes = new Uint8Array(16)
        crypto.getRandomValues(bytes)
        nonce = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
    }
    return nonce
}

/** The reference name when the whole trimmed value is a current deferred token, else null. */
export function deferredSecretName(value: unknown): string | null {
    if (nonce === null || typeof value !== 'string') {
        return null
    }
    const trimmed = value.trim()
    const head = DEFERRED_PREFIX + nonce + '-'
    return trimmed.startsWith(head) ? secretRefName('${' + trimmed.slice(head.length) + '}') : null
}

/**
 * The key for a use that never leaves through a proxy transport (a bare fetch, a signature made in the
 * page). A deferred token there would be sent as text, so it throws `unsupported`; any other value comes back unchanged.
 */
export function inPageKey(value: string): string {
    const name = deferredSecretName(value)
    if (name !== null) {
        throw new SecretRefError(name, 'unsupported')
    }
    return value
}

export type DeferredRestore = {
    /** A copy of the headers, with each whole-value token turned back into its `${NAME}` reference. */
    headers: Record<string, string>
    /** The URL with each whole query-value token turned back into its `${NAME}` reference. */
    url: string
    /** The names of the references this request carries. */
    names: Set<string>
}

function schemeSplit(value: string): { prefix: string, rest: string } {
    const trimmed = value.trim()
    const prefix = SCHEME_PREFIX_PATTERN.exec(trimmed)?.[0] ?? ''
    return { prefix, rest: trimmed.slice(prefix.length) }
}

/** The text after the first `?` up to `#`, as the Node server reads it. */
function queryBounds(url: string): { start: number, end: number } | null {
    const start = url.indexOf('?')
    if (start === -1) {
        return null
    }
    const hash = url.indexOf('#', start)
    return { start: start + 1, end: hash === -1 ? url.length : hash }
}

function decodedQueryValue(piece: string): string | null {
    const equals = piece.indexOf('=')
    return equals === -1 ? null : new URLSearchParams(`v=${piece.slice(equals + 1)}`).get('v')
}

function restoreQuery(url: string, names: Set<string>): string {
    const bounds = queryBounds(url)
    if (bounds === null) {
        return url
    }
    let changed = false
    const pieces = url.slice(bounds.start, bounds.end).split('&').map((piece) => {
        const decoded = decodedQueryValue(piece)
        const { prefix, rest } = schemeSplit(decoded ?? '')
        const name = decoded === null ? null : deferredSecretName(rest)
        if (name === null) {
            return piece
        }
        names.add(name)
        changed = true
        return piece.slice(0, piece.indexOf('=') + 1) + encodeURIComponent(prefix) + '${' + name + '}'
    })
    return changed ? url.slice(0, bounds.start) + pieces.join('&') + url.slice(bounds.end) : url
}

function bodyText(body: unknown): string {
    if (typeof body === 'string') {
        return body
    }
    if (body === undefined || body === null) {
        return ''
    }
    if (body instanceof URLSearchParams) {
        return body.toString()
    }
    if (body instanceof Uint8Array || body instanceof ArrayBuffer) {
        return new TextDecoder().decode(body)
    }
    try {
        return JSON.stringify(body) ?? ''
    }
    catch {
        return ''
    }
}

/**
 * Turns the deferred tokens of a request back into `${NAME}` references, on copies: the caller's headers
 * and URL are never changed. Only a whole header value (after an optional auth scheme) and a whole query
 * value are restored, because those are the places the server substitutes. A current token anywhere
 * else (the body, the path, a header name, a longer value) throws `unsupported`, so it is never sent.
 */
export function restoreDeferred(headers: Record<string, string> | undefined, url: string, body?: unknown): DeferredRestore {
    const restored: DeferredRestore = { headers: { ...(headers ?? {}) }, url, names: new Set() }
    if (nonce === null) {
        return restored
    }
    for (const [headerName, headerValue] of Object.entries(restored.headers)) {
        if (typeof headerValue !== 'string') {
            continue
        }
        const { prefix, rest } = schemeSplit(headerValue)
        const name = deferredSecretName(rest)
        if (name !== null) {
            restored.headers[headerName] = prefix + '${' + name + '}'
            restored.names.add(name)
        }
    }
    restored.url = restoreQuery(url, restored.names)

    const marker = DEFERRED_PREFIX + nonce + '-'
    const leftover = [
        ...Object.entries(restored.headers).flat().filter((text): text is string => typeof text === 'string'),
        restored.url,
        bodyText(body),
    ]
    for (const text of leftover) {
        const at = text.indexOf(marker)
        if (at !== -1) {
            throw new SecretRefError(/^[A-Z_][A-Z0-9_]*/.exec(text.slice(at + marker.length))?.[0] ?? '', 'unsupported')
        }
    }
    return restored
}

//#endregion

//#region redaction

function escapeJsonString(text: string): string {
    return JSON.stringify(text).slice(1, -1)
}

/**
 * Replaces every value resolved this page session with its `${NAME}` (a value
 * registered through registerSensitive gets the label it was registered with), also
 * where the value sits inside a JSON string (quote and backslash escapes) or
 * a URL (percent-encoding).
 */
export function redactResolved(text: string): string {
    if (typeof text !== 'string' || resolvedValues.size === 0) {
        return text
    }
    const targets: [string, string][] = []
    for (const [value, label] of resolvedValues) {
        const jsonOnce = escapeJsonString(value)
        const variants = new Set([
            value,
            jsonOnce,
            escapeJsonString(jsonOnce),
            encodeURIComponent(value),
        ])
        for (const variant of variants) {
            targets.push([variant, label])
        }
    }
    targets.sort((a, b) => b[0].length - a[0].length)
    let out = text
    for (const [variant, label] of targets) {
        if (variant.length > 0 && out.includes(variant)) {
            out = out.split(variant).join(label)
        }
    }
    return out
}

//#endregion

//#region tripwire

export type TripwireHeaders =
    | Record<string, string>
    | Headers
    | readonly (readonly [string, string])[]
    | undefined
    | null

function headerValues(headers: TripwireHeaders): string[] {
    if (!headers) {
        return []
    }
    if (typeof Headers !== 'undefined' && headers instanceof Headers) {
        const values: string[] = []
        headers.forEach((value) => values.push(value))
        return values
    }
    if (Array.isArray(headers)) {
        return (headers as readonly (readonly [string, string])[])
            .map((pair) => pair?.[1])
            .filter((value): value is string => typeof value === 'string')
    }
    return Object.values(headers as Record<string, string>)
        .filter((value): value is string => typeof value === 'string')
}

function referenceInValue(value: string): string | null {
    const trimmed = value.trim()
    return secretRefName(trimmed.replace(SCHEME_PREFIX_PATTERN, ''))
}

/**
 * Throws before any network call when a header value, or a URL query value,
 * is a whole reference (optionally after an auth-scheme prefix). Plugin-
 * reachable fetch functions call this and never substitute, so a plugin
 * cannot make the app send a server-held secret. Reads no environment.
 * A URL that does not parse has its raw query scanned the same way, so a
 * parser that accepts what `new URL` rejects finds no reference to send.
 */
export function assertNoSecretRef(headers: TripwireHeaders, url?: string) {
    for (const value of headerValues(headers)) {
        const name = referenceInValue(value)
        if (name !== null) {
            throw new SecretRefError(name, 'inRequest')
        }
    }
    if (typeof url === 'string') {
        for (const value of queryValues(url)) {
            const name = referenceInValue(value)
            if (name !== null) {
                throw new SecretRefError(name, 'inRequest')
            }
        }
    }
}

/** The decoded query values of a URL: the parsed ones, or the raw pieces (without tab, LF and CR, as WHATWG removes them) when it does not parse. */
function queryValues(url: string): string[] {
    try {
        return [...new URL(url).searchParams.values()]
    }
    catch {
        const cleaned = url.replace(/[\t\n\r]/g, '')
        const bounds = queryBounds(cleaned)
        if (bounds === null) {
            return []
        }
        return cleaned.slice(bounds.start, bounds.end).split('&')
            .map(decodedQueryValue)
            .filter((value): value is string => value !== null)
    }
}

//#endregion
