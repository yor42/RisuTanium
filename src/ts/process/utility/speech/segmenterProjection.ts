// Speech-safe projection: which parts of an assistant answer snapshot may be spoken. Pure and Node-safe (no window, no
// network, no store). Every spoken character is a character of the source at the same offset, so a spoken range always maps
// back to the stored text, which this module never changes.
//
// The grammar is deliberately conservative and does not try to match any renderer: text is spoken only when it is provably plain
// prose, and anything ambiguous stays silent. Three rules decide, each a pure function of text that cannot change as more arrives:
//
//   T. A thought or tool marker (`<think`, `<thinking`, `<thoughts`, `<reasoning`, `<tool_call`, `<tool_result`, `<tool_use`,
//      opening or closing, any case) silences everything from the first marker to the end of the last closing marker (to the end
//      of the text when the last marker is an opener). Providers join reasoning into the answer without escaping, so the
//      boundary is only known at the end: nothing at or after the first marker is spoken before the final text. A region that
//      leaves a comment or container open also silences the rest of the answer. A leading closer with no opener (a model whose
//      template supplies the opener) silences everything before it, but only in the final text; a stream has already spoken the
//      text before it, so that class needs a provider that is final-only for early speech.
//   F. A fenced code block is silent, decided line by line.
//   B. A block is a run of non-blank lines. Its text is spoken up to its first marker: `<` before a letter, `!`, `?` or `/`,
//      a backtick, `|`, a backslash, `{{`, `![`, or a bracket that is not a strict link. Single-backtick pairs on one line,
//      strict `[label](target)` links (the label is spoken) and bare URLs are dropped or reduced without ending the block. A
//      block whose silent remainder opens a comment or a container it does not close silences the rest of the answer.
//
// Markdown line markers (headings, quotes, bullets, numbers) and emphasis marks are stripped, not spoken.

/** A run of the source that may be spoken. `text` is exactly `raw.slice(start, end)`. */
export interface SpeechPiece {
    start: number
    end: number
    /** Hidden text (a block, a fence, a region) separated this piece from the previous one. */
    breakBefore: boolean
}

export interface SpeechProjection {
    pieces: SpeechPiece[]
    /** Offsets below this are classified for good; the text from here on may still change meaning with more input. */
    safeEnd: number
    /** The hold is a protected region that starts here, so the speech before it is a finished passage. */
    holdIsBlock: boolean
}

export interface ProjectionOptions {
    /** Leave emoji and other pictographic decoration out of speech. Default true. */
    skipDecoration?: boolean
}

const MARKER = /<[ \t]*(\/?)[ \t]*(?:think|thinking|thoughts|reasoning|tool_call|tool_result|tool_use)(?![A-Za-z0-9_-])/gi
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])
// Pictographs. The joiner, selectors, keycap, skin tones and tags of one are dropped only right after a dropped glyph, so a
// ZWJ or variation selector inside real script text stays.
const PICTOGRAPH = /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u
const PICTOGRAPH_PART = /[\u200d\ufe0e\ufe0f\u20e3\u{1f3fb}-\u{1f3ff}\u{e0020}-\u{e007f}]/u
const WORD_CHAR = /[\p{L}\p{N}]/u
const URL_AT = /^(https?:\/\/|www\.)[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]*/i

function isWordChar(ch: string | undefined): boolean {
    return ch !== undefined && WORD_CHAR.test(ch)
}

function isProperPrefixOfUrlStart(rest: string): boolean {
    const lower = rest.toLowerCase()
    return ['http://', 'https://', 'www.'].some(p => p.startsWith(lower) && lower.length < p.length)
}

type Fence = { char: string, len: number }

// The fence state after the lines of raw[a, b), starting from `state`.
function fenceStateAfter(raw: string, a: number, b: number, state: Fence | null): Fence | null {
    let i = a
    while (i < b) {
        let le = raw.indexOf('\n', i)
        if (le < 0 || le > b) le = b
        const line = raw.slice(i, le).replace(/\r$/, '')
        if (state) { if (closesFence(line, state)) state = null } else state = fenceOf(line)
        i = le + 1
    }
    return state
}

// A fence line: up to 3 spaces, then 3 or more backticks or tildes (a backtick fence's info string has no backtick).
function fenceOf(line: string): { char: string, len: number } | null {
    const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (!m) return null
    if (m[1][0] === '`' && m[2].includes('`')) return null
    return { char: m[1][0], len: m[1].length }
}

