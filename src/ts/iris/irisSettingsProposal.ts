/**
 * An Iris suggestion to change settings: the model's arguments are parsed against the app's live modules, then read against
 * the stored values into one frozen proposal that the card shows and Apply writes. Nothing here writes. Only the five keys of
 * `IRIS_SETTINGS_WRITE_KEYS` can change, and a module is switched on or off only when exactly one module row answers to its id.
 * Loaded only by dynamic import.
 */
import { language } from 'src/lang'
import { DBState } from '../stores.svelte'
import { matchesModuleRef, type ModuleRefShape } from '../process/moduleRefs'
import { listableModules } from '../process/mcp/appdata/appDataAdmit'
import {
    IRIS_MODULE_IDS_MAX, IRIS_SETTINGS_ARGS, IRIS_SETTINGS_WRITE_KEYS, IRIS_THEME_OPTIONS, MODULE_TOGGLE_REFUSED,
    type IrisBeforeScalar, type IrisOwnedChange, type IrisOwnedFact, type IrisOwnedProposal, type IrisScalarSettingKey,
} from './irisOwnedKind'

export type SettingsRefusal = { ok: false, error: string }

export type ParsedSettings = {
    scalars: readonly { key: IrisScalarSettingKey, value: string | number }[]
    enable: readonly string[]
    disable: readonly string[]
}

const ENABLED_LIST_TEXT = 'The modules turned on for all chats cannot be changed from here right now.'
const ARGUMENT_NAMES: readonly string[] = [...Object.keys(IRIS_SETTINGS_ARGS), 'enableModules', 'disableModules']

let proposalSeq = 0

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function refuse(error: string): SettingsRefusal {
    return { ok: false, error }
}

// ---------------------------------------------------------------- the module toggle rule

/**
 * Every object row of `rows` that the runtime's own reference rule (`matchesModuleRef`) selects for the reference `id`, in
 * list order, with no filter on the type of a row's id and no de-duplication. A row that is not an object is skipped.
 */
export function moduleToggleRows(id: string, rows: readonly unknown[]): Record<string, unknown>[] {
    const refs: ReadonlySet<string> = new Set([id])
    const matched: Record<string, unknown>[] = []
    for (const row of rows) {
        if (typeof row === 'object' && row !== null && matchesModuleRef(row as ModuleRefShape, refs)) {
            matched.push(row as Record<string, unknown>)
        }
    }
    return matched
}

/**
 * Whether a card may switch the module `id` on or off for all chats: exactly one row answers to `id` (by id or by namespace),
 * that row's own id is `id`, and it carries no MCP server (a resident's `mcp` object and a stub's `mcp: true` both count). Then
 * adding `id` to any reference list adds that one row and changes no other row, whatever else is referenced.
 */
export function moduleToggleAllowed(id: string, rows: readonly unknown[]): boolean {
    const matched = moduleToggleRows(id, rows)
    if (matched.length !== 1) {
        return false
    }
    const row = matched[0]
    return row.id === id && !row.mcp
}

function moduleRows(): readonly unknown[] {
    const rows: unknown = DBState.db.modules
    return Array.isArray(rows) ? rows : []
}

function enabledList(): string[] | null {
    const enabled: unknown = DBState.db.enabledModules
    return Array.isArray(enabled) ? enabled as string[] : null
}

/** The refusal of a module toggle that names the module, or null. Every cause answers with the one text, so the refusal says nothing about why. */
function moduleRefusal(id: string): string | null {
    const rows = moduleRows()
    if (!listableModules(rows).some((listed) => listed.id === id) || !moduleToggleAllowed(id, rows)) {
        return MODULE_TOGGLE_REFUSED
    }
    return null
}

function occurrences(list: readonly unknown[], id: string): number {
    let count = 0
    for (const entry of list) {
        if (entry === id) {
            count++
        }
    }
    return count
}

// ---------------------------------------------------------------- values

function scalarAllowed(key: IrisScalarSettingKey, value: unknown): value is string | number {
    switch (key) {
        case 'temperature': return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 200
        case 'maxResponse': return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 2048
        case 'lineHeight': return typeof value === 'number' && Number.isFinite(value) && value >= 0.5 && value <= 3
        case 'theme': return typeof value === 'string' && IRIS_THEME_OPTIONS.includes(value)
    }
}

