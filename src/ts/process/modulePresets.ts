// The module presets of `risutaniumModulePresets`: `{ v: 1, presets: [{ name, modules }], defaultMobile?, defaultDesktop? }`.
// A fork-only field of the config root. It never enters a settings-only `.rtb`, and rides in the `.bin` and the full `.rtb`
// as an unknown root key (the field has no unit type, format bump or load default). A module ref is what
// `matchesModuleRef` reads: a module id or a non-empty namespace.
//
// Standing rules (the rules of `src/ts/plugins/pluginMeta.ts`, applied to this field):
// - v1 is frozen once merged. Later builds read every earlier `v`, upgrading in memory with no eager rewrite.
// - An unreadable value (a shape this build does not accept) is kept and never overwritten. Writers return 'unreadable'
//   without editing, and apply reads it as no presets.
// - Strict readability is the reversible direction: a shape v1 refuses can later gain meaning, a shape v1 accepts cannot be
//   withdrawn. There is no extension slot: an unknown key anywhere makes the whole value unreadable.
// - No asset paths live in this field. A later `v` that carries asset paths needs a requirement token or must keep asset
//   paths out of the field.
// - Only `commitModulePresets` assigns the field, and it refuses any candidate the reader itself calls unreadable. Every
//   write builds a new root from new preset objects and never mutates the stored value.
//
// The reader compares names exactly; the writers fold case (`toLowerCase`) to refuse a name that differs only by case, so a
// later engine's case tables cannot change which stored values v1 accepts. The name rule is the frozen alias rule of
// `pluginMeta.ts`.

import { isAlias, normaliseAlias } from '../plugins/pluginMeta'
import { matchesModuleRef, type ModuleRefShape } from './moduleRefs'

export const MODULE_PRESET_MAX = 100
export const MODULE_REF_MAX_UNITS = 1024
export const MODULE_PRESET_REFS_MAX = 2000

export interface ModulePreset { name: string, modules: string[] }
export interface ModulePresetsV1 {
    v: 1
    presets: ModulePreset[]
    defaultMobile?: string
    defaultDesktop?: string
}
export interface ModulePresetsHost {
    risutaniumModulePresets?: unknown
    enabledModules: string[]
    modules: ReadonlyArray<ModuleRefShape>
}
export type ModulePresetsRead = { kind: 'absent' } | { kind: 'readable', value: ModulePresetsV1 } | { kind: 'unreadable' }
export type ModulePresetWrite = 'written' | 'unchanged' | 'unreadable' | 'invalid' | 'gone' | 'exists' | 'full' | 'tooMany'
export type ModulePresetApply =
    | { kind: 'unreadable' }
    | { kind: 'gone' }
    | { kind: 'unchanged', missing: number }
    | { kind: 'applied', before: string[], after: string[], missing: number }
export type DefaultKind = 'mobile' | 'desktop'

const ROOT_KEYS: ReadonlySet<string> = new Set(['v', 'presets', 'defaultMobile', 'defaultDesktop'])
const PRESET_KEYS: ReadonlySet<string> = new Set(['name', 'modules'])

/** A plain object or a null-prototype object. A Svelte state proxy reports its target's prototype, so it passes. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false
    }
    const proto = Object.getPrototypeOf(value)
    return proto === Object.prototype || proto === null
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: ReadonlySet<string>): boolean {
    for (const key of Object.keys(value)) {
        if (!allowed.has(key)) {
            return false
        }
    }
    return true
}

function isRef(text: unknown): text is string {
    return typeof text === 'string' && text.length >= 1 && text.length <= MODULE_REF_MAX_UNITS
}

type Readable = {
    kind: 'readable'
    value: ModulePresetsV1
    presets: ModulePreset[]
    defaultMobile?: string
    defaultDesktop?: string
}
type Inspected = { kind: 'absent' } | { kind: 'unreadable' } | Readable

/** One validation pass. The root's `presets` is read once and returned, so a caller never re-reads it through a proxy. */
function inspect(value: unknown): Inspected {
    if (value === null || value === undefined) {
        return { kind: 'absent' }
    }
    if (!isPlainObject(value) || !hasOnlyKeys(value, ROOT_KEYS) || value.v !== 1 || !Object.hasOwn(value, 'presets')) {
        return { kind: 'unreadable' }
    }
    const presets = value.presets
    if (!Array.isArray(presets) || presets.length > MODULE_PRESET_MAX) {
        return { kind: 'unreadable' }
    }
    const names = new Set<string>()
    for (const entry of presets) {
        if (!isPlainObject(entry) || !hasOnlyKeys(entry, PRESET_KEYS) || !Object.hasOwn(entry, 'name') || !Object.hasOwn(entry, 'modules')) {
            return { kind: 'unreadable' }
        }
        const name = entry.name
        const modules = entry.modules
        if (!isAlias(name) || names.has(name) || !Array.isArray(modules) || modules.length > MODULE_PRESET_REFS_MAX) {
            return { kind: 'unreadable' }
        }
        names.add(name)
        const refs = new Set<string>()
        for (const ref of modules) {
            if (!isRef(ref) || refs.has(ref)) {
                return { kind: 'unreadable' }
            }
            refs.add(ref)
        }
    }
    const result: Readable = { kind: 'readable', value: value as unknown as ModulePresetsV1, presets: presets as ModulePreset[] }
    for (const key of ['defaultMobile', 'defaultDesktop'] as const) {
        if (Object.hasOwn(value, key)) {
            const target = value[key]
            if (typeof target !== 'string' || !names.has(target)) {
                return { kind: 'unreadable' }
            }
            result[key] = target
        }
    }
    return result
}