function closesFence(line: string, fence: { char: string, len: number }): boolean {
    const m = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)
    return !!m && m[1][0] === fence.char && m[1].length >= fence.len
}

// Whether `text` opens a comment, declaration, processing instruction or non-void element that it does not close. Tags are
// matched in order: a closer before its opener closes nothing.
function leavesOpen(text: string): boolean {
    const lower = text.toLowerCase()
    const comment = lower.lastIndexOf('<!--')
    if (comment >= 0 && lower.indexOf('-->', comment + 4) < 0) return true
    const depth = new Map<string, number>()
    for (const m of text.matchAll(/<(\/?)([?!]|[A-Za-z][A-Za-z0-9_-]*)/g)) {
        const from = m.index
        if (m[2] === '?') { if (text.indexOf('?>', from) < 0) return true; continue }
        if (m[2] === '!') { if (!lower.startsWith('<!--', from) && text.indexOf('>', from) < 0) return true; continue }
        // The tag must end with `>` outside a quoted value.
        let quote = ''
        let end = -1
        for (let k = from + m[0].length; k < text.length; k++) {
            const ch = text[k]
            if (quote) { if (ch === quote) quote = ''; continue }
            if (ch === '"' || ch === "'") { quote = ch; continue }
            if (ch === '>') { end = k; break }
        }
        if (end < 0) return true
        const name = m[2].toLowerCase()
        if (VOID_TAGS.has(name) || text[end - 1] === '/') continue
        const now = depth.get(name) ?? 0
        if (m[1] === '/') { if (now > 0) depth.set(name, now - 1) } else depth.set(name, now + 1)
    }
    for (const open of depth.values()) if (open > 0) return true
    return false
}

export interface ThoughtRegion {
    /** Where the first thought or tool marker starts and ends. */
    markerStart: number
    markerEnd: number
    /** The span of a final text that rule T silences. */
    start: number
    end: number
}

/**
 * Rule T on a final text: the span from the first thought or tool marker to the end of the last closing marker. It starts at 0
 * when the first marker is a closer and runs to the end of the text when the last marker is an opener. Null with no marker.
 */
export function thoughtRegion(raw: string): ThoughtRegion | null {
    let first: RegExpExecArray | null = null
    let last: RegExpExecArray | null = null
    for (const m of raw.matchAll(MARKER)) {
        first ??= m
        last = m
    }
    if (!first || !last) return null
    let end = raw.length
    if (last[1] === '/') {
        const gt = raw.indexOf('>', last.index + last[0].length)
        end = gt < 0 ? raw.length : gt + 1
    }
    return { markerStart: first.index, markerEnd: first.index + first[0].length, start: first[1] === '/' ? 0 : first.index, end }
}

/**
 * Projects `raw` (the visible assistant answer so far) to the pieces that may be spoken.
 * With `final` false, text that may still change meaning (an unfinished link, code pair, URL or tag, or anything from the
 * first thought marker on) is held: `safeEnd` stops at its start. With `final` true everything is classified.
 */
