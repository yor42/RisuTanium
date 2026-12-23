import type { FolderAddress, FolderFailure, FolderFlushed, FolderListEntry, FolderReadFile, FolderResult, FolderUnknown, FolderWalkEntry } from './folderBackend'

/**
 * The wire shapes of the folder commands, shared by the Tauri backend and the Node backend: the code strings, the reply
 * parsers and the write arguments. This module imports only types from `folderBackend`, so there is no runtime edge back.
 */

/** Exactly the code strings the folder backends answer with: the native side's, and the Node server's own. */
export type FolderCode =
    | 'not-consented'
    | 'root-missing'
    | 'app-data'
    | 'drive-root'
    | 'profile-root'
    | 'floor-dir'
    | 'unusable'
    | 'invalid'
    | 'link'
    | 'not-exact'
    | 'not-found'
    | 'floor'
    | 'changed'
    | 'in-use'
    | 'read-only'
    | 'unsupported-fs'
    | 'unverifiable'
    | 'too-large'
    | 'io'
    | 'folder-unsupported'
    | 'bad-handle'
    | 'grant-expired'
    | 'no-right'
    | 'once-used'
    | 'identity-changed'
    | 'claim-gone'
    | 'overlap'
    | 'not-saved'
    | 'run-limit'
    | 'other-share'
    | 'this-pc'
    | 'wsl-folder'
    | 'profile-share'
    | 'root-revoked'
    | 'provider-unsupported'
    | 'store-write-failed'
    | 'sync-folder'
    | 'workspace-full'

/** Every code the native side answers with, in the native order (pinned to the Rust arms by a test). */
export const NATIVE_FOLDER_CODES = [
    'not-consented', 'root-missing', 'app-data', 'drive-root', 'profile-root', 'floor-dir', 'unusable', 'invalid',
    'link', 'not-exact', 'not-found', 'floor', 'changed', 'in-use', 'read-only', 'unsupported-fs', 'unverifiable',
    'too-large', 'io', 'folder-unsupported', 'bad-handle', 'grant-expired', 'no-right', 'once-used',
    'identity-changed', 'claim-gone', 'overlap', 'not-saved', 'run-limit',
    'other-share', 'this-pc', 'wsl-folder', 'profile-share',
    'root-revoked', 'provider-unsupported', 'store-write-failed', 'sync-folder',
] as const satisfies readonly FolderCode[]

/** The codes only the Node server answers with. */
export const NODE_FOLDER_CODES = ['workspace-full'] as const satisfies readonly FolderCode[]

/** Every code, native then Node; the type below fails the check when a union member is missing. */
export const FOLDER_CODES = [...NATIVE_FOLDER_CODES, ...NODE_FOLDER_CODES] as const satisfies readonly FolderCode[]

const allListed: [Exclude<FolderCode, typeof FOLDER_CODES[number]>] extends [never] ? true : never = true
void allListed

export const IO: FolderFailure = { ok: false, code: 'io' }

export const UNKNOWN: FolderUnknown = { ok: false, unknown: true }

export function isCode(value: unknown): value is FolderCode {
    return typeof value === 'string' && (FOLDER_CODES as readonly string[]).includes(value)
}

/** The result a rejected native call gives: its code when it is a native code, else `io`. The one mapping every folder wire shares. */
export function failure(error: unknown): FolderFailure {
    return isCode(error) ? { ok: false, code: error } : IO
}

type Fields = Record<string, unknown>

/** The wire keys of an address, built from named fields only; null when the address does not name exactly one folder. */
export function addressArgs(at: string | FolderAddress): { root: string } | { handle: string } | null {
    if (typeof at === 'string') {
        return { root: at }
    }
    if (typeof at !== 'object' || at === null) {
        return null
    }
    const { root, handle } = at
    if (typeof root === 'string' && handle === undefined) {
        return { root }
    }
    if (typeof handle === 'string' && root === undefined) {
        return { handle }
    }
    return null
}

export function asFields(value: unknown): Fields | null {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Fields : null
}

