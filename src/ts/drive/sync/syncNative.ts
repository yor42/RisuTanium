import { invoke } from '@tauri-apps/api/core'

/**
 * The page's side of the sync folder's slot commands (#410, `slots.rs`). The folder rules live
 * in Rust (the marker, the slot classes, the prune guard); this module only carries bytes and
 * ids across. Every failure is a bare code string from Rust, never a path. Nothing calls it
 * from the UI yet.
 */

export type MarkerName = 'absent' | 'ok' | 'newer' | 'damaged'

export interface SlotEntry {
    readonly slotId: string
    readonly created: number
    readonly replaces: string | null
    /** Base64 of the 220 slot bytes. */
    readonly bytes: string
}

export interface SlotsListReply {
    readonly marker: MarkerName
    readonly copies: boolean
    readonly folderId: string | null
    readonly created: number | null
    /** Candidates, newest first; empty unless the marker is ok. */
    readonly slots: readonly SlotEntry[]
    readonly newerPresent: boolean
    readonly damagedPresent: boolean
    readonly tooMany: boolean
}

export type InitBeginState = 'fresh' | 'leftoverData' | 'markerOk' | 'markerNewer' | 'markerDamaged'

export interface InitBeginReply {
    readonly state: InitBeginState
    readonly folderId: string | null
    readonly slotId: string | null
}

export type InitCommitState = 'created' | 'joinExisting' | 'leftoverData' | 'markerNewer' | 'markerDamaged'

export interface PruneReply {
    readonly deleted: readonly string[]
    readonly sizeChanged: readonly string[]
}

/** The commands, injectable so a test drives the page logic against a fake folder. */
export interface SyncNative {
    slotsList(): Promise<SlotsListReply>
    initBegin(): Promise<InitBeginReply>
    initCommit(slot: Uint8Array, folderId: string, slotId: string): Promise<{ readonly state: InitCommitState }>
    slotPublish(slot: Uint8Array): Promise<{ readonly flushed: boolean }>
    slotsPrune(keep: string): Promise<PruneReply>
}

// ---------------------------------------------------------------- the key session (S3b)

/** A bare lower-case code Rust answered with (`busy`, `session-gone`, `newer`, `not-fast-forward`, ...), never a path. */
export class SyncNativeError extends Error {
    readonly code: string

    constructor(code: string) {
        super(code)
        this.name = 'SyncNativeError'
        this.code = code
    }
}

const WIRE_CODE = /^[a-z-]+$/

/** Runs one command; a rejection that is a bare code becomes a `SyncNativeError`, anything else passes through. */
async function command<T>(run: () => Promise<T>): Promise<T> {
    try {
        return await run()
    } catch (error) {
        if (typeof error === 'string' && WIRE_CODE.test(error)) {
            throw new SyncNativeError(error)
        }
        throw error
    }
}

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }

export type RootStateName = 'ok' | 'damaged' | 'newer'

export interface ViewRootReply {
    readonly snapId: string
    readonly state: RootStateName
    readonly row: string | null
    readonly size: number
    /** The authenticated plaintext of an ok root. */
    readonly plain: Uint8Array | null
    readonly sightings: number | null
}

export interface ViewProblemReply {
    readonly pack: string
    readonly row: string
    readonly sightings: number | null
}

export interface ViewReply {
    readonly roots: readonly ViewRootReply[]
    readonly damagedIndexes: readonly ViewProblemReply[]
    readonly newerIndexes: readonly ViewProblemReply[]
    readonly shortIndexes: readonly string[]
    readonly completePacks: number
    readonly objects: number
    readonly blocked: number
    /** Any newer root or index. */
    readonly newer: boolean
}

export type ObjRead =
    | { readonly status: 'ok', readonly oid: Uint8Array, readonly kind: number, readonly plain: Uint8Array }
    | { readonly status: 'missing' | 'damaged' | 'deferred' | 'tooLarge', readonly oid: Uint8Array }

export interface NeedItem {
    readonly oid: Uint8Array
    /** Whether R holds the oid. */
    readonly inR: boolean
}

/** The answer codes of a put call, per object. */
export const PUT_OK = 0
export const PUT_MISMATCH = 1
export const PUT_INTERNAL = 2
export const PUT_TOO_LARGE = 3
export const PUT_UNREADABLE = 4
export const PUT_CHANGED = 5
/** The object was in a pack that had to be abandoned: send it again. */
export const PUT_RETURNED = 6

export interface PutResult {
    readonly status: number
    readonly oid: Uint8Array
}

/** The owner of an answer that names no request of the call: an object an abandoned pack handed back. */
export const HELD_OWNER = 0xffffffff

