// Tier B: literal rows. Each row claims only text as it is written in a template (or in a string a host callback returns),
// so a hit is routed to the fork before the engine renders anything. The rows are data: an id, a reason and a matcher.
// The options row is the one that reads the parse options instead of text; `optionsRowHit` applies it.
import type { RisuChatParserArg } from '../parser.svelte'

export type TierBRow = {
    id: string
    reason: string
    test(text: string): boolean
}

// Names a whole-table differential found different between the engines. Entries are normalised the way the fork
// matcher normalises a name (lower case, with whitespace, `_` and `-` removed). Each entry is a whole-table
// differential failure found by T33: `getglobalvar` with no argument is kept by the fork and null in the engine.
export const DENIED_NAMES: readonly string[] = ['getglobalvar']

const NAME_CHARS = /[\p{L}\p{N}\s_-]*/uy

// Calls `visit` with the index just after each opener, scanning left to right as the fork does: `{{` and `{#` both
// open, the opener takes two characters, and the scan then continues inside the body so nested openers are visited.
// A visit that returns true stops the scan.
export function someOpener(text: string, visit: (bodyStart: number) => boolean): boolean {
    const last = text.length - 1
    for (let i = 0; i < last; i++) {
        if (text.charCodeAt(i) === 123) {
            const next = text.charCodeAt(i + 1)
            if (next === 123 || next === 35) {
                i++
                if (visit(i + 1)) {
                    return true
                }
            }
        }
    }
    return false
}

// The name at the start of a body: it ends at the first character that is not a letter, a digit, whitespace, `_` or
// `-`, or at the end of the text. Normalised as the fork matcher normalises it.
export function normalizedNameAt(text: string, bodyStart: number): string {
    NAME_CHARS.lastIndex = bodyStart
    const match = NAME_CHARS.exec(text)
    return (match ? match[0] : '').toLocaleLowerCase().replace(/[\s_-]/g, '')
}

const DATE_NAMES: ReadonlySet<string> = new Set(['date', 'time', 'datetimeformat'])
const OPENER_CHAIN = /\{[{#](?:\{[{#]|<(?:user|char|bot)>)/i

export const TIER_B_ROWS: readonly TierBRow[] = [
    {
        id: 'comment',
        reason: 'a written comment macro is dropped by the fork and kept by the engine',
        test: (text) => text.includes('{{//') || text.includes('{#//'),
    },
    {
        id: 'opener-chain',
        reason: 'an opener directly followed by another opener or a role tag is resolved differently on glued braces',
        test: (text) => OPENER_CHAIN.test(text),
    },
    {
        id: 'call',
        reason: 'user function definitions and calls carry state through the reused options object',
        test: (text) => someOpener(text, (start) => normalizedNameAt(text, start) === 'call'
            || text.slice(start, start + 5).toLowerCase() === '#func'),
    },
    {
        id: 'denied-name',
        reason: 'a name whose whole-table differential differs between the engines',
        test: (text) => DENIED_NAMES.length > 0 && someOpener(text, (start) => DENIED_NAMES.includes(normalizedNameAt(text, start))),
    },
    {
        id: 'date',
        reason: 'a date macro with a non-finite or out-of-range timestamp is consumed by the engine and kept by the fork',
        test: (text) => someOpener(text, (start) => DATE_NAMES.has(normalizedNameAt(text, start))),
    },
]

export const OPTIONS_ROW_ID = 'options'

export const TIER_B_ROW_IDS: readonly string[] = [...TIER_B_ROWS.map((row) => row.id), OPTIONS_ROW_ID]

// The id of the first row that claims `text`, or null.
export function tierBHit(text: string): string | null {
    for (const row of TIER_B_ROWS) {
        if (row.test(text)) {
            return row.id
        }
    }
    return null
}

// The options row. It reads the copy the hook receives, after the dispatcher's own depth increment, so a first-level
// parse has a `callStack` of 1; only a deeper one, a set `db`, `var`, `functions` or `tokenizeAccurate` is refused.
export function optionsRowHit(copy: RisuChatParserArg): boolean {
    return copy.db !== undefined
        || copy.var !== undefined
        || copy.functions !== undefined
        || !!copy.tokenizeAccurate
        || (copy.callStack ?? 1) > 1
}
