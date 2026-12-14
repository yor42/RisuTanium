// The plugin display names of `risutaniumPluginMeta`: `{ v: 1, aliases: [{ name, alias }] }`, keyed by the plugin's real
// name. A fork-only field of the config root. It never enters a settings-only `.rtb`, and rides in the `.bin` and the full
// `.rtb` as an unknown root key (the field has no unit type, format bump or load default). It is not stored on the plugin
// entry, because the update path rebuilds entries.
//
// Standing rules:
// - v1 is frozen once merged. Later builds read every earlier `v`, upgrading in memory with no eager rewrite.
// - An unreadable value (a shape this build does not accept) is read as no aliases and never overwritten. User writers
//   return 'unreadable' and the caller announces it once (`announcePluginMetaUnreadable`).
// - Strict readability is the reversible direction: a shape v1 refuses can later gain meaning, a shape v1 accepts cannot be
//   withdrawn. There is no extension slot: an unknown key anywhere makes the whole value unreadable, and any new per-plugin
//   item is a `v` bump.
// - This build's asset sweep does not collect paths from this field. A later `v` that carries asset paths needs a
//   requirement token or must keep asset paths out of the field.
// - The validator accepts exactly what the normaliser produces: every write builds a new root from new entry objects and
//   goes through `commitPluginMeta`, which runs the reader's own validation on the candidate and refuses to assign a value
//   this reader would call unreadable. A write never mutates the stored value.
//
// The name rule (`isAlias`, `normaliseAlias`) is also consumed by the frozen module preset format (`process/modulePresets.ts`).
// Every write assigns through the reactive host (`DBState.db`), never a snapshot copy, and the root is created only by a
// write that changes something.

import { language } from '../../lang'

export const ALIAS_MAX = 50

/**
 * The whitespace the edge rule knows, as a literal set: the code points `String.prototype.trim` strips today. The frozen
 * rule never depends on the engine's own trim, so a later engine cannot change which values v1 accepts.
 */
const ALIAS_SPACE: ReadonlySet<number> = new Set([
    0x0009, 0x000A, 0x000B, 0x000C, 0x000D, 0x0020, 0x00A0, 0x1680,
    0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200A,
    0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF,
])

export interface PluginAlias { name: string, alias: string }
export interface PluginMetaV1 { v: 1, aliases: PluginAlias[] }
export interface PluginMetaHost {
    risutaniumPluginMeta?: unknown
    plugins?: ReadonlyArray<{ name?: unknown } | null | undefined>
}
export type PluginMetaRead = { kind: 'absent' } | { kind: 'readable', value: PluginMetaV1 } | { kind: 'unreadable' }
export type PluginAliasWrite = 'written' | 'unchanged' | 'unreadable' | 'gone' | 'invalid'
export type PluginAliasIndex = { kind: 'unreadable' } | { kind: 'readable', aliases: ReadonlyMap<string, string> }

const ROOT_KEYS: ReadonlySet<string> = new Set(['v', 'aliases'])
const ENTRY_KEYS: ReadonlySet<string> = new Set(['name', 'alias'])
const CONTROL = /\p{Cc}/u
const CONTROL_ALL = /\p{Cc}/gu
/** Bidirectional embedding, override and isolate controls: U+202A-202E and U+2066-2069. */
const BIDI_ALL = /[\u202A-\u202E\u2066-\u2069]/g
const BIDI = /[\u202A-\u202E\u2066-\u2069]/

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

/** The v1 alias rule: 1 to `ALIAS_MAX` UTF-16 units, no control or bidi control, no edge whitespace. */
export function isAlias(text: unknown): text is string {
    if (typeof text !== 'string' || text.length < 1 || text.length > ALIAS_MAX) {
        return false
    }
    if (CONTROL.test(text) || BIDI.test(text)) {
        return false
    }
    return !ALIAS_SPACE.has(text.charCodeAt(0)) && !ALIAS_SPACE.has(text.charCodeAt(text.length - 1))
}

function trimAlias(text: string): string {
    let start = 0
    let end = text.length
    while (start < end && ALIAS_SPACE.has(text.charCodeAt(start))) {
        start++
    }
    while (end > start && ALIAS_SPACE.has(text.charCodeAt(end - 1))) {
        end--
    }
    return text.slice(start, end)
}

