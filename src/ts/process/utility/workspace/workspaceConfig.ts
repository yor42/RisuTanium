import { restoreInProgress } from '../../../drive/restoreInProgress'
import type { UtilityWorkspace } from '../../../storage/database.svelte'
import { getPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { bundledFor } from '../../../skills/registry'
import { defHash } from '../../mcp/library/mcpServerHash'
import { invalidateServerClients } from '../../mcp/runServerClients'
import { admitServerUrl, isServerId, readServerList } from '../../mcp/library/mcpServerRecord'
import { readLibraryList } from '../library/libraryRecord'
import {
    classifyConfig, DENY_ENTRY_MAX, denyPathKey, isPlainObject, parseDenyPath, parseDenyTool, readDenyList,
    type ConfigUnreadableReason, type DenyListName, type DenyRead,
} from './workspacePolicy'

/**
 * The workspace config record (`UtilityWorkspace.config`): enabled library skills as references, the remembered task
 * preset, the instruction toggles and the deny rules. It travels inside the workspace's record, so older builds keep it
 * whole. Additive fields never bump `v`. A config this build cannot read is kept as it is: every mutator refuses it, a run
 * enables nothing from it and its deny rules deny everything. Enabled MCP servers are references too (`enabledMcp`). The
 * reserved keys `hooks` and `folder` are neither typed nor read; they and any unknown key survive every write because each
 * mutator spreads the old object.
 */

export interface SkillRef {
    src: 'bundled' | 'user'
    id: string
    hash: string
    version?: string
    at: number
    [key: string]: unknown
}

/** An enabled MCP server: the record id and the definition hash the enable was made against. */
export interface McpRef {
    id: string
    hash: string
    at: number
    [key: string]: unknown
}

export interface UtilityWorkspaceConfig {
    v: 1
    enabledSkills?: SkillRef[]
    enabledMcp?: McpRef[]
    presetId?: string
    instructions?: { agentsMd?: boolean, workspaceSkills?: boolean, [key: string]: unknown }
    denyTools?: string[]
    denyPaths?: string[]
    [key: string]: unknown
}

export const CONFIG_LIMITS = {
    refs: 64,
    idMax: 128,
    versionMax: 40,
    presetIdMax: 200,
    configBytes: 64 * 1024,
} as const

const HASH_PATTERN = /^[0-9a-f]{64}$/

// ---- reading ----

function validRefFields(src: unknown, id: unknown, hash: unknown, version: unknown): boolean {
    return (src === 'bundled' || src === 'user')
        && typeof id === 'string' && id.length >= 1 && id.length <= CONFIG_LIMITS.idMax && !id.includes(':')
        && typeof hash === 'string' && HASH_PATTERN.test(hash)
        && (version === undefined || typeof version === 'string')
}

/** One stored reference as a typed ref, or null when its shape is bad (it then reads as `missing`). */
export function readSkillRef(entry: unknown): SkillRef | null {
    if (!isPlainObject(entry) || !validRefFields(entry.src, entry.id, entry.hash, entry.version)
        || typeof entry.at !== 'number' || !Number.isFinite(entry.at)) {
        return null
    }
    return entry as SkillRef
}

/** One stored MCP reference as a typed ref, or null when its shape is bad (it then reads as `missing`). */
export function readMcpRef(entry: unknown): McpRef | null {
    if (!isPlainObject(entry) || !isServerId(entry.id) || typeof entry.hash !== 'string' || !HASH_PATTERN.test(entry.hash)
        || typeof entry.at !== 'number' || !Number.isFinite(entry.at)) {
        return null
    }
    return entry as McpRef
}

export interface ConfigRefRead {
    index: number
    raw: unknown
    ref: SkillRef | null
    /** Index of the first reference with the same (src, id); this one is kept but never used. */
    duplicateOf?: number
}

export interface ReadConfig {
    refs: ConfigRefRead[]
    instructions: { agentsMd: boolean, workspaceSkills: boolean }
    presetId: string | undefined
    denyTools: DenyRead
    denyPaths: DenyRead
}

export type ConfigReadResult =
    | { ok: true, config: ReadConfig }
    | { ok: false, reason: ConfigUnreadableReason, field?: string }

/** Reads a stored config. Absent is an empty config with both instruction toggles on. Never throws. */
export function readWorkspaceConfig(raw: unknown): ConfigReadResult {
    try {
        const gate = classifyConfig(raw)
        if (gate.kind === 'unreadable') {
            return { ok: false, reason: gate.reason, field: gate.field }
        }
        const stored = gate.kind === 'readable' ? gate.config : {}
        const refs: ConfigRefRead[] = []
        const first = new Map<string, number>()
        const list: unknown[] = Array.isArray(stored.enabledSkills) ? stored.enabledSkills : []
        for (let index = 0; index < list.length; index++) {
            const entry: unknown = list[index]
            const ref = readSkillRef(entry)
            const read: ConfigRefRead = { index, raw: entry, ref }
            if (ref !== null) {
                const key = `${ref.src}:${ref.id}`
                const earlier = first.get(key)
                if (earlier === undefined) {
                    first.set(key, index)
                } else {
                    read.duplicateOf = earlier
                }
            }
            refs.push(read)
        }
        const instructions = isPlainObject(stored.instructions) ? stored.instructions : {}
        return {
            ok: true,
            config: {
                refs,
                instructions: { agentsMd: instructions.agentsMd !== false, workspaceSkills: instructions.workspaceSkills !== false },
                presetId: typeof stored.presetId === 'string' ? stored.presetId : undefined,
                denyTools: readDenyList(stored.denyTools, 'tools'),
                denyPaths: readDenyList(stored.denyPaths, 'paths'),
            },
        }
    } catch {
        return { ok: false, reason: 'not-object' }
    }
}

// ---- resolving ----

export type SkillRefState = 'ok' | 'updated' | 'missing' | 'unreadable'

export interface ResolvedSkillRef {
    index: number
    raw: unknown
    ref: SkillRef | null
    state: SkillRefState
    /** The skill's name and description as of now; absent for `missing` and `unreadable`. */
    name?: string
    description?: string
    current?: { hash: string, version?: string }
    /** A repeated reference: kept in the config, never listed or sent. */
    shadowed: boolean
}

/**
 * Resolves every stored reference by (src, id) against the records, never throwing. Bundled references resolve against the
 * workspace-audience bundled skills (an Iris-only id is `missing`). User references resolve against `library`, the raw
 * stored list, read with `readLibraryList`; with no list given every user reference is `missing`. `updated` means the hash
 * differs; the reference then follows the current content. An unreadable config resolves nothing.
 */
export function resolveSkillRefs(config: unknown, library?: unknown): ResolvedSkillRef[] {
    try {
        const read = readWorkspaceConfig(config)
        if (!read.ok) {
            return []
        }
        const bundled = bundledFor('workspace')
        const user = readLibraryList(library)
        return read.config.refs.map((item): ResolvedSkillRef => {
            const base = { index: item.index, raw: item.raw, ref: item.ref, shadowed: item.duplicateOf !== undefined }
            const ref = item.ref
            if (ref === null) {
                return { ...base, state: 'missing' }
            }
            if (ref.src === 'bundled') {
                const skill = bundled.find(candidate => candidate.name === ref.id)
                if (skill === undefined) {
                    return { ...base, state: 'missing' }
                }
                const current: { hash: string, version?: string } = { hash: skill.hash }
                if (skill.version !== undefined) {
                    current.version = skill.version
                }
                return { ...base, state: skill.hash === ref.hash ? 'ok' : 'updated', name: skill.name, description: skill.description, current }
            }
            if (!user.ok) {
                return { ...base, state: 'unreadable' }
            }
            const found = user.entries.find(entry => isPlainObject(entry.raw) && entry.raw.id === ref.id)
            if (found === undefined) {
                return { ...base, state: 'missing' }
            }
            if (!found.read.ok) {
                return { ...base, state: 'unreadable' }
            }
            const record = found.read.record
            const current: { hash: string, version?: string } = { hash: record.hash }
            if (record.version !== undefined) {
                current.version = record.version
            }
            return { ...base, state: record.hash === ref.hash ? 'ok' : 'updated', name: record.name, description: record.description, current }
        })
    } catch {
        return []
    }
}

export type McpRefState = 'ok' | 'changed' | 'missing' | 'unreadable'

export interface ResolvedMcpRef {
    index: number
    raw: unknown
    ref: McpRef | null
    state: McpRefState
    /** The server's name and definition hash as of now; absent for `missing` and `unreadable`. */
    name?: string
    current?: { hash: string }
    /** A repeated reference: kept in the config, never listed or used. */
    shadowed: boolean
}

/**
 * Resolves every stored `enabledMcp` reference by id against `servers`, the raw stored list, never throwing. `changed` means
 * the definition hash differs. A list this build cannot read, a record it cannot read and an id held by more than one entry
 * are `unreadable`; a bad reference or an absent id is `missing`. An unreadable config resolves nothing. The run-time states
 * (LAN consent, missing secret, desktop-only, sign-in) are not part of this function.
 */
export function resolveMcpRefs(config: unknown, servers?: unknown): ResolvedMcpRef[] {
    try {
        const gate = classifyConfig(config)
        if (gate.kind === 'unreadable') {
            return []
        }
        const stored = gate.kind === 'readable' ? gate.config : {}
        const list: unknown[] = Array.isArray(stored.enabledMcp) ? stored.enabledMcp : []
        const read = readServerList(servers)
        const seen = new Set<string>()
        return list.map((entry, index): ResolvedMcpRef => {
            const ref = readMcpRef(entry)
            const shadowed = ref !== null && seen.has(ref.id)
            if (ref !== null) {
                seen.add(ref.id)
            }
            const base = { index, raw: entry, ref, shadowed }
            if (ref === null) {
                return { ...base, state: 'missing' }
            }
            if (read.ok === false) {
                return { ...base, state: 'unreadable' }
            }
            const holders = read.entries.filter(item => isPlainObject(item.raw) && item.raw.id === ref.id)
            if (holders.length === 0) {
                return { ...base, state: 'missing' }
            }
            const found = holders[0]
            if (found.read.ok === false || holders.length > 1) {
                return { ...base, state: 'unreadable' }
            }
            const hash = defHash(found.read.record)
            return { ...base, state: hash === ref.hash ? 'ok' : 'changed', name: found.read.record.name, current: { hash } }
        })
    } catch {
        return []
    }
}

// ---- writing ----

export type ConfigRefusal =
    | 'restoring'
    | 'read-only'
    | 'no-workspace'
    | 'config-unreadable'
    | 'config-too-large'
    | 'bad-ref'
    | 'bad-entry'
    | 'duplicate'
    | 'too-many'
    | 'changed'
    | 'not-found'
    | 'not-updated'
    | 'list-unreadable'
    | 'unreadable-entry'
    | 'not-admitted'

export type ConfigMutationResult = { ok: true } | { ok: false, reason: ConfigRefusal }

interface Target {
    workspace: UtilityWorkspace
    /** The stored config as an object, or undefined when the workspace has none. */
    stored: Record<string, unknown> | undefined
}

function refuse(reason: ConfigRefusal): { ok: false, reason: ConfigRefusal } {
    return { ok: false, reason }
}

/** The one synchronous step every mutator starts with: guards, the live workspace and a readable config. */
function liveTarget(workspaceId: string): Target | { ok: false, reason: ConfigRefusal } {
    if (restoreInProgress()) {
        return refuse('restoring')
    }
    if (getPageStorageMode().kind === 'read-only') {
        return refuse('read-only')
    }
    const list: unknown = DBState.db.utilityWorkspaces
    const workspace = Array.isArray(list)
        ? (list as UtilityWorkspace[]).find(candidate => isPlainObject(candidate) && candidate.id === workspaceId)
        : undefined
    if (workspace === undefined) {
        return refuse('no-workspace')
    }
    const gate = classifyConfig(workspace.config)
    if (gate.kind === 'unreadable') {
        return refuse('config-unreadable')
    }
    return { workspace, stored: gate.kind === 'readable' ? gate.config : undefined }
}

function isRefusal(target: Target | { ok: false, reason: ConfigRefusal }): target is { ok: false, reason: ConfigRefusal } {
    return 'ok' in target
}

const encoder = new TextEncoder()

function jsonBytes(value: unknown): number | null {
    try {
        return value === undefined ? 0 : encoder.encode(JSON.stringify(value)).length
    } catch {
        return null
    }
}

/**
 * Assigns `next` as a new object on the live record, so the save sees it. The size cap applies only when the write makes
 * the config larger, so a config already over the cap can always shrink.
 */
function commitConfig(target: Target, next: Record<string, unknown>): ConfigMutationResult {
    const after = jsonBytes(next)
    const before = jsonBytes(target.stored)
    if (after === null || before === null) {
        return refuse('config-unreadable')
    }
    if (after > before && after > CONFIG_LIMITS.configBytes) {
        return refuse('config-too-large')
    }
    target.workspace.config = next as UtilityWorkspaceConfig
    return { ok: true }
}

function baseOf(target: Target): Record<string, unknown> {
    return target.stored === undefined ? { v: 1 } : { ...target.stored }
}

function listOf(stored: Record<string, unknown> | undefined, field: string): unknown[] {
    const value = stored?.[field]
    return Array.isArray(value) ? [...value] : []
}

function sameValue(a: unknown, b: unknown): boolean {
    if (typeof a === 'string' || typeof b === 'string') {
        return a === b
    }
    if (a === b) {
        return true
    }
    if (Array.isArray(a) || Array.isArray(b)) {
        return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item: unknown, i) => sameValue(item, b[i]))
    }
    if (isPlainObject(a) && isPlainObject(b)) {
        const keys = Object.keys(a)
        return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && sameValue(a[key], b[key]))
    }
    return false
}

