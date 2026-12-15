import { normaliseAlias } from '../plugins/pluginMeta'
import { hasModuleStubKey } from '../storage/moduleStub'
import type { AssetGodFolder } from './assetGod'

function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false
    }
    const proto = Object.getPrototypeOf(value)
    return proto === Object.prototype || proto === null
}

/** An own data property: an own `__proto__` key reads as an ordinary key, an inherited or accessor property never reads. */
function ownValue(object: object, key: string): unknown {
    return Object.getOwnPropertyDescriptor(object, key)?.value
}

/**
 * The pure readers of the module-manager import: what the plugin keeps in its two arguments, in `pluginCustomStorage` and on
 * module bodies. Every reader is total: a throw of any kind, including a hostile getter or proxy, reads as `unreadable`. Only
 * own data properties are read, nothing is written through a source value, and every cap below is a soft cap whose excess is
 * counted for the report and never imported.
 */

export const MM_PLUGIN_NAME = 'module-manager'
/** A string argument longer than this is never parsed. */
export const MM_ARG_MAX_UNITS = 8 * 1024 * 1024
/** Preset names read from one argument; the rest are not read. */
export const MM_PRESETS_READ_MAX = 1000
/** Entries of one preset; a preset over it is unreadable. */
export const MM_PRESET_ENTRIES_MAX = 20000
/** Persona keys read from one argument; the rest are not read. */
export const MM_PERSONAS_READ_MAX = 10000
/** Hidden modules read; the excess is counted. */
export const MM_HIDDEN_MAX = 2000
/** Folders (and mapping keys) of one module; over it the folder value is unreadable. */
export const MM_FOLDERS_READ_MAX = 5000
const REF_MAX_UNITS = 1024

const PRESETS_ARG = 'global_presets'
const PERSONAS_ARG = 'persona_modules'
const HIDDEN_KEY = '__mm_disabledModules__'
const FOLDERS_KEY = '__mmAssetFolders__'

function isRef(value: unknown): value is string {
    return typeof value === 'string' && value.length >= 1 && value.length <= REF_MAX_UNITS
}

/** `absent`: nothing stored. `unreadable`: stored, but not usable. */
function parseArgument(value: unknown): { kind: 'absent' } | { kind: 'unreadable' } | { kind: 'value', value: unknown } {
    if (value === undefined || value === null || value === '') {
        return { kind: 'absent' }
    }
    if (typeof value === 'string') {
        if (value.length > MM_ARG_MAX_UNITS) {
            return { kind: 'unreadable' }
        }
        const parsed: unknown = JSON.parse(value)
        return parsed === null ? { kind: 'absent' } : { kind: 'value', value: parsed }
    }
    return typeof value === 'object' ? { kind: 'value', value } : { kind: 'unreadable' }
}

export interface ModuleManagerArgs {
    globalPresets: unknown
    personaModules: unknown
}

/** The two argument values of the first plugin entry whose own `name` is `module-manager`, or null when none is listed. */
export function findModuleManagerArgs(plugins: unknown): ModuleManagerArgs | null {
    try {
        if (!Array.isArray(plugins)) {
            return null
        }
        for (const entry of plugins) {
            if (typeof entry !== 'object' || entry === null || ownValue(entry, 'name') !== MM_PLUGIN_NAME) {
                continue
            }
            const realArg = ownValue(entry, 'realArg')
            if (typeof realArg !== 'object' || realArg === null) {
                return { globalPresets: undefined, personaModules: undefined }
            }
            return { globalPresets: ownValue(realArg, PRESETS_ARG), personaModules: ownValue(realArg, PERSONAS_ARG) }
        }
        return null
    } catch {
        return null
    }
}

export interface ModuleManagerPreset { name: string, modules: string[] }

export interface GlobalPresetsRead {
    presets: ModuleManagerPreset[]
    /** Arrays with no entry: the plugin treats them as "capture the current state". */
    empty: number
    /** Names that are empty or cut by the name rule. */
    refusedName: number
    /** Values in neither shape, or over `MM_PRESET_ENTRIES_MAX`. */
    unreadablePresets: number
    /** Both device defaults, normalised; null unless both were strings. */
    defaults: { mobile: string, desktop: string } | null
    /** Exactly one default was a string. */
    lone: boolean
    /** More than `MM_PRESETS_READ_MAX` presets were listed. */
    truncated: boolean
}

function uniqueRefs(ids: Iterable<unknown>): string[] {
    const refs = new Set<string>()
    for (const id of ids) {
        if (isRef(id)) {
            refs.add(id)
        }
    }
    return [...refs]
}

