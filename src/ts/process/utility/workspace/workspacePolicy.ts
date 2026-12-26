import type { UtilityWorkspace } from '../../../storage/database.svelte'
import { isWellFormedUtf16 } from '../../../storage/store/keyRules'
import { DBState } from '../../../stores.svelte'
import { HOOKS_ABSENT, HOOKS_LOCKED_CONFIG, readHooks, type HooksRead } from './hookRules'
import { normalizeWorkspacePath, workspacePathKey } from './paths'

/**
 * The workspace's deny rules and the one place that decides whether its config can be read at all. Deny rules only
 * narrow what the model may reach: an entry or a container this build cannot read never means "no rule", it denies the
 * whole scope it belongs to (fail closed). `enabledMcp` is read only as a container and for the `enabled.mcp` flag. `hooks`
 * is read through `readHooks` into `view.hooks`: a block this build cannot read locks, it never reads as empty. The
 * reserved config key `folder` stays unread.
 */

export const DENY_TOOL_PATTERN = /^[A-Za-z0-9_./-]{1,128}$/
export const DENY_ENTRY_MAX = 64
/** A list longer than this is not read entry by entry: its whole scope is denied. */
export const DENY_READ_CEILING = 1024
export const DENY_PATH_MAX_UNITS = 256
export const DENY_PATH_MAX_SEGMENTS = 32

export type DenyListName = 'tools' | 'paths'

export type ConfigUnreadableReason = 'not-object' | 'version' | 'container'

export type ConfigGate =
    | { kind: 'absent' }
    | { kind: 'unreadable', reason: ConfigUnreadableReason, field?: string }
    | { kind: 'readable', config: Record<string, unknown> }

export function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Whether a stored `config` can be read: absent, readable, or unreadable. Unreadable means not a plain object, a `v`
 * other than 1, or an `enabledSkills`, `enabledMcp`, `denyTools` or `denyPaths` that is not an array, or an `instructions` that is
 * not an object. An unreadable config is kept as it is by every writer.
 */
export function classifyConfig(raw: unknown): ConfigGate {
    if (raw === undefined) {
        return { kind: 'absent' }
    }
    if (!isPlainObject(raw)) {
        return { kind: 'unreadable', reason: 'not-object' }
    }
    if (raw.v !== 1) {
        return { kind: 'unreadable', reason: 'version' }
    }
    for (const field of ['enabledSkills', 'enabledMcp', 'denyTools', 'denyPaths']) {
        const value = raw[field]
        if (value !== undefined && !Array.isArray(value)) {
            return { kind: 'unreadable', reason: 'container', field }
        }
    }
    if (raw.instructions !== undefined && !isPlainObject(raw.instructions)) {
        return { kind: 'unreadable', reason: 'container', field: 'instructions' }
    }
    return { kind: 'readable', config: raw }
}

export function parseDenyTool(entry: unknown): string | null {
    return typeof entry === 'string' && DENY_TOOL_PATTERN.test(entry) ? entry : null
}

/**
 * A path pattern as the stored string, or null when it is out of grammar: 1..256 units, at most 32 segments, a segment is
 * `**` or text with `*` (never `**` inside text), no leading `/` or `./`, no trailing `/`, and the pattern with every `*`
 * replaced by `x` is a path `normalizeWorkspacePath` leaves unchanged.
 */
export function parseDenyPath(entry: unknown): string | null {
    if (typeof entry !== 'string' || entry.length < 1 || entry.length > DENY_PATH_MAX_UNITS || !isWellFormedUtf16(entry)) {
        return null
    }
    if (entry.startsWith('/') || entry.startsWith('./') || entry.endsWith('/')) {
        return null
    }
    const segments = entry.split('/')
    if (segments.length > DENY_PATH_MAX_SEGMENTS) {
        return null
    }
    for (const segment of segments) {
        if (segment !== '**' && segment.includes('**')) {
            return null
        }
    }
    const probe = entry.replace(/\*/g, 'x')
    const normalized = normalizeWorkspacePath(probe)
    if (!normalized.ok || normalized.path !== probe) {
        return null
    }
    return entry
}

export interface UnparsableEntry {
    list: DenyListName
    index: number
    entry: unknown
}

export interface DenyRead {
    entries: string[]
    denyAll: boolean
    unparsable: UnparsableEntry[]
}

