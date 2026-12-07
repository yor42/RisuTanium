import type { MacroEntry } from '../studio/longText/macroIndex'

/**
 * Renders the CBS function reference skills (all functions, and the everyday subset) from the app's CBS function table. The text is a pure function of the
 * entries: sorted by name, no dates, no counts that a reader must keep in step, so the checked-in skill file stays
 * byte-equal to what this makes from the live table (the test fails otherwise).
 */

const HEADER = `# CBS function reference

Every CBS function the app registers, from the app's own function table. Write a call as \`{{name::argument::argument}}\`; names ignore case, spaces, underscores and hyphens. An alias works exactly like the name. Entries that start with \`#\` or \`:\` are blocks and close with \`{{/name}}\` or \`{{/}}\`. See the cbs-basics skill for the syntax rules. The parser handles \`{{#func}}\`, \`{{call}}\` with \`{{arg::N}}\`, and \`{{#code}}\` itself; they are not listed here, see the cbs-basics skill.

`

function oneLine(text: string): string {
    return text.replace(/\s+/g, ' ').trim()
}

function code(text: string): string {
    const longestRun = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length))
    const fence = '`'.repeat(longestRun + 1)
    return `${fence}${text}${fence}`
}

function renderEntry(entry: MacroEntry): string {
    const parts = [`- ${code(`{{${entry.name}}}`)}`]
    if (entry.aliases.length > 0) {
        parts.push(` (also ${entry.aliases.map((alias) => code(alias)).join(', ')})`)
    }
    parts.push(`: ${oneLine(entry.summary)}`)
    if (entry.usage) {
        parts.push(` Usage: ${code(oneLine(entry.usage))}`)
    }
    if (entry.deprecated) {
        parts.push(` Deprecated: ${oneLine(entry.deprecated.message)}`)
    }
    return parts.join('')
}

const COMMON_HEADER = `# Common CBS functions

The everyday subset of the app's CBS function table. Write a call as \`{{name::argument::argument}}\`; names ignore case, spaces, underscores and hyphens, and an alias works like the name. Blocks such as #when and #each are in the cbs-basics skill. For any function not listed here, load the cbs-functions skill.

`

/**
 * The functions the common skill lists: the ones the CBS guidance and the other skills use in their examples. Each name
 * must be a public function of the live table; the test names any entry that is not.
 */
export const COMMON_CBS_FUNCTIONS: readonly string[] = [
    'char', 'user', 'lastmessage', 'lastmessageid', 'chatindex',
    'getvar', 'setvar', 'addvar', 'setdefaultvar', 'getglobalvar',
    '?', 'calc', 'equal', 'contains', 'random', 'roll',
    'replace', 'trim', 'length', 'date', 'unixtime',
    'button', 'asset', 'moduleenabled', 'trigger_id',
]

function renderListed(header: string, entries: readonly MacroEntry[]): string {
    const listed = entries
        .filter((entry) => !entry.internalOnly)
        .slice()
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    return `${header}${listed.map(renderEntry).join('\n')}\n`
}

export function renderCbsReference(entries: readonly MacroEntry[]): string {
    return renderListed(HEADER, entries)
}

export function renderCommonCbsReference(entries: readonly MacroEntry[]): string {
    return renderListed(COMMON_HEADER, entries.filter((entry) => COMMON_CBS_FUNCTIONS.includes(entry.name)))
}

/** The names of the common list that have no public entry in the table. */
export function missingCommonCbsFunctions(entries: readonly MacroEntry[]): string[] {
    const live = new Set(entries.filter((entry) => !entry.internalOnly).map((entry) => entry.name))
    return COMMON_CBS_FUNCTIONS.filter((name) => !live.has(name))
}
