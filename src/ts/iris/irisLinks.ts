/**
 * The link warning of an Iris suggestion: which outside sites a new text links to that the old text did not. The old
 * text is stored text with no length cap, so the module is bounded by construction, whatever either text holds:
 *
 * - each text is scanned only in its first `LINK_SCAN_CHARS` characters, cut before it is decoded;
 * - authorities are compared as raw lowercased text in one `Set`, never parsed;
 * - at most `LINK_NAME_CAP` authorities are named per call, and an authority over `LINK_PARSE_CHARS` characters is
 *   named without being parsed.
 *
 * Nothing here throws. The comparison is per authority as written: a new or changed link on a site the old text
 * already links to with the same authority text is not reported, and a respelled authority is reported again.
 * Pure, with no imports.
 *
 * Each text is read as two views, applied to the old and the new text alike: the reference-decoded text `R(text)`, then
 * its CSS unescape `C(R(text))`, in that order. The authorities named are the union of both views. A host the old text
 * hides behind a reference or a CSS escape therefore counts as already linked, and the same host written plainly in the
 * new text is not named. `R` is complete for the names the browser's attribute decoding turns into a character the scan
 * needs (`Tab`, `NewLine`, `sol`, `colon`, `bsol`, `period`, `commat`) and for every numeric reference; no named
 * reference stands for an ASCII letter, so the scheme and host letters need no names. On each view two patterns read
 * authorities: the lenient one (two or more slashes, with stripped characters between and after them) and the plain one (one slash
 * pair). The lenient capture can run through a following scheme, so the plain pattern is read as well and every name it
 * yields is kept. The markup classifier (`irisMarkup.ts`) reads the same two decoding functions.
 */

/** Equal to `IRIS_MAX_CHARS` (irisDialogue.ts), which caps every proposed text; the module stays import-free. */
export const LINK_SCAN_CHARS = 100_000
const LINK_NAME_CAP = 20
const LINK_PARSE_CHARS = 255

export type LinkWarning = { hosts: string[], more: number }

const NUMERIC_REFERENCE = /&#(?:x([0-9a-f]+)|([0-9]+));?/gi
const NAMED_REFERENCE = /&(tab|newline|sol|colon|bsol|period|commat);/gi
const NAMED_CHARACTERS: Readonly<Record<string, string>> = { tab: '\t', newline: '\n', sol: '/', colon: ':', bsol: '\\', period: '.', commat: '@' }

/**
 * An authority follows `http:` or `https:` and a run of slashes, or a protocol-relative pair of slashes. The URL parser
 * strips tab, CR and LF anywhere in a URL (inside the scheme too) and reads a backslash as a slash, so those are allowed
 * between the characters of the scheme and between and after the slashes. The capture is one run of one class, so a
 * match ends at the first excluded character and never backtracks into it; each run of stripped characters is followed
 * by a literal, so the scan stays linear.
 */
