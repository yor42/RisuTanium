import { Inflate, zipSync } from 'fflate'
import { normalizeWorkspacePath, workspacePathKey } from './paths'
import { utf8ByteLength } from './textGuard'
import {
    FILE_HEAD_BYTES, PDF_SOURCE_LIMIT, importContent, isPdfFile, pdfContent, readPdfImport, tooLargeReason, type PdfImport,
} from './workspaceImport'
import { pictureOf } from './workspacePictures'
import {
    commitWorkspaceChange, hasWorkspace, listFiles, readWorkspaceFiles, WORKSPACE_LIMITS,
    type WorkspaceChangeError, type WorkspaceEnv, type WorkspaceLimits, type WorkspaceOp,
} from './workspaceModel.svelte'

/**
 * Zip import and export for workspaces (MC-3372, MC-3373, MC-3410, MC-3411). The archive is untrusted input: the parser reads
 * the central directory itself, never trusts a declared size, bounds every inflate by the bytes it actually produces, and
 * hands each name to the same path rules every workspace write meets. Nothing here touches a file picker or the UI.
 */

/** Unpacked bytes one zip import may produce, counted while inflating and before any workspace cap (MC-3414). */
export const ZIP_UNPACKED_LIMIT = 100 * 1024 * 1024
/** Entries (files and directories) one archive may list; the central directory is read in full, so this bounds that work. */
export const ZIP_ENTRY_LIMIT = 10000

/** What one archive may hold: its unpacked bytes and the entries its central directory lists. */
export interface ZipBounds {
    unpackedBytes: number
    entries: number
}

const DEFAULT_ZIP_BOUNDS: ZipBounds = { unpackedBytes: ZIP_UNPACKED_LIMIT, entries: ZIP_ENTRY_LIMIT }

/**
 * The bounds of a workspace import, so a full workspace exports and imports again. The entry bound is twice the file cap
 * because an archive can also list its directories.
 */
export function workspaceZipBounds(limits: WorkspaceLimits): ZipBounds {
    return {
        unpackedBytes: Math.max(ZIP_UNPACKED_LIMIT, limits.workspaceBytes),
        entries: Math.max(ZIP_ENTRY_LIMIT, 2 * limits.workspaceFiles),
    }
}

/** The compressed input is fed to the inflater in slices this size so one slice can only expand to a bounded amount. */
const INFLATE_SLICE = 1024
/**
 * The same for the look at an entry's first bytes, which no budget counts: small slices, and no more input than the longest
 * deflate block header and the first bytes after it take, so an archive of many entries is still looked through quickly.
 */
const HEAD_SLICE = 64
const HEAD_INPUT = 1024

export type ZipEntryRefusal =
    | 'bad-name'
    | 'encrypted'
    | 'unsupported-method'
    | 'symlink'
    | 'damaged'
    | 'too-large'
    | 'binary'
    | 'duplicate'
    | 'case-collision'
    | 'collides-with-existing'
    | 'picture-too-large'
    | 'pdf-no-text'
    | 'pdf-locked'
    | 'pdf-broken'
    | 'pdf-timeout'
    | 'pdf-cut'
    | 'pdf-too-large'

export interface ZipRefusedEntry {
    /** The entry name as the archive wrote it (decoded when possible, otherwise a placeholder). */
    name: string
    reason: ZipEntryRefusal
    detail: string
}

export interface ZipAcceptedFile {
    path: string
    text: string
    size: number
}

export type ZipArchiveRefusal = 'not-a-zip' | 'zip64' | 'too-many-entries' | 'unpacked-too-large' | 'damaged'

export interface ZipPdfEntry {
    /** The position of the entry in the central directory, which names it in `ZipMedia.pdfs`. */
    index: number
    content: Uint8Array
}

/** Given to a plan that also takes pictures and PDFs (a workspace import); without it only text is accepted. */
export interface ZipMedia {
    /** The PDFs already read, by entry position. */
    pdfs: ReadonlyMap<number, PdfImport>
}