/** Shape A: an array of `{id, enabled, globalEnabled}`. Null for a non-array. */
function readShapeA(value: unknown): string[] | null | 'tooMany' {
    if (!Array.isArray(value)) {
        return null
    }
    if (value.length > MM_PRESET_ENTRIES_MAX) {
        return 'tooMany'
    }
    const ids: unknown[] = []
    for (const entry of value) {
        if (typeof entry !== 'object' || entry === null) {
            continue
        }
        if (ownValue(entry, 'globalEnabled') === true && ownValue(entry, 'enabled') !== false) {
            ids.push(ownValue(entry, 'id'))
        }
    }
    return uniqueRefs(ids)
}

/** Shape B: `{moduleStates, globalEnabledIds}`: the global ids minus the ids whose state says `enabled: false`. */
function readShapeB(value: unknown): string[] | null | 'tooMany' {
    if (!isPlainObject(value)) {
        return null
    }
    const states = ownValue(value, 'moduleStates')
    const ids = ownValue(value, 'globalEnabledIds')
    if (!isPlainObject(states) || !Array.isArray(ids)) {
        return null
    }
    if (ids.length > MM_PRESET_ENTRIES_MAX) {
        return 'tooMany'
    }
    const live: unknown[] = []
    for (const id of ids) {
        if (!isRef(id)) {
            continue
        }
        const state = ownValue(states, id)
        if (typeof state === 'object' && state !== null && ownValue(state, 'enabled') === false) {
            continue
        }
        live.push(id)
    }
    return uniqueRefs(live)
}

function defaultName(value: unknown): string | null {
    if (typeof value !== 'string') {
        return null
    }
    return normaliseAlias(value).text
}

/**
 * The presets of the `global_presets` argument (a JSON string or an object with an own `presets` object). A fork preset
 * takes the ids that are enabled and globally enabled; the ids a preset marks hidden are left out.
 */
export function readGlobalPresets(value: unknown): GlobalPresetsRead | 'absent' | 'unreadable' {
    try {
        const parsed = parseArgument(value)
        if (parsed.kind !== 'value') {
            return parsed.kind
        }
        const root = parsed.value
        if (!isPlainObject(root)) {
            return 'unreadable'
        }
        const stored = ownValue(root, 'presets')
        if (!isPlainObject(stored)) {
            return 'unreadable'
        }
        const read: GlobalPresetsRead = { presets: [], empty: 0, refusedName: 0, unreadablePresets: 0, defaults: null, lone: false, truncated: false }
        const names = Object.keys(stored)
        read.truncated = names.length > MM_PRESETS_READ_MAX
        for (const key of names.slice(0, MM_PRESETS_READ_MAX)) {
            const entry = ownValue(stored, key)
            if (Array.isArray(entry) && entry.length === 0) {
                read.empty++
                continue
            }
            const refs = readShapeA(entry) ?? readShapeB(entry)
            if (refs === null || refs === 'tooMany') {
                read.unreadablePresets++
                continue
            }
            const name = normaliseAlias(key)
            if (name.text === '' || name.cut) {
                read.refusedName++
                continue
            }
            read.presets.push({ name: name.text, modules: refs })
        }
        const mobile = defaultName(ownValue(root, 'defaultMobile'))
        const desktop = defaultName(ownValue(root, 'defaultDesktop'))
        if (mobile !== null && desktop !== null) {
            read.defaults = { mobile, desktop }
        } else {
            read.lone = mobile !== null || desktop !== null
        }
        return read
    } catch {
        return 'unreadable'
    }
}

export interface PersonaModulesRead {
    sets: { persona: string, modules: string[] }[]
    /** Values that are not arrays, or ids outside the id limits, or lists over `MM_PRESET_ENTRIES_MAX`. */
    notArray: number
}

/** The `persona_modules` argument: persona id to module ids. An empty list is not a set. */
export function readPersonaModules(value: unknown): PersonaModulesRead | 'absent' | 'unreadable' {
    try {
        const parsed = parseArgument(value)
        if (parsed.kind !== 'value') {
            return parsed.kind
        }
        const root = parsed.value
        if (!isPlainObject(root)) {
            return 'unreadable'
        }
        const read: PersonaModulesRead = { sets: [], notArray: 0 }
        for (const persona of Object.keys(root).slice(0, MM_PERSONAS_READ_MAX)) {
            const list = ownValue(root, persona)
            if (!isRef(persona) || !Array.isArray(list) || list.length > MM_PRESET_ENTRIES_MAX) {
                read.notArray++
                continue
            }
            const modules = uniqueRefs(list)
            if (modules.length > 0) {
                read.sets.push({ persona, modules })
            }
        }
        return read
    } catch {
        return 'unreadable'
    }
}

/**
 * One hidden module as listed: the fields the run and the offer judge by, and the source object, which is only copied by
 * `copyHiddenModule`. Reading it copies no body.
 */
export interface HiddenModule {
    id: string
    name: string
    namespace: string | undefined
    lowLevelAccess: boolean
    source: object
}

export interface HiddenModulesRead {
    modules: HiddenModule[]
    /** Elements that are not plain objects, carry the stub key, or have a bad id or name. */
    refused: number
    /** Valid elements over `MM_HIDDEN_MAX`. */
    tooMany: number
}