/** One answer of `putAssets`: the ordinal of the request it answers, or `HELD_OWNER`. */
export interface AssetPutResult extends PutResult {
    readonly owner: number
}

export interface ObjFrame {
    readonly kind: number
    readonly oid: Uint8Array
    readonly plain: Uint8Array
}

export interface AssetReq {
    /** A literal asset is hashed by Rust; a hash-named one's oid is the one its name stands for. */
    readonly literal: boolean
    readonly oid: Uint8Array
    readonly key: string
}

export interface HashResult {
    readonly status: number
    readonly oid: Uint8Array
    readonly size: number
}

export type BaseReadStatus = 'ok' | 'missing' | 'damaged'
export type BaseTableState = 'none' | 'ok' | 'missing' | 'damaged'

/** What `base_read` answered: the raw summary JSON of a parsed record and the table bytes of an ok table. */
export interface BaseReadReply {
    readonly status: BaseReadStatus
    readonly summary: unknown
    readonly table: Uint8Array
}

export interface RecoverReply {
    /** `none`, `absent`, `verify-failed` or `present`. */
    readonly action: string
    readonly snapId: string | null
    readonly packs: number
    readonly tablesRemoved: number
    readonly tempsRemoved: number
}

/** The commands of an open key session, token-bound; the page issues them one at a time. */
export interface SyncSessionNative {
    /** `kId || kEnc` goes to Rust as one raw body; the page keeps wiping its own arrays. */
    sessionOpen(kId: Uint8Array, kEnc: Uint8Array, folderId: string): Promise<{ readonly token: number, readonly newlyBound: boolean }>
    /** `discard` drops the dirty base record: set after a stop only the page can decide (a `newer` stop writes nothing). */
    sessionClose(token: number, discard?: boolean): Promise<void>
    view(token: number): Promise<ViewReply>
    readObjects(token: number, oids: readonly Uint8Array[]): Promise<ObjRead[]>
    need(token: number, items: readonly NeedItem[]): Promise<boolean[]>
    baseRead(token: number): Promise<BaseReadReply>
    recover(token: number): Promise<RecoverReply>
    pushBegin(token: number, snapId: string, choice?: JsonValue): Promise<{ readonly carried: number }>
    putObjects(token: number, frames: readonly ObjFrame[]): Promise<PutResult[]>
    objOpen(token: number, kind: number, oid: Uint8Array, plainLen: number): Promise<PutResult[]>
    objWrite(token: number, bytes: Uint8Array): Promise<PutResult[]>
    objClose(token: number): Promise<PutResult[]>
    hashAssets(token: number, reqs: readonly AssetReq[]): Promise<HashResult[]>
    putAssets(token: number, reqs: readonly AssetReq[]): Promise<AssetPutResult[]>
    /** `baseState` null keeps the state a root-only publish recorded. */
    pushPrepare(token: number, table: Uint8Array, baseState: string | null): Promise<{ readonly tableGen: number }>
    pushPublishRoot(token: number, body: Uint8Array): Promise<void>
    pushVerify(token: number, closure: readonly Uint8Array[]): Promise<void>
    pushAdvance(token: number): Promise<void>
    repairBegin(token: number): Promise<void>
    /** `table` is the table without the rotted tails, or empty. */
    repairEnd(token: number, table: Uint8Array): Promise<void>
}

// ---------------------------------------------------------------- wire codecs

const ID32 = 32
const U64_HEAD = ID32 + 8

function view(bytes: Uint8Array): DataView {
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

function oidChecked(oid: Uint8Array): Uint8Array {
    if (oid.length !== ID32) {
        throw new RangeError('an oid is 32 bytes')
    }
    return oid
}

function join(parts: readonly Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
    let at = 0
    for (const part of parts) {
        out.set(part, at)
        at += part.length
    }
    return out
}

function u64le(value: number): Uint8Array {
    if (!Number.isSafeInteger(value) || value < 0) {
        throw new RangeError('a length is a non-negative safe integer')
    }
    const out = new Uint8Array(8)
    view(out).setBigUint64(0, BigInt(value), true)
    return out
}

function readU64(data: DataView, at: number): number {
    const value = data.getBigUint64(at, true)
    if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
        throw new RangeError('a length above 2^53')
    }
    return Number(value)
}

export function encodeOids(oids: readonly Uint8Array[]): Uint8Array {
    return join(oids.map(oidChecked))
}

export function encodeNeedItems(items: readonly NeedItem[]): Uint8Array {
    return join(items.map(item => join([oidChecked(item.oid), Uint8Array.of(item.inR ? 1 : 0)])))
}

