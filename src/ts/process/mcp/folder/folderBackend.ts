import { invoke } from '@tauri-apps/api/core'
import { bytesToBase64, isAndroidTransport } from '../../../storage/tauriByteTransport'

/**
 * The page side of the external folder commands (#1269). Every method answers `{ ok: true, ... }` or
 * `{ ok: false, code }`; a rejection that is not one of the native code strings is `io`. The native side
 * refuses by code and never by message, so no reply carries text meant for a user.
 */

/** Exactly the code strings the native side answers with. */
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

/** Every native code, in the native order; the type below fails the check when a union member is missing. */
export const FOLDER_CODES = [
    'not-consented', 'root-missing', 'app-data', 'drive-root', 'profile-root', 'floor-dir', 'unusable', 'invalid',
    'link', 'not-exact', 'not-found', 'floor', 'changed', 'in-use', 'read-only', 'unsupported-fs', 'unverifiable',
    'too-large', 'io', 'folder-unsupported', 'bad-handle', 'grant-expired', 'no-right', 'once-used',
    'identity-changed', 'claim-gone', 'overlap', 'not-saved', 'run-limit',
    'other-share', 'this-pc', 'wsl-folder', 'profile-share',
    'root-revoked', 'provider-unsupported', 'store-write-failed', 'sync-folder',
] as const satisfies readonly FolderCode[]

const allListed: [Exclude<FolderCode, typeof FOLDER_CODES[number]>] extends [never] ? true : never = true
void allListed

export type FolderFailure = { ok: false, code: FolderCode }
export type FolderResult<T> = ({ ok: true } & T) | FolderFailure

/**
 * A write-side call whose outcome the page cannot tell: the call rejected with something that is not a native code,
 * or its reply was unreadable. The commit may or may not have happened; the caller resolves it by state.
 */
export type FolderUnknown = { ok: false, unknown: true }
export type FolderWriteResult<T> = FolderResult<T> | FolderUnknown

/**
 * The reply of a write that landed: `flushed` is whether the data reached stable storage, and `verified` is present only as
 * `false` (an Android write whose read-back could not be confirmed); absent means verified.
 */
export type FolderFlushed = { flushed: boolean, verified?: false }

/** The header that carries the JSON arguments of `folder_write`, whose body is the raw bytes. */
export const FOLDER_WRITE_ARGS_HEADER = 'x-risu-folder-args'

/** The one key of an Android `folder_write` body object; the native decoder names the same string (`WRITE_BODY_FIELD`). */
export const FOLDER_WRITE_BODY_FIELD = 'bodyBase64'

export type FolderPick =
    | { cancelled: true, canon?: undefined }
    | { cancelled: false, canon: string, label: string, kept: boolean }

export type FolderListEntry = {
    name: string
    kind: 'file' | 'dir'
    size: number
    link?: boolean
    large?: boolean
    /** The native side cannot address the name, or its spelling is not NFC (the page would send a different name). */
    unaddressable?: boolean
}

export type FolderWalkEntry = {
    rel: string
    size: number
    large?: boolean
    unaddressable?: boolean
}

export type FolderWalkCaps = { maxFiles: number, maxBytes: number, ms: number }
export type FolderReadOptions = { perFile: number, total: number }

/**
 * The folder a call names: a workspace root (a plain string is a root) or a grant handle. Exactly one of the two keys is
 * set; an address with both, neither or a non-string value is answered `invalid` without a native call.
 */
export type FolderAddress = { root: string, handle?: undefined } | { handle: string, root?: undefined }

export type FolderReadFile =
    | { rel: string, ok: true, bytes: Uint8Array, sha256: string, size: number }
    | { rel: string, ok: false, code: FolderCode }

