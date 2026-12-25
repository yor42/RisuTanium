// Sentence segmentation of the speech projection, an incremental tracker for streamed snapshots and a limit splitter for the
// final payload. Pure and Node-safe: nothing here touches the network, the DOM, a store or `window`, at load or later.
//
// Sentence boundaries come from the rules below, not from Intl.Segmenter's sentence granularity: a boundary must depend only on
// the text up to the next word, or a streamed answer would segment differently from the same answer arriving whole, and the
// ICU sentence rules differ between engines. Intl.Segmenter serves graphemes and words (unit counting and long-sentence
// splitting), where a missing implementation falls back to simple code-point rules.

import { projectSpeech, type ProjectionOptions } from './segmenterProjection'
import { applyAliases, type AliasApplication, type PronunciationAlias } from './segmenterPronunciation'

/** One sentence to speak and the source range it came from. `text` is whitespace-normalized speech text. */
export interface SpeechSegment {
    seq: number
    /** Source offsets of the first and one past the last spoken character. */
    start: number
    end: number
    text: string
}

const BREAK = ' '
const STRONG_TERMINALS = new Set(Array.from('。！？｡؟۔।॥'))
const WEAK_TERMINALS = new Set(Array.from('.!?…‼⁇⁈⁉‽'))
const CLOSERS = new Set(Array.from('"\'”’»)]}」』）】》〉›'))
// Abbreviations that end in a period without ending the sentence, lowercased and without the period.
const ABBREVIATIONS = new Set(['dr', 'mr', 'mrs', 'ms', 'prof', 'sr', 'jr', 'st', 'vs', 'mt', 'gen', 'col', 'capt', 'sgt', 'lt', 'rev', 'hon', 'inc', 'ltd', 'co', 'corp', 'fig', 'e.g', 'i.e', 'cf', 'approx', 'no', 'vol', 'pp'])
const CLOCK_ABBREVIATIONS = new Set(['a.m', 'p.m'])

const isSpace = (ch: string) => ch === ' ' || ch === '\t' || ch === ' ' || ch === '　' || ch === '\r'
const isLineBreak = (ch: string) => ch === '\n' || ch === BREAK
const isLower = (ch: string) => /\p{Ll}/u.test(ch)

// The word before a period ending at `dot` (exclusive), letters and inner periods only.
function wordBefore(p: string, dot: number): string {
    let s = dot
    while (s > 0 && /[\p{L}.]/u.test(p[s - 1])) s--
    return p.slice(s, dot)
}

function periodIsAmbiguous(p: string, dot: number, nextChar: string): boolean {
    const word = wordBefore(p, dot)
    const lower = word.toLowerCase()
    if (ABBREVIATIONS.has(lower)) return true
    if (CLOCK_ABBREVIATIONS.has(lower) && (nextChar === '' || isLower(nextChar))) return true
    // A single capital letter is an initial; a single letter inside an inner-period run (e.g. "U.S") reads as an abbreviation.
    if (/^\p{Lu}$/u.test(word)) return true
    if (/^(\p{L}\.)+\p{L}$/u.test(word)) return true
    return false
}

export interface SentenceScan {
    /** Half-open ranges into the scanned text, trimmed of surrounding whitespace. */
    ranges: Array<[number, number]>
    /** Where the unfinished tail begins (the text from here is not a sentence yet). */
    tailStart: number
}

/**
 * Splits `p` into sentences. With `final` false a sentence ends only when a following word (or a line break) proves it; the rest
 * is the tail. `settle` additionally accepts the end of the text as the following evidence, except after an ambiguous period
 * (an abbreviation, an initial, a number or an ellipsis).
 */