const AUTHORITY = /(?:h[\t\n\r]*t[\t\n\r]*t[\t\n\r]*p(?:[\t\n\r]*s)?[\t\n\r]*:[\\/\t\n\r]*|[\\/](?:[\t\n\r]*[\\/])+[\t\n\r]*)([^\s"'`<>(){}|^\\\/?#]*)/gi

/** The same read with exactly one slash pair, so a capture that ends where the lenient run would have gone on is still found. */
const PLAIN_AUTHORITY = /(?:h[\t\n\r]*t[\t\n\r]*t[\t\n\r]*p(?:[\t\n\r]*s)?[\t\n\r]*:[\\/\t\n\r]*|[\\/][\t\n\r]*[\\/])([^\s"'`<>(){}|^\\\/?#]*)/gi

/** The text with numeric references and seven named ones decoded; a numeric value outside the code points stays as written. */
export function decodeCharacterReferences(text: string): string {
    return text
        .replace(NUMERIC_REFERENCE, (whole: string, hex: string | undefined, decimal: string | undefined) => {
            const value = hex !== undefined ? parseInt(hex, 16) : parseInt(decimal ?? '', 10)
            return Number.isInteger(value) && value >= 0 && value <= 0x10FFFF ? String.fromCodePoint(value) : whole
        })
        .replace(NAMED_REFERENCE, (_whole: string, name: string) => NAMED_CHARACTERS[name.toLowerCase()])
}

const HEX_DIGIT = /[0-9a-fA-F]/
const CSS_WHITESPACE = /[ \t\n\r\f]/

/**
 * The text with the CSS escapes of a stylesheet resolved: a backslash and up to six hex digits (one following whitespace
 * is part of the escape), a backslash before a line break (removed), and a backslash before any other character (that
 * character). An escape for zero, a surrogate, or a value past the code points reads as U+FFFD, as does a final backslash.
 */
export function cssUnescape(text: string): string {
    let out = ''
    for (let i = 0; i < text.length; i++) {
        const char = text[i]
        if (char !== '\\') {
            out += char
            continue
        }
        const next = text[i + 1]
        if (next === undefined) {
            out += '\uFFFD'
            continue
        }
        if (next === '\r' && text[i + 2] === '\n') {
            i += 2
            continue
        }
        if (next === '\n' || next === '\r' || next === '\f') {
            i += 1
            continue
        }
        if (HEX_DIGIT.test(next)) {
            let end = i + 1
            let digits = ''
            while (end < text.length && digits.length < 6 && HEX_DIGIT.test(text[end])) {
                digits += text[end]
                end++
            }
            if (text[end] === '\r' && text[end + 1] === '\n') {
                end += 2
            } else if (end < text.length && CSS_WHITESPACE.test(text[end])) {
                end += 1
            }
            const value = parseInt(digits, 16)
            out += value === 0 || value > 0x10FFFF || (value >= 0xD800 && value <= 0xDFFF) ? '\uFFFD' : String.fromCodePoint(value)
            i = end - 1
            continue
        }
        out += next
        i += 1
    }
    return out
}

/** The authorities of each view, the reference-decoded text then its CSS unescape, each read by both patterns, in order. */
function* authoritiesOf(text: string): Generator<string> {
    const read = decodeCharacterReferences(text.slice(0, LINK_SCAN_CHARS))
    for (const view of [read, cssUnescape(read)]) {
        for (const pattern of [PLAIN_AUTHORITY, AUTHORITY]) {
            for (const match of view.matchAll(pattern)) {
                if (match[1] !== '') {
                    yield match[1]
                }
            }
        }
    }
}

/** The name an authority is shown under: its host when it parses, else the authority itself (failing toward a warning). */
function nameOf(authority: string): string {
    if (authority.length > LINK_PARSE_CHARS) {
        return authority.slice(0, LINK_PARSE_CHARS).toLowerCase()
    }
    try {
        const host = new URL(`https://${authority}`).hostname
        return host === '' ? authority.toLowerCase() : host
    } catch {
        return authority.toLowerCase()
    }
}

/** The sites `after` links to that `before` does not, at most 20 names (each view in turn, the plain pattern's names before the lenient ones), and how many more authorities there were. */
export function linksAdded(before: string, after: string): LinkWarning {
    const keys = new Set<string>()
    for (const authority of authoritiesOf(before)) {
        keys.add(authority.toLowerCase())
    }
    const kept: string[] = []
    let more = 0
    for (const authority of authoritiesOf(after)) {
        const key = authority.toLowerCase()
        if (keys.has(key)) {
            continue
        }
        keys.add(key)
        if (kept.length < LINK_NAME_CAP) {
            kept.push(authority)
        } else {
            more++
        }
    }
    const hosts = new Set<string>()
    for (const authority of kept) {
        hosts.add(nameOf(authority))
    }
    return { hosts: [...hosts], more }
}

/** The union of several warnings in part order: at most 20 distinct names, every name past that counted in `more`. */
export function mergeLinks(parts: readonly LinkWarning[]): LinkWarning {
    const hosts = new Set<string>()
    let more = 0
    for (const part of parts) {
        more += part.more
        for (const host of part.hosts) {
            if (hosts.has(host)) {
                continue
            }
            if (hosts.size < LINK_NAME_CAP) {
                hosts.add(host)
            } else {
                more++
            }
        }
    }
    return { hosts: [...hosts], more }
}