export interface SkillRefInput {
    src: 'bundled' | 'user'
    id: string
    hash: string
    version?: string
}

/** Adds a reference. `at` is the time of the add. */
export function enableSkill(workspaceId: string, input: SkillRefInput, at: number = Date.now()): ConfigMutationResult {
    const target = liveTarget(workspaceId)
    if (isRefusal(target)) {
        return target
    }
    if (!validRefFields(input.src, input.id, input.hash, input.version)
        || (input.version !== undefined && input.version.length > CONFIG_LIMITS.versionMax)) {
        return refuse('bad-ref')
    }
    const existing = listOf(target.stored, 'enabledSkills')
    if (existing.some(entry => isPlainObject(entry) && entry.src === input.src && entry.id === input.id)) {
        return refuse('duplicate')
    }
    if (existing.length >= CONFIG_LIMITS.refs) {
        return refuse('too-many')
    }
    const ref: SkillRef = { src: input.src, id: input.id, hash: input.hash, at }
    if (input.version !== undefined) {
        ref.version = input.version
    }
    return commitConfig(target, { ...baseOf(target), enabledSkills: [...existing, ref] })
}

/** Removes the reference at `index`, but only while it still equals `expected`, so a list that moved is never trimmed by position alone. */
export function removeSkill(workspaceId: string, index: number, expected: unknown): ConfigMutationResult {
    const target = liveTarget(workspaceId)
    if (isRefusal(target)) {
        return target
    }
    const existing = listOf(target.stored, 'enabledSkills')
    if (!Number.isInteger(index) || index < 0 || index >= existing.length || !sameValue(existing[index], expected)) {
        return refuse('changed')
    }
    return commitConfig(target, { ...baseOf(target), enabledSkills: existing.filter((_, position) => position !== index) })
}