export function scanSentences(p: string, final: boolean, settle = false): SentenceScan {
    const ranges: Array<[number, number]> = []
    let start = -1
    let i = 0
    const open = (at: number) => { if (start < 0) start = at }
    const close = (end: number, next: number) => {
        if (start >= 0) {
            let e = end
            while (e > start && (isSpace(p[e - 1]))) e--
            if (e > start) ranges.push([start, e])
        }
        start = -1
        i = next
    }
    while (i < p.length) {
        const ch = p[i]
        if (isLineBreak(ch)) { close(i, i + 1); continue }
        if (isSpace(ch)) { i++; continue }
        open(i)
        if (!STRONG_TERMINALS.has(ch) && !WEAK_TERMINALS.has(ch)) { i++; continue }
        let e = i
        let strong = false
        while (e < p.length && (STRONG_TERMINALS.has(p[e]) || WEAK_TERMINALS.has(p[e]))) {
            if (STRONG_TERMINALS.has(p[e])) strong = true
            e++
        }
        const runEnd = e
        const run = p.slice(i, runEnd)
        // A period or ellipsis may still grow into a number, an abbreviation or a longer ellipsis.
        const ambiguous = !strong && (run === '.' ? periodIsAmbiguous(p, i, '') || /\d/.test(p[i - 1] ?? '') : /^(\.{2,}|…)$/.test(run))
        while (e < p.length && CLOSERS.has(p[e])) e++
        if (e >= p.length) {
            if (final || (settle && !ambiguous)) { close(e, e); continue }
            break
        }
        if (isLineBreak(p[e])) { close(e, e); continue }
        if (strong) { close(e, e); continue }
        if (!isSpace(p[e])) { i = e; continue }
        let n = e
        while (n < p.length && isSpace(p[n])) n++
        if (n >= p.length || isLineBreak(p[n])) {
            if (n < p.length) { close(e, n); continue }
            if (final) { close(e, n); continue }
            if (settle && !ambiguous) { close(e, n); continue }
            break
        }
        if (isLower(p[n])) { i = e; continue }
        if (run === '.' && periodIsAmbiguous(p, i, p[n])) { i = e; continue }
        close(e, n)
    }
    if (final && start >= 0) close(p.length, p.length)
    return { ranges, tailStart: start >= 0 ? start : p.length }
}

interface Projected {
    /** The speech text of the projection from `from`, with BREAK between separated pieces. */
    text: string
    /** Source offset of every character of `text`, or -1 for a synthetic break. */
    map: number[]
}

function buildSpeechText(raw: string, from: number, final: boolean, options: ProjectionOptions): Projected & { safeEnd: number } {
    const projection = projectSpeech(raw, final, options)
    let text = ''
    const map: number[] = []
    for (const piece of projection.pieces) {
        const start = Math.max(piece.start, from)
        const end = Math.min(piece.end, projection.safeEnd)
        if (end <= start) continue
        if (piece.breakBefore && text !== '') { text += BREAK; map.push(-1) }
        for (let k = start; k < end; k++) { text += raw[k]; map.push(k) }
    }
    if (!final && projection.holdIsBlock && text !== '') { text += BREAK; map.push(-1) }
    return { text, map, safeEnd: projection.safeEnd }
}

function normalizeSpeech(text: string): string {
    return text.replace(new RegExp('[\\s' + BREAK + ']+', 'g'), ' ').trim()
}

function toSegment(seq: number, raw: string, projected: Projected, range: [number, number]): SpeechSegment {
    const [a, b] = range
    let first = a
    while (projected.map[first] < 0) first++
    let last = b - 1
    while (projected.map[last] < 0) last--
    return { seq, start: projected.map[first], end: projected.map[last] + 1, text: normalizeSpeech(projected.text.slice(a, b)) }
}

export type SegmentEvent =
    | { kind: 'segment', segment: SpeechSegment }
    /** The text before the committed offset changed: stop automatic narration and offer a replay; nothing more is emitted. */
    | { kind: 'revised', committedEnd: number }

export interface SpeechSegmenter {
    /** A cumulative snapshot of the visible answer. A duplicate or a stale (shorter, same-prefix) snapshot emits nothing. */
    push(snapshot: string): SegmentEvent[]
    /** Accepts the end of the held text as proof of a boundary after an unambiguous terminal (the caller's stable-time rule). */
    settle(): SegmentEvent[]
    /** The final text: flushes the rest once. Later calls emit nothing. */
    finish(finalText: string): SegmentEvent[]
    /** Drops pending work: nothing more is emitted. */
    cancel(): void
    /**
     * Takes back what was committed past the source offset `end`, so a changed text is segmented again from there, and
     * unlocks. The caller has to know that nothing past `end` was or will be spoken. Sequence numbers are not reused.
     */
    rewind(end: number): void
    readonly committedEnd: number
}

