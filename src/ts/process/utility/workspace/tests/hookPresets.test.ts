import { beforeEach, describe, expect, test, vi } from 'vitest'

const state = vi.hoisted(() => ({ db: {} as { utilityWorkspaces?: unknown } }))
vi.mock('../../../../stores.svelte', () => ({ DBState: state }))
vi.mock('../../../../drive/restoreInProgress', () => ({ restoreInProgress: () => false }))
vi.mock('../../../../storage/pageStorageMode', () => ({ getPageStorageMode: () => ({ kind: 'store2' }) }))
vi.mock('../../../../skills/registry', () => ({ bundledFor: () => [] }))

import { language } from 'src/lang'
import { CAPABILITY_CLASSES } from '../../../mcp/toolCapability'
import { HOOK_PRESETS, presetInput, type HookPresetId } from '../hookPresets'
import { readHooks } from '../hookRules'
import { buildWorkspaceInstructions } from '../instructionSources'
import { applyHookPreset, type ConfigMutationResult } from '../workspaceConfig'
import { denyPathMatches, filterDeniedPaths, getWorkspacePolicyView, parseDenyPath, parseDenyTool } from '../workspacePolicy'

// U3 compatibility guards on the six bundled presets, applied through the real `applyHookPreset` on a fixture workspace.
// The deny-path effect is read through the real policy view (`filterDeniedPaths`, `denyPathMatches`) and the real
// instruction builder; the `list_files` and `search_files` tools themselves are not run here (they filter through the same
// `filterDeniedPaths`).

type Obj = Record<string, unknown>

const EXPECTED_IDS = ['protect-secrets', 'read-only', 'no-deletes', 'no-key-send', 'name-changed-files', 'say-tool-failed']

function reason(result: ConfigMutationResult): string {
    return result.ok === true ? 'ok' : result.reason
}

function seed(config?: unknown): Obj {
    const files = [
        { id: 'f0', path: 'AGENTS.md', text: 'ROOT-RULES', size: 10, mtime: 1 },
        { id: 'f1', path: 'secrets/AGENTS.md', text: 'SECRET-RULES', size: 12, mtime: 1 },
        { id: 'f2', path: 'secrets/a', text: 'x', size: 1, mtime: 1 },
        { id: 'f3', path: '.env', text: 'x', size: 1, mtime: 1 },
        { id: 'f4', path: 'keys/server.pem', text: 'x', size: 1, mtime: 1 },
        { id: 'f5', path: 'deep/id.key', text: 'x', size: 1, mtime: 1 },
        { id: 'f6', path: 'docs/ok.md', text: 'x', size: 1, mtime: 1 },
    ]
    const workspace: Obj = { id: 'w', name: 'W', createdAt: 1, files, ...(config === undefined ? {} : { config }) }
    state.db = { utilityWorkspaces: [workspace] }
    return workspace
}

function configOf(workspace: Obj): Obj {
    return workspace.config as Obj
}

function apply(id: HookPresetId): ConfigMutationResult {
    const def = HOOK_PRESETS.find((preset) => preset.id === id)!
    const names = language.utility.hooks.presets[id]
    return applyHookPreset('w', presetInput(def, { name: names.name, denyNote: 'denyNote' in names ? names.denyNote : undefined }), 1)
}

beforeEach(() => {
    state.db = {}
})