export function projectSpeech(raw: string, final: boolean, options: ProjectionOptions = {}): SpeechProjection {
    const skipDecoration = options.skipDecoration !== false
    const pieces: SpeechPiece[] = []
    let pendingBreak = false

    const emit = (start: number, end: number) => {
        if (end <= start) return
        const last = pieces[pieces.length - 1]
        if (last && last.end === start && !pendingBreak) { last.end = end; return }
        pieces.push({ start, end, breakBefore: pendingBreak && pieces.length > 0 })
        pendingBreak = false
    }

    // Scans raw[a, b). `complete` is true when no more text can follow b. Returns where speech may be committed to, and whether
    // the text it saw poisons the rest of the answer.
    const scan = (a: number, b: number, complete: boolean, start?: { inFence: Fence | null, skipBlock: boolean, remStart: number }): { stopAt: number, poisoned: boolean, inFence: Fence | null, cut: boolean, remStart: number } => {
        // Text that begins in the middle of a line (just after a hidden region) is not at a line start: no fence or list marker there.
        const midLine = a > 0 && raw[a - 1] !== '\n'
        let i = a
        let inFence: Fence | null = start?.inFence ?? null
        // After a hidden region the rest of the block is silent: its code pairs, links and fences began before the region.
        let cut = start?.skipBlock ?? false
        let remStart = start?.remStart ?? -1
        let poisoned = false
        let visibleFrom = -1
        let lastDecorEnd = -1
        let holdAt = -1
        let endAt = b
        const flush = (to: number) => {
            if (visibleFrom >= 0) emit(visibleFrom, to)
            visibleFrom = -1
        }
        const endBlock = (at: number) => {
            if (cut && remStart >= 0 && leavesOpen(raw.slice(remStart, at))) { poisoned = true; endAt = at }
            cut = false
            remStart = -1
        }

        lines: while (i < b && !poisoned) {
            const ls = i
            let le = raw.indexOf('\n', ls)
            if (le < 0 || le > b) le = b
            const hasNl = le < b
            const lineComplete = hasNl || complete
            const next = hasNl ? le + 1 : b
            const line = raw.slice(ls, le).replace(/\r$/, '')

            const atMid = midLine && ls === a
            // A line cut short by the end of the span (the region follows on it) or begun after a region is only part of a line:
            // it is no blank line, and no fence closer.
            const partial = atMid || (!hasNl && b < raw.length)
            if (inFence) {
                if (lineComplete && !partial && closesFence(line, inFence)) inFence = null
                i = next
                continue
            }
            const fence = atMid ? null : fenceOf(line)
            if (fence) {
                flush(ls)
                endBlock(ls)
                pendingBreak = true
                inFence = fence
                i = next
                continue
            }
            if (line.trim() === '') {
                if (lineComplete && !partial) endBlock(ls)
                if (!cut && hasNl && !partial) { if (visibleFrom < 0) visibleFrom = ls }
                i = next
                continue
            }
            if (cut) { i = next; continue }

            let p = ls
            const marker = atMid ? null : /^[ \t]*(#{1,6}[ \t]+|>[ \t]?|[-*+][ \t]+|\d{1,3}[.)][ \t]+)/.exec(line)
            if (marker) {
                flush(ls)
                p = ls + marker[0].length
            } else if (!atMid && !lineComplete && /^[ \t]*(#{1,6}|[-*+]|\d{1,3}[.)]?)$/.test(line)) {
                flush(ls)
                holdAt = ls
                break lines
            }
            const text = (at: number) => { if (visibleFrom < 0) visibleFrom = at }
            const cutAt = (at: number) => {
                flush(at)
                cut = true
                remStart = at
                pendingBreak = true
            }

            while (p < le) {
                const ch = raw[p]
                if (ch === '<') {
                    const nx = raw[p + 1]
                    if (p + 1 >= b) {
                        if (!complete) { flush(p); holdAt = p; break lines }
                        text(p); p++; continue
                    }
                    if (nx !== undefined && /[A-Za-z!?/]/.test(nx)) { cutAt(p); break }
                    text(p); p++; continue
                }
                if (ch === '`') {
                    if (raw[p + 1] === '`') { cutAt(p); break }
                    if (p + 1 >= b && !complete) { flush(p); holdAt = p; break lines }
                    const close = raw.indexOf('`', p + 1)
                    if (close >= 0 && close < le) {
                        if (raw[close + 1] === '`') { cutAt(p); break }
                        flush(p)
                        p = close + 1
                        continue
                    }
                    if (!lineComplete) { flush(p); holdAt = p; break lines }
                    cutAt(p)
                    break
                }
                if (ch === '[') {
                    const q = raw.indexOf(']', p + 1)
                    if (q < 0 || q >= le) {
                        if (!lineComplete) { flush(p); holdAt = p; break lines }
                        cutAt(p)
                        break
                    }
                    const label = raw.slice(p + 1, q)
                    if (/[[<>`*_~]/.test(label)) { cutAt(p); break }
                    if (q + 1 >= b) {
                        if (!complete) { flush(p); holdAt = p; break lines }
                        cutAt(p)
                        break
                    }
                    if (raw[q + 1] !== '(') { cutAt(p); break }
                    const r = raw.indexOf(')', q + 2)
                    if (r < 0 || r >= le) {
                        if (!lineComplete) { flush(p); holdAt = p; break lines }
                        cutAt(p)
                        break
                    }
                    if (/[\s()<>`]/.test(raw.slice(q + 2, r))) { cutAt(p); break }
                    flush(p)
                    emit(p + 1, q)
                    p = r + 1
                    continue
                }
                if (ch === '!') {
                    if (raw[p + 1] === '[') { cutAt(p); break }
                    if (p + 1 >= b && !complete) { flush(p); holdAt = p; break lines }
                } else if (ch === '{') {
                    if (raw[p + 1] === '{') { cutAt(p); break }
                    if (p + 1 >= b && !complete) { flush(p); holdAt = p; break lines }
                } else if (ch === '|' || ch === '\\' || ch === ']') {
                    cutAt(p)
                    break
                }
                if (ch === 'h' || ch === 'H' || ((ch === 'w' || ch === 'W') && !isWordChar(raw[p - 1]) && raw[p - 1] !== '/')) {
                    const m = URL_AT.exec(raw.slice(p, le))
                    if (m && raw[p - 1] !== '/') {
                        let end = p + m[0].length
                        if (end >= b && !complete) { flush(p); holdAt = p; break lines }
                        while (end > p && /[.,;:!?)\]"'”’」』）]/.test(raw[end - 1])) end--
                        flush(p)
                        p = end
                        continue
                    }
                    if (!complete && le >= b && isProperPrefixOfUrlStart(raw.slice(p, le))) { flush(p); holdAt = p; break lines }
                }
                if (ch === '*' || ch === '~' || ch === '_') {
                    let n = 0
                    while (raw[p + n] === ch) n++
                    if (ch === '_' && isWordChar(raw[p - 1]) && isWordChar(raw[p + n])) { text(p); p += n; continue }
                    if (!complete && p + n >= b && ((ch === '_' && isWordChar(raw[p - 1])) || (ch === '~' && n < 2))) { flush(p); holdAt = p; break lines }
                    if (ch === '~' && n < 2) { text(p); p += n; continue }
                    flush(p)
                    p += n
                    continue
                }
                const code = raw.codePointAt(p) ?? 0
                const width = code > 0xffff ? 2 : 1
                if (code >= 0xd800 && code <= 0xdbff && p + 1 >= b && !complete) { flush(p); holdAt = p; break lines }
                if (skipDecoration) {
                    const glyph = raw.slice(p, p + width)
                    if ((code >= 0x2190 && PICTOGRAPH.test(glyph)) || (lastDecorEnd === p && PICTOGRAPH_PART.test(glyph))) {
                        flush(p)
                        lastDecorEnd = p + width
                        p += width
                        continue
                    }
                }
                text(p)
                p += width
            }
            i = next
        }
        if (holdAt >= 0) return { stopAt: holdAt, poisoned, inFence, cut, remStart }
        const cutNow = cut
        const remNow = remStart
        if (complete) endBlock(b)
        flush(endAt)
        return { stopAt: b, poisoned, inFence, cut: cutNow, remStart: remNow }
    }

    // Rule T (`thoughtRegion`). A marker word that runs to the end of a snapshot may still grow into another word
    // (`<thinker>`), so it is only held.
    const region = thoughtRegion(raw)
    if (!region) {
        const { stopAt, poisoned } = scan(0, raw.length, final)
        return { pieces, safeEnd: poisoned ? raw.length : stopAt, holdIsBlock: false }
    }
    if (!final) {
        // A marker word that reaches the end of the snapshot may still grow into another word: the text before it is not complete.
        const pending = region.markerEnd >= raw.length
        scan(0, region.markerStart, !pending)
        return { pieces, safeEnd: region.markerStart, holdIsBlock: !pending }
    }
    const { start: regionStart, end: regionEnd } = region
    const before = scan(0, regionStart, true)
    pendingBreak = true
    if (!before.poisoned && !leavesOpen(raw.slice(regionStart, regionEnd))) {
        // Fences opened inside the region stay open after it. When the region sat in a block that was already silent, or in a
        // line with code, link or table syntax around it (or holds some), the rest of that block is silent: the construct it
        // belongs to may have opened before the region.
        const fence = fenceStateAfter(raw, regionStart, regionEnd, before.inFence)
        const risky = /[`|[\\{]/
        const lineStart = raw.lastIndexOf('\n', regionStart - 1) + 1
        // Code pairs, links and table rows end with their line, so only the lines the region starts and ends on matter.
        const endLineStart = Math.max(lineStart, raw.lastIndexOf('\n', regionEnd - 1) + 1)
        const skipBlock = before.cut || risky.test(raw.slice(lineStart, regionStart)) || risky.test(raw.slice(endLineStart, regionEnd))
        // A region that changes the fence state (it opens a fence it does not close, or closes one the answer had open) leaves
        // the answer's own fences out of step, so the answer's code would be spoken: the rest of the answer is silent.
        if (fence !== before.inFence) return { pieces, safeEnd: raw.length, holdIsBlock: false }
        scan(regionEnd, raw.length, true, { inFence: fence, skipBlock, remStart: before.cut ? before.remStart : regionStart })
    }
    return { pieces, safeEnd: raw.length, holdIsBlock: false }
}
