import { sha256Hex } from '../../../assetHash'
import { getPageStorageMode } from '../../../storage/pageStorageMode'
import { isAndroidTransport, isDesktopTransport } from '../../../storage/tauriByteTransport'
import type { ByteStore, StoreCondition, StoreVersion } from '../../../storage/store/contract'
import { StoreVersionConflictError } from '../../../storage/store/errors'
import { isRunnerPage } from '../../utility/schedules/runnerPage'
import { parseNodeWorkspaceCanon } from '../../utility/nodeWorkspace/nodeWorkspaceAddress'
import { createFolderBackend, mintWriteTemp, mintWriteToken, type FolderAddress, type FolderBackend, type FolderCode } from './folderBackend'
import {
    blobKeyOf, classifyFolderUndo, decodeIndex, encodeIndex, FOLDER_UNDO_BLOB_MAX, FOLDER_UNDO_BLOB_PREFIX, FOLDER_UNDO_CAPS,
    FOLDER_UNDO_INDEX_KEY, liveEffects, newEntryId, olderGoneRuns, ownsEntry, folderUndoOffer, planFolderUndo, replyScope, selectCaps, selectSweep, selectTrim, selectWorkspaceCaps, stepScope,
    type UndoEffect, type FolderUndoEntry, type FolderUndoIndex, type FolderUndoOffer, type FolderUndoOwner, type FolderUndoPlan, type Observed,
    type PlannedAction, type UndoScope, type FolderUndoLimits,
} from './folderUndoPlan'
import type { FolderGrantView, GrantSubject } from './folderGrants'

export { FOLDER_UNDO_BLOB_MAX, FOLDER_UNDO_CAPS }

/**
 * The folder undo journal (#1269, T6-3b): an intent log of every folder write, kept in the page's byte store under
 * `consent/folder-undo/`, and the undo engine over it. Locking: one FIFO lock per root (`withFolderLock`) outside, the one
 * journal queue (`journalStep`) inside. A queue link does byte-store I/O only; it never awaits a lock and never calls the
 * folder backend, so a slow root cannot stall another workspace's journal and a lock holder waiting on a link cannot
 * deadlock. Hashes and Rust operations run under the lock, outside any link. Results are codes, never text.
 *
 * MC-350: an index this build cannot read, or a newer one, is never written, trimmed or swept, and no link touches a blob.
 */

// ---- the API types ----

export type FolderJournalStatus = 'ok' | 'disabled'

export type FolderJournalOp =
    | { op: 'create', rel: string, bytes: Uint8Array }
    | { op: 'replace', rel: string, bytes: Uint8Array, preHash: string, preImage?: Uint8Array }
    | { op: 'delete', rel: string, preHash: string, preImage?: Uint8Array }
    | { op: 'move', rel: string, to: string, preHash: string, preImage?: Uint8Array }

export type JournaledWriteInput = {
    ws: string
    conv: string | null
    run: string | null
    canon: string
    op: FolderJournalOp
    /** keep: a copy is promised; no-copy: an entry without a copy; off: the journal was unusable at the preview, no entry. */
    undo: 'keep' | 'no-copy' | 'off'
    signal: AbortSignal
}

export type JournaledWriteResult =
    /** `verified` is present only as `false`: the write landed but its read-back could not be confirmed. Its entry is settled done all the same. */
    | { ok: true, entryId: string | null, settled: boolean, verified?: false }
    | { ok: false, kind: 'code', code: FolderCode }
    | { ok: false, kind: 'copy-failed' }
    | { ok: false, kind: 'stopped' }
    | { ok: false, kind: 'unknown', entryId: string | null }

export type FolderUndoItem = {
    id: string
    at: number
    run: string | null
    conv: string | null
    op: 'create' | 'replace' | 'delete' | 'move'
    rel: string
    to?: string
    isUndo: boolean
    undoable: 'yes' | 'no-copy' | 'copy-unreadable' | 'no-live-effect'
}
/** `olderGone` names the runs known to have lost older changes (`olderGoneRuns`); it is present only when not empty. */
export type FolderUndoListing = { status: FolderJournalStatus, items: FolderUndoItem[], hiddenOtherFolder: number, olderGone?: ReadonlySet<string> }

/** `rest`: the person accepted that older changes of the reply are gone. */
export type FolderUndoScope = { kind: 'step', id: string } | { kind: 'reply', run: string, rest?: true }
export type FolderUndoSkip = { rel: string, reason: 'blocked' | 'unrestorable' | 'too-large' | 'chained' }
export type FolderUndoStop =
    | { kind: 'changed', rel: string }
    | { kind: 'failed', rel: string, reason: 'copy-failed' | 'in-use' | 'read-only' | 'blocked' | 'io' | 'unknown' }
export type FolderUndoResult = {
    restored: number
    total: number
    stop: FolderUndoStop | null
    skipped: FolderUndoSkip[]
    /** Paths whose replaced content was over the copy limit: "this undo can't be undone". */
    noCopy: string[]
}
export type FolderUndoTicket = { readonly token: symbol }
export type FolderUndoPrecheck =
    | { kind: 'refused', reason: 'not-consented' | 'root-missing' | 'root-revoked' | 'root-unopened' | 'journal-disabled' | 'empty-scope' }
    | { kind: 'done', result: FolderUndoResult }
    /** A reply without `rest` that is known to have lost older changes: no copy was read, and nothing was hashed, pinned or written. */
    | { kind: 'older-gone' }
    | {
        kind: 'choose'
        ticket: FolderUndoTicket
        /** The changed files Restore anyway would restore, then every file that is left alone, as the result will name it. */
        conflicts: { rel: string, reason: 'conflict' | FolderUndoSkip['reason'] }[]
        offer: FolderUndoOffer
    }

// ---- module state ----

/** Entries of a write or undo action whose Rust call is under way or whose outcome is unknown, in this launch. */
const inFlight = new Set<string>()
/** The ids a running pre-check or a running answer protects from the limits. A choice that waits for its answer protects nothing. */
const pins = new Map<symbol, string[]>()
const tickets = new Map<symbol, TicketState>()
/** Roots whose pending entries this launch has resolved. */
const resolved = new Set<string>()
/** Verified undo copies by key, for listing only; execution always reads the copy again. */
const blobChecked = new Map<string, boolean>()
const locks = new Map<string, Promise<void>>()
/**
 * The id of the last change of each reply (owner, root and run) that landed in this launch, which the reply's next change
 * names. A reply lives in one page, so module memory is enough; it protects nothing from eviction.
 */
const lastLanded = new Map<string, string>()
let queueTail: Promise<void> = Promise.resolve()

/**
 * A ticket keeps no native address for a grant: `canon` is the workspace's folder and is null for a grant ticket, whose
 * `grantId` is checked again by `executeGrantFolderUndo` against the handle of the execution's own undo run. A ticket holds
 * no journal entry: the limits may remove its changes while it waits, and its answer checks the journal again.
 */
type TicketState = {
    owner: string | FolderUndoOwner
    grantId: string | null
    canon: string | null
    rootKey: string
    scope: UndoScope
    entries: FolderUndoEntry[]
    observed: Map<string, Observed>
    /** The keys of the copies the pre-check read and verified; its answer restores from no other. */
    copies: ReadonlySet<string>
    used: boolean
}

/** Drops the module state, as a new launch would. */
export function resetFolderUndoForTests(): void {
    inFlight.clear()
    pins.clear()
    tickets.clear()
    resolved.clear()
    blobChecked.clear()
    locks.clear()
    lastLanded.clear()
    queueTail = Promise.resolve()
}

/** Resolves once every queued journal link has finished. */
export async function settleFolderJournalForTests(): Promise<void> {
    for (;;) {
        const tail = queueTail
        await tail
        if (tail === queueTail) {
            return
        }
    }
}

// ---- lock and queue ----

function withFolderLock<T>(rootKey: string, fn: () => Promise<T>): Promise<T> {
    const previous = locks.get(rootKey) ?? Promise.resolve()
    const run = previous.then(fn)
    const tail = run.then(() => undefined, () => undefined)
    locks.set(rootKey, tail)
    void tail.then(() => {
        if (locks.get(rootKey) === tail) {
            locks.delete(rootKey)
        }
    })
    return run
}

function journalStep<T>(fn: () => Promise<T>): Promise<T> {
    const next = queueTail.then(fn, fn)
    queueTail = next.then(() => undefined, () => undefined)
    return next
}

// ---- byte store ----

async function getAppStore(): Promise<ByteStore> {
    return (await import('src/ts/storage/store/appStore')).getAppStore()
}

/** `version` is the index key's version at the read (null on a store that has none); a conditional write presents it. */
type IndexRead = { kind: 'ok', index: FolderUndoIndex, missing: boolean, version: StoreVersion | null } | { kind: 'disabled' }

/**
 * Whether several pages share this journal: true only on the store that enforces `ifVersion` atomically, which is the Node
 * server's. Its index writes are conditional, its foreign entries get a grace, its times are the server's and its caps apply
 * to each workspace; the Tauri stores keep their unconditional writes, the local clock and one set of caps for the journal.
 */