/**
 * Reads the stored value. `null` and `undefined` are absent. A readable result is the live object: callers treat it as
 * read-only and write only through the writers below.
 */
export function readModulePresets(value: unknown): ModulePresetsRead {
    const read = inspect(value)
    return read.kind === 'readable' ? { kind: 'readable', value: read.value } : read
}

/**
 * Validates `candidate` with the reader's own rules and assigns it to the host only when it is readable. A refused
 * candidate assigns nothing. This is the only place the field is assigned, so no writer can store an unreadable value.
 */
export function commitModulePresets(host: { risutaniumModulePresets?: unknown }, candidate: unknown): 'written' | 'invalid' {
    if (inspect(candidate).kind !== 'readable') {
        return 'invalid'
    }
    host.risutaniumModulePresets = candidate
    return 'written'
}

function newRoot(presets: ModulePreset[], defaultMobile: string | undefined, defaultDesktop: string | undefined): ModulePresetsV1 {
    const root: ModulePresetsV1 = { v: 1, presets }
    if (defaultMobile !== undefined) {
        root.defaultMobile = defaultMobile
    }
    if (defaultDesktop !== undefined) {
        root.defaultDesktop = defaultDesktop
    }
    return root
}

function copyPresets(presets: readonly ModulePreset[]): ModulePreset[] {
    return presets.map((preset) => ({ name: preset.name, modules: [...preset.modules] }))
}

function sameRoot(read: Inspected, next: ModulePresetsV1): boolean {
    if (read.kind !== 'readable') {
        return next.presets.length === 0 && next.defaultMobile === undefined && next.defaultDesktop === undefined
    }
    return read.defaultMobile === next.defaultMobile
        && read.defaultDesktop === next.defaultDesktop
        && read.presets.length === next.presets.length
        && read.presets.every((preset, at) => {
            const other = next.presets[at]
            return preset.name === other.name
                && preset.modules.length === other.modules.length
                && preset.modules.every((ref, index) => ref === other.modules[index])
        })
}

/** Commits `next` only when it differs from what is stored. */
function commitIfChanged(host: { risutaniumModulePresets?: unknown }, read: Inspected, next: ModulePresetsV1): 'written' | 'unchanged' | 'invalid' {
    if (sameRoot(read, next)) {
        return 'unchanged'
    }
    return commitModulePresets(host, next)
}

function findExact(presets: readonly ModulePreset[], name: string): number {
    return presets.findIndex((preset) => preset.name === name)
}

/** Exact match first, else the first entry in array order whose lower-cased name equals the query's. */
function findFolded(presets: readonly ModulePreset[], name: string): number {
    const exact = findExact(presets, name)
    if (exact >= 0) {
        return exact
    }
    const folded = name.toLowerCase()
    return presets.findIndex((preset) => preset.name.toLowerCase() === folded)
}

function stateOf(read: Inspected): Readable | null {
    return read.kind === 'readable' ? read : null
}

/** Live refs a preset may store: strings of 1 to `MODULE_REF_MAX_UNITS` units, first occurrence kept, order kept. */
function liveRefs(enabled: unknown): string[] {
    const refs: string[] = []
    if (!Array.isArray(enabled)) {
        return refs
    }
    const seen = new Set<string>()
    for (const entry of enabled) {
        if (isRef(entry) && !seen.has(entry)) {
            seen.add(entry)
            refs.push(entry)
        }
    }
    return refs
}

/**
 * Saves the host's enabled set as preset `typed` (normalised by the frozen name rule). 'exists' when a name equal without
 * regard to case is stored and `overwrite` is false; an overwrite keeps the stored name, its casing and position and
 * replaces `modules`. Defaults are untouched.
 */