export type ZipImportPlan =
    | {
        ok: true
        accepted: ZipAcceptedFile[]
        refused: ZipRefusedEntry[]
        /** Accepted paths that already exist in the workspace under exactly that spelling. */
        collisions: string[]
        unpackedBytes: number
        /** PDF entries that passed every other rule and are not in `ZipMedia.pdfs` yet; they are not in `accepted`. */
        unreadPdfs: ZipPdfEntry[]
    }
    | { ok: false, reason: ZipArchiveRefusal, detail: string }

interface CentralEntry {
    nameBytes: Uint8Array
    flags: number
    method: number
    compressedSize: number
    declaredSize: number
    localOffset: number
    madeBy: number
    externalAttrs: number
    crc: number
}

class ArchiveRefusal extends Error {
    constructor(readonly reason: ZipArchiveRefusal, detail: string) {
        super(detail)
    }
}

class EntryTooLarge extends Error {}

const SIG_EOCD = 0x06054b50
const SIG_CENTRAL = 0x02014b50
const SIG_LOCAL = 0x04034b50
const EOCD_SIZE = 22
const MAX_COMMENT = 0xffff

function findEndRecord(view: DataView, length: number): number {
    if (length < EOCD_SIZE) {
        return -1
    }
    const lowest = Math.max(0, length - EOCD_SIZE - MAX_COMMENT)
    for (let at = length - EOCD_SIZE; at >= lowest; at--) {
        if (view.getUint32(at, true) === SIG_EOCD && at + EOCD_SIZE + view.getUint16(at + 20, true) <= length) {
            return at
        }
    }
    return -1
}

function readCentralDirectory(bytes: Uint8Array, entryLimit: number): CentralEntry[] {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const end = findEndRecord(view, bytes.length)
    if (end === -1) {
        throw new ArchiveRefusal('not-a-zip', 'No zip end record was found.')
    }
    const diskNumber = view.getUint16(end + 4, true)
    const directoryDisk = view.getUint16(end + 6, true)
    const count = view.getUint16(end + 10, true)
    const directorySize = view.getUint32(end + 12, true)
    const directoryOffset = view.getUint32(end + 16, true)
    if (count === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff) {
        throw new ArchiveRefusal('zip64', 'Zip64 archives are not supported.')
    }
    if (diskNumber !== 0 || directoryDisk !== 0) {
        throw new ArchiveRefusal('damaged', 'Multi-part archives are not supported.')
    }
    if (count > entryLimit) {
        throw new ArchiveRefusal('too-many-entries', `The archive lists ${count} entries; at most ${entryLimit} are read.`)
    }
    if (directoryOffset + directorySize > end) {
        throw new ArchiveRefusal('damaged', 'The central directory lies outside the archive.')
    }
    const entries: CentralEntry[] = []
    let at = directoryOffset
    for (let index = 0; index < count; index++) {
        if (at + 46 > end || view.getUint32(at, true) !== SIG_CENTRAL) {
            throw new ArchiveRefusal('damaged', 'The central directory is damaged.')
        }
        const nameLength = view.getUint16(at + 28, true)
        const extraLength = view.getUint16(at + 30, true)
        const commentLength = view.getUint16(at + 32, true)
        const next = at + 46 + nameLength + extraLength + commentLength
        if (next > end) {
            throw new ArchiveRefusal('damaged', 'The central directory is damaged.')
        }
        entries.push({
            madeBy: view.getUint16(at + 4, true),
            flags: view.getUint16(at + 8, true),
            method: view.getUint16(at + 10, true),
            crc: view.getUint32(at + 16, true),
            compressedSize: view.getUint32(at + 20, true),
            declaredSize: view.getUint32(at + 24, true),
            externalAttrs: view.getUint32(at + 38, true),
            localOffset: view.getUint32(at + 42, true),
            nameBytes: bytes.subarray(at + 46, at + 46 + nameLength),
        })
        at = next
    }
    return entries
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
    if (a.length !== b.length) {
        return false
    }
    for (let index = 0; index < a.length; index++) {
        if (a[index] !== b[index]) {
            return false
        }
    }
    return true
}

