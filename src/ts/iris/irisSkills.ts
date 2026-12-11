import type { ToolLoopState } from '../process/request/toolLoop'
import { bundledFor } from '../skills/registry'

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

let irisSkillsMemo: readonly IrisSkill[] | undefined

/** The Iris skills in prompt order, read from the bundled registry on first use so importing this module parses nothing. */
export function irisSkills(): readonly IrisSkill[] {
    return irisSkillsMemo ??= bundledFor('iris').map(({ name, description, body }) => ({ name, description, body }))
}

/** The most distinct skills one reply may load, which bounds the skill text one reply can add to the request. */
export const IRIS_SKILL_LOAD_MAX = 3
/** The longest text of a model-supplied skill name an error message repeats. */
const SHOWN_NAME_MAX = 40
const SKILL_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/

/** Which skills each run has already loaded; a new run, such as the next turn, starts empty. */
const loadedByRun = new WeakMap<ToolLoopState, Set<string>>()

export function irisSkillIndex(skills: readonly IrisSkill[] = irisSkills()): IrisSkillIndexEntry[] {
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
export function readIrisSkill(args: unknown, toolLoop?: ToolLoopState, skills: readonly IrisSkill[] = irisSkills()): string {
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
