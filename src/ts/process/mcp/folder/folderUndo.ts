import { sha256Hex } from '../../../assetHash'
import { getPageStorageMode } from '../../../storage/pageStorageMode'
import { isDesktopTransport } from '../../../storage/tauriByteTransport'
import type { ByteStore } from '../../../storage/store/contract'
import { createFolderBackend, mintWriteTemp, mintWriteToken, type FolderAddress, type FolderBackend, type FolderCode } from './folderBackend'
import {
    blobKeyOf, classifyFolderUndo, decodeIndex, encodeIndex, FOLDER_UNDO_BLOB_MAX, FOLDER_UNDO_BLOB_PREFIX, FOLDER_UNDO_CAPS,
    FOLDER_UNDO_INDEX_KEY, liveEffects, newEntryId, planFolderUndo, replyScope, selectCaps, selectSweep, selectTrim, stepScope, type UndoEffect,
    type ClassifiedStep, type FolderUndoEntry, type FolderUndoIndex, type FolderUndoPlan, type Observed, type PlannedAction,
    type UndoScope,
} from './folderUndoPlan'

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
    | { ok: true, entryId: string | null, settled: boolean }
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
export type FolderUndoListing = { status: FolderJournalStatus, items: FolderUndoItem[], hiddenOtherFolder: number }

export type FolderUndoScope = { kind: 'step', id: string } | { kind: 'reply', run: string }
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
    | { kind: 'refused', reason: 'not-consented' | 'root-missing' | 'journal-disabled' | 'empty-scope' }
    | { kind: 'done', result: FolderUndoResult }
    | {
        kind: 'choose'
        ticket: FolderUndoTicket
        conflicts: { rel: string, reason: 'conflict' | FolderUndoSkip['reason'] }[]
        /** False when no conflicting step is eligible: "Restore anyway" is not offered. */
        restoreAnyway: boolean
    }

// ---- module state ----

/** Entries of a write or undo action whose Rust call is under way or whose outcome is unknown, in this launch. */
const inFlight = new Set<string>()
/** The ids pinned by a running undo, from its pre-check until its execution ends or its dialog is cancelled. */
const pins = new Map<symbol, string[]>()
const tickets = new Map<symbol, TicketState>()
/** Roots whose pending entries this launch has resolved. */
const resolved = new Set<string>()
/** Verified undo copies by key, for listing only; execution always reads the copy again. */
const blobChecked = new Map<string, boolean>()
const locks = new Map<string, Promise<void>>()
let queueTail: Promise<void> = Promise.resolve()

