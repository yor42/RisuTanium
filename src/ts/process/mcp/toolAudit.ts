import type { ByteStore } from 'src/ts/storage/store/contract'
import { StoreVersionConflictError } from 'src/ts/storage/store/errors'
import { rootOf, type ToolLoopState } from '../request/toolLoop'
import { escapeBidiControls } from './bidiEscape'
import type { GrantSubject } from './folder/folderGrants'
import { FOLDER_RIGHTS } from './folder/folderRights'
import { classifiedInternalUrls, isCapabilityClass } from './toolCapability'
import { workspacePathTarget } from './toolPathArgs'
import { isWorkspaceServerUrl, parseWorkspaceServerUrl } from './workspaceServerUrl'

/**
 * The tool approval log (MC-7194, #1265 S4): one small entry per decision that needed a policy, kept on this device only in
 * the byte-store key below. It is never part of the database, a `.bin` or a `.rtb`, and a restore keeps it (and adds an entry).
 *
 * File: `{v:1, entries:[...]}`, a ring of at most `AUDIT_MAX_ENTRIES` entries no older than `AUDIT_MAX_AGE_MS`. Every entry is
 * built by `buildAuditEntry` from named fields only: the arguments of a call are never copied, so a secret in a tool
 * argument cannot reach the file. This module imports the storage layer, the platform, the alerts and the language tables
 * on demand, so a model-level importer does not pull them in.
 */
export const TOOL_AUDIT_KEY = 'consent/tool-audit.json'

const FORMAT_VERSION = 1
export const AUDIT_MAX_ENTRIES = 1000
export const AUDIT_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000
/** The UTF-8 size an entry never exceeds once serialized. */
export const AUDIT_ENTRY_MAX_BYTES = 512
const TOOL_MAX_POINTS = 64
const TARGET_MAX_POINTS = 120
const ID_MAX_POINTS = 64
const SERVER_MAX_POINTS = 128
/** The most a flush attempts when another page keeps changing the file between its read and its write. */
const WRITE_ATTEMPTS = 3
const DEBOUNCE_MS = 1000

export type AuditDecision = 'once' | 'session' | 'always' | 'run' | 'server' | 'deny' | 'refused' | 'stopped' | 'covered' | 'expired' | 'revoked' | 'auto' | 'restore' | 'restore-stopped' | 'undone' | 'grant' | 'narrow' | 'auto-create' | 'unanswered'
export type AuditSource = 'dialog' | 'grant' | 'run' | 'server' | 'restore' | 'settings' | 'slot' | 'undo'
export type AuditWhy = 'no-server' | 'unadvertised' | 'no-workspace' | 'no-folder' | 'deny-list' | 'floor' | 'folder-missing' | 'folder-changed' | 'audit-unwritable' | 'hook'
export type AuditMode = 'utility' | 'hybrid' | 'rp'

/** One stored entry. `n` is the byte size of written content when known and null otherwise (the key is always present). */
export type AuditEntry = {
    t: number
    seq: number
    launch: string
    run: string | null
    conv: string | null
    mode: AuditMode
    ws: string | null
    cap: string | null
    tool: string | null
    srv: string | null
    dec: AuditDecision
    src: AuditSource | null
    why: AuditWhy | null
    tgt: string | null
    n: number | null
    /** Written only on a folder grant entry: the subject as `a:<id>` or `u:<id>` (`invalid` for an id outside the id charset), the grant id, the rights and the duration. */
    sub?: string | null
    gr?: string | null
    rt?: string | null
    dur?: string | null
    /** Written only on hook decisions: the event and the rule id (or `locked`/`error`). */
    hook?: string
}

/**
 * The grant fields of a folder grant decision. The subject is null when the run's entries name no one subject, and the grant,
 * rights and duration are null when the call named no one entry; the entry is still a grant entry, with `sub` `invalid`.
 */
export type FolderGrantAudit = { subject: GrantSubject | null, grant: string | null, rights: readonly string[] | null, duration: string | null }

/**
 * What a caller says about a decision. `args` is read only to derive `tgt` and `n` (never copied); `url` becomes `srv`
 * through `auditServer`; `target` is the resolved write target of a planned risuai write (kind and id only).
 */
