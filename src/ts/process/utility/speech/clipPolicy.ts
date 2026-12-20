/**
 * Pure helpers of the clip adapter: endpoint building, transport rules, response classification and
 * bounded reading. No window, network or app access, so it loads anywhere.
 */
import type { SpeechFailure, SpeechFailureKind, SpeechLocality } from './types'

export const SPEECH_PATH = '/audio/speech'
export const MAX_DETAIL_CHARS = 200
const ERROR_BODY_PREFIX_BYTES = 2048
const MIN_PARTIAL_SECRET = 4
const REDACTED = '[redacted]'
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]+/g

export function failure(kind: SpeechFailureKind, extra: Omit<SpeechFailure, 'kind'> = {}): SpeechFailure {
    return { kind, ...extra }
}

function ipv4Octets(host: string): number[] | null {
    const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
    if (!match) return null
    const octets = match.slice(1).map(Number)
    return octets.every((octet) => octet <= 255) ? octets : null
}

/** The eight 16-bit groups of an IPv6 literal (no brackets), or null when it is not one. */
function ipv6Groups(host: string): number[] | null {
    let text = host
    const tail = /^(.*:)(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(text)
    if (tail) {
        const octets = ipv4Octets(tail[2])
        if (!octets) return null
        text = `${tail[1]}${((octets[0] << 8) | octets[1]).toString(16)}:${((octets[2] << 8) | octets[3]).toString(16)}`
    }
    if (!/^[0-9a-fA-F:]+$/.test(text) || !text.includes(':')) return null
    const halves = text.split('::')
    if (halves.length > 2) return null
    const parse = (part: string): number[] | null => {
        if (part === '') return []
        const groups = part.split(':')
        if (groups.some((group) => !/^[0-9a-fA-F]{1,4}$/.test(group))) return null
        return groups.map((group) => parseInt(group, 16))
    }
    const head = parse(halves[0])
    const rest = halves.length === 2 ? parse(halves[1]) : []
    if (head === null || rest === null) return null
    if (halves.length === 1) return head.length === 8 ? head : null
    const missing = 8 - head.length - rest.length
    if (missing < 1) return null
    return [...head, ...new Array<number>(missing).fill(0), ...rest]
}

function privateIpv4(octets: number[]): boolean {
    const [a, b] = octets
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
}

function loopbackIpv4(octets: number[]): boolean {
    return octets[0] === 127
}

function stripBrackets(hostname: string): string {
    return hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname
}

/**
 * True for `localhost` and literal addresses in 127/8, ::1, 10/8, 172.16/12, 192.168/16, 169.254/16,
 * fc00::/7 and fe80::/10; an IPv4-mapped IPv6 address is judged by its embedded IPv4. A hostname that
 * only resolves to such an address is not recognised here.
 */
export function isPrivateOrLoopbackHost(hostname: string): boolean {
    const host = stripBrackets(hostname.toLowerCase())
    if (host === 'localhost') return true
    const v4 = ipv4Octets(host)
    if (v4) return privateIpv4(v4)
    const groups = ipv6Groups(host)
    if (!groups) return false
    if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
        return privateIpv4([groups[6] >> 8, groups[6] & 255, groups[7] >> 8, groups[7] & 255])
    }
    if (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) return true
    return (groups[0] & 0xfe00) === 0xfc00 || (groups[0] & 0xffc0) === 0xfe80
}

export type HostKind = 'loopback' | 'private' | 'public'

function classifyV4(octets: number[]): HostKind {
    const [a, b, c, d] = octets
    // Exactly 0.0.0.0 is how clients name "this machine".
    if (a === 0 && b === 0 && c === 0 && d === 0) return 'loopback'
    if (a === 127) return 'loopback'
    if (a === 0 || a === 10) return 'private'
    if (a === 172 && b >= 16 && b <= 31) return 'private'
    if (a === 192 && b === 168) return 'private'
    if (a === 169 && b === 254) return 'private'
    // 100.64.0.0/10: carrier-grade NAT, which VPN overlays use.
    if (a === 100 && b >= 64 && b <= 127) return 'private'
    // Multicast, reserved and the broadcast address.
    if (a >= 224) return 'private'
    return 'public'
}

