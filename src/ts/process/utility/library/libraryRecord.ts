import { SKILL_DESCRIPTION_MAX, SKILL_NAME_MAX, SKILL_NAME_PATTERN, SKILL_VERSION_MAX } from '../../../skills/frontmatter'

/**
 * The stored record of one library skill and its pure reader. The list lives under a config-root field a later stage adds;
 * this file has no Database field, no writer and no asset code. A record this build cannot read is kept as it is by every
 * writer and is shown as needing a newer version.
 */

export const LIBRARY_SOURCE_NAME_MAX = 200

const HASH_PATTERN = /^[0-9a-f]{64}$/
const ASSET_PATTERN = /^assets\/sk-[0-9a-f]{64}\.risuskill$/
const CONTROL_CHARACTER = /[\u0000-\u001f]/

export interface LibraryRecord {
    v: 1
    id: string
    kind: 'skill'
    name: string
    description: string
    version?: string
    /** Content hash of the entry's file set. */
    hash: string
    bytes: number
    files: number
    importedAt: number
    source: { type: 'zip' | 'folder', name: string }
    asset: string
}

export type LibraryReadFailure = 'notAnObject' | 'unknownVersion' | 'unknownKind' | 'badField'
export type LibraryReadResult = { ok: true, record: LibraryRecord } | { ok: false, reason: LibraryReadFailure, field?: string }

function isRecordObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCount(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function bad(field: string): LibraryReadResult {
    return { ok: false, reason: 'badField', field }
}

/** Reads one stored entry. Never throws; unknown extra keys are allowed and do not make a record unreadable. */
export function readLibraryRecord(raw: unknown): LibraryReadResult {
    try {
        if (!isRecordObject(raw)) {
            return { ok: false, reason: 'notAnObject' }
        }
        if (raw.v !== 1) {
            return { ok: false, reason: 'unknownVersion' }
        }
        if (raw.kind !== 'skill') {
            return { ok: false, reason: 'unknownKind' }
        }
        const { id, name, description, version, hash, bytes, files, importedAt, source, asset } = raw
        if (typeof id !== 'string' || id === '') {
            return bad('id')
        }
        if (typeof name !== 'string' || name.length > SKILL_NAME_MAX || !SKILL_NAME_PATTERN.test(name)) {
            return bad('name')
        }
        if (typeof description !== 'string' || description.length > SKILL_DESCRIPTION_MAX || CONTROL_CHARACTER.test(description)) {
            return bad('description')
        }
        if (version !== undefined && (typeof version !== 'string' || version.length > SKILL_VERSION_MAX)) {
            return bad('version')
        }
        if (typeof hash !== 'string' || !HASH_PATTERN.test(hash)) {
            return bad('hash')
        }
        if (!isCount(bytes)) {
            return bad('bytes')
        }
        if (!isCount(files)) {
            return bad('files')
        }
        if (typeof importedAt !== 'number' || !Number.isFinite(importedAt)) {
            return bad('importedAt')
        }
        if (!isRecordObject(source)) {
            return bad('source')
        }
        const sourceType = source.type
        const sourceName = source.name
        if ((sourceType !== 'zip' && sourceType !== 'folder') || typeof sourceName !== 'string' || sourceName.length > LIBRARY_SOURCE_NAME_MAX) {
            return bad('source')
        }
        if (typeof asset !== 'string' || !ASSET_PATTERN.test(asset)) {
            return bad('asset')
        }
        const record: LibraryRecord = {
            v: 1, id, kind: 'skill', name, description, hash, bytes, files, importedAt,
            source: { type: sourceType, name: sourceName }, asset,
        }
        if (typeof version === 'string') {
            record.version = version
        }
        return { ok: true, record }
    } catch {
        return { ok: false, reason: 'notAnObject' }
    }
}

export interface LibraryListEntry {
    index: number
    raw: unknown
    read: LibraryReadResult
}

export type LibraryListResult = { ok: true, entries: LibraryListEntry[] } | { ok: false }

/** Reads a stored list. Absent is an empty library; any other non-array is unreadable and left alone by writers. */
export function readLibraryList(raw: unknown): LibraryListResult {
    if (raw === undefined) {
        return { ok: true, entries: [] }
    }
    if (!Array.isArray(raw)) {
        return { ok: false }
    }
    return { ok: true, entries: raw.map((entry: unknown, index) => ({ index, raw: entry, read: readLibraryRecord(entry) })) }
}