export function savePreset(host: ModulePresetsHost, typed: string, overwrite: boolean): ModulePresetWrite {
    const read = inspect(host.risutaniumModulePresets)
    if (read.kind === 'unreadable') {
        return 'unreadable'
    }
    const name = normaliseAlias(typed).text
    if (name === '') {
        return 'invalid'
    }
    const modules = liveRefs(host.enabledModules)
    if (modules.length > MODULE_PRESET_REFS_MAX) {
        return 'tooMany'
    }
    const state = stateOf(read)
    const presets = copyPresets(state ? state.presets : [])
    const at = findFolded(presets, name)
    if (at >= 0) {
        if (!overwrite) {
            return 'exists'
        }
        presets[at].modules = modules
    } else {
        if (presets.length >= MODULE_PRESET_MAX) {
            return 'full'
        }
        presets.push({ name, modules })
    }
    return commitIfChanged(host, read, newRoot(presets, state?.defaultMobile, state?.defaultDesktop))
}

/** Renames the preset `from` (an exact stored name) and moves each default that named it. */
export function renamePreset(host: ModulePresetsHost, from: string, typed: string): ModulePresetWrite {
    const read = inspect(host.risutaniumModulePresets)
    if (read.kind === 'unreadable') {
        return 'unreadable'
    }
    const state = stateOf(read)
    const presets = copyPresets(state ? state.presets : [])
    const at = findExact(presets, from)
    if (at < 0) {
        return 'gone'
    }
    const name = normaliseAlias(typed).text
    if (name === '') {
        return 'invalid'
    }
    const folded = name.toLowerCase()
    if (presets.some((preset, index) => index !== at && preset.name.toLowerCase() === folded)) {
        return 'exists'
    }
    presets[at].name = name
    const mobile = state?.defaultMobile === from ? name : state?.defaultMobile
    const desktop = state?.defaultDesktop === from ? name : state?.defaultDesktop
    return commitIfChanged(host, read, newRoot(presets, mobile, desktop))
}

/** Deletes the preset `name` (exact) and drops each default that named it, in one commit. */
export function deletePreset(host: ModulePresetsHost, name: string): ModulePresetWrite {
    const read = inspect(host.risutaniumModulePresets)
    if (read.kind === 'unreadable') {
        return 'unreadable'
    }
    const state = stateOf(read)
    const presets = copyPresets(state ? state.presets : [])
    const at = findExact(presets, name)
    if (at < 0) {
        return 'gone'
    }
    presets.splice(at, 1)
    const mobile = state?.defaultMobile === name ? undefined : state?.defaultMobile
    const desktop = state?.defaultDesktop === name ? undefined : state?.defaultDesktop
    return commitIfChanged(host, read, newRoot(presets, mobile, desktop))
}

/** Which defaults name the preset `name`, for the delete confirm. An absent or unreadable value names none. */
export function defaultsNaming(host: { risutaniumModulePresets?: unknown }, name: string): { mobile: boolean, desktop: boolean } {
    const read = inspect(host.risutaniumModulePresets)
    if (read.kind !== 'readable') {
        return { mobile: false, desktop: false }
    }
    return { mobile: read.defaultMobile === name, desktop: read.defaultDesktop === name }
}

/** Sets the default of one device kind to the stored preset `name` (exact), or removes it with null. */
export function setDefault(host: ModulePresetsHost, kind: DefaultKind, name: string | null): ModulePresetWrite {
    const read = inspect(host.risutaniumModulePresets)
    if (read.kind === 'unreadable') {
        return 'unreadable'
    }
    const state = stateOf(read)
    const presets = copyPresets(state ? state.presets : [])
    if (name !== null && findExact(presets, name) < 0) {
        return 'gone'
    }
    const target = name === null ? undefined : name
    const mobile = kind === 'mobile' ? target : state?.defaultMobile
    const desktop = kind === 'desktop' ? target : state?.defaultDesktop
    return commitIfChanged(host, read, newRoot(presets, mobile, desktop))
}

/**
 * The preset's refs, in preset order, that match at least one module of the host, and the count of the others. A stub
 * module counts as installed: it keeps its `id` and `namespace`.
 */
export function installedRefs(host: { modules: ReadonlyArray<ModuleRefShape> }, preset: { modules: readonly string[] }): { refs: string[], missing: number } {
    const refs: string[] = []
    for (const ref of preset.modules) {
        const one: ReadonlySet<string> = new Set([ref])
        if (host.modules.some((module) => matchesModuleRef(module, one))) {
            refs.push(ref)
        }
    }
    return { refs, missing: preset.modules.length - refs.length }
}

