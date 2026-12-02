import type { ToolLoopState } from '../process/request/toolLoop'
import cbsBasics from './skills/cbs-basics.md?raw'
import cbsFunctions from './skills/cbs-functions.md?raw'
import triggersAndScripts from './skills/triggers-and-scripts.md?raw'
import regexScripts from './skills/regex-scripts.md?raw'
import lorebook from './skills/lorebook.md?raw'
import luaApi from './skills/lua-api.md?raw'
import appHowto from './skills/app-howto.md?raw'

/**
 * The skills Iris can load on demand. A skill is reference text shipped inside the app: a body is a fixed string, so
 * loading one reads no file, no network and no user data.
 */
export interface IrisSkill {
    name: string
    /** One line for the prompt's skill index. */
    description: string
    body: string
}

export type IrisSkillIndexEntry = Pick<IrisSkill, 'name' | 'description'>

export const IRIS_SKILLS: readonly IrisSkill[] = [
    {
        name: 'cbs-basics',
        description: 'CBS template syntax: calls, variables, conditions, loops, escaping.',
        body: cbsBasics,
    },
    {
        name: 'cbs-functions',
        description: 'Every CBS function with its aliases and usage, generated from the app.',
        body: cbsFunctions,
    },
    {
        name: 'triggers-and-scripts',
        description: 'Trigger scripts: styles, when they run, manual buttons, variables, Low Level Access.',
        body: triggersAndScripts,
    },
    {
        name: 'regex-scripts',
        description: 'Regex scripts: types, IN and OUT, flags and actions.',
        body: regexScripts,
    },
    {
        name: 'lorebook',
        description: 'Lorebook entries: keys, fields, scan limits and @@ decorators.',
        body: lorebook,
    },
    {
        name: 'lua-api',
        description: 'Lua trigger scripts: entry points and API functions.',
        body: luaApi,
    },
    {
        name: 'app-howto',
        description: 'Where settings live and how backups work.',
        body: appHowto,
    },
]

/** The most distinct skills one reply may load, which bounds the skill text one reply can add to the request. */
export const IRIS_SKILL_LOAD_MAX = 3
/** The longest text of a model-supplied skill name an error message repeats. */
const SHOWN_NAME_MAX = 40
const SKILL_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** Which skills each run has already loaded; a new run, such as the next turn, starts empty. */
const loadedByRun = new WeakMap<ToolLoopState, Set<string>>()

export function irisSkillIndex(skills: readonly IrisSkill[] = IRIS_SKILLS): IrisSkillIndexEntry[] {
    return skills.map(({ name, description }) => ({ name, description }))
}

function listOf(skills: readonly IrisSkill[]): string {
    return skills.map((skill) => skill.name).join(', ')
}

function shownName(value: unknown): string {
    const text = typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : typeof value
    const points = Array.from(text)
    return points.length > SHOWN_NAME_MAX ? `${points.slice(0, SHOWN_NAME_MAX).join('')}...` : text
}

/**
 * Answers one `iris-read-skill` call: the skill's body, or an `Error:` text naming the skills that exist. A name must
 * be a lowercase skill name, so a path or a file name never reaches a lookup. Within one run a repeat is answered
 * with a short note and costs nothing; the run's first `IRIS_SKILL_LOAD_MAX` distinct loads are served and later
 * ones refused. A call with no run state is served uncached.
 */
export function readIrisSkill(args: unknown, toolLoop?: ToolLoopState, skills: readonly IrisSkill[] = IRIS_SKILLS): string {
    const name = typeof args === 'object' && args !== null ? (args as Record<string, unknown>).name : undefined
    if (typeof name !== 'string' || name.length > SHOWN_NAME_MAX || !SKILL_NAME.test(name)) {
        return `Error: "${shownName(name)}" is not a skill name. Skills: ${listOf(skills)}.`
    }
    const skill = skills.find((candidate) => candidate.name === name)
    if (!skill) {
        return `Error: No skill named "${name}". Skills: ${listOf(skills)}.`
    }
    if (!toolLoop) {
        return skill.body
    }
    let loaded = loadedByRun.get(toolLoop)
    if (!loaded) {
        loaded = new Set()
        loadedByRun.set(toolLoop, loaded)
    }
    if (loaded.has(name)) {
        return `Skill ${name} is already loaded earlier in this reply; use that text.`
    }
    if (loaded.size >= IRIS_SKILL_LOAD_MAX) {
        return `Error: Skill limit reached for this reply (${IRIS_SKILL_LOAD_MAX} skills).`
    }
    loaded.add(name)
    return skill.body
}