const SCALAR_TEXT: Record<IrisScalarSettingKey, string> = {
    temperature: '"temperature" must be a whole number from 0 to 200.',
    maxResponse: '"maxResponse" must be a whole number from 0 to 2048.',
    lineHeight: '"lineHeight" must be a number from 0.5 to 3.',
    theme: `"theme" must be one of: ${IRIS_THEME_OPTIONS.map((option) => (option === '' ? '"" (the standard theme)' : `"${option}"`)).join(', ')}.`,
}

function idList(args: Record<string, unknown>, name: 'enableModules' | 'disableModules'): string[] | SettingsRefusal {
    const given = args[name]
    if (given === undefined) {
        return []
    }
    if (!Array.isArray(given) || given.some((id) => typeof id !== 'string' || id === '')) {
        return refuse(`"${name}" must be a list of module ids.`)
    }
    if (given.length > IRIS_MODULE_IDS_MAX) {
        return refuse(`"${name}" takes at most ${IRIS_MODULE_IDS_MAX} module ids.`)
    }
    return [...new Set(given as string[])]
}

/**
 * Checks the model's arguments and the live modules they name. A suggestion with any refused part is refused whole. Only the
 * four scalar settings and the two module lists can be given; any other key is refused.
 */
export function parseSettingsArgs(args: unknown): { ok: true, parsed: ParsedSettings } | SettingsRefusal {
    if (!isRecord(args)) {
        return refuse('The arguments must be an object.')
    }
    for (const key of Object.keys(args)) {
        if (!ARGUMENT_NAMES.includes(key)) {
            return refuse(`"${key}" cannot be suggested. The settings are: ${ARGUMENT_NAMES.join(', ')}.`)
        }
    }
    const scalars: { key: IrisScalarSettingKey, value: string | number }[] = []
    for (const arg of Object.keys(IRIS_SETTINGS_ARGS) as (keyof typeof IRIS_SETTINGS_ARGS)[]) {
        const given = args[arg]
        if (given === undefined) {
            continue
        }
        const key = IRIS_SETTINGS_ARGS[arg]
        if (!scalarAllowed(key, given)) {
            return refuse(SCALAR_TEXT[key])
        }
        scalars.push({ key, value: given })
    }
    const enable = idList(args, 'enableModules')
    if (!Array.isArray(enable)) {
        return enable
    }
    const disable = idList(args, 'disableModules')
    if (!Array.isArray(disable)) {
        return disable
    }
    if (scalars.length === 0 && enable.length === 0 && disable.length === 0) {
        return refuse(`Name at least one setting to change: ${ARGUMENT_NAMES.join(', ')}.`)
    }
    if (enable.some((id) => disable.includes(id))) {
        return refuse('A module cannot be turned on and off in one suggestion.')
    }
    if (enable.length + disable.length > 0) {
        if (enabledList() === null) {
            return refuse(ENABLED_LIST_TEXT)
        }
        for (const id of [...enable, ...disable]) {
            const refusal = moduleRefusal(id)
            if (refusal !== null) {
                return refuse(refusal)
            }
        }
    }
    return { ok: true, parsed: { scalars, enable, disable } }
}

// ---------------------------------------------------------------- snapshot

function deepFreeze<T extends object>(value: T): T {
    for (const inner of Object.values(value)) {
        if (typeof inner === 'object' && inner !== null && !Object.isFrozen(inner)) {
            deepFreeze(inner)
        }
    }
    return Object.freeze(value)
}

/** What the database holds now for a scalar setting; a value of the wrong type reads as absent. */
function scalarNow(key: IrisScalarSettingKey): IrisBeforeScalar {
    const value: unknown = (DBState.db as unknown as Record<string, unknown>)[key]
    const fits = key === 'theme' ? typeof value === 'string' : typeof value === 'number' && Number.isFinite(value)
    return fits ? { had: true, value: value as string | number } : { had: false }
}

function sameScalar(before: IrisBeforeScalar, after: string | number): boolean {
    return before.had && before.value === after
}