export type AuditInput = {
    dec: AuditDecision
    src: AuditSource | null
    why?: AuditWhy | null
    cap?: string | null
    tool?: string | null
    url?: string | null
    args?: unknown
    ws?: string | null
    toolLoop?: ToolLoopState
    target?: { readonly kind: string, readonly id: string } | null
    hook?: string
    /**
     * Set only by a folder grant decision. Read by named field only: the subject (never a label or a path), the grant id, the
     * rights and the duration. A grant entry has no workspace, so `ws` is always null on it.
     */
    folderGrant?: FolderGrantAudit
    /** Set only by a caller with no tool loop (the before-send refusal); every other caller leaves it unset and keeps the loop-derived value. */
    mode?: AuditMode
    /** Set only by a caller with no tool loop (the before-send refusal); every other caller leaves it unset and keeps the loop-derived value. */
    conv?: string | null
    /** Set only by a caller with no tool loop; every other caller leaves it unset and keeps the loop-derived value. */
    run?: string | null
}

/** The keys only a folder grant entry carries, in entry order. */
export const AUDIT_GRANT_KEYS: readonly string[] = ['sub', 'gr', 'rt', 'dur']

const FIELD_KEYS: readonly string[] = ['t', 'seq', 'launch', 'run', 'conv', 'mode', 'ws', 'cap', 'tool', 'srv', 'dec', 'src', 'why', 'tgt', 'n', ...AUDIT_GRANT_KEYS, 'hook']

const SUBJECT_ID = /^[0-9A-Za-z_-]{1,64}$/
const GRANT_ID = /^[0-9a-f]{32}$/
const GRANT_DURATIONS: readonly string[] = ['once', 'session', 'remembered']
/** The fewest code points `sub` is clipped to when an entry is still over the size limit. */
const SUBJECT_MIN_POINTS = 8

