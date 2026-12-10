// ZIP export and import of an asset list (MC-9962, MC-9969.3, MC-9969.16). Pure planning plus a tolerant archive reader:
// a damaged entry or a truncated archive never stops the others, and every entry that is not imported is listed with a
// reason. The archive is untrusted input: names are checked before any file is stored, a declared size is a bound, never
// a promise, and every body is checked against its length and CRC before it is handed on.

import { inflateSync, Zip, ZipPassThrough } from 'fflate'
import { CRC32_INIT, crc32Final, crc32Update } from '../../drive/rtb/crc32Running'
import { assetPoolKey, folderNameKey } from './folderCodec'

/** Archive bytes above which an import or export asks first (READING R3). */
export const ZIP_CONFIRM_BYTES = 500 * 1024 * 1024

// ---------------------------------------------------------------- reading

export interface ZipFileEntry {
    name: string
    method: number
    flags: number
    crc: number
    compressedSize: number
    uncompressedSize: number
    /** Offset of the local header. */
    offset: number
    /** Set by the reader when the entry cannot be read, so the plan lists it instead of storing it. */
    unreadable: 'truncated' | 'unsized' | null
}

export interface ZipDirectory {
    entries: ZipFileEntry[]
    /** True when the central directory was missing or damaged and the entries were found by walking the local headers. */
    recovered: boolean
    /** True when the archive ended inside an entry or the directory stopped parsing early. */
    truncated: boolean
}

export type ZipEntryFailure = 'corrupt' | 'truncated' | 'encrypted' | 'unsupported' | 'too-large'

export class ZipEntryError extends Error {
    readonly reason: ZipEntryFailure
    constructor(reason: ZipEntryFailure, detail: string) {
        super(detail)
        this.reason = reason
    }
}

const SIG_LOCAL = 0x04034B50
const SIG_CENTRAL = 0x02014B50
const SIG_END = 0x06054B50
const LOCAL_FIXED = 30
const CENTRAL_FIXED = 46
const END_FIXED = 22
const MAX_COMMENT = 0xFFFF
const SENTINEL_32 = 0xFFFFFFFF
const FLAG_ENCRYPTED = 0x0001
const FLAG_DESCRIPTOR = 0x0008
/** Entries one archive may list; the directory is read in full, so this bounds that work. */
export const ZIP_ENTRY_LIMIT = 20000

const decoder = new TextDecoder('utf-8')

async function readRange(blob: Blob, start: number, end: number): Promise<Uint8Array> {
    return new Uint8Array(await blob.slice(start, end).arrayBuffer())
}

function decodeName(bytes: Uint8Array): string {
    return decoder.decode(bytes)
}

async function readCentral(blob: Blob): Promise<ZipDirectory | null> {
    const size = blob.size
    if (size < END_FIXED) {
        return null
    }
    const tailStart = Math.max(0, size - (END_FIXED + MAX_COMMENT))
    const tail = await readRange(blob, tailStart, size)
    const tailView = new DataView(tail.buffer, tail.byteOffset, tail.byteLength)
    let end = -1
    for (let at = tail.length - END_FIXED; at >= 0; at--) {
        if (tailView.getUint32(at, true) === SIG_END) {
            end = at
            break
        }
    }
    if (end < 0) {
        return null
    }
    const count = tailView.getUint16(end + 10, true)
    const directorySize = tailView.getUint32(end + 12, true)
    const directoryOffset = tailView.getUint32(end + 16, true)
    // A ZIP64 archive carries sentinels here; the local-header walk below recovers what it can.
    if (directorySize === SENTINEL_32 || directoryOffset === SENTINEL_32 || count === 0xFFFF) {
        return null
    }
    if (directoryOffset + directorySize > size || count > ZIP_ENTRY_LIMIT) {
        return null
    }
    const bytes = await readRange(blob, directoryOffset, directoryOffset + directorySize)
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const entries: ZipFileEntry[] = []
    let at = 0
    let truncated = false
    for (let i = 0; i < count; i++) {
        if (at + CENTRAL_FIXED > bytes.length || view.getUint32(at, true) !== SIG_CENTRAL) {
            truncated = true
            break
        }
        const nameLength = view.getUint16(at + 28, true)
        const extraLength = view.getUint16(at + 30, true)
        const commentLength = view.getUint16(at + 32, true)
        const next = at + CENTRAL_FIXED + nameLength + extraLength + commentLength
        if (next > bytes.length) {
            truncated = true
            break
        }
        const compressedSize = view.getUint32(at + 20, true)
        const uncompressedSize = view.getUint32(at + 24, true)
        const offset = view.getUint32(at + 42, true)
        entries.push({
            name: decodeName(bytes.subarray(at + CENTRAL_FIXED, at + CENTRAL_FIXED + nameLength)),
            method: view.getUint16(at + 10, true),
            flags: view.getUint16(at + 8, true),
            crc: view.getUint32(at + 16, true),
            compressedSize,
            uncompressedSize,
            offset,
            // A ZIP64 sentinel in a size or the offset: the entry is not readable by this reader.
            unreadable: compressedSize === SENTINEL_32 || uncompressedSize === SENTINEL_32 || offset === SENTINEL_32 ? 'unsized' : null,
        })
        at = next
    }
    return { entries, recovered: false, truncated }
}

