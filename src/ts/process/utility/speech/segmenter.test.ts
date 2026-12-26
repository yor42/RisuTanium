// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
    createSpeechSegmenter, defaultSegmenters, fallbackGraphemes, measureSpeech, prepareSpeechPayloads, scanSentences,
    segmentSpeech, splitToLimit, type SegmentEvent, type SpeechSegment, type TextSegmenters,
} from './segmenter'
import { projectSpeech } from './segmenterProjection'
import { applyAliases, validateAliases } from './segmenterPronunciation'

// Deterministic PRNG so a failing chunking reproduces.
function rng(seed: number) {
    let s = seed >>> 0
    return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0x100000000 }
}

// Cumulative snapshots of `text` cut at the given boundaries (code-unit offsets; a cut may land inside a surrogate pair).
function snapshots(text: string, cuts: number[]): string[] {
    return cuts.map(c => text.slice(0, c))
}
function wholeCuts(text: string) { return [text.length] }
function charCuts(text: string) { return Array.from({ length: text.length }, (_, i) => i + 1) }
function randomCuts(text: string, seed: number) {
    const next = rng(seed)
    const cuts: number[] = []
    let at = 0
    while (at < text.length) {
        at = Math.min(text.length, at + 1 + Math.floor(next() * 9))
        cuts.push(at)
        if (next() < 0.25) cuts.push(at) // a duplicate snapshot
    }
    return cuts
}

function stream(text: string, cuts: number[], withFinal = true): { segments: SpeechSegment[], events: SegmentEvent[] } {
    const tracker = createSpeechSegmenter()
    const events: SegmentEvent[] = []
    for (const s of snapshots(text, cuts)) events.push(...tracker.push(s))
    if (withFinal) events.push(...tracker.finish(text))
    return { segments: events.flatMap(e => e.kind === 'segment' ? [e.segment] : []), events }
}
const texts = (segments: SpeechSegment[]) => segments.map(s => s.text)

const CHUNKINGS: Array<[string, (t: string) => number[]]> = [
    ['whole', wholeCuts],
    ['one character at a time', charCuts],
    ['randomized chunks A', t => randomCuts(t, 1)],
    ['randomized chunks B', t => randomCuts(t, 2)],
    ['randomized chunks C', t => randomCuts(t, 3)],
]

// Regression fixtures K01-K08, K10, K11, K19, K23 (K09 below) from the hybrid voice backlog.
const FIXTURES: Array<{ id: string, input: string, expected: string[] }> = [
    { id: 'K01', input: 'I found it. The next train leaves at noon.', expected: ['I found it.', 'The next train leaves at noon.'] },
    { id: 'K02', input: 'Yes. Yes. I understand.', expected: ['Yes.', 'Yes.', 'I understand.'] },
    { id: 'K03', input: '오늘 오후 3시 20분에 사과 3개를 사 주세요.', expected: ['오늘 오후 3시 20분에 사과 3개를 사 주세요.'] },
    { id: 'K04', input: 'Le prix est de 12,50 €.', expected: ['Le prix est de 12,50 €.'] },
    { id: 'K05', input: 'Dr. Lee released version 2.1 today.', expected: ['Dr. Lee released version 2.1 today.'] },
    { id: 'K06', input: '“Ready?” she asked.', expected: ['“Ready?” she asked.'] },
    { id: 'K07', input: '確認します。少々お待ちください', expected: ['確認します。', '少々お待ちください'] },
    { id: 'K08', input: '[Open settings](https://example.invalid/path)', expected: ['Open settings'] },
    { id: 'K19', input: 'هل أنت مستعد؟ لنبدأ.', expected: ['هل أنت مستعد؟', 'لنبدأ.'] },
]

describe('regression fixtures, whole, per character and randomized chunks', () => {
    for (const fixture of FIXTURES) {
        for (const [name, cut] of CHUNKINGS) {
            it(`${fixture.id} ${name}`, () => {
                const { segments } = stream(fixture.input, cut(fixture.input))
                expect(texts(segments)).toEqual(fixture.expected)
                expect(segments.map(s => s.seq)).toEqual(segments.map((_, i) => i))
            })
        }
        it(`${fixture.id} final-only input agrees`, () => {
            expect(texts(segmentSpeech(fixture.input))).toEqual(fixture.expected)
        })
    }

    it('maps every segment back to its source range without overlap', () => {
        for (const fixture of FIXTURES) {
            const segments = segmentSpeech(fixture.input)
            let previousEnd = 0
            for (const s of segments) {
                expect(s.start).toBeGreaterThanOrEqual(previousEnd)
                expect(s.end).toBeGreaterThan(s.start)
                previousEnd = s.end
            }
        }
        const k19 = segmentSpeech('هل أنت مستعد؟ لنبدأ.')
        expect(k19.map(s => 'هل أنت مستعد؟ لنبدأ.'.slice(s.start, s.end))).toEqual(['هل أنت مستعد؟', 'لنبدأ.'])
    })
})

describe('K01 snapshot actions', () => {
    it('holds, commits once at the next word, replaces the tail, then flushes on final', () => {
        const t = createSpeechSegmenter()
        const out = (events: SegmentEvent[]) => events.flatMap(e => e.kind === 'segment' ? [e.segment.text] : [])
        expect(out(t.push('I found it'))).toEqual([])
        expect(out(t.push('I found it.'))).toEqual([])
        expect(out(t.push('I found it. The'))).toEqual(['I found it.'])
        expect(out(t.push('I found it. The next train'))).toEqual([])
        expect(out(t.push('I found it. The next train leaves at noon.'))).toEqual([])
        expect(out(t.finish('I found it. The next train leaves at noon.'))).toEqual(['The next train leaves at noon.'])
        expect(out(t.finish('I found it. The next train leaves at noon.'))).toEqual([])
    })

    it('settle accepts the end of the text after an unambiguous terminal only', () => {
        const t = createSpeechSegmenter()
        t.push('I found it.')
        const settled = t.settle()
        expect(settled.map(e => e.kind === 'segment' && e.segment.text)).toEqual(['I found it.'])
        const u = createSpeechSegmenter()
        u.push('The total is 3.')
        expect(u.settle()).toEqual([])
        const v = createSpeechSegmenter()
        v.push('Dr.')
        expect(v.settle()).toEqual([])
        const w = createSpeechSegmenter()
        w.push('Wait...')
        expect(w.settle()).toEqual([])
    })
})