/**
 * Turns typed text into a storable alias. Every control character becomes a space, bidi controls are removed, the edges are
 * trimmed, the text is cut to `ALIAS_MAX` units without splitting a surrogate pair and trimmed again (the cut can expose a
 * space). '' means clear. The output is '' or passes `isAlias`, and normalising it again changes nothing. `cut` is true
 * when the cleaned text was longer than the cap.
 */
export function normaliseAlias(text: string): { text: string, cut: boolean } {
    const cleaned = trimAlias(text.replace(CONTROL_ALL, ' ').replace(BIDI_ALL, ''))
    if (cleaned.length <= ALIAS_MAX) {
        return { text: cleaned, cut: false }
    }
    let end = ALIAS_MAX
    const before = cleaned.charCodeAt(end - 1)
    const after = cleaned.charCodeAt(end)
    if (before >= 0xD800 && before <= 0xDBFF && after >= 0xDC00 && after <= 0xDFFF) {
        end -= 1
    }
    return { text: trimAlias(cleaned.slice(0, end)), cut: true }
}

type Inspected = { kind: 'absent' } | { kind: 'unreadable' } | { kind: 'readable', value: PluginMetaV1, aliases: PluginAlias[] }

/** One validation pass. The root's `aliases` is read once and returned, so a caller never re-reads it through a proxy. */
function inspect(value: unknown): Inspected {
    if (value === null || value === undefined) {
        return { kind: 'absent' }
    }
    if (!isPlainObject(value) || !hasOnlyKeys(value, ROOT_KEYS) || value.v !== 1 || !Object.hasOwn(value, 'aliases')) {
        return { kind: 'unreadable' }
    }
    const aliases = value.aliases
    if (!Array.isArray(aliases)) {
        return { kind: 'unreadable' }
    }
    const seen = new Set<string>()
    for (const entry of aliases) {
        if (!isPlainObject(entry) || !hasOnlyKeys(entry, ENTRY_KEYS) || !Object.hasOwn(entry, 'name') || !Object.hasOwn(entry, 'alias')) {
            return { kind: 'unreadable' }
        }
        const name = entry.name
        if (typeof name !== 'string' || name === '' || seen.has(name) || !isAlias(entry.alias)) {
            return { kind: 'unreadable' }
        }
        seen.add(name)
    }
    return { kind: 'readable', value: value as unknown as PluginMetaV1, aliases: aliases as PluginAlias[] }
}

/**
 * Reads the stored value. `null` and `undefined` are absent. A readable result is the live object: callers treat it as
 * read-only and write only through the writers below. Orphan names (no such plugin installed) stay readable.
 */
export function readPluginMeta(value: unknown): PluginMetaRead {
    const read = inspect(value)
    return read.kind === 'readable' ? { kind: 'readable', value: read.value } : read
}

/** One validation, then lookups by name. An absent value is readable and empty. */
export function pluginAliasIndex(host: PluginMetaHost): PluginAliasIndex {
    const read = inspect(host.risutaniumPluginMeta)
    if (read.kind === 'unreadable') {
        return read
    }
    const aliases = new Map<string, string>()
    if (read.kind === 'readable') {
        for (const entry of read.aliases) {
            aliases.set(entry.name, entry.alias)
        }
    }
    return { kind: 'readable', aliases }
}

/** The alias stored for `name`, or undefined when the value is absent, unreadable or has none. */
export function pluginAliasOf(host: PluginMetaHost, name: string): string | undefined {
    const index = pluginAliasIndex(host)
    return index.kind === 'readable' ? index.aliases.get(name) : undefined
}

/**
 * The label a list shows: the alias, else the plugin's own display name, else its name. An unreadable value is no aliases.
 * Prompts that name what a file or plugin claims to be keep `plugin.name` and do not use this.
 */
export function pluginLabel(plugin: { name: string, displayName?: string }, index: PluginAliasIndex): string {
    const alias = index.kind === 'readable' ? index.aliases.get(plugin.name) : undefined
    return alias ?? (plugin.displayName || plugin.name)
}

/** The names of the plugins the host lists now. */
export function livePluginNames(host: PluginMetaHost): Set<string> {
    const names = new Set<string>()
    if (!Array.isArray(host.plugins)) {
        return names
    }
    for (const plugin of host.plugins) {
        const name = typeof plugin === 'object' && plugin !== null ? plugin.name : undefined
        if (typeof name === 'string' && name !== '') {
            names.add(name)
        }
    }
    return names
}

