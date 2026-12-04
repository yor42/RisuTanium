import { unzipSync } from 'fflate'
import { Sha256, sha256Hex } from '../../../assetHash'
import { getAppStore } from '../../../storage/store/appStore'
import { planZipImport, ZIP_UNPACKED_LIMIT } from '../workspace/workspaceZip'
import type { LibraryRecord } from './libraryRecord'

/**
 * Reads one library entry back from its zip asset. Reads never use the user's storage limits (a lowered limit keeps every
 * entry readable): the fixed unpacked ceiling of the zip reader is the only bound. Every read checks the zip's SHA-256
 * against the stem of the record's asset key first, so a damaged or swapped file never answers as content.
 */

export interface LibraryFile {
    path: string
    text: string
}

export type LibraryReadFailureReason = 'missing' | 'damaged' | 'readFailed'

export type LibraryEntryRead =
    | { ok: true, files: LibraryFile[] }
    | { ok: false, reason: LibraryReadFailureReason, error?: unknown }

export type LibraryFileRead =
    | { ok: true, text: string, truncated: boolean }
    | { ok: false, reason: LibraryReadFailureReason | 'no-such-file', error?: unknown }

/** The default most characters of one file `readLibraryFile` returns. */
export const LIBRARY_FILE_READ_CAP = 256 * 1024

/**
 * The content hash of an entry's file set: SHA-256 hex of the UTF-8 of, for each file sorted by path in UTF-16 code-unit
 * order, `path`, a NUL, the text exactly as stored and a NUL.
 */
export function libraryContentHash(files: readonly LibraryFile[]): string {
    const encoder = new TextEncoder()
    const sorted = files.slice().sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    const hasher = new Sha256()
    for (const file of sorted) {
        hasher.update(encoder.encode(`${file.path}\0${file.text}\0`))
    }
    return hasher.digestHex()
}

const STEM = /^assets\/sk-([0-9a-f]{64})\.risuskill$/

/** The sha256 stem a record's asset key names, or null when the key has another form. */
export function libraryAssetStem(asset: string): string | null {
    const match = STEM.exec(asset)
    return match === null ? null : match[1]
}

/** The last zip that passed its stem check, so one run that reads several files of an entry hashes and loads it once. */
let memo: { asset: string, bytes: Uint8Array } | null = null

/** Drops the remembered zip. A run calls this when it ends; nothing else keeps a copy. */
export function clearLibraryReadMemo(): void {
    memo = null
}

type ZipLoad = { ok: true, bytes: Uint8Array } | { ok: false, reason: LibraryReadFailureReason, error?: unknown }

async function loadVerifiedZip(record: LibraryRecord): Promise<ZipLoad> {
    if (memo !== null && memo.asset === record.asset) {
        return { ok: true, bytes: memo.bytes }
    }
    const stem = libraryAssetStem(record.asset)
    if (stem === null) {
        return { ok: false, reason: 'damaged' }
    }
    let bytes: Uint8Array | null
    try {
        bytes = (await (await getAppStore()).read(record.asset)).bytes
    } catch (error) {
        return { ok: false, reason: 'readFailed', error }
    }
    if (bytes === null) {
        return { ok: false, reason: 'missing' }
    }
    if (await sha256Hex(bytes) !== stem) {
        return { ok: false, reason: 'damaged' }
    }
    memo = { asset: record.asset, bytes }
    return { ok: true, bytes }
}

/**
 * Reads every file of an entry (the Copy path): the zip is checked against its stem, unpacked with the fixed ceiling, and
 * the content hash of what came out must equal the record's. A refused member or a hash mismatch is `damaged`.
 */
export async function readLibraryEntry(record: LibraryRecord): Promise<LibraryEntryRead> {
    const zip = await loadVerifiedZip(record)
    if (zip.ok === false) {
        return zip
    }
    const files = unpackLibraryZip(zip.bytes, record.hash)
    return files === null ? { ok: false, reason: 'damaged' } : { ok: true, files }
}

/**
 * Unpacks a library zip the way every read does (fixed unpacked ceiling, no refused member) and returns its files only when
 * their content hash is `hash`; otherwise null. The import runs the same function on the zip it built, before it writes.
 */
export function unpackLibraryZip(zip: Uint8Array, hash: string): LibraryFile[] | null {
    let plan: ReturnType<typeof planZipImport>
    try {
        plan = planZipImport(zip, [], ZIP_UNPACKED_LIMIT)
    } catch {
        return null
    }
    if (plan.ok === false || plan.refused.length > 0) {
        return null
    }
    const files = plan.accepted.map((file): LibraryFile => ({ path: file.path, text: file.text }))
    return libraryContentHash(files) === hash ? files : null
}

/**
 * Reads one file of an entry for `read_skill`. Only the requested member is inflated; the rest of the zip is never
 * unpacked. The text must be strict UTF-8 and is cut at `maxChars` (`truncated` says so).
 */
export async function readLibraryFile(record: LibraryRecord, path: string, maxChars: number = LIBRARY_FILE_READ_CAP): Promise<LibraryFileRead> {
    const zip = await loadVerifiedZip(record)
    if (zip.ok === false) {
        return zip
    }
    let found: Uint8Array | undefined
    try {
        const members = unzipSync(zip.bytes, { filter: file => file.name === path && file.originalSize <= ZIP_UNPACKED_LIMIT })
        // fflate returns a plain object: an inherited name such as `constructor` is not a member.
        found = Object.hasOwn(members, path) ? members[path] : undefined
    } catch {
        return { ok: false, reason: 'damaged' }
    }
    if (found === undefined) {
        return { ok: false, reason: 'no-such-file' }
    }
    let text: string
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(found)
    } catch {
        return { ok: false, reason: 'damaged' }
    }
    if (text.length <= maxChars) {
        return { ok: true, text, truncated: false }
    }
    let end = maxChars
    // Never end on the first half of a surrogate pair.
    if (end > 0 && text.charCodeAt(end - 1) >= 0xd800 && text.charCodeAt(end - 1) <= 0xdbff) {
        end -= 1
    }
    return { ok: true, text: text.slice(0, end), truncated: true }
}