// Without a usable directory (a cut-off download is the usual cause) the entries are found one local header after the
// other. An entry whose size is only in a trailing data descriptor cannot be skipped, so the walk stops there and names it.
async function walkLocalHeaders(blob: Blob): Promise<ZipDirectory> {
    const entries: ZipFileEntry[] = []
    let offset = 0
    let truncated = false
    while (offset < blob.size && entries.length < ZIP_ENTRY_LIMIT) {
        if (offset + LOCAL_FIXED > blob.size) {
            truncated = true
            break
        }
        const head = await readRange(blob, offset, offset + LOCAL_FIXED)
        const view = new DataView(head.buffer, head.byteOffset, head.byteLength)
        if (view.getUint32(0, true) !== SIG_LOCAL) {
            // The next signature is a central record or the end record: the entries are complete.
            break
        }
        const flags = view.getUint16(6, true)
        const nameLength = view.getUint16(26, true)
        const extraLength = view.getUint16(28, true)
        const compressedSize = view.getUint32(18, true)
        const nameEnd = offset + LOCAL_FIXED + nameLength
        if (nameEnd > blob.size) {
            truncated = true
            break
        }
        const name = decodeName(await readRange(blob, offset + LOCAL_FIXED, nameEnd))
        const base = { name, method: view.getUint16(8, true), flags, crc: view.getUint32(14, true), compressedSize, uncompressedSize: view.getUint32(22, true), offset }
        if ((flags & FLAG_DESCRIPTOR) !== 0 && compressedSize === 0) {
            entries.push({ ...base, unreadable: 'unsized' })
            truncated = true
            break
        }
        const end = nameEnd + extraLength + compressedSize
        if (end > blob.size) {
            entries.push({ ...base, unreadable: 'truncated' })
            truncated = true
            break
        }
        entries.push({ ...base, unreadable: null })
        offset = end
    }
    return { entries, recovered: true, truncated }
}

/** Lists the entries of an archive. Null when the bytes are not a ZIP archive at all (no entry could be found). */
export async function readZipDirectory(blob: Blob): Promise<ZipDirectory | null> {
    let directory: ZipDirectory | null = null
    try {
        directory = await readCentral(blob)
    } catch {
        directory = null
    }
    if (directory === null || directory.entries.length === 0) {
        directory = await walkLocalHeaders(blob)
    }
    return directory.entries.length === 0 ? null : directory
}

/**
 * The bytes of one entry, checked: length, then CRC. `limit` is the most one file may hold. A refusal throws a
 * `ZipEntryError` that names the cause; the caller lists the entry and goes on.
 */
export async function readZipEntry(blob: Blob, entry: ZipFileEntry, limit: number): Promise<Uint8Array> {
    if (entry.unreadable !== null) {
        throw new ZipEntryError(entry.unreadable === 'truncated' ? 'truncated' : 'unsupported', 'The entry is cut off or its size is not stored in the archive.')
    }
    if ((entry.flags & FLAG_ENCRYPTED) !== 0) {
        throw new ZipEntryError('encrypted', 'The entry is encrypted.')
    }
    if (entry.method !== 0 && entry.method !== 8) {
        throw new ZipEntryError('unsupported', `Compression method ${entry.method} is not supported.`)
    }
    if (entry.uncompressedSize > limit) {
        throw new ZipEntryError('too-large', 'The entry is larger than one file may be.')
    }
    if (entry.offset + LOCAL_FIXED > blob.size) {
        throw new ZipEntryError('truncated', 'The archive ends before the entry.')
    }
    const head = await readRange(blob, entry.offset, entry.offset + LOCAL_FIXED)
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength)
    if (view.getUint32(0, true) !== SIG_LOCAL) {
        throw new ZipEntryError('corrupt', 'The entry header is damaged.')
    }
    const start = entry.offset + LOCAL_FIXED + view.getUint16(26, true) + view.getUint16(28, true)
    if (start + entry.compressedSize > blob.size) {
        throw new ZipEntryError('truncated', 'The archive ends inside the entry.')
    }
    const packed = await readRange(blob, start, start + entry.compressedSize)
    let body: Uint8Array
    if (entry.method === 0) {
        body = packed
    } else {
        try {
            // The output buffer is the declared size: a body that inflates to more is cut at it and fails the length or CRC check.
            body = inflateSync(packed, { out: new Uint8Array(entry.uncompressedSize) })
        } catch {
            throw new ZipEntryError('corrupt', 'The entry data is damaged.')
        }
    }
    if (body.length !== entry.uncompressedSize || crc32Final(crc32Update(CRC32_INIT, body)) !== entry.crc) {
        throw new ZipEntryError('corrupt', 'The entry data does not match its checksum.')
    }
    return body
}

