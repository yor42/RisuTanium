import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { selectAead, type AeadBackend } from '../rtb/sealed/aead'
import { deriveKek, type Kdf, type KdfParams } from '../rtb/sealed/kdf'
import { commitEquals } from '../rtb/sealed/keys'
import { DEFAULT_SEAL_PARAMS, MAX_LANES, M_CEIL_KIB, WORK_CAP } from '../rtb/sealed/policy'
import { isId26 } from './objectIds'
import { fromBase64, type SlotsListReply, type SyncNative } from './syncNative'

/**
 * Key schedule and slots of the sync folder (#410): `K_x = HKDF-SHA256(FK, salt = folderId,
 * info = "RTS v1 " || label)`; the 220-byte slot that wraps FK under an Argon2id key; and the
 * page's unlock, rewrap and init over the folder's slot commands. The folder rules (the
 * marker, which slots exist, which may be deleted) are Rust's; this side owns the password.
 * The caller owns the derived arrays and wipes them with `wipeSyncKeys`.
 */

const ENCODER = new TextEncoder()

export type KeyLabel = 'id' | 'enc' | 'commit'

export interface SyncKeys {
    readonly id: Uint8Array
    readonly enc: Uint8Array
    readonly commit: Uint8Array
}

export function deriveKey(fk: Uint8Array, folderId: string, label: KeyLabel): Uint8Array {
    return hkdf(sha256, fk, ENCODER.encode(folderId), ENCODER.encode(`RTS v1 ${label}`), 32)
}

export function deriveSyncKeys(fk: Uint8Array, folderId: string): SyncKeys {
    return { id: deriveKey(fk, folderId, 'id'), enc: deriveKey(fk, folderId, 'enc'), commit: deriveKey(fk, folderId, 'commit') }
}

export function wipeSyncKeys(keys: SyncKeys): void {
    keys.id.fill(0)
    keys.enc.fill(0)
    keys.commit.fill(0)
}

// ---------------------------------------------------------------- slot layout

export const SLOT_LEN = 220
/** Bytes of a slot the wrap authenticates as associated data. */
export const SLOT_AAD_LEN = 140
/** Candidates one unlock tries, newest first; more sets `extraSlots`. */
export const MAX_UNLOCK_SLOTS = 8
/** How old the opened key file must be before a folder that keeps old ones lets an opening delete them (MC-17362). */
const KEEP_OLD_SLOTS_MS = 120_000n
const FK_LEN = 32
const MAGIC = Uint8Array.of(0x52, 0x54, 0x53, 0x4b, 0x0d, 0x0a, 0x1a, 0x0a)
const HEAD_LEN = 10
const ID_BYTES = 26
const AT_KDF = 10
const AT_RESERVED_A = 11
const AT_LANES = 12
const AT_RESERVED_B = 14
const AT_MEM = 16
const AT_PASSES = 20
const AT_SALT = 24
const AT_FOLDER = 40
const AT_SLOT = 66
const AT_REPLACES = 92
const AT_RESERVED_C = 118
const AT_CREATED = 120
const AT_NONCE = 128
const AT_WRAPPED = 140
const AT_COMMIT = 188
const ALPHABET = '0123456789abcdefghijklmnopqrstuv'
const U64_MAX = (1n << 64n) - 1n

export type Rng = (n: number) => Uint8Array

export const systemRng: Rng = n => globalThis.crypto.getRandomValues(new Uint8Array(n))

/** A slot's fields. The arrays are copies; the caller never needs to wipe them. */
export interface ParsedSlot {
    readonly m: number
    readonly t: number
    readonly p: number
    readonly salt: Uint8Array
    readonly folderId: string
    readonly slotId: string
    readonly replaces: string | null
    readonly created: bigint
    readonly wrapNonce: Uint8Array
    readonly wrapped: Uint8Array
    readonly commit: Uint8Array
    /** Bytes 0..140, the wrap's associated data. */
    readonly aad: Uint8Array
}

export type SlotClassification =
    | { readonly class: 'damaged' | 'newer' | 'foreign' }
    | { readonly class: 'candidate', readonly slot: ParsedSlot }

function text26(bytes: Uint8Array, at: number): string | null {
    let out = ''
    for (let i = 0; i < ID_BYTES; i++) {
        const c = String.fromCharCode(bytes[at + i])
        if (!ALPHABET.includes(c)) {
            return null
        }
        out += c
    }
    return out
}

