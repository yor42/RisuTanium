// Pronunciation aliases: a user-visible list of "say this instead of that" rules applied to speech text only. The stored answer,
// the source offsets and the sentence ranges never see them. Pure and Node-safe.

export interface PronunciationAlias {
    /** The exact text to find (case-sensitive). */
    match: string
    /** What to say instead. It is never searched for further aliases. */
    say: string
    /** Match only at word edges for letter and digit edges of alphabetic scripts. Default true. */
    wholeWord?: boolean
}

export interface AliasApplication {
    /** Offsets in the text the aliases were applied to. */
    start: number
    end: number
    match: string
    say: string
}

export interface AliasIssue {
    index: number
    problem: 'empty-match' | 'duplicate-match' | 'shadowed-by-longer'
}

// Letters of scripts that separate words with spaces; CJK edges never need a word edge, since those scripts have none.
const SPACED_WORD_CHAR = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Devanagari}\p{Nd}_]/u

function isSpacedWordChar(ch: string | undefined): boolean {
    return ch !== undefined && ch !== '' && SPACED_WORD_CHAR.test(ch)
}

function lastChar(text: string): string {
    const cps = Array.from(text.slice(-2))
    return cps[cps.length - 1] ?? ''
}

function firstChar(text: string): string {
    return Array.from(text.slice(0, 2))[0] ?? ''
}

function prevChar(text: string, at: number): string | undefined {
    return at <= 0 ? undefined : lastChar(text.slice(Math.max(0, at - 2), at))
}

function nextChar(text: string, at: number): string | undefined {
    return at >= text.length ? undefined : firstChar(text.slice(at, at + 2))
}

/** Reports aliases that cannot work as written. The list is not changed; the first of two equal matches wins at run time. */
export function validateAliases(aliases: readonly PronunciationAlias[]): AliasIssue[] {
    const issues: AliasIssue[] = []
    const seen = new Set<string>()
    aliases.forEach((alias, index) => {
        if (alias.match === '') { issues.push({ index, problem: 'empty-match' }); return }
        if (seen.has(alias.match)) issues.push({ index, problem: 'duplicate-match' })
        seen.add(alias.match)
    })
    // A shorter alias that is only a part of a longer one still applies elsewhere; the report is informational.
    aliases.forEach((alias, index) => {
        if (alias.match !== '' && aliases.some((other, j) => j !== index && other.match.length > alias.match.length && other.match.includes(alias.match))) {
            issues.push({ index, problem: 'shadowed-by-longer' })
        }
    })
    return issues
}

/**
 * One left-to-right pass: at each position the longest alias whose match is exactly there wins (the earlier entry on equal
 * length), and its replacement is copied through without being searched again, so aliases never chain or recurse.
 */
export function applyAliases(text: string, aliases: readonly PronunciationAlias[]): { text: string, applied: AliasApplication[] } {
    const usable = aliases
        .filter(a => a.match !== '')
        .map((a, order) => ({ a, order }))
        .sort((x, y) => y.a.match.length - x.a.match.length || x.order - y.order)
        .map(x => x.a)
    if (usable.length === 0) return { text, applied: [] }
    let out = ''
    const applied: AliasApplication[] = []
    let i = 0
    while (i < text.length) {
        let hit: PronunciationAlias | null = null
        for (const alias of usable) {
            if (!text.startsWith(alias.match, i)) continue
            if (alias.wholeWord !== false) {
                const end = i + alias.match.length
                if (isSpacedWordChar(firstChar(alias.match)) && isSpacedWordChar(prevChar(text, i))) continue
                if (isSpacedWordChar(lastChar(alias.match)) && isSpacedWordChar(nextChar(text, end))) continue
            }
            hit = alias
            break
        }
        if (hit) {
            applied.push({ start: i, end: i + hit.match.length, match: hit.match, say: hit.say })
            out += hit.say
            i += hit.match.length
        } else {
            out += text[i]
            i++
        }
    }
    return { text: out, applied }
}