function sharedJournal(store: ByteStore): boolean {
    return store.capabilities.conditionalWrites
}

/**
 * The journal's clock: the page's own, plus on a shared journal the server's offset measured once per page life (a device
 * clock that jumps after the measurement shifts this page's stamps by the jump, which the design accepts). Every `at`, entry
 * id and boot `now` reads it, never `Date.now()`.
 */
async function journalNow(store: ByteStore): Promise<number> {
    if (!sharedJournal(store)) {
        return Date.now()
    }
    const { nodeCaps } = await import('src/ts/storage/nodeStorage')
    return Date.now() + (await nodeCaps()).serverClockOffset
}

/** How long another page's pending entry is presumed to belong to a write still in flight: the journal's clock, not this page's. */
const FOREIGN_ENTRY_GRACE_MS = 10 * 60_000

/** journalNow of the page's store; an unavailable store or a failed clock reads as the page's own time, and the link that follows fails on its own terms. */
async function stampNow(): Promise<number> {
    try {
        return await journalNow(await getAppStore())
    } catch {
        return Date.now()
    }
}

/** The most times a link re-runs from its read after another page moved the index. */
const MAX_LINK_ATTEMPTS = 5

/** Runs one link attempt, again from its read after a version conflict on a shared journal, up to `MAX_LINK_ATTEMPTS`; the last conflict is thrown. */
async function retryOnConflict<T>(store: ByteStore, attempt: () => Promise<T>): Promise<T> {
    for (let tries = 1; ; tries++) {
        try {
            return await attempt()
        } catch (error) {
            if (!sharedJournal(store) || !(error instanceof StoreVersionConflictError) || tries >= MAX_LINK_ATTEMPTS) {
                throw error
            }
        }
    }
}

/** A fresh read with the decode check every link applies: unreadable, newer or failing reads disable the link. */
async function readIndex(store: ByteStore): Promise<IndexRead> {
    try {
        const { bytes, version } = await store.read(FOLDER_UNDO_INDEX_KEY)
        if (bytes === null) {
            return { kind: 'ok', index: { v: 1, entries: [] }, missing: true, version }
        }
        const decoded = decodeIndex(bytes)
        return decoded.kind === 'ok' ? { kind: 'ok', index: decoded.index, missing: false, version } : { kind: 'disabled' }
    } catch (error) {
        console.error('Folder: Failed to read the undo journal:', error)
        return { kind: 'disabled' }
    }
}

/** A journal key write; a directory flush that did not happen counts as written, with a warning (MC-9441). */
async function putKey(store: ByteStore, key: string, bytes: Uint8Array, condition: StoreCondition = 'unconditional'): Promise<void> {
    const result = await store.write(key, bytes, condition)
    if (result.flushed === false) {
        console.warn('Folder: The undo journal was written without a confirmed flush')
    }
}

/** The index write of a link: conditional on the version the link read when the journal is shared, else unconditional. */
async function putIndex(store: ByteStore, read: { version: StoreVersion | null }, entries: readonly FolderUndoEntry[]): Promise<void> {
    const condition: StoreCondition = sharedJournal(store) && read.version !== null ? { ifVersion: read.version } : 'unconditional'
    await putKey(store, FOLDER_UNDO_INDEX_KEY, encodeIndex(entries), condition)
}

async function deleteBlobs(store: ByteStore, keys: readonly string[]): Promise<void> {
    for (const key of keys) {
        try {
            await store.delete(key, 'unconditional')
        } catch (error) {
            // Left to the sweep.
            console.warn('Folder: An undo copy could not be removed:', error)
        }
    }
}