describe('K11 duplicate and cumulative snapshots', () => {
    it('plays each source range once across identical, larger and final snapshots', () => {
        const t = createSpeechSegmenter()
        const all: SegmentEvent[] = []
        const s1 = 'One sentence. And'
        all.push(...t.push(s1), ...t.push(s1), ...t.push('One sentence. And more.'), ...t.push('One sentence. And more.'))
        all.push(...t.push('One'), ...t.finish('One sentence. And more.'), ...t.finish('One sentence. And more.'))
        const segs = all.flatMap(e => e.kind === 'segment' ? [e.segment] : [])
        expect(texts(segs)).toEqual(['One sentence.', 'And more.'])
        expect(new Set(segs.map(s => `${s.start}-${s.end}`)).size).toBe(segs.length)
    })

    it('keeps identical sentences in different places', () => {
        expect(texts(segmentSpeech('네. 네.'))).toEqual(['네.', '네.'])
    })
})

describe('revisions', () => {
    it('reports a change before the committed offset and then emits nothing more', () => {
        const t = createSpeechSegmenter()
        expect(t.push('I found it. The next').length).toBe(1)
        const revised = t.push('I was mistaken. The next train')
        expect(revised).toEqual([{ kind: 'revised', committedEnd: 'I found it.'.length }])
        expect(t.push('I was mistaken. The next train leaves.')).toEqual([])
        expect(t.finish('I was mistaken. The next train leaves.')).toEqual([])
    })

    it('ignores a stale shorter snapshot', () => {
        const t = createSpeechSegmenter()
        t.push('I found it. The next')
        expect(t.push('I found')).toEqual([])
        expect(t.push('I found it.')).toEqual([])
        expect(texts(t.finish('I found it. The next').flatMap(e => e.kind === 'segment' ? [e.segment] : []))).toEqual(['The next'])
    })

    it('never flushes after cancel', () => {
        const t = createSpeechSegmenter()
        t.push('Hello there. Next')
        t.cancel()
        expect(t.finish('Hello there. Next one.')).toEqual([])
    })

    it('reports a final text that contradicts the committed prefix', () => {
        const t = createSpeechSegmenter()
        t.push('First done. Second')
        expect(t.finish('Other done. Second')).toEqual([{ kind: 'revised', committedEnd: 'First done.'.length }])
    })
})

describe('K09 hidden spans never reach speech', () => {
    const MARK = 'SECRET-9f2c'
    const docs = [
        `Sure.<Thoughts>${MARK} plan</Thoughts> Done now. Bye.`,
        `Sure. <thoughts>${MARK}</THOUGHTS> Done now.`,
        `Sure. <Thoughts>outer <Thoughts>inner</Thoughts> ${MARK}</Thoughts> Done now.`,
        `Sure. <think>${MARK}</think> Done now.`,
        `Sure. <thinking>${MARK}</thinking> Done now.`,
        `Sure.\n\n<Thoughts>\n${MARK}\n</Thoughts>\n\nDone now.`,
        `Sure. Done now.<Thoughts>${MARK}`,
        `Sure. <script>${MARK}</script> Done now.`,
        `Sure. <details><summary>x</summary>${MARK}</details> Done now.`,
        `Sure. <!-- ${MARK} --> Done now.`,
        `Sure. \`\`\`\n${MARK}\n\`\`\` Done now.`,
        `Sure.\n\`\`\`js\nconst a = '${MARK}'\n\`\`\`\nDone now.`,
        `Sure. \`${MARK}\` Done now.`,
        `Sure. ![${MARK}](https://example.invalid/a.png) Done now.`,
        `Sure. https://example.invalid/${MARK} Done now.`,
        `Sure. [text](https://example.invalid/${MARK}) Done now.`,
        `Sure.\n| a | ${MARK} |\n| - | - |\nDone now.`,
        `Sure. [^1] Done now.\n[^1]: ${MARK}`,
    ]
    for (const doc of docs) {
        it(`withholds ${JSON.stringify(doc.slice(0, 40))}`, () => {
            for (const [, cut] of CHUNKINGS) {
                const { segments } = stream(doc, cut(doc))
                for (const s of segments) expect(s.text).not.toContain(MARK)
            }
            // At every prefix, nothing classified as speakable carries the marker, in the middle of a split opener too.
            for (let k = 0; k <= doc.length; k++) {
                const prefix = doc.slice(0, k)
                for (const final of k === doc.length ? [false, true] : [false]) {
                    const projection = projectSpeech(prefix, final)
                    for (const piece of projection.pieces) expect(prefix.slice(piece.start, Math.min(piece.end, projection.safeEnd))).not.toContain(MARK)
                }
            }
        })
    }

    it('speaks the visible prose around a thought block, once', () => {
        const doc = `Sure.<Thoughts>${MARK} plan</Thoughts> Done now. Bye.`
        for (const [, cut] of CHUNKINGS) {
            expect(texts(stream(doc, cut(doc)).segments)).toEqual(['Sure.', 'Done now.', 'Bye.'])
        }
    })

    it('holds a thought opener split across snapshots', () => {
        const t = createSpeechSegmenter()
        const got: string[] = []
        for (const s of ['Sure. <Tho', 'Sure. <Thoughts', 'Sure. <Thoughts>SECRET', 'Sure. <Thoughts>SECRET</Thoughts', 'Sure. <Thoughts>SECRET</Thoughts> Visible prose.']) {
            for (const e of t.push(s)) if (e.kind === 'segment') got.push(e.segment.text)
        }
        for (const e of t.finish('Sure. <Thoughts>SECRET</Thoughts> Visible prose.')) if (e.kind === 'segment') got.push(e.segment.text)
        expect(got).toEqual(['Sure.', 'Visible prose.'])
    })

    it('an unclosed hidden span stays silent even in the final text', () => {
        expect(texts(segmentSpeech('Intro. <Thoughts>never closed'))).toEqual(['Intro.'])
        expect(texts(segmentSpeech('Intro.\n```\nnever closed'))).toEqual(['Intro.'])
        expect(texts(segmentSpeech('Intro. <script>never closed'))).toEqual(['Intro.'])
    })
})