/** Equal as sets: order and duplicates are ignored. */
export function sameModuleSet(left: readonly string[], right: readonly string[]): boolean {
    const a = new Set(left)
    const b = new Set(right)
    if (a.size !== b.size) {
        return false
    }
    for (const ref of a) {
        if (!b.has(ref)) {
            return false
        }
    }
    return true
}

function liveList(host: { enabledModules: string[] }): string[] {
    return Array.isArray(host.enabledModules) ? host.enabledModules : []
}

/**
 * Replaces `enabledModules` with the preset's installed refs. Writes a new array only when the result is not set-equal to
 * the live list; never edits the preset. 'gone' when no stored preset has the name.
 */
export function applyModulePreset(host: ModulePresetsHost, name: string): ModulePresetApply {
    const read = inspect(host.risutaniumModulePresets)
    if (read.kind === 'unreadable') {
        return { kind: 'unreadable' }
    }
    const state = stateOf(read)
    const at = state ? findFolded(state.presets, name) : -1
    if (!state || at < 0) {
        return { kind: 'gone' }
    }
    const { refs, missing } = installedRefs(host, state.presets[at])
    const live = liveList(host)
    if (sameModuleSet(live, refs)) {
        return { kind: 'unchanged', missing }
    }
    const before = [...live]
    host.enabledModules = refs
    return { kind: 'applied', before, after: [...refs], missing }
}

/**
 * The list the boot step writes, or null when nothing is to be written: no stored presets, an unreadable value, no default
 * for this device kind, or a result set-equal to the live list. Pure.
 */
export function bootModulePresetResult(host: ModulePresetsHost, mobile: boolean): string[] | null {
    const read = inspect(host.risutaniumModulePresets)
    if (read.kind !== 'readable') {
        return null
    }
    const target = mobile ? read.defaultMobile : read.defaultDesktop
    if (target === undefined) {
        return null
    }
    const at = findExact(read.presets, target)
    if (at < 0) {
        return null
    }
    const { refs } = installedRefs(host, read.presets[at])
    return sameModuleSet(liveList(host), refs) ? null : refs
}

export interface ModulePresetCandidate { name: string, modules: readonly string[] }
export interface ModulePresetDefaults { mobile: string, desktop: string }
export interface ModulePresetDefaultSet { kind: DefaultKind, name: string }
export interface ModulePresetImportPlan {
    /** The stored root is unreadable: nothing is planned and nothing may be written. */
    unreadable: boolean
    /** New presets, in candidate order. */
    write: ModulePreset[]
    /** Candidates whose name equals a stored name without regard to case. */
    kept: number
    /** Candidates whose name equals an earlier written candidate's without regard to case. */
    duplicate: number
    /** Candidates refused because the field holds `MODULE_PRESET_MAX` presets. */
    full: number
    /** Candidates over `MODULE_PRESET_REFS_MAX` refs. */
    tooMany: number
    /** Candidates whose name the frozen name rule refuses. */
    invalid: number
    defaultsSet: ModulePresetDefaultSet[]
    /** Defaults the fork already has. */
    defaultsKept: number
    /** Defaults whose preset was not written in this call. */
    notCopied: number
}
export interface ModulePresetImportResult extends Omit<ModulePresetImportPlan, 'write' | 'unreadable'> {
    status: 'written' | 'unchanged' | 'unreadable' | 'invalid'
    /** The presets as stored, for Undo to compare against. Empty unless the status is 'written'. */
    written: ModulePreset[]
}

function planFrom(read: Inspected, candidates: readonly ModulePresetCandidate[], defaults: ModulePresetDefaults | null): ModulePresetImportPlan {
    const plan: ModulePresetImportPlan = { unreadable: false, write: [], kept: 0, duplicate: 0, full: 0, tooMany: 0, invalid: 0, defaultsSet: [], defaultsKept: 0, notCopied: 0 }
    if (read.kind === 'unreadable') {
        plan.unreadable = true
        return plan
    }
    const state = stateOf(read)
    const stored = state ? state.presets : []
    const storedFolded = new Set(stored.map((entry) => entry.name.toLowerCase()))
    const writtenFolded = new Set<string>()
    for (const candidate of candidates) {
        if (!isAlias(candidate.name)) {
            plan.invalid++
            continue
        }
        const folded = candidate.name.toLowerCase()
        if (storedFolded.has(folded)) {
            plan.kept++
        } else if (writtenFolded.has(folded)) {
            plan.duplicate++
        } else if (stored.length + plan.write.length >= MODULE_PRESET_MAX) {
            plan.full++
        } else {
            const modules = liveRefs(candidate.modules)
            if (modules.length > MODULE_PRESET_REFS_MAX) {
                plan.tooMany++
            } else {
                writtenFolded.add(folded)
                plan.write.push({ name: candidate.name, modules })
            }
        }
    }
    if (defaults) {
        for (const kind of ['mobile', 'desktop'] as const) {
            const have = kind === 'mobile' ? state?.defaultMobile : state?.defaultDesktop
            const name = defaults[kind]
            if (have !== undefined) {
                plan.defaultsKept++
            } else if (plan.write.some((entry) => entry.name === name)) {
                plan.defaultsSet.push({ kind, name })
            } else {
                plan.notCopied++
            }
        }
    }
    return plan
}

