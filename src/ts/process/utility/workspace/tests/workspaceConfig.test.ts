import { beforeEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({ db: {} as { utilityWorkspaces?: unknown }, workspaceSkills: [] as { name: string, description: string, version?: string, hash: string, body: string, audience: string[] }[] }))
vi.mock('../../../../stores.svelte', () => ({ DBState: state }))
vi.mock('../../../../skills/registry', async (importActual) => {
    const actual = await importActual<typeof import('../../../../skills/registry')>()
    return {
        ...actual,
        bundledFor: (audience: 'iris' | 'workspace') => (audience === 'workspace' ? state.workspaceSkills : actual.bundledFor(audience)),
    }
})

import { bundledFor } from '../../../../skills/registry'
import {
    applyWorkspacePreset, readSkillRef, readWorkspaceConfig, resolveSkillRefs, type ResolvedSkillRef,
} from '../workspaceConfig'

// T3, T4, T7 and T36: reading a config, resolving references and applying the remembered preset.

const HASH_A = 'a'.repeat(64)
const HASH_B = 'b'.repeat(64)

function ref(over: Record<string, unknown> = {}): Record<string, unknown> {
    return { src: 'bundled', id: 'writing-help', hash: HASH_A, at: 1, ...over }
}

function bundledSkill(name: string, hash: string, version?: string) {
    return { name, description: `${name} desc`, ...(version === undefined ? {} : { version }), hash, body: 'b', audience: ['workspace'] }
}

function userRecord(over: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        v: 1, id: 'u1', kind: 'skill', name: 'my-skill', description: 'does things', hash: HASH_A, bytes: 10, files: 1,
        importedAt: 5, source: { type: 'zip', name: 'my.zip' }, asset: `assets/sk-${'c'.repeat(64)}.risuskill`, ...over,
    }
}

function statesOf(list: ResolvedSkillRef[]): string[] {
    return list.map(item => item.state)
}

beforeEach(() => {
    state.db = {}
    state.workspaceSkills = []
})

describe('T3 an unreadable config', () => {
    test('v 2, a non-object and a wrong container are unreadable and nothing resolves from them', () => {
        for (const config of [{ v: 2, enabledSkills: [ref()] }, 'x', null, [], { v: 1, enabledSkills: {} }, { v: 1, instructions: 'x' }, { v: 1, denyTools: 'x' }, { v: 1, denyPaths: 5 }, { enabledSkills: [] }]) {
            expect(readWorkspaceConfig(config).ok, JSON.stringify(config)).toBe(false)
            expect(resolveSkillRefs(config)).toEqual([])
        }
    })

    test('a readable config is not changed by being read', () => {
        const config = { v: 1, enabledSkills: [ref()], future: { n: [1] } }
        const before = JSON.stringify(config)
        expect(readWorkspaceConfig(config).ok).toBe(true)
        expect(JSON.stringify(config)).toBe(before)
    })
})

describe('config defaults', () => {
    test('an absent config is empty with both instruction toggles on', () => {
        const read = readWorkspaceConfig(undefined)
        expect(read.ok && read.config).toMatchObject({ refs: [], instructions: { agentsMd: true, workspaceSkills: true }, presetId: undefined })
    })

    test('toggles read false only when set to false; a non-string presetId is ignored', () => {
        const read = readWorkspaceConfig({ v: 1, instructions: { agentsMd: false, workspaceSkills: 'no' }, presetId: 5 })
        expect(read.ok && read.config.instructions).toEqual({ agentsMd: false, workspaceSkills: true })
        expect(read.ok && read.config.presetId).toBeUndefined()
    })
})

describe('T4 a bad reference degrades only itself', () => {
    test('an unknown src and a ref with no hash are missing beside a good one; v and unknown keys are untouched', () => {
        state.workspaceSkills = [bundledSkill('writing-help', HASH_A)]
        const config = {
            v: 1, additive: { keep: true },
            enabledSkills: [ref({ src: 'zz', id: 'q' }), ref(), { src: 'bundled', id: 'no-hash', at: 1 }],
        }
        const read = readWorkspaceConfig(config)
        expect(read.ok).toBe(true)
        expect(read.ok && read.config.refs.map(item => item.ref === null)).toEqual([true, false, true])
        expect(statesOf(resolveSkillRefs(config))).toEqual(['missing', 'ok', 'missing'])
        expect(config.v).toBe(1)
        expect(config.additive).toEqual({ keep: true })
    })

    test('ref shape rules', () => {
        expect(readSkillRef(ref())).not.toBeNull()
        for (const bad of [ref({ id: '' }), ref({ id: 'a:b' }), ref({ id: 'a'.repeat(129) }), ref({ hash: 'A'.repeat(64) }), ref({ hash: 'a'.repeat(63) }), ref({ version: 5 }), ref({ at: 'now' }), ref({ src: 'other' }), 5, null, []]) {
            expect(readSkillRef(bad), JSON.stringify(bad)).toBeNull()
        }
    })

    test('the first duplicate is used and the rest are kept and shadowed', () => {
        state.workspaceSkills = [bundledSkill('writing-help', HASH_A)]
        const resolved = resolveSkillRefs({ v: 1, enabledSkills: [ref(), ref({ hash: HASH_B }), ref({ id: 'other' })] })
        expect(resolved.map(item => item.shadowed)).toEqual([false, true, false])
        expect(resolved).toHaveLength(3)
    })
})