/** `kind u8 | oid[32] | plainLen u64le | plaintext` per object. */
export function encodeFrames(frames: readonly ObjFrame[]): Uint8Array {
    return join(frames.map(frame => join([Uint8Array.of(frame.kind), oidChecked(frame.oid), u64le(frame.plain.length), frame.plain])))
}

/** `mode u8 (0 literal, 1 hash-named) | oid[32] | keyLen u32le | key` per asset. */
export function encodeAssetReqs(reqs: readonly AssetReq[]): Uint8Array {
    const encoder = new TextEncoder()
    return join(reqs.map(req => {
        const key = encoder.encode(req.key)
        const len = new Uint8Array(4)
        view(len).setUint32(0, key.length, true)
        return join([Uint8Array.of(req.literal ? 0 : 1), oidChecked(req.oid), len, key])
    }))
}

const READ_STATUS: readonly ObjRead['status'][] = ['ok', 'missing', 'damaged', 'deferred', 'tooLarge']

/** `status u8 | oid[32] | kind u8 | plainLen u64le | plaintext` per requested oid, in request order. */
export function decodeReads(bytes: Uint8Array): ObjRead[] {
    const data = view(bytes)
    const out: ObjRead[] = []
    let at = 0
    while (at < bytes.length) {
        if (bytes.length - at < 1 + ID32 + 1 + 8) {
            throw new RangeError('a read frame is cut off')
        }
        const status = READ_STATUS[bytes[at]]
        const oid = bytes.slice(at + 1, at + 1 + ID32)
        const kind = bytes[at + 1 + ID32]
        const len = readU64(data, at + 2 + ID32)
        const start = at + 2 + ID32 + 8
        if (status === undefined || start + len > bytes.length) {
            throw new RangeError('a read frame is malformed')
        }
        out.push(status === 'ok' ? { status, oid, kind, plain: bytes.slice(start, start + len) } : { status, oid })
        at = start + len
    }
    return out
}

/** `status u8 | oid[32]` per entry. */
export function decodePuts(bytes: Uint8Array): PutResult[] {
    const width = 1 + ID32
    if (bytes.length % width !== 0) {
        throw new RangeError('a put reply is not whole entries')
    }
    const out: PutResult[] = []
    for (let at = 0; at < bytes.length; at += width) {
        out.push({ status: bytes[at], oid: bytes.slice(at + 1, at + width) })
    }
    return out
}

/** `owner u32le | status u8 | oid[32]` per answer. */
export function decodeAssetPuts(bytes: Uint8Array): AssetPutResult[] {
    const width = 4 + 1 + ID32
    if (bytes.length % width !== 0) {
        throw new RangeError('an asset put reply is not whole entries')
    }
    const data = view(bytes)
    const out: AssetPutResult[] = []
    for (let at = 0; at < bytes.length; at += width) {
        out.push({ owner: data.getUint32(at, true), status: bytes[at + 4], oid: bytes.slice(at + 5, at + width) })
    }
    return out
}

/** `status u8 | oid[32] | size u64le` per request. */
export function decodeHashes(bytes: Uint8Array): HashResult[] {
    const width = 1 + U64_HEAD
    if (bytes.length % width !== 0) {
        throw new RangeError('a hash reply is not whole entries')
    }
    const data = view(bytes)
    const out: HashResult[] = []
    for (let at = 0; at < bytes.length; at += width) {
        out.push({ status: bytes[at], oid: bytes.slice(at + 1, at + 1 + ID32), size: readU64(data, at + 1 + ID32) })
    }
    return out
}

const BASE_STATUS: readonly BaseReadStatus[] = ['ok', 'missing', 'damaged']

/** `status u8 | summaryLen u32le | summary JSON | table bytes`. */
export function decodeBaseRead(bytes: Uint8Array): BaseReadReply {
    if (bytes.length < 5) {
        throw new RangeError('a base reply is cut off')
    }
    const status = BASE_STATUS[bytes[0]]
    const len = view(bytes).getUint32(1, true)
    if (status === undefined || 5 + len > bytes.length) {
        throw new RangeError('a base reply is malformed')
    }
    const summary: unknown = len === 0 ? null : JSON.parse(new TextDecoder().decode(bytes.subarray(5, 5 + len)))
    return { status, summary, table: bytes.slice(5 + len) }
}

// ---------------------------------------------------------------- the tauri commands

const TOKEN_HEADER = 'x-risu-token'
const FOLDER_HEADER = 'x-risu-folder'
const BASE_STATE_HEADER = 'x-risu-base-state'

function raw(name: string, token: number, body: Uint8Array, extra: Record<string, string> = {}): Promise<Uint8Array> {
    return command(async () => new Uint8Array(await invoke<ArrayBuffer>(name, body, { headers: { [TOKEN_HEADER]: String(token), ...extra } })))
}