/**
 * Reads the parsed settings against the stored values and freezes the result. Refused: a setting whose new value equals the
 * stored one, a module that is already in the state asked for, and a module turned on more than once in the stored list.
 */
export function snapshotSettings(parsed: ParsedSettings): { ok: true, proposal: IrisOwnedProposal } | SettingsRefusal {
    const changes: IrisOwnedChange[] = []
    for (const { key, value } of parsed.scalars) {
        const before = scalarNow(key)
        if (sameScalar(before, value)) {
            return refuse(`"${key}" already has this value.`)
        }
        changes.push({ kind: 'scalar', path: key, before, after: value })
    }
    const toggles = [...parsed.enable.map((id) => ({ id, on: true })), ...parsed.disable.map((id) => ({ id, on: false }))]
    if (toggles.length > 0) {
        const list = enabledList()
        if (list === null) {
            return refuse(ENABLED_LIST_TEXT)
        }
        for (const { id, on } of toggles) {
            const held = occurrences(list, id)
            if (on && held > 0) {
                return refuse('A module you named for turning on is already on.')
            }
            if (!on && held === 0) {
                return refuse('A module you named for turning off is already off.')
            }
            if (!on && held > 1) {
                return refuse('A module you named for turning off is listed more than once, so a suggestion cannot turn it off.')
            }
            changes.push({ kind: 'module', path: 'enabledModules', id, before: held > 0, after: on })
        }
    }
    proposalSeq += 1
    const proposal: IrisOwnedProposal = {
        id: `iris-owned-${proposalSeq}`,
        tool: 'iris-propose-settings-edit',
        owner: { k: 'settings' },
        ownerName: language.iris.ownedSettingsName,
        changes,
    }
    return { ok: true, proposal: deepFreeze(proposal) }
}

// ---------------------------------------------------------------- apply-time checks

/**
 * Whether a frozen settings proposal may still be written: every change names a key of the write list with a value that key
 * accepts, and every module change passes the toggle rule against the rows as they are now. Nothing changes the answer except the rows.
 */
export function settingsRefused(proposal: IrisOwnedProposal): boolean {
    let toggles = false
    for (const change of proposal.changes) {
        if (change.kind === 'list' || change.kind === 'template' || !(IRIS_SETTINGS_WRITE_KEYS as readonly string[]).includes(change.path)) {
            return true
        }
        if (change.kind === 'scalar') {
            if (!scalarAllowed(change.path, change.after)) {
                return true
            }
        } else if (change.kind === 'module') {
            toggles = true
            if (typeof change.id !== 'string' || change.id === '' || typeof change.after !== 'boolean' || moduleRefusal(change.id) !== null) {
                return true
            }
        } else {
            return true
        }
    }
    if (toggles) {
        const list = enabledList()
        if (list === null) {
            return true
        }
        for (const change of proposal.changes) {
            if (change.kind === 'module' && !change.after && occurrences(list, change.id) > 1) {
                return true
            }
        }
    }
    return false
}

/** Whether any value a frozen settings proposal was made against differs from the live one. */
export function settingsStale(proposal: IrisOwnedProposal): boolean {
    const list = enabledList()
    for (const change of proposal.changes) {
        if (change.kind === 'scalar') {
            const now = scalarNow(change.path)
            const before = change.before
            if (now.had !== before.had || (now.had && before.had && now.value !== before.value)) {
                return true
            }
        } else if (change.kind === 'module') {
            if (list === null || (occurrences(list, change.id) > 0) !== change.before) {
                return true
            }
        }
    }
    return false
}

/** What a settings card shows beside its changes, read now: the toggled row's own name and whether Low Level Access is on for an enable. */
export function settingsFacts(proposal: IrisOwnedProposal): IrisOwnedFact[] {
    const facts: IrisOwnedFact[] = []
    for (const change of proposal.changes) {
        if (change.kind !== 'module') {
            continue
        }
        const row = moduleToggleRows(change.id, moduleRows())[0]
        const name: unknown = row?.name
        facts.push({ id: change.id, name: typeof name === 'string' ? name : '', lowLevel: change.after && row?.lowLevelAccess === true })
    }
    return facts
}