function classifyV6(groups: number[]): HostKind {
    const bytes = groups.flatMap((group) => [group >> 8, group & 255])
    const zeroUntil = (end: number) => bytes.slice(0, end).every((byte) => byte === 0)
    const embedded = (start: number) => classifyV4(bytes.slice(start, start + 4))
    if (zeroUntil(16)) return 'loopback'
    if (zeroUntil(15) && bytes[15] === 1) return 'loopback'
    // ::ffff:0:0/96 (IPv4-mapped).
    if (zeroUntil(10) && bytes[10] === 0xff && bytes[11] === 0xff) return embedded(12)
    // ::ffff:0:0:0/96 (SIIT, IPv4-translated).
    if (zeroUntil(8) && bytes[8] === 0xff && bytes[9] === 0xff && bytes[10] === 0 && bytes[11] === 0) return embedded(12)
    // 64:ff9b::/96 (NAT64) and the local-use 64:ff9b:1::/48.
    if (bytes[0] === 0x00 && bytes[1] === 0x64 && bytes[2] === 0xff && bytes[3] === 0x9b) {
        if (bytes.slice(4, 12).every((byte) => byte === 0)) return embedded(12)
        if (bytes[4] === 0 && bytes[5] === 1) return 'private'
    }
    // 2002::/16 (6to4).
    if (bytes[0] === 0x20 && bytes[1] === 0x02) return embedded(2)
    // 2001::/32 (Teredo).
    if (bytes[0] === 0x20 && bytes[1] === 0x01 && bytes[2] === 0 && bytes[3] === 0) return 'private'
    // ::/96 other than :: and ::1 (IPv4-compatible).
    if (zeroUntil(12)) return embedded(12)
    // fc00::/7 (unique local), fec0::/10 and fe80::/10 (site and link-local), ff00::/8 (multicast).
    if ((bytes[0] & 0xfe) === 0xfc || bytes[0] === 0xff) return 'private'
    if (bytes[0] === 0xfe && (bytes[1] & 0x80) === 0x80) return 'private'
    return 'public'
}

/**
 * The private-network class of a literal host, the same classification the app's native policy applies
 * (`classify_v4` and `classify_v6` of the Rust net policy). Loopback is `localhost`, `*.localhost`, 127/8,
 * 0.0.0.0, `::` and `::1`. Any other name is `public` here: a page cannot resolve it, so only the
 * literal is judged. Kept apart from `isPrivateOrLoopbackHost`, which serves the narrower cleartext rule.
 */
export function classifyHost(hostname: string): HostKind {
    const host = stripBrackets(hostname.toLowerCase())
    const name = host.endsWith('.') ? host.slice(0, -1) : host
    if (name === 'localhost' || name.endsWith('.localhost')) return 'loopback'
    const v4 = ipv4Octets(host)
    if (v4) return classifyV4(v4)
    const groups = ipv6Groups(host)
    return groups ? classifyV6(groups) : 'public'
}

/** True when the app's native policy refuses the host unless the connection allows private destinations. */
export function isPrivateNetworkHost(hostname: string): boolean {
    return classifyHost(hostname) === 'private'
}

/** `device` only for `localhost` and literal loopback addresses; everything else is reached over a network. */
export function hostLocality(hostname: string): SpeechLocality {
    const host = stripBrackets(hostname.toLowerCase())
    if (host === 'localhost') return 'device'
    const v4 = ipv4Octets(host)
    if (v4) return loopbackIpv4(v4) ? 'device' : 'network'
    const groups = ipv6Groups(host)
    if (!groups) return 'network'
    if (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) return 'device'
    if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
        return (groups[6] >> 8) === 127 ? 'device' : 'network'
    }
    return 'network'
}

export type SpeechEndpoint =
    | { ok: true, url: string, origin: string, hostname: string, failure?: undefined }
    | { ok: false, failure: SpeechFailure }

/**
 * The fixed request URL for an approved base. Only http and https are accepted; userinfo, query and hash
 * are refused. The path ends in `/audio/speech`: a base that already ends so is used as is, otherwise the
 * segment is appended (a trailing `/` is dropped first, and `/v1` is never added). With a key, http is
 * allowed only to a loopback or private literal address, so a key never travels in cleartext over a
 * public route.
 */