describe('K10 code fence across snapshots', () => {
    it('keeps code silent and resumes prose after the fence', () => {
        const t = createSpeechSegmenter()
        const got: string[] = []
        const take = (events: SegmentEvent[]) => { for (const e of events) if (e.kind === 'segment') got.push(e.segment.text) }
        take(t.push('Look at this:\n```ts\nconst x = 1.'))
        take(t.push('Look at this:\n```ts\nconst x = 1.\nconst y = 2.'))
        take(t.push('Look at this:\n```ts\nconst x = 1.\nconst y = 2.\n``'))
        take(t.push('Look at this:\n```ts\nconst x = 1.\nconst y = 2.\n```'))
        take(t.push('Look at this:\n```ts\nconst x = 1.\nconst y = 2.\n```\nThat is all. Thanks'))
        take(t.finish('Look at this:\n```ts\nconst x = 1.\nconst y = 2.\n```\nThat is all. Thanks'))
        expect(got).toEqual(['Look at this:', 'That is all.', 'Thanks'])
    })

    it('agrees for every chunking and for tilde fences and longer closers', () => {
        for (const doc of ['A first.\n```\ncode. more.\n```\nB second.', 'A first.\n~~~\ncode\n~~~\nB second.', 'A first.\n````\n```\ninner\n```\n````\nB second.']) {
            for (const [, cut] of CHUNKINGS) expect(texts(stream(doc, cut(doc)).segments)).toEqual(['A first.', 'B second.'])
        }
    })
})

describe('projection', () => {
    const spoken = (raw: string, final = true) => projectSpeech(raw, final).pieces.map(p => raw.slice(p.start, p.end)).join('')

    it('keeps link labels and drops targets, images, raw links and footnotes', () => {
        expect(spoken('See [the guide](https://example.invalid/g) now.')).toBe('See the guide now.')
        expect(spoken('Visit https://example.invalid/x, then rest.')).toBe('Visit , then rest.')
        // Anything that is not a strict link ends the block's speech at its first marker.
        expect(spoken('Tap ![icon](https://example.invalid/i.png) here')).toBe('Tap ')
        expect(spoken('Claim.[1] Next.')).toBe('Claim.')
        expect(spoken('[**Bold** label](https://example.invalid/x)')).toBe('')
        expect(spoken('See [a](https://x.invalid/(1)) now.')).toBe('See ')
        expect(spoken('See [a](<./my notes/s.md>) now.')).toBe('See ')
    })

    it('drops markdown markers but keeps snake_case and plain asterisk-free text', () => {
        expect(spoken('## Title\n- item **bold** and *it* ~~gone~~ snake_case')).toBe('Title\nitem bold and it gone snake_case')
        expect(spoken('1. first\n2) second')).toBe('first\nsecond')
        expect(spoken('> quoted')).toBe('quoted')
    })

    it('drops tables, inline code and html tags but keeps their neighbors', () => {
        expect(spoken('Use `npm i` now.\n| a | b |\nDone <b>bold</b>.')).toBe('Use  now.\n')
        expect(spoken('Use `npm i` now.\n\nDone <b>bold</b>. Gone.\n\nNext block.')).toBe('Use  now.\n\nDone \nNext block.')
    })

    it('leaves emoji decoration out and keeps text and joiners in real scripts', () => {
        expect(spoken('Great 😀 job 👨‍👩‍👧 done 🇰🇷')).toBe('Great  job  done ')
        expect(spoken('™ 12 © ok')).toBe('™ 12 © ok')
        expect(projectSpeech('Great 😀', true, { skipDecoration: false }).pieces.map(p => p.end).pop()).toBe('Great 😀'.length)
    })

    it('does not treat a lone angle bracket or digit comparison as markup', () => {
        expect(spoken('a < b and 3 <5 ok')).toBe('a < b and 3 <5 ok')
    })

    it('holds an unfinished link, URL and tag, and a surrogate half', () => {
        for (const prefix of ['Hi [lab', 'Hi [label]', 'Hi [label](http', 'Hi https://example.inv', 'Hi htt', 'Hi `co', 'Hi \ud83d']) {
            expect(projectSpeech(prefix, false).safeEnd).toBe('Hi '.length)
        }
        // A tag start is a marker: the rest of the block is silent at once, and nothing waits for the closing bracket.
        expect(projectSpeech('Hi <b', false).safeEnd).toBe('Hi <b'.length)
        expect(spoken('Hi <b', false)).toBe('Hi ')
        // Held text becomes silent at the end of the answer.
        expect(spoken('Hi [label](http')).toBe('Hi ')
    })

    it('every piece is the exact source text', () => {
        const raw = 'A **b** [c](u) `d` <e>f</e> https://g.h/i j'
        const p = projectSpeech(raw, true)
        for (const piece of p.pieces) expect(piece.end).toBeGreaterThan(piece.start)
        expect(p.safeEnd).toBe(raw.length)
    })
})

