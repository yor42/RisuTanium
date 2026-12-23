import { invoke } from '@tauri-apps/api/core'
import { bytesToBase64, isAndroidTransport } from '../../../storage/tauriByteTransport'
import { createNodeFolderBackend, nodeFolderPage } from './folderBackendNode'
import {
    addressArgs, asFields, failure, folderWriteArgs, FOLDER_CODES, IO, isCode, isCount, NATIVE_FOLDER_CODES, NODE_FOLDER_CODES, parseCheckRoot, parseFlushed, parseHash, parseList,
    parseReadMany, parseRemoveTemp, parseRoots, parseWalk, UNKNOWN, type FolderCode,
} from './folderWireParse'

/**
 * The page side of the external folder commands (#1269). Every method answers `{ ok: true, ... }` or
 * `{ ok: false, code }`; a rejection that is not one of the native code strings is `io`. The native side
 * refuses by code and never by message, so no reply carries text meant for a user.
 */

export type { FolderCode }
export { FOLDER_CODES, NATIVE_FOLDER_CODES, NODE_FOLDER_CODES, failure }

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

export function createFolderBackend(): FolderBackend {
    if (nodeFolderPage()) {
        return createNodeFolderBackend()
    }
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
        checkRoot: (at) => addressed(at, (address) => call('folder_check_root', { ...address }, parseCheckRoot)),
        list: (at, dir, cap) => addressed(at, (address) => call('folder_list', { ...address, dir, cap }, parseList)),
        walk: (at, prefix, caps) => addressed(at, (address) => call('folder_walk', { ...address, prefix, caps }, parseWalk)),
        readMany: (at, rels, options) => addressed(at, (address) => call('folder_read_many', { ...address, rels, options }, (raw) => parseReadMany(raw, rels))),
        hash: (at, rel) => addressed(at, (address) => call('folder_hash', { ...address, rel }, parseHash)),
        write: (at, rel, bytes, expectPreHash, tmp, mode, auto) => addressed(at, (address) => {
            const args = folderWriteArgs(address, rel, bytes.byteLength, expectPreHash, tmp, mode)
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
        removeTemp: (at, dir, tmp, token) => addressed(at, (address) => writeCall('folder_remove_temp', { ...address, dir, tmp, token }, undefined, parseRemoveTemp)),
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