export function speechEndpoint(base: string, options: { keyed: boolean }): SpeechEndpoint {
    if (/[?#]/.test(base)) {
        return { ok: false, failure: failure('invalid-input', { detail: 'The speech server address must not carry a query or a fragment.' }) }
    }
    let parsed: URL
    try {
        parsed = new URL(base)
    } catch {
        return { ok: false, failure: failure('invalid-input', { detail: 'The speech server address is not a URL.' }) }
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { ok: false, failure: failure('invalid-input', { detail: 'The speech server address must use http or https.' }) }
    }
    if (parsed.username !== '' || parsed.password !== '' || parsed.search !== '' || parsed.hash !== '') {
        return { ok: false, failure: failure('invalid-input', { detail: 'The speech server address must not carry credentials, a query or a fragment.' }) }
    }
    if (parsed.hostname === '') {
        return { ok: false, failure: failure('invalid-input', { detail: 'The speech server address has no host.' }) }
    }
    if (options.keyed && parsed.protocol === 'http:' && !isPrivateOrLoopbackHost(parsed.hostname)) {
        return { ok: false, failure: failure('insecure-transport') }
    }
    const path = parsed.pathname.replace(/\/+$/, '')
    parsed.pathname = path.toLowerCase().endsWith(SPEECH_PATH) ? path : `${path}${SPEECH_PATH}`
    return { ok: true, url: parsed.toString(), origin: parsed.origin, hostname: parsed.hostname }
}

/** Maps a non-success HTTP status to a failure kind; 2xx has none. */
export function classifyStatus(status: number): SpeechFailureKind | null {
    if (status >= 200 && status < 300) return null
    if (status >= 300 && status < 400) return 'redirect-refused'
    if (status === 401 || status === 403) return 'unauthorized'
    if (status === 400 || status === 422) return 'rejected'
    if (status === 404) return 'not-found'
    if (status === 429) return 'rate-limited'
    if (status >= 500 && status < 600) return 'server'
    return 'http'
}

/** Seconds from a Retry-After value (delta seconds or an HTTP date); undefined when it is neither. */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | undefined {
    if (value === null) return undefined
    const text = value.trim()
    if (/^\d+$/.test(text)) {
        const seconds = Number(text)
        return Number.isSafeInteger(seconds) ? seconds : undefined
    }
    const at = Date.parse(text)
    if (Number.isNaN(at)) return undefined
    return Math.max(0, Math.ceil((at - now) / 1000))
}

/** True only for an `audio/*` media type. */
export function isAudioContentType(value: string | null): boolean {
    return value !== null && /^\s*audio\/[a-z0-9][a-z0-9.+-]*\s*(;|$)/i.test(value)
}

export function mediaType(value: string): string {
    return value.split(';')[0].trim().toLowerCase()
}

export type BoundedRead =
    | { ok: true, bytes: ArrayBuffer, failure?: undefined }
    | { ok: false, failure: SpeechFailure }

function cancelQuietly(reader: ReadableStreamDefaultReader<Uint8Array>): void {
    reader.cancel().catch(() => {})
}

/**
 * Reads a response body of at most `maxBytes`. A Content-Length above the cap is refused before any
 * byte is read; otherwise the stream is counted and cancelled on overflow, so a server that omits or
 * understates the length cannot fill memory. An abort cancels the read. The caller re-checks its own
 * signals after this returns.
 */
export async function readBounded(response: Response, maxBytes: number, signal: AbortSignal): Promise<BoundedRead> {
    const declared = response.headers.get('content-length')
    if (declared !== null && /^\d+$/.test(declared.trim()) && Number(declared) > maxBytes) {
        response.body?.cancel().catch(() => {})
        return { ok: false, failure: failure('oversized') }
    }
    if (signal.aborted) {
        response.body?.cancel().catch(() => {})
        return { ok: false, failure: failure('aborted') }
    }
    if (response.body === null) {
        return { ok: true, bytes: new ArrayBuffer(0) }
    }
    const reader = response.body.getReader()
    let aborted = false
    const onAbort = () => {
        aborted = true
        cancelQuietly(reader)
    }
    signal.addEventListener('abort', onAbort, { once: true })
    const chunks: Uint8Array[] = []
    let total = 0
    try {
        for (;;) {
            const { done, value } = await reader.read()
            if (aborted) return { ok: false, failure: failure('aborted') }
            if (done) break
            total += value.byteLength
            if (total > maxBytes) {
                cancelQuietly(reader)
                return { ok: false, failure: failure('oversized') }
            }
            chunks.push(value)
        }
    } catch {
        if (aborted || signal.aborted) return { ok: false, failure: failure('aborted') }
        return { ok: false, failure: failure('network', { detail: 'The audio download was interrupted.' }) }
    } finally {
        signal.removeEventListener('abort', onAbort)
    }
    const bytes = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
        bytes.set(chunk, offset)
        offset += chunk.byteLength
    }
    return { ok: true, bytes: bytes.buffer }
}

