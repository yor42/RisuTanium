import type { UtilityWorkspace } from '../../../storage/database.svelte'
import { getPageStorageMode } from '../../../storage/pageStorageMode'
import { DBState } from '../../../stores.svelte'
import {
    approveScript,
    resetCorruptScriptApprovals,
    revokeScriptApproval,
    type ApprovalRefusal,
    type ScriptApprovalsView,
} from '../../mcp/scriptApprovals'
import { SCRIPT_LIMITS, SCRIPTS_BYTES_MAX, BUILT_IN_TOOL_NAMES, readScripts, sameHashedFields, scriptHash, type Script, type ScriptsRead } from './scriptRecords'
import { isPlainObject } from './workspacePolicy'

/**
 * The seams the Scripts section calls. Approvals are written only here and in the Stage B config mutators; a component never
 * calls the approvals writers itself. Every seam refuses on a read-only page before it writes anything.
 */

export type ApprovalWriteRefusal = ApprovalRefusal | 'invalid'

export type ApproveOutcome =
    | { ok: true }
    | { ok: false, reason: 'read-only' | 'gone' | 'changed' | ApprovalWriteRefusal }

export type RevokeOutcome =
    | { ok: true }
    | { ok: false, reason: 'read-only' | ApprovalWriteRefusal }

export type ResetOutcome =
    | { ok: true }
    | { ok: false, reason: 'read-only' | 'sealed' | 'newer' | 'not-corrupt' | 'write-failed' }

function readOnlyPage(): boolean {
    return getPageStorageMode().kind === 'read-only'
}

/** The live stored config of one workspace, or null when the workspace is gone. Synchronous. */
function liveConfigOf(workspaceId: string): { config: unknown } | null {
    const list: unknown = DBState.db.utilityWorkspaces
    if (!Array.isArray(list)) {
        return null
    }
    const found = (list as UtilityWorkspace[]).find(candidate => isPlainObject(candidate) && candidate.id === workspaceId)
    return found === undefined ? null : { config: found.config }
}

/**
 * Approves the script the panel showed. It hashes `shown`, then, in one synchronous step with nothing awaited between its
 * start and the approvals write being queued, checks that the page is writable and that the live entry with the same id is
 * still `ok`, unreserved and equal to `shown` in every hashed field. An edit saved before that step is refused as `changed`
 * and writes nothing; an edit saved after it removes the approval through its own queued revoke.
 */
export async function approveShownScript(workspaceId: string, shown: Script): Promise<ApproveOutcome> {
    const hash = await scriptHash(shown)
    if (readOnlyPage()) {
        return { ok: false, reason: 'read-only' }
    }
    const live = liveConfigOf(workspaceId)
    if (live === null) {
        return { ok: false, reason: 'gone' }
    }
    const block = readScripts(live.config)
    if (block.state !== 'ok') {
        return { ok: false, reason: 'changed' }
    }
    // A newer or corrupt entry carries no script copy, so its id is read from the stored element: it is still there.
    const read = block.entries.find(entry => entry.script?.id === shown.id
        || (isPlainObject(entry.entry) && entry.entry.id === shown.id))
    if (read === undefined) {
        return { ok: false, reason: 'gone' }
    }
    const now = read.script
    if (read.state !== 'ok' || now === undefined || BUILT_IN_TOOL_NAMES.has(now.name) || !sameHashedFields(now, shown)) {
        return { ok: false, reason: 'changed' }
    }
    const pending = approveScript(workspaceId, shown.id, hash)
    const result = await pending
    return result.ok === false ? { ok: false, reason: result.reason } : { ok: true }
}

/** Takes back one script's approval. Nothing is called on a read-only page. */
export async function revokeScript(workspaceId: string, scriptId: string): Promise<RevokeOutcome> {
    if (readOnlyPage()) {
        return { ok: false, reason: 'read-only' }
    }
    const result = await revokeScriptApproval(workspaceId, scriptId)
    return result.ok === false ? { ok: false, reason: result.reason } : { ok: true }
}

/** Replaces a corrupt approvals file with the empty one. The caller has asked the user first. */
export async function resetScriptApprovals(): Promise<ResetOutcome> {
    if (readOnlyPage()) {
        return { ok: false, reason: 'read-only' }
    }
    const result = await resetCorruptScriptApprovals()
    return result.ok === false ? { ok: false, reason: result.reason } : { ok: true }
}

// ---- the row table ----

/** Why a visible control cannot be pressed: the read-only page, a running check, or the state of the approvals file. */
export type DisabledReason = 'read-only' | 'checking' | 'approvalsNewer' | 'approvalsCorrupt' | 'approvalsReadFailed' | 'approvalsSealed'

export type Control =
    | { kind: 'hidden' }
    | { kind: 'enabled' }
    | { kind: 'disabled', reason: DisabledReason }

export type ScriptRowLabel = 'approved' | 'notApproved' | 'changed' | 'checking' | 'rename' | 'held' | 'newer' | 'corrupt'

export interface ScriptRow {
    index: number
    /** The script id, absent for an entry whose id cannot be trusted (newer or corrupt). */
    id: string | null
    label: ScriptRowLabel
    edit: boolean
    remove: boolean
    approve: Control
    revoke: Control
}

export type ApprovalsBannerKey = 'approvalsNewer' | 'approvalsCorrupt' | 'approvalsReadFailed' | 'approvalsSealed'