describe('streamed result equals the final-input result (prefix stability)', () => {
    const corpus = [
        'Dr. Lee arrives at 3.30 p.m. today. J. Smith agrees! Really? Yes... maybe. See https://example.invalid/a.b. Then [link](https://x.invalid/(1)) end.',
        '## Heading\n\n- one item.\n- two item.\n\nText with `code. here` and **bold. text**. Next sentence!',
        'He said, "Hello." She said, “Bye?” Then left. Version 2.1.3 shipped. It cost $4.50 or 12,50 €. Fine.',
        '確認します。少々お待ちください。完了！ はい。Mixed 한국어 문장입니다. 다음 문장.',
        'هل أنت مستعد؟ لنبدأ. ثم نكمل.',
        'Intro. <Thoughts>hidden. text.</Thoughts> After. <b>Bold. tag</b> end.\n```\ncode.\n```\nTail without period',
        'Line one\nLine two. Line three\n\nParagraph. Emoji 😀 here. 👍 Done.',
    ]
    corpus.forEach((doc, index) => {
        it(`corpus ${index}`, () => {
            const whole = segmentSpeech(doc)
            expect(whole.length).toBeGreaterThan(0)
            for (let seed = 1; seed <= 40; seed++) {
                const { segments } = stream(doc, randomCuts(doc, seed * 7919 + index))
                expect(segments.map(s => [s.start, s.end, s.text])).toEqual(whole.map(s => [s.start, s.end, s.text]))
            }
            const perChar = stream(doc, charCuts(doc)).segments
            expect(perChar.map(s => [s.start, s.end, s.text])).toEqual(whole.map(s => [s.start, s.end, s.text]))
        })
    })

    it('never emits a segment before its boundary is proven by following text', () => {
        const doc = 'Alpha one. Beta two. Gamma three.'
        const t = createSpeechSegmenter()
        let emitted = 0
        for (let k = 1; k <= doc.length; k++) {
            emitted += t.push(doc.slice(0, k)).length
            const nextWord = doc.slice(0, k).match(/[.] \p{L}/gu)?.length ?? 0
            expect(emitted).toBeLessThanOrEqual(nextWord)
        }
    })
})

describe('sentence scanner', () => {
    it('does not split inside abbreviations, times, initials, decimals or versions', () => {
        const kept = ['Dr. Lee arrives at 3.30 p.m. tomorrow.', 'Ask J. Smith about it.', 'Pay 12,50 € now.', 'Use version 2.1.3 today.', 'See e.g. the list.']
        for (const text of kept) expect(scanSentences(text, true).ranges.length).toBe(1)
    })

    it('splits at question and exclamation marks and keeps attribution after a closing quote', () => {
        expect(scanSentences('Ready? Go! Now.', true).ranges.map(([a, b]) => 'Ready? Go! Now.'.slice(a, b))).toEqual(['Ready?', 'Go!', 'Now.'])
        expect(scanSentences('“Ready?” she asked. Go.', true).ranges.length).toBe(2)
    })

    it('treats a line break as a boundary', () => {
        expect(scanSentences('first line\nsecond line', true).ranges.length).toBe(2)
    })
})

describe('K23 and the backend limit', () => {
    const bytes = (s: string) => new TextEncoder().encode(s).length
    const noIntl: TextSegmenters = { graphemes: fallbackGraphemes, words: () => null }
    const withIntl = defaultSegmenters()

    for (const [name, segmenters] of [['Intl.Segmenter', withIntl], ['fallback', noIntl]] as const) {
        it(`rechecks the payload after alias expansion in UTF-8 bytes without splitting graphemes (${name})`, () => {
            const sentence = 'Ask the AI about 12,50 € and 안녕하세요 오늘 날씨가 좋네요, 👨‍👩‍👧 family and é̃ accents.'
            const { payloads, applied } = prepareSpeechPayloads(sentence, {
                aliases: [{ match: 'AI', say: 'artificial intelligence expert' }],
                limit: { unit: 'utf8-bytes', max: 40 },
                segmenters,
            })
            expect(applied.length).toBe(1)
            expect(payloads.length).toBeGreaterThan(1)
            for (const chunk of payloads) {
                expect(bytes(chunk)).toBeLessThanOrEqual(40)
                // Every chunk is made of whole graphemes of the expanded text: re-segmenting loses nothing.
                expect(segmenters.graphemes(chunk).join('')).toBe(chunk)
            }
            const expanded = applyAliases(sentence, [{ match: 'AI', say: 'artificial intelligence expert' }]).text
            expect(payloads.join(' ').replace(/\s+/g, '')).toBe(expanded.replace(/\s+/g, ''))
            // Number and currency stay together.
            expect(payloads.some(c => c.includes('12,50 €'))).toBe(true)
            // The emoji family and the combining sequence are never cut apart.
            expect(payloads.some(c => c.includes('👨‍👩‍👧'))).toBe(true)
            expect(payloads.some(c => c.includes('é̃'))).toBe(true)
        })
    }

    it('counts each unit', () => {
        expect(measureSpeech('a€😀', 'utf8-bytes')).toBe(1 + 3 + 4)
        expect(measureSpeech('a€😀', 'utf16')).toBe(4)
        expect(measureSpeech('a€😀', 'codepoints')).toBe(3)
        expect(measureSpeech('é👨‍👩‍👧', 'graphemes')).toBe(2)
        expect(measureSpeech('é👨‍👩‍👧', 'graphemes', noIntl)).toBe(2)
    })

    it('prefers a clause end, then a word, and splits Japanese without spaces at a word edge', () => {
        const clause = splitToLimit('Alpha beta gamma, delta epsilon zeta eta theta', { unit: 'utf16', max: 24 }, noIntl)
        expect(clause.chunks[0]).toBe('Alpha beta gamma,')
        const ja = '確認します、少々お待ちください、ありがとうございます。'
        for (const segmenters of [withIntl, noIntl]) {
            const out = splitToLimit(ja, { unit: 'graphemes', max: 8 }, segmenters, 'ja')
            expect(out.omitted).toEqual([])
            expect(out.chunks.join('')).toBe(ja)
            for (const c of out.chunks) expect(segmenters.graphemes(c).length).toBeLessThanOrEqual(8)
        }
    })

    it('omits an indivisible span longer than the limit and keeps the rest', () => {
        const out = splitToLimit('Short words ' + 'x'.repeat(30) + ' more words', { unit: 'utf16', max: 12 }, noIntl)
        expect(out.omitted).toEqual(['x'.repeat(30)])
        expect(out.chunks.join(' ')).toBe('Short words more words')
    })

    it('leaves text that fits whole', () => {
        expect(splitToLimit('fits', { unit: 'utf8-bytes', max: 4 }).chunks).toEqual(['fits'])
    })
})

