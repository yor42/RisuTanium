// The only Studio file that reads the database for the owner model and for item text. (The screen store and the
// switch read the selected character's id and eligibility only.) It hands plain readers to the pure owner model
// and never writes: no database write, no save mark, no module load. A module slot is passed as the app holds
// it; the model reads a stub through its marker and reference fields only.
import { getContext, setContext } from 'svelte'
import { fromStore } from 'svelte/store'
import { DBState, ReloadGUIPointer, selIdState } from '../stores.svelte'
import { moduleListOf } from '../process/moduleRefList'
import { pluginAliasIndex } from '../plugins/pluginMeta'
import { workingPresetsOf, type ItemTextSources } from './itemText'
import { buildGroupOwnerModel, buildOwnerModel, type OwnerModel, type PresetSource } from './ownerModel'

export interface OwnerSnapshot {
    /** Null when the bound character is no longer the selected, readable character. */
    model: OwnerModel | null
    /** Counts every re-derivation, so a running search can tell its model went stale. */
    version: number
}

// The selected character when it is the one the visit is bound to and is readable; null otherwise.
function boundCharacterOf(chaId: string) {
    const character = DBState.db.characters?.[selIdState.selId]
    if (!character || character.type === 'group' || character.coldstorage || character.chaId !== chaId) return null
    return character
}

/**
 * The plain fields item text is read from: the character the visit is bound to, the resident module rows and
 * the working presets. Null when the bound character is not the selected, readable one.
 */
export function readTextSources(chaId: string): ItemTextSources | null {
    const character = boundCharacterOf(chaId)
    if (!character) return null
    const db = DBState.db
    return { character, modules: db.modules ?? [], presets: workingPresetsOf(db) }
}

/**
 * Reads the model for the character bound to the visit. The character is the selected one: a visit is bound to
 * a `chaId`, and a different or unusable selection yields null instead of the other character's content.
 * The context chat is re-read from the character on every call.
 */
export function readOwnerModel(chaId: string): OwnerModel | null {
    const db = DBState.db
    const selected = db.characters?.[selIdState.selId]
    // A group visit has its own one-node model; the character path below never sees a group.
    if (selected && selected.type === 'group' && !selected.coldstorage && selected.chaId === chaId) {
        return buildGroupOwnerModel({ chaId, name: selected.name })
    }
    const character = boundCharacterOf(chaId)
    if (!character) return null

    const stored = Array.isArray(db.botPresets) ? db.botPresets : []
    // The active preset's stored entry lags the working settings; the working values are what the engine merges.
    const presets: PresetSource[] = stored.map((preset, index) => index === db.botPresetsId
        ? { name: preset.name, regex: db.presetRegex, toggles: db.customPromptTemplateToggle }
        : { name: preset.name, regex: preset.regex, toggles: preset.customPromptTemplateToggle })

    const pluginAliases = pluginAliasIndex(db)
    return buildOwnerModel({
        character,
        presets,
        activePreset: db.botPresetsId,
        plugins: db.plugins ?? [],
        pluginAliases: pluginAliases.kind === 'readable' ? pluginAliases.aliases : undefined,
        modules: db.modules ?? [],
        enabledModules: db.enabledModules,
        moduleIntergration: db.moduleIntergration,
        personas: db.personas,
        personaModuleSets: db.risutaniumPersonaModules,
        selectedPersona: db.selectedPersona,
        lister: moduleListOf,
    })
}

/**
 * A reactive model of the bound character. It re-derives when the GUI reload pointer moves, when a module slot is
 * replaced or a row's id or namespace changes (read through `moduleListOf`), or when the character's chat page moves.
 */
export function createOwnerSource(chaId: () => string): { readonly current: OwnerSnapshot } {
    const reload = fromStore(ReloadGUIPointer)
    let version = 0
    const snapshot = $derived.by((): OwnerSnapshot => {
        void reload.current
        const model = readOwnerModel(chaId())
        version += 1
        return { model, version }
    })
    return {
        get current() { return snapshot },
    }
}

export type OwnerSource = ReturnType<typeof createOwnerSource>

const OWNER_SOURCE_CONTEXT = Symbol('studio-owner-source')

/**
 * Creates the source of a Studio screen and offers it to every pane below it, so the tree, the detail and the
 * search read one snapshot instead of building one model each.
 */
export function provideOwnerSource(chaId: () => string): OwnerSource {
    const source = createOwnerSource(chaId)
    setContext(OWNER_SOURCE_CONTEXT, source)
    return source
}

/** The source the screen above provides; a pane mounted alone gets a source of its own. */
export function ownerSourceFor(chaId: () => string): OwnerSource {
    return getContext<OwnerSource | undefined>(OWNER_SOURCE_CONTEXT) ?? createOwnerSource(chaId)
}