export function isCount(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isNotNfc(name: string): boolean {
    return name.normalize('NFC') !== name
}

export function parseList(raw: unknown): FolderResult<{ entries: FolderListEntry[], truncated: boolean }> {
    const reply = asFields(raw)
    if (!reply || !Array.isArray(reply.entries) || typeof reply.truncated !== 'boolean') {
        return IO
    }
    const entries: FolderListEntry[] = []
    for (const item of reply.entries) {
        const entry = asFields(item)
        if (!entry || typeof entry.name !== 'string' || !isCount(entry.size) || (entry.kind !== 'file' && entry.kind !== 'dir')) {
            return IO
        }
        const parsed: FolderListEntry = { name: entry.name, kind: entry.kind, size: entry.size }
        if (entry.link === true) {
            parsed.link = true
        }
        if (entry.large === true) {
            parsed.large = true
        }
        if (entry.unaddressable === true || isNotNfc(entry.name)) {
            parsed.unaddressable = true
        }
        entries.push(parsed)
    }
    return { ok: true, entries, truncated: reply.truncated }
}

export function parseWalk(raw: unknown): FolderResult<{ files: FolderWalkEntry[], truncated: boolean }> {
    const reply = asFields(raw)
    if (!reply || !Array.isArray(reply.files) || typeof reply.truncated !== 'boolean') {
        return IO
    }
    const files: FolderWalkEntry[] = []
    for (const item of reply.files) {
        const entry = asFields(item)
        if (!entry || typeof entry.rel !== 'string' || !isCount(entry.size)) {
            return IO
        }
        const parsed: FolderWalkEntry = { rel: entry.rel, size: entry.size }
        if (entry.large === true) {
            parsed.large = true
        }
        if (entry.unaddressable === true || entry.rel.split('/').some(isNotNfc)) {
            parsed.unaddressable = true
        }
        files.push(parsed)
    }
    return { ok: true, files, truncated: reply.truncated }
}

function toBytes(raw: unknown): Uint8Array | null {
    if (raw instanceof Uint8Array) {
        return raw
    }
    if (raw instanceof ArrayBuffer) {
        return new Uint8Array(raw)
    }
    return null
}

const SHA256_HEX = /^[0-9a-f]{64}$/

/**
 * Decodes `[u32 LE header length][UTF-8 JSON header][byte section]`. A malformed frame or a count that differs from
 * the request fails the whole call with `io`; an entry that names another rel than the one requested at its index
 * fails only that entry with `changed`.
 */
export function parseReadMany(raw: unknown, rels: string[]): FolderResult<{ files: FolderReadFile[], truncated: boolean }> {
    const frame = toBytes(raw)
    if (!frame || frame.byteLength < 4) {
        return IO
    }
    const headerLength = new DataView(frame.buffer, frame.byteOffset, frame.byteLength).getUint32(0, true)
    if (headerLength > frame.byteLength - 4) {
        return IO
    }
    const section = frame.subarray(4 + headerLength)
    let header: unknown
    try {
        header = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(frame.subarray(4, 4 + headerLength)))
    } catch {
        return IO
    }
    const fields = asFields(header)
    if (!fields || fields.v !== 1 || !Array.isArray(fields.files) || typeof fields.truncated !== 'boolean' || fields.files.length !== rels.length) {
        return IO
    }
    const files: FolderReadFile[] = []
    for (let index = 0; index < rels.length; index++) {
        const entry = asFields(fields.files[index])
        if (!entry || typeof entry.rel !== 'string') {
            return IO
        }
        let parsed: FolderReadFile
        if (entry.code !== undefined) {
            parsed = { rel: entry.rel, ok: false, code: isCode(entry.code) ? entry.code : 'io' }
        } else {
            const { offset, len, size, sha256 } = entry
            if (!isCount(offset) || !isCount(len) || !isCount(size) || size !== len || typeof sha256 !== 'string' || !SHA256_HEX.test(sha256)) {
                return IO
            }
            if (offset + len > section.byteLength) {
                return IO
            }
            parsed = { rel: entry.rel, ok: true, bytes: section.slice(offset, offset + len), sha256, size }
        }
        files.push(parsed.rel === rels[index] ? parsed : { rel: rels[index], ok: false, code: 'changed' })
    }
    return { ok: true, files, truncated: fields.truncated }
}

export function parseFlushed(raw: unknown): ({ ok: true } & FolderFlushed) | FolderUnknown {
    const reply = asFields(raw)
    if (!reply || typeof reply.flushed !== 'boolean') {
        return UNKNOWN
    }
    if (reply.verified === undefined || reply.verified === true) {
        return { ok: true, flushed: reply.flushed }
    }
    return reply.verified === false ? { ok: true, flushed: reply.flushed, verified: false } : UNKNOWN
}

export function parseRoots(raw: unknown): FolderResult<{ roots: number, kept: boolean }> {
    const reply = asFields(raw)
    if (!reply || !isCount(reply.roots) || typeof reply.kept !== 'boolean') {
        return IO
    }
    return { ok: true, roots: reply.roots, kept: reply.kept }
}

export function parseCheckRoot(raw: unknown): FolderResult<Record<never, never>> {
    return asFields(raw)?.ok === true ? { ok: true } : IO
}

export function parseHash(raw: unknown): FolderResult<{ hash: string, size: number, mode: number | null }> {
    const reply = asFields(raw)
    if (!reply || typeof reply.hash !== 'string' || !isCount(reply.size)) {
        return IO
    }
    const mode = reply.mode === null ? null : isCount(reply.mode) ? reply.mode : undefined
    if (mode === undefined) {
        return IO
    }
    return { ok: true, hash: reply.hash, size: reply.size, mode }
}

export function parseRemoveTemp(raw: unknown): ({ ok: true } & { removed: boolean, flushed: boolean }) | FolderUnknown {
    const reply = asFields(raw)
    if (!reply || typeof reply.removed !== 'boolean' || typeof reply.flushed !== 'boolean') {
        return UNKNOWN
    }
    return { ok: true, removed: reply.removed, flushed: reply.flushed }
}

/** The JSON arguments of a write, without `auto`: the wire keys of `address`, the path, the expected pre-hash, the temp name and the body size. */
export function folderWriteArgs(
    address: { root: string } | { handle: string },
    rel: string,
    size: number,
    expectPreHash: string,
    tmp: string,
    mode: number | undefined,
): Record<string, unknown> {
    const args: Record<string, unknown> = { ...address, rel, expectPreHash, tmp, size }
    if (mode !== undefined) {
        args.mode = mode
    }
    return args
}