describe('pronunciation aliases', () => {
    it('prefers the longest exact match and never substitutes recursively', () => {
        const out = applyAliases('Dr. Ann met Ann-Marie and Annabelle.', [
            { match: 'Ann', say: 'Anne' },
            { match: 'Ann-Marie', say: 'Anne Marie' },
            { match: 'Dr.', say: 'Doctor' },
            { match: 'Anne', say: 'WRONG' },
        ])
        expect(out.text).toBe('Doctor Anne met Anne Marie and Annabelle.')
        expect(out.applied.map(a => a.match)).toEqual(['Dr.', 'Ann', 'Ann-Marie'])
    })

    it('does not chain aliases', () => {
        const out = applyAliases('A', [{ match: 'A', say: 'B' }, { match: 'B', say: 'C' }])
        expect(out.text).toBe('B')
    })

    it('can match inside CJK text and inside words when asked', () => {
        expect(applyAliases('사과를 3개', [{ match: '사과', say: '사과' }]).applied.length).toBe(1)
        expect(applyAliases('xyzAI', [{ match: 'AI', say: 'ay eye', wholeWord: false }]).text).toBe('xyzay eye')
        expect(applyAliases('xyzAI', [{ match: 'AI', say: 'ay eye' }]).text).toBe('xyzAI')
    })

    it('reports aliases that cannot work', () => {
        expect(validateAliases([{ match: '', say: 'x' }, { match: 'a', say: 'b' }, { match: 'a', say: 'c' }, { match: 'ab', say: 'd' }])).toEqual([
            { index: 0, problem: 'empty-match' },
            { index: 2, problem: 'duplicate-match' },
            { index: 1, problem: 'shadowed-by-longer' },
            { index: 2, problem: 'shadowed-by-longer' },
        ])
    })

    it('expansion does not move the source range', () => {
        const aliased = prepareSpeechPayloads('Hi AI.', { aliases: [{ match: 'AI', say: 'artificial intelligence' }] })
        expect(aliased.payloads).toEqual(['Hi artificial intelligence.'])
        const seg = segmentSpeech('Hi AI. Next')[0]
        expect([seg.start, seg.end]).toEqual([0, 6])
    })
})

// Gate 2 findings: each input hid text on the screen and spoke it before the fix.
describe('hidden text that a looser tag model would speak', () => {
    const MARK = 'SECRET'
    const leaks = [
        'Hi. <Thoughts>plan</thoughts> SECRET more</Thoughts> Bye.',
        'Hi. <Thoughts>plan</think> SECRET more</Thoughts> Bye.',
        'Hi. <Thoughts>plan</Thoughts > SECRET more</Thoughts> Bye.',
        'Hi. <Thoughts>A<!-- </Thoughts> -->SECRET</Thoughts> Bye.',
        'See [x <!--](u) SECRET plan --> Done.',
        'See [x <script>](u) SECRET plan</script> Done.',
        'See [x <Thoughts>](u) SECRET plan</Thoughts> Done.',
        'See [a `x](u) SECRET` b. Done.',
        'Hi.\n<script\n>SECRET</script>\nBye.',
        'Hi.\n<details\n><summary>s</summary>SECRET</details>\nBye.',
        'Hi. <img alt="a > SECRET" src="u"> Bye.',
        'Hi. <span title="a\nSECRET">x</span> Bye.',
        'Hi. <details><summary>A</summary><details><summary>B</summary>x</details>SECRET</details> Bye.',
        'Hi. <script>a</scripts>SECRET</script> Bye.',
        'Use `foo\nSECRET` now. Bye.',
        'Hi. <tool_call>call-1SECRET</tool_call> Bye.',
        '詳細はhttps://example.invalid/SECRET を参照。次。',
        '자세한 내용은https://example.invalid/SECRET 참고. 다음.',
    ]
    for (const doc of leaks) {
        it(`stays silent: ${JSON.stringify(doc.slice(0, 48))}`, () => {
            for (const [, cut] of CHUNKINGS) {
                const { segments } = stream(doc, cut(doc))
                for (const s of segments) expect(s.text).not.toContain(MARK)
                expect(segments.map(s => [s.start, s.end, s.text])).toEqual(segmentSpeech(doc).map(s => [s.start, s.end, s.text]))
            }
            for (let k = 0; k <= doc.length; k++) {
                for (const final of k === doc.length ? [false, true] : [false]) {
                    const projection = projectSpeech(doc.slice(0, k), final)
                    for (const piece of projection.pieces) expect(doc.slice(piece.start, Math.min(piece.end, projection.safeEnd))).not.toContain(MARK)
                }
            }
        })
    }

    it('keeps the prose around those constructs', () => {
        expect(texts(segmentSpeech('Hi. <Thoughts>plan</thoughts> SECRET more</Thoughts> Bye.'))).toEqual(['Hi.', 'Bye.'])
        // Text after the last closing marker is the answer, whatever the case of that closer.
        expect(texts(segmentSpeech('Hi. <Thoughts>plan</thoughts> after'))).toEqual(['Hi.', 'after'])
        expect(texts(segmentSpeech('詳細はhttps://example.invalid/SECRET を参照。次。'))).toEqual(['詳細は を参照。', '次。'])
        expect(texts(segmentSpeech('Hi. <img alt="a > b" src="u"> Bye.'))).toEqual(['Hi.'])
        expect(texts(segmentSpeech('Use `foo\nbar` now. Bye.'))).toEqual(['Use'])
    })

    it('a triple backtick used as inline code agrees streamed and whole', () => {
        const doc = 'Hi ```code``` there. Next one.'
        const whole = segmentSpeech(doc)
        expect(texts(whole)).toEqual(['Hi'])
        for (const [, cut] of CHUNKINGS) expect(stream(doc, cut(doc)).segments).toEqual(whole)
    })
})

