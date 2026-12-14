import { editPluginAliases, normaliseAlias, pluginAliasIndex } from '../plugins/pluginMeta'
import type { PluginMetaHost } from '../plugins/pluginMeta'

/**
 * The pure cores of the plugin-manager display-name import: reading the `alias` of each plugin entry and planning or writing
 * it into the fork's own `risutaniumPluginMeta`. Only `entry.alias` is read: no key of any plugin entry, of
 * `pluginCustomStorage` or of any `realArg` is written or deleted. The fork's own alias always wins, and plugin-manager's
 * `displayOrder` is left in place and never imported.
 */

export interface AliasText { text: string, cut: boolean }

/** `name` to its normalised alias; an alias that normalises to nothing is not in the map. */
export type PluginManagerAliases = ReadonlyMap<string, AliasText>

export interface AliasPlan {
    /** The meta root is unreadable: nothing can be imported and nothing is written. */
    unreadable: boolean
    /** `[name, alias]` for every plugin that is listed, has no fork alias and whose alias differs from its default label. */
    write: [string, string][]
    /** Names whose fork alias is present. */
    kept: number
    /** Names no listed plugin carries. */
    gone: number
    /** Written aliases that were cut to the cap. */
    shortened: number
}

export interface AliasApplied {
    status: 'written' | 'unchanged' | 'unreadable' | 'invalid'
    /** `[name, alias as stored]`: the value Undo compares against. */
    written: [string, string][]
    kept: number
    gone: number
    shortened: number
}

/**
 * The aliases the entries carry. The first entry per name wins; an entry whose `name` is not a non-empty string, or whose own
 * `alias` is not a string or normalises to '', is skipped. The `alias` is read as an own data property only.
 */
export function readPluginManagerAliases(plugins: ReadonlyArray<unknown> | null | undefined): PluginManagerAliases {
    const found = new Map<string, AliasText>()
    const seen = new Set<string>()
    if (!Array.isArray(plugins)) {
        return found
    }
    for (const entry of plugins) {
        if (typeof entry !== 'object' || entry === null) {
            continue
        }
        const name = Object.getOwnPropertyDescriptor(entry, 'name')?.value
        if (typeof name !== 'string' || name === '' || seen.has(name)) {
            continue
        }
        seen.add(name)
        const alias = Object.getOwnPropertyDescriptor(entry, 'alias')?.value
        if (typeof alias !== 'string') {
            continue
        }
        const normalised = normaliseAlias(alias)
        if (normalised.text !== '') {
            found.set(name, normalised)
        }
    }
    return found
}

/** The default label of each listed plugin, by name (the first entry of a name wins). */
function defaultLabels(host: PluginMetaHost): Map<string, string> {
    const labels = new Map<string, string>()
    if (!Array.isArray(host.plugins)) {
        return labels
    }
    for (const plugin of host.plugins) {
        if (typeof plugin !== 'object' || plugin === null || typeof plugin.name !== 'string' || labels.has(plugin.name)) {
            continue
        }
        const displayName = Reflect.get(plugin, 'displayName')
        labels.set(plugin.name, typeof displayName === 'string' && displayName !== '' ? displayName : plugin.name)
    }
    return labels
}

function classify(host: PluginMetaHost, existing: ReadonlyMap<string, string>, read: PluginManagerAliases): Omit<AliasPlan, 'unreadable'> {
    const plan = { write: [] as [string, string][], kept: 0, gone: 0, shortened: 0 }
    const labels = defaultLabels(host)
    for (const [name, alias] of read) {
        const label = labels.get(name)
        if (label === undefined) {
            plan.gone++
        } else if (existing.has(name)) {
            plan.kept++
        } else if (alias.text !== label) {
            plan.write.push([name, alias.text])
            if (alias.cut) {
                plan.shortened++
            }
        }
    }
    return plan
}

/** Which aliases would be imported now, against the live meta and the live plugin list. Writes nothing. */
export function planAliasImport(host: PluginMetaHost, read: PluginManagerAliases): AliasPlan {
    const index = pluginAliasIndex(host)
    if (index.kind === 'unreadable') {
        return { unreadable: true, write: [], kept: 0, gone: 0, shortened: 0 }
    }
    return { unreadable: false, ...classify(host, index.aliases, read) }
}

/**
 * One synchronous read-plan-write against live data: the meta and the plugin list are read inside the same stretch as the one
 * commit, so a rename or a removal since an earlier plan is judged here and never overwritten.
 */
export function applyAliasImport(host: PluginMetaHost, read: PluginManagerAliases): AliasApplied {
    const applied: AliasApplied = { status: 'unchanged', written: [], kept: 0, gone: 0, shortened: 0 }
    applied.status = editPluginAliases(host, (list) => {
        const plan = classify(host, new Map(list.map((entry) => [entry.name, entry.alias])), read)
        applied.kept = plan.kept
        applied.gone = plan.gone
        applied.shortened = plan.shortened
        for (const [name, alias] of plan.write) {
            list.push({ name, alias })
        }
        applied.written = plan.write
    })
    if (applied.status !== 'written' && applied.status !== 'unchanged') {
        applied.written = []
    }
    return applied
}