/**
 * Validates `candidate` with the reader's own rules and assigns it to the host only when it is readable. A refused
 * candidate assigns nothing. This is the only place the field is assigned, so no writer can store an unreadable value.
 */
export function commitPluginMeta(host: PluginMetaHost, candidate: unknown): 'written' | 'invalid' {
    if (inspect(candidate).kind !== 'readable') {
        return 'invalid'
    }
    host.risutaniumPluginMeta = candidate
    return 'written'
}

function sameList(left: readonly PluginAlias[], right: readonly PluginAlias[]): boolean {
    return left.length === right.length && left.every((entry, at) => entry.name === right[at].name && entry.alias === right[at].alias)
}

/**
 * Runs `edit` on a copy of the alias list (new entry objects: the live value is never mutated), drops orphan names, and
 * commits one new root when the list changed. An unreadable value returns 'unreadable' without invoking `edit`; an absent
 * field stays absent unless the edit leaves an alias.
 */
export function editPluginAliases(host: PluginMetaHost, edit: (aliases: PluginAlias[]) => void): 'written' | 'unchanged' | 'unreadable' | 'invalid' {
    const read = inspect(host.risutaniumPluginMeta)
    if (read.kind === 'unreadable') {
        return 'unreadable'
    }
    const before: readonly PluginAlias[] = read.kind === 'readable' ? read.aliases : []
    const copy = before.map((entry) => ({ name: entry.name, alias: entry.alias }))
    edit(copy)
    const live = livePluginNames(host)
    const next = copy.filter((entry) => live.has(entry.name))
    if (sameList(before, next)) {
        return 'unchanged'
    }
    return commitPluginMeta(host, { v: 1, aliases: next })
}

/** Sets or clears (with '' after normalising) the alias of the plugin `name`. 'gone' when no such plugin is listed. */
export function setPluginAlias(host: PluginMetaHost, name: string, text: string): PluginAliasWrite {
    if (typeof name !== 'string' || name === '') {
        return 'invalid'
    }
    if (inspect(host.risutaniumPluginMeta).kind === 'unreadable') {
        return 'unreadable'
    }
    if (!livePluginNames(host).has(name)) {
        return 'gone'
    }
    const { text: alias } = normaliseAlias(text)
    return editPluginAliases(host, (list) => {
        const at = list.findIndex((entry) => entry.name === name)
        if (alias === '') {
            if (at >= 0) {
                list.splice(at, 1)
            }
        } else if (at >= 0) {
            list[at].alias = alias
        } else {
            list.push({ name, alias })
        }
    })
}

/**
 * Takes the alias of a plugin that was just removed from the list, for the removal record. Nothing is taken while any
 * remaining live entry still carries that name (a duplicate name keeps its alias). Returns the alias taken, or null.
 */
export function takeAlias(host: PluginMetaHost, name: string): string | null {
    if (typeof name !== 'string' || name === '' || livePluginNames(host).has(name)) {
        return null
    }
    let taken: string | null = null
    editPluginAliases(host, (list) => {
        const at = list.findIndex((entry) => entry.name === name)
        if (at >= 0) {
            taken = list[at].alias
            list.splice(at, 1)
        }
    })
    return taken
}

/**
 * Puts a taken alias back for a restored plugin, unless an alias for that name was set meanwhile. 'gone' when the plugin is
 * not listed again.
 */
export function restoreAlias(host: PluginMetaHost, name: string, alias: string): PluginAliasWrite {
    if (typeof name !== 'string' || name === '' || !isAlias(alias)) {
        return 'invalid'
    }
    if (inspect(host.risutaniumPluginMeta).kind === 'unreadable') {
        return 'unreadable'
    }
    if (!livePluginNames(host).has(name)) {
        return 'gone'
    }
    return editPluginAliases(host, (list) => {
        if (!list.some((entry) => entry.name === name)) {
            list.push({ name, alias })
        }
    })
}

/** Tells the user, once per user action, that the stored display names use a format this version can't edit. */
export function announcePluginMetaUnreadable(): void {
    // The alert layer is loaded on demand: the removal and list code that imports this module stays free of it.
    void import('../alert').then(({ alertNormal }) => alertNormal(language.pluginMetaUnreadable))
}
