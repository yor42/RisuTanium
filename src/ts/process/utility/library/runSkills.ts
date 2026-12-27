import type { UtilityWorkspace } from '../../../storage/database.svelte'
import { DBState } from '../../../stores.svelte'
import { readWorkspaceConfig, resolveSkillRefs } from '../workspace/workspaceConfig'
import { LOOSE_SCOPE } from './looseRun'
import { looseConfig } from './looseTools.svelte'

/**
 * The library skills one Utility run may read: the references enabled in the run's workspace that still resolve. The
 * decision uses stored config and records only; it never reads an asset or a skill body, so skill text can neither add a
 * tool nor widen what the run may read. A bundled reference resolves against the workspace-audience skills only (an
 * Iris-only id is missing), so an Iris skill never becomes a candidate here. A run without a workspace passes `LOOSE_SCOPE`:
 * the user's list for such chats then stands in for the config, and an own skill changed since its tick is no candidate.
 */

export interface RunSkill {
    /** The name the model sees and passes back: the bare name, or `bundled:<name>` / `user:<name>` when two candidates share it. */
    label: string
    src: 'bundled' | 'user'
    id: string
    name: string
    description: string
}

function workspaceRecord(workspaceId: string): UtilityWorkspace | undefined {
    const list: unknown = DBState.db.utilityWorkspaces
    if (!Array.isArray(list)) {
        return undefined
    }
    return (list as UtilityWorkspace[]).find(candidate => typeof candidate === 'object' && candidate !== null && candidate.id === workspaceId)
}

/** The candidates of a workspace, in config order. Never throws; an absent workspace or an unreadable config gives none. */
export function runSkillCandidates(workspaceId: string): RunSkill[] {
    try {
        const loose = workspaceId === LOOSE_SCOPE
        const record = loose ? { config: looseConfig() } : workspaceRecord(workspaceId)
        if (record === undefined) {
            return []
        }
        const kept: Omit<RunSkill, 'label'>[] = []
        for (const item of resolveSkillRefs(record.config, DBState.db.utilityLibrary)) {
            if ((item.state !== 'ok' && item.state !== 'updated') || item.shadowed || item.ref === null || item.name === undefined) {
                continue
            }
            if (loose && item.state === 'updated' && item.ref.src === 'user') {
                continue
            }
            kept.push({ src: item.ref.src, id: item.ref.id, name: item.name, description: item.description ?? '' })
        }
        return kept.map(skill => ({
            ...skill,
            label: kept.some(other => other !== skill && other.name === skill.name) ? `${skill.src}:${skill.name}` : skill.name,
        }))
    } catch {
        return []
    }
}

const TOGGLES_ON = { agentsMd: true, workspaceSkills: true }

/** The two instruction toggles of a workspace. Both are on when the record is absent, its config is unreadable or anything throws. */
export function runInstructionToggles(workspaceId: string): { agentsMd: boolean, workspaceSkills: boolean } {
    try {
        const record = workspaceRecord(workspaceId)
        if (record === undefined) {
            return { ...TOGGLES_ON }
        }
        const read = readWorkspaceConfig(record.config)
        return read.ok ? { agentsMd: read.config.instructions.agentsMd, workspaceSkills: read.config.instructions.workspaceSkills } : { ...TOGGLES_ON }
    } catch {
        return { ...TOGGLES_ON }
    }
}

export type RunSkillResolution = { skill: RunSkill } | { error: 'not-found' } | { error: 'ambiguous', candidates: string[] }

/** Resolves the name the model passed: `bundled:<n>` / `user:<n>` pick by source, any other string by name. */
export function resolveRunSkill(candidates: readonly RunSkill[], name: string): RunSkillResolution {
    const qualified = /^(bundled|user):(.+)$/s.exec(name)
    const matches = qualified === null
        ? candidates.filter(skill => skill.name === name)
        : candidates.filter(skill => skill.src === qualified[1] && skill.name === qualified[2])
    if (matches.length === 0) {
        return { error: 'not-found' }
    }
    if (matches.length > 1) {
        return { error: 'ambiguous', candidates: matches.map(skill => `${skill.src}:${skill.name}`) }
    }
    return { skill: matches[0] }
}