export interface ApprovalsBanner {
    key: ApprovalsBannerKey
    /** Offered for a corrupt file only. */
    reset: Control
}

export type ScriptsBlock = 'config-unreadable' | 'newer' | 'corrupt' | 'list'

export interface ScriptsTable {
    block: ScriptsBlock
    rows: ScriptRow[]
    /** Add is offered (the block reads and is below the write limit). */
    add: boolean
    limitReached: boolean
    /** At least one entry is corrupt: the bulk removal is offered. */
    removeUnreadable: boolean
    /** The block is corrupt: removing it is offered. */
    removeBlock: boolean
    banner: ApprovalsBanner | null
}

export interface ScriptRowsInput {
    /** Whether the workspace's stored config reads at all. */
    configReadable: boolean
    read: ScriptsRead
    /** The current content hash of each `ok` entry, by script id. */
    currentHashes: ReadonlyMap<string, string>
    view: ScriptApprovalsView | 'loading'
    readOnly: boolean
}

const NO_CONTROL: Control = { kind: 'hidden' }

const BANNER_OF: Partial<Record<ScriptApprovalsView['status'], ApprovalsBannerKey>> = {
    newer: 'approvalsNewer',
    corrupt: 'approvalsCorrupt',
    'read-failed': 'approvalsReadFailed',
    sealed: 'approvalsSealed',
}

function withReadOnly(control: Control, readOnly: boolean): Control {
    return readOnly && control.kind !== 'hidden' ? { kind: 'disabled', reason: 'read-only' } : control
}

function rowOf(entry: ScriptsRead['entries'][number], input: ScriptRowsInput): ScriptRow {
    const { view, readOnly } = input
    const none = (label: ScriptRowLabel, id: string | null, edit: boolean, remove: boolean): ScriptRow =>
        ({ index: entry.index, id, label, edit, remove, approve: NO_CONTROL, revoke: NO_CONTROL })
    if (entry.state === 'newer') {
        return none('newer', null, false, false)
    }
    if (entry.state === 'corrupt') {
        return none('corrupt', null, false, false)
    }
    const script = entry.script as Script
    const settled = view === 'loading' ? null : view
    const approvedHash = settled?.status === 'ok' ? settled.hashes.get(script.id) : undefined
    const revoke = withReadOnly(approvedHash !== undefined ? { kind: 'enabled' } : NO_CONTROL, readOnly)
    if (entry.state === 'held') {
        return { ...none('held', script.id, true, true), revoke }
    }
    if (BUILT_IN_TOOL_NAMES.has(script.name)) {
        return { ...none('rename', script.id, true, true), revoke }
    }
    const current = input.currentHashes.get(script.id)
    if (settled === null || current === undefined) {
        return { ...none('checking', script.id, true, true), approve: withReadOnly({ kind: 'disabled', reason: 'checking' }, readOnly) }
    }
    if (approvedHash === current) {
        return { ...none('approved', script.id, true, true), revoke }
    }
    if (approvedHash !== undefined) {
        return { ...none('changed', script.id, true, true), approve: withReadOnly({ kind: 'enabled' }, readOnly), revoke }
    }
    const banner = BANNER_OF[settled.status]
    const approve: Control = banner === undefined ? { kind: 'enabled' } : { kind: 'disabled', reason: banner }
    return { ...none('notApproved', script.id, true, true), approve: withReadOnly(approve, readOnly) }
}

/** Which rows, labels and controls the Scripts section shows for one workspace. Pure. */
export function scriptRowsOf(input: ScriptRowsInput): ScriptsTable {
    const empty = { rows: [], add: false, limitReached: false, removeUnreadable: false, removeBlock: false, banner: null }
    if (!input.configReadable || input.read.state === 'config') {
        return { block: 'config-unreadable', ...empty }
    }
    if (input.read.state === 'newer') {
        return { block: 'newer', ...empty }
    }
    if (input.read.state === 'corrupt') {
        return { block: 'corrupt', ...empty, removeBlock: true }
    }
    const rows = input.read.entries.map(entry => rowOf(entry, input))
    const limitReached = rows.length >= SCRIPT_LIMITS.entriesWrite
    const key = input.view === 'loading' ? undefined : BANNER_OF[input.view.status]
    const banner: ApprovalsBanner | null = key === undefined ? null : {
        key,
        reset: key === 'approvalsCorrupt' ? withReadOnly({ kind: 'enabled' }, input.readOnly) : NO_CONTROL,
    }
    return {
        block: 'list',
        rows,
        add: !limitReached,
        limitReached,
        removeUnreadable: rows.some(row => row.label === 'corrupt'),
        removeBlock: false,
        banner,
    }
}

export interface ScriptsSpace {
    count: number
    /** UTF-8 bytes of the stored `scripts` block, the measure the mutators hold to the budget. */
    used: number
    limit: number
    left: number
}

/** How much of the scripts budget a workspace's stored config uses. */
export function scriptsSpace(config: unknown): ScriptsSpace {
    const block: unknown = isPlainObject(config) ? config.scripts : undefined
    let used = 0
    try {
        used = block === undefined ? 0 : new TextEncoder().encode(JSON.stringify(block)).length
    } catch {
        used = 0
    }
    return {
        count: readScripts(config).entries.length,
        used,
        limit: SCRIPTS_BYTES_MAX,
        left: Math.max(0, SCRIPTS_BYTES_MAX - used),
    }
}