/** The compressed data of an entry, located through its local header and checked against the central record. */
function locateData(bytes: Uint8Array, entry: CentralEntry): Uint8Array | undefined {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const at = entry.localOffset
    if (at + 30 > bytes.length || view.getUint32(at, true) !== SIG_LOCAL) {
        return undefined
    }
    const nameLength = view.getUint16(at + 26, true)
    const extraLength = view.getUint16(at + 28, true)
    const nameStart = at + 30
    const dataStart = nameStart + nameLength + extraLength
    const dataEnd = dataStart + entry.compressedSize
    if (dataEnd > bytes.length || !sameBytes(bytes.subarray(nameStart, nameStart + nameLength), entry.nameBytes)) {
        return undefined
    }
    return bytes.subarray(dataStart, dataEnd)
}

const UNIX_HOST = 3
const S_IFMT = 0xf000
const S_IFLNK = 0xa000

function isSymlink(entry: CentralEntry): boolean {
    return (entry.madeBy >> 8) === UNIX_HOST && ((entry.externalAttrs >>> 16) & S_IFMT) === S_IFLNK
}

/** One running count for the archive; every inflated byte is added, including those of an entry later refused. */
class UnpackBudget {
    used = 0
    constructor(private readonly limit: number) {}
    add(count: number): void {
        this.used += count
        if (this.used > this.limit) {
            throw new ArchiveRefusal('unpacked-too-large', `The archive unpacks past ${this.limit} bytes.`)
        }
    }
}

/** Inflates `data` while counting what it actually produces; stops at once when the entry passes the file cap. */
function inflateBounded(data: Uint8Array, budget: UnpackBudget, fileLimit: number): Uint8Array {
    const chunks: Uint8Array[] = []
    let produced = 0
    const inflater = new Inflate()
    inflater.ondata = (chunk: Uint8Array) => {
        budget.add(chunk.length)
        produced += chunk.length
        if (produced > fileLimit) {
            throw new EntryTooLarge()
        }
        chunks.push(chunk)
    }
    for (let at = 0; at < data.length; at += INFLATE_SLICE) {
        inflater.push(data.subarray(at, at + INFLATE_SLICE), at + INFLATE_SLICE >= data.length)
    }
    if (data.length === 0) {
        inflater.push(new Uint8Array(0), true)
    }
    const out = new Uint8Array(produced)
    let offset = 0
    for (const chunk of chunks) {
        out.set(chunk, offset)
        offset += chunk.length
    }
    return out
}

/**
 * The first bytes of a deflated entry that starts with a stored block, as packers write data that does not compress. The
 * inflater gives nothing of such a block (up to 64 KiB) before all of it has arrived, so it is read here directly.
 */
function storedHead(data: Uint8Array): Uint8Array | undefined {
    for (let at = 0; at + 5 <= Math.min(data.length, HEAD_INPUT) && (data[at] & 6) === 0; at += 5) {
        const length = data[at + 1] | (data[at + 2] << 8)
        if (length >= FILE_HEAD_BYTES) {
            return data.subarray(at + 5, at + 5 + FILE_HEAD_BYTES)
        }
        if (length > 0) {
            return undefined
        }
    }
    return undefined
}

/** The first bytes of an entry, to tell a picture or a PDF before a limit is chosen; empty when they cannot be had. */
function entryHead(data: Uint8Array, method: number): Uint8Array {
    if (method === 0) {
        return data.subarray(0, FILE_HEAD_BYTES)
    }
    const stored = storedHead(data)
    if (stored !== undefined) {
        return stored
    }
    const head = new Uint8Array(FILE_HEAD_BYTES)
    let produced = 0
    const inflater = new Inflate()
    inflater.ondata = (chunk: Uint8Array) => {
        head.set(chunk.subarray(0, FILE_HEAD_BYTES - produced), Math.min(produced, FILE_HEAD_BYTES))
        produced = Math.min(FILE_HEAD_BYTES, produced + chunk.length)
    }
    try {
        const end = Math.min(data.length, HEAD_INPUT)
        for (let at = 0; at < end && produced < FILE_HEAD_BYTES; at += HEAD_SLICE) {
            inflater.push(data.subarray(at, at + HEAD_SLICE), at + HEAD_SLICE >= data.length)
        }
    } catch {
        // A damaged entry is told by the inflate that follows.
    }
    return head.subarray(0, produced)
}

