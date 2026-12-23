/**
 * Resolution of a model-given id or raw name over phase 1 of admission. A candidate is always a listable character; an
 * unknown, trashed, group or duplicate-chaId slot never becomes one, so the caller cannot tell those apart. An exact
 * chaId wins over a name. Only the metadata of slots is read; nothing is loaded. Modules and presets resolve the same way
 * over their own listable sets.
 */
import {
    admitItem, admitModule, listableItems, listableModules, listablePersonas, listablePresets,
    type AdmittedItem, type AdmittedModule, type AppDataScope, type ListedItem, type ListedModule, type ListedPersona, type ListedPreset, type PersonaDb, type Slot,
} from './appDataAdmit'

export type Resolution =
    /** The one in-scope character the id or name selects. */
    | { status: 'in-scope', item: AdmittedItem }
    /** Several in-scope characters share the name. */
    | { status: 'ambiguous', ids: string[] }
    /** The one listable character the id or name selects, outside the scope. */
    | { status: 'out-of-scope', listed: ListedItem }
    /** Several listable characters outside the scope share the name. */
    | { status: 'ambiguous-listed', ids: string[] }
    /** No listable character: unknown, trashed, a group, or a chaId held twice. */
    | { status: 'none' }

export function resolveCharacter(given: string, slots: readonly Slot[], scope: AppDataScope): Resolution {
    const listed = listableItems(slots)
    const byId = listed.filter((item) => item.chaId === given)
    const matches = byId.length > 0 ? byId : listed.filter((item) => item.name === given)
    if (matches.length === 0) {
        return { status: 'none' }
    }
    const inScope: AdmittedItem[] = []
    for (const match of matches) {
        const admitted = admitItem(match.slot, slots, scope)
        if (admitted) {
            inScope.push(admitted)
        }
    }
    if (inScope.length === 1) {
        return { status: 'in-scope', item: inScope[0] }
    }
    if (inScope.length > 1) {
        return { status: 'ambiguous', ids: inScope.map((item) => item.chaId) }
    }
    if (matches.length === 1) {
        return { status: 'out-of-scope', listed: matches[0] }
    }
    return { status: 'ambiguous-listed', ids: matches.map((item) => item.chaId) }
}

export type ModuleResolution =
    /** The one in-scope module the id or name selects. */
    | { status: 'in-scope', item: AdmittedModule }
    /** Several in-scope modules share the name. */
    | { status: 'ambiguous', ids: string[] }
    /** The one listable module the id or name selects, outside the module scope. */
    | { status: 'out-of-scope', listed: ListedModule }
    /** Several listable modules outside the scope share the name. */
    | { status: 'ambiguous-listed', ids: string[] }
    /** No listable module: unknown, no id, or an id held twice. */
    | { status: 'none' }

/** Resolution of a model-given id or name over the listable modules and the module scope, like `resolveCharacter`. */
export function resolveModule(given: string, modules: readonly unknown[], scope: AppDataScope): ModuleResolution {
    const listed = listableModules(modules)
    const byId = listed.filter((item) => item.id === given)
    const matches = byId.length > 0 ? byId : listed.filter((item) => item.name === given)
    if (matches.length === 0) {
        return { status: 'none' }
    }
    const inScope: AdmittedModule[] = []
    for (const match of matches) {
        const admitted = admitModule(match, scope)
        if (admitted) {
            inScope.push(admitted)
        }
    }
    if (inScope.length === 1) {
        return { status: 'in-scope', item: inScope[0] }
    }
    if (inScope.length > 1) {
        return { status: 'ambiguous', ids: inScope.map((item) => item.id) }
    }
    if (matches.length === 1) {
        return { status: 'out-of-scope', listed: matches[0] }
    }
    return { status: 'ambiguous-listed', ids: matches.map((item) => item.id) }
}

export type PresetResolution =
    | { status: 'one', item: ListedPreset }
    | { status: 'ambiguous', ids: string[] }
    | { status: 'none' }

/** Resolution of a model-given id or name over the listable presets; every preset is readable, so there is no scope. */
export function resolvePreset(given: string, presets: readonly unknown[], activeIndex: number): PresetResolution {
    const listed = listablePresets(presets, activeIndex)
    const byId = listed.filter((item) => item.id === given)
    const matches = byId.length > 0 ? byId : listed.filter((item) => item.name === given)
    if (matches.length === 0) {
        return { status: 'none' }
    }
    return matches.length === 1 ? { status: 'one', item: matches[0] } : { status: 'ambiguous', ids: matches.map((item) => item.id) }
}

export type PersonaResolution =
    | { status: 'one', item: ListedPersona }
    | { status: 'ambiguous', ids: string[] }
    | { status: 'none' }

/**
 * Resolution of a model-given id or name over the listable personas; every persona is readable, so there is no scope. An id wins
 * over a name, and the name is the shown one (the mirror's for the selected persona). The read tools and the propose tool resolve here.
 */
export function resolvePersona(given: string, db: PersonaDb): PersonaResolution {
    const listed = listablePersonas(db)
    const byId = listed.filter((item) => item.id === given)
    const matches = byId.length > 0 ? byId : listed.filter((item) => item.name === given)
    if (matches.length === 0) {
        return { status: 'none' }
    }
    return matches.length === 1 ? { status: 'one', item: matches[0] } : { status: 'ambiguous', ids: matches.map((item) => item.id) }
}
