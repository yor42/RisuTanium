import type { ByteStore } from 'src/ts/storage/store/contract'
import type { KeptSealedClear, KeptSealedOptions, ToolGrantsClear } from './toolGrants'

/**
 * Script approvals: one script of one workspace, bound to the content hash it was approved with, keyed
 * `(workspaceId, scriptId)`. They live only in this byte-store key, on this device: never in the database, a `.bin` or a
 * `.rtb`. A restore overwrites the file with the empty v1 file (`clearScriptApprovalsForRestore`), whatever it held, so a
 * restored workspace's scripts need approval again. This file holds only approval state a restore voids; other device-local
 * script state uses another key.
 *
 * File v1: `{"v":1,"approvals":{[workspaceId]:{[scriptId]:{"hash","at"}}}}`. Every check reads the file afresh (no cache, no
 * broadcast). A file this build cannot read approves nothing and is kept: `newer` (a later `v`) only the restore clear
 * replaces; `corrupt` only the restore clear or the confirmed reset replaces. A workspace value that is not an object makes
 * the whole file `corrupt`, as the tool grants and folder links stores do.
 *
 * Nothing here may be imported by the script Worker or any module it loads.
 */
export const SCRIPT_APPROVALS_KEY = 'consent/script-approvals.json'

const SCRIPT_ID_PATTERN = /^[a-z0-9]{8}$/
const HASH_PATTERN = /^[0-9a-f]{64}$/
const ENTRY_KEYS: readonly string[] = ['hash', 'at']

/** The page's byte store, loaded on demand: a model-level importer of this file must not pull in the storage layer. */
async function getAppStore(): Promise<ByteStore> {
    return (await import('src/ts/storage/store/appStore')).getAppStore()
}

type Approvals = Record<string, Record<string, unknown>>

type Decoded =
    | { state: 'absent' }
    | { state: 'ok', approvals: Approvals, extra: Record<string, unknown> }
    | { state: 'newer' }
    | { state: 'corrupt' }

/** Every write is a step of this one chain, so two writes never interleave their read and write. */
let chain: Promise<void> = Promise.resolve()
/** While a restore holds the clear, nothing matches and no write is accepted. */
let sealed = false