type TicketState = {
    ws: string
    canon: string
    rootKey: string
    scope: UndoScope
    entries: FolderUndoEntry[]
    observed: Map<string, Observed>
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

type IndexRead = { kind: 'ok', index: FolderUndoIndex, missing: boolean } | { kind: 'disabled' }

/** A fresh read with the decode check every link applies: unreadable, newer or failing reads disable the link. */
async function readIndex(store: ByteStore): Promise<IndexRead> {
    try {
        const { bytes } = await store.read(FOLDER_UNDO_INDEX_KEY)
        if (bytes === null) {
            return { kind: 'ok', index: { v: 1, entries: [] }, missing: true }
        }
        const decoded = decodeIndex(bytes)
        return decoded.kind === 'ok' ? { kind: 'ok', index: decoded.index, missing: false } : { kind: 'disabled' }
    } catch (error) {
        console.error('Folder: Failed to read the undo journal:', error)
        return { kind: 'disabled' }
    }
}

/** A journal key write; a directory flush that did not happen counts as written, with a warning (MC-9441). */
async function putKey(store: ByteStore, key: string, bytes: Uint8Array): Promise<void> {
    const result = await store.write(key, bytes, 'unconditional')
    if (result.flushed === false) {
        console.warn('Folder: The undo journal was written without a confirmed flush')
    }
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

function mintEntryId(): string {
    return newEntryId(Date.now(), randomHex(8))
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

/** One link: the blob (when given) durably, then the index with the entry. A failure leaves no index naming an unwritten blob. */
function appendLink(entry: FolderUndoEntry, blob: Uint8Array | null): Promise<boolean> {
    return journalStep(async () => {
        try {
            const store = await getAppStore()
            const read = await readIndex(store)
            if (read.kind !== 'ok') {
                return false
            }
            if (blob !== null && entry.preKey !== null) {
                await putKey(store, entry.preKey, blob)
            }
            try {
                await putKey(store, FOLDER_UNDO_INDEX_KEY, encodeIndex({ v: 1, entries: [...read.index.entries, entry] }))
            } catch (error) {
                if (blob !== null && entry.preKey !== null) {
                    await deleteBlobs(store, [entry.preKey])
                }
                throw error
            }
            return true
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
            const read = await readIndex(store)
            if (read.kind !== 'ok') {
                return
            }
            const entry = read.index.entries.find((candidate) => candidate.id === id)
            if (entry === undefined) {
                return
            }
            await putKey(store, FOLDER_UNDO_INDEX_KEY, encodeIndex({ v: 1, entries: read.index.entries.filter((candidate) => candidate.id !== id) }))
            if (entry.preKey !== null) {
                await deleteBlobs(store, [entry.preKey])
            }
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
            const read = await readIndex(store)
            if (read.kind !== 'ok') {
                return false
            }
            if (!read.index.entries.some((entry) => entry.id === id)) {
                return true
            }
            const entries = read.index.entries.map((entry) => entry.id === id ? { ...entry, state: 'done' as const } : entry)
            await putKey(store, FOLDER_UNDO_INDEX_KEY, encodeIndex({ v: 1, entries }))
            return true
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
            const read = await readIndex(store)
            if (read.kind !== 'ok') {
                return
            }
            const evict = new Set(selectCaps(read.index, protectedNow()))
            if (evict.size === 0) {
                return
            }
            const keys = read.index.entries.filter((entry) => evict.has(entry.id) && entry.preKey !== null).map((entry) => entry.preKey as string)
            await putKey(store, FOLDER_UNDO_INDEX_KEY, encodeIndex({ v: 1, entries: read.index.entries.filter((entry) => !evict.has(entry.id)) }))
            await deleteBlobs(store, keys)
        } catch (error) {
            console.error('Folder: Failed to apply the undo journal caps:', error)
        }
    })
}

// ---- keys and status ----

export async function folderRootKey(canon: string): Promise<string> {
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
 * marked resolved only after the root check is ok and a binding still holds the canon; any abort leaves the entries pending
 * and inert for a later use to retry. This launch's in-flight entries are never touched. Never throws.
 */
async function resolveHeld(rootKey: string, canon: string): Promise<void> {
    if (resolved.has(rootKey)) {
        return
    }
    try {
        const backend = createFolderBackend()
        if (!(await backend.checkRoot(canon)).ok) {
            return
        }
        const { listFolderBindings } = await import('./folderConsent')
        if (!(await listFolderBindings()).some((binding) => binding.canon === canon)) {
            return
        }
        const snapshot = await journalStep(async (): Promise<FolderUndoEntry[] | null> => {
            const read = await readIndex(await getAppStore())
            return read.kind === 'ok'
                ? read.index.entries.filter((entry) => entry.state === 'pending' && entry.rootKey === rootKey && !inFlight.has(entry.id))
                : null
        })
        if (snapshot === null) {
            return
        }
        const verdicts = new Map<string, 'done' | 'pre'>()
        for (const entry of snapshot) {
            const states = new Map<string, string>()
            for (const rel of entry.op === 'move' ? [entry.rel, entry.to ?? ''] : [entry.rel]) {
                const seen = await seeHash(backend, canon, rel)
                if (seen.kind === 'code' && (seen.code === 'root-missing' || seen.code === 'not-consented' || seen.code === 'io')) {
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
                    await putKey(store, FOLDER_UNDO_INDEX_KEY, encodeIndex({ v: 1, entries }))
                }
                await deleteBlobs(store, removed.filter((entry) => entry.preKey !== null).map((entry) => entry.preKey as string))
                return removed.filter((entry) => entry.tmp !== null).map((entry) => ({ rel: entry.rel, tmp: entry.tmp as string }))
            } catch (error) {
                console.error('Folder: Failed to resolve the undo journal:', error)
                return null
            }
        })
        if (temps === null) {
            return
        }
        for (const { rel, tmp } of temps) {
            await backend.removeTemp(canon, dirOf(rel), tmp, mintWriteToken())
        }
        resolved.add(rootKey)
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
    return await withFolderLock(rootKey, () => journaledWriteHeld(input, rootKey))
}

async function journaledWriteHeld(input: JournaledWriteInput, rootKey: string): Promise<JournaledWriteResult> {
    const { canon, op, signal } = input
    const backend = createFolderBackend()
    await resolveHeld(rootKey, canon)

    const source = opSource(op)
    const seen = await seeHash(backend, canon, source.rel)
    if (seen.kind === 'code') {
        return { ok: false, kind: 'code', code: seen.code }
    }
    if (seenState(seen) !== source.preHash) {
        return { ok: false, kind: 'code', code: 'changed' }
    }
    const mode = op.op === 'create' ? null : seen.kind === 'file' ? seen.mode : null

    const keepsImage = input.undo === 'keep' && op.op !== 'create'
    let image: Uint8Array | null = null
    if (keepsImage) {
        if (op.preImage === undefined || await sha256Hex(op.preImage) !== op.preHash) {
            return { ok: false, kind: 'copy-failed' }
        }
        image = op.preImage
    }

    const tmp = op.op === 'create' || op.op === 'replace' ? mintWriteTemp() : null
    let entry: FolderUndoEntry | null = null
    if (input.undo !== 'off') {
        const id = mintEntryId()
        const postHash = op.op === 'delete' ? 'absent' : op.op === 'move' ? op.preHash : await sha256Hex(op.bytes)
        const candidate: FolderUndoEntry = {
            id, at: Date.now(), state: 'pending', run: input.run, conv: input.conv, ws: input.ws, rootKey,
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
        } else if (input.undo === 'keep') {
            return { ok: false, kind: 'copy-failed' }
        }
    }

    if (signal.aborted) {
        if (entry !== null) {
            await removeLink(entry.id)
        }
        return { ok: false, kind: 'stopped' }
    }

    const result = op.op === 'create'
        ? await backend.write(canon, op.rel, op.bytes, 'absent', tmp as string)
        : op.op === 'replace'
            ? await backend.write(canon, op.rel, op.bytes, op.preHash, tmp as string)
            : op.op === 'delete'
                ? await backend.delete(canon, op.rel, op.preHash, mintWriteToken())
                : await backend.move(canon, op.rel, op.to, op.preHash, mintWriteToken())
    if (result.ok === true) {
        if (entry === null) {
            return { ok: true, entryId: null, settled: true }
        }
        const settled = await doneLink(entry.id)
        if (settled) {
            inFlight.delete(entry.id)
        }
        return { ok: true, entryId: entry.id, settled }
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
    op: FolderJournalOp
    signal: AbortSignal
    /** The grant's synchronous barrier (`folderGrantSubjectHolds` of its subject). */
    holds: () => boolean
}

/**
 * A grant's folder write: the same hash check and backend call as `journaledWrite`, addressed by the grant's handle, with no
 * journal, index, blob or pending entry. `holds` is checked on entering the lock and again right before the native call with
 * no await in between, so a write never follows a barrier that stopped holding. A barrier that fails answers `grant-expired`,
 * as the native revoke would. Takes the root lock itself.
 */
export async function folderGrantWrite(input: FolderGrantWriteInput): Promise<JournaledWriteResult> {
    const { handle, op, signal, holds } = input
    return await withFolderLock(input.rootKey, async (): Promise<JournaledWriteResult> => {
        const expired: JournaledWriteResult = { ok: false, kind: 'code', code: 'grant-expired' }
        if (!holds()) {
            return expired
        }
        const backend = createFolderBackend()
        const at = { handle }
        const source = opSource(op)
        const seen = await seeHash(backend, at, source.rel)
        if (seen.kind === 'code') {
            return { ok: false, kind: 'code', code: seen.code }
        }
        if (seenState(seen) !== source.preHash) {
            return { ok: false, kind: 'code', code: 'changed' }
        }
        if (signal.aborted) {
            return { ok: false, kind: 'stopped' }
        }
        if (!holds()) {
            return expired
        }
        const result = op.op === 'create'
            ? await backend.write(at, op.rel, op.bytes, 'absent', mintWriteTemp())
            : op.op === 'replace'
                ? await backend.write(at, op.rel, op.bytes, op.preHash, mintWriteTemp())
                : op.op === 'delete'
                    ? await backend.delete(at, op.rel, op.preHash, mintWriteToken())
                    : await backend.move(at, op.rel, op.to, op.preHash, mintWriteToken())
        if (result.ok === true) {
            return { ok: true, entryId: null, settled: true }
        }
        if ('unknown' in result) {
            return { ok: false, kind: 'unknown', entryId: null }
        }
        return { ok: false, kind: 'code', code: result.code }
    })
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

/** The done entries of the workspace and its current folder, newest first; `mark` and pending entries are never listed. */
export async function listFolderUndo(ws: string, canon: string, limit = 50): Promise<FolderUndoListing> {
    try {
        const store = await getAppStore()
        const read = await journalStep(() => readIndex(store))
        if (read.kind !== 'ok') {
            return { status: 'disabled', items: [], hiddenOtherFolder: 0 }
        }
        if (!(await boundTo(ws, canon))) {
            return { status: 'ok', items: [], hiddenOtherFolder: 0 }
        }
        const rootKey = await folderRootKey(canon)
        const { entries } = read.index
        const live = liveEffects(entries)
        const items: FolderUndoItem[] = []
        let hidden = 0
        for (let index = entries.length - 1; index >= 0; index--) {
            const entry = entries[index]
            if (entry.ws !== ws || entry.state !== 'done' || entry.op === 'mark') {
                continue
            }
            if (entry.rootKey !== rootKey) {
                hidden++
                continue
            }
            if (items.length >= limit) {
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
        return { status: 'ok', items, hiddenOtherFolder: hidden }
    } catch (error) {
        console.error('Folder: Failed to list the undo journal:', error)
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

// ---- undo ----

type Refusal = { refused: 'not-consented' | 'root-missing' }

async function checkConsent(backend: FolderBackend, ws: string, canon: string): Promise<Refusal | null> {
    if (!(await boundTo(ws, canon))) {
        return { refused: 'not-consented' }
    }
    const checked = await backend.checkRoot(canon)
    if (checked.ok === false) {
        return { refused: checked.code === 'not-consented' ? 'not-consented' : 'root-missing' }
    }
    return null
}

/** Each distinct path once: a file, absent (not-found and not a directory), or blocked. A root or consent loss refuses the undo. */
async function observePaths(backend: FolderBackend, canon: string, rels: readonly string[]): Promise<Map<string, Observed> | Refusal> {
    const observed = new Map<string, Observed>()
    for (const rel of new Set(rels)) {
        const seen = await seeHash(backend, canon, rel)
        if (seen.kind === 'file') {
            observed.set(rel, { kind: 'file', hash: seen.hash, size: seen.size, mode: seen.mode })
            continue
        }
        if (seen.kind === 'code') {
            if (seen.code === 'root-missing' || seen.code === 'not-consented') {
                return { refused: seen.code }
            }
            observed.set(rel, { kind: 'blocked' })
            continue
        }
        const probe = await backend.list(canon, rel, 1)
        if (probe.ok === true) {
            observed.set(rel, { kind: 'blocked' })
        } else if (probe.code === 'not-found') {
            observed.set(rel, { kind: 'absent' })
        } else if (probe.code === 'root-missing' || probe.code === 'not-consented') {
            return { refused: probe.code }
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

const SEVERITY = { blocked: 0, unrestorable: 1, 'too-large': 2, conflict: 3 } as const

function conflictsOf(classified: readonly ClassifiedStep[]): { rel: string, reason: 'conflict' | FolderUndoSkip['reason'] }[] {
    const worst = new Map<string, keyof typeof SEVERITY>()
    for (const item of classified) {
        if (item.status === 'ok' || item.status === 'chained') {
            continue
        }
        for (const rel of item.problems) {
            const held = worst.get(rel)
            if (held === undefined || SEVERITY[item.status] < SEVERITY[held]) {
                worst.set(rel, item.status)
            }
        }
    }
    return [...worst].map(([rel, reason]) => ({ rel, reason }))
}

/**
 * Pre-check of an undo, under the root lock: nothing is written unless every step is `ok`, in which case the undo runs in
 * the same lock hold. Otherwise the conflicts come back with a ticket that keeps the scope pinned against eviction.
 */
export async function precheckFolderUndo(ws: string, canon: string, scope: FolderUndoScope): Promise<FolderUndoPrecheck> {
    const rootKey = await folderRootKey(canon)
    return await withFolderLock(rootKey, async () => {
        const token = Symbol('folder-undo')
        let keepPins = false
        try {
            const backend = createFolderBackend()
            const refusal = await checkConsent(backend, ws, canon)
            if (refusal !== null) {
                return { kind: 'refused', reason: refusal.refused }
            }
            const snapshot = await journalStep(async () => {
                const read = await readIndex(await getAppStore())
                if (read.kind !== 'ok') {
                    return null
                }
                const { entries } = read.index
                const target = scope.kind === 'step' ? entries.find((entry) => entry.id === scope.id) : undefined
                const visible = target !== undefined && target.ws === ws && target.rootKey === rootKey && target.state === 'done' && target.op !== 'mark'
                const planned = scope.kind === 'reply'
                    ? replyScope(entries, ws, rootKey, scope.run)
                    : visible ? stepScope(entries, scope.id) : { steps: [], extras: [] }
                if (planned.steps.length > 0) {
                    pin(token, planned, entries)
                }
                return { entries, planned }
            })
            if (snapshot === null) {
                return { kind: 'refused', reason: 'journal-disabled' }
            }
            const { entries, planned } = snapshot
            if (planned.steps.length === 0) {
                return { kind: 'refused', reason: 'empty-scope' }
            }
            const blobs = await readBlobs(planned)
            const observed = await observePaths(backend, canon, planned.steps.flatMap((step) => step.effects.map((effect) => effect.path)))
            if ('refused' in observed) {
                return { kind: 'refused', reason: observed.refused }
            }
            const classified = classifyFolderUndo(planned.steps, observed, (key) => blobs.has(key), 'all')
            if (classified.every((item) => item.status === 'ok')) {
                const result = await runPlan({
                    ws, canon, rootKey, backend, entries, plan: planFolderUndo(classified, observed, planned.extras), blobs,
                })
                return { kind: 'done', result }
            }
            const state: TicketState = { ws, canon, rootKey, scope: planned, entries, observed, used: false }
            tickets.set(token, state)
            keepPins = true
            return {
                kind: 'choose',
                ticket: { token },
                conflicts: conflictsOf(classified),
                restoreAnyway: classified.some((item) => item.status === 'conflict'),
            }
        } finally {
            if (!keepPins) {
                pins.delete(token)
            }
        }
    })
}

/**
 * Runs the undo the ticket's pre-check described, under the choice. Consent and root are checked again, the copies are read
 * and verified again, and the plan is rebuilt from the observed states of the pre-check; a path that changed since is a stop.
 */
export async function executeFolderUndo(ticket: FolderUndoTicket, choice: 'restore-anyway' | 'skip'): Promise<FolderUndoResult | { refused: 'not-consented' | 'root-missing' | 'expired' }> {
    const state = tickets.get(ticket.token)
    if (state === undefined || state.used) {
        return { refused: 'expired' }
    }
    state.used = true
    return await withFolderLock(state.rootKey, async () => {
        try {
            const backend = createFolderBackend()
            const refusal = await checkConsent(backend, state.ws, state.canon)
            if (refusal !== null) {
                return refusal
            }
            const blobs = await readBlobs(state.scope)
            const classified = classifyFolderUndo(state.scope.steps, state.observed, (key) => blobs.has(key), choice)
            return await runPlan({
                ws: state.ws, canon: state.canon, rootKey: state.rootKey, backend, entries: state.entries,
                plan: planFolderUndo(classified, state.observed, state.scope.extras), blobs,
            })
        } finally {
            pins.delete(ticket.token)
            tickets.delete(ticket.token)
        }
    })
}

/** Drops the pins of a dialog the user cancelled. Idempotent. */
export function cancelFolderUndo(ticket: FolderUndoTicket): void {
    pins.delete(ticket.token)
    tickets.delete(ticket.token)
}

type PlanContext = {
    ws: string
    canon: string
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
 * paths are marked. Called with the root lock held.
 */
async function runPlan(context: PlanContext): Promise<FolderUndoResult> {
    const { ws, rootKey, entries, plan } = context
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

    if (plan.marks.length > 0) {
        const at = Date.now()
        const written: FolderUndoEntry[] = plan.marks.map((mark) => ({
            id: mintEntryId(), at, state: 'done', run: executionRun, conv: convOf.get(mark.undoOf[0]) ?? null, ws, rootKey, op: 'mark',
            rel: mark.rel, preKey: null, preHash: mark.hash, postHash: mark.hash, mode: null, tmp: null, size: 0, undoOf: mark.undoOf,
        }))
        await journalStep(async () => {
            try {
                const store = await getAppStore()
                const read = await readIndex(store)
                if (read.kind === 'ok') {
                    await putKey(store, FOLDER_UNDO_INDEX_KEY, encodeIndex({ v: 1, entries: [...read.index.entries, ...written] }))
                }
            } catch (error) {
                console.error('Folder: Failed to mark the unchanged paths of an undo:', error)
            }
        })
    }

    const restored = done.length + plan.marks.length
    await auditRestored([
        ...done.map((action) => ({ rel: action.rel, absent: action.target === 'absent', undoOf: action.undoOf })),
        ...plan.marks.map((mark) => ({ rel: mark.rel, absent: mark.hash === 'absent', undoOf: mark.undoOf })),
    ], ws, convOf)
    return { restored, total: plan.total, stop, skipped: toSkips(plan), noCopy }
}

async function runAction(
    context: PlanContext,
    action: PlannedAction,
    executionRun: string,
    convOf: ReadonlyMap<string, string | null>,
    noCopy: string[],
): Promise<FolderUndoStop | null> {
    const { ws, canon, rootKey, backend, blobs } = context
    const { rel, observed } = action
    let copy: Uint8Array | null = null
    if (observed.kind === 'file' && !action.noCopy) {
        const read = await backend.readMany(canon, [rel], { perFile: FOLDER_UNDO_BLOB_MAX, total: FOLDER_UNDO_BLOB_MAX })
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
    const id = mintEntryId()
    const entry: FolderUndoEntry = {
        id, at: Date.now(), state: 'pending', run: executionRun, conv: convOf.get(action.undoOf[0]) ?? null, ws, rootKey,
        op: action.kind, rel, preKey: copy === null ? null : blobKeyOf(id),
        preHash: observed.kind === 'file' ? observed.hash : 'absent', postHash: action.target,
        mode: observed.kind === 'file' ? observed.mode : null, tmp, size: copy === null ? 0 : copy.byteLength, undoOf: action.undoOf,
    }
    if (!(await appendLink(entry, copy))) {
        return { kind: 'failed', rel, reason: 'copy-failed' }
    }
    inFlight.add(id)
    void capsLink()

    const result = action.kind === 'delete'
        ? await backend.delete(canon, rel, action.expect, mintWriteToken())
        : action.kind === 'create'
            ? await backend.write(canon, rel, target as Uint8Array, 'absent', tmp as string, action.mode ?? undefined)
            : await backend.write(canon, rel, target as Uint8Array, action.expect, tmp as string)
    if (result.ok === true) {
        if (await doneLink(id)) {
            inFlight.delete(id)
        }
        return null
    }
    if ('unknown' in result) {
        return { kind: 'failed', rel, reason: 'unknown' }
    }
    await removeLink(id)
    return result.code === 'changed' ? { kind: 'changed', rel } : { kind: 'failed', rel, reason: failReason(result.code) }
}

async function auditRestored(
    paths: readonly { rel: string, absent: boolean, undoOf: readonly string[] }[],
    ws: string,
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
                cap: path.absent ? 'folder-delete' : 'folder-write', args: { path: path.rel }, ws,
                conv, mode: conv !== null && conv.startsWith('hybrid:') ? 'hybrid' : 'utility',
            })
        }
    } catch (error) {
        console.error('Folder: Failed to record an undone path:', error)
    }
}

// ---- workspace removal ----

/** Removes every entry of the workspace, pinned or in flight, index first and then the copies. Never rejects. */
export async function removeWorkspaceFolderUndo(ws: string): Promise<void> {
    try {
        await journalStep(async () => {
            const store = await getAppStore()
            const read = await readIndex(store)
            if (read.kind !== 'ok') {
                return
            }
            const gone = read.index.entries.filter((entry) => entry.ws === ws)
            if (gone.length === 0) {
                return
            }
            const ids = new Set(gone.map((entry) => entry.id))
            await putKey(store, FOLDER_UNDO_INDEX_KEY, encodeIndex({ v: 1, entries: read.index.entries.filter((entry) => !ids.has(entry.id)) }))
            await deleteBlobs(store, gone.filter((entry) => entry.preKey !== null).map((entry) => entry.preKey as string))
        })
    } catch (error) {
        console.error('Folder: Failed to remove the undo journal of a workspace:', error)
    }
}

// ---- boot ----

/**
 * Launch work of the journal: the 30-day trim and the caps in one link, the orphan-blob sweep in another, then the
 * resolution of every bound root with a pending entry. Desktop and store2 pages only. Never rejects, never writes while the
 * index is unreadable or newer (MC-350).
 */
export async function folderJournalAtBoot(deps?: { desktop?: () => boolean }): Promise<void> {
    try {
        if (!(deps?.desktop ?? isDesktopTransport)() || getPageStorageMode().kind !== 'store2') {
            return
        }
        const store = await getAppStore()
        const now = Date.now()
        const proceed = await journalStep(async (): Promise<boolean> => {
            const read = await readIndex(store)
            if (read.kind !== 'ok') {
                return false
            }
            const guard = protectedNow()
            const trimmed = new Set(selectTrim(read.index, now, guard))
            const kept: FolderUndoIndex = { v: 1, entries: read.index.entries.filter((entry) => !trimmed.has(entry.id)) }
            for (const id of selectCaps(kept, guard)) {
                trimmed.add(id)
            }
            if (trimmed.size > 0) {
                const keys = read.index.entries.filter((entry) => trimmed.has(entry.id) && entry.preKey !== null).map((entry) => entry.preKey as string)
                await putKey(store, FOLDER_UNDO_INDEX_KEY, encodeIndex({ v: 1, entries: read.index.entries.filter((entry) => !trimmed.has(entry.id)) }))
                await deleteBlobs(store, keys)
            }
            return true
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
                await withFolderLock(rootKey, () => resolveHeld(rootKey, binding.canon))
            }
        }
    } catch (error) {
        console.error('Folder: The undo journal launch work failed:', error)
    }
}