describe('T7 resolution states', () => {
    test('ok, updated with the current hash and version, a deleted bundled id, and an Iris id', () => {
        state.workspaceSkills = [bundledSkill('writing-help', HASH_A, '1.0'), bundledSkill('newer', HASH_B, '2.0')]
        const irisName = bundledFor('iris')[0].name
        expect(irisName).toBeTruthy()
        const config = {
            v: 1,
            enabledSkills: [ref(), ref({ id: 'newer', hash: HASH_A }), ref({ id: 'deleted' }), ref({ id: irisName })],
        }
        const resolved = resolveSkillRefs(config)
        expect(statesOf(resolved)).toEqual(['ok', 'updated', 'missing', 'missing'])
        expect(resolved[1].current).toEqual({ hash: HASH_B, version: '2.0' })
        expect(resolved[0].name).toBe('writing-help')
        expect(resolved[2].name).toBeUndefined()
        expect(resolved.map(item => item.raw)).toEqual(config.enabledSkills)
    })

    test('user references resolve against the raw list; with none given they are missing', () => {
        const user = ref({ src: 'user', id: 'u1' })
        const config = { v: 1, enabledSkills: [user, ref({ src: 'user', id: 'gone' })] }
        expect(statesOf(resolveSkillRefs(config))).toEqual(['missing', 'missing'])
        expect(statesOf(resolveSkillRefs(config, []))).toEqual(['missing', 'missing'])
        expect(statesOf(resolveSkillRefs(config, [userRecord()]))).toEqual(['ok', 'missing'])
        expect(statesOf(resolveSkillRefs(config, [userRecord({ hash: HASH_B })]))).toEqual(['updated', 'missing'])
    })

    test('an unreadable library record or container leaves its refs unreadable, kept, with no throw', () => {
        const config = { v: 1, enabledSkills: [ref({ src: 'user', id: 'u1' })] }
        expect(statesOf(resolveSkillRefs(config, [{ v: 9, id: 'u1', items: [] }]))).toEqual(['unreadable'])
        expect(statesOf(resolveSkillRefs(config, [userRecord({ kind: 'mcp' })]))).toEqual(['unreadable'])
        expect(statesOf(resolveSkillRefs(config, { v: 9 }))).toEqual(['unreadable'])
        expect(statesOf(resolveSkillRefs(config, [null, 5, 'x']))).toEqual(['missing'])
    })

    test('a hostile config or list never throws', () => {
        const hostile = new Proxy({}, { get() { throw new Error('boom') } })
        expect(resolveSkillRefs(hostile)).toEqual([])
        expect(() => resolveSkillRefs({ v: 1, enabledSkills: [ref({ src: 'user' })] }, hostile)).not.toThrow()
    })
})

describe('T36 applyWorkspacePreset', () => {
    function apply(config: unknown, messageCount: number, presetIds: string[], current = '') {
        const selection = { presetId: current }
        const outcome = applyWorkspacePreset({ config, messageCount, presetIds, selection })
        return { outcome, selection }
    }

    test('an empty chat with an existing preset applies it', () => {
        expect(apply({ v: 1, presetId: 'p1' }, 0, ['p1', 'p2'], 'p2')).toEqual({ outcome: 'applied', selection: { presetId: 'p1' } })
    })

    test('a missing preset reports a note and keeps the selection', () => {
        expect(apply({ v: 1, presetId: 'gone' }, 0, ['p2'], 'p2')).toEqual({ outcome: 'preset-missing', selection: { presetId: 'p2' } })
    })

    test('a conversation with messages is never changed, even with a missing preset', () => {
        expect(apply({ v: 1, presetId: 'p1' }, 1, ['p1'], 'p2')).toEqual({ outcome: 'unchanged', selection: { presetId: 'p2' } })
        expect(apply({ v: 1, presetId: 'gone' }, 3, [], 'p2')).toEqual({ outcome: 'unchanged', selection: { presetId: 'p2' } })
    })

    test('no config, no preset or an unreadable config changes nothing', () => {
        expect(apply(undefined, 0, ['p1'], 'p2').outcome).toBe('unchanged')
        expect(apply({ v: 1 }, 0, ['p1'], 'p2').outcome).toBe('unchanged')
        expect(apply({ v: 2, presetId: 'p1' }, 0, ['p1'], 'p2')).toEqual({ outcome: 'unchanged', selection: { presetId: 'p2' } })
    })
})