/** Reads one deny list. Absent is empty; a bad entry is kept in place and denies the whole list; too long denies the list. */
export function readDenyList(value: unknown, list: DenyListName): DenyRead {
    if (value === undefined) {
        return { entries: [], denyAll: false, unparsable: [] }
    }
    if (!Array.isArray(value) || value.length > DENY_READ_CEILING) {
        return { entries: [], denyAll: true, unparsable: [] }
    }
    const parse = list === 'tools' ? parseDenyTool : parseDenyPath
    const read: DenyRead = { entries: [], denyAll: false, unparsable: [] }
    for (let index = 0; index < value.length; index++) {
        const entry: unknown = value[index]
        const parsed = parse(entry)
        if (parsed === null) {
            read.denyAll = true
            read.unparsable.push({ list, index, entry })
        } else {
            read.entries.push(parsed)
        }
    }
    return read
}

export type PolicyState = 'no-workspace' | 'ok' | 'missing' | 'unreadable'

export interface WorkspacePolicyView {
    readonly workspaceId: string | null
    readonly state: PolicyState
    readonly denyTools: readonly string[]
    readonly denyPaths: readonly string[]
    readonly denyAllTools: boolean
    readonly denyAllPaths: boolean
    readonly unparsable: readonly UnparsableEntry[]
    /** The hook rules of the config. Only the three arrays and this object are frozen; an issue's `entry` is the stored element. */
    readonly hooks: HooksRead
    readonly enabled: {
        /** True when the config lists at least one skill reference. */
        readonly skills: boolean
        /** True when the config lists at least one MCP server reference. */
        readonly mcp: boolean
        /** True when the config has a `hooks` block, readable or not. */
        readonly hooks: boolean
        readonly folder: false
    }
}

function freezeView(view: WorkspacePolicyView): WorkspacePolicyView {
    Object.freeze(view.denyTools)
    Object.freeze(view.denyPaths)
    Object.freeze(view.unparsable)
    Object.freeze(view.hooks.rules)
    Object.freeze(view.hooks.skipped)
    Object.freeze(view.hooks.blocking)
    Object.freeze(view.hooks)
    Object.freeze(view.enabled)
    return Object.freeze(view)
}

/** A view whose hooks are not known locks by default: only a branch that read the hooks may say otherwise. */
function viewOf(
    workspaceId: string | null, state: PolicyState, denyAll: boolean, skills: boolean, mcp: boolean = false,
    hooks: HooksRead = HOOKS_LOCKED_CONFIG,
): WorkspacePolicyView {
    return freezeView({
        workspaceId, state, denyTools: [], denyPaths: [], denyAllTools: denyAll, denyAllPaths: denyAll, unparsable: [],
        hooks,
        enabled: { skills, mcp, hooks: hooks.state !== 'absent', folder: false },
    })
}

/**
 * The hook rules of a stored config. A config this build cannot read for its deny rules gives no reason to trust a block
 * that looks damaged: the damage may be the config's, so that lock reads as a config lock.
 */
function hooksForView(raw: unknown, gate: ConfigGate): HooksRead {
    const read = readHooks(raw)
    if (gate.kind === 'unreadable' && read.state === 'locked' && read.lock === 'corrupt') {
        return { ...read, lock: 'config' }
    }
    return read
}

/**
 * The policy a workspace record gives. Only a `null` id is "no workspace" and carries no rules. Any other id with no
 * record, an unreadable config or a failure while reading denies both lists. Never throws.
 */
export function policyViewOf(workspaceId: unknown, record: unknown): WorkspacePolicyView {
    const id = typeof workspaceId === 'string' ? workspaceId : null
    try {
        if (workspaceId === null) {
            return viewOf(null, 'no-workspace', false, false, false, HOOKS_ABSENT)
        }
        if (id === null || id === '' || !isPlainObject(record) || record.id !== id) {
            return viewOf(id, 'missing', true, false)
        }
        const raw: unknown = record.config
        const gate = classifyConfig(raw)
        const hooks = hooksForView(raw, gate)
        if (gate.kind === 'unreadable') {
            return viewOf(id, 'unreadable', true, false, false, hooks)
        }
        if (gate.kind === 'absent') {
            return viewOf(id, 'ok', false, false, false, hooks)
        }
        const tools = readDenyList(gate.config.denyTools, 'tools')
        const paths = readDenyList(gate.config.denyPaths, 'paths')
        const skills = Array.isArray(gate.config.enabledSkills) && gate.config.enabledSkills.length > 0
        const mcp = Array.isArray(gate.config.enabledMcp) && gate.config.enabledMcp.length > 0
        return freezeView({
            workspaceId: id, state: 'ok',
            denyTools: tools.entries, denyPaths: paths.entries,
            denyAllTools: tools.denyAll, denyAllPaths: paths.denyAll,
            unparsable: [...tools.unparsable, ...paths.unparsable],
            hooks,
            enabled: { skills, mcp, hooks: hooks.state !== 'absent', folder: false },
        })
    } catch {
        return viewOf(id, 'unreadable', true, false)
    }
}

