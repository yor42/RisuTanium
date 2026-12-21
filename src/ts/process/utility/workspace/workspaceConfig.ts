import { restoreInProgress } from '../../../drive/restoreInProgress'
import type { UtilityWorkspace } from '../../../storage/database.svelte'
import { getPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import { bundledFor } from '../../../skills/registry'
import { defHash } from '../../mcp/library/mcpServerHash'
import { invalidateServerClients } from '../../mcp/runServerClients'
import { admitServerUrl, isServerId, readServerList } from '../../mcp/library/mcpServerRecord'
import { readLibraryList } from '../library/libraryRecord'
import { isCapabilityClass } from '../../mcp/toolCapability'
import {
    blockLock, cleanHookText, EVENT_RULES, HOOK_DETECTORS, HOOK_LABEL_MAX, HOOK_LIST_WRITE_MAX, HOOK_LITERAL_WRITE_MAX,
    HOOK_MODES, HOOK_RULES_WRITE_MAX, HOOK_TEXT_MAX, HOOK_WHEN_KEYS, HOOKS_BYTES_MAX, isHookEventId, isHookVerb, readHooks,
    type HookEventId, type HooksRead, type HookVerb, type HookWhenKey,
} from './hookRules'
import { revokeScriptApproval } from '../../mcp/scriptApprovals'
import {
    cleanScriptDraft, readScripts, SCRIPT_LIMITS, SCRIPTS_BYTES_MAX, type ScriptDraft, type ScriptsRead,
} from './scriptRecords'
import {
    classifyConfig, DENY_ENTRY_MAX, denyPathKey, isPlainObject, parseDenyPath, parseDenyTool, readDenyList,
    type ConfigUnreadableReason, type DenyListName, type DenyRead,
} from './workspacePolicy'
import { isV1WorkspaceMemory, WORKSPACE_MEMORY_KEY, type WorkspaceMemorySwitch } from './workspaceMemory'

/**
 * The workspace config record (`UtilityWorkspace.config`): enabled library skills as references, the remembered task
 * preset, the instruction toggles and the deny rules. It travels inside the workspace's record, so older builds keep it
 * whole. Additive fields never bump `v`. A config this build cannot read is kept as it is: every mutator refuses it, a run
 * enables nothing from it and its deny rules deny everything. Enabled MCP servers are references too (`enabledMcp`). The
 * `hooks` block is typed in `hookRules.ts`, read through `readHooks` and written only by the hook mutators below, which
 * keep unknown, newer and blocking data verbatim. The reserved key `folder` holds only a display label of the folder used on
 * some device (`{v:1,label}`), read by `readWorkspaceFolderLabel` and written by `setWorkspaceFolderLabel`; it is never a
 * path and never grants anything. The key `memory` holds the two memory switches (see `workspaceMemory.ts`), written by
 * `setWorkspaceMemorySwitch`. They and any unknown key survive every write because each mutator spreads the old object.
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
    | 'hooks-newer'
    | 'hooks-too-large'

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

// ---- folder label ----

/** The most code points a folder label is stored and shown with. */
export const FOLDER_LABEL_MAX = 80

/** What the record says about the folder of a workspace; the path itself is never in the record. */
export type FolderLabelRead =
    | { kind: 'none' }
    | { kind: 'label', label: string }
    | { kind: 'other' }

export type FolderLabelResult = ConfigMutationResult | { ok: false, reason: 'folder-kept' }

/** A label is a display name: non-empty, no path separator, no colon, no control character. */
function validFolderLabel(label: unknown): label is string {
    return typeof label === 'string' && label !== '' && !/[/\\:]/.test(label) && !/[\u0000-\u001f\u007f-\u009f]/.test(label)
}

function clipFolderLabel(label: string): string {
    const points = Array.from(label)
    return points.length > FOLDER_LABEL_MAX ? points.slice(0, FOLDER_LABEL_MAX).join('') : label
}

function isV1Folder(value: unknown): value is Record<string, unknown> {
    return isPlainObject(value) && value.v === 1
}

/**
 * The record's note of which folder this workspace used on another device: only a v1 object with a valid label reads as a
 * label. A missing key reads as none; any other value (a newer version, another shape, an invalid label, an unreadable
 * config) reads as other and is shown as not bound. The path, the run owner and the gate never depend on it. Never throws.
 */
export function readWorkspaceFolderLabel(config: unknown): FolderLabelRead {
    try {
        const gate = classifyConfig(config)
        if (gate.kind === 'unreadable') {
            return { kind: 'other' }
        }
        if (gate.kind !== 'readable' || !Object.hasOwn(gate.config, 'folder')) {
            return { kind: 'none' }
        }
        const folder = gate.config.folder
        return isV1Folder(folder) && validFolderLabel(folder.label) ? { kind: 'label', label: clipFolderLabel(folder.label) } : { kind: 'other' }
    } catch {
        return { kind: 'other' }
    }
}

/**
 * Writes the folder label of a workspace (`{v:1,label}` plus any extra keys a v1 value already holds), or removes the v1
 * value with null. A `folder` value that is not v1-shaped (newer, another shape) is kept as it is and the write answers
 * `folder-kept`. A label that is not a plain display name is `bad-entry`. Other config keys survive.
 */
export function setWorkspaceFolderLabel(workspaceId: string, label: string | null): FolderLabelResult {
    const target = liveTarget(workspaceId)
    if (isRefusal(target)) {
        return target
    }
    const stored = target.stored
    const existing: unknown = stored !== undefined && Object.hasOwn(stored, 'folder') ? stored.folder : undefined
    const has = stored !== undefined && Object.hasOwn(stored, 'folder')
    if (has && !isV1Folder(existing)) {
        return { ok: false, reason: 'folder-kept' }
    }
    if (label === null) {
        if (!has) {
            return { ok: true }
        }
        const next = baseOf(target)
        delete next.folder
        return commitConfig(target, next)
    }
    if (!validFolderLabel(label)) {
        return refuse('bad-entry')
    }
    const extras = isV1Folder(existing) ? existing : {}
    return commitConfig(target, { ...baseOf(target), folder: { ...extras, v: 1, label: clipFolderLabel(label) } })
}

// ---- memory switches ----

export type MemorySwitchResult = ConfigMutationResult | { ok: false, reason: 'memory-kept' }

/**
 * Turns one memory switch of a workspace on (`true`) or off. Off removes the field, and removes the `memory` key itself when
 * neither a switch nor an extra member is left, so an off write never makes the config larger and the size cap never
 * refuses it; off over an absent switch writes nothing. A `memory` value that is not v1-shaped (newer, another shape) is kept
 * as it is and the write answers `memory-kept`. Extra members of a v1 value and every other config key survive.
 */
export function setWorkspaceMemorySwitch(workspaceId: string, which: WorkspaceMemorySwitch, on: boolean): MemorySwitchResult {
    const target = liveTarget(workspaceId)
    if (isRefusal(target)) {
        return target
    }
    const stored = target.stored
    const has = stored !== undefined && Object.hasOwn(stored, WORKSPACE_MEMORY_KEY)
    const existing: unknown = has ? stored[WORKSPACE_MEMORY_KEY] : undefined
    if (has && !isV1WorkspaceMemory(existing)) {
        return { ok: false, reason: 'memory-kept' }
    }
    const held: Record<string, unknown> = isV1WorkspaceMemory(existing) ? existing : {}
    if (!on) {
        if (!Object.hasOwn(held, which)) {
            return { ok: true }
        }
        const rest = { ...held }
        delete rest[which]
        const next = baseOf(target)
        if (Object.keys(rest).every(key => key === 'v')) {
            delete next[WORKSPACE_MEMORY_KEY]
        } else {
            next[WORKSPACE_MEMORY_KEY] = rest
        }
        return commitConfig(target, next)
    }
    return commitConfig(target, { ...baseOf(target), [WORKSPACE_MEMORY_KEY]: { ...held, v: 1, [which]: true } })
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

// ---- hook rules ----

export interface HookRuleInput {
    label: string
    on: HookEventId
    do: HookVerb
    when?: Partial<Record<HookWhenKey, readonly string[]>>
    text?: string
}

export interface HookPresetInput {
    id: string
    version: string
    rules: readonly HookRuleInput[]
    denyTools?: readonly string[]
    denyPaths?: readonly string[]
}

/** What the caller saw of the unreadable part of `hooks`: the whole block, or the corrupt rules by index. */
export type UnreadableHooksExpected =
    | { kind: 'block' }
    | { kind: 'rules', rules: readonly { index: number, entry: unknown }[] }

type Refusal = { ok: false, reason: ConfigRefusal }

type HookIssueKind = 'newer' | 'corrupt'

interface HookEditContext {
    blockCorrupt: false
    target: Target
    read: HooksRead
    /** The stored `hooks` object, or undefined when the config has none. */
    oldHooks: Record<string, unknown> | undefined
    /** A copy of the stored rule list; every element, readable or not, is the stored value. */
    oldRules: unknown[]
    issueKind: (index: number) => HookIssueKind | undefined
}

type HookContext = HookEditContext | { blockCorrupt: true, target: Target, read: HooksRead }

/**
 * The one step every hook mutator starts with, after `liveTarget`'s refusals. A block a later build wrote (`hooks-newer`)
 * and a block the read threw on (`config-unreadable`) are refused in both modes. A corrupt block is refused in `edit` mode
 * (`list-unreadable`) and handed to the repair as `blockCorrupt`, which carries no rule data.
 */
function hookTarget(workspaceId: string, mode: 'edit'): HookEditContext | Refusal
function hookTarget(workspaceId: string, mode: 'repair'): HookContext | Refusal
function hookTarget(workspaceId: string, mode: 'edit' | 'repair'): HookContext | Refusal {
    const target = liveTarget(workspaceId)
    if (isRefusal(target)) {
        return target
    }
    const read = readHooks(target.stored)
    const lock = blockLock(read)
    if (lock === 'newer') {
        return refuse('hooks-newer')
    }
    if (lock === 'config') {
        return refuse('config-unreadable')
    }
    if (lock === 'corrupt') {
        return mode === 'edit' ? refuse('list-unreadable') : { blockCorrupt: true, target, read }
    }
    const stored = target.stored?.hooks
    const oldHooks = isPlainObject(stored) ? stored : undefined
    const oldRules: unknown[] = []
    if (oldHooks !== undefined && Array.isArray(oldHooks.rules)) {
        for (let i = 0; i < oldHooks.rules.length; i++) {
            oldRules.push(oldHooks.rules[i])
        }
    }
    const kinds = new Map<number, HookIssueKind>()
    for (const issue of read.skipped) {
        kinds.set(issue.index, issue.kind)
    }
    for (const issue of read.blocking) {
        kinds.set(issue.index, issue.kind)
    }
    return { blockCorrupt: false, target, read, oldHooks, oldRules, issueKind: index => kinds.get(index) }
}

function isHookRefusal(value: HookContext | Refusal): value is Refusal {
    return 'ok' in value
}

/**
 * Writes the rule list. The `hooks` block keeps every key it had. Its 24 KiB budget refuses growth only, so a block that is
 * already over it can still shrink; `extra` carries config keys the same commit sets (a preset's deny lists).
 */
function writeHooks(ctx: HookEditContext, nextRules: unknown[], extra?: Record<string, unknown>): ConfigMutationResult {
    const nextHooks = { ...(ctx.oldHooks ?? { v: 1 }), rules: nextRules }
    const after = jsonBytes(nextHooks)
    const before = jsonBytes(ctx.oldHooks)
    if (after === null || before === null) {
        return refuse('config-unreadable')
    }
    if (after > before && after > HOOKS_BYTES_MAX) {
        return refuse('hooks-too-large')
    }
    return commitConfig(ctx.target, { ...baseOf(ctx.target), ...extra, hooks: nextHooks })
}

function codePointCount(text: string): number {
    return Array.from(text).length
}

/** One `when` list as it is stored, or null when any entry or the list itself is out of grammar. */
function cleanWhenList(key: HookWhenKey, on: HookEventId, list: unknown): string[] | null {
    if (!Array.isArray(list) || list.length < 1 || list.length > HOOK_LIST_WRITE_MAX) {
        return null
    }
    const cleaned: string[] = []
    for (let i = 0; i < list.length; i++) {
        const item: unknown = list[i]
        if (typeof item !== 'string') {
            return null
        }
        if (key === 'tools') {
            const tool = parseDenyTool(item.normalize('NFC'))
            if (tool === null) {
                return null
            }
            cleaned.push(tool)
        } else if (key === 'textContains') {
            const literal = cleanHookText(item).normalize('NFC')
            const points = codePointCount(literal)
            if (points < 1 || points > HOOK_LITERAL_WRITE_MAX) {
                return null
            }
            cleaned.push(literal)
        } else if (key === 'classes') {
            if (!isCapabilityClass(item)) {
                return null
            }
            cleaned.push(item)
        } else {
            const vocabulary: readonly string[] = key === 'detectors' ? HOOK_DETECTORS
                : key === 'modes' ? HOOK_MODES
                : EVENT_RULES[on].outcomes ?? []
            if (!vocabulary.includes(item)) {
                return null
            }
            cleaned.push(item)
        }
    }
    return cleaned
}

interface CleanHookRule {
    label: string
    on: HookEventId
    do: HookVerb
    when: Record<string, string[]> | undefined
    /** Absent when empty after cleaning. */
    text: string | undefined
}

/** The rule as it is stored, or null when it breaks the write grammar (`bad-entry`). */
function validateRuleInput(input: unknown): CleanHookRule | null {
    if (!isPlainObject(input) || !isHookEventId(input.on) || !isHookVerb(input.do) || typeof input.label !== 'string') {
        return null
    }
    const on = input.on
    const verb = input.do
    const rule = EVENT_RULES[on]
    if (!rule.verbs.includes(verb)) {
        return null
    }
    const label = cleanHookText(input.label)
    const labelPoints = codePointCount(label)
    if (labelPoints < 1 || labelPoints > HOOK_LABEL_MAX) {
        return null
    }
    let when: Record<string, string[]> | undefined
    if (input.when !== undefined) {
        if (!isPlainObject(input.when)) {
            return null
        }
        const given = input.when
        for (const key of Object.keys(given)) {
            if (!(HOOK_WHEN_KEYS as readonly string[]).includes(key) || !(rule.when as readonly string[]).includes(key)) {
                return null
            }
        }
        for (const key of HOOK_WHEN_KEYS) {
            if (!Object.hasOwn(given, key)) {
                continue
            }
            const list = cleanWhenList(key, on, given[key])
            if (list === null) {
                return null
            }
            when ??= {}
            when[key] = list
        }
    }
    let text: string | undefined
    if (input.text !== undefined) {
        if (typeof input.text !== 'string') {
            return null
        }
        const cleaned = cleanHookText(input.text)
        if (codePointCount(cleaned) > HOOK_TEXT_MAX) {
            return null
        }
        text = cleaned === '' ? undefined : cleaned
    }
    if (verb === 'context' && text === undefined) {
        return null
    }
    return { label, on, do: verb, when, text }
}

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'

/** An id no stored rule holds, newer and corrupt rules included, and no rule of the same write holds. */
function newRuleId(taken: Set<string>): string {
    for (;;) {
        const bytes = new Uint8Array(8)
        crypto.getRandomValues(bytes)
        let id = ''
        for (const byte of bytes) {
            id += ID_ALPHABET[byte % ID_ALPHABET.length]
        }
        if (!taken.has(id)) {
            taken.add(id)
            return id
        }
    }
}

function takenIds(rules: readonly unknown[]): Set<string> {
    const taken = new Set<string>()
    for (const rule of rules) {
        if (isPlainObject(rule) && typeof rule.id === 'string') {
            taken.add(rule.id)
        }
    }
    return taken
}

/** The stored key order of a new rule: `id, label, on, do, when, text, from, at`. */
function newStoredRule(id: string, clean: CleanHookRule, at: number, from?: { preset: string, version: string }): Record<string, unknown> {
    const rule: Record<string, unknown> = { id, label: clean.label, on: clean.on, do: clean.do }
    if (clean.when !== undefined) {
        rule.when = clean.when
    }
    if (clean.text !== undefined) {
        rule.text = clean.text
    }
    if (from !== undefined) {
        rule.from = from
    }
    rule.at = at
    return rule
}

/** The rule at `index`, once it is still the rule the caller saw and this build can read it. */
function pickHookRule(ctx: HookEditContext, index: number, expected: unknown): Refusal | { entry: unknown } {
    if (!Number.isInteger(index) || index < 0 || index >= ctx.oldRules.length || !sameValue(ctx.oldRules[index], expected)) {
        return refuse('changed')
    }
    if (ctx.issueKind(index) === 'newer') {
        return refuse('hooks-newer')
    }
    return { entry: ctx.oldRules[index] }
}

/** Adds a rule with a new id. `at` is the time of the add. */
export function addHookRule(workspaceId: string, input: HookRuleInput, at: number = Date.now()): ConfigMutationResult {
    const ctx = hookTarget(workspaceId, 'edit')
    if (isHookRefusal(ctx)) {
        return ctx
    }
    const clean = validateRuleInput(input)
    if (clean === null) {
        return refuse('bad-entry')
    }
    if (ctx.oldRules.length >= HOOK_RULES_WRITE_MAX) {
        return refuse('too-many')
    }
    const rule = newStoredRule(newRuleId(takenIds(ctx.oldRules)), clean, at)
    return writeHooks(ctx, [...ctx.oldRules, rule])
}

/** Replaces the content of the rule at `index` while it still equals `expected`. The rule keeps its id, `off`, `from` and unknown keys. */
export function updateHookRule(workspaceId: string, index: number, expected: unknown, next: HookRuleInput, at: number = Date.now()): ConfigMutationResult {
    const ctx = hookTarget(workspaceId, 'edit')
    if (isHookRefusal(ctx)) {
        return ctx
    }
    const picked = pickHookRule(ctx, index, expected)
    if ('ok' in picked) {
        return picked
    }
    const clean = validateRuleInput(next)
    if (clean === null || !isPlainObject(picked.entry)) {
        return refuse('bad-entry')
    }
    const copy: Record<string, unknown> = { ...picked.entry }
    copy.label = clean.label
    copy.on = clean.on
    copy.do = clean.do
    if (clean.when !== undefined) {
        copy.when = clean.when
    } else {
        delete copy.when
    }
    if (clean.text !== undefined) {
        copy.text = clean.text
    } else {
        delete copy.text
    }
    copy.at = at
    const rules = [...ctx.oldRules]
    rules[index] = copy
    return writeHooks(ctx, rules)
}

/** Turns the rule at `index` off or on while it still equals `expected`. Turning it on removes the `off` key. */
export function setHookRuleOff(workspaceId: string, index: number, expected: unknown, off: boolean): ConfigMutationResult {
    const ctx = hookTarget(workspaceId, 'edit')
    if (isHookRefusal(ctx)) {
        return ctx
    }
    const picked = pickHookRule(ctx, index, expected)
    if ('ok' in picked) {
        return picked
    }
    if (!isPlainObject(picked.entry)) {
        return refuse('bad-entry')
    }
    const copy: Record<string, unknown> = { ...picked.entry }
    if (off) {
        copy.off = true
    } else {
        delete copy.off
    }
    const rules = [...ctx.oldRules]
    rules[index] = copy
    return writeHooks(ctx, rules)
}

/** Removes the rule at `index` while it still equals `expected`. A rule a later build wrote is never removed. */
export function removeHookRule(workspaceId: string, index: number, expected: unknown): ConfigMutationResult {
    const ctx = hookTarget(workspaceId, 'edit')
    if (isHookRefusal(ctx)) {
        return ctx
    }
    const picked = pickHookRule(ctx, index, expected)
    if ('ok' in picked) {
        return picked
    }
    return writeHooks(ctx, ctx.oldRules.filter((_, position) => position !== index))
}

/**
 * Removes what this build cannot read and a later build did not write: a corrupt `hooks` block as a whole, or the corrupt
 * rules, but only while they are exactly what the caller saw. Newer rules and a newer block are never touched.
 */
export function removeUnreadableHookRules(workspaceId: string, expected: UnreadableHooksExpected): ConfigMutationResult {
    const ctx = hookTarget(workspaceId, 'repair')
    if (isHookRefusal(ctx)) {
        return ctx
    }
    const seen: unknown = expected
    if (ctx.blockCorrupt === true) {
        if (!isPlainObject(seen) || seen.kind !== 'block') {
            return refuse('changed')
        }
        const next = baseOf(ctx.target)
        delete next.hooks
        return commitConfig(ctx.target, next)
    }
    const corrupt = [...ctx.read.blocking, ...ctx.read.skipped]
        .filter(issue => issue.kind === 'corrupt')
        .sort((a, b) => a.index - b.index)
    if (!isPlainObject(seen) || seen.kind !== 'rules' || !Array.isArray(seen.rules)
        || corrupt.length === 0 || seen.rules.length !== corrupt.length) {
        return refuse('changed')
    }
    const listed: unknown[] = seen.rules
    for (let i = 0; i < corrupt.length; i++) {
        const item = listed[i]
        if (!isPlainObject(item) || item.index !== corrupt[i].index || !sameValue(item.entry, corrupt[i].entry)) {
            return refuse('changed')
        }
    }
    const drop = new Set(corrupt.map(issue => issue.index))
    return writeHooks(ctx, ctx.oldRules.filter((_, position) => !drop.has(position)))
}

/**
 * Applies a preset in one commit: its rules (new ids, `from` set) and the deny entries it brings. A deny entry that folds
 * to one already present is skipped. Nothing is written unless everything fits.
 */
export function applyHookPreset(workspaceId: string, preset: HookPresetInput, at: number = Date.now()): ConfigMutationResult {
    const ctx = hookTarget(workspaceId, 'edit')
    if (isHookRefusal(ctx)) {
        return ctx
    }
    if (!isPlainObject(preset) || typeof preset.id !== 'string' || preset.id.length < 1 || preset.id.length > CONFIG_LIMITS.idMax
        || typeof preset.version !== 'string' || preset.version.length < 1 || preset.version.length > CONFIG_LIMITS.versionMax
        || !Array.isArray(preset.rules)) {
        return refuse('bad-entry')
    }
    const cleaned: CleanHookRule[] = []
    for (const input of preset.rules as unknown[]) {
        const clean = validateRuleInput(input)
        if (clean === null) {
            return refuse('bad-entry')
        }
        cleaned.push(clean)
    }
    const extra: Record<string, unknown> = {}
    let denyTooMany = false
    for (const list of ['tools', 'paths'] as const) {
        const incoming: unknown = list === 'tools' ? preset.denyTools : preset.denyPaths
        if (incoming === undefined) {
            continue
        }
        if (!Array.isArray(incoming)) {
            return refuse('bad-entry')
        }
        const field = denyField(list)
        const existing = listOf(ctx.target.stored, field)
        const folds = new Set<string>()
        for (const item of existing) {
            if (typeof item === 'string') {
                folds.add(denyFold(list, item))
            }
        }
        const added: string[] = []
        for (const entry of incoming as unknown[]) {
            if (typeof entry !== 'string') {
                return refuse('bad-entry')
            }
            const typed = entry.normalize('NFC')
            const parsed = list === 'tools' ? parseDenyTool(typed) : parseDenyPath(typed)
            if (parsed === null) {
                return refuse('bad-entry')
            }
            const key = denyFold(list, parsed)
            if (!folds.has(key)) {
                folds.add(key)
                added.push(parsed)
            }
        }
        if (added.length > 0) {
            if (existing.length + added.length > DENY_ENTRY_MAX) {
                denyTooMany = true
            }
            extra[field] = [...existing, ...added]
        }
    }
    if (denyTooMany || ctx.oldRules.length + cleaned.length > HOOK_RULES_WRITE_MAX) {
        return refuse('too-many')
    }
    const taken = takenIds(ctx.oldRules)
    const from = { preset: preset.id, version: preset.version }
    const rules = cleaned.map(clean => newStoredRule(newRuleId(taken), clean, at, from))
    return writeHooks(ctx, [...ctx.oldRules, ...rules], extra)
}

// ---- scripts ----

export type ScriptRefusal = ConfigRefusal | 'scripts-newer'

export type ScriptMutationResult =
    | { ok: true }
    | { ok: false, reason: ScriptRefusal }
    | { ok: false, reason: 'scripts-too-large', usedBytes: number, limitBytes: number }

type ScriptRefused = Exclude<ScriptMutationResult, { ok: true }>

interface ScriptEditContext {
    blockCorrupt: false
    target: Target
    read: ScriptsRead
    /** The stored `scripts` object, or undefined when the config has none. */
    oldScripts: Record<string, unknown> | undefined
    /** A copy of the stored entry list; every element, readable or not, is the stored value. */
    oldEntries: unknown[]
}

type ScriptContext = ScriptEditContext | { blockCorrupt: true, target: Target, read: ScriptsRead }

function scriptRefuse(reason: ScriptRefusal): ScriptRefused {
    return { ok: false, reason }
}

function isScriptRefusal(value: ScriptContext | ScriptRefused): value is ScriptRefused {
    return 'ok' in value
}

/**
 * The one step every script mutator starts with, after `liveTarget`'s refusals. A block a later build wrote
 * (`scripts-newer`) and a block the read threw on (`config-unreadable`) are refused in both modes. A corrupt block is
 * refused in `edit` mode (`list-unreadable`) and handed to the repair as `blockCorrupt`, which carries no entry data.
 */
function scriptTarget(workspaceId: string, mode: 'edit'): ScriptEditContext | ScriptRefused
function scriptTarget(workspaceId: string, mode: 'repair'): ScriptContext | ScriptRefused
function scriptTarget(workspaceId: string, mode: 'edit' | 'repair'): ScriptContext | ScriptRefused {
    const target = liveTarget(workspaceId)
    if (isRefusal(target)) {
        return target
    }
    const read = readScripts(target.stored)
    if (read.state === 'newer') {
        return scriptRefuse('scripts-newer')
    }
    if (read.state === 'config') {
        return scriptRefuse('config-unreadable')
    }
    if (read.state === 'corrupt') {
        return mode === 'edit' ? scriptRefuse('list-unreadable') : { blockCorrupt: true, target, read }
    }
    const stored = target.stored?.scripts
    const oldScripts = isPlainObject(stored) ? stored : undefined
    const oldEntries: unknown[] = []
    if (oldScripts !== undefined && Array.isArray(oldScripts.entries)) {
        for (let i = 0; i < oldScripts.entries.length; i++) {
            oldEntries.push(oldScripts.entries[i])
        }
    }
    return { blockCorrupt: false, target, read, oldScripts, oldEntries }
}

/**
 * Writes the entry list. The `scripts` block keeps every key it had. Its 24 KiB budget refuses growth only, so a block that
 * is already over it can still shrink.
 */
function writeScripts(ctx: ScriptEditContext, nextEntries: unknown[]): ScriptMutationResult {
    const nextScripts = { ...(ctx.oldScripts ?? { v: 1 }), entries: nextEntries }
    const after = jsonBytes(nextScripts)
    const before = jsonBytes(ctx.oldScripts)
    if (after === null || before === null) {
        return scriptRefuse('config-unreadable')
    }
    if (after > before && after > SCRIPTS_BYTES_MAX) {
        return { ok: false, reason: 'scripts-too-large', usedBytes: after, limitBytes: SCRIPTS_BYTES_MAX }
    }
    return commitConfig(ctx.target, { ...baseOf(ctx.target), scripts: nextScripts })
}

/** The entry at `index`, once it is still the entry the caller saw and this build can read it. */
function pickScript(ctx: ScriptEditContext, index: number, expected: unknown): ScriptRefused | { entry: unknown } {
    if (!Number.isInteger(index) || index < 0 || index >= ctx.oldEntries.length || !sameValue(ctx.oldEntries[index], expected)) {
        return scriptRefuse('changed')
    }
    const state = ctx.read.entries[index]?.state
    if (state === 'newer') {
        return scriptRefuse('scripts-newer')
    }
    if (state === 'corrupt' || state === undefined) {
        return scriptRefuse('unreadable-entry')
    }
    return { entry: ctx.oldEntries[index] }
}

/** Adds a script with a new id. `at` is the time of the add. */
export function addScript(workspaceId: string, draft: ScriptDraft, at: number = Date.now()): ScriptMutationResult {
    const ctx = scriptTarget(workspaceId, 'edit')
    if (isScriptRefusal(ctx)) {
        return ctx
    }
    const clean = cleanScriptDraft(draft)
    if (clean === null) {
        return scriptRefuse('bad-entry')
    }
    if (ctx.oldEntries.length >= SCRIPT_LIMITS.entriesWrite) {
        return scriptRefuse('too-many')
    }
    if (ctx.oldEntries.some(entry => isPlainObject(entry) && entry.name === clean.name)) {
        return scriptRefuse('duplicate')
    }
    const entry = {
        id: newRuleId(takenIds(ctx.oldEntries)),
        name: clean.name,
        description: clean.description,
        input: clean.input,
        source: clean.source,
        at,
    }
    return writeScripts(ctx, [...ctx.oldEntries, entry])
}

/**
 * Replaces the content of the script at `index` while it still equals `expected`. The entry keeps its id and `meta`. A change
 * of a hashed field takes back the old approval (best effort: the content hash still binds an approval that could not be
 * removed).
 */
export function updateScript(workspaceId: string, index: number, expected: unknown, draft: ScriptDraft, at: number = Date.now()): ScriptMutationResult {
    const ctx = scriptTarget(workspaceId, 'edit')
    if (isScriptRefusal(ctx)) {
        return ctx
    }
    const picked = pickScript(ctx, index, expected)
    if ('ok' in picked) {
        return picked
    }
    const clean = cleanScriptDraft(draft)
    if (clean === null || !isPlainObject(picked.entry)) {
        return scriptRefuse('bad-entry')
    }
    if (ctx.oldEntries.some((entry, position) => position !== index && isPlainObject(entry) && entry.name === clean.name)) {
        return scriptRefuse('duplicate')
    }
    const old = picked.entry
    const changed = !sameValue(old.name, clean.name) || !sameValue(old.description, clean.description)
        || !sameValue(old.input, clean.input) || !sameValue(old.source, clean.source)
    const copy: Record<string, unknown> = { ...old }
    copy.name = clean.name
    copy.description = clean.description
    copy.input = clean.input
    copy.source = clean.source
    copy.at = at
    const entries = [...ctx.oldEntries]
    entries[index] = copy
    const result = writeScripts(ctx, entries)
    if (result.ok && changed && typeof old.id === 'string') {
        void revokeScriptApproval(workspaceId, old.id)
    }
    return result
}

/** Removes the script at `index` while it still equals `expected`, and takes back its approval (best effort). */
export function removeScript(workspaceId: string, index: number, expected: unknown): ScriptMutationResult {
    const ctx = scriptTarget(workspaceId, 'edit')
    if (isScriptRefusal(ctx)) {
        return ctx
    }
    const picked = pickScript(ctx, index, expected)
    if ('ok' in picked) {
        return picked
    }
    const result = writeScripts(ctx, ctx.oldEntries.filter((_, position) => position !== index))
    if (result.ok && isPlainObject(picked.entry) && typeof picked.entry.id === 'string') {
        void revokeScriptApproval(workspaceId, picked.entry.id)
    }
    return result
}

export type UnreadableScriptsExpected =
    | { kind: 'block' }
    | { kind: 'entries', entries: readonly { index: number, entry: unknown }[] }

/**
 * Removes what this build cannot read and a later build did not write: a corrupt `scripts` block as a whole, or the corrupt
 * entries, but only while they are exactly what the caller saw. Newer and held entries and a newer block are never touched.
 */
export function removeUnreadableScripts(workspaceId: string, expected: UnreadableScriptsExpected): ScriptMutationResult {
    const ctx = scriptTarget(workspaceId, 'repair')
    if (isScriptRefusal(ctx)) {
        return ctx
    }
    const seen: unknown = expected
    if (ctx.blockCorrupt === true) {
        if (!isPlainObject(seen) || seen.kind !== 'block') {
            return scriptRefuse('changed')
        }
        const next = baseOf(ctx.target)
        delete next.scripts
        return commitConfig(ctx.target, next)
    }
    const corrupt = ctx.read.entries.filter(read => read.state === 'corrupt')
    if (!isPlainObject(seen) || seen.kind !== 'entries' || !Array.isArray(seen.entries)
        || corrupt.length === 0 || seen.entries.length !== corrupt.length) {
        return scriptRefuse('changed')
    }
    const listed: unknown[] = seen.entries
    for (let i = 0; i < corrupt.length; i++) {
        const item = listed[i]
        if (!isPlainObject(item) || item.index !== corrupt[i].index || !sameValue(item.entry, corrupt[i].entry)) {
            return scriptRefuse('changed')
        }
    }
    const drop = new Set(corrupt.map(read => read.index))
    return writeScripts(ctx, ctx.oldEntries.filter((_, position) => !drop.has(position)))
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
    /** The conversation is bound to an assistant: its preset is the assistant's, so a workspace pick never changes the selection. */
    bound?: boolean
}

export type WorkspacePresetOutcome = 'applied' | 'unchanged' | 'preset-missing'

/**
 * Picking a workspace in an empty conversation applies its remembered task preset. A deleted preset is reported and the
 * reference is kept. A conversation with messages is never changed, and neither is one bound to an assistant. In Hybrid, a
 * selected preset that has a persona is kept, so a workspace pick does not replace the voice the user chose.
 */
export function applyWorkspacePreset(input: WorkspacePresetInput): WorkspacePresetOutcome {
    const read = readWorkspaceConfig(input.config)
    if (!read.ok || read.config.presetId === undefined || input.messageCount > 0 || input.bound === true) {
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