// ---------------------------------------------------------------- planning an import

export type SkipReason = 'unsafe-path' | 'type' | 'exists' | 'replaced-later' | ZipEntryFailure

export interface SkippedEntry {
    name: string
    reason: SkipReason
}

export interface PlannedFile {
    entry: ZipFileEntry
    /** The asset name: the file name of the entry, with its extension, as Add names a picked file. */
    name: string
    /** The Studio folder: the directories joined as "Parent / Child", or null for the top level. */
    folder: string | null
}

export type ZipPathVerdict = { ok: true, name: string, folder: string | null } | { ok: false, reason: 'unsafe-path' | 'directory' }

/** The asset name and folder of an entry path, or the reason it is refused. An absolute path or a `..` segment is refused. */
export function classifyZipPath(raw: string): ZipPathVerdict {
    if (raw.includes('\0') || /^[\\/]/.test(raw) || /^[A-Za-z]:/.test(raw)) {
        return { ok: false, reason: 'unsafe-path' }
    }
    const parts = raw.split(/[\\/]/)
    if (parts.some((part) => part === '..')) {
        return { ok: false, reason: 'unsafe-path' }
    }
    if (/[\\/]$/.test(raw)) {
        return { ok: false, reason: 'directory' }
    }
    const kept = parts.map((part) => part.trim()).filter((part) => part !== '' && part !== '.')
    const name = kept[kept.length - 1]
    if (name === undefined) {
        return { ok: false, reason: 'directory' }
    }
    const folder = kept.slice(0, -1).join(' / ')
    // "No folder" is the engine's word for the top level and cannot name a folder.
    return { ok: true, name, folder: folder === '' || folderNameKey(folder) === 'no folder' ? null : folder }
}

export interface ImportPlan {
    files: PlannedFile[]
    skipped: SkippedEntry[]
}

function extensionOf(name: string): string {
    const dot = name.lastIndexOf('.')
    return dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
}

/** What an archive would add: the files of an allowed type with a safe path, and the entries that are left out. */
export function planZipImport(entries: readonly ZipFileEntry[], allowedExtensions: readonly string[]): ImportPlan {
    const files: PlannedFile[] = []
    const skipped: SkippedEntry[] = []
    for (const entry of entries) {
        const verdict = classifyZipPath(entry.name)
        if (verdict.ok === false) {
            if (verdict.reason === 'unsafe-path') {
                skipped.push({ name: entry.name, reason: 'unsafe-path' })
            }
            continue
        }
        // A macOS resource fork is not an asset even when its name ends like one.
        if (entry.name.split(/[\\/]/)[0] === '__MACOSX' || !allowedExtensions.includes(extensionOf(verdict.name))) {
            skipped.push({ name: entry.name, reason: 'type' })
            continue
        }
        files.push({ entry, name: verdict.name, folder: verdict.folder })
    }
    return { files, skipped }
}

export type ClashChoice = 'skip' | 'rename' | 'replace'

export interface ExistingRow {
    index: number
    name: string
}

/** The names of the files that fold alike, under the engine's fold, to an existing row or to an earlier file of the archive. */
export function clashingNames(files: readonly PlannedFile[], existing: readonly ExistingRow[]): string[] {
    const taken = new Set(existing.map((row) => assetPoolKey(row.name)))
    const names: string[] = []
    for (const file of files) {
        const key = assetPoolKey(file.name)
        if (taken.has(key)) {
            names.push(file.name)
        }
        taken.add(key)
    }
    return names
}

export interface ReplacedFile {
    existingIndex: number
    file: PlannedFile
}

export interface ClashResolution {
    inserts: PlannedFile[]
    replaces: ReplacedFile[]
    skipped: SkippedEntry[]
}

