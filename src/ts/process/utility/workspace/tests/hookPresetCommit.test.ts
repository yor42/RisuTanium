import { beforeEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({ db: {} as { utilityWorkspaces?: unknown } }))
vi.mock('../../../../stores.svelte', () => ({ DBState: state }))
vi.mock('../../../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../../skills/registry', () => ({ bundledFor: () => [] }))

import {
    addHookRule, applyHookPreset, removeHookRule, removeUnreadableHookRules, setHookRuleOff, updateHookRule,
    type ConfigMutationResult, type HookRuleInput,
} from '../workspaceConfig'

// H1 commit counts on a plain record: `commitConfig` is module-private, so the count of assignments to the record's
// `config` is what shows a preset is one commit (I9), and a read that threw writes nothing.

type Obj = Record<string, unknown>

const CONTEXT: HookRuleInput = { label: 'Note', on: 'run-start', do: 'context', text: 'Be careful.' }
const DENY: HookRuleInput = { label: 'No writes', on: 'before-tool-call', do: 'deny', when: { tools: ['write_file'] } }

function reason(result: ConfigMutationResult): string {
    return result.ok === true ? 'ok' : result.reason
}

/** A workspace record whose `config` counts how often it is assigned. */
function seed(config: unknown): { sets: () => number, config: () => unknown } {
    let current = config
    let sets = 0
    const record = {
        id: 'w', name: 'W', createdAt: 1, files: [],
        get config(): unknown { return current },
        set config(value: unknown) { sets++; current = value },
    }
    state.db = { utilityWorkspaces: [record] }
    return { sets: () => sets, config: () => current }
}

beforeEach(() => {
    state.db = {}
})

describe('K8-commit a preset is one commit', () => {
    const PRESET = { id: 'p', version: '1', rules: [CONTEXT], denyPaths: ['secrets'], denyTools: ['write_file'] }

    test('a successful preset assigns the config once, carrying the rules and both deny lists', () => {
        const ws = seed({ v: 1 })
        expect(reason(applyHookPreset('w', PRESET, 1))).toBe('ok')
        expect(ws.sets()).toBe(1)
        const config = ws.config() as Obj
        expect((config.hooks as Obj).rules).toHaveLength(1)
        expect(config.denyPaths).toEqual(['secrets'])
        expect(config.denyTools).toEqual(['write_file'])
    })

    test('a too-many refusal assigns nothing', () => {
        const before = { v: 1, denyPaths: Array.from({ length: 64 }, (_, i) => `dir${i}`) }
        const ws = seed(before)
        expect(reason(applyHookPreset('w', PRESET))).toBe('too-many')
        expect(ws.sets()).toBe(0)
        expect(ws.config()).toBe(before)
    })
})

describe('K7-config a block the read threw on is refused without a write', () => {
    function throwing(): Obj {
        return { v: 1, get hooks(): unknown { throw new Error('unreadable') } }
    }

    test('each of the six mutators gives config-unreadable and assigns nothing', () => {
        const ws = seed(throwing())
        const results = [
            reason(addHookRule('w', DENY)),
            reason(applyHookPreset('w', { id: 'p', version: '1', rules: [CONTEXT] })),
            reason(updateHookRule('w', 0, {}, DENY)),
            reason(setHookRuleOff('w', 0, {}, true)),
            reason(removeHookRule('w', 0, {})),
            reason(removeUnreadableHookRules('w', { kind: 'block' })),
        ]
        expect(results).toEqual(Array(6).fill('config-unreadable'))
        expect(ws.sets()).toBe(0)
    })
})
