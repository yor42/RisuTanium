/**
 * The checks a prepared request passes before it leaves the page for native storage: the key placeholder rule and the header
 * rule. Pure, with no import, so a vector file and the preparer share one reading and PR-B can call the same validators.
 *
 * The prepared request never holds the key. It holds `SCHED_KEY_PLACEHOLDER` exactly once, in the place the credential's
 * placement names, and native puts the key back there when it sends. The tripwire proves the page left no copy of the key in
 * any form a mis-built request could carry it in.
 */

export const SCHED_KEY_PLACEHOLDER = 'RISU_SCHED_KEY_PLACEHOLDER_V1'

export type RequestParts = { url: string, headers: Readonly<Record<string, string>>, body: string }

/** Header names native refuses to send (K/SchedSender.kt keeps the same set). */
export const RESERVED_HEADER_NAMES: readonly string[] = ['connection', 'accept-encoding', 'content-length', 'transfer-encoding', 'host']

const HEADER_NAME_TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/

function hasControl(text: string): boolean {
    for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i)
        if (code < 0x20 || code === 0x7f) {
            return true
        }
    }
    return false
}

/** Whether `text` holds a C0 control character or DEL. */
export function hasControlCharacter(text: string): boolean {
    return hasControl(text)
}

/**
 * Whether the headers can be sent as they are: every name is an HTTP token and not reserved, and no name or value holds a C0
 * control character or DEL (CR and LF would split the header block). A value that is not a string fails.
 */
export function headersAreSendable(headers: Readonly<Record<string, unknown>>): boolean {
    for (const name of Object.keys(headers)) {
        const value = headers[name]
        if (typeof value !== 'string' || !HEADER_NAME_TOKEN.test(name) || RESERVED_HEADER_NAMES.includes(name.toLowerCase()) || hasControl(value)) {
            return false
        }
    }
    return true
}

/** RFC 3986: unreserved characters stay, every other UTF-8 byte is `%XX` (the form native puts in a query parameter). */
export function percentEncode(text: string): string {
    let out = ''
    for (const byte of new TextEncoder().encode(text)) {
        const unreserved = (byte >= 0x41 && byte <= 0x5a) || (byte >= 0x61 && byte <= 0x7a) || (byte >= 0x30 && byte <= 0x39)
            || byte === 0x2d || byte === 0x2e || byte === 0x5f || byte === 0x7e
        out += unreserved ? String.fromCharCode(byte) : `%${byte.toString(16).toUpperCase().padStart(2, '0')}`
    }
    return out
}

function base64Of(text: string): string {
    const bytes = new TextEncoder().encode(text)
    let binary = ''
    for (const byte of bytes) {
        binary += String.fromCharCode(byte)
    }
    return btoa(binary)
}

/** Every form of `key` a request could carry it in: raw, JSON-escaped, percent-encoded, and base64 (standard, URL-safe, unpadded). */
export function keyForms(key: string): string[] {
    const standard = base64Of(key)
    const urlSafe = standard.replace(/\+/g, '-').replace(/\//g, '_')
    const forms = [
        key, JSON.stringify(key).slice(1, -1), percentEncode(key), encodeURIComponent(key),
        standard, standard.replace(/=+$/, ''), urlSafe, urlSafe.replace(/=+$/, ''),
    ]
    return [...new Set(forms)].filter((form) => form !== '')
}

function parts(request: RequestParts): string[] {
    const texts = [request.url, request.body]
    for (const name of Object.keys(request.headers)) {
        texts.push(name, request.headers[name])
    }
    return texts
}

/** How many times the placeholder occurs across the URL, the header names and values and the body. */
export function placeholderCount(request: RequestParts): number {
    let total = 0
    for (const text of parts(request)) {
        let from = 0
        for (;;) {
            const at = text.indexOf(SCHED_KEY_PLACEHOLDER, from)
            if (at < 0) {
                break
            }
            total++
            from = at + SCHED_KEY_PLACEHOLDER.length
        }
    }
    return total
}

/** Whether any form of `key` is still in the request. An empty key leaks nothing. */
export function leaksKey(request: RequestParts, key: string): boolean {
    if (key === '') {
        return false
    }
    const forms = keyForms(key)
    return parts(request).some((text) => forms.some((form) => text.includes(form)))
}

/** The tripwire: no form of the key remains and the placeholder occurs exactly once. */
export function tripwireHolds(request: RequestParts, key: string): boolean {
    return placeholderCount(request) === 1 && !leaksKey(request, key)
}
