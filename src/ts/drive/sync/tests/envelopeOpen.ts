import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { selectAead, type AeadBackend } from '../../rtb/sealed/aead'
import { commitEquals } from '../../rtb/sealed/keys'
import { indexId32, isId26, oidOf } from '../objectIds'

/**
 * The page's opener for the sealed envelope of the sync folder (#410), the oracle for the
 * Rust writer: it only opens, it never seals. It mirrors `envelope.rs` and `pack.rs` row
 * for row, including the class (`damaged`, `newer`, `short`) and the row name of every
 * refusal, so a vector can name the exact outcome both languages must give.
 */

export const HEADER_LEN = 68
export const SALT_LEN = 16
export const TAG_LEN = 16
export const MIN_CHUNK = 64
export const MAX_CHUNK = 16 * 1024 * 1024
export const KIND_INDEX = 9
export const KIND_ROOT = 10
export const MAX_OBJECT_KIND = 8
export const INDEX_HEADER_LEN = 48
export const ENTRY_LEN = 64
export const COUNT_CAP = 1 << 20

const MAGIC = Uint8Array.of(0x52, 0x54, 0x53, 0x4f)
const OBJ_INFO = new TextEncoder().encode('RTS v1 obj')
const INDEX_PLAIN_CAP = 16n * 1024n * 1024n
const ROOT_PLAIN_CAP = 4n * 1024n * 1024n
const OBJ_LEN_CAP = 1n << 31n

export type Class = 'damaged' | 'newer' | 'short'

export interface Refusal {
    readonly kind: 'refused'
    readonly class: Class
    readonly row: string
}

export type Result<T> = { readonly kind: 'ok', readonly value: T } | Refusal

export interface Header {
    readonly kind: number
    readonly chunkSize: number
    readonly plainLen: number
    readonly salt: Uint8Array
    readonly id32: Uint8Array
}

export interface Entry {
    readonly oid: Uint8Array
    readonly offset: number
    readonly len: number
    readonly plainLen: number
    readonly chunkSize: number
    readonly kind: number
}

export interface ObjectKeys {
    readonly id: Uint8Array
    readonly enc: Uint8Array
}

export interface PackIndex {
    readonly packId: string
    readonly packLen: number
    readonly entries: readonly Entry[]
}

const refuse = (cls: Class, row: string): Refusal => ({ kind: 'refused', class: cls, row })
const damaged = (row: string): Refusal => refuse('damaged', row)
const newer = (row: string): Refusal => refuse('newer', row)
const ok = <T>(value: T): Result<T> => ({ kind: 'ok', value })

