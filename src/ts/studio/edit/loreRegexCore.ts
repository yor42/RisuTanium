// The pure core of the lorebook find and replace: the same function runs inside the worker and in tests. Nothing here
// reads a store or the list; the caller picks the texts and decides what a result becomes.

export const LORE_REGEX_FIELDS = ['comment', 'key', 'secondkey', 'content'] as const
export type LoreRegexField = (typeof LORE_REGEX_FIELDS)[number]

export interface LoreRegexPattern {
    pattern: string
    /** Only g, i, m, s and u are accepted; `g` is always applied. */
    flags: string
    /** Read as `String.prototype.replace` reads it: `$1`, `$&` and `$<name>` expand. */
    replacement: string
}

export interface LoreRegexSpec extends LoreRegexPattern {
    fields: readonly LoreRegexField[]
    /** `all` entries, or the list indexes picked (a picked folder stands for the entries inside it). */
    scope: 'all' | readonly number[]
}

export interface LoreRegexInvalid {
    invalid: string
}

/** The `invalid` message of an empty pattern: it would match between every two characters. */
export const LORE_REGEX_EMPTY = 'empty'
/** The `invalid` message of a flag outside g, i, m, s, u. */
export const LORE_REGEX_BAD_FLAGS = 'flags'

const ALLOWED_FLAGS = 'gimsu'

export function normalizeLoreRegexFlags(flags: string): string | null {
    let out = 'g'
    for (const flag of flags) {
        if (!ALLOWED_FLAGS.includes(flag)) return null
        if (!out.includes(flag)) out += flag
    }
    return out
}

/** The expression, or why it is refused. Built before any work so a bad pattern never reaches a worker. */
export function compileLoreRegex(pattern: string, flags: string): { regex: RegExp } | LoreRegexInvalid {
    if (pattern === '') return { invalid: LORE_REGEX_EMPTY }
    const normalized = normalizeLoreRegexFlags(flags)
    if (normalized === null) return { invalid: LORE_REGEX_BAD_FLAGS }
    try {
        return { regex: new RegExp(pattern, normalized) }
    } catch (error) {
        return { invalid: error instanceof Error ? error.message : String(error) }
    }
}

export interface LoreRegexReplaced {
    results: string[]
    /** Matches over every text, counted before replacement. */
    matchCount: number
}

/** One result per text, in order. A text without a match comes back as the same string. */
export function replaceInTexts(texts: readonly string[], spec: LoreRegexPattern): LoreRegexReplaced | LoreRegexInvalid {
    const compiled = compileLoreRegex(spec.pattern, spec.flags)
    if ('invalid' in compiled) return compiled
    const { regex } = compiled
    const results: string[] = []
    let matchCount = 0
    for (const text of texts) {
        let found = 0
        for (const _match of text.matchAll(regex)) found++
        matchCount += found
        results.push(found === 0 ? text : text.replace(regex, spec.replacement))
    }
    return { results, matchCount }
}