function uniqueName(name: string, taken: ReadonlySet<string>): string {
    const dot = name.lastIndexOf('.')
    const stem = dot > 0 ? name.slice(0, dot) : name
    const ext = dot > 0 ? name.slice(dot) : ''
    for (let n = 2; ; n++) {
        const candidate = `${stem} (${n})${ext}`
        if (!taken.has(assetPoolKey(candidate))) {
            return candidate
        }
    }
}

/**
 * Applies one choice to every clash. Skip drops the later file and keeps what is there; rename gives the file a free name;
 * replace swaps the file of the existing row, or lets a later archive entry take the place of an earlier one. Nothing is
 * dropped without being listed.
 */
export function resolveClashes(files: readonly PlannedFile[], existing: readonly ExistingRow[], choice: ClashChoice): ClashResolution {
    const taken = new Set(existing.map((row) => assetPoolKey(row.name)))
    const existingByKey = new Map<string, number>()
    for (const row of existing) {
        if (!existingByKey.has(assetPoolKey(row.name))) {
            existingByKey.set(assetPoolKey(row.name), row.index)
        }
    }
    const inserts: PlannedFile[] = []
    const replaces: ReplacedFile[] = []
    const skipped: SkippedEntry[] = []
    const insertAt = new Map<string, number>()
    const replaceAt = new Map<string, number>()
    for (const file of files) {
        const key = assetPoolKey(file.name)
        if (!taken.has(key)) {
            taken.add(key)
            insertAt.set(key, inserts.length)
            inserts.push(file)
            continue
        }
        if (choice === 'skip') {
            skipped.push({ name: file.entry.name, reason: 'exists' })
        } else if (choice === 'rename') {
            const name = uniqueName(file.name, taken)
            taken.add(assetPoolKey(name))
            insertAt.set(assetPoolKey(name), inserts.length)
            inserts.push({ ...file, name })
        } else if (insertAt.has(key)) {
            const at = insertAt.get(key) as number
            skipped.push({ name: inserts[at].entry.name, reason: 'replaced-later' })
            inserts[at] = file
        } else if (replaceAt.has(key)) {
            const at = replaceAt.get(key) as number
            skipped.push({ name: replaces[at].file.entry.name, reason: 'replaced-later' })
            replaces[at] = { existingIndex: replaces[at].existingIndex, file }
        } else {
            replaceAt.set(key, replaces.length)
            replaces.push({ existingIndex: existingByKey.get(key) as number, file })
        }
    }
    return { inserts, replaces, skipped }
}

// ---------------------------------------------------------------- export

export interface ExportRow {
    name: string
    ext: string
    folder: string | null
}

export interface ExportPath {
    row: ExportRow
    path: string
}

function safeSegment(text: string): string {
    const cleaned = text.replace(/[\\/\0]/g, '_').trim()
    return cleaned === '' || cleaned === '.' || cleaned === '..' ? '_' : cleaned
}

/**
 * The archive path of each row: one directory per Studio folder (a folder named "Parent / Child" becomes nested
 * directories), the asset name as the file name with its extension appended when it lacks it. Two rows that would share a path
 * under the engine's fold keep the first name and number the later ones.
 */
export function exportPaths(rows: readonly ExportRow[]): ExportPath[] {
    const used = new Set<string>()
    return rows.map((row) => {
        const dir = row.folder === null ? '' : row.folder.split(/\s+\/\s+/).map(safeSegment).join('/') + '/'
        let file = safeSegment(row.name)
        if (row.ext !== '' && !file.toLowerCase().endsWith(`.${row.ext.toLowerCase()}`)) {
            file = `${file}.${row.ext}`
        }
        let path = dir + file
        for (let n = 2; used.has(assetPoolKey(path)); n++) {
            const dot = file.lastIndexOf('.')
            path = `${dir}${dot > 0 ? file.slice(0, dot) : file} (${n})${dot > 0 ? file.slice(dot) : ''}`
        }
        used.add(assetPoolKey(path))
        return { row, path }
    })
}

/** An archive of `files` (name and bytes), stored without compression: the assets are media that already compress. */
export function zipFiles(files: readonly { path: string, bytes: Uint8Array }[]): Uint8Array {
    const chunks: Uint8Array[] = []
    let failure: Error | null = null
    const zip = new Zip((error, chunk) => {
        if (error) {
            failure = error
            return
        }
        chunks.push(chunk)
    })
    for (const file of files) {
        const entry = new ZipPassThrough(file.path)
        zip.add(entry)
        entry.push(file.bytes, true)
    }
    zip.end()
    if (failure !== null) {
        throw failure
    }
    const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0))
    let at = 0
    for (const chunk of chunks) {
        out.set(chunk, at)
        at += chunk.length
    }
    return out
}
