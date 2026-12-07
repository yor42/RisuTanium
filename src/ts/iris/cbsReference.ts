import type { MacroEntry } from '../studio/longText/macroIndex'

/**
 * Renders the CBS function reference skill from the app's CBS function table. The text is a pure function of the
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

export function renderCbsReference(entries: readonly MacroEntry[]): string {
    const listed = entries
        .filter((entry) => !entry.internalOnly)
        .slice()
        .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    return `${HEADER}${listed.map(renderEntry).join('\n')}\n`
}