const CRC_TABLE: Uint32Array = (() => {
    const table = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
        let c = n
        for (let bit = 0; bit < 8; bit++) {
            c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
        }
        table[n] = c >>> 0
    }
    return table
})()

/** The zip CRC-32 (IEEE) of `bytes`; fflate's public API does not expose its own. */
export function zipCrc32(bytes: Uint8Array): number {
    let crc = 0xffffffff
    for (let index = 0; index < bytes.length; index++) {
        crc = CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8)
    }
    return (crc ^ 0xffffffff) >>> 0
}

function describeName(entry: CentralEntry): string {
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(entry.nameBytes)
    } catch {
        return `(entry with a name that is not UTF-8, ${entry.nameBytes.length} bytes)`
    }
}

/**
 * Reads an archive into what an import would write. Nothing is written. A damaged or over-limit archive is refused whole;
 * a single bad entry is listed by name with its reason and the others stay accepted (MC-3410). `existingPaths` are the
 * workspace's current paths: an equal spelling is a collision to ask about once (MC-3411), a spelling that differs only by
 * case or normalization is refused. `fileLimit` is the most one file may hold, in bytes; a workspace import leaves it at the
 * workspace file cap, the skill library passes its own. `bounds` limits the archive as a whole. With `media` (workspace
 * imports only) a picture is kept coded as text and a PDF as `<path>.txt` with its text; only a PDF may hold more than
 * `fileLimit`, up to `PDF_SOURCE_LIMIT`.
 */