/** Replaces every secret with `[redacted]`, replaces control characters and truncates to 200 characters last. */
export function redactDetail(text: string, secrets: readonly string[]): string {
    // Control characters are removed first when that reveals a secret, so one inserted into a key cannot hide it.
    const compact = text.replace(CONTROL_CHARS, '')
    const revealed = secrets.some((secret) => secret !== '' && compact.includes(secret))
    let result = revealed ? compact : text.replace(CONTROL_CHARS, ' ')
    for (const secret of secrets) {
        if (secret !== '') result = result.split(secret).join('[redacted]')
    }
    result = result.trim()
    // A body cut mid-key leaves the start of the key at the end; drop any such partial prefix.
    for (const secret of secrets) {
        for (let length = Math.min(secret.length - 1, result.length); length >= MIN_PARTIAL_SECRET; length -= 1) {
            if (result.endsWith(secret.slice(0, length))) {
                result = result.slice(0, result.length - length).trimEnd()
                break
            }
        }
    }
    if (result.length <= MAX_DETAIL_CHARS) return result
    // A cut inside the marker would leave a torn [reda; drop that partial marker.
    let cut = result.slice(0, MAX_DETAIL_CHARS)
    for (let length = REDACTED.length - 1; length >= 1; length -= 1) {
        if (result.startsWith(REDACTED, MAX_DETAIL_CHARS - length)) {
            cut = cut.slice(0, cut.length - length)
            break
        }
    }
    return cut
}

async function readPrefix(response: Response, maxBytes: number): Promise<string> {
    if (response.body === null) return ''
    const reader = response.body.getReader()
    const parts: Uint8Array[] = []
    let total = 0
    try {
        while (total < maxBytes) {
            const { done, value } = await reader.read()
            if (done) break
            parts.push(value.byteLength > maxBytes - total ? value.subarray(0, maxBytes - total) : value)
            total += parts[parts.length - 1].byteLength
        }
    } catch {
        // an unreadable error body leaves the failure without a detail
    } finally {
        cancelQuietly(reader)
    }
    const joined = new Uint8Array(total)
    let offset = 0
    for (const part of parts) {
        joined.set(part, offset)
        offset += part.byteLength
    }
    return new TextDecoder().decode(joined)
}

function messageOf(value: unknown): string | null {
    if (typeof value === 'string') return value
    if (typeof value !== 'object' || value === null) return null
    const record = value as { message?: unknown, detail?: unknown, error?: unknown }
    for (const candidate of [record.message, record.detail]) {
        if (typeof candidate === 'string') return candidate
    }
    return typeof record.error === 'string' ? record.error : null
}

/**
 * A short, redacted description of an error response: at most 2 KiB of the body is read, and the
 * `error.message`, `detail` or `message` of a JSON body wins over the raw text.
 */
export async function readErrorDetail(response: Response, secrets: readonly string[]): Promise<string | undefined> {
    const text = await readPrefix(response, ERROR_BODY_PREFIX_BYTES)
    if (text.trim() === '') return undefined
    let picked: string = text
    try {
        const parsed: unknown = JSON.parse(text)
        const direct = messageOf(parsed)
        const nested = typeof parsed === 'object' && parsed !== null ? messageOf((parsed as { error?: unknown }).error) : null
        picked = nested ?? direct ?? text
    } catch {
        // not JSON: the raw text stands
    }
    const redacted = redactDetail(picked, secrets)
    return redacted === '' ? undefined : redacted
}