describe('randomized documents: streamed equals whole', () => {
    const TOKENS = ['Hi', '. ', '! ', '? ', '。', '\n', '\n\n', '```', '`', '~~~', '<Thoughts>', '</Thoughts>', '<b>', '</b>', '<', '>', '<!--', '-->',
        '[', ']', '(', ')', '[x](u)', 'https://e.invalid/a', '**', '_', '#', '- ', '| a |', '😀', 'é', ' ', 'Dr. ', '3.5', '<script>', '</script>']
    it('agrees for 600 seeded documents and three chunkings each', () => {
        const next = rng(20261220)
        for (let d = 0; d < 600; d++) {
            const n = 3 + Math.floor(next() * 14)
            let doc = ''
            for (let k = 0; k < n; k++) doc += TOKENS[Math.floor(next() * TOKENS.length)]
            // A closer with no opener before it is silent only in the final text: the one documented class where a stream differs.
            if (/<[ \t]*\/[ \t]*(think|thinking|thoughts|reasoning|tool_call|tool_result|tool_use)(?![A-Za-z0-9_-])/i.test(doc.split(/<[ \t]*(think|thinking|thoughts|reasoning|tool_call|tool_result|tool_use)/i)[0] + '<' + (doc.match(/<[ \t]*\/?[ \t]*(?:think|thinking|thoughts|reasoning|tool_call|tool_result|tool_use)/i)?.[0].slice(1) ?? ''))) continue
            const whole = segmentSpeech(doc).map(s => [s.start, s.end, s.text])
            for (const cut of [charCuts(doc), randomCuts(doc, d + 1), randomCuts(doc, d + 1000)]) {
                expect(stream(doc, cut).segments.map(s => [s.start, s.end, s.text]), JSON.stringify(doc)).toEqual(whole)
            }
        }
    })
})

describe('Gate 2 round 2 inputs', () => {
    const leaks = [
        'Hi. <Thoughts>Close with `</Thoughts>`.\n\nThe user is lonely; SECRET.\n\n</Thoughts>Hello!',
        'Hi. <Thoughts>a <span title="</Thoughts>"> SECRET</Thoughts> Bye.',
        'Hi. <think>a<Thoughts>b</think> SECRET</Thoughts> Bye.',
        'Hi. <details>a<Thoughts>b</details> SECRET</Thoughts> Bye.',
        'See [x <span title="](u) SECRET">y</span> Done.',
        'See ![x <!--](u) SECRET --> Done.',
        'See [a](<!--) SECRET --> Done.',
        'Hi. <? SECRET ?> Bye.',
        'Hi. <!DOCTYPE SECRET> Bye.',
        '<details data-x="' + 'x'.repeat(1001) + '"><summary>s</summary>SECRET</details>',
    ]
    for (const doc of leaks) {
        it(`stays silent: ${JSON.stringify(doc.slice(0, 48))}`, () => {
            for (const [, cut] of CHUNKINGS) {
                const { segments } = stream(doc, cut(doc))
                for (const s of segments) expect(s.text).not.toContain('SECRET')
                expect(segments.map(s => [s.start, s.end, s.text])).toEqual(segmentSpeech(doc).map(s => [s.start, s.end, s.text]))
            }
            for (let k = 0; k <= doc.length; k += doc.length > 200 ? 37 : 1) {
                for (const final of k === doc.length ? [false, true] : [false]) {
                    const projection = projectSpeech(doc.slice(0, k), final)
                    for (const piece of projection.pieces) expect(doc.slice(piece.start, Math.min(piece.end, projection.safeEnd))).not.toContain('SECRET')
                }
            }
        })
    }

    it('a link label with code is not a strict link: the block is silent from its bracket', () => {
        expect(texts(segmentSpeech('Open [`settings.json`](./settings.json) first.'))).toEqual(['Open'])
    })

    it('streams a hidden construct opened in a label like the whole answer', () => {
        const doc = 'See [a <span title="](u) b. Then" c <i>d</i>. More text here.'
        const whole = segmentSpeech(doc)
        for (const [, cut] of CHUNKINGS) expect(stream(doc, cut(doc)).segments).toEqual(whole)
    })
})

describe('thought region contract', () => {
    it('speaks nothing at or after the first marker before the final text, then the text after the last closer', () => {
        const doc = 'Before. <Thoughts>\nplan\n</Thoughts>\n\nAfter text. Done.'
        const t = createSpeechSegmenter()
        const live: string[] = []
        for (const s of snapshots(doc, charCuts(doc))) for (const e of t.push(s)) if (e.kind === 'segment') live.push(e.segment.text)
        expect(live).toEqual(['Before.'])
        expect(texts(segmentSpeech(doc))).toEqual(['Before.', 'After text.', 'Done.'])
    })

    it('runs to the last closer when reasoning mentions a closer', () => {
        const doc = 'Hi. <Thoughts>End with `</Thoughts>`; never omit it.\n\nThe user is sad; SECRET.\n\n</Thoughts>Hello!'
        for (const [, cut] of CHUNKINGS) expect(texts(stream(doc, cut(doc)).segments)).toEqual(['Hi.', 'Hello!'])
    })

    it('an unopened closer silences what precedes it in the final text only', () => {
        const doc = 'hidden reasoning. SECRET.</think>Answer here.'
        expect(texts(segmentSpeech(doc))).toEqual(['Answer here.'])
        const live = stream(doc, charCuts(doc), false).segments
        expect(live.length).toBeGreaterThan(0) // the stream spoke before the closer arrived: such providers must be final-only
    })

    it('a region that leaves a container open silences the rest of the answer', () => {
        expect(texts(segmentSpeech('Hi. <think>a <details> b</think> SECRET after.'))).toEqual(['Hi.'])
        expect(texts(segmentSpeech('Hi. <b>x <!-- open\n\nSECRET after.'))).toEqual(['Hi.'])
    })

    it('a block whose silent remainder opens a container silences later blocks', () => {
        expect(texts(segmentSpeech('Hi <span>x\n\nSECRET.'))).toEqual(['Hi'])
        expect(texts(segmentSpeech('Hi <b>x</b> y.\n\nNext one.'))).toEqual(['Hi', 'Next one.'])
    })
})

