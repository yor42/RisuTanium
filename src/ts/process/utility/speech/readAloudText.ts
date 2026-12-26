/**
 * The interim text of a manual Read aloud: the reply without thoughts, fenced code and web addresses, cut to the voice's input
 * limit at a sentence boundary. It is a seam: the segmenter and the ordered player replace it. A pure module: its one import is
 * the pure thought rule of the speech projection, so both kinds of reading leave out the same thoughts, not the same text.
 */

import { thoughtRegion } from './segmenterProjection'

export interface ReadAloudLimit {
    value: number
    unit: 'codePoints' | 'utf8Bytes' | 'providerTokens'
}

export interface ProjectedText {
    text: string
    /** True when the text was cut at the limit. */
    cut: boolean
    /** True when a fenced code block or a web address was left out. */
    skipped: boolean
}

const OPEN_FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/
const MARKDOWN_LINK = /(!?)\[([^\]\n]*)\]\(\s*[^)\s]*(?:\s+"[^"]*")?\s*\)/g
const AUTOLINK = /<(?:https?|ftp):\/\/[^\s<>]*>/gi
const BARE_URL = /(?<![A-Za-z0-9])(?:(?:https?|ftp):\/\/|www\.)[^\s<>()"]*/gi
const TRAILING_PUNCTUATION = /[.,;:!?]+$/
const SENTENCE_END = /[.!?…。！？]+["'”’)\]」』]*(?=\s|$)/g
const BLANK_LINE = /\n\n/g

/**
 * Replaces the thought and tool region of a finished reply by a paragraph break. It runs before the fences are read, so a fence
 * inside the region cannot pair with one of the answer's.
 */
function withoutThoughts(text: string): string {
    const region = thoughtRegion(text)
    return region === null ? text : `${text.slice(0, region.start)}\n\n${text.slice(region.end)}`
}

/** Replaces each fenced block (an unclosed one runs to the end) by a paragraph break. */
function withoutFences(text: string): { text: string, removed: boolean } {
    const lines = text.split('\n')
    const out: string[] = []
    let removed = false
    let index = 0
    while (index < lines.length) {
        const open = OPEN_FENCE.exec(lines[index])
        if (open === null || (open[1][0] === '`' && open[2].includes('`'))) {
            out.push(lines[index])
            index += 1
            continue
        }
        removed = true
        const fence = open[1]
        const closer = new RegExp(`^ {0,3}${fence[0] === '`' ? '`' : '~'}{${fence.length},}\\s*$`)
        index += 1
        while (index < lines.length && !closer.test(lines[index])) index += 1
        index += 1
        out.push('', '')
    }
    return { text: out.join('\n'), removed }
}

function withoutUrls(text: string): { text: string, removed: boolean } {
    let removed = false
    let out = text.replace(MARKDOWN_LINK, (_match, _bang: string, label: string) => {
        removed = true
        return label
    })
    out = out.replace(AUTOLINK, () => {
        removed = true
        return ''
    })
    out = out.replace(BARE_URL, (match) => {
        removed = true
        const trailing = TRAILING_PUNCTUATION.exec(match)
        return trailing === null ? '' : trailing[0]
    })
    return { text: out, removed }
}

function collapse(text: string): string {
    return text.split(/\n[^\S\n]*\n\s*/)
        .map((paragraph) => paragraph.replace(/\s+/g, ' ').trim())
        .filter((paragraph) => paragraph !== '')
        .join('\n\n')
}

function unitsOf(codePoint: number, unit: ReadAloudLimit['unit']): number {
    if (unit !== 'utf8Bytes') return 1
    if (codePoint < 0x80) return 1
    if (codePoint < 0x800) return 2
    if (codePoint < 0x10000) return 3
    return 4
}

/** The size of a text in the limit's unit; a provider token is counted as one code point. */
export function measureText(text: string, unit: ReadAloudLimit['unit']): number {
    let total = 0
    for (const point of text) total += unitsOf(point.codePointAt(0) ?? 0, unit)
    return total
}

/** The end index (UTF-16) of the longest prefix of `text` within the limit, on a code point boundary. */
function prefixEnd(text: string, limit: ReadAloudLimit): number {
    let used = 0
    let end = 0
    for (const point of text) {
        used += unitsOf(point.codePointAt(0) ?? 0, limit.unit)
        if (used > limit.value) break
        end += point.length
    }
    return end
}

function sentenceBoundary(text: string, end: number): number {
    let best = 0
    for (const match of text.matchAll(SENTENCE_END)) {
        const stop = match.index + match[0].length
        if (stop <= end && stop > best) best = stop
    }
    for (const match of text.matchAll(BLANK_LINE)) {
        if (match.index <= end && match.index > best) best = match.index
    }
    return best
}

/**
 * The longest prefix within the limit that ends at a sentence boundary, else at the last whitespace, else on a code point
 * boundary. A text within the limit, or no limit, comes back unchanged.
 */
export function limitText(text: string, limit: ReadAloudLimit | undefined): { text: string, cut: boolean } {
    if (limit === undefined || !(limit.value >= 0) || measureText(text, limit.unit) <= limit.value) return { text, cut: false }
    const end = prefixEnd(text, limit)
    const sentence = sentenceBoundary(text, end)
    if (sentence > 0) return { text: text.slice(0, sentence).trimEnd(), cut: true }
    const space = text.slice(0, end + 1).search(/\s\S*$/)
    if (space > 0) return { text: text.slice(0, space).trimEnd(), cut: true }
    return { text: text.slice(0, end), cut: true }
}

export function projectReadAloudText(content: string, limit?: ReadAloudLimit): ProjectedText {
    const unified = content.replace(/\r\n?/g, '\n')
    const fenced = withoutFences(withoutThoughts(unified))
    const links = withoutUrls(fenced.text)
    const flat = collapse(links.text)
    const skipped = fenced.removed || links.removed
    if (flat === '') return { text: '', cut: false, skipped }
    const limited = limitText(flat, limit)
    return { text: limited.text, cut: limited.cut, skipped }
}
