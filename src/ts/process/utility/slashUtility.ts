import { language } from 'src/lang'
import { fillLang } from 'src/lang/fill'
import { BUILTIN_COMMANDS, cutFirstSlashArg, lookupCommand } from '../commandRegistry'
import { resolveRunSkill, type RunSkill, type RunSkillResolution } from './library/runSkills'

/**
 * The slash commands of the Utility composer. Everything here is pure: the screen decides what a line means with
 * `parseUtilityLine` and `matchSkill`, then acts. A line that is not one of the Utility commands is a message.
 */

/** How many candidates an ambiguous skill name lists. */
export const SKILL_AMBIGUOUS_MAX = 5

export type UtilityLine =
    | { kind: 'message' }
    | { kind: 'skill' | 'compact' | 'help', rawArg: string }

/**
 * What a draft says to do. Only a draft whose first word is a registered Utility command (slashed, case-sensitive)
 * is a command; any other `/x` stays a message, as it is sent today.
 */
export function parseUtilityLine(draft: string): UtilityLine {
    const text = draft.trimStart()
    if (!text.startsWith('/')) {
        return { kind: 'message' }
    }
    const space = text.search(/\s/)
    const name = text.slice(1, space === -1 ? text.length : space)
    const entry = lookupCommand(BUILTIN_COMMANDS, name, 'utility', true)
    if (entry === null) {
        return { kind: 'message' }
    }
    const rawArg = space === -1 ? '' : text.slice(space).trim()
    return { kind: entry.id === 'utility_help' ? 'help' : entry.id === 'skill' ? 'skill' : 'compact', rawArg }
}

/**
 * The skill name and the text that follows it, or null when no name was typed. A quoted name is cut by the shared
 * argument cut (quotes stripped, spaces kept); an unquoted one ends at the first whitespace, a line break included, since
 * the Utility draft may span lines.
 */
export function splitSkillArg(rawArg: string): { name: string, text: string } | null {
    const typed = rawArg.trimStart()
    let cut: { token: string, rest: string } | null = null
    if (typed.startsWith('"')) {
        cut = cutFirstSlashArg(typed)
    }
    else {
        const plain = /^(\S+)([\s\S]*)$/.exec(typed)
        cut = plain === null ? null : { token: plain[1], rest: plain[2] }
    }
    return cut === null || cut.token === '' ? null : { name: cut.token, text: cut.rest.trim() }
}

/**
 * Finds the enabled skill a typed name means: an exact name (or `bundled:`/`user:` qualified name) first, then the same
 * name ignoring case, then a unique prefix, then a unique substring of the label or the name. A tier with more than one
 * hit is ambiguous and lists at most `SKILL_AMBIGUOUS_MAX` labels; nothing is chosen for the user.
 */
export function matchSkill(candidates: readonly RunSkill[], name: string): RunSkillResolution {
    const exact = resolveRunSkill(candidates, name)
    if ('skill' in exact) {
        return exact
    }
    if (exact.error === 'ambiguous') {
        return { error: 'ambiguous', candidates: exact.candidates.slice(0, SKILL_AMBIGUOUS_MAX) }
    }
    const lowered = name.toLowerCase()
    const tiers: ((text: string) => boolean)[] = [
        (text) => text === lowered,
        (text) => text.startsWith(lowered),
        (text) => text.includes(lowered),
    ]
    for (const tier of tiers) {
        const hits = candidates.filter((skill) => [skill.label, skill.name].some((text) => tier(text.toLowerCase())))
        if (hits.length === 1) {
            return { skill: hits[0] }
        }
        if (hits.length > 1) {
            return { error: 'ambiguous', candidates: hits.slice(0, SKILL_AMBIGUOUS_MAX).map((skill) => skill.label) }
        }
    }
    return { error: 'not-found' }
}

/** The values the `/skill` autocomplete offers: the enabled skills' labels, quoted when the cut would split them. */
export function skillSuggestValues(candidates: readonly RunSkill[]): string[] {
    return candidates
        .filter((skill) => !skill.label.includes('"'))
        .map((skill) => /\s/.test(skill.label) ? `"${skill.label}"` : skill.label)
}

/** The local answer to `/?`: the Utility commands and the enabled skills. Nothing is sent to the model. */
export function utilityHelpText(candidates: readonly RunSkill[]): string {
    const commands = BUILTIN_COMMANDS
        .filter((entry) => entry.surfaces.includes('utility'))
        .map((entry) => `/${entry.names[0]}`)
        .join(', ')
    const skills = candidates.length === 0
        ? language.utility.slash.helpNoSkills
        : fillLang(language.utility.slash.helpSkills, { skills: candidates.map((skill) => skill.label).join(', ') })
    return `${fillLang(language.utility.slash.helpCommands, { commands })} ${skills}`
}