/** What `importModulePresets` would do now. Writes nothing. */
export function planModulePresetImport(host: { risutaniumModulePresets?: unknown }, candidates: readonly ModulePresetCandidate[], defaults: ModulePresetDefaults | null): ModulePresetImportPlan {
    return planFrom(inspect(host.risutaniumModulePresets), candidates, defaults)
}

/**
 * Adds the candidates the plan accepts, in one commit, with the plan's defaults. A fork preset or default always wins; an
 * unreadable root is left alone. The status 'written' is the only one that leaves `written` and `defaultsSet` filled.
 */
export function importModulePresets(host: { risutaniumModulePresets?: unknown }, candidates: readonly ModulePresetCandidate[], defaults: ModulePresetDefaults | null): ModulePresetImportResult {
    const read = inspect(host.risutaniumModulePresets)
    const { unreadable, write, ...counts } = planFrom(read, candidates, defaults)
    const result: ModulePresetImportResult = { ...counts, status: 'unchanged', written: [] }
    if (unreadable) {
        result.status = 'unreadable'
        result.defaultsSet = []
        return result
    }
    if (write.length === 0 && counts.defaultsSet.length === 0) {
        return result
    }
    const state = stateOf(read)
    const presets = copyPresets(state ? state.presets : [])
    for (const entry of write) {
        presets.push({ name: entry.name, modules: [...entry.modules] })
    }
    let mobile = state?.defaultMobile
    let desktop = state?.defaultDesktop
    for (const set of counts.defaultsSet) {
        if (set.kind === 'mobile') {
            mobile = set.name
        } else {
            desktop = set.name
        }
    }
    result.status = commitIfChanged(host, read, newRoot(presets, mobile, desktop))
    if (result.status === 'written') {
        result.written = write.map((entry) => ({ name: entry.name, modules: [...entry.modules] }))
    } else {
        result.defaultsSet = []
    }
    return result
}

/**
 * Undo of `importModulePresets`: removes each written preset whose exact name still holds the written refs in the same order,
 * and clears each recorded default that still names its recorded preset, whether or not that preset was removed. A default
 * that names a removed preset is cleared too, because a default must name an existing preset. `kept` names the written
 * presets still stored but edited. An unreadable root is left alone.
 */
export function removeImportedModulePresets(host: { risutaniumModulePresets?: unknown }, written: readonly ModulePreset[], defaultsSet: readonly ModulePresetDefaultSet[]): { status: 'written' | 'unchanged' | 'unreadable' | 'invalid', kept: string[], removed: string[] } {
    const read = inspect(host.risutaniumModulePresets)
    if (read.kind === 'unreadable') {
        return { status: 'unreadable', kept: written.map((entry) => entry.name), removed: [] }
    }
    const state = stateOf(read)
    if (!state) {
        return { status: 'unchanged', kept: [], removed: [] }
    }
    const presets = copyPresets(state.presets)
    const kept: string[] = []
    const removed: string[] = []
    for (const entry of written) {
        const at = findExact(presets, entry.name)
        if (at < 0) {
            continue
        }
        const now = presets[at].modules
        if (now.length === entry.modules.length && now.every((ref, index) => ref === entry.modules[index])) {
            presets.splice(at, 1)
            removed.push(entry.name)
        } else {
            kept.push(entry.name)
        }
    }
    let mobile = state.defaultMobile
    let desktop = state.defaultDesktop
    for (const set of defaultsSet) {
        if (set.kind === 'mobile' && mobile === set.name) {
            mobile = undefined
        } else if (set.kind === 'desktop' && desktop === set.name) {
            desktop = undefined
        }
    }
    if (mobile !== undefined && findExact(presets, mobile) < 0) {
        mobile = undefined
    }
    if (desktop !== undefined && findExact(presets, desktop) < 0) {
        desktop = undefined
    }
    return { status: commitIfChanged(host, read, newRoot(presets, mobile, desktop)), kept, removed }
}