/**
 * Rewrites the first reference of (src, id) to the hash and version it resolves to now. The resolution is read in the same
 * synchronous step as the write, from the live `DBState.db.utilityLibrary` (the raw stored list), so a caller can never
 * resolve against a list it read before an await.
 */
export function acceptSkillUpdate(workspaceId: string, src: 'bundled' | 'user', id: string): ConfigMutationResult {
    const target = liveTarget(workspaceId)
    if (isRefusal(target)) {
        return target
    }
    const resolved = resolveSkillRefs(target.stored, DBState.db.utilityLibrary)
    const found = resolved.find(item => item.ref !== null && item.ref.src === src && item.ref.id === id)
    if (found === undefined || found.ref === null) {
        return refuse('not-found')
    }
    if (found.state !== 'updated' || found.current === undefined) {
        return refuse('not-updated')
    }
    const next: SkillRef = { ...found.ref, hash: found.current.hash }
    if (found.current.version === undefined) {
        delete next.version
    } else {
        next.version = found.current.version
    }
    const existing = listOf(target.stored, 'enabledSkills')
    existing[found.index] = next
    return commitConfig(target, { ...baseOf(target), enabledSkills: existing })
}

/**
 * Adds a reference to a server record. The record is read from the live `DBState.db.utilityMcpServers` in the same
 * synchronous step as the write, and the reference carries the definition hash of that record. An unreadable record, a
 * record whose id more than one entry holds and an http URL that could never be admitted are refused.
 */