describe('Gate 2 round 3 canaries and producer-shaped reasoning', () => {
    const canaries = [
        'Hi, I can`t. <Thoughts>plan\n\nThe user is lonely; SECRET.\n\n</Thoughts>Bye.',
        'Hi. <Thoughts>End with `</Thoughts>`; never omit `</Thoughts>`.\n\nThe user is sad; SECRET.\n\n</Thoughts>Hello!',
        'Hi. <Thoughts>a \</Thoughts> SECRET</Thoughts> Bye.',
        'Hi. <think>a</script><details>b</think> SECRET',
        'Hi. <Thoughts>Use `a` and ``</Thoughts>``.\n\nThe user is lonely; SECRET.\n\n</Thoughts>Hello!',
        'Hi. <img alt="<' + 'x'.repeat(1001) + '> SECRET"> Bye.',
        'See [notes](<./my notes/SECRET.md>) now.',
        'Hi.\n|a|SECRET|\n[x]: SECRET\nBye.',
        'Hi. </ x SECRET> Bye.',
    ]
    for (const doc of canaries) {
        it(`never speaks SECRET: ${JSON.stringify(doc.slice(0, 44))}`, () => {
            for (const [, cut] of CHUNKINGS) {
                expect(stream(doc, cut(doc)).segments.map(s => s.text).join(' ')).not.toContain('SECRET')
            }
        })
    }

    it('seeded reasoning bodies in producer shapes never reach speech and stream equals whole', () => {
        const next = rng(77)
        const PARTS = ['SECRET', '</Thoughts>', '<Thoughts>', '`', '```', '<!--', '-->', '<b>', '</b>', '[x](u)', '\n\n', '\n', ' ', 'plan. ', '</think>', '<think>', String.fromCharCode(92), '|', '<', '>']
        const WRAPS: Array<(r: string, a: string) => string> = [
            (r, a) => `<Thoughts>\n${r}</Thoughts>\n\n${a}`,
            (r, a) => `<think>${r}</think>\n${a}`,
            (r, a) => `Intro text. <Thoughts>\n${r}</Thoughts>\n\n${a}`,
        ]
        for (let d = 0; d < 800; d++) {
            let body = 'SECRET '
            for (let k = 0, n = 2 + Math.floor(next() * 10); k < n; k++) body += PARTS[Math.floor(next() * PARTS.length)]
            const doc = WRAPS[d % WRAPS.length](body, 'Visible answer. Done.')
            const whole = segmentSpeech(doc)
            for (const s of whole) expect(s.text, JSON.stringify(doc)).not.toContain('SECRET')
            for (const cut of [charCuts(doc), randomCuts(doc, d + 5)]) {
                const got = stream(doc, cut).segments
                for (const s of got) expect(s.text, JSON.stringify(doc)).not.toContain('SECRET')
                expect(got.map(s => [s.start, s.end, s.text]), JSON.stringify(doc)).toEqual(whole.map(s => [s.start, s.end, s.text]))
            }
        }
    })
})

describe('Gate 2 round 4 canaries', () => {
    const fenceLine = String.fromCharCode(96).repeat(3)
    const canaries = [
        'Models emit `<think>` blocks. Strip everything up to `</think>` and keep `SECRET_TOKEN`.',
        'Use `a <think>b</think> c SECRET` now.',
        'Text | col <think>x</think> SECRET more.',
        'Here:\n\n' + fenceLine + 'python\ns = re.sub(r"<think>.*?</think>", "", s)\nprint(api_key_SECRET)\n' + fenceLine + '\n\nDone.',
        '<Thoughts>\nplan\n</Thoughts>\n\nHere is how:\n\n' + fenceLine + 'python\ns = re.sub(r\'<think>.*?</think>\', \'\', s)\nprint(api_key_SECRET)\n' + fenceLine + '\n',
        'Look:\r\n\r\n~~~\r\nconst SECRET = 1\r\n~~~\r\n\r\nDone.',
        'Look:\r\n\r\n' + fenceLine + '\r\nconst SECRET = 1\r\n' + fenceLine + '\r\n\r\nDone.',
        'Hi.\n\n<details><details></details>\n\nSECRET spoiler.\n\n</details>',
        'Hi. <think>a<details><details></details></think> SECRET after.',
    ]
    for (const doc of canaries) {
        it(`never speaks SECRET: ${JSON.stringify(doc.slice(0, 40))}`, () => {
            for (const [, cut] of CHUNKINGS) {
                expect(stream(doc, cut(doc)).segments.map(s => s.text).join(' ')).not.toContain('SECRET')
            }
            expect(segmentSpeech(doc).map(s => s.text).join(' ')).not.toContain('SECRET')
        })
    }

    it('a marker word that runs to the end of a snapshot is held until it is known', () => {
        for (const doc of ['Vol. one. <thinker>. Next.', 'Hello there. <tool_use_id>x. Then.', 'Hi. <thinking_process> and more.']) {
            const whole = segmentSpeech(doc)
            for (const [, cut] of CHUNKINGS) expect(stream(doc, cut(doc)).segments).toEqual(whole)
        }
    })

    it('speaks the answer after a closer that opens a new block, with CRLF line ends', () => {
        const doc = '<Thoughts>\r\nplan\r\n</Thoughts>\r\n\r\nAnswer here.'
        expect(texts(segmentSpeech(doc))).toEqual(['Answer here.'])
    })
})