export function planZipImport(bytes: Uint8Array, existingPaths: readonly string[], fileLimit: number = WORKSPACE_LIMITS.fileBytes, bounds: ZipBounds = DEFAULT_ZIP_BOUNDS, media?: ZipMedia): ZipImportPlan {
    const budget = new UnpackBudget(bounds.unpackedBytes)
    const accepted: ZipAcceptedFile[] = []
    const refused: ZipRefusedEntry[] = []
    const existingByKey = new Map<string, string>()
    for (const path of existingPaths) {
        existingByKey.set(workspacePathKey(path), path)
    }
    const existing = new Set(existingPaths)
    const seen = new Map<string, string>()
    // Names held only by a PDF that was not kept: a text file may still take one, another PDF may not.
    const freed = new Set<string>()
    const collisions: string[] = []
    const unreadPdfs: ZipPdfEntry[] = []
    try {
        const entries = readCentralDirectory(bytes, bounds.entries)
        for (const [index, entry] of entries.entries()) {
            let name: string
            try {
                name = new TextDecoder('utf-8', { fatal: true }).decode(entry.nameBytes)
            } catch {
                refused.push({ name: describeName(entry), reason: 'bad-name', detail: 'The entry name is not valid UTF-8.' })
                continue
            }
            if (name.endsWith('/') && entry.declaredSize === 0) {
                continue
            }
            const refuse = (reason: ZipEntryRefusal, detail: string): void => {
                refused.push({ name, reason, detail })
            }
            if (name.startsWith('/')) {
                refuse('bad-name', 'An absolute path is not allowed.')
                continue
            }
            const normalized = normalizeWorkspacePath(name)
            if (normalized.ok === false) {
                refuse('bad-name', `The path is not allowed (${normalized.reason}).`)
                continue
            }
            if ((entry.flags & 1) !== 0 || entry.method === 99) {
                refuse('encrypted', 'The entry is encrypted.')
                continue
            }
            if (entry.method !== 0 && entry.method !== 8) {
                refuse('unsupported-method', `Compression method ${entry.method} is not supported.`)
                continue
            }
            if (isSymlink(entry)) {
                refuse('symlink', 'A symbolic link is not a text file.')
                continue
            }
            const data = locateData(bytes, entry)
            const head = media === undefined || data === undefined ? new Uint8Array(0) : entryHead(data, entry.method)
            const isPdf = media !== undefined && isPdfFile(head)
            const renamed = isPdf ? normalizeWorkspacePath(`${normalized.path}.txt`) : normalized
            if (renamed.ok === false) {
                refuse('bad-name', `The path is not allowed (${renamed.reason}).`)
                continue
            }
            const path = renamed.path
            const key = workspacePathKey(path)
            const earlier = seen.get(key)
            if (earlier !== undefined && (isPdf || !freed.has(key))) {
                refuse(earlier === path ? 'duplicate' : 'case-collision', `The path repeats "${earlier}".`)
                continue
            }
            seen.set(key, path)
            freed.delete(key)
            const present = existingByKey.get(key)
            if (present !== undefined && present !== path) {
                refuse('collides-with-existing', `The path differs from the existing "${present}" only by case or normalization.`)
                continue
            }
            const limit = isPdf ? PDF_SOURCE_LIMIT : fileLimit
            const tooLarge: ZipEntryRefusal = isPdf ? 'pdf-too-large' : media === undefined ? 'too-large' : tooLargeReason(head)
            if (entry.declaredSize > limit) {
                refuse(tooLarge, `The entry declares ${entry.declaredSize} bytes; a file holds at most ${limit}.`)
                continue
            }
            if (data === undefined) {
                refuse('damaged', 'The entry data lies outside the archive or its header does not match.')
                continue
            }
            let content: Uint8Array
            if (entry.method === 0) {
                budget.add(data.length)
                if (data.length > limit) {
                    refuse(tooLarge, `The entry holds ${data.length} bytes; a file holds at most ${limit}.`)
                    continue
                }
                content = data
            } else {
                try {
                    content = inflateBounded(data, budget, limit)
                } catch (error) {
                    if (error instanceof ArchiveRefusal) {
                        throw error
                    }
                    if (error instanceof EntryTooLarge) {
                        refuse(tooLarge, `The entry unpacks past ${limit} bytes.`)
                    } else {
                        refuse('damaged', 'The entry data cannot be inflated.')
                    }
                    continue
                }
            }
            // The stored checksum must match what the entry actually produced, so a flipped byte that still decodes as
            // text is refused instead of imported as altered content.
            if (zipCrc32(content) !== entry.crc) {
                refuse('damaged', 'The entry data does not match its checksum.')
                continue
            }
            let taken: ReturnType<typeof importContent>
            if (isPdf) {
                const read = media.pdfs.get(index)
                if (read === undefined) {
                    unreadPdfs.push({ index, content })
                    continue
                }
                taken = pdfContent(read, fileLimit)
                if (taken.ok === false) {
                    freed.add(key)
                }
            } else {
                taken = importContent(content, fileLimit, media !== undefined)
            }
            if (taken.ok === false) {
                refuse(taken.reason, taken.detail)
                continue
            }
            accepted.push({ path, text: taken.text, size: utf8ByteLength(taken.text) })
            if (existing.has(path)) {
                collisions.push(path)
            }
        }
    } catch (error) {
        if (error instanceof ArchiveRefusal) {
            return { ok: false, reason: error.reason, detail: error.message }
        }
        throw error
    }
    return { ok: true, accepted, refused, collisions, unpackedBytes: budget.used, unreadPdfs }
}

export type CollisionChoice = 'replace' | 'keep' | 'cancel'

export interface ZipImportApplied {
    ok: true
    written: string[]
    /** Existing files left alone because the user chose to keep them. */
    keptExisting: string[]
    refused: ZipRefusedEntry[]
}

export type ZipImportResult =
    | ZipImportApplied
    | { ok: false, reason: 'no-workspace', detail: string }
    | { ok: false, reason: 'archive', archive: ZipArchiveRefusal, detail: string }
    | { ok: false, reason: 'cancelled' }
    | { ok: false, reason: 'changed', detail: string }
    | { ok: false, reason: 'caps', error: WorkspaceChangeError, refused: ZipRefusedEntry[] }

/**
 * Imports `bytes` into a workspace. `askCollision` is called at most once, only when an accepted path already exists, and
 * answers for every such path (MC-3411); `cancel` writes nothing. The accepted files are committed as one change, so a cap
 * overrun refuses the whole import and leaves the workspace untouched (MC-3410).
 */