export function enableMcpServer(workspaceId: string, recordId: string, at: number = Date.now()): ConfigMutationResult {
    const target = liveTarget(workspaceId)
    if (isRefusal(target)) {
        return target
    }
    const servers = readServerList(DBState.db.utilityMcpServers)
    if (servers.ok === false) {
        return refuse('list-unreadable')
    }
    const holders = servers.entries.filter(item => isPlainObject(item.raw) && item.raw.id === recordId)
    if (!isServerId(recordId) || holders.length === 0) {
        return refuse('not-found')
    }
    const found = holders[0]
    if (found.read.ok === false || holders.length > 1) {
        return refuse('unreadable-entry')
    }
    const record = found.read.record
    if (record.kind === 'http' && (record.http === undefined || admitServerUrl(record.http.url, true).ok === false)) {
        return refuse('not-admitted')
    }
    const existing = listOf(target.stored, 'enabledMcp')
    if (existing.some(entry => isPlainObject(entry) && entry.id === recordId)) {
        return refuse('duplicate')
    }
    if (existing.length >= CONFIG_LIMITS.refs) {
        return refuse('too-many')
    }
    const ref: McpRef = { id: recordId, hash: defHash(record), at }
    return commitConfig(target, { ...baseOf(target), enabledMcp: [...existing, ref] })
}