export interface FolderBackend {
    /** `replacing` (Android only) is the picking workspace's own `saf:` canon, so a re-pick of its folder is not refused as an overlap with itself. */
    pick(replacing?: string): Promise<FolderResult<FolderPick>>
    retain(keep: string[]): Promise<FolderResult<{ roots: number, kept: boolean }>>
    forget(canon: string): Promise<FolderResult<{ roots: number, kept: boolean }>>
    forgetAll(): Promise<FolderResult<Record<never, never>>>
    checkRoot(at: string | FolderAddress): Promise<FolderResult<Record<never, never>>>
    list(at: string | FolderAddress, dir: string, cap: number): Promise<FolderResult<{ entries: FolderListEntry[], truncated: boolean }>>
    walk(at: string | FolderAddress, prefix: string, caps: FolderWalkCaps): Promise<FolderResult<{ files: FolderWalkEntry[], truncated: boolean }>>
    readMany(at: string | FolderAddress, rels: string[], options: FolderReadOptions): Promise<FolderResult<{ files: FolderReadFile[], truncated: boolean }>>
    /** `mode` is the permission bits (`& 0o777`) on Unix and `null` where the file system has none. */
    hash(at: string | FolderAddress, rel: string): Promise<FolderResult<{ hash: string, size: number, mode: number | null }>>
    /**
     * Replaces the file when `expectPreHash` is a hash, creates it when it is `absent`; `mode` only with `absent`. `auto: true`
     * is an automatic create: by handle, with `absent`, no `mode` and no runnable name, and it spends one count of the handle's
     * allowance. The key is sent only when true.
     */
    write(at: string | FolderAddress, rel: string, bytes: Uint8Array, expectPreHash: string, tmp: string, mode?: number, auto?: true): Promise<FolderWriteResult<FolderFlushed>>
    move(at: string | FolderAddress, from: string, to: string, expectPreHash: string, token: string): Promise<FolderWriteResult<FolderFlushed>>
    delete(at: string | FolderAddress, rel: string, expectPreHash: string, token: string): Promise<FolderWriteResult<FolderFlushed>>
    removeTemp(at: string | FolderAddress, dir: string, tmp: string, token: string): Promise<FolderWriteResult<{ removed: boolean, flushed: boolean }>>
    /**
     * Whether a native write of an earlier page may still be running. True when the count is above zero and also when the query
     * rejects or answers any other shape: a caller that cannot tell must not conclude that nothing is running.
     */
    writesOutstanding(): Promise<boolean>
}