function rawVoid(name: string, token: number, body: Uint8Array): Promise<void> {
    return command(async () => {
        await invoke<void>(name, body, { headers: { [TOKEN_HEADER]: String(token) } })
    })
}

interface ViewWire {
    roots: { snapId: string, state: RootStateName, row: string | null, size: number, plain: string | null, sightings: number | null }[]
    damagedIndexes: ViewProblemReply[]
    newerIndexes: ViewProblemReply[]
    shortIndexes: string[]
    completePacks: number
    objects: number
    blocked: number
    newer: boolean
}

export const tauriSyncSessionNative: SyncSessionNative = {
    sessionOpen: (kId, kEnc, folderId) => {
        const body = join([oidChecked(kId), oidChecked(kEnc)])
        return command(async () => {
            try {
                return await invoke<{ token: number, newlyBound: boolean }>('sync_folder_session_open', body, { headers: { [FOLDER_HEADER]: folderId } })
            } finally {
                body.fill(0)
            }
        })
    },
    sessionClose: (token, discard) => command(() => invoke<void>('sync_folder_session_close', discard === true ? { token, discard } : { token })),
    view: token => command(async () => {
        const wire = await invoke<ViewWire>('sync_folder_view', { token })
        return { ...wire, roots: wire.roots.map(root => ({ ...root, plain: root.plain === null ? null : fromBase64(root.plain) })) }
    }),
    readObjects: async (token, oids) => decodeReads(await raw('sync_folder_read_objects', token, encodeOids(oids))),
    need: async (token, items) => Array.from(await raw('sync_folder_need', token, encodeNeedItems(items)), byte => byte === 1),
    baseRead: async token => decodeBaseRead(new Uint8Array(await command(() => invoke<ArrayBuffer>('sync_folder_base_read', { token })))),
    recover: token => command(() => invoke<RecoverReply>('sync_folder_recover', { token })),
    pushBegin: (token, snapId, choice) => command(() => invoke<{ carried: number }>('sync_folder_push_begin', { token, snapId, choice })),
    putObjects: async (token, frames) => decodePuts(await raw('sync_folder_put_objects', token, encodeFrames(frames))),
    objOpen: async (token, kind, oid, plainLen) => decodePuts(await raw('sync_folder_obj_open', token, join([Uint8Array.of(kind), oidChecked(oid), u64le(plainLen)]))),
    objWrite: async (token, bytes) => decodePuts(await raw('sync_folder_obj_write', token, bytes)),
    objClose: async token => decodePuts(new Uint8Array(await command(() => invoke<ArrayBuffer>('sync_folder_obj_close', { token })))),
    hashAssets: async (token, reqs) => decodeHashes(await raw('sync_folder_hash_assets', token, encodeAssetReqs(reqs))),
    putAssets: async (token, reqs) => decodeAssetPuts(await raw('sync_folder_put_assets', token, encodeAssetReqs(reqs))),
    pushPrepare: (token, table, baseState) => command(() => invoke<{ tableGen: number }>('sync_folder_push_prepare', table, {
        headers: baseState === null ? { [TOKEN_HEADER]: String(token) } : { [TOKEN_HEADER]: String(token), [BASE_STATE_HEADER]: baseState },
    })),
    pushPublishRoot: (token, body) => rawVoid('sync_folder_push_publish_root', token, body),
    pushVerify: (token, closure) => rawVoid('sync_folder_push_verify', token, encodeOids(closure)),
    pushAdvance: token => command(() => invoke<void>('sync_folder_push_advance', { token })),
    repairBegin: token => command(() => invoke<void>('sync_folder_repair_begin', { token })),
    repairEnd: (token, table) => rawVoid('sync_folder_repair_end', token, table),
}

export function toBase64(bytes: Uint8Array): string {
    let text = ''
    for (let i = 0; i < bytes.length; i += 0x8000) {
        text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    }
    return btoa(text)
}

export function fromBase64(text: string): Uint8Array {
    const raw = atob(text)
    const out = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) {
        out[i] = raw.charCodeAt(i)
    }
    return out
}

export const tauriSyncNative: SyncNative = {
    slotsList: () => invoke<SlotsListReply>('sync_folder_slots_list'),
    initBegin: () => invoke<InitBeginReply>('sync_folder_init_begin'),
    initCommit: (slot, folderId, slotId) => invoke<{ state: InitCommitState }>('sync_folder_init_commit', { slot: toBase64(slot), folderId, slotId }),
    slotPublish: slot => invoke<{ flushed: boolean }>('sync_folder_slot_publish', { slot: toBase64(slot) }),
    slotsPrune: keep => invoke<PruneReply>('sync_folder_slots_prune', { keep }),
}