/** Removes the MCP reference at `index`, but only while it still equals `expected`. */
export function removeMcpServer(workspaceId: string, index: number, expected: unknown): ConfigMutationResult {
    const target = liveTarget(workspaceId)
    if (isRefusal(target)) {
        return target
    }
    const existing = listOf(target.stored, 'enabledMcp')
    if (!Number.isInteger(index) || index < 0 || index >= existing.length || !sameValue(existing[index], expected)) {
        return refuse('changed')
    }
    const removed = readMcpRef(existing[index])
    const result = commitConfig(target, { ...baseOf(target), enabledMcp: existing.filter((_, position) => position !== index) })
    // Disabled in this workspace only: clients of runs bound to it close, other workspaces' clients stay.
    if (result.ok && removed !== null) {
        invalidateServerClients(removed.id, { workspaceId })
    }
    return result
}

/**
 * Rewrites the first reference to `id` to the hash it resolves to now. The resolution is read in the same synchronous step
 * as the write, from the live `DBState.db.utilityMcpServers`. Only a `changed` reference passes, and an http URL that could
 * never be admitted is refused; the reference keeps its other keys.
 */
export function acceptMcpChange(workspaceId: string, id: string): ConfigMutationResult {
    const target = liveTarget(workspaceId)
    if (isRefusal(target)) {
        return target
    }
    const servers: unknown = DBState.db.utilityMcpServers
    if (readServerList(servers).ok === false) {
        return refuse('list-unreadable')
    }
    const found = resolveMcpRefs(target.stored, servers).find(item => item.ref !== null && !item.shadowed && item.ref.id === id)
    if (found === undefined || found.ref === null || found.state === 'missing') {
        return refuse('not-found')
    }
    if (found.state === 'unreadable') {
        return refuse('unreadable-entry')
    }
    if (found.state !== 'changed' || found.current === undefined) {
        return refuse('not-updated')
    }
    const live = readServerList(servers)
    const record = live.ok ? live.entries.find(item => isPlainObject(item.raw) && item.raw.id === id)?.read : undefined
    if (record !== undefined && record.ok && record.record.kind === 'http'
        && (record.record.http === undefined || admitServerUrl(record.record.http.url, true).ok === false)) {
        return refuse('not-admitted')
    }
    const next: McpRef = { ...found.ref, hash: found.current.hash }
    const existing = listOf(target.stored, 'enabledMcp')
    existing[found.index] = next
    return commitConfig(target, { ...baseOf(target), enabledMcp: existing })
}