/** The hidden list of `pluginCustomStorage`. The first element per id wins. */
export function readHiddenModules(storage: unknown): HiddenModulesRead | 'absent' | 'unreadable' {
    try {
        if (typeof storage !== 'object' || storage === null) {
            return 'absent'
        }
        const list = ownValue(storage, HIDDEN_KEY)
        if (list === undefined || list === null) {
            return 'absent'
        }
        if (!Array.isArray(list)) {
            return 'unreadable'
        }
        const read: HiddenModulesRead = { modules: [], refused: 0, tooMany: 0 }
        const seen = new Set<string>()
        for (const element of list) {
            if (!isPlainObject(element) || hasModuleStubKey(element)) {
                read.refused++
                continue
            }
            const id = ownValue(element, 'id')
            const name = ownValue(element, 'name')
            if (!isRef(id) || typeof name !== 'string') {
                read.refused++
                continue
            }
            if (seen.has(id)) {
                continue
            }
            seen.add(id)
            if (read.modules.length >= MM_HIDDEN_MAX) {
                read.tooMany++
                continue
            }
            const namespace = ownValue(element, 'namespace')
            read.modules.push({
                id,
                name,
                namespace: typeof namespace === 'string' ? namespace : undefined,
                lowLevelAccess: ownValue(element, 'lowLevelAccess') === true,
                source: element,
            })
        }
        return read
    } catch {
        return 'unreadable'
    }
}

/**
 * The deep copy of a hidden module, without its own `enabled` key, and its size in JSON units; null when it cannot be
 * copied. The copy shares nothing with the source.
 */
export function copyHiddenModule(module: HiddenModule): { body: Record<string, unknown>, units: number } | null {
    try {
        const text = JSON.stringify(module.source)
        if (typeof text !== 'string') {
            return null
        }
        const body: unknown = JSON.parse(text)
        if (!isPlainObject(body) || body.id !== module.id || typeof body.name !== 'string') {
            return null
        }
        delete body.enabled
        return { body, units: text.length }
    } catch {
        return null
    }
}

function flattenName(name: string): string {
    return name.split('/').map((part) => part.trim()).filter((part) => part !== '').join(' / ')
}

/**
 * The asset folders of a module body: `absent` without the key, `unreadable` for a value that is not an object or is over
 * `MM_FOLDERS_READ_MAX`. The nesting `/` of a name becomes "Parent / Child". A folder with no member is listed only when it
 * is a leaf, so no empty intermediate parent is created. An empty name stays listed, so the planner refuses and counts it.
 */
export function readModuleManagerFolders(body: unknown): 'absent' | 'unreadable' | AssetGodFolder[] {
    try {
        if (typeof body !== 'object' || body === null) {
            return 'absent'
        }
        const value = ownValue(body, FOLDERS_KEY)
        if (value === undefined || value === null) {
            return 'absent'
        }
        if (!isPlainObject(value)) {
            return 'unreadable'
        }
        const listed = ownValue(value, '_folders')
        const stored = Array.isArray(listed) ? listed : []
        const rawMapping = ownValue(value, '_mapping')
        const mapping = isPlainObject(rawMapping) ? rawMapping : {}
        const mappingKeys = Object.keys(mapping)
        if (stored.length > MM_FOLDERS_READ_MAX || mappingKeys.length > MM_FOLDERS_READ_MAX) {
            return 'unreadable'
        }
        const byId = new Map<string, { name: string, order: number }>()
        for (const entry of stored) {
            if (typeof entry !== 'object' || entry === null) {
                continue
            }
            const id = ownValue(entry, 'id')
            const name = ownValue(entry, 'name')
            if (typeof id !== 'string' || id === '' || typeof name !== 'string' || byId.has(id)) {
                continue
            }
            const order = ownValue(entry, 'order')
            byId.set(id, { name: flattenName(name), order: typeof order === 'number' && Number.isFinite(order) ? order : 0 })
        }
        const sorted = [...byId.entries()].sort((a, b) => a[1].order - b[1].order)
        const members = new Map<string, string[]>()
        for (const asset of mappingKeys) {
            const target = ownValue(mapping, asset)
            if (typeof target === 'string' && byId.has(target)) {
                const list = members.get(target)
                if (list === undefined) {
                    members.set(target, [asset])
                } else {
                    list.push(asset)
                }
            }
        }
        const paths = sorted.map(([, folder]) => folder.name)
        const folders: AssetGodFolder[] = []
        for (const [id, folder] of sorted) {
            const own = members.get(id) ?? []
            const hasChild = folder.name !== '' && paths.some((path) => path.startsWith(folder.name + ' / '))
            if (own.length > 0 || !hasChild) {
                folders.push({ name: folder.name, members: own })
            }
        }
        return folders
    } catch {
        return 'unreadable'
    }
}
