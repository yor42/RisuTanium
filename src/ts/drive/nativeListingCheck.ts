/**
 * The release build's check of the native listing against the page's own file. The Rust listing replaces the page's header walk,
 * so the page re-reads, from the file it holds, the headers it consumes by name and a random sample of the rest, and compares each
 * with its listed row. Everything here only reads.
 *
 * - A target is read as the exact slice of its header, `[offset, offset + 8 + nameLength)`; a short read, a throw or any
 *   difference in the parsed lengths or the decoded name is a disagreement.
 * - Names are compared as strings: the page's decoded name against the listed routing name.
 */
import {
    BACKUP_ENCRYPTION_MARKER_NAME,
    BACKUP_INDEX_SHORT_NAME_BYTES,
    createBlobWindowReader,
    parseBackupEntryHeader,
    type BackupIndexEntry,
    type BinFile,
} from './backupContainer'
import { parseInlayEntryName } from './inlayBackupCodec'

/** The random entries re-read beyond the entries the page consumes by name. */
export const NATIVE_HEADER_SAMPLES = 16

/** The window the header reads share, so clustered short entries cost one read. */
const HEADER_WINDOW_BYTES = 256 * 1024

/** One listed row in the page's terms: its index figures and its decoded routing name. */
export interface ListedHeader extends BackupIndexEntry {
    name: string
}

export interface HeaderCheckOptions {
    /** A uniform draw in [0, 1) for the random part of the sample. */
    random: () => number
    cancelRequested?: () => boolean
}

export type HeaderCheckResult =
    | { kind: 'agreed', headers: number, reads: number }
    | { kind: 'differs', note: string }
    | { kind: 'canceled' }

/** A uniform draw in [0, 1) from the platform's secure random source. */
export function nativeSampleRandom(): number {
    return crypto.getRandomValues(new Uint32Array(1))[0] / 0x100000000
}

/**
 * The ordinals the check re-reads, ascending: the first and the last entry, every entry with a short name (the database, every
 * cold-storage unit and every name long enough to be the marker), every inlay part, and `NATIVE_HEADER_SAMPLES` of the rest
 * chosen by a partial Fisher-Yates over the remaining ordinals (all of them when fewer remain).
 */
export function headerCheckOrdinals(rows: readonly ListedHeader[], random: () => number): number[] {
    const chosen = new Set<number>()
    if (rows.length === 0) {
        return []
    }
    chosen.add(0)
    chosen.add(rows.length - 1)
    for (let ordinal = 0; ordinal < rows.length; ordinal++) {
        if (rows[ordinal].nameLength <= BACKUP_INDEX_SHORT_NAME_BYTES || parseInlayEntryName(rows[ordinal].name) !== null) {
            chosen.add(ordinal)
        }
    }
    const rest: number[] = []
    for (let ordinal = 0; ordinal < rows.length; ordinal++) {
        if (!chosen.has(ordinal)) {
            rest.push(ordinal)
        }
    }
    const take = Math.min(NATIVE_HEADER_SAMPLES, rest.length)
    for (let index = 0; index < take; index++) {
        const pick = Math.min(rest.length - 1, index + Math.floor(random() * (rest.length - index)))
        const swap = rest[index]
        rest[index] = rest[pick]
        rest[pick] = swap
        chosen.add(rest[index])
    }
    return Array.from(chosen).sort((a, b) => a - b)
}

/** Re-reads the targeted headers of `rows` from `file` in offset order and compares them with the listing. */
export async function checkListedHeaders(file: BinFile, rows: readonly ListedHeader[], options: HeaderCheckOptions): Promise<HeaderCheckResult> {
    const ordinals = headerCheckOrdinals(rows, options.random)
    let reads = 0
    const counting: BinFile = {
        size: file.size,
        slice: (start, end) => {
            reads += 1
            return file.slice(start, end)
        },
    }
    const reader = createBlobWindowReader(counting, HEADER_WINDOW_BYTES)
    for (const ordinal of ordinals) {
        if (options.cancelRequested?.() === true) {
            return { kind: 'canceled' }
        }
        const row = rows[ordinal]
        const differs = (field: string): HeaderCheckResult => ({ kind: 'differs', note: `header differs at ordinal ${ordinal} (${field})` })
        let bytes: Uint8Array
        try {
            bytes = await reader.view(row.headerOffset, row.headerLength)
        } catch {
            return differs('read')
        }
        if (bytes.length !== row.headerLength) {
            return differs('read')
        }
        const parsed = parseBackupEntryHeader(bytes)
        if (parsed.status !== 'ok') {
            return differs('header')
        }
        const header = parsed.header
        if (header.nameLength !== row.nameLength) {
            return differs('nameLength')
        }
        if (header.dataLength !== row.dataLength) {
            return differs('dataLength')
        }
        if (header.headerLength !== row.headerLength) {
            return differs('headerLength')
        }
        if (header.name === BACKUP_ENCRYPTION_MARKER_NAME) {
            return differs('marker')
        }
        if (header.name !== row.name) {
            return differs('name')
        }
    }
    return { kind: 'agreed', headers: ordinals.length, reads }
}