function randomHex(bytes: number): string {
    const buffer = new Uint8Array(bytes)
    const crypto = globalThis.crypto
    if (crypto?.getRandomValues) {
        crypto.getRandomValues(buffer)
    } else {
        for (let i = 0; i < bytes; i++) {
            buffer[i] = Math.floor(Math.random() * 256)
        }
    }
    return Array.from(buffer, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Chosen once per module load: the entries of one page launch share it, `seq` orders them. */
let launchId = randomHex(4)
let seqCounter = 0
/** A short id per run, kept here so the run's state gets no new field. */
const runIds = new WeakMap<ToolLoopState, string>()

/** The audit run id of a run's state: the `run` of its audit entries and of its folder journal entries. */
export function auditRunId(state: ToolLoopState | undefined): string | null {
    return runIdOf(state)
}

/**
 * Fixes the audit run id of a run's state to `id` before its first entry, so a run whose id the page must derive again (a
 * scheduled run's) shares it with its journal entries. A state that already has an id keeps it.
 */
export function bindAuditRunId(state: ToolLoopState, id: string): void {
    const root = rootOf(state)
    if (!runIds.has(root)) {
        runIds.set(root, id)
    }
}

function runIdOf(state: ToolLoopState | undefined): string | null {
    if (state === undefined) {
        return null
    }
    // A sub-task's entries and journal records belong to its turn: one reply has one run id.
    const root = rootOf(state)
    let id = runIds.get(root)
    if (id === undefined) {
        id = randomHex(3)
        runIds.set(root, id)
    }
    return id
}

function clipEnd(text: string, max: number): string {
    if (text.length <= max) {
        return text
    }
    const points = Array.from(text)
    return points.length > max ? points.slice(0, max).join('') : text
}

/** `text` cut to `max` code points keeping its start and end around `...`, so a file name stays visible. */
function clipMiddle(text: string, max: number): string {
    const points = Array.from(text)
    if (points.length <= max) {
        return text
    }
    const keep = Math.max(1, max - 3)
    const head = Math.ceil(keep / 2)
    const tail = keep - head
    return `${points.slice(0, head).join('')}...${tail > 0 ? points.slice(points.length - tail).join('') : ''}`
}

function cleanText(text: string, max: number): string {
    return clipEnd(escapeBidiControls(text), max)
}

function utf8Length(text: string): number {
    return new TextEncoder().encode(text).length
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function sha256Text(text: string): Promise<string> {
    const { sha256Hex } = await import('src/ts/assetHash')
    return await sha256Hex(new TextEncoder().encode(text))
}

/**
 * The server of a call as the log names it, never the raw URL: no credentials, path, query, fragment or stdio command.
 * Never throws; anything it cannot read is `invalid`.
 */
export async function auditServer(url: string): Promise<string> {
    try {
        if (typeof url !== 'string') {
            return 'invalid'
        }
        if (url.startsWith('internal:')) {
            return url === 'internal:folder' || classifiedInternalUrls().includes(url) ? url : 'internal:unknown'
        }
        if (url.startsWith('stdio:')) {
            const { parseMcpUrl, stdioSpecHash } = await import('./stdioSpec')
            const parsed = parseMcpUrl(url)
            switch (parsed.kind) {
                case 'stdio-spawn': return `stdio:${await stdioSpecHash(parsed.spec)}`
                case 'stdio-url': return typeof parsed.url === 'string' ? `stdio-url:${await sha256Text(parsed.url)}` : 'invalid'
                default: return 'invalid'
            }
        }
        if (url.startsWith('plugin:')) {
            const id = url.slice('plugin:'.length)
            return id === '' ? 'invalid' : `plugin:${cleanText(id, ID_MAX_POINTS)}`
        }
        if (isWorkspaceServerUrl(url)) {
            const parsed = parseWorkspaceServerUrl(url)
            return parsed === null ? 'invalid' : `wsmcp:${parsed.kind}/${parsed.id}/${parsed.hash}`
        }
        if (url.startsWith('http://') || url.startsWith('https://')) {
            const parsed = new URL(url)
            return `${parsed.protocol}//${parsed.host}`
        }
        return 'invalid'
    } catch {
        return 'invalid'
    }
}

type Skeleton = Omit<AuditEntry, 'srv'>

function targetOf(input: AuditInput): string | null {
    const url = input.url
    const tool = input.tool
    if (typeof tool === 'string' && (url === 'internal:workspace' || url === 'internal:folder')) {
        const target = workspacePathTarget(tool, input.args)
        return target === null ? null : clipMiddle(escapeBidiControls(target), TARGET_MAX_POINTS)
    }
    // The app-data family names the character by kind and id only, never by name or argument.
    if ((url === 'internal:risuai' || url === 'internal:appdata') && input.target) {
        const { kind, id } = input.target
        if (typeof kind === 'string' && typeof id === 'string') {
            return `${cleanText(kind, 32)}:${cleanText(id, ID_MAX_POINTS)}`
        }
    }
    return null
}

/** The argument that carries the written text, by server and tool: the workspace `write_file` and the folder `folder_write` take `text`, the file-system client's `fs_write_file` takes `content`. */
function writtenTextKey(input: AuditInput): 'text' | 'content' | null {
    if ((input.url === 'internal:workspace' && input.tool === 'write_file') || (input.url === 'internal:folder' && input.tool === 'folder_write')) {
        return 'text'
    }
    if (input.url === 'internal:fs' && input.tool === 'fs_write_file') {
        return 'content'
    }
    return null
}

function contentBytesOf(input: AuditInput): number | null {
    const key = writtenTextKey(input)
    if (key !== null && isRecord(input.args)) {
        const value = input.args[key]
        if (typeof value === 'string') {
            return utf8Length(value)
        }
    }
    return null
}

/** `a:<id>` or `u:<id>`; `invalid` for an unknown kind or an id outside the id charset, so a path or label never reaches the log. */
function subjectOf(subject: GrantSubject | null): string {
    if (subject === null) {
        return 'invalid'
    }
    if (typeof subject.id !== 'string' || !SUBJECT_ID.test(subject.id)) {
        return 'invalid'
    }
    switch (subject.kind) {
        case 'assistant': return `a:${subject.id}`
        case 'utility-task': return `u:${subject.id}`
        default: return 'invalid'
    }
}

/** The known rights in the native order, comma-joined; null when none is known. */
function rightsOf(rights: readonly string[] | null): string | null {
    if (!Array.isArray(rights)) {
        return null
    }
    const known = FOLDER_RIGHTS.filter((right) => rights.includes(right))
    return known.length === 0 ? null : known.join(',')
}

/** Everything of an entry except its server, from named fields only and synchronously, so the arguments are read before any await. */
function buildSkeleton(input: AuditInput): Skeleton {
    const loop = input.toolLoop
    const conversation = loop === undefined ? undefined : rootOf(loop).conversation
    const url = input.url
    const folderGrant = input.folderGrant
    const derivedWs = url === 'internal:folder' ? loop?.folder?.workspaceId : url === 'internal:workspace' ? loop?.workspace?.id : undefined
    const ws = folderGrant !== undefined ? null : input.ws !== undefined ? input.ws : derivedWs ?? null
    return {
        t: Date.now(),
        seq: seqCounter++,
        launch: launchId,
        run: input.run !== undefined ? (typeof input.run === 'string' ? cleanText(input.run, ID_MAX_POINTS) : null) : runIdOf(loop),
        conv: input.conv !== undefined
            ? (typeof input.conv === 'string' ? cleanText(input.conv, ID_MAX_POINTS) : null)
            : conversation ? cleanText(conversation.key, ID_MAX_POINTS) : null,
        mode: input.mode ?? conversation?.mode ?? 'rp',
        ws: typeof ws === 'string' ? cleanText(ws, ID_MAX_POINTS) : null,
        cap: typeof input.cap === 'string' && isCapabilityClass(input.cap) ? input.cap : null,
        tool: typeof input.tool === 'string' ? cleanText(input.tool, TOOL_MAX_POINTS) : null,
        dec: input.dec,
        src: input.src,
        why: input.why ?? null,
        tgt: targetOf(input),
        n: contentBytesOf(input),
        ...(folderGrant !== undefined ? {
            sub: subjectOf(folderGrant.subject),
            gr: typeof folderGrant.grant === 'string' && GRANT_ID.test(folderGrant.grant) ? folderGrant.grant : null,
            rt: rightsOf(folderGrant.rights),
            dur: typeof folderGrant.duration === 'string' && GRANT_DURATIONS.includes(folderGrant.duration) ? folderGrant.duration : null,
        } : {}),
        ...(typeof input.hook === 'string' ? { hook: cleanText(input.hook, ID_MAX_POINTS) } : {}),
    }
}

function fitEntry(skeleton: Skeleton, srv: string | null): AuditEntry {
    const entry: AuditEntry = {
        t: skeleton.t, seq: skeleton.seq, launch: skeleton.launch, run: skeleton.run, conv: skeleton.conv, mode: skeleton.mode,
        ws: skeleton.ws, cap: skeleton.cap, tool: skeleton.tool, srv: srv === null ? null : clipEnd(srv, SERVER_MAX_POINTS),
        dec: skeleton.dec, src: skeleton.src, why: skeleton.why, tgt: skeleton.tgt, n: skeleton.n,
    }
    // Set before the size loop so its bytes count toward the limit; before `hook`, so an entry without them keeps its exact keys.
    if (skeleton.sub !== undefined) {
        entry.sub = skeleton.sub
        entry.gr = skeleton.gr ?? null
        entry.rt = skeleton.rt ?? null
        entry.dur = skeleton.dur ?? null
    }
    if (skeleton.hook !== undefined) {
        entry.hook = skeleton.hook
    }
    const size = () => utf8Length(JSON.stringify(entry))
    // The shorter, less telling fields go first: target (still with its middle mark), then tool, then server.
    for (const field of ['tgt', 'tool', 'srv'] as const) {
        while (size() > AUDIT_ENTRY_MAX_BYTES) {
            const value = entry[field]
            if (value === null) {
                break
            }
            const points = Array.from(value)
            if (points.length <= 8) {
                entry[field] = null
                break
            }
            const next = Math.floor(points.length * 0.75)
            entry[field] = field === 'tgt' ? clipMiddle(value, next) : points.slice(0, next).join('')
        }
    }
    // The subject goes last and keeps its kind prefix: clipped, never dropped.
    while (size() > AUDIT_ENTRY_MAX_BYTES && typeof entry.sub === 'string') {
        const points = Array.from(entry.sub)
        if (points.length <= SUBJECT_MIN_POINTS) {
            break
        }
        entry.sub = points.slice(0, Math.max(SUBJECT_MIN_POINTS, Math.floor(points.length * 0.75))).join('')
    }
    return entry
}

/**
 * The entry for a decision. Pure; reads only the named fields of `input` (the arguments only to derive `tgt` and `n`) and
 * never spreads it, so nothing else can reach the log.
 */
export function buildAuditEntry(input: AuditInput, srv: string | null): AuditEntry {
    return fitEntry(buildSkeleton(input), srv)
}

// ---- store ----

/** The page's byte store, loaded on demand. */
async function getAppStore(): Promise<ByteStore> {
    return (await import('src/ts/storage/store/appStore')).getAppStore()
}

type StoredElement = unknown

/** The entries of a v1 file, or `null` when the bytes are not such a file (not JSON, not an object, another `v`, `entries` not an array). */
function decodeEntries(bytes: Uint8Array): StoredElement[] | null {
    let data: unknown
    try {
        data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
        return null
    }
    if (!isRecord(data) || data.v !== FORMAT_VERSION || !Array.isArray(data.entries)) {
        return null
    }
    return data.entries as StoredElement[]
}

function encodeEntries(entries: readonly StoredElement[]): Uint8Array {
    return new TextEncoder().encode(JSON.stringify({ v: FORMAT_VERSION, entries }))
}

function timeOf(element: StoredElement): number {
    return isRecord(element) && typeof element.t === 'number' && Number.isFinite(element.t) ? element.t : Number.NEGATIVE_INFINITY
}

function keyOf(element: StoredElement): string | null {
    return isRecord(element) && typeof element.launch === 'string' && typeof element.seq === 'number' ? `${element.launch}#${element.seq}` : null
}

function compareElements(a: StoredElement, b: StoredElement): number {
    const ta = timeOf(a)
    const tb = timeOf(b)
    if (ta !== tb) {
        return ta < tb ? -1 : 1
    }
    const la = isRecord(a) && typeof a.launch === 'string' ? a.launch : ''
    const lb = isRecord(b) && typeof b.launch === 'string' ? b.launch : ''
    if (la !== lb) {
        return la < lb ? -1 : 1
    }
    const sa = isRecord(a) && typeof a.seq === 'number' ? a.seq : 0
    const sb = isRecord(b) && typeof b.seq === 'number' ? b.seq : 0
    return sa - sb
}

/**
 * The stored elements, kept as parsed, plus this page's pending entries, de-duplicated by `(launch, seq)`, aged out and
 * trimmed to the newest `AUDIT_MAX_ENTRIES`. An element without a readable time sorts as the oldest, so the ring drops it
 * first; it is never rewritten.
 */
export function mergeAuditEntries(stored: readonly StoredElement[], pending: readonly AuditEntry[], now: number): StoredElement[] {
    const seen = new Set<string>()
    const merged: StoredElement[] = []
    for (const element of [...stored, ...pending]) {
        const key = keyOf(element)
        if (key !== null) {
            if (seen.has(key)) {
                continue
            }
            seen.add(key)
        }
        merged.push(element)
    }
    const cutoff = now - AUDIT_MAX_AGE_MS
    const fresh = merged.filter((element) => timeOf(element) === Number.NEGATIVE_INFINITY || timeOf(element) >= cutoff)
    fresh.sort(compareElements)
    return fresh.length > AUDIT_MAX_ENTRIES ? fresh.slice(fresh.length - AUDIT_MAX_ENTRIES) : fresh
}

/** `unwritable`: the file was found unreadable or newer; its bytes are kept and never written, entries stay in memory for this launch. */
let mode: 'loaded' | 'unwritable' = 'loaded'
let lastFlushFailed = false
let noticeShown = false
let pending: AuditEntry[] = []
// Entries whose awaiting caller gave up: a batch already taken leaves them out of its write.
const dropped = new WeakSet<AuditEntry>()
/** Every store step is one link of this chain, so a flush and a clear never interleave their read and write. */
let chain: Promise<unknown> = Promise.resolve()
let timer: ReturnType<typeof setTimeout> | null = null
const expiredSeen = new Set<string>()
/** Ordinary entries that have not yet reached the pending list (their server name is still being resolved). */
const inflight = new Set<Promise<unknown>>()

function capPending(): void {
    if (pending.length > AUDIT_MAX_ENTRIES) {
        pending = pending.slice(pending.length - AUDIT_MAX_ENTRIES)
    }
}

/** One plain notice per launch, never per call. */
async function noticeOnce(): Promise<void> {
    if (noticeShown) {
        return
    }
    noticeShown = true
    try {
        const { queueNotice } = await import('src/ts/alertPrompts')
        const { language } = await import('src/lang')
        queueNotice(language.alerts.toolAuditUnwritable)
    } catch (error) {
        console.error('MCP: Failed to announce the unwritable approval log:', error)
    }
}

function runStep<T>(step: () => Promise<T>): Promise<T> {
    const next = chain.then(step, step)
    chain = next.then(() => undefined, () => undefined)
    return next
}

type ReadOutcome = { kind: 'ok', stored: StoredElement[], version: number | null } | { kind: 'unreadable' }

/** One fresh read with the decode check every read applies. */
async function readFresh(store: ByteStore): Promise<ReadOutcome> {
    const { bytes, version } = await store.read(TOOL_AUDIT_KEY)
    if (bytes === null) {
        return { kind: 'ok', stored: [], version }
    }
    const stored = decodeEntries(bytes)
    return stored === null ? { kind: 'unreadable' } : { kind: 'ok', stored, version }
}

function markUnwritable(): void {
    mode = 'unwritable'
    void noticeOnce()
}

/** Writes `build(stored)` with the store's own guard, retrying only a version conflict. Per-page best effort without conditional writes. */
async function writeGuarded(store: ByteStore, build: (stored: StoredElement[]) => StoredElement[]): Promise<'written' | 'unreadable'> {
    for (let attempt = 1; ; attempt++) {
        const read = await readFresh(store)
        if (read.kind === 'unreadable') {
            return 'unreadable'
        }
        const condition = store.capabilities.conditionalWrites && read.version !== null ? { ifVersion: read.version } : 'unconditional' as const
        try {
            await store.write(TOOL_AUDIT_KEY, encodeEntries(build(read.stored)), condition)
            return 'written'
        } catch (error) {
            if (!(error instanceof StoreVersionConflictError) || condition === 'unconditional' || attempt >= WRITE_ATTEMPTS) {
                throw error
            }
        }
    }
}

/** One flush step: true when every pending entry present at its start is durably written (or there were none). */
async function flushStep(): Promise<boolean> {
    if (mode === 'unwritable') {
        void noticeOnce()
        return false
    }
    if (pending.length === 0) {
        return true
    }
    const batch = pending.slice()
    try {
        const store = await getAppStore()
        const result = await writeGuarded(store, (stored) => mergeAuditEntries(stored, batch.filter((entry) => !dropped.has(entry)), Date.now()))
        if (result === 'unreadable') {
            markUnwritable()
            return false
        }
        const written = new Set(batch)
        pending = pending.filter((entry) => !written.has(entry))
        lastFlushFailed = false
        return true
    } catch (error) {
        console.error('MCP: Failed to save the tool approval log:', error)
        lastFlushFailed = true
        void noticeOnce()
        return false
    }
}

function flushNow(): Promise<boolean> {
    if (timer !== null) {
        clearTimeout(timer)
        timer = null
    }
    return runStep(flushStep)
}

function scheduleFlush(): void {
    if (timer !== null) {
        return
    }
    timer = setTimeout(() => {
        timer = null
        void flushNow()
    }, DEBOUNCE_MS)
    // A pending flush never keeps a Node process alive.
    const handle = timer as unknown as { unref?: () => void }
    handle.unref?.()
}

async function queueEntry(skeleton: Skeleton, url: string | null | undefined): Promise<AuditEntry> {
    const srv = typeof url === 'string' ? await auditServer(url) : null
    const entry = fitEntry(skeleton, srv)
    pending.push(entry)
    capPending()
    return entry
}

/** Records a decision; debounced to the store. Returns nothing and never throws. */
export function appendAudit(input: AuditInput): void {
    try {
        const skeleton = buildSkeleton(input)
        const queued = queueEntry(skeleton, input.url).then(scheduleFlush, (error) => console.error(error))
        inflight.add(queued)
        void queued.finally(() => inflight.delete(queued))
    } catch (error) {
        console.error('MCP: Failed to record a tool approval:', error)
    }
}

/** `appendAudit` at most once per `key` for this launch (an `expired` row of one grant is reported once). */
export function appendAuditOnce(key: string, input: AuditInput): void {
    if (expiredSeen.has(key)) {
        return
    }
    expiredSeen.add(key)
    appendAudit(input)
}

/**
 * Records a decision and flushes now on the chain: true only when this entry is durably written. Resolves false at once when
 * `signal` aborts, so a hung store write never holds a call past Stop. Never throws. With `dropOnAbort` an entry still waiting
 * when the signal aborts is removed from the queue, so a later flush does not write it.
 */
export async function appendAuditAwaited(input: AuditInput, signal?: AbortSignal | null, options?: { dropOnAbort?: boolean }): Promise<boolean> {
    try {
        if (signal?.aborted) {
            return false
        }
        const skeleton = buildSkeleton(input)
        const entry = await queueEntry(skeleton, input.url)
        const written = flushNow().then((ok) => {
            if (ok && !pending.includes(entry)) {
                return true
            }
            // A flush that finished without writing it: the call it covers did not run on this record, so a later flush must
            // not record a cover that never happened.
            pending = pending.filter((queued) => queued !== entry)
            return false
        })
        if (!signal) {
            return await written
        }
        return await new Promise<boolean>((resolve) => {
            const onAbort = () => {
                if (options?.dropOnAbort) {
                    dropped.add(entry)
                    pending = pending.filter((queued) => queued !== entry)
                }
                resolve(false)
            }
            signal.addEventListener('abort', onAbort, { once: true })
            if (signal.aborted) {
                resolve(false)
            }
            written.then(resolve, () => resolve(false)).finally(() => signal.removeEventListener('abort', onAbort))
        })
    } catch (error) {
        console.error('MCP: Failed to record a tool approval:', error)
        return false
    }
}

/** Writes what is pending now (run end). Never throws. */
export async function flushAudit(): Promise<void> {
    try {
        // Entries still resolving their server name join this flush.
        await Promise.all([...inflight])
        await flushNow()
    } catch (error) {
        console.error(error)
    }
}

/** Whether the log can be written now: its file is usable and the last flush did not fail. */
export function auditWritable(): boolean {
    return mode === 'loaded' && !lastFlushFailed
}

/** The entries newest first: stored and pending, or the pending ones alone while the file is unusable. Only entries it can render. */
export async function listAudit(): Promise<AuditEntry[]> {
    let stored: StoredElement[] = []
    try {
        if (mode === 'loaded') {
            const read = await readFresh(await getAppStore())
            if (read.kind === 'ok') {
                stored = read.stored
            }
        }
    } catch (error) {
        console.error('MCP: Failed to read the tool approval log:', error)
    }
    const merged = mergeAuditEntries(stored, pending, Number.NEGATIVE_INFINITY)
    return merged.filter(isRenderable).reverse()
}

/**
 * Whether the log holds a folder write the run was let through: an entry of that run id whose capability is `folder-write` and
 * whose decision is `covered`, `auto-create` or `once`, not taken back by a later `revoked` entry of the same tool. All three
 * are logged and awaited before the call may go (asked of scheduled run ids, where a `once` is an unattended run's), so
 * the entry is a sound "a write was let through" signal; it can also be true for a run whose writes then failed. A refused or
 * denied entry never counts.
 */
export async function auditShowsRunWrite(run: string): Promise<boolean> {
    const passed = new Map<string | null, number>()
    // Oldest first, so a `revoked` entry takes back one that came before it.
    for (const entry of (await listAudit()).reverse()) {
        if (entry.run !== run || entry.cap !== 'folder-write') {
            continue
        }
        const count = passed.get(entry.tool) ?? 0
        if (entry.dec === 'covered' || entry.dec === 'auto-create' || entry.dec === 'once') {
            passed.set(entry.tool, count + 1)
        } else if (entry.dec === 'revoked' && count > 0) {
            passed.set(entry.tool, count - 1)
        }
    }
    return [...passed.values()].some((count) => count > 0)
}

function isRenderable(element: StoredElement): element is AuditEntry {
    return isRecord(element) && typeof element.t === 'number' && typeof element.seq === 'number' && typeof element.launch === 'string'
        && typeof element.dec === 'string'
}

/**
 * Empties the log. One chain step: a fresh read that is unreadable or newer switches the module to `unwritable` and returns
 * false with the bytes kept (MC-350); otherwise it writes the empty file with the store's guard and drops this page's pending.
 */
export function clearAudit(): Promise<boolean> {
    return runStep(async (): Promise<boolean> => {
        if (mode === 'unwritable') {
            return false
        }
        try {
            const store = await getAppStore()
            const result = await writeGuarded(store, () => [])
            if (result === 'unreadable') {
                markUnwritable()
                return false
            }
            pending = []
            lastFlushFailed = false
            return true
        } catch (error) {
            console.error('MCP: Failed to clear the tool approval log:', error)
            return false
        }
    })
}

function isGrantElement(element: StoredElement): boolean {
    return isRecord(element) && typeof element.sub === 'string'
}

/**
 * Removes the folder grant entries (stored and pending) and keeps every other element, including those it cannot read. Entries
 * still resolving their server name join first. One chain step: a fresh read that is unreadable or newer switches the module to
 * `unwritable` and fails with the bytes kept (MC-350). `removed` is read from the fresh file before the write; nothing is
 * written when no grant entry exists.
 */
export async function clearGrantAudit(): Promise<{ ok: true, removed: boolean } | { ok: false, detail: string }> {
    await Promise.all([...inflight])
    return await runStep(async (): Promise<{ ok: true, removed: boolean } | { ok: false, detail: string }> => {
        if (mode === 'unwritable') {
            return { ok: false, detail: 'tool audit: unreadable or newer' }
        }
        try {
            const store = await getAppStore()
            const read = await readFresh(store)
            if (read.kind === 'unreadable') {
                markUnwritable()
                return { ok: false, detail: 'tool audit: unreadable or newer' }
            }
            const removed = read.stored.some(isGrantElement) || pending.some(isGrantElement)
            if (!removed) {
                return { ok: true, removed: false }
            }
            const result = await writeGuarded(store, (stored) => stored.filter((element) => !isGrantElement(element)))
            if (result === 'unreadable') {
                markUnwritable()
                return { ok: false, detail: 'tool audit: unreadable or newer' }
            }
            pending = pending.filter((entry) => !isGrantElement(entry))
            return { ok: true, removed: true }
        } catch (error) {
            console.error('MCP: Failed to clear the folder grant log:', error)
            return { ok: false, detail: error instanceof Error ? error.message : 'tool audit: failed' }
        }
    })
}

/** Whether Clear log may be offered: reads the file now, so a file another page made unreadable or newer shows as not allowed. */
export function auditClearAllowed(): Promise<boolean> {
    return runStep(async (): Promise<boolean> => {
        if (mode === 'unwritable') {
            return false
        }
        try {
            const read = await readFresh(await getAppStore())
            if (read.kind === 'unreadable') {
                markUnwritable()
                return false
            }
            return true
        } catch (error) {
            console.error('MCP: Failed to read the tool approval log:', error)
            return true
        }
    })
}

/**
 * The decision of a stdio spawn consent: `url` is the stdio or workspace server URL, named in the log by its hash, and `ws`
 * is the workspace that answered (null for a module). Fire-and-forget, so the spawn never waits for the log.
 */
export function auditSpawnDecision(input: { url: string, dec: 'once' | 'session' | 'always' | 'deny', ws: string | null, toolLoop?: ToolLoopState }): void {
    appendAudit({ dec: input.dec, src: 'dialog', cap: 'stdio-call', url: input.url, ws: input.ws, toolLoop: input.toolLoop })
}

/**
 * A remembered stdio program revoked from settings: `url` names the program by its hash when it is known, and `ws` is the
 * workspace of a workspace row (null for a module row). Fire-and-forget, like the decision it ends.
 */
export function auditSpawnRevoked(input: { url: string | null, ws: string | null }): void {
    appendAudit({ dec: 'revoked', src: 'settings', cap: 'stdio-call', url: input.url, ws: input.ws })
}

/** How long a restore waits for its entry before it ends without it. */
export const RESTORE_AUDIT_WAIT_MS = 5000

/**
 * The restore's entry, awaited for at most `RESTORE_AUDIT_WAIT_MS`: `restore` for a restore that landed (or may have),
 * `restore-stopped` for one stopped after the grants clear. A store that does not answer in time loses the entry (false), so it
 * can never hold the restore's end.
 */
export async function auditRestore(kind: 'restore' | 'restore-stopped'): Promise<boolean> {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), RESTORE_AUDIT_WAIT_MS)
    try {
        return await appendAuditAwaited({ dec: kind, src: 'restore' }, controller.signal, { dropOnAbort: true })
    } finally {
        clearTimeout(timeout)
    }
}

export function resetToolAuditForTests(): void {
    if (timer !== null) {
        clearTimeout(timer)
    }
    timer = null
    mode = 'loaded'
    lastFlushFailed = false
    noticeShown = false
    pending = []
    chain = Promise.resolve()
    expiredSeen.clear()
    inflight.clear()
    seqCounter = 0
    launchId = randomHex(4)
}

/** The keys an entry may carry, for a test that holds the file to the whitelist. */
export const AUDIT_ENTRY_KEYS: readonly string[] = FIELD_KEYS