/** A map without a prototype, so a workspace id such as `__proto__` is an ordinary key. */
function emptyMap<T>(): Record<string, T> {
    return Object.create(null) as Record<string, T>
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function decode(bytes: Uint8Array | null): Decoded {
    if (bytes === null) {
        return { state: 'absent' }
    }
    let data: unknown
    try {
        data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
        return { state: 'corrupt' }
    }
    if (!isRecord(data) || typeof data.v !== 'number' || !Number.isInteger(data.v) || data.v < 1) {
        return { state: 'corrupt' }
    }
    if (data.v > 1) {
        return { state: 'newer' }
    }
    if (!isRecord(data.approvals)) {
        return { state: 'corrupt' }
    }
    const approvals = emptyMap<Record<string, unknown>>()
    for (const [workspaceId, level] of Object.entries(data.approvals)) {
        if (!isRecord(level)) {
            return { state: 'corrupt' }
        }
        approvals[workspaceId] = Object.assign(emptyMap<unknown>(), level)
    }
    const extra = emptyMap<unknown>()
    for (const [key, value] of Object.entries(data)) {
        if (key !== 'v' && key !== 'approvals') {
            extra[key] = value
        }
    }
    return { state: 'ok', approvals, extra }
}

function encode(approvals: Approvals, extra: Record<string, unknown>): Uint8Array {
    return new TextEncoder().encode(JSON.stringify({ v: 1, approvals, ...extra }))
}

function cloneApprovals(approvals: Approvals): Approvals {
    const copy = emptyMap<Record<string, unknown>>()
    for (const [workspaceId, scripts] of Object.entries(approvals)) {
        copy[workspaceId] = Object.assign(emptyMap<unknown>(), scripts)
    }
    return copy
}

const EMPTY_FILE = (): Uint8Array => encode(emptyMap(), {})

/** An entry this build honours: exactly `hash` (a string) and optionally `at`. */
function honoured(entry: unknown, hash: string): boolean {
    return isRecord(entry) && Object.keys(entry).every(key => ENTRY_KEYS.includes(key))
        && typeof entry.hash === 'string' && entry.hash === hash
}

/**
 * Whether the stored file approves this script at this hash right now. Reads the file once, afresh; false while sealed,
 * for a file this build cannot read and on any error. Never rejects. It does not go through the write chain.
 */
export async function lookupScriptApproval(workspaceId: string, scriptId: string, hash: string): Promise<boolean> {
    try {
        if (sealed) {
            return false
        }
        const store = await getAppStore()
        const { bytes } = await store.read(SCRIPT_APPROVALS_KEY)
        if (sealed) {
            return false
        }
        const decoded = decode(bytes)
        if (decoded.state !== 'ok') {
            return false
        }
        const scripts = decoded.approvals[workspaceId]
        return scripts !== undefined && honoured(scripts[scriptId], hash)
    } catch {
        return false
    }
}

export type ApprovalRefusal = 'sealed' | 'newer' | 'unreadable' | 'write-failed'
type WriteResult = { ok: true } | { ok: false, reason: ApprovalRefusal }
export type ApproveResult = { ok: true } | { ok: false, reason: ApprovalRefusal | 'invalid' }

/** Returns whether the delta changed anything; an unchanged result writes nothing. */
type Delta = (approvals: Approvals) => boolean

/**
 * The guarded write step. The step is put on the chain synchronously: nothing is awaited before `chain.then`, so chained
 * calls run in call order and a later awaited call settles after every step queued before it. Over a `newer` or `corrupt`
 * file it writes nothing. Never rejects.
 */
function writeApprovals(delta: Delta): Promise<WriteResult> {
    if (sealed) {
        return Promise.resolve({ ok: false, reason: 'sealed' })
    }
    const step = chain.then(async (): Promise<WriteResult> => {
        try {
            if (sealed) {
                return { ok: false, reason: 'sealed' }
            }
            const store = await getAppStore()
            const { bytes } = await store.read(SCRIPT_APPROVALS_KEY)
            const decoded = decode(bytes)
            if (decoded.state === 'newer') {
                return { ok: false, reason: 'newer' }
            }
            if (decoded.state === 'corrupt') {
                return { ok: false, reason: 'unreadable' }
            }
            const base = decoded.state === 'ok' ? cloneApprovals(decoded.approvals) : emptyMap<Record<string, unknown>>()
            if (delta(base)) {
                await store.write(SCRIPT_APPROVALS_KEY, encode(base, decoded.state === 'ok' ? decoded.extra : {}), 'unconditional')
            }
            return { ok: true }
        } catch (error) {
            console.error('MCP: Failed to save the script approvals:', error)
            return { ok: false, reason: 'write-failed' }
        }
    })
    chain = step.then(() => undefined)
    return step
}

function validIds(workspaceId: string, scriptId: string): boolean {
    return typeof workspaceId === 'string' && workspaceId !== '' && typeof scriptId === 'string' && SCRIPT_ID_PATTERN.test(scriptId)
}

/** Records the approval of one script at one content hash, replacing the entry of that key. */
export function approveScript(workspaceId: string, scriptId: string, hash: string, at: number = Date.now()): Promise<ApproveResult> {
    if (!validIds(workspaceId, scriptId) || typeof hash !== 'string' || !HASH_PATTERN.test(hash)) {
        return Promise.resolve({ ok: false, reason: 'invalid' })
    }
    return writeApprovals((approvals) => {
        const scripts = (approvals[workspaceId] ??= emptyMap<unknown>())
        scripts[scriptId] = { hash, at }
        return true
    })
}

/** Takes back the approval of one script. Writes nothing when there is none. */
export function revokeScriptApproval(workspaceId: string, scriptId: string): Promise<ApproveResult> {
    if (!validIds(workspaceId, scriptId)) {
        return Promise.resolve({ ok: false, reason: 'invalid' })
    }
    return writeApprovals((approvals) => {
        const scripts = approvals[workspaceId]
        if (scripts === undefined || !Object.hasOwn(scripts, scriptId)) {
            return false
        }
        delete scripts[scriptId]
        if (Object.keys(scripts).length === 0) {
            delete approvals[workspaceId]
        }
        return true
    })
}

/** Drops every approval of a deleted workspace. False on any refusal or an invalid id, true otherwise. */
export async function removeWorkspaceScriptApprovals(workspaceId: string): Promise<boolean> {
    if (typeof workspaceId !== 'string' || workspaceId === '') {
        return false
    }
    const result = await writeApprovals((approvals) => {
        if (!Object.hasOwn(approvals, workspaceId)) {
            return false
        }
        delete approvals[workspaceId]
        return true
    })
    return result.ok
}

export type ScriptApprovalsStatus = 'absent' | 'ok' | 'newer' | 'corrupt' | 'sealed' | 'read-failed'

/** The state of the stored file, read afresh. */
export async function readScriptApprovalsStatus(): Promise<ScriptApprovalsStatus> {
    if (sealed) {
        return 'sealed'
    }
    try {
        const store = await getAppStore()
        const { bytes } = await store.read(SCRIPT_APPROVALS_KEY)
        return decode(bytes).state
    } catch {
        return 'read-failed'
    }
}

export type ScriptApprovalsView = { status: ScriptApprovalsStatus, hashes: ReadonlyMap<string, string> }

/**
 * What the stored file approves for one workspace, for display only: the status of the file and, when it is `ok`, the
 * approved hash of each script this build honours. The read is ordered after every write already queued on the chain, so
 * it never overtakes a revoke an edit or removal has just queued. It puts no step on the chain, so it never delays a write.
 * `sealed` is answered at once and re-checked after the wait and after the read. Never rejects and never writes.
 */
export async function readScriptApprovalsForWorkspace(workspaceId: string): Promise<ScriptApprovalsView> {
    const none = new Map<string, string>()
    if (sealed) {
        return { status: 'sealed', hashes: none }
    }
    const queued = chain
    let bytes: Uint8Array | null
    try {
        await queued
        if (sealed) {
            return { status: 'sealed', hashes: none }
        }
        const store = await getAppStore()
        bytes = (await store.read(SCRIPT_APPROVALS_KEY)).bytes
    } catch {
        return { status: 'read-failed', hashes: none }
    }
    if (sealed) {
        return { status: 'sealed', hashes: none }
    }
    const decoded = decode(bytes)
    if (decoded.state !== 'ok') {
        return { status: decoded.state, hashes: none }
    }
    const hashes = new Map<string, string>()
    const scripts = decoded.approvals[workspaceId]
    if (scripts !== undefined) {
        for (const [scriptId, entry] of Object.entries(scripts)) {
            if (isRecord(entry) && Object.keys(entry).every(key => ENTRY_KEYS.includes(key)) && typeof entry.hash === 'string') {
                hashes.set(scriptId, entry.hash)
            }
        }
    }
    return { status: 'ok', hashes }
}

export type ResetResult = { ok: true } | { ok: false, reason: 'sealed' | 'newer' | 'not-corrupt' | 'write-failed' }

/**
 * Replaces a corrupt file with the empty v1 file; the caller asks the user first. Writes only when a fresh read is
 * `corrupt`. Never rejects.
 */
export function resetCorruptScriptApprovals(): Promise<ResetResult> {
    if (sealed) {
        return Promise.resolve({ ok: false, reason: 'sealed' })
    }
    const step = chain.then(async (): Promise<ResetResult> => {
        try {
            if (sealed) {
                return { ok: false, reason: 'sealed' }
            }
            const store = await getAppStore()
            const { bytes } = await store.read(SCRIPT_APPROVALS_KEY)
            const decoded = decode(bytes)
            if (decoded.state === 'newer') {
                return { ok: false, reason: 'newer' }
            }
            if (decoded.state !== 'corrupt') {
                return { ok: false, reason: 'not-corrupt' }
            }
            await store.write(SCRIPT_APPROVALS_KEY, EMPTY_FILE(), 'unconditional')
            return { ok: true }
        } catch (error) {
            console.error('MCP: Failed to reset the script approvals:', error)
            return { ok: false, reason: 'write-failed' }
        }
    })
    chain = step.then(() => undefined)
    return step
}

/**
 * The restore's clear. Seals first (before any await), so nothing matches and no write is accepted from this moment, then
 * writes the empty v1 file on the chain over any file, newer or unreadable included. `ok:true` keeps the seal until
 * `release()` (a stopped restore); a landed restore keeps it until the page reloads. `ok:false` releases the seal itself
 * and names the cause. Never rejects.
 *
 * With `{ onFailure: 'keep-sealed' }` a failure keeps the seal and returns `release`, and the result also says whether the
 * clear removed anything. That is one read of the file before the write: no workspace entry gives false; an entry, a file
 * this build cannot read, or a read that fails gives true, since the write replaces whatever was there. A failed read
 * never fails the clear.
 */
export async function clearScriptApprovalsForRestore(): Promise<ToolGrantsClear>
export async function clearScriptApprovalsForRestore(options: KeptSealedOptions): Promise<KeptSealedClear>
export async function clearScriptApprovalsForRestore(options?: KeptSealedOptions): Promise<ToolGrantsClear | KeptSealedClear> {
    const keepSealed = options !== undefined
    sealed = true
    const release = () => { sealed = false }
    const step = chain.then(async (): Promise<ToolGrantsClear | KeptSealedClear> => {
        try {
            const store = await getAppStore()
            let removed = false
            if (keepSealed) {
                try {
                    const decoded = decode((await store.read(SCRIPT_APPROVALS_KEY)).bytes)
                    removed = decoded.state === 'absent' ? false
                        : decoded.state === 'ok' ? Object.keys(decoded.approvals).length > 0
                        : true
                } catch {
                    removed = true
                }
            }
            await store.write(SCRIPT_APPROVALS_KEY, EMPTY_FILE(), 'unconditional')
            return keepSealed ? { ok: true, release, removed } : { ok: true, release }
        } catch (error) {
            console.error('MCP: Failed to clear the script approvals:', error)
            const detail = error instanceof Error ? error.message : String(error)
            return keepSealed ? { ok: false, detail, release } : { ok: false, detail }
        }
    })
    chain = step.then(() => undefined)
    const result = await step
    if (!result.ok && !keepSealed) {
        release()
    }
    return result
}

/** Forgets the chain and the seal between tests. */
export function resetScriptApprovalsForTests(): void {
    chain = Promise.resolve()
    sealed = false
}
