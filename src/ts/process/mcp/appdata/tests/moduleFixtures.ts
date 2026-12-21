/**
 * Synthetic modules and presets of the app-data tests, built like their producers: a module is the object the module
 * importer shapes (lore in the character lore shape), a stub is what `moduleStubOf` mints from an index entry, and a
 * preset is what `presetFromWorkingSettings` makes of a working record, with the secret-capable fields set the way a
 * stored preset holds them.
 */
import type { botPreset, loreBook } from '../../../../storage/database.svelte'
import { presetFromWorkingSettings, type WorkingPresetSource } from '../../../../storage/database.svelte'
import { moduleStubOf } from '../../../../storage/store2/moduleStubMatch'
import type { ModuleEntry } from '../../../../storage/store2/format'
import type { RisuModule } from '../../../modules'

let counter = 0

export const SYNTH_MODULE_KEYS = {
    mcpUrl: 'https://mcp.invalid/?token=sk-SYNTHmcp0123456789abcdef',
    cjs: 'const k = "sk-SYNTHcjs0123456789abcdef"',
    asset: 'sk-SYNTHasset0123456789abcdef',
    icon: 'sk-SYNTHicon0123456789abcdef',
    toggle: 'sk-SYNTHtoggle0123456789abcdef',
    folders: 'sk-SYNTHfolders0123456789abcdef',
}

export function makeLore(content: string, key = 'k'): loreBook {
    return { key, secondkey: '', insertorder: 1, comment: 'c', content, mode: 'normal', alwaysActive: false, selective: false }
}

export function makeModule(over: Partial<RisuModule> = {}): RisuModule {
    const id = `mod-${counter++}`
    return {
        name: `Module ${id}`,
        description: `description of ${id}`,
        id,
        lorebook: [],
        regex: [],
        trigger: [],
        ...over,
    }
}

/** A module carrying every field the model must never read, each with a key-like value. */
export function makeLoadedModule(over: Partial<RisuModule> = {}): RisuModule {
    return makeModule({
        cjs: SYNTH_MODULE_KEYS.cjs,
        lowLevelAccess: true,
        hideIcon: true,
        assets: [[SYNTH_MODULE_KEYS.asset, 'path/x.png', 'png']],
        customModuleToggle: SYNTH_MODULE_KEYS.toggle,
        mcp: { url: SYNTH_MODULE_KEYS.mcpUrl },
        icon: SYNTH_MODULE_KEYS.icon,
        risutanium_asset_folders: { folder: SYNTH_MODULE_KEYS.folders },
        risutanium_asset_retained: [[SYNTH_MODULE_KEYS.asset, 'p']],
        ...over,
    })
}

/** The stub the module index entry of `module` stands for, as the encoder mints it. */
export function stubOfModule(module: RisuModule): RisuModule {
    const entry: ModuleEntry = {
        id: module.id,
        unit: ['unit', 0, 0],
        al: ['al', 0, 0, 1],
        il: null,
        name: module.name,
        description: module.description,
        ...(module.namespace === undefined ? {} : { namespace: module.namespace }),
        hasToggle: false,
        dsp: false,
    }
    return moduleStubOf(entry) as unknown as RisuModule
}

/** The working record of the preset builders, with every connection field set to a key-like value. */
export function workingRecord(over: Record<string, unknown> = {}): WorkingPresetSource {
    return {
        mainPrompt: 'main prompt', jailbreak: 'jailbreak text', globalNote: 'global note',
        temperature: 80, maxContext: 4000, maxResponse: 300, frequencyPenalty: 70, PresensePenalty: 71, top_p: 1, top_k: 40,
        repetition_penalty: 1.1, min_p: 0.1, top_a: 0.2,
        formatingOrder: ['main'], bias: [], ooba: {}, ainconfig: {}, promptPreprocess: false, presetFieldLocks: [],
        promptTemplate: [
            { type: 'plain', type2: 'main', text: 'template main', role: 'system', name: 'first' },
            { type: 'chat', rangeStart: 0, rangeEnd: 'end' },
        ],
        presetRegex: [{ comment: 'rx', in: 'a', out: 'b', type: 'editinput', flag: 'g' }],
        currentPluginProvider: 'sk-SYNTHplugin0123456789abcdef',
        textgenWebUIStreamURL: 'https://stream.invalid/?k=sk-SYNTHstream0123456789abcdef',
        textgenWebUIBlockingURL: 'https://block.invalid/?k=sk-SYNTHblock0123456789abcdef',
        koboldURL: 'https://kobold.invalid/?k=sk-SYNTHkobold0123456789abcdef',
        proxyConnectionId: 'sk-SYNTHconn0123456789abcdef',
        reverseProxyOobaArgs: { mode: 'instruct' },
        ...over,
    } as unknown as WorkingPresetSource
}

export const PRESET_SECRETS = {
    openAIKey: 'sk-SYNTHopenai0123456789abcdef',
    proxyKey: 'sk-SYNTHproxy0123456789abcdef',
    forceReplaceUrl: 'https://force1.invalid/?k=sk-SYNTHforce10123456789abcdef',
    forceReplaceUrl2: 'https://force2.invalid/?k=sk-SYNTHforce20123456789abcdef',
}

/** A stored preset: the builder's result plus the id a load mints and the keys a user typed into it. */
export function makePreset(name: string, over: Partial<botPreset> = {}, working: Record<string, unknown> = {}): botPreset {
    const id = `preset-${counter++}`
    return { ...presetFromWorkingSettings(workingRecord(working), name, ''), id, ...PRESET_SECRETS, ...over }
}