function randomHex(bytes: number): string {
    const buffer = new Uint8Array(bytes)
    crypto.getRandomValues(buffer)
    return Array.from(buffer, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function mintEntryId(now: number, after: string | null = null): string {
    return newEntryId(now, randomHex(8), after)
}

function dirOf(rel: string): string {
    const at = rel.lastIndexOf('/')
    return at < 0 ? '' : rel.slice(0, at)
}

function protectedNow(): Set<string> {
    const ids = new Set(inFlight)
    for (const list of pins.values()) {
        for (const id of list) {
            ids.add(id)
        }
    }
    return ids
}

// ---- links ----

/**
 * The limits that apply to this journal: the fixed ones, unless the journal is shared, where the server's answer says them.
 * A server that sends no limits has the fixed ones. Null means the page does not know the operator's limits, so it must
 * remove nothing because of a limit.
 */
async function undoLimitsOf(store: ByteStore): Promise<FolderUndoLimits | null> {
    if (!sharedJournal(store)) {
        return FOLDER_UNDO_CAPS
    }
    const { nodeCaps } = await import('src/ts/storage/nodeStorage')
    const limits = (await nodeCaps()).workspaceUndo
    if (limits === 'default') {
        return FOLDER_UNDO_CAPS
    }
    return limits ? { entries: limits.changes, bytes: limits.bytes, days: limits.days } : null
}

/** The ids over the caps: per workspace on a shared journal, over the whole journal otherwise. */
function capsOf(store: ByteStore, index: FolderUndoIndex, guard: ReadonlySet<string>, limits: FolderUndoLimits): string[] {
    return sharedJournal(store) ? selectWorkspaceCaps(index, guard, limits) : selectCaps(index, guard, limits)
}

/** One link: the blob (when given) durably, then the index with the entry. A failure leaves no index naming an unwritten blob. */
function appendLink(entry: FolderUndoEntry, blob: Uint8Array | null): Promise<boolean> {
    return journalStep(async () => {
        try {
            const store = await getAppStore()
            return await retryOnConflict(store, async () => {
                const read = await readIndex(store)
                if (read.kind !== 'ok') {
                    return false
                }
                if (blob !== null && entry.preKey !== null) {
                    await putKey(store, entry.preKey, blob)
                }
                try {
                    await putIndex(store, read, [...read.index.entries, entry])
                } catch (error) {
                    if (blob !== null && entry.preKey !== null) {
                        await deleteBlobs(store, [entry.preKey])
                    }
                    throw error
                }
                return true
            })
        } catch (error) {
            console.error('Folder: Failed to append to the undo journal:', error)
            return false
        }
    })
}

/** One link: the entry leaves the index first, then its blob. A missing id is a no-op. */
function removeLink(id: string): Promise<void> {
    return journalStep(async () => {
        try {
            const store = await getAppStore()
            await retryOnConflict(store, async () => {
                const read = await readIndex(store)
                if (read.kind !== 'ok') {
                    return
                }
                const entry = read.index.entries.find((candidate) => candidate.id === id)
                if (entry === undefined) {
                    return
                }
                await putIndex(store, read, read.index.entries.filter((candidate) => candidate.id !== id))
                if (entry.preKey !== null) {
                    await deleteBlobs(store, [entry.preKey])
                }
            })
        } catch (error) {
            console.error('Folder: Failed to remove an undo journal entry:', error)
        }
    }).finally(() => inFlight.delete(id))
}

/** One link: marks the entry done. True when settled; a missing id is a no-op that never re-inserts the entry. */
function doneLink(id: string): Promise<boolean> {
    return journalStep(async () => {
        try {
            const store = await getAppStore()
            return await retryOnConflict(store, async () => {
                const read = await readIndex(store)
                if (read.kind !== 'ok') {
                    return false
                }
                if (!read.index.entries.some((entry) => entry.id === id)) {
                    return true
                }
                const entries = read.index.entries.map((entry) => entry.id === id ? { ...entry, state: 'done' as const } : entry)
                await putIndex(store, read, entries)
                return true
            })
        } catch (error) {
            console.error('Folder: Failed to settle an undo journal entry:', error)
            return false
        }
    })
}

/** One link after an append: the caps. The protected set is read when the link runs. */
function capsLink(): Promise<void> {
    return journalStep(async () => {
        try {
            const store = await getAppStore()
            const limits = await undoLimitsOf(store)
            if (limits === null) {
                return
            }
            await retryOnConflict(store, async () => {
                const read = await readIndex(store)
                if (read.kind !== 'ok') {
                    return
                }
                const evict = new Set(capsOf(store, read.index, protectedNow(), limits))
                if (evict.size === 0) {
                    return
                }
                const keys = read.index.entries.filter((entry) => evict.has(entry.id) && entry.preKey !== null).map((entry) => entry.preKey as string)
                await putIndex(store, read, read.index.entries.filter((entry) => !evict.has(entry.id)))
                await deleteBlobs(store, keys)
            })
        } catch (error) {
            console.error('Folder: Failed to apply the undo journal caps:', error)
        }
    })
}
// ---- keys and status ----

export async function folderRootKey(canon: string): Promise<string> {
    // A Node canon names a server folder, not a path: it hashes its own pair and is never folded as a path.
    const nodeId = parseNodeWorkspaceCanon(canon)
    if (nodeId !== null) {
        return await sha256Hex(new TextEncoder().encode(JSON.stringify(['node-workspace', nodeId])))
    }
    const { folderRootFold } = await import('./folderConsent')
    return await sha256Hex(new TextEncoder().encode(JSON.stringify(folderRootFold(canon))))
}

export function folderJournalStatus(): Promise<FolderJournalStatus> {
    return journalStep(async () => {
        const read = await readIndex(await getAppStore())
        return read.kind === 'ok' ? 'ok' as const : 'disabled' as const
    }).catch(() => 'disabled' as const)
}

// ---- observation ----

type Seen = { kind: 'file', hash: string, size: number, mode: number | null } | { kind: 'absent' } | { kind: 'code', code: FolderCode }

async function seeHash(backend: FolderBackend, at: string | FolderAddress, rel: string): Promise<Seen> {
    const result = await backend.hash(at, rel)
    if (result.ok === true) {
        return { kind: 'file', hash: result.hash, size: result.size, mode: result.mode }
    }
    return result.code === 'not-found' ? { kind: 'absent' } : { kind: 'code', code: result.code }
}

function seenState(seen: Seen): string {
    return seen.kind === 'file' ? seen.hash : seen.kind === 'absent' ? 'absent' : 'blocked'
}

// ---- pending resolution ----

/** A code that aborts a resolution and leaves the entries pending: the observation says nothing about the folder's state. A grant's codes included, so a lost handle never reads as "absent". */
const RESOLVE_ABORT_CODES: readonly FolderCode[] = ['root-missing', 'root-revoked', 'not-consented', 'io', 'grant-expired', 'bad-handle', 'no-right', 'identity-changed']

/** What a resolution addresses: a workspace's folder by its canon, or a grant's folder by its handle and barrier. */
type ResolveAt = { kind: 'root', canon: string } | { kind: 'grant', handle: string, holds: () => boolean }

function doneStateHolds(entry: FolderUndoEntry, state: (rel: string) => string): boolean {
    switch (entry.op) {
        case 'create':
        case 'replace':
            return state(entry.rel) === entry.postHash
        case 'delete':
            return state(entry.rel) === 'absent'
        case 'move':
            return state(entry.rel) === 'absent' && state(entry.to ?? '') === entry.postHash
        default:
            return true
    }
}

function preStateHolds(entry: FolderUndoEntry, state: (rel: string) => string): boolean {
    switch (entry.op) {
        case 'create':
            return state(entry.rel) === 'absent'
        case 'replace':
        case 'delete':
            return state(entry.rel) === entry.preHash
        case 'move':
            return state(entry.rel) === entry.preHash && state(entry.to ?? '') === 'absent'
        default:
            return false
    }
}

/**
 * The pending entries of the root a previous launch (or an unresolved lazy pass) left: done state promotes, pre state
 * removes the entry and its blob and then its temp, anything else becomes done. Called with the root lock held. The root is
 * marked resolved only after the root check is ok and the authority still holds (a binding that holds the canon, or a grant's
 * barrier); any abort leaves the entries pending and inert for a later use to retry. Resolution is physical, so whichever
 * pass reaches a root first resolves every previous-launch entry there, whoever owns it. This launch's in-flight entries are
 * never touched. Never throws.
 */
async function resolveHeld(rootKey: string, resolveAt: ResolveAt): Promise<void> {
    if (resolved.has(rootKey)) {
        return
    }
    try {
        const backend = createFolderBackend()
        const at: string | FolderAddress = resolveAt.kind === 'root' ? resolveAt.canon : { handle: resolveAt.handle }
        if (resolveAt.kind === 'grant' && !resolveAt.holds()) {
            return
        }
        if (!(await backend.checkRoot(at)).ok) {
            return
        }
        if (resolveAt.kind === 'root') {
            const { canon } = resolveAt
            const { listFolderBindings } = await import('./folderConsent')
            if (!(await listFolderBindings()).some((binding) => binding.canon === canon)) {
                return
            }
        } else if (!resolveAt.holds()) {
            return
        }
        // A native write of an earlier page may still be running; resolving now could remove the copy of a write that has not landed.
        // A failed or unreadable answer counts as outstanding, and the entries stay pending for a later pass.
        if (await backend.writesOutstanding()) {
            return
        }
        // On a shared journal a pending entry outside this page's in-flight set may be another page's live write: one younger than
        // the grace, on the journal's (server) clock, is left alone and the root stays unresolved on this pass.
        let deferred = false
        const snapshot = await journalStep(async (): Promise<FolderUndoEntry[] | null> => {
            const store = await getAppStore()
            const read = await readIndex(store)
            if (read.kind !== 'ok') {
                return null
            }
            const shared = sharedJournal(store)
            const now = shared ? await journalNow(store) : 0
            return read.index.entries.filter((entry) => {
                if (entry.state !== 'pending' || entry.rootKey !== rootKey || inFlight.has(entry.id)) {
                    return false
                }
                if (shared && now - entry.at < FOREIGN_ENTRY_GRACE_MS) {
                    deferred = true
                    return false
                }
                return true
            })
        })
        if (snapshot === null) {
            return
        }
        const verdicts = new Map<string, 'done' | 'pre'>()
        for (const entry of snapshot) {
            const states = new Map<string, string>()
            for (const rel of entry.op === 'move' ? [entry.rel, entry.to ?? ''] : [entry.rel]) {
                const seen = await seeHash(backend, at, rel)
                if (seen.kind === 'code' && RESOLVE_ABORT_CODES.includes(seen.code)) {
                    return
                }
                states.set(rel, seenState(seen))
            }
            const state = (rel: string): string => states.get(rel) ?? 'blocked'
            verdicts.set(entry.id, doneStateHolds(entry, state) ? 'done' : preStateHolds(entry, state) ? 'pre' : 'done')
        }
        const temps = await journalStep(async (): Promise<{ rel: string, tmp: string }[] | null> => {
            try {
                const store = await getAppStore()
                return await retryOnConflict(store, async () => {
                    const read = await readIndex(store)
                    if (read.kind !== 'ok') {
                        return null
                    }
                    const removed: FolderUndoEntry[] = []
                    const entries: FolderUndoEntry[] = []
                    for (const entry of read.index.entries) {
                        const verdict = entry.state === 'pending' ? verdicts.get(entry.id) : undefined
                        if (verdict === 'pre') {
                            removed.push(entry)
                        } else {
                            entries.push(verdict === 'done' ? { ...entry, state: 'done' } : entry)
                        }
                    }
                    if (verdicts.size > 0) {
                        await putIndex(store, read, entries)
                    }
                    await deleteBlobs(store, removed.filter((entry) => entry.preKey !== null).map((entry) => entry.preKey as string))
                    return removed.filter((entry) => entry.tmp !== null).map((entry) => ({ rel: entry.rel, tmp: entry.tmp as string }))
                })
            } catch (error) {
                console.error('Folder: Failed to resolve the undo journal:', error)
                return null
            }
        })
        if (temps === null) {
            return
        }
        for (const { rel, tmp } of temps) {
            await backend.removeTemp(at, dirOf(rel), tmp, mintWriteToken())
        }
        if (!deferred) {
            resolved.add(rootKey)
        }
    } catch (error) {
        console.error('Folder: Failed to resolve pending folder writes:', error)
    }
}

// ---- model write ----

function opSource(op: FolderJournalOp): { rel: string, preHash: string } {
    return { rel: op.rel, preHash: op.op === 'create' ? 'absent' : op.preHash }
}

/**
 * A folder write with its intent logged first: the pre-image copy and the pending entry are durable before the Rust call,
 * and the entry is settled or removed after it. Takes the root lock itself; the caller must not hold it.
 */
export async function journaledWrite(input: JournaledWriteInput): Promise<JournaledWriteResult> {
    const rootKey = await folderRootKey(input.canon)
    return await withFolderLock(rootKey, () => writeHeld({
        at: input.canon, resolveAt: { kind: 'root', canon: input.canon }, owner: input.ws, holds: null,
        conv: input.conv, run: input.run, op: input.op, undo: input.undo, signal: input.signal,
    }, rootKey))
}

/** The `ws`/`owner` pair of an entry: a workspace id names its workspace, a grant owner leaves `ws` null. */
function ownerFields(owner: string | FolderUndoOwner): { ws: string, owner?: undefined } | { ws: null, owner: FolderUndoOwner } {
    return typeof owner === 'string' ? { ws: owner } : { ws: null, owner }
}

type WriteSpec = {
    at: string | FolderAddress
    resolveAt: ResolveAt
    owner: string | FolderUndoOwner
    /** A grant's synchronous barrier; null for a workspace write. */
    holds: (() => boolean) | null
    conv: string | null
    run: string | null
    op: FolderJournalOp
    undo: 'keep' | 'no-copy' | 'off'
    signal: AbortSignal
    /** A grant's automatic create: the native call carries `auto: true`. Only a create passes it on. */
    auto?: true
}

/**
 * The one write core of a workspace write and a grant write, called with the root lock held. A grant's order is `holds`
 * on entry, resolution, hash check, the entry's append, the abort signal, then `holds` again and the native call with no
 * await in between: a seal or delete that lands while the append is under way stops the write and removes its entry.
 */
async function writeHeld(spec: WriteSpec, rootKey: string): Promise<JournaledWriteResult> {
    const { at, op, signal, holds } = spec
    if (holds !== null && !holds()) {
        return { ok: false, kind: 'code', code: 'grant-expired' }
    }
    const backend = createFolderBackend()
    await resolveHeld(rootKey, spec.resolveAt)

    const source = opSource(op)
    const seen = await seeHash(backend, at, source.rel)
    if (seen.kind === 'code') {
        return { ok: false, kind: 'code', code: seen.code }
    }
    if (seenState(seen) !== source.preHash) {
        return { ok: false, kind: 'code', code: 'changed' }
    }
    const mode = op.op === 'create' ? null : seen.kind === 'file' ? seen.mode : null

    const keepsImage = spec.undo === 'keep' && op.op !== 'create'
    let image: Uint8Array | null = null
    if (keepsImage) {
        if (op.preImage === undefined || await sha256Hex(op.preImage) !== op.preHash) {
            return { ok: false, kind: 'copy-failed' }
        }
        image = op.preImage
    }

    const tmp = op.op === 'create' || op.op === 'replace' ? mintWriteTemp() : null
    const reply = spec.run === null ? null : JSON.stringify([spec.owner, rootKey, spec.run])
    let entry: FolderUndoEntry | null = null
    if (spec.undo !== 'off') {
        const stamp = await stampNow()
        // Minted once, before the append: a retried conditional write reuses the id and its copy key.
        const id = mintEntryId(stamp, reply === null ? null : lastLanded.get(reply) ?? null)
        const postHash = op.op === 'delete' ? 'absent' : op.op === 'move' ? op.preHash : await sha256Hex(op.bytes)
        const candidate: FolderUndoEntry = {
            id, at: stamp, state: 'pending', run: spec.run, conv: spec.conv, ...ownerFields(spec.owner), rootKey,
            op: op.op, rel: op.rel, preKey: image === null ? null : blobKeyOf(id), preHash: source.preHash, postHash, mode, tmp,
            size: image === null ? 0 : image.byteLength,
        }
        if (op.op === 'move') {
            candidate.to = op.to
        }
        if (await appendLink(candidate, image)) {
            entry = candidate
            inFlight.add(id)
            void capsLink()
        } else if (spec.undo === 'keep') {
            return { ok: false, kind: 'copy-failed' }
        }
    }

    if (signal.aborted) {
        if (entry !== null) {
            await removeLink(entry.id)
        }
        return { ok: false, kind: 'stopped' }
    }
    if (holds !== null && !holds()) {
        if (entry !== null) {
            await removeLink(entry.id)
        }
        return { ok: false, kind: 'code', code: 'grant-expired' }
    }

    const result = op.op === 'create'
        ? await backend.write(at, op.rel, op.bytes, 'absent', tmp as string, undefined, spec.auto)
        : op.op === 'replace'
            ? await backend.write(at, op.rel, op.bytes, op.preHash, tmp as string)
            : op.op === 'delete'
                ? await backend.delete(at, op.rel, op.preHash, mintWriteToken())
                : await backend.move(at, op.rel, op.to, op.preHash, mintWriteToken())
    if (result.ok === true) {
        const unverified = result.verified === false ? { verified: false as const } : {}
        if (entry === null) {
            return { ok: true, entryId: null, settled: true, ...unverified }
        }
        // Only a change that landed and has an entry may be named by a later id, whether or not the entry can be settled.
        if (reply !== null) {
            lastLanded.set(reply, entry.id)
        }
        const settled = await doneLink(entry.id)
        if (settled) {
            // The append-time pass did not count this entry while it was pending; the caps are applied again now that it is done,
            // with the entry still in flight so the pass never evicts the write it follows.
            await capsLink()
            inFlight.delete(entry.id)
        }
        return { ok: true, entryId: entry.id, settled, ...unverified }
    }
    if ('unknown' in result) {
        return { ok: false, kind: 'unknown', entryId: entry?.id ?? null }
    }
    if (entry !== null) {
        await removeLink(entry.id)
    }
    return { ok: false, kind: 'code', code: result.code }
}

export type FolderGrantWriteInput = {
    handle: string
    rootKey: string
    sub: GrantSubject
    conv: string | null
    run: string | null
    op: FolderJournalOp
    /** keep: a copy is promised; no-copy: an entry without a copy; off: no entry (a Once grant, or an unusable journal). */
    undo: 'keep' | 'no-copy' | 'off'
    signal: AbortSignal
    /** The grant's synchronous barrier (`folderGrantSubjectHolds` of its subject). */
    holds: () => boolean
    /** An automatic create under an armed grant: the native write carries `auto: true`. Ignored for every op but a create. */
    auto?: true
}

/**
 * A grant's folder write: `journaledWrite`'s write core addressed by the grant's handle, with an entry owned by the grant's
 * subject (`ws` null) when `undo` is not `off`. `holds` is checked on entering the lock and again, after the entry's append,
 * right before the native call with no await in between, so a write never follows a barrier that stopped holding; a barrier
 * that fails removes the entry and answers `grant-expired`, as the native revoke would. A previous launch's pending entries at
 * the root are resolved through the grant's own handle. Takes the root lock itself.
 */
export async function folderGrantWrite(input: FolderGrantWriteInput): Promise<JournaledWriteResult> {
    const { handle, holds } = input
    return await withFolderLock(input.rootKey, () => writeHeld({
        at: { handle }, resolveAt: { kind: 'grant', handle, holds }, owner: { kind: 'grant', sub: input.sub }, holds,
        conv: input.conv, run: input.run, op: input.op, undo: input.undo, signal: input.signal,
        ...(input.auto === true ? { auto: true as const } : {}),
    }, input.rootKey))
}

// ---- listing ----

async function boundTo(ws: string, canon: string): Promise<boolean> {
    const { getFolderConsent } = await import('./folderConsent')
    return (await getFolderConsent(ws)) === canon
}

async function verifiedBlob(store: ByteStore, key: string, hash: string): Promise<Uint8Array | null> {
    try {
        const { bytes } = await store.read(key)
        if (bytes === null || await sha256Hex(bytes) !== hash) {
            return null
        }
        return bytes
    } catch {
        return null
    }
}

async function listedBlobOk(store: ByteStore, key: string, hash: string): Promise<boolean> {
    const cached = blobChecked.get(key)
    if (cached !== undefined) {
        return cached
    }
    const ok = (await verifiedBlob(store, key, hash)) !== null
    blobChecked.set(key, ok)
    return ok
}

/**
 * The done entries of the workspace and its current folder, newest first; `mark` and pending entries are never listed. Every
 * kept change is listed, so each can be undone from the list; the journal can hold more entries than its `entries` limit.
 */
export async function listFolderUndo(ws: string, canon: string): Promise<FolderUndoListing> {
    try {
        const store = await getAppStore()
        const read = await journalStep(() => readIndex(store))
        if (read.kind !== 'ok') {
            return { status: 'disabled', items: [], hiddenOtherFolder: 0 }
        }
        if (!(await boundTo(ws, canon))) {
            return { status: 'ok', items: [], hiddenOtherFolder: 0 }
        }
        const listed = await listedItems(store, read.index.entries, (entry) => ownsEntry(entry, ws), await folderRootKey(canon))
        const olderGone = olderGoneRuns(read.index.entries, ws, await folderRootKey(canon))
        return { status: 'ok', items: listed.items, hiddenOtherFolder: listed.hidden, ...(olderGone.size > 0 ? { olderGone } : {}) }
    } catch (error) {
        console.error('Folder: Failed to list the undo journal:', error)
        return { status: 'disabled', items: [], hiddenOtherFolder: 0 }
    }
}

/**
 * The done entries `owns` accepts, newest first: the ones at `rootKey` become items, and the owner's entries at another
 * folder are only counted. `mark` and pending entries are never listed.
 */
async function listedItems(store: ByteStore, entries: readonly FolderUndoEntry[], owns: (entry: FolderUndoEntry) => boolean, rootKey: string): Promise<{ items: FolderUndoItem[], hidden: number }> {
    const live = liveEffects(entries)
    const items: FolderUndoItem[] = []
    let hidden = 0
    for (let index = entries.length - 1; index >= 0; index--) {
        const entry = entries[index]
        if (!owns(entry) || entry.state !== 'done' || entry.op === 'mark') {
            continue
        }
        if (entry.rootKey !== rootKey) {
            hidden++
            continue
        }
        const effects = live.get(entry.id) ?? []
        let undoable: FolderUndoItem['undoable'] = effects.length === 0 ? 'no-live-effect' : 'yes'
        for (const effect of effects) {
            if (effect.before === 'absent') {
                continue
            }
            if (effect.blobKey === null) {
                undoable = 'no-copy'
            } else if (!(await listedBlobOk(store, effect.blobKey, effect.before))) {
                undoable = 'copy-unreadable'
                break
            }
        }
        const item: FolderUndoItem = {
            id: entry.id, at: entry.at, run: entry.run, conv: entry.conv, op: entry.op, rel: entry.rel,
            isUndo: entry.undoOf !== undefined, undoable,
        }
        if (entry.to !== undefined) {
            item.to = entry.to
        }
        items.push(item)
    }
    return { items, hidden }
}

/**
 * The done entries of a grant's subject at one folder, newest first. Read only and display only: it answers empty when no live
 * grant of the subject covers the folder, and the undo itself re-checks that grant. `hiddenOtherFolder` is always 0.
 */
export async function listGrantFolderUndo(sub: GrantSubject, rootKey: string): Promise<FolderUndoListing> {
    try {
        const store = await getAppStore()
        const read = await journalStep(() => readIndex(store))
        if (read.kind !== 'ok') {
            return { status: 'disabled', items: [], hiddenOtherFolder: 0 }
        }
        if (await findFolderUndoGrant(sub, rootKey) === null) {
            return { status: 'ok', items: [], hiddenOtherFolder: 0 }
        }
        const listed = await listedItems(store, read.index.entries, (entry) => ownsEntry(entry, { kind: 'grant', sub }), rootKey)
        return { status: 'ok', items: listed.items, hiddenOtherFolder: 0 }
    } catch (error) {
        console.error('Folder: Failed to list the grant undo journal:', error)
        return { status: 'disabled', items: [], hiddenOtherFolder: 0 }
    }
}

/** Whether every effect that restores earlier content has a readable undo copy: the step's per-step Undo would be offered. */
async function stepHasCopies(store: ByteStore, effects: readonly UndoEffect[]): Promise<boolean> {
    for (const effect of effects) {
        if (effect.before === 'absent') {
            continue
        }
        if (effect.blobKey === null || !(await listedBlobOk(store, effect.blobKey, effect.before))) {
            return false
        }
    }
    return true
}

/** Whether "Undo this reply" has anything to undo: at least one step of the reply's scope is undoable. */
export async function replyUndoAvailable(ws: string, canon: string, run: string): Promise<boolean> {
    try {
        const read = await journalStep(async () => readIndex(await getAppStore()))
        if (read.kind !== 'ok' || !(await boundTo(ws, canon))) {
            return false
        }
        const store = await getAppStore()
        const scope = replyScope(read.index.entries, ws, await folderRootKey(canon), run)
        for (const step of scope.steps) {
            if (await stepHasCopies(store, step.effects)) {
                return true
            }
        }
        return false
    } catch (error) {
        console.error(error)
        return false
    }
}

/**
 * What "Undo this reply" can say about a run, from the same reads as `replyUndoAvailable`. `off`: the journal is unusable or the
 * workspace is not bound to `canon`. `none`: the journal holds no entry of the run. `reversed`: it holds entries, but none still
 * has a live effect (the reply was undone), so there is nothing left to undo or to claim. `gone`: live effects remain but no
 * done step has a readable undo copy. `available`: at least one step has its copies.
 */
export type ReplyUndoState = 'available' | 'gone' | 'none' | 'reversed' | 'off'

export async function replyUndoState(ws: string, canon: string, run: string): Promise<ReplyUndoState> {
    try {
        const read = await journalStep(async () => readIndex(await getAppStore()))
        if (read.kind !== 'ok' || !(await boundTo(ws, canon))) {
            return 'off'
        }
        const store = await getAppStore()
        const rootKey = await folderRootKey(canon)
        const entries = read.index.entries
        const own = entries.filter((entry) => entry.op !== 'mark' && ownsEntry(entry, ws) && entry.rootKey === rootKey && entry.run === run)
        if (own.length === 0) {
            return 'none'
        }
        const live = liveEffects(entries)
        if (!own.some((entry) => live.has(entry.id))) {
            return 'reversed'
        }
        for (const step of replyScope(entries, ws, rootKey, run).steps) {
            if (await stepHasCopies(store, step.effects)) {
                return 'available'
            }
        }
        return 'gone'
    } catch (error) {
        console.error(error)
        return 'off'
    }
}

/**
 * What a run left in the journal that is not undone: the files its settled writes changed (distinct paths) and the writes whose
 * outcome is not known (pending). `olderGone`, present only when known, says that older changes of the run have left the
 * journal, so `done` may be too low. Null when the journal is unusable or the workspace is not bound to `canon`.
 */
export async function runJournalCounts(ws: string, canon: string, run: string): Promise<{ done: number, pending: number, olderGone?: true } | null> {
    try {
        const read = await journalStep(async () => readIndex(await getAppStore()))
        if (read.kind !== 'ok' || !(await boundTo(ws, canon))) {
            return null
        }
        const rootKey = await folderRootKey(canon)
        const live = liveEffects(read.index.entries)
        const own = read.index.entries.filter((entry) => entry.op !== 'mark' && entry.undoOf === undefined && ownsEntry(entry, ws) && entry.rootKey === rootKey && entry.run === run && live.has(entry.id))
        const olderGone = olderGoneRuns(read.index.entries, ws, rootKey).has(run) ? { olderGone: true as const } : {}
        return { done: new Set(own.filter((entry) => entry.state === 'done').map((entry) => entry.rel)).size, pending: own.filter((entry) => entry.state === 'pending').length, ...olderGone }
    } catch (error) {
        console.error(error)
        return null
    }
}

/** What one run changed in one granted folder. `alias` is the folder's name now, null when no live grant of the subject covers it. */
export type GrantRunFolder = {
    rootKey: string
    alias: string | null
    /** `available`: Undo has something to restore. `gone`: changes remain, but their copies or the grant do not. `reversed`: all undone. */
    state: 'available' | 'gone' | 'reversed'
    done: number
    pending: number
    olderGone?: true
}

/**
 * The folders a grant subject's run changed as far as the journal still knows, in the order of their first change, with the counts
 * of `runJournalCounts` and the state of `replyUndoState` for each. Empty when the journal holds nothing of the run, null when it
 * is unusable.
 */
export async function grantRunChanges(sub: GrantSubject, run: string): Promise<GrantRunFolder[] | null> {
    try {
        const store = await getAppStore()
        const read = await journalStep(() => readIndex(store))
        if (read.kind !== 'ok') {
            return null
        }
        const { entries } = read.index
        const owner: FolderUndoOwner = { kind: 'grant', sub }
        const own = entries.filter((entry) => entry.op !== 'mark' && entry.undoOf === undefined && ownsEntry(entry, owner) && entry.run === run)
        if (own.length === 0) {
            return []
        }
        const { grantAlias, listFolderGrants } = await import('./folderGrants')
        const listed = await listFolderGrants()
        const names = new Map<string, string>()
        for (const grant of listed.ok === false ? [] : listed.grants) {
            if (mayUndo(grant, sub)) {
                names.set(await folderRootKey(grant.canon), grantAlias(grant))
            }
        }
        const live = liveEffects(entries)
        const folders: GrantRunFolder[] = []
        for (const rootKey of new Set(own.map((entry) => entry.rootKey))) {
            const left = own.filter((entry) => entry.rootKey === rootKey && live.has(entry.id))
            const alias = names.get(rootKey) ?? null
            let state: GrantRunFolder['state'] = left.length === 0 ? 'reversed' : 'gone'
            if (left.length > 0 && alias !== null) {
                for (const step of replyScope(entries, owner, rootKey, run).steps) {
                    if (await stepHasCopies(store, step.effects)) {
                        state = 'available'
                        break
                    }
                }
            }
            folders.push({
                rootKey, alias, state,
                done: new Set(left.filter((entry) => entry.state === 'done').map((entry) => entry.rel)).size,
                pending: left.filter((entry) => entry.state === 'pending').length,
                ...(olderGoneRuns(entries, owner, rootKey).has(run) ? { olderGone: true as const } : {}),
            })
        }
        return folders
    } catch (error) {
        console.error(error)
        return null
    }
}

/** `replyUndoAvailable` for a grant's subject and folder; false when no live grant of the subject covers the folder. */
export async function grantReplyUndoAvailable(sub: GrantSubject, rootKey: string, run: string): Promise<boolean> {
    try {
        const read = await journalStep(async () => readIndex(await getAppStore()))
        if (read.kind !== 'ok' || await findFolderUndoGrant(sub, rootKey) === null) {
            return false
        }
        const store = await getAppStore()
        const scope = replyScope(read.index.entries, { kind: 'grant', sub }, rootKey, run)
        for (const step of scope.steps) {
            if (await stepHasCopies(store, step.effects)) {
                return true
            }
        }
        return false
    } catch (error) {
        console.error(error)
        return false
    }
}

// ---- undo ----

type Refusal = { refused: 'not-consented' | 'root-missing' | 'root-revoked' | 'root-unopened' }

/** The codes of a lost consent or a lost grant: an undo that meets one is refused as `not-consented`. */
const CONSENT_LOST_CODES: readonly FolderCode[] = ['not-consented', 'grant-expired', 'bad-handle', 'no-right', 'identity-changed']

/**
 * A missing folder and a revoked folder access (Android) each keep their own reason: re-picking the folder, not finding it,
 * restores revoked access. A code that is neither of them nor a lost consent says only that the folder can't be opened now.
 */
function refusalOfCode(code: FolderCode): Refusal {
    if (code === 'root-missing' || code === 'root-revoked') {
        return { refused: code }
    }
    return { refused: CONSENT_LOST_CODES.includes(code) ? 'not-consented' : 'root-unopened' }
}

/**
 * Whom an undo works for and where: a workspace (`owner` its id, `canon` and `at` the folder's canon, no `holds`) or a grant
 * (`owner` its subject, `at` the handle of an undo run the caller opened, `holds` its barrier). `canon` is null for a grant.
 */
type UndoTarget = {
    owner: string | FolderUndoOwner
    canon: string | null
    at: string | FolderAddress
    grantId: string | null
    holds: (() => boolean) | null
    rootKey: string
}

async function checkConsent(backend: FolderBackend, target: UndoTarget): Promise<Refusal | null> {
    if (target.holds !== null) {
        if (!target.holds()) {
            return { refused: 'not-consented' }
        }
    } else if (typeof target.owner !== 'string' || target.canon === null || !(await boundTo(target.owner, target.canon))) {
        return { refused: 'not-consented' }
    }
    const checked = await backend.checkRoot(target.at)
    if (checked.ok === false) {
        return refusalOfCode(checked.code)
    }
    return null
}

/** Each distinct path once: a file, absent (not-found and not a directory), or blocked. A root or consent loss refuses the undo. */
async function observePaths(backend: FolderBackend, at: string | FolderAddress, rels: readonly string[]): Promise<Map<string, Observed> | Refusal> {
    const observed = new Map<string, Observed>()
    for (const rel of new Set(rels)) {
        const seen = await seeHash(backend, at, rel)
        if (seen.kind === 'file') {
            observed.set(rel, { kind: 'file', hash: seen.hash, size: seen.size, mode: seen.mode })
            continue
        }
        if (seen.kind === 'code') {
            if (seen.code === 'root-missing' || seen.code === 'root-revoked' || CONSENT_LOST_CODES.includes(seen.code)) {
                return refusalOfCode(seen.code)
            }
            observed.set(rel, { kind: 'blocked' })
            continue
        }
        const probe = await backend.list(at, rel, 1)
        if (probe.ok === true) {
            observed.set(rel, { kind: 'blocked' })
        } else if (probe.code === 'not-found') {
            observed.set(rel, { kind: 'absent' })
        } else if (probe.code === 'root-missing' || probe.code === 'root-revoked' || CONSENT_LOST_CODES.includes(probe.code)) {
            return refusalOfCode(probe.code)
        } else {
            observed.set(rel, { kind: 'blocked' })
        }
    }
    return observed
}

/** Reads and verifies every undo copy the scope's effects restore from; a copy that fails is absent from the result. */
async function readBlobs(scope: UndoScope): Promise<Map<string, Uint8Array>> {
    const store = await getAppStore()
    const blobs = new Map<string, Uint8Array>()
    for (const step of scope.steps) {
        for (const effect of step.effects) {
            if (effect.before !== 'absent' && effect.blobKey !== null && !blobs.has(effect.blobKey)) {
                const bytes = await verifiedBlob(store, effect.blobKey, effect.before)
                if (bytes !== null) {
                    blobs.set(effect.blobKey, bytes)
                }
            }
        }
    }
    return blobs
}

function pin(token: symbol, scope: UndoScope, entries: readonly FolderUndoEntry[]): void {
    const ids = new Set(scope.steps.map((step) => step.id))
    for (const entry of entries) {
        if ((entry.undoOf ?? []).some((id) => ids.has(id))) {
            ids.add(entry.id)
        }
    }
    pins.set(token, [...ids])
}

/**
 * Pre-check of an undo, under the root lock. A reply without `rest` that is known to have lost older changes answers
 * `older-gone` before any copy is read or file hashed, and pins nothing. Otherwise nothing is written unless every step is
 * `ok`, in which case the undo runs in the same lock hold, and the conflicts come back with a ticket. The scope is
 * protected from the limits only while the pre-check runs.
 */
export async function precheckFolderUndo(ws: string, canon: string, scope: FolderUndoScope): Promise<FolderUndoPrecheck> {
    const rootKey = await folderRootKey(canon)
    return await precheckAt({ owner: ws, canon, at: canon, grantId: null, holds: null, rootKey }, scope)
}

/** The grant a pre-check or an execution works through: its subject and id, the handle of the caller's own undo run and its barrier. */
export type FolderUndoGrantAt = { sub: GrantSubject, grant: string, handle: string, holds: () => boolean }

/**
 * `precheckFolderUndo` for a grant's entries: the scope is the subject's entries at `rootKey`, observed and restored through
 * the handle of an undo run the caller opened for this call. The ticket keeps the grant id and no handle.
 */
export async function precheckGrantFolderUndo(at: FolderUndoGrantAt & { rootKey: string }, scope: FolderUndoScope): Promise<FolderUndoPrecheck> {
    return await precheckAt({
        owner: { kind: 'grant', sub: at.sub }, canon: null, at: { handle: at.handle }, grantId: at.grant, holds: at.holds, rootKey: at.rootKey,
    }, scope)
}

async function precheckAt(target: UndoTarget, scope: FolderUndoScope): Promise<FolderUndoPrecheck> {
    const { owner, rootKey } = target
    return await withFolderLock(rootKey, async () => {
        const token = Symbol('folder-undo')
        try {
            const backend = createFolderBackend()
            const refusal = await checkConsent(backend, target)
            if (refusal !== null) {
                return { kind: 'refused', reason: refusal.refused }
            }
            const snapshot = await journalStep(async () => {
                const read = await readIndex(await getAppStore())
                if (read.kind !== 'ok') {
                    return null
                }
                const { entries } = read.index
                const found = scope.kind === 'step' ? entries.find((entry) => entry.id === scope.id) : undefined
                const visible = found !== undefined && ownsEntry(found, owner) && found.rootKey === rootKey && found.state === 'done' && found.op !== 'mark'
                const planned = scope.kind === 'reply'
                    ? replyScope(entries, owner, rootKey, scope.run)
                    : visible ? stepScope(entries, scope.id) : { steps: [], extras: [] }
                const olderGone = scope.kind === 'reply' && scope.rest !== true && olderGoneRuns(entries, owner, rootKey).has(scope.run)
                if (planned.steps.length > 0 && !olderGone) {
                    pin(token, planned, entries)
                }
                return { entries, planned, olderGone }
            })
            if (snapshot === null) {
                return { kind: 'refused', reason: 'journal-disabled' }
            }
            const { entries, planned, olderGone } = snapshot
            if (planned.steps.length === 0) {
                return { kind: 'refused', reason: 'empty-scope' }
            }
            if (olderGone) {
                return { kind: 'older-gone' }
            }
            const blobs = await readBlobs(planned)
            const observed = await observePaths(backend, target.at, planned.steps.flatMap((step) => step.effects.map((effect) => effect.path)))
            if ('refused' in observed) {
                return { kind: 'refused', reason: observed.refused }
            }
            const classified = classifyFolderUndo(planned.steps, observed, (key) => blobs.has(key), 'all')
            if (classified.every((item) => item.status === 'ok')) {
                const result = await runPlan({
                    owner, at: target.at, grantId: target.grantId, holds: target.holds, rootKey, backend, entries,
                    plan: planFolderUndo(classified, observed, planned.extras), blobs,
                })
                return { kind: 'done', result }
            }
            const state: TicketState = { owner, grantId: target.grantId, canon: target.canon, rootKey, scope: planned, entries, observed, copies: new Set(blobs.keys()), used: false }
            tickets.set(token, state)
            const offered = classifyFolderUndo(planned.steps, observed, (key) => blobs.has(key), 'restore-anyway')
            const plan = planFolderUndo(offered, observed, planned.extras)
            const changed = new Set(offered.filter((item) => item.status === 'conflict').flatMap((item) => item.problems))
            return {
                kind: 'choose',
                ticket: { token },
                conflicts: [...[...changed].map((rel) => ({ rel, reason: 'conflict' as const })), ...toSkips(plan)],
                offer: folderUndoOffer(offered, plan),
            }
        } finally {
            pins.delete(token)
        }
    })
}

export type FolderUndoExecuted = FolderUndoResult | { refused: 'not-consented' | 'root-missing' | 'root-revoked' | 'root-unopened' | 'expired' | 'journal-disabled' | 'changes-gone' | 'copy-unreadable' }

/**
 * Runs the undo the ticket's pre-check described, under the choice. Consent and root are checked again, the copies are read
 * and verified again, and then the journal: the answer writes nothing and says why when it is unreadable or newer
 * (`journal-disabled`), when a change of the ticket is no longer listed (`changes-gone`), or when a copy the pre-check read
 * can't be read now (`copy-unreadable`). Otherwise the scope is protected until the answer ends, and the plan is rebuilt
 * from the observed states of the pre-check; a path that changed since is a stop. A refusal uses the ticket up. A grant's
 * ticket is refused here, and dropped: only `executeGrantFolderUndo` runs it.
 */
export async function executeFolderUndo(ticket: FolderUndoTicket, choice: 'restore-anyway' | 'skip'): Promise<FolderUndoExecuted> {
    const state = tickets.get(ticket.token)
    if (state === undefined || state.used) {
        return { refused: 'expired' }
    }
    if (state.grantId !== null || state.canon === null) {
        cancelFolderUndo(ticket)
        return { refused: 'not-consented' }
    }
    return await executeTicket(ticket, state, choice, state.canon, null)
}

/**
 * `executeFolderUndo` for a grant's ticket, through the handle of an undo run the caller opened for this execution. Refused
 * as `not-consented`, with no native call, unless the ticket is a grant ticket of the same subject and `at.grant` is its grant id.
 */
export async function executeGrantFolderUndo(ticket: FolderUndoTicket, choice: 'restore-anyway' | 'skip', at: FolderUndoGrantAt): Promise<FolderUndoExecuted> {
    const state = tickets.get(ticket.token)
    if (state === undefined || state.used) {
        return { refused: 'expired' }
    }
    const { owner } = state
    if (state.grantId === null || state.grantId !== at.grant || typeof owner === 'string' || owner.sub.kind !== at.sub.kind || owner.sub.id !== at.sub.id) {
        return { refused: 'not-consented' }
    }
    return await executeTicket(ticket, state, choice, { handle: at.handle }, at.holds)
}

async function executeTicket(
    ticket: FolderUndoTicket,
    state: TicketState,
    choice: 'restore-anyway' | 'skip',
    at: string | FolderAddress,
    holds: (() => boolean) | null,
): Promise<FolderUndoExecuted> {
    state.used = true
    return await withFolderLock(state.rootKey, async () => {
        try {
            const backend = createFolderBackend()
            const refusal = await checkConsent(backend, { owner: state.owner, canon: state.canon, at, grantId: state.grantId, holds, rootKey: state.rootKey })
            if (refusal !== null) {
                return refusal
            }
            // The copies are read before the journal: every removal writes the index before it deletes a copy, so a copy that is
            // missing because its change was removed always finds that change missing from the index read below.
            const blobs = await readBlobs(state.scope)
            const refused = await journalStep(async (): Promise<'journal-disabled' | 'changes-gone' | 'copy-unreadable' | null> => {
                const read = await readIndex(await getAppStore())
                if (read.kind !== 'ok') {
                    return 'journal-disabled'
                }
                const { entries } = read.index
                if (!state.scope.steps.every((step) => entries.some((entry) => entry.id === step.id))) {
                    return 'changes-gone'
                }
                if ([...state.copies].some((key) => !blobs.has(key))) {
                    return 'copy-unreadable'
                }
                // Protected in the same link as the check, so no removal can come between them.
                pin(ticket.token, state.scope, entries)
                return null
            })
            if (refused !== null) {
                return { refused }
            }
            const classified = classifyFolderUndo(state.scope.steps, state.observed, (key) => state.copies.has(key), choice)
            return await runPlan({
                owner: state.owner, at, grantId: state.grantId, holds, rootKey: state.rootKey, backend, entries: state.entries,
                plan: planFolderUndo(classified, state.observed, state.scope.extras), blobs,
            })
        } finally {
            pins.delete(ticket.token)
            tickets.delete(ticket.token)
        }
    })
}

/** Drops the ticket of a dialog the user cancelled; a running answer keeps its protection. Idempotent. */
export function cancelFolderUndo(ticket: FolderUndoTicket): void {
    tickets.delete(ticket.token)
}

type PlanContext = {
    owner: string | FolderUndoOwner
    at: string | FolderAddress
    grantId: string | null
    /** A grant's barrier, checked right before each native call of the plan; null for a workspace. */
    holds: (() => boolean) | null
    rootKey: string
    backend: FolderBackend
    entries: readonly FolderUndoEntry[]
    plan: FolderUndoPlan
    blobs: ReadonlyMap<string, Uint8Array>
}

function failReason(code: FolderCode): 'in-use' | 'read-only' | 'io' | 'blocked' {
    return code === 'in-use' || code === 'read-only' || code === 'io' ? code : 'blocked'
}

function toSkips(plan: FolderUndoPlan): FolderUndoSkip[] {
    return plan.skipped.map((skip) => ({ rel: skip.rel, reason: skip.reason }))
}

/**
 * The actions of a plan, one at a time, each as an intent-log write of its own: the observed content is the undo copy, and
 * the Rust call expects exactly the observed state. A stop leaves what was restored as done undo entries, and the no-call
 * paths are marked. A grant's marks are written only while its barrier holds, checked in the same synchronous turn that
 * queues the mark link, so a seal's clear (queued after the seal) can never be followed by a surviving mark. Called with the
 * root lock held.
 */
async function runPlan(context: PlanContext): Promise<FolderUndoResult> {
    const { owner, rootKey, entries, plan, holds } = context
    const executionRun = `u-${randomHex(6)}`
    const convOf = new Map(entries.map((entry) => [entry.id, entry.conv] as const))
    const done: PlannedAction[] = []
    const noCopy: string[] = []
    let stop: FolderUndoStop | null = null

    for (const action of plan.actions) {
        stop = await runAction(context, action, executionRun, convOf, noCopy)
        if (stop !== null) {
            break
        }
        done.push(action)
    }

    if (plan.marks.length > 0 && (holds === null || holds())) {
        const now = await stampNow()
        const written: FolderUndoEntry[] = plan.marks.map((mark) => ({
            id: mintEntryId(now), at: now, state: 'done', run: executionRun, conv: convOf.get(mark.undoOf[0]) ?? null, ...ownerFields(owner), rootKey, op: 'mark',
            rel: mark.rel, preKey: null, preHash: mark.hash, postHash: mark.hash, mode: null, tmp: null, size: 0, undoOf: mark.undoOf,
        }))
        await journalStep(async () => {
            try {
                const store = await getAppStore()
                await retryOnConflict(store, async () => {
                    const read = await readIndex(store)
                    if (read.kind === 'ok') {
                        await putIndex(store, read, [...read.index.entries, ...written])
                    }
                })
            } catch (error) {
                console.error('Folder: Failed to mark the unchanged paths of an undo:', error)
            }
        })
    }

    const restored = done.length + plan.marks.length
    await auditRestored([
        ...done.map((action) => ({ rel: action.rel, absent: action.target === 'absent', undoOf: action.undoOf })),
        ...plan.marks.map((mark) => ({ rel: mark.rel, absent: mark.hash === 'absent', undoOf: mark.undoOf })),
    ], owner, context.grantId, convOf)
    return { restored, total: plan.total, stop, skipped: toSkips(plan), noCopy }
}

async function runAction(
    context: PlanContext,
    action: PlannedAction,
    executionRun: string,
    convOf: ReadonlyMap<string, string | null>,
    noCopy: string[],
): Promise<FolderUndoStop | null> {
    const { owner, at, holds, rootKey, backend, blobs } = context
    const { rel, observed } = action
    let copy: Uint8Array | null = null
    if (observed.kind === 'file' && !action.noCopy) {
        const read = await backend.readMany(at, [rel], { perFile: FOLDER_UNDO_BLOB_MAX, total: FOLDER_UNDO_BLOB_MAX })
        if (read.ok === false) {
            return { kind: 'failed', rel, reason: failReason(read.code) }
        }
        const file = read.files[0]
        if (file.ok === false) {
            return file.code === 'not-found' || file.code === 'changed'
                ? { kind: 'changed', rel }
                : { kind: 'failed', rel, reason: 'blocked' }
        }
        if (file.sha256 !== observed.hash) {
            return { kind: 'changed', rel }
        }
        copy = file.bytes
    }
    if (action.noCopy) {
        noCopy.push(rel)
    }
    const target = action.targetKey === null ? null : blobs.get(action.targetKey) ?? null
    if (action.kind !== 'delete' && target === null) {
        return { kind: 'failed', rel, reason: 'blocked' }
    }

    const tmp = action.kind === 'delete' ? null : mintWriteTemp()
    const stamp = await stampNow()
    const id = mintEntryId(stamp)
    const entry: FolderUndoEntry = {
        id, at: stamp, state: 'pending', run: executionRun, conv: convOf.get(action.undoOf[0]) ?? null, ...ownerFields(owner), rootKey,
        op: action.kind, rel, preKey: copy === null ? null : blobKeyOf(id),
        preHash: observed.kind === 'file' ? observed.hash : 'absent', postHash: action.target,
        mode: observed.kind === 'file' ? observed.mode : null, tmp, size: copy === null ? 0 : copy.byteLength, undoOf: action.undoOf,
    }
    if (!(await appendLink(entry, copy))) {
        return { kind: 'failed', rel, reason: 'copy-failed' }
    }
    inFlight.add(id)
    void capsLink()
    if (holds !== null && !holds()) {
        await removeLink(id)
        return { kind: 'failed', rel, reason: 'blocked' }
    }

    const result = action.kind === 'delete'
        ? await backend.delete(at, rel, action.expect, mintWriteToken())
        : action.kind === 'create'
            ? await backend.write(at, rel, target as Uint8Array, 'absent', tmp as string, action.mode ?? undefined)
            : await backend.write(at, rel, target as Uint8Array, action.expect, tmp as string)
    if (result.ok === true) {
        if (await doneLink(id)) {
            await capsLink()
            inFlight.delete(id)
        }
        // A restore the read-back could not confirm stops the undo as unknown, after its entry is settled done.
        return result.verified === false ? { kind: 'failed', rel, reason: 'unknown' } : null
    }
    if ('unknown' in result) {
        return { kind: 'failed', rel, reason: 'unknown' }
    }
    await removeLink(id)
    return result.code === 'changed' ? { kind: 'changed', rel } : { kind: 'failed', rel, reason: failReason(result.code) }
}

async function auditRestored(
    paths: readonly { rel: string, absent: boolean, undoOf: readonly string[] }[],
    owner: string | FolderUndoOwner,
    grantId: string | null,
    convOf: ReadonlyMap<string, string | null>,
): Promise<void> {
    if (paths.length === 0) {
        return
    }
    try {
        const { appendAudit } = await import('../toolAudit')
        for (const path of paths) {
            // The journal's conv is the run's conversation key `<mode>:<id>`, so the mode of the undone write survives the deletion of its conversation.
            const conv = convOf.get(path.undoOf[0]) ?? null
            appendAudit({
                dec: 'undone', src: 'undo', url: 'internal:folder', tool: path.absent ? 'folder_delete' : 'folder_write',
                cap: path.absent ? 'folder-delete' : 'folder-write', args: { path: path.rel },
                // A grant entry has no workspace: it carries the subject and the grant id, which the grant-history clear selects by.
                ...(typeof owner === 'string' ? { ws: owner } : { folderGrant: { subject: owner.sub, grant: grantId, rights: null, duration: null } }),
                conv, mode: conv !== null && conv.startsWith('hybrid:') ? 'hybrid' : 'utility',
            })
        }
    } catch (error) {
        console.error('Folder: Failed to record an undone path:', error)
    }
}

// ---- availability ----

/** Whether a listed grant is one of the subject's that still opens its folder. */
function mayUndo(grant: FolderGrantView, subject: GrantSubject): boolean {
    return grant.subject.kind === subject.kind && grant.subject.id === subject.id && (grant.state === 'ok' || grant.state === 'unchecked')
}

/**
 * The id of a live grant that can undo `subject`'s entries at `rootKey`: the same subject, state `ok` or `unchecked`, any
 * duration, and a canon whose root key is `rootKey`. Null when there is none or the grant list fails. This lives here because
 * `folderGrants` must not import `folderConsent`, which `folderRootKey` imports lazily.
 */
export async function findFolderUndoGrant(subject: GrantSubject, rootKey: string): Promise<string | null> {
    try {
        const { listFolderGrants } = await import('./folderGrants')
        const listed = await listFolderGrants()
        if (listed.ok === false) {
            return null
        }
        for (const grant of listed.grants) {
            if (mayUndo(grant, subject) && await folderRootKey(grant.canon) === rootKey) {
                return grant.id
            }
        }
        return null
    } catch (error) {
        console.error('Folder: Failed to look up the grant for an undo:', error)
        return null
    }
}

// ---- owner removal ----

/**
 * Removes the entries `owns` selects, pinned or in flight, index first and then the copies, in one journal link. The index
 * is written only when something is selected, and as v1 when no grant entry remains. Returns `null` when the index is
 * unreadable or newer (nothing written), else whether an entry was removed. Throws what the store throws.
 */
function removeOwnedEntries(owns: (entry: FolderUndoEntry) => boolean): Promise<boolean | null> {
    return journalStep(async () => {
        const store = await getAppStore()
        return await retryOnConflict(store, async () => {
            const read = await readIndex(store)
            if (read.kind !== 'ok') {
                return null
            }
            const gone = read.index.entries.filter(owns)
            if (gone.length === 0) {
                return false
            }
            const ids = new Set(gone.map((entry) => entry.id))
            await putIndex(store, read, read.index.entries.filter((entry) => !ids.has(entry.id)))
            await deleteBlobs(store, gone.filter((entry) => entry.preKey !== null).map((entry) => entry.preKey as string))
            return true
        })
    })
}

/** Removes every entry of the workspace, pinned or in flight, index first and then the copies. Never rejects. */
export async function removeWorkspaceFolderUndo(ws: string): Promise<void> {
    try {
        await removeOwnedEntries((entry) => ownsEntry(entry, ws))
    } catch (error) {
        console.error('Folder: Failed to remove the undo journal of a workspace:', error)
    }
}

/** Removes every entry the grant subject owns, pinned or in flight. Never rejects. */
export async function removeGrantFolderUndo(subject: GrantSubject): Promise<void> {
    try {
        await removeOwnedEntries((entry) => ownsEntry(entry, { kind: 'grant', sub: subject }))
    } catch (error) {
        console.error('Folder: Failed to remove the undo journal of a grant subject:', error)
    }
}

/**
 * Removes every grant-owned entry and its copy, pinned or in flight: an entry a write appended just before a seal is removed
 * here, and the write's own `doneLink` then finds no id. Workspace entries stay. An unreadable or newer index is not written
 * (MC-350) and answers `ok: false`; no grant entry answers `removed: false` with no write. Never rejects.
 */
export async function clearGrantFolderUndo(): Promise<{ ok: true, removed: boolean } | { ok: false, detail: string }> {
    try {
        const removed = await removeOwnedEntries((entry) => entry.owner !== undefined)
        return removed === null ? { ok: false, detail: 'folder undo index: unreadable or newer' } : { ok: true, removed }
    } catch (error) {
        return { ok: false, detail: error instanceof Error ? error.message : 'folder undo index: failed' }
    }
}

// ---- boot ----

/** The transports that carry the folder feature: the desktop app and the Android app. */
function folderPlatform(): boolean {
    return isDesktopTransport() || isAndroidTransport()
}

/**
 * Launch work of the journal: the age trim and the caps in one link, the orphan-blob sweep in another, then the
 * resolution of every bound root with a pending entry. Desktop, Android and store2 pages, and a Node page whose server offers
 * the workspace (`node`, which is false when the caps read failed: that page has no server time and does no boot work), never a
 * runner page. Never rejects, never writes while the index is unreadable or newer (MC-350). A page that does not know the
 * limits trims and evicts nothing, and still sweeps, which removes only copies no entry names, and resolves.
 */
export async function folderJournalAtBoot(deps?: { desktop?: () => boolean, node?: () => Promise<boolean>, runnerPage?: () => boolean }): Promise<void> {
    try {
        if (getPageStorageMode().kind !== 'store2' || (deps?.runnerPage ?? isRunnerPage)()) {
            return
        }
        if (!(deps?.desktop ?? folderPlatform)()) {
            const node = deps?.node ?? (await import('./folderBackendNode')).nodeWorkspaceAvailable
            if (!(await node())) {
                return
            }
        }
        const store = await getAppStore()
        const now = await journalNow(store)
        const limits = await undoLimitsOf(store)
        const proceed = await journalStep(async (): Promise<boolean> => {
            return await retryOnConflict(store, async () => {
                const read = await readIndex(store)
                if (read.kind !== 'ok') {
                    return false
                }
                if (limits === null) {
                    return true
                }
                const guard = protectedNow()
                const trimmed = new Set(selectTrim(read.index, now, guard, limits))
                const kept: FolderUndoIndex = { v: 1, entries: read.index.entries.filter((entry) => !trimmed.has(entry.id)) }
                for (const id of capsOf(store, kept, guard, limits)) {
                    trimmed.add(id)
                }
                if (trimmed.size > 0) {
                    const keys = read.index.entries.filter((entry) => trimmed.has(entry.id) && entry.preKey !== null).map((entry) => entry.preKey as string)
                    await putIndex(store, read, read.index.entries.filter((entry) => !trimmed.has(entry.id)))
                    await deleteBlobs(store, keys)
                }
                return true
            })
        })
        if (!proceed) {
            return
        }
        await journalStep(async () => {
            const read = await readIndex(store)
            if (read.kind !== 'ok') {
                return
            }
            await deleteBlobs(store, selectSweep(await store.list(FOLDER_UNDO_BLOB_PREFIX), read.index, now))
        })
        const pending = await journalStep(async (): Promise<Set<string>> => {
            const read = await readIndex(store)
            return new Set(read.kind === 'ok' ? read.index.entries.filter((entry) => entry.state === 'pending').map((entry) => entry.rootKey) : [])
        })
        if (pending.size === 0) {
            return
        }
        const { listFolderBindings } = await import('./folderConsent')
        for (const binding of await listFolderBindings()) {
            const rootKey = await folderRootKey(binding.canon)
            if (pending.has(rootKey)) {
                await withFolderLock(rootKey, () => resolveHeld(rootKey, { kind: 'root', canon: binding.canon }))
            }
        }
    } catch (error) {
        console.error('Folder: The undo journal launch work failed:', error)
    }
}