/** One synchronous read of the live workspace list; the view is never kept. */
export function getWorkspacePolicyView(workspaceId: string | null): WorkspacePolicyView {
    try {
        if (workspaceId === null) {
            return policyViewOf(null, undefined)
        }
        const list: unknown = DBState.db.utilityWorkspaces
        const record = Array.isArray(list)
            ? (list as UtilityWorkspace[]).find(candidate => isPlainObject(candidate) && candidate.id === workspaceId)
            : undefined
        return policyViewOf(workspaceId, record)
    } catch {
        return viewOf(typeof workspaceId === 'string' ? workspaceId : null, 'unreadable', true, false)
    }
}

/** Matches one `*` segment pattern against one text segment, `*` standing for any run of characters. */
function segmentMatches(pattern: string, text: string): boolean {
    let p = 0
    let t = 0
    let starP = -1
    let starT = 0
    while (t < text.length) {
        if (p < pattern.length && pattern[p] === '*') {
            starP = p
            starT = t
            p++
        } else if (p < pattern.length && pattern[p] === text[t]) {
            p++
            t++
        } else if (starP >= 0) {
            starT++
            t = starT
            p = starP + 1
        } else {
            return false
        }
    }
    while (p < pattern.length && pattern[p] === '*') {
        p++
    }
    return p === pattern.length
}

/** Matches pattern segments, with an implicit trailing `**`, against path segments. */
function patternCovers(patternSegments: readonly string[], pathSegments: readonly string[]): boolean {
    const pattern = [...patternSegments, '**']
    let p = 0
    let s = 0
    let starP = -1
    let starS = 0
    while (s < pathSegments.length) {
        if (p < pattern.length && pattern[p] === '**') {
            starP = p
            starS = s
            p++
        } else if (p < pattern.length && segmentMatches(pattern[p], pathSegments[s])) {
            p++
            s++
        } else if (starP >= 0) {
            starS++
            s = starS
            p = starP + 1
        } else {
            return false
        }
    }
    while (p < pattern.length && pattern[p] === '**') {
        p++
    }
    return p === pattern.length
}

/**
 * The key deny path patterns and paths are compared and de-duplicated by: `workspacePathKey` with Greek final sigma folded
 * to sigma. `toLowerCase` applies the context-dependent Final_Sigma rule, so two strings that differ only in case (or in
 * what follows the sigma, such as `*` or `/`) could otherwise get different keys and a deny rule would fail open.
 */
export function denyPathKey(path: string): string {
    return workspacePathKey(path).replace(/ς/g, 'σ')
}

/**
 * Whether a file path is denied. With no entries and no deny-all it is false for any input. A deny-all view denies every
 * path. Otherwise a path that does not normalize is denied, and a normalized one is compared as `denyPathKey` (NFC, lower
 * case, final sigma folded): `*` within one segment, `**` zero or more segments, and a match covers everything below it.
 * Root listings are never passed here. No expression is built from an entry. Any failure answers true once rules exist.
 */
export function denyPathMatches(view: WorkspacePolicyView, path: string): boolean {
    try {
        if (view.denyAllPaths) {
            return true
        }
        if (view.denyPaths.length === 0) {
            return false
        }
        const normalized = normalizeWorkspacePath(path)
        if (!normalized.ok) {
            return true
        }
        const pathSegments = denyPathKey(normalized.path).split('/')
        for (const entry of view.denyPaths) {
            if (patternCovers(denyPathKey(entry).split('/'), pathSegments)) {
                return true
            }
        }
        return false
    } catch {
        return true
    }
}

/**
 * Whether a file's text, moved from `from` to `to`, would leave a deny rule of `config`: `from` is denied and `to` is
 * not. A config this build cannot read denies every path, so nothing leaves it. Never throws.
 */
export function leavesDenyRule(config: unknown, from: string, to: string): boolean {
    const view = policyViewOf('config', { id: 'config', config })
    return denyPathMatches(view, from) && !denyPathMatches(view, to)
}

/**
 * The items whose path is not denied. A view whose state is not ok (missing, unreadable or no workspace) keeps none, a
 * deny-all view keeps none, and any failure answers none, so a listing built from the result never names or reads a
 * denied file.
 */
export function filterDeniedPaths<T extends { readonly path: string }>(view: WorkspacePolicyView, items: readonly T[]): T[] {
    try {
        if (view.state !== 'ok') {
            return []
        }
        return items.filter(item => !denyPathMatches(view, item.path))
    } catch {
        return []
    }
}