describe('the bundled presets', () => {
    test('there are exactly six, with the agreed ids', () => {
        expect(HOOK_PRESETS.map((preset) => preset.id)).toEqual(EXPECTED_IDS)
        expect(new Set(HOOK_PRESETS.map((preset) => preset.id)).size).toBe(6)
    })

    test.each(EXPECTED_IDS)('%s applies cleanly: state ok, nothing skipped or blocking, only deny or context rules', (id) => {
        const workspace = seed()
        expect(reason(apply(id as HookPresetId))).toBe('ok')
        const read = readHooks(configOf(workspace))
        expect(read.state).toBe('ok')
        expect(read.skipped).toHaveLength(0)
        expect(read.blocking).toHaveLength(0)
        expect(read.rules.length).toBeGreaterThan(0)
        for (const rule of read.rules) {
            expect(['deny', 'context']).toContain(rule.do)
            expect(rule.label).toBe(language.utility.hooks.presets[id as HookPresetId].name)
        }
        const stored = (configOf(workspace).hooks as Obj).rules as Obj[]
        for (const rule of stored) {
            expect(rule.from).toEqual({ preset: id, version: '1' })
        }
    })

    test('every deny tool entry parses and is a capability class; every deny path parses', () => {
        for (const def of HOOK_PRESETS) {
            for (const entry of def.denyTools ?? []) {
                expect(parseDenyTool(entry), `${def.id} ${entry}`).toBe(entry)
                expect(CAPABILITY_CLASSES as readonly string[], `${def.id} ${entry}`).toContain(entry)
            }
            for (const entry of def.denyPaths ?? []) {
                expect(parseDenyPath(entry), `${def.id} ${entry}`).not.toBeNull()
            }
        }
    })

    test('the data of each preset: rule verbs are deny or context, and a blocking rule carries a note from the locale', () => {
        for (const def of HOOK_PRESETS) {
            expect(def.version).toBe('1')
            for (const rule of def.rules) {
                expect(['deny', 'context']).toContain(rule.do)
            }
        }
        const workspace = seed()
        expect(reason(apply('no-key-send'))).toBe('ok')
        const stored = ((configOf(workspace).hooks as Obj).rules as Obj[])[0]
        expect(stored).toMatchObject({ on: 'before-send', do: 'deny', text: language.utility.hooks.presets['no-key-send'].denyNote })
        expect(stored.when).toEqual({ detectors: ['api-key', 'private-key'] })
    })

    test('presets 2 and 3 write their deny tools; presets 4 to 6 write none', () => {
        for (const [id, tools] of [['read-only', ['workspace-write', 'workspace-delete', 'instruction-write', 'overwrite-move']], ['no-deletes', ['workspace-delete', 'overwrite-move']]] as const) {
            const workspace = seed()
            expect(reason(apply(id))).toBe('ok')
            expect(configOf(workspace).denyTools).toEqual(tools)
            expect(configOf(workspace).denyPaths).toBeUndefined()
        }
        for (const id of ['no-key-send', 'name-changed-files', 'say-tool-failed'] as const) {
            const workspace = seed()
            expect(reason(apply(id))).toBe('ok')
            expect(configOf(workspace).denyTools).toBeUndefined()
            expect(configOf(workspace).denyPaths).toBeUndefined()
        }
    })
})

describe('protect-secrets writes its deny paths (M41)', () => {
    test('the deny paths are stored in the config and the policy view then hides the secret files from listings and reads', async () => {
        const workspace = seed()
        expect(reason(apply('protect-secrets'))).toBe('ok')
        expect(configOf(workspace).denyPaths).toEqual(['secrets', '.env', '.env.local', '**/*.pem', '**/*.key'])

        const view = getWorkspacePolicyView('w')
        const files = (workspace.files as Array<{ path: string }>)
        expect(filterDeniedPaths(view, files).map((file) => file.path)).toEqual(['AGENTS.md', 'docs/ok.md'])
        for (const path of ['secrets/a', '.env', 'keys/server.pem', 'deep/id.key']) {
            expect(denyPathMatches(view, path), path).toBe(true)
        }
        expect(denyPathMatches(view, 'docs/ok.md')).toBe(false)

        const instructions = await buildWorkspaceInstructions('w')
        expect(instructions.agentsPaths).toEqual(['AGENTS.md'])
        expect(instructions.text).toContain('ROOT-RULES')
        expect(instructions.text).not.toContain('SECRET-RULES')
    })

    test('without the preset the same files are visible and the secret AGENTS.md is read', async () => {
        const workspace = seed({ v: 1 })
        const view = getWorkspacePolicyView('w')
        expect(filterDeniedPaths(view, workspace.files as Array<{ path: string }>)).toHaveLength(7)
        expect((await buildWorkspaceInstructions('w')).agentsPaths).toEqual(['AGENTS.md', 'secrets/AGENTS.md'])
    })
})

describe('applying a preset twice (documented limitation)', () => {
    test('the rules are duplicated and the deny entries are not', () => {
        const workspace = seed()
        expect(reason(apply('read-only'))).toBe('ok')
        expect(reason(apply('read-only'))).toBe('ok')
        const rules = (configOf(workspace).hooks as Obj).rules as Obj[]
        expect(rules).toHaveLength(2)
        expect(rules[0].id).not.toBe(rules[1].id)
        expect(configOf(workspace).denyTools).toEqual(['workspace-write', 'workspace-delete', 'instruction-write', 'overwrite-move'])
    })
})

describe('the refusal texts', () => {
    // The union is compile-time checked by `satisfies Record<ConfigRefusal, string>` in en.ts; this reads the runtime table.
    const KEYS = [
        'restoring', 'read-only', 'no-workspace', 'config-unreadable', 'config-too-large', 'bad-ref', 'bad-entry', 'duplicate',
        'too-many', 'changed', 'not-found', 'not-updated', 'list-unreadable', 'unreadable-entry', 'not-admitted', 'hooks-newer', 'hooks-too-large',
    ]

    test('every ConfigRefusal key has a non-empty text and no extra key exists', () => {
        const table = language.utility.hooks.refusal as Record<string, string>
        expect(Object.keys(table).sort()).toEqual([...KEYS].sort())
        expect(KEYS).toHaveLength(17)
        for (const key of KEYS) {
            expect(typeof table[key], key).toBe('string')
            expect(table[key].trim(), key).not.toBe('')
        }
    })
})