/** A tracker for one spoken turn. Source offsets index the snapshot strings; the text itself is never changed. */
export function createSpeechSegmenter(options: ProjectionOptions = {}): SpeechSegmenter {
    let seq = 0
    let committedEnd = 0
    let committedRaw = ''
    let last = ''
    let locked = false

    const revisedBeforeCommit = (text: string): boolean => {
        if (text.length < committedEnd) return !committedRaw.startsWith(text)
        return !text.startsWith(committedRaw)
    }

    const emit = (text: string, final: boolean, settle: boolean): SegmentEvent[] => {
        const projected = buildSpeechText(text, committedEnd, final, options)
        const scan = scanSentences(projected.text, final, settle)
        const events: SegmentEvent[] = []
        for (const range of scan.ranges) {
            const segment = toSegment(seq, text, projected, range)
            if (segment.text === '' || !/[\p{L}\p{N}]/u.test(segment.text)) {
                // Nothing speakable (only punctuation or markers): the cursor still moves past it.
                committedEnd = segment.end
                continue
            }
            seq++
            committedEnd = segment.end
            events.push({ kind: 'segment', segment: { ...segment, seq: seq - 1 } })
        }
        committedRaw = text.slice(0, committedEnd)
        return events
    }

    return {
        push(snapshot) {
            if (locked || snapshot === last) return []
            if (last.startsWith(snapshot) || (snapshot.length < committedEnd && committedRaw.startsWith(snapshot))) return []
            if (revisedBeforeCommit(snapshot)) {
                locked = true
                return [{ kind: 'revised', committedEnd }]
            }
            last = snapshot
            return emit(snapshot, false, false)
        },
        settle() {
            if (locked || last === '') return []
            return emit(last, false, true)
        },
        finish(finalText) {
            if (locked) return []
            if (revisedBeforeCommit(finalText)) {
                locked = true
                return [{ kind: 'revised', committedEnd }]
            }
            locked = true
            last = finalText
            return emit(finalText, true, false)
        },
        cancel() { locked = true },
        rewind(end) {
            committedEnd = Math.min(end, committedEnd)
            committedRaw = committedRaw.slice(0, committedEnd)
            last = committedRaw
            locked = false
        },
        get committedEnd() { return committedEnd },
    }
}

/** The sentences of a complete answer (the final-input path). Same result as streaming the answer in any chunking. */
export function segmentSpeech(raw: string, options: ProjectionOptions = {}): SpeechSegment[] {
    const tracker = createSpeechSegmenter(options)
    return tracker.finish(raw).flatMap(e => e.kind === 'segment' ? [e.segment] : [])
}

// ---- Grapheme and word seams, and the backend limit ----

export interface TextSegmenters {
    graphemes(text: string): string[]
    /** Word-level pieces including the spaces between them, or null when the engine cannot segment words. */
    words(text: string, locale?: string): string[] | null
}

const COMBINING = /^[\p{M}‍︎️\u{1f3fb}-\u{1f3ff}\u{e0020}-\u{e007f}]$/u

/** Graphemes by code-point rules: a base with its marks, joiners and selectors, flag pairs, CRLF. Used when Intl.Segmenter is missing. */
export function fallbackGraphemes(text: string): string[] {
    const out: string[] = []
    const cps = Array.from(text)
    for (let i = 0; i < cps.length; i++) {
        let g = cps[i]
        const regional = /\p{Regional_Indicator}/u
        if (regional.test(g) && i + 1 < cps.length && regional.test(cps[i + 1])) { g += cps[++i] }
        if (g === '\r' && cps[i + 1] === '\n') { g += cps[++i] }
        while (i + 1 < cps.length && COMBINING.test(cps[i + 1])) {
            g += cps[++i]
            if (cps[i] === '‍' && i + 1 < cps.length) g += cps[++i]
        }
        out.push(g)
    }
    return out
}

/** The segmenters of this engine: Intl.Segmenter where it exists, the code-point fallback otherwise. */
export function defaultSegmenters(): TextSegmenters {
    const Seg = (globalThis as { Intl?: { Segmenter?: new (locale?: string, options?: { granularity: string }) => { segment(text: string): Iterable<{ segment: string }> } } }).Intl?.Segmenter
    if (!Seg) return { graphemes: fallbackGraphemes, words: () => null }
    const grapheme = new Seg(undefined, { granularity: 'grapheme' })
    return {
        graphemes: text => Array.from(grapheme.segment(text), s => s.segment),
        words(text, locale) {
            try {
                return Array.from(new Seg(locale, { granularity: 'word' }).segment(text), s => s.segment)
            } catch {
                return null
            }
        },
    }
}

export type LimitUnit = 'utf16' | 'codepoints' | 'graphemes' | 'utf8-bytes'
export interface SpeechLimit {
    unit: LimitUnit
    max: number
}

function utf8Length(text: string): number {
    let n = 0
    for (const ch of text) {
        const cp = ch.codePointAt(0) as number
        n += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4
    }
    return n
}

/** The size of `text` in the backend's declared unit. */
export function measureSpeech(text: string, unit: LimitUnit, segmenters: TextSegmenters = defaultSegmenters()): number {
    switch (unit) {
        case 'utf16': return text.length
        case 'codepoints': return Array.from(text).length
        case 'utf8-bytes': return utf8Length(text)
        case 'graphemes': return segmenters.graphemes(text).length
    }
}

const CJK_CHAR = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
const CLAUSE_END = /[,;:、，；：]$/
const OPENING = /^[\p{Ps}\p{Pi}]$/u
const CLOSING_OR_MARK = /^[\p{Pe}\p{Pf}\p{Po},.;:!?]+$/u