/** Sets the preferred task preset, or clears it with null. */
export function setWorkspacePresetId(workspaceId: string, presetId: string | null): ConfigMutationResult {
    const target = liveTarget(workspaceId)
    if (isRefusal(target)) {
        return target
    }
    if (presetId === null && (target.stored === undefined || !Object.hasOwn(target.stored, 'presetId'))) {
        return { ok: true }
    }
    const next = baseOf(target)
    if (presetId === null) {
        delete next.presetId
    } else if (typeof presetId !== 'string' || presetId === '' || presetId.length > CONFIG_LIMITS.presetIdMax) {
        return refuse('bad-entry')
    } else {
        next.presetId = presetId
    }
    return commitConfig(target, next)
}

function denyField(list: DenyListName): 'denyTools' | 'denyPaths' {
    return list === 'tools' ? 'denyTools' : 'denyPaths'
}

function denyFold(list: DenyListName, entry: string): string {
    return list === 'tools' ? entry.toLowerCase() : denyPathKey(entry)
}

/** Adds a deny entry. The typed string is made NFC first and the NFC form is what is stored. */
export function addDenyEntry(workspaceId: string, list: DenyListName, entry: string): ConfigMutationResult {
    const target = liveTarget(workspaceId)
    if (isRefusal(target)) {
        return target
    }
    if (typeof entry !== 'string') {
        return refuse('bad-entry')
    }
    const typed = entry.normalize('NFC')
    const parsed = list === 'tools' ? parseDenyTool(typed) : parseDenyPath(typed)
    if (parsed === null) {
        return refuse('bad-entry')
    }
    const field = denyField(list)
    const existing = listOf(target.stored, field)
    const folded = denyFold(list, parsed)
    if (existing.some(item => typeof item === 'string' && denyFold(list, item) === folded)) {
        return refuse('duplicate')
    }
    if (existing.length >= DENY_ENTRY_MAX) {
        return refuse('too-many')
    }
    return commitConfig(target, { ...baseOf(target), [field]: [...existing, parsed] })
}

/** Removes the entry at `index`, but only while it still equals `expected` (`===` for strings, structural equality otherwise). */
export function removeDenyEntry(workspaceId: string, list: DenyListName, index: number, expected: unknown): ConfigMutationResult {
    const target = liveTarget(workspaceId)
    if (isRefusal(target)) {
        return target
    }
    const field = denyField(list)
    const existing = listOf(target.stored, field)
    if (!Number.isInteger(index) || index < 0 || index >= existing.length || !sameValue(existing[index], expected)) {
        return refuse('changed')
    }
    return commitConfig(target, { ...baseOf(target), [field]: existing.filter((_, position) => position !== index) })
}

// ---- remembered preset ----

export interface WorkspacePresetInput {
    /** The workspace's stored `config`. */
    config: unknown
    /** The number of messages in the conversation the workspace is picked in. */
    messageCount: number
    /** The ids of the task presets that exist now. */
    presetIds: readonly string[]
    /** The Utility screen's selection; set in place when the preset applies. */
    selection: { presetId: string }
    /** The mode of the open conversation; absent is Utility. */
    mode?: string
    /** The ids of the task presets that carry a persona; read only in Hybrid. */
    personaPresetIds?: readonly string[]
}

export type WorkspacePresetOutcome = 'applied' | 'unchanged' | 'preset-missing'

/**
 * Picking a workspace in an empty conversation applies its remembered task preset. A deleted preset is reported and the
 * reference is kept. A conversation with messages is never changed. In Hybrid, a selected preset that has a persona is
 * kept, so a workspace pick does not replace the voice the user chose.
 */
export function applyWorkspacePreset(input: WorkspacePresetInput): WorkspacePresetOutcome {
    const read = readWorkspaceConfig(input.config)
    if (!read.ok || read.config.presetId === undefined || input.messageCount > 0) {
        return 'unchanged'
    }
    if (input.mode === 'hybrid' && (input.personaPresetIds ?? []).includes(input.selection.presetId)) {
        return 'unchanged'
    }
    if (!input.presetIds.includes(read.config.presetId)) {
        return 'preset-missing'
    }
    input.selection.presetId = read.config.presetId
    return 'applied'
}
