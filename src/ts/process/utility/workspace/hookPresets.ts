import type { HookPresetInput, HookRuleInput } from './workspaceConfig'

/**
 * The bundled hook presets. A preset is data: its rules (and the deny entries it brings) are written through
 * `applyHookPreset`, which gives each rule a new id and records `from`. The text a preset adds for the assistant is fixed
 * English, like a bundled skill; the rule label and the note of a blocking rule are the user's own text and come from the
 * locale when the preset is applied (`presetInput`).
 */

export const HOOK_PRESET_VERSION = '1'

export type HookPresetId = 'protect-secrets' | 'read-only' | 'no-deletes' | 'no-key-send' | 'name-changed-files' | 'say-tool-failed'

/** A rule of a preset before the locale text is added: the label is always the preset's name. */
export type HookPresetRule = Omit<HookRuleInput, 'label'>

export interface HookPresetDef {
    readonly id: HookPresetId
    readonly version: typeof HOOK_PRESET_VERSION
    readonly rules: readonly HookPresetRule[]
    readonly denyTools?: readonly string[]
    readonly denyPaths?: readonly string[]
}

export interface HookPresetNames {
    /** The rule label. */
    readonly name: string
    /** The note of a blocking rule; used for a `deny` rule that has no fixed text. */
    readonly denyNote?: string
}

export const HOOK_PRESETS: readonly HookPresetDef[] = [
    {
        id: 'protect-secrets',
        version: HOOK_PRESET_VERSION,
        denyPaths: ['secrets', '.env', '.env.local', '**/*.pem', '**/*.key'],
        rules: [{ on: 'run-start', do: 'context', text: 'Files under secrets/ and .env files are blocked in this workspace; do not try to read them.' }],
    },
    {
        id: 'read-only',
        version: HOOK_PRESET_VERSION,
        denyTools: ['workspace-write', 'workspace-delete', 'instruction-write', 'overwrite-move'],
        rules: [{ on: 'run-start', do: 'context', text: 'This workspace is read-only.' }],
    },
    {
        id: 'no-deletes',
        version: HOOK_PRESET_VERSION,
        denyTools: ['workspace-delete', 'overwrite-move'],
        rules: [{ on: 'run-start', do: 'context', text: 'Do not delete or overwrite files in this workspace.' }],
    },
    {
        id: 'no-key-send',
        version: HOOK_PRESET_VERSION,
        rules: [{ on: 'before-send', do: 'deny', when: { detectors: ['api-key', 'private-key'] } }],
    },
    {
        id: 'name-changed-files',
        version: HOOK_PRESET_VERSION,
        rules: [{ on: 'run-start', do: 'context', text: 'When you change a file, name its path in your reply.' }],
    },
    {
        id: 'say-tool-failed',
        version: HOOK_PRESET_VERSION,
        rules: [{ on: 'after-tool-call', do: 'context', when: { outcomes: ['error'] }, text: 'A tool call failed; tell the user what failed.' }],
    },
]

/** The preset as `applyHookPreset` takes it: every rule labelled with the preset name, a blocking rule noted with `denyNote`. */
export function presetInput(def: HookPresetDef, names: HookPresetNames): HookPresetInput {
    const input: {
        id: string
        version: string
        rules: HookRuleInput[]
        denyTools?: readonly string[]
        denyPaths?: readonly string[]
    } = {
        id: def.id,
        version: def.version,
        rules: def.rules.map((rule): HookRuleInput => {
            const clone: HookRuleInput = { ...rule, label: names.name }
            if (rule.when !== undefined) {
                clone.when = { ...rule.when }
            }
            if (rule.do === 'deny' && rule.text === undefined && names.denyNote !== undefined) {
                clone.text = names.denyNote
            }
            return clone
        }),
    }
    if (def.denyTools !== undefined) {
        input.denyTools = [...def.denyTools]
    }
    if (def.denyPaths !== undefined) {
        input.denyPaths = [...def.denyPaths]
    }
    return input
}