/** 16 lower-case hex digits, fresh per call: the native record keys a write call by it. */
export function mintWriteToken(): string {
    const bytes = new Uint8Array(8)
    crypto.getRandomValues(bytes)
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** A temp name in the grammar the native side accepts; its digits are this write's token. */
export function mintWriteTemp(): string {
    return `.rt-${mintWriteToken()}.tmp`
}

const IO: FolderFailure = { ok: false, code: 'io' }

function isCode(value: unknown): value is FolderCode {
    return typeof value === 'string' && (FOLDER_CODES as readonly string[]).includes(value)
}

/** The result a rejected native call gives: its code when it is a native code, else `io`. The one mapping every folder wire shares. */
export function failure(error: unknown): FolderFailure {
    return isCode(error) ? { ok: false, code: error } : IO
}

type Fields = Record<string, unknown>

/** The wire keys of an address, built from named fields only; null when the address does not name exactly one folder. */
function addressArgs(at: string | FolderAddress): { root: string } | { handle: string } | null {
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

function asFields(value: unknown): Fields | null {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Fields : null
}

function isCount(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isNotNfc(name: string): boolean {
    return name.normalize('NFC') !== name
}

function parseList(raw: unknown): FolderResult<{ entries: FolderListEntry[], truncated: boolean }> {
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

function parseWalk(raw: unknown): FolderResult<{ files: FolderWalkEntry[], truncated: boolean }> {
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
function parseReadMany(raw: unknown, rels: string[]): FolderResult<{ files: FolderReadFile[], truncated: boolean }> {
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

export function createFolderBackend(): FolderBackend {
    async function call<T>(cmd: string, args: Record<string, unknown> | undefined, map: (raw: unknown) => FolderResult<T>): Promise<FolderResult<T>> {
        let raw: unknown
        try {
            raw = await invoke<unknown>(cmd, args)
        } catch (error) {
            return failure(error)
        }
        return map(raw)
    }

    /** A write-side call: a native code is the definite refusal, anything else leaves the outcome unknown. */
    async function writeCall<T>(
        cmd: string,
        args: Record<string, unknown> | Uint8Array,
        options: { headers: Record<string, string> } | undefined,
        map: (raw: unknown) => ({ ok: true } & T) | FolderUnknown,
    ): Promise<FolderWriteResult<T>> {
        let raw: unknown
        try {
            raw = await invoke<unknown>(cmd, args, options)
        } catch (error) {
            return isCode(error) ? { ok: false, code: error } : UNKNOWN
        }
        return map(raw)
    }

    /** Runs `send` with the wire keys of `at`, or answers `invalid` and sends nothing (the code native answers for both or neither key). */
    function addressed<R>(at: string | FolderAddress, send: (address: { root: string } | { handle: string }) => Promise<R>): Promise<R | FolderFailure> {
        const address = addressArgs(at)
        return address === null ? Promise.resolve({ ok: false, code: 'invalid' }) : send(address)
    }

    return {
        pick: (replacing) => call('folder_pick', replacing === undefined ? undefined : { replacing }, (raw) => {
            const reply = asFields(raw)
            if (!reply) {
                return IO
            }
            if (reply.cancelled === true) {
                return { ok: true, cancelled: true }
            }
            if (typeof reply.canon !== 'string' || typeof reply.label !== 'string' || typeof reply.kept !== 'boolean') {
                return IO
            }
            return { ok: true, cancelled: false, canon: reply.canon, label: reply.label, kept: reply.kept }
        }),
        retain: (keep) => call('folder_retain', { keep }, parseRoots),
        forget: (canon) => call('folder_forget', { canon }, parseRoots),
        forgetAll: () => call('folder_forget_all', undefined, () => ({ ok: true })),
        checkRoot: (at) => addressed(at, (address) => call('folder_check_root', { ...address }, (raw) => asFields(raw)?.ok === true ? { ok: true } : IO)),
        list: (at, dir, cap) => addressed(at, (address) => call('folder_list', { ...address, dir, cap }, parseList)),
        walk: (at, prefix, caps) => addressed(at, (address) => call('folder_walk', { ...address, prefix, caps }, parseWalk)),
        readMany: (at, rels, options) => addressed(at, (address) => call('folder_read_many', { ...address, rels, options }, (raw) => parseReadMany(raw, rels))),
        hash: (at, rel) => addressed(at, (address) => call('folder_hash', { ...address, rel }, (raw) => {
            const reply = asFields(raw)
            if (!reply || typeof reply.hash !== 'string' || !isCount(reply.size)) {
                return IO
            }
            const mode = reply.mode === null ? null : isCount(reply.mode) ? reply.mode : undefined
            if (mode === undefined) {
                return IO
            }
            return { ok: true, hash: reply.hash, size: reply.size, mode }
        })),
        write: (at, rel, bytes, expectPreHash, tmp, mode, auto) => addressed(at, (address) => {
            const args: Record<string, unknown> = { ...address, rel, expectPreHash, tmp, size: bytes.byteLength }
            if (mode !== undefined) {
                args.mode = mode
            }
            if (auto === true) {
                args.auto = true
            }
            const headers = { [FOLDER_WRITE_ARGS_HEADER]: encodeURIComponent(JSON.stringify(args)) }
            // The Android bridge cannot carry a raw binary body, so a phone sends the bytes as one base64 text field.
            const body = isAndroidTransport() ? { [FOLDER_WRITE_BODY_FIELD]: bytesToBase64(bytes) } : bytes
            return writeCall('folder_write', body, { headers }, parseFlushed)
        }),
        move: (at, from, to, expectPreHash, token) => addressed(at, (address) => writeCall('folder_move', { ...address, from, to, expectPreHash, token }, undefined, parseFlushed)),
        delete: (at, rel, expectPreHash, token) => addressed(at, (address) => writeCall('folder_delete', { ...address, rel, expectPreHash, token }, undefined, parseFlushed)),
        removeTemp: (at, dir, tmp, token) => addressed(at, (address) => writeCall('folder_remove_temp', { ...address, dir, tmp, token }, undefined, (raw) => {
            const reply = asFields(raw)
            if (!reply || typeof reply.removed !== 'boolean' || typeof reply.flushed !== 'boolean') {
                return UNKNOWN
            }
            return { ok: true, removed: reply.removed, flushed: reply.flushed }
        })),
        writesOutstanding: async () => {
            try {
                const reply = asFields(await invoke<unknown>('folder_writes_outstanding'))
                return !(reply !== null && isCount(reply.outstanding) && reply.outstanding === 0)
            } catch {
                return true
            }
        },
    }
}

const UNKNOWN: FolderUnknown = { ok: false, unknown: true }

function parseFlushed(raw: unknown): ({ ok: true } & FolderFlushed) | FolderUnknown {
    const reply = asFields(raw)
    if (!reply || typeof reply.flushed !== 'boolean') {
        return UNKNOWN
    }
    if (reply.verified === undefined || reply.verified === true) {
        return { ok: true, flushed: reply.flushed }
    }
    return reply.verified === false ? { ok: true, flushed: reply.flushed, verified: false } : UNKNOWN
}

function parseRoots(raw: unknown): FolderResult<{ roots: number, kept: boolean }> {
    const reply = asFields(raw)
    if (!reply || !isCount(reply.roots) || typeof reply.kept !== 'boolean') {
        return IO
    }
    return { ok: true, roots: reply.roots, kept: reply.kept }
}