export async function importZipIntoWorkspace(
    workspaceId: string,
    bytes: Uint8Array,
    askCollision: (collisions: readonly string[]) => Promise<CollisionChoice>,
    env?: WorkspaceEnv,
    limits: WorkspaceLimits = WORKSPACE_LIMITS,
): Promise<ZipImportResult> {
    if (!hasWorkspace(workspaceId)) {
        return { ok: false, reason: 'no-workspace', detail: 'The workspace does not exist.' }
    }
    const bounds = workspaceZipBounds(limits)
    const pdfs = new Map<number, PdfImport>()
    // PDFs are read one after the other and remembered, so planning again never reads one twice.
    const planAll = async (): Promise<ZipImportPlan> => {
        for (;;) {
            const planned = planZipImport(bytes, listFiles(workspaceId).map(file => file.path), limits.fileBytes, bounds, { pdfs })
            if (planned.ok === false || planned.unreadPdfs.length === 0) {
                return planned
            }
            for (const entry of planned.unreadPdfs) {
                pdfs.set(entry.index, await readPdfImport(entry.content))
            }
        }
    }
    const plan = await planAll()
    if (plan.ok === false) {
        return { ok: false, reason: 'archive', archive: plan.reason, detail: plan.detail }
    }
    let choice: CollisionChoice = 'replace'
    let current = plan
    if (plan.collisions.length > 0) {
        choice = await askCollision(plan.collisions)
        if (choice === 'cancel') {
            return { ok: false, reason: 'cancelled' }
        }
        // The workspace can change while the question is open. Plan again against what it holds now, and refuse when a
        // path the user was never asked about has appeared: only the asked paths may be replaced or kept.
        if (!hasWorkspace(workspaceId)) {
            return { ok: false, reason: 'no-workspace', detail: 'The workspace does not exist.' }
        }
        const replanned = await planAll()
        if (replanned.ok === false) {
            return { ok: false, reason: 'archive', archive: replanned.reason, detail: replanned.detail }
        }
        const asked = new Set(plan.collisions)
        if (replanned.collisions.some(path => !asked.has(path))) {
            return { ok: false, reason: 'changed', detail: 'The workspace changed while the question was open. Nothing was imported.' }
        }
        current = replanned
    }
    // Reading PDFs waits, so the workspace can be gone by now.
    if (!hasWorkspace(workspaceId)) {
        return { ok: false, reason: 'no-workspace', detail: 'The workspace does not exist.' }
    }
    const colliding = new Set(current.collisions)
    const keptExisting = choice === 'keep' ? current.collisions : []
    const writes = current.accepted.filter(file => !(choice === 'keep' && colliding.has(file.path)))
    if (writes.length > 0) {
        const ops: WorkspaceOp[] = writes.map(file => ({ kind: 'write', path: file.path, text: file.text }))
        const result = commitWorkspaceChange(workspaceId, ops, env, limits)
        if (result.ok === false) {
            return { ok: false, reason: 'caps', error: result.error, refused: current.refused }
        }
    }
    return { ok: true, written: writes.map(file => file.path), keptExisting, refused: current.refused }
}

export type ZipExportResult =
    | { ok: true, bytes: Uint8Array, files: number, omitted: string[] }
    | { ok: false, reason: 'no-workspace' | 'damaged', paths: string[] }

/**
 * A zip of the workspace's files; a kept picture is written as the picture itself, so other programs open it and importing
 * the zip again gives the same text. A file whose text could not be read at boot would leave the archive silently
 * incomplete, so the export refuses naming those paths unless the caller passes `omitDamaged` after telling the user.
 */
export function exportWorkspaceZip(workspaceId: string, options: { omitDamaged?: boolean } = {}): ZipExportResult {
    if (!hasWorkspace(workspaceId)) {
        return { ok: false, reason: 'no-workspace', paths: [] }
    }
    const encoder = new TextEncoder()
    const entries: Record<string, Uint8Array> = {}
    const omitted: string[] = []
    for (const file of readWorkspaceFiles(workspaceId)) {
        if (file.text !== undefined) {
            entries[file.path] = pictureOf(file.text)?.bytes ?? encoder.encode(file.text)
        } else {
            omitted.push(file.path)
        }
    }
    if (omitted.length > 0 && options.omitDamaged !== true) {
        return { ok: false, reason: 'damaged', paths: omitted }
    }
    return { ok: true, bytes: zipSync(entries), files: Object.keys(entries).length, omitted }
}