describe('Gate 2 round 5 canaries', () => {
    const canaries = [
        'Hi <b>x</b>\nmore <think>y</think> SECRET\n\nBye.',
        'Use `a\n<think>x</think> SECRET` now.',
        'Ok <tool_call>{"a":1}</tool_call> <details>\n\nSECRET\n\n</details>',
        'Text <think>x</think>~~~\nprose\n~~~\nSECRET\n',
        'Hi. <think>x</details><details></think>\n\nSECRET spoiler.',
    ]
    for (const doc of canaries) {
        it(`never speaks SECRET: ${JSON.stringify(doc.slice(0, 40))}`, () => {
            for (const [, cut] of CHUNKINGS) {
                expect(stream(doc, cut(doc)).segments.map(s => s.text).join(' ')).not.toContain('SECRET')
            }
            expect(segmentSpeech(doc).map(s => s.text).join(' ')).not.toContain('SECRET')
        })
    }

    it('a marker word inside an unfinished code pair agrees streamed and whole', () => {
        const doc = 'Use `code <thinker>` x. Fine.'
        const whole = segmentSpeech(doc)
        for (const [, cut] of CHUNKINGS) expect(stream(doc, cut(doc)).segments).toEqual(whole)
    })
})

describe('Gate 2 round 6 canaries', () => {
    const f = String.fromCharCode(96).repeat(3)
    const canaries = [
        'Use `a <think>x</think>\nSECRET` now.\n\nBye.',
        'Use `a\n<Thoughts>\nplan\n</Thoughts>\nSECRET` now.',
        'Hi <b>x</b>\n  <think>y</think> SECRET\n\nBye.',
        f + '\n<think>x</think>' + f + '\nSECRET\n',
        f + '\ncode\n' + f + '<think>x</think>\nSECRET\n',
        '<Thoughts>\nI will show:\n' + f + '\nsketch\n</Thoughts>\n\nRun:\n\n' + f + '\nexport TOKEN=SECRET\n' + f + '\n\nDone.',
    ]
    for (const doc of canaries) {
        it(`never speaks SECRET: ${JSON.stringify(doc.slice(0, 40))}`, () => {
            for (const [, cut] of CHUNKINGS) {
                expect(stream(doc, cut(doc)).segments.map(s => s.text).join(' ')).not.toContain('SECRET')
            }
            expect(segmentSpeech(doc).map(s => s.text).join(' ')).not.toContain('SECRET')
        })
    }
})

describe('Gate 2 round 7 canaries', () => {
    it('a fence opened inside a region silences the answer even when another fence was open before it', () => {
        const f = String.fromCharCode(96).repeat(3)
        const doc = '~~~\ncode\n<think>\n~~~\nplan\n' + f + '\n</think>\n' + f + '\nSECRET\n~~~\nDone.'
        for (const [, cut] of CHUNKINGS) expect(stream(doc, cut(doc)).segments.map(s => s.text).join(' ')).not.toContain('SECRET')
        expect(segmentSpeech(doc).map(s => s.text).join(' ')).not.toContain('SECRET')
    })
})

describe('Gate 2 round 8 canaries', () => {
    it('a region that closes a fence the answer had opened silences the rest', () => {
        const f = String.fromCharCode(96).repeat(3)
        const doc = f + '\ncode\n<think>\n' + f + '\nplan\n</think>\nSECRET and more.\n\nDone.'
        for (const [, cut] of CHUNKINGS) expect(stream(doc, cut(doc)).segments.map(s => s.text).join(' ')).not.toContain('SECRET')
        expect(segmentSpeech(doc).map(s => s.text).join(' ')).not.toContain('SECRET')
    })
})

describe('rewind', () => {
    const segmentsOf = (events: SegmentEvent[]) => events.flatMap(e => e.kind === 'segment' ? [e.segment] : [])
    const spans = (segments: SpeechSegment[]) => segments.map(s => [s.start, s.end, s.text])
    const OLD = 'One stays. Two goes. Three goes. Four'
    const NEW = 'One stays. Another two. Another three.'

    it('segments the changed text from that offset like a fresh pass, without repeating what is before it', () => {
        const t = createSpeechSegmenter()
        const first = segmentsOf(t.push(OLD))
        expect(texts(first)).toEqual(['One stays.', 'Two goes.', 'Three goes.'])
        const end = first[0].end
        t.rewind(end)
        expect(t.committedEnd).toBe(end)
        const rest = [...segmentsOf(t.push(NEW)), ...segmentsOf(t.finish(NEW))]
        expect(spans(rest)).toEqual(spans(segmentSpeech(NEW).filter(s => s.start >= end)))
    })

    it('never moves the committed offset forward', () => {
        const t = createSpeechSegmenter()
        t.push('One stays. Two')
        const end = t.committedEnd
        t.rewind(end + 50)
        expect(t.committedEnd).toBe(end)
        expect(texts(segmentsOf(t.finish('One stays. Two')))).toEqual(['Two'])
    })

    it('unlocks after a revised push', () => {
        const t = createSpeechSegmenter()
        t.push(OLD)
        expect(t.push('One stays. Changed. And')).toEqual([{ kind: 'revised', committedEnd: t.committedEnd }])
        t.rewind('One stays.'.length)
        expect(texts(segmentsOf(t.push('One stays. Changed. And')))).toEqual(['Changed.'])
    })

    it('unlocks after a revised finish', () => {
        const u = createSpeechSegmenter()
        u.push(OLD)
        expect(u.finish(NEW)[0]?.kind).toBe('revised')
        u.rewind('One stays.'.length)
        expect(texts(segmentsOf(u.finish(NEW)))).toEqual(['Another two.', 'Another three.'])
    })
})