export function hex(bytes: Uint8Array): string {
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

export function fromHex(text: string): Uint8Array {
    const out = new Uint8Array(text.length / 2)
    for (let i = 0; i < out.length; i++) {
        out[i] = parseInt(text.slice(2 * i, 2 * i + 2), 16)
    }
    return out
}

/** The 12-byte chunk nonce: an 11-byte big-endian index, then the last-chunk flag. */
export function chunkNonce(index: number, last: boolean): Uint8Array {
    const nonce = new Uint8Array(12)
    new DataView(nonce.buffer).setBigUint64(3, BigInt(index), false)
    nonce[11] = last ? 1 : 0
    return nonce
}

function chunkCount(plainLen: number, chunkSize: number): number {
    return Math.max(1, Math.ceil(plainLen / chunkSize))
}

export function bodyLen(plainLen: number, chunkSize: number): number {
    return plainLen + TAG_LEN * chunkCount(plainLen, chunkSize)
}

export function objLen(plainLen: number, chunkSize: number): number {
    return SALT_LEN + bodyLen(plainLen, chunkSize)
}

function withinCaps(kind: number, plainLen: bigint, chunkSize: number): boolean {
    const cap = kind === KIND_INDEX ? INDEX_PLAIN_CAP : kind === KIND_ROOT ? ROOT_PLAIN_CAP : null
    if (cap !== null && plainLen > cap) {
        return false
    }
    const chunks = plainLen === 0n ? 1n : (plainLen + BigInt(chunkSize) - 1n) / BigInt(chunkSize)
    return BigInt(SALT_LEN) + plainLen + BigInt(TAG_LEN) * chunks <= OBJ_LEN_CAP
}

function checkChunkSize(chunkSize: number): Refusal | null {
    if (chunkSize < MIN_CHUNK) {
        return damaged('chunk')
    }
    return chunkSize > MAX_CHUNK ? newer('chunk') : null
}

/**
 * Classifies the first `HEADER_LEN` bytes of a self-describing file of type `fileKind`, in
 * this order: shorter than a header, magic, version, kind, reserved, chunk size, caps, then
 * the header kind against the file type.
 */
export function parseHeader(bytes: Uint8Array, fileKind: number): Result<Header> {
    if (bytes.length < HEADER_LEN) {
        return refuse('short', 'header')
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
    if (!MAGIC.every((byte, i) => bytes[i] === byte)) {
        return damaged('magic')
    }
    const version = view.getUint16(4, true)
    if (version === 0) {
        return damaged('version')
    }
    if (version !== 1) {
        return newer('version')
    }
    const kind = bytes[6]
    if (kind === 0) {
        return damaged('kind')
    }
    if (kind > KIND_ROOT) {
        return newer('kind')
    }
    if (bytes[7] !== 0) {
        return newer('reserved')
    }
    const chunkSize = view.getUint32(8, true)
    const chunkRefusal = checkChunkSize(chunkSize)
    if (chunkRefusal !== null) {
        return chunkRefusal
    }
    const plainLen = view.getBigUint64(12, true)
    if (!withinCaps(kind, plainLen, chunkSize)) {
        return newer('cap')
    }
    if (kind !== fileKind) {
        return damaged('kind-file')
    }
    return ok({ kind, chunkSize, plainLen: Number(plainLen), salt: bytes.slice(20, 36), id32: bytes.slice(36, 68) })
}

/** The class and row of a header, or `ok`: the form a vector row records. */
export function classifyHeader(bytes: Uint8Array, fileKind: number): { class: 'ok' | Class, row: string } {
    const parsed = parseHeader(bytes, fileKind)
    return parsed.kind === 'ok' ? { class: 'ok', row: '' } : { class: parsed.class, row: parsed.row }
}

/** An in-pack entry is kind 1-8, has a chunk size in range, fits the envelope cap and records the length its sizes imply. */
export function validateEntry(entry: Entry): Refusal | null {
    if (entry.kind === 0 || entry.kind === KIND_INDEX || entry.kind === KIND_ROOT) {
        return damaged('entry-kind')
    }
    if (entry.kind > KIND_ROOT) {
        return newer('entry-kind')
    }
    const chunkRefusal = checkChunkSize(entry.chunkSize)
    if (chunkRefusal !== null) {
        return chunkRefusal
    }
    if (!withinCaps(entry.kind, BigInt(entry.plainLen), entry.chunkSize)) {
        return newer('cap')
    }
    return entry.len === objLen(entry.plainLen, entry.chunkSize) ? null : damaged('entry-len')
}

export function classifyEntry(entry: Entry): { class: 'ok' | Class, row: string } {
    const refusal = validateEntry(entry)
    return refusal === null ? { class: 'ok', row: '' } : { class: refusal.class, row: refusal.row }
}

function headerBytes(header: Header): Uint8Array {
    const out = new Uint8Array(HEADER_LEN)
    out.set(MAGIC, 0)
    const view = new DataView(out.buffer)
    view.setUint16(4, 1, true)
    out[6] = header.kind
    view.setUint32(8, header.chunkSize, true)
    view.setBigUint64(12, BigInt(header.plainLen), true)
    out.set(header.salt, 20)
    out.set(header.id32, 36)
    return out
}

/** `K_obj = HKDF-SHA256(K_enc, salt, "RTS v1 obj" || H)`. */
function objectKeyBytes(keys: ObjectKeys, header: Uint8Array): Uint8Array {
    const info = new Uint8Array(OBJ_INFO.length + header.length)
    info.set(OBJ_INFO, 0)
    info.set(header, OBJ_INFO.length)
    return hkdf(sha256, keys.enc, header.slice(20, 36), info, 32)
}

async function openChunks(aead: AeadBackend, rawKey: Uint8Array, body: Uint8Array, plainLen: number, chunkSize: number): Promise<Result<Uint8Array>> {
    if (body.length !== bodyLen(plainLen, chunkSize)) {
        return damaged('length')
    }
    const key = await aead.importKey(rawKey)
    const n = chunkCount(plainLen, chunkSize)
    const plain = new Uint8Array(plainLen)
    let at = 0
    let out = 0
    for (let index = 0; index < n; index++) {
        const last = index + 1 === n
        const take = last ? plainLen - index * chunkSize : chunkSize
        const opened = await aead.open(key, chunkNonce(index, last), body.subarray(at, at + take + TAG_LEN), new Uint8Array(0))
        at += take + TAG_LEN
        if (opened === null) {
            return damaged('auth')
        }
        plain.set(opened, out)
        out += take
    }
    return ok(plain)
}

/**
 * Opens a self-describing file (kind 9 or 10). `expected` is the id32 the file's own name
 * implies. Order: header class, exact length (shorter reads `short`), id32, decryption.
 */
export async function openSelf(keys: ObjectKeys, fileKind: number, expected: Uint8Array, bytes: Uint8Array, aead: AeadBackend = selectAead()): Promise<Result<Uint8Array>> {
    const parsed = parseHeader(bytes, fileKind)
    if (parsed.kind === 'refused') {
        return parsed
    }
    const header = parsed.value
    const total = HEADER_LEN + bodyLen(header.plainLen, header.chunkSize)
    if (bytes.length < total) {
        return refuse('short', 'length')
    }
    if (bytes.length > total) {
        return damaged('length')
    }
    if (!commitEquals(header.id32, expected)) {
        return damaged('id')
    }
    const rawKey = objectKeyBytes(keys, bytes.subarray(0, HEADER_LEN))
    try {
        return await openChunks(aead, rawKey, bytes.subarray(HEADER_LEN), header.plainLen, header.chunkSize)
    } finally {
        rawKey.fill(0)
    }
}

/** Opens an in-pack envelope: `H` is rebuilt from the entry, then the oid is recomputed from the plaintext. */
export async function openInPack(keys: ObjectKeys, entry: Entry, bytes: Uint8Array, aead: AeadBackend = selectAead()): Promise<Result<Uint8Array>> {
    const refusal = validateEntry(entry)
    if (refusal !== null) {
        return refusal
    }
    if (bytes.length !== entry.len) {
        return damaged('length')
    }
    const raw = headerBytes({ kind: entry.kind, chunkSize: entry.chunkSize, plainLen: entry.plainLen, salt: bytes.slice(0, SALT_LEN), id32: entry.oid })
    const rawKey = objectKeyBytes(keys, raw)
    try {
        const opened = await openChunks(aead, rawKey, bytes.subarray(SALT_LEN), entry.plainLen, entry.chunkSize)
        if (opened.kind === 'refused') {
            return opened
        }
        return commitEquals(oidOf(keys.id, entry.kind, opened.value), entry.oid) ? opened : damaged('oid')
    } finally {
        rawKey.fill(0)
    }
}

/** The index plaintext rules: count 1 to 2^20, contiguous from offset 0 to `packLen`, `len == objLen`, no duplicate oid. */
export function parseIndex(plain: Uint8Array): Result<PackIndex> {
    if (plain.length < INDEX_HEADER_LEN) {
        return damaged('index-short')
    }
    const view = new DataView(plain.buffer, plain.byteOffset, plain.length)
    const version = view.getUint16(0, true)
    if (version === 0) {
        return damaged('index-version')
    }
    if (version !== 1) {
        return newer('index-version')
    }
    const packId = new TextDecoder().decode(plain.subarray(4, 30))
    if (!isId26(packId)) {
        return damaged('index-pack-id')
    }
    const packLen = Number(view.getBigUint64(32, true))
    const count = view.getUint32(40, true)
    if (view.getUint16(2, true) !== 0 || view.getUint16(30, true) !== 0 || view.getUint32(44, true) !== 0) {
        return newer('index-reserved')
    }
    if (count === 0) {
        return damaged('index-count')
    }
    if (count > COUNT_CAP) {
        return newer('index-count')
    }
    if (plain.length !== INDEX_HEADER_LEN + ENTRY_LEN * count) {
        return damaged('index-size')
    }
    const entries: Entry[] = []
    const seen = new Set<string>()
    let next = 0
    for (let i = 0; i < count; i++) {
        const at = INDEX_HEADER_LEN + ENTRY_LEN * i
        if (plain[at + 61] !== 0 || plain[at + 62] !== 0 || plain[at + 63] !== 0) {
            return newer('entry-reserved')
        }
        const entry: Entry = {
            oid: plain.slice(at, at + 32),
            offset: Number(view.getBigUint64(at + 32, true)),
            len: Number(view.getBigUint64(at + 40, true)),
            plainLen: Number(view.getBigUint64(at + 48, true)),
            chunkSize: view.getUint32(at + 56, true),
            kind: plain[at + 60],
        }
        const refusal = validateEntry(entry)
        if (refusal !== null) {
            return refusal
        }
        if (entry.offset !== next) {
            return damaged('entry-offset')
        }
        next += entry.len
        const key = hex(entry.oid)
        if (seen.has(key)) {
            return damaged('entry-duplicate')
        }
        seen.add(key)
        entries.push(entry)
    }
    return next === packLen ? ok({ packId, packLen, entries }) : damaged('index-pack-len')
}

/** Opens a `.rti` named for `packId`: the id its name implies, authentication, the index rules, and that it names this pack. */
export async function openIndex(keys: ObjectKeys, packId: string, bytes: Uint8Array, aead: AeadBackend = selectAead()): Promise<Result<PackIndex>> {
    const opened = await openSelf(keys, KIND_INDEX, indexId32(keys.id, packId), bytes, aead)
    if (opened.kind === 'refused') {
        return opened
    }
    const index = parseIndex(opened.value)
    if (index.kind === 'refused') {
        return index
    }
    return index.value.packId === packId ? index : damaged('index-pack-id')
}

/** Opens object `i` of a pack from the pack's bytes and its index. */
export async function openPackObject(keys: ObjectKeys, index: PackIndex, rtp: Uint8Array, i: number, aead: AeadBackend = selectAead()): Promise<Result<Uint8Array>> {
    const entry = index.entries[i]
    return await openInPack(keys, entry, rtp.subarray(entry.offset, entry.offset + entry.len), aead)
}