/**
 * The same classes as `classify_slot` in `slots.rs`, for a slot `size` bytes long of which
 * `bytes` holds the first part. No KDF runs here.
 */
export function classifySlot(name: string, bytes: Uint8Array, size: number, folderId: string): SlotClassification {
    if (size < HEAD_LEN || bytes.length < HEAD_LEN || MAGIC.some((b, i) => bytes[i] !== b)) {
        return { class: 'damaged' }
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const version = view.getUint16(8, true)
    if (version === 0) {
        return { class: 'damaged' }
    }
    if (version >= 2) {
        return { class: 'newer' }
    }
    if (size !== SLOT_LEN || bytes.length !== SLOT_LEN) {
        return { class: 'damaged' }
    }
    const p = view.getUint16(AT_LANES, true)
    const m = view.getUint32(AT_MEM, true)
    const t = view.getUint32(AT_PASSES, true)
    const reserved = bytes[AT_RESERVED_A] !== 0 || view.getUint16(AT_RESERVED_B, true) !== 0 || view.getUint16(AT_RESERVED_C, true) !== 0
    if (bytes[AT_KDF] >= 2 || m > M_CEIL_KIB || m * t > WORK_CAP || p > MAX_LANES || reserved) {
        return { class: 'newer' }
    }
    if (bytes[AT_KDF] === 0 || p === 0 || t === 0 || m < 8 * p) {
        return { class: 'damaged' }
    }
    const slotId = text26(bytes, AT_SLOT)
    const slotFolder = text26(bytes, AT_FOLDER)
    if (slotId === null || slotFolder === null || slotId !== name) {
        return { class: 'damaged' }
    }
    let replaces: string | null = null
    if (bytes.subarray(AT_REPLACES, AT_REPLACES + ID_BYTES).some(b => b !== 0)) {
        replaces = text26(bytes, AT_REPLACES)
        if (replaces === null) {
            return { class: 'damaged' }
        }
    }
    if (slotFolder !== folderId) {
        return { class: 'foreign' }
    }
    return {
        class: 'candidate',
        slot: {
            m,
            t,
            p,
            salt: bytes.slice(AT_SALT, AT_SALT + 16),
            folderId: slotFolder,
            slotId,
            replaces,
            created: view.getBigUint64(AT_CREATED, true),
            wrapNonce: bytes.slice(AT_NONCE, AT_NONCE + 12),
            wrapped: bytes.slice(AT_WRAPPED, AT_WRAPPED + 48),
            commit: bytes.slice(AT_COMMIT, AT_COMMIT + 32),
            aad: bytes.slice(0, SLOT_AAD_LEN),
        },
    }
}

/** The order of slots: (`created`, `slotId`). */
export function slotOrder(a: { readonly created: bigint, readonly slotId: string }, b: { readonly created: bigint, readonly slotId: string }): number {
    if (a.created !== b.created) {
        return a.created < b.created ? -1 : 1
    }
    return a.slotId === b.slotId ? 0 : a.slotId < b.slotId ? -1 : 1
}

/** Whether `s` may delete `t`: it names `t` in `replaces`, or it orders after it. */
export function mayDelete(s: ParsedSlot, t: ParsedSlot): boolean {
    return s.replaces === t.slotId || slotOrder(s, t) > 0
}

export function randomId26(rng: Rng): string {
    const bytes = rng(ID_BYTES)
    let out = ''
    for (let i = 0; i < ID_BYTES; i++) {
        out += ALPHABET[bytes[i] & 31]
    }
    return out
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
    return a.length === b.length && commitEquals(a, b)
}

// ---------------------------------------------------------------- building and opening

export interface BuildSlotInput {
    readonly fk: Uint8Array
    readonly folderId: string
    readonly slotId: string
    readonly replaces: string | null
    readonly created: bigint
    readonly password: Uint8Array
    readonly kdf?: Kdf
    readonly aead?: AeadBackend
    /** Argon2id memory (KiB) and passes; the default is the sealed `.rtb` writer's. */
    readonly cost?: { readonly m: number, readonly t: number }
    readonly rng?: Rng
}

/** The 220-byte slot that wraps `fk` under the password. The KEK is wiped on every path. */
export async function buildSlotWith(input: BuildSlotInput): Promise<Uint8Array> {
    const { fk, folderId, slotId, replaces, created, password } = input
    const kdf = input.kdf ?? deriveKek
    const aead = input.aead ?? selectAead()
    const rng = input.rng ?? systemRng
    const cost = input.cost ?? DEFAULT_SEAL_PARAMS
    if (fk.length !== FK_LEN || !isId26(folderId) || !isId26(slotId) || (replaces !== null && !isId26(replaces))) {
        throw new RangeError('a slot takes a 32-byte key and 26-character ids')
    }
    if (created < 0n || created > U64_MAX) {
        throw new RangeError('created is a u64')
    }
    const out = new Uint8Array(SLOT_LEN)
    const view = new DataView(out.buffer)
    out.set(MAGIC, 0)
    view.setUint16(8, 1, true)
    out[AT_KDF] = 1
    view.setUint16(AT_LANES, 1, true)
    view.setUint32(AT_MEM, cost.m, true)
    view.setUint32(AT_PASSES, cost.t, true)
    const salt = rng(16)
    out.set(salt, AT_SALT)
    out.set(ENCODER.encode(folderId), AT_FOLDER)
    out.set(ENCODER.encode(slotId), AT_SLOT)
    if (replaces !== null) {
        out.set(ENCODER.encode(replaces), AT_REPLACES)
    }
    view.setBigUint64(AT_CREATED, created, true)
    const nonce = rng(12)
    out.set(nonce, AT_NONCE)
    const params: KdfParams = { m: cost.m, t: cost.t, p: 1 }
    const kek = await kdf(password, salt, params)
    try {
        const wrapped = await aead.seal(await aead.importKey(kek), nonce, fk, out.subarray(0, SLOT_AAD_LEN))
        out.set(wrapped, AT_WRAPPED)
    } finally {
        kek.fill(0)
    }
    const commit = deriveKey(fk, folderId, 'commit')
    out.set(commit, AT_COMMIT)
    commit.fill(0)
    return out
}

export type OpenOutcome =
    | { readonly kind: 'ok', readonly fk: Uint8Array }
    | { readonly kind: 'gcmFail' }
    | { readonly kind: 'commitFail' }

/** KDF, unwrap, then the constant-time commitment check. KEK, a refused FK and K_commit are wiped. */
export async function openSlot(slot: ParsedSlot, password: Uint8Array, kdf: Kdf, aead: AeadBackend): Promise<OpenOutcome> {
    const kek = await kdf(password, slot.salt, { m: slot.m, t: slot.t, p: slot.p })
    try {
        const fk = await aead.open(await aead.importKey(kek), slot.wrapNonce, slot.wrapped, slot.aad)
        if (fk === null) {
            return { kind: 'gcmFail' }
        }
        const commit = deriveKey(fk, slot.folderId, 'commit')
        const same = commitEquals(commit, slot.commit)
        commit.fill(0)
        if (!same) {
            fk.fill(0)
            return { kind: 'commitFail' }
        }
        return { kind: 'ok', fk }
    } finally {
        kek.fill(0)
    }
}

// ---------------------------------------------------------------- unlock, rewrap, init

export interface SlotOptions {
    readonly kdf?: Kdf
    readonly aead?: AeadBackend
    readonly rng?: Rng
    readonly now?: () => number
    readonly cost?: { readonly m: number, readonly t: number }
}

/** `kept`: a password change left the old key files for a later opening. */
export type PruneOutcome = 'done' | 'skipped' | 'failed' | 'kept'

export type NotOpened =
    | { readonly kind: 'marker', readonly state: 'absent' | 'newer' | 'damaged', readonly copies: boolean }
    | { readonly kind: 'newer' }
    | { readonly kind: 'slotsDamaged' }
    | { readonly kind: 'wrong', readonly damagedPresent: boolean, readonly extraSlots: boolean }
    | { readonly kind: 'slotsArriving' }

export type UnlockResult =
    | {
        readonly kind: 'ok'
        readonly slotId: string
        readonly folderId: string
        readonly created: bigint
        /** The folder key; the caller owns it and wipes it. */
        readonly fk: Uint8Array
        readonly newerPresent: boolean
        readonly extraSlots: boolean
        readonly prune: PruneOutcome
    }
    | NotOpened

function parseCandidates(reply: SlotsListReply): { readonly candidates: ParsedSlot[], readonly unparsed: boolean } {
    const candidates: ParsedSlot[] = []
    let unparsed = false
    for (const entry of reply.slots) {
        const bytes = fromBase64(entry.bytes)
        const got = reply.folderId === null ? { class: 'damaged' as const } : classifySlot(entry.slotId, bytes, bytes.length, reply.folderId)
        if (got.class === 'candidate') {
            candidates.push(got.slot)
        } else {
            unparsed = true
        }
    }
    candidates.sort((a, b) => slotOrder(b, a))
    return { candidates, unparsed }
}

/**
 * Tries at most `MAX_UNLOCK_SLOTS` candidates, newest first. After an open by a slot with no
 * newer slot beside it, and only when no candidate names it in `replaces` and it may delete
 * another, it asks Rust to prune. A wrong password writes nothing.
 */
export async function unlock(native: SyncNative, password: Uint8Array, options: SlotOptions = {}): Promise<UnlockResult> {
    const kdf = options.kdf ?? deriveKek
    const aead = options.aead ?? selectAead()
    const reply = await native.slotsList()
    if (reply.marker !== 'ok' || reply.folderId === null) {
        return { kind: 'marker', state: reply.marker === 'ok' ? 'damaged' : reply.marker, copies: reply.copies }
    }
    const { candidates, unparsed } = parseCandidates(reply)
    const damagedPresent = reply.damagedPresent || unparsed
    const tried = candidates.slice(0, MAX_UNLOCK_SLOTS)
    const extraSlots = candidates.length > MAX_UNLOCK_SLOTS
    let commitFail = 0
    for (const slot of tried) {
        const outcome = await openSlot(slot, password, kdf, aead)
        if (outcome.kind === 'commitFail') {
            commitFail++
        } else if (outcome.kind === 'ok') {
            const young = reply.keepsOldSlots === true && isYoung(slot, (options.now ?? Date.now)())
            const prune = await pruneAfterOpen(native, slot, candidates, reply.newerPresent || young)
            return {
                kind: 'ok',
                slotId: slot.slotId,
                folderId: slot.folderId,
                created: slot.created,
                fk: outcome.fk,
                newerPresent: reply.newerPresent,
                extraSlots,
                prune,
            }
        }
    }
    if (reply.newerPresent) {
        return { kind: 'newer' }
    }
    if (commitFail > 0 || (candidates.length === 0 && damagedPresent) || reply.tooMany) {
        return { kind: 'slotsDamaged' }
    }
    if (candidates.length === 0) {
        return { kind: 'slotsArriving' }
    }
    return { kind: 'wrong', damagedPresent, extraSlots }
}

/** Whether `slot` was written less than two minutes ago by its own time. A time in the future is not young. */
function isYoung(slot: ParsedSlot, now: number): boolean {
    const age = BigInt(now) - slot.created
    return age >= 0n && age < KEEP_OLD_SLOTS_MS
}

async function pruneAfterOpen(native: SyncNative, opened: ParsedSlot, candidates: readonly ParsedSlot[], hold: boolean): Promise<PruneOutcome> {
    const named = candidates.some(c => c.replaces === opened.slotId)
    const deletable = candidates.some(c => c.slotId !== opened.slotId && mayDelete(opened, c))
    if (hold || named || !deletable) {
        return 'skipped'
    }
    try {
        await native.slotsPrune(opened.slotId)
        return 'done'
    } catch {
        return 'failed'
    }
}

export type RewrapResult =
    | { readonly kind: 'ok', readonly slotId: string, readonly created: bigint, readonly prune: PruneOutcome }
    | { readonly kind: 'unlock', readonly result: NotOpened }
    | { readonly kind: 'newer' }
    | { readonly kind: 'failed', readonly stage: 'created-overflow' | 'verify' | 'publish' | 'readback' }

/**
 * Changes the password: unlock with the old one, write a new slot that replaces the opened
 * one with `created` above it, verify it opens with the new password, publish, read it back
 * and only then prune, unless the folder keeps old key files. A newer slot beside the opened one stops it before anything is built.
 */
export async function rewrap(native: SyncNative, oldPassword: Uint8Array, newPassword: Uint8Array, options: SlotOptions = {}): Promise<RewrapResult> {
    const kdf = options.kdf ?? deriveKek
    const aead = options.aead ?? selectAead()
    const rng = options.rng ?? systemRng
    const now = options.now ?? Date.now
    const opened = await unlock(native, oldPassword, options)
    if (opened.kind !== 'ok') {
        return { kind: 'unlock', result: opened }
    }
    const { fk } = opened
    try {
        if (opened.newerPresent) {
            return { kind: 'newer' }
        }
        if (opened.created >= U64_MAX) {
            return { kind: 'failed', stage: 'created-overflow' }
        }
        const stamp = BigInt(now())
        const created = stamp > opened.created ? stamp : opened.created + 1n
        const slotId = randomId26(rng)
        const slot = await buildSlotWith({ fk, folderId: opened.folderId, slotId, replaces: opened.slotId, created, password: newPassword, kdf, aead, rng, cost: options.cost })
        if (!await verifySlot(slot, slotId, opened.folderId, newPassword, fk, kdf, aead)) {
            return { kind: 'failed', stage: 'verify' }
        }
        try {
            await native.slotPublish(slot)
        } catch {
            return { kind: 'failed', stage: 'publish' }
        }
        let back: SlotsListReply
        try {
            back = await native.slotsList()
        } catch {
            return { kind: 'failed', stage: 'readback' }
        }
        const stored = back.slots.find(entry => entry.slotId === slotId)
        if (stored === undefined || !equalBytes(fromBase64(stored.bytes), slot)) {
            return { kind: 'failed', stage: 'readback' }
        }
        let prune: PruneOutcome = back.keepsOldSlots === true ? 'kept' : 'done'
        if (prune === 'done') {
            try {
                await native.slotsPrune(slotId)
            } catch {
                prune = 'failed'
            }
        }
        return { kind: 'ok', slotId, created, prune }
    } finally {
        fk.fill(0)
    }
}

/** Whether `slot` is a candidate that opens with `password` to exactly `fk`. */
async function verifySlot(slot: Uint8Array, slotId: string, folderId: string, password: Uint8Array, fk: Uint8Array, kdf: Kdf, aead: AeadBackend): Promise<boolean> {
    const got = classifySlot(slotId, slot, slot.length, folderId)
    if (got.class !== 'candidate') {
        return false
    }
    const outcome = await openSlot(got.slot, password, kdf, aead)
    if (outcome.kind !== 'ok') {
        return false
    }
    const same = equalBytes(outcome.fk, fk)
    outcome.fk.fill(0)
    return same
}

export type InitResult =
    | { readonly kind: 'created', readonly folderId: string, readonly slotId: string, readonly fk: Uint8Array }
    | { readonly kind: 'begin', readonly state: 'leftoverData' | 'markerOk' | 'markerNewer' | 'markerDamaged' }
    | { readonly kind: 'commit', readonly state: 'joinExisting' | 'leftoverData' | 'markerNewer' | 'markerDamaged' }
    | { readonly kind: 'failed', readonly stage: 'verify' }

/**
 * A new folder: Rust hands out fresh ids when the folder holds nothing, the page makes the
 * folder key and the first slot, verifies it opens, and Rust writes the slot, then the
 * marker. A folder that already has a marker or data is never written to.
 */
export async function initFolder(native: SyncNative, password: Uint8Array, options: SlotOptions = {}): Promise<InitResult> {
    const kdf = options.kdf ?? deriveKek
    const aead = options.aead ?? selectAead()
    const rng = options.rng ?? systemRng
    const now = options.now ?? Date.now
    const begin = await native.initBegin()
    if (begin.state !== 'fresh') {
        return { kind: 'begin', state: begin.state }
    }
    if (begin.folderId === null || begin.slotId === null) {
        throw new Error('a fresh init carries ids')
    }
    const { folderId, slotId } = begin
    const fk = rng(FK_LEN)
    try {
        const slot = await buildSlotWith({ fk, folderId, slotId, replaces: null, created: BigInt(now()), password, kdf, aead, rng, cost: options.cost })
        if (!await verifySlot(slot, slotId, folderId, password, fk, kdf, aead)) {
            fk.fill(0)
            return { kind: 'failed', stage: 'verify' }
        }
        const done = await native.initCommit(slot, folderId, slotId)
        if (done.state === 'created') {
            return { kind: 'created', folderId, slotId, fk }
        }
        fk.fill(0)
        return { kind: 'commit', state: done.state }
    } catch (error) {
        // Every throw leaves no folder key behind; only a created folder hands it to the caller.
        fk.fill(0)
        throw error
    }
}