// Indivisible pieces of `text`: words, or single CJK characters where the engine has no word segmenter. Spaces stay attached to
// the piece before them, closing punctuation to the piece before, opening punctuation to the piece after, a number to its
// currency symbol.
function atomize(text: string, segmenters: TextSegmenters, locale?: string): string[] {
    const words = segmenters.words(text, locale)
    let raw: string[]
    if (words) {
        raw = words
    } else {
        raw = []
        for (const token of text.split(/(\s+)/)) {
            if (token === '') continue
            if (!CJK_CHAR.test(token)) { raw.push(token); continue }
            let word = ''
            for (const g of segmenters.graphemes(token)) {
                if (CJK_CHAR.test(g)) { if (word) raw.push(word); word = ''; raw.push(g) } else word += g
            }
            if (word) raw.push(word)
        }
    }
    const atoms: string[] = []
    let carry = ''
    for (const piece of raw) {
        const isSpaceOnly = /^\s+$/.test(piece)
        const prev = atoms[atoms.length - 1]
        const trimmedPrev = prev === undefined ? '' : prev.trimEnd()
        const glueCurrency = prev !== undefined && !isSpaceOnly &&
            ((/\d$/.test(trimmedPrev) && /^\p{Sc}/u.test(piece)) || (/^\p{Sc}$/u.test(trimmedPrev) && /^\d/.test(piece)) || (/\d$/.test(trimmedPrev) && /^[%‰]/.test(piece)))
        if (isSpaceOnly && prev !== undefined) { atoms[atoms.length - 1] = prev + piece; continue }
        if (prev !== undefined && (CLOSING_OR_MARK.test(piece) || glueCurrency) ) { atoms[atoms.length - 1] = prev + piece; continue }
        if (carry) { atoms.push(carry + piece); carry = ''; continue }
        if (OPENING.test(piece)) { carry = piece; continue }
        atoms.push(piece)
    }
    if (carry) atoms.push(carry)
    return atoms
}

export interface LimitResult {
    chunks: string[]
    /** Indivisible pieces longer than the limit: never split, never sent. */
    omitted: string[]
}

/**
 * Splits `text` so that every chunk fits `limit` in its declared unit. Cuts fall at a clause end first, then a word edge (a
 * single CJK character without a word segmenter); never inside a grapheme, a number with its currency symbol, or a word. A
 * piece longer than the limit by itself is omitted and reported.
 */
export function splitToLimit(text: string, limit: SpeechLimit, segmenters: TextSegmenters = defaultSegmenters(), locale?: string): LimitResult {
    const size = (s: string) => measureSpeech(s, limit.unit, segmenters)
    if (size(text) <= limit.max) return { chunks: text.trim() === '' ? [] : [text], omitted: [] }
    const atoms = atomize(text, segmenters, locale)
    const chunks: string[] = []
    const omitted: string[] = []
    let current: string[] = []
    const flushUpTo = (count: number) => {
        const chunk = current.slice(0, count).join('').trim()
        if (chunk !== '') chunks.push(chunk)
        current = current.slice(count)
    }
    for (const atom of atoms) {
        if (size(atom.trim()) > limit.max) {
            flushUpTo(current.length)
            omitted.push(atom.trim())
            continue
        }
        // Prefer the latest clause end when it keeps at least a third of the chunk; later rounds take what is left whole.
        let preferClause = true
        while (current.length > 0 && size((current.join('') + atom).trim()) > limit.max) {
            let cut = current.length
            if (preferClause) {
                for (let k = current.length - 1; k > 0; k--) {
                    if (CLAUSE_END.test(current[k - 1].trim())) {
                        if (size(current.slice(0, k).join('').trim()) * 3 >= size(current.join('').trim())) cut = k
                        break
                    }
                }
            }
            preferClause = false
            flushUpTo(cut)
        }
        current.push(atom)
    }
    flushUpTo(current.length)
    return { chunks, omitted }
}

export interface SpeechPayloadOptions {
    aliases?: readonly PronunciationAlias[]
    limit?: SpeechLimit
    segmenters?: TextSegmenters
    locale?: string
}

export interface SpeechPayloads {
    /** The payload strings, each within the limit after alias expansion. */
    payloads: string[]
    /** The source range stays the sentence's: alias expansion never moves the cursor. */
    applied: AliasApplication[]
    omitted: string[]
}

/** Alias expansion first, then the limit is checked on the final payload text. */
export function prepareSpeechPayloads(segmentText: string, options: SpeechPayloadOptions = {}): SpeechPayloads {
    const { text, applied } = applyAliases(segmentText, options.aliases ?? [])
    if (!options.limit) return { payloads: text.trim() === '' ? [] : [text], applied, omitted: [] }
    const split = splitToLimit(text, options.limit, options.segmenters ?? defaultSegmenters(), options.locale)
    return { payloads: split.chunks, applied, omitted: split.omitted }
}
