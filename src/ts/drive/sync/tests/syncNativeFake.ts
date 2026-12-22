import { toBase64, SyncNativeError, HELD_OWNER, PUT_CHANGED, PUT_INTERNAL, PUT_MISMATCH, PUT_OK, PUT_RETURNED, PUT_UNREADABLE } from '../syncNative'
import type {
    AssetPutResult, AssetReq, BaseReadReply, HashResult, InitBeginReply, InitCommitState, JsonValue, NeedItem, ObjFrame, ObjRead, PruneReply, PutResult,
    RecoverReply, SlotsListReply, SyncNative, SyncSessionNative, ViewReply,
} from '../syncNative'
import { classifySlot } from '../syncKeys'
import { id32FromText, id32ToText, oidOf } from '../objectIds'
import { sha256 } from '@noble/hashes/sha2.js'
import type { RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { classifyRoot, type RootBody } from '../snapshotRoot'
import type { Kdf } from '../../rtb/sealed/kdf'
import type { SideBackends } from '../../rtb/sideStores'
import type { ForageStoreConfig } from '../../rtb/sideStoreConfig'
import type { MemoryByteStore } from 'src/ts/process/files/tests/memoryByteStore'
import type { MemoryBackend } from 'src/ts/storage/store2/backend'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { buildSlotWith, deriveKey } from '../syncKeys'
import type { PushDeps, PushInput, PushResult } from '../syncPush'

/**
 * A recording fake of the whole native surface of the sync folder (#410 S3b): the slot commands and the key session, over an
 * in-memory folder (packs of objects, roots) and an in-memory base record with its tables. It follows Rust's rules where the
 * page depends on them (`order`, `busy`, `session-gone`, `newer`, a verify-failed snapId never adopted, `pending` durable
 * before the first pack, the table durable before the record names it) and nothing else. A test plants state with the
 * helpers, names crash points with `crashAt`, and reads the call log and the keys the page handed over.
 *
 * Crash points are `before:<command>` and `after:<command>` (for example `after:pushPrepare`): the command either did not run or
 * ran and its effect is durable, and the call then throws `CrashError`, as a killed page would leave it.
 */

/** An answer of `putAssets` naming request `owner`. */
export function owned(owner: number, result: PutResult): AssetPutResult {
    return { owner, status: result.status, oid: result.oid }
}

/** An answer of `putAssets` naming no request: an object an abandoned pack handed back. */
export function held(result: PutResult): AssetPutResult {
    return owned(HELD_OWNER, result)
}

export class CrashError extends Error {
    readonly point: string

    constructor(point: string) {
        super(`crash at ${point}`)
        this.name = 'CrashError'
        this.point = point
    }
}

export interface FakeBase {
    snapId: string
    state: string
    manifestOid: string
    lineage: string[]
    tableGen: number
    tableCheck: string
}

export interface FakePending {
    kind: 'push'
    snapId: string
    packs: string[]
    choice: JsonValue | null
    tableGen: number | null
    tableCheck: string | null
    baseState: string | null
}

export interface FakeRecord {
    base: FakeBase | null
    pending: FakePending | null
    verifyFailed: string[]
}

export interface FakeRoot {
    snapId: string
    state: 'ok' | 'damaged' | 'newer'
    plain: Uint8Array | null
}

export interface FakeObject {
    kind: number
    plain: Uint8Array
}

type Phase = 'idle' | 'begun' | 'prepared' | 'published' | 'verified' | 'advanced' | 'repair' | 'failed'

function idBytes(text: string): Uint8Array {
    const out = id32FromText(text)
    if (out === null) {
        throw new Error('Not an oid text')
    }
    return out
}

function checkOf(bytes: Uint8Array): string {
    let h = 5381
    for (const byte of bytes) {
        h = ((h * 33) ^ byte) >>> 0
    }
    return `chk${h.toString(16)}`
}

export class FakeSyncNative implements SyncNative, SyncSessionNative {
    // ---- the folder
    readonly objects = new Map<string, FakeObject>()
    readonly roots = new Map<string, FakeRoot>()
    /** Object oids whose every location fails to open. */
    readonly damaged = new Set<string>()
    /** Oids whose bytes changed since they were hashed: the put answers a mismatch. */
    readonly mismatch = new Set<string>()
    /** Asset files Rust can read, by store key. */
    readonly assets = new Map<string, Uint8Array>()
    /** Called at every asset read; a returned array replaces the file's bytes for that read (a source changing under the seal). */
    assetRead: ((key: string) => Uint8Array | undefined) | null = null
    /** The oids of the objects in this device's pending packs, kept across a crash. */
    readonly pendingOids = new Set<string>()
    /** Seal the open pack after this many objects (0: only at a class change or at the prepare). */
    packObjects = 0
    private packClass: number | null = null
    /** Every object put, in order: oid text and kind byte. */
    readonly putLog: { oid: string, kind: number }[] = []
    newerIndex = false
    // ---- the device
    record: FakeRecord | null = null
    recordDamaged = false
    recordNewer = false
    readonly tables = new Map<number, Uint8Array>()
    /** Table generations whose bytes fail the recorded check. */
    readonly rottedTables = new Set<number>()
    // ---- the session
    readonly keyCopies: { kId: Uint8Array, kEnc: Uint8Array, folderId: string }[] = []
    readonly keyRefs: { kId: Uint8Array, kEnc: Uint8Array }[] = []
    running = false
    /** Every `sessionClose` call and whether it asked to drop the dirty base record. */
    readonly closes: { discard: boolean }[] = []
    /** Called with the command name at the start of every native call: lets a test observe the page state while a call is in flight. */
    onCall: ((name: string) => void) | null = null
    folderId: string
    private token = 0
    private nextToken = 1
    // ---- the push
    private phase: Phase = 'idle'
    private heldPacks: FakeObject[] = []
    private heldOids: string[] = []
    private rootBody: { snapId: string, lineage: string[], supersedes: string[], manifestOid: string } | null = null
    private streamed: { kind: number, oid: Uint8Array, parts: Uint8Array[] } | null = null
    /** Closures whose verify fails: the snapId of the root and nothing else. */
    readonly failVerify = new Set<string>()
    /** Every `pushVerify` call: the pending snapId it ran for and the closure oids it was given. */
    readonly verifiedClosures: { snapId: string, closure: string[] }[] = []
    // ---- recording
    readonly log: string[] = []
    /** Every oid text a `readObjects` asked for. */
    readonly readRequests: string[] = []
    overlapped = false
    private inFlight = 0
    private readonly crashes = new Set<string>()
    // ---- the slots
    readonly slotFiles = new Map<string, Uint8Array>()
    marker: 'absent' | 'ok' | 'newer' | 'damaged' = 'ok'
    initState: InitBeginReply = { state: 'fresh', folderId: null, slotId: null }
    commitState: InitCommitState = 'created'

    constructor(folderId: string) {
        this.folderId = folderId
    }

    crashAt(...points: string[]): void {
        for (const point of points) {
            this.crashes.add(point)
        }
    }

    // ---- planting

    plantRoot(snapId: string, plain: Uint8Array | null, state: FakeRoot['state'] = 'ok'): void {
        this.roots.set(snapId, { snapId, state, plain })
    }

    plantObject(oid: Uint8Array, kind: number, plain: Uint8Array): void {
        this.objects.set(id32ToText(oid), { kind, plain })
    }

    ensureRecord(): FakeRecord {
        this.record ??= { base: null, pending: null, verifyFailed: [] }
        return this.record
    }

    /** A base whose table file is `table` at generation `gen`, or gone when `table` is null. */
    setBase(snapId: string, state: string, table: Uint8Array | null, gen = 1, lineage: string[] = []): FakeBase {
        const record = this.ensureRecord()
        const base: FakeBase = { snapId, state, manifestOid: 'm'.repeat(52), lineage, tableGen: gen, tableCheck: table === null ? 'none' : checkOf(table) }
        record.base = base
        if (table !== null) {
            this.tables.set(gen, table.slice())
        }
        return base
    }

    /** What the next run sees: sessions and the push machine reset, the folder and the device state kept. */
    restart(): void {
        this.running = false
        this.token = 0
        this.phase = 'idle'
        this.heldPacks = []
        this.heldOids = []
        this.streamed = null
        this.packClass = null
        this.crashes.clear()
        this.inFlight = 0
    }

    // ---- plumbing

    private async call<T>(name: string, run: () => T | Promise<T>, needsToken: number | null = null): Promise<T> {
        this.log.push(name)
        this.onCall?.(name)
        this.inFlight++
        if (this.inFlight > 1) {
            this.overlapped = true
        }
        try {
            await Promise.resolve()
            if (needsToken !== null && (!this.running || needsToken !== this.token)) {
                throw new SyncNativeError('session-gone')
            }
            this.hit(`before:${name}`)
            const result = await run()
            this.hit(`after:${name}`)
            return result
        } finally {
            this.inFlight--
        }
    }

    private hit(point: string): void {
        if (this.crashes.has(point)) {
            throw new CrashError(point)
        }
    }

    private order(): never {
        throw new SyncNativeError('order')
    }

    private usableRecord(): FakeRecord {
        if (this.recordNewer) {
            throw new SyncNativeError('newer')
        }
        if (this.recordDamaged) {
            throw new SyncNativeError('base-damaged')
        }
        return this.ensureRecord()
    }

    // ---- slots

    slotsList(): Promise<SlotsListReply> {
        return this.call('slotsList', () => {
            const slots = []
            let newerPresent = false
            let damagedPresent = false
            for (const [slotId, bytes] of this.slotFiles) {
                const got = classifySlot(slotId, bytes, bytes.length, this.folderId)
                if (got.class === 'candidate') {
                    slots.push({ slotId, created: Number(got.slot.created), replaces: got.slot.replaces, bytes: toBase64(bytes) })
                } else if (got.class === 'newer') {
                    newerPresent = true
                } else if (got.class === 'damaged') {
                    damagedPresent = true
                }
            }
            slots.sort((a, b) => b.created - a.created)
            return {
                marker: this.marker,
                copies: false,
                folderId: this.marker === 'ok' ? this.folderId : null,
                created: null,
                slots,
                newerPresent,
                damagedPresent,
                tooMany: false,
            }
        })
    }

    initBegin(): Promise<InitBeginReply> {
        return this.call('initBegin', () => this.initState)
    }

    initCommit(slot: Uint8Array, _folderId: string, slotId: string): Promise<{ state: InitCommitState }> {
        return this.call('initCommit', () => {
            if (this.commitState === 'created') {
                this.slotFiles.set(slotId, slot)
            }
            return { state: this.commitState }
        })
    }

    slotPublish(slot: Uint8Array): Promise<{ flushed: boolean }> {
        return this.call('slotPublish', () => {
            this.slotFiles.set(`published-${this.slotFiles.size}`, slot)
            return { flushed: true }
        })
    }

    slotsPrune(keep: string): Promise<PruneReply> {
        return this.call(`slotsPrune:${keep}`, () => ({ deleted: [], sizeChanged: [] }))
    }

    // ---- session

    sessionOpen(kId: Uint8Array, kEnc: Uint8Array, folderId: string): Promise<{ token: number, newlyBound: boolean }> {
        return this.call('sessionOpen', () => {
            if (this.running) {
                throw new SyncNativeError('busy')
            }
            if (folderId !== this.folderId) {
                throw new SyncNativeError('folder-changed')
            }
            this.keyCopies.push({ kId: kId.slice(), kEnc: kEnc.slice(), folderId })
            this.keyRefs.push({ kId, kEnc })
            this.running = true
            this.token = this.nextToken++
            this.phase = 'idle'
            return { token: this.token, newlyBound: false }
        })
    }

    sessionClose(token: number, discard?: boolean): Promise<void> {
        return this.call('sessionClose', () => {
            this.closes.push({ discard: discard === true })
            if (this.running && token === this.token) {
                this.running = false
            }
        })
    }

    view(token: number): Promise<ViewReply> {
        return this.call('view', () => ({
            roots: [...this.roots.values()].map(root => ({
                snapId: root.snapId, state: root.state, row: root.state === 'ok' ? null : root.state, size: root.plain?.length ?? 0,
                plain: root.state === 'ok' ? root.plain : null, sightings: null,
            })),
            damagedIndexes: [],
            newerIndexes: this.newerIndex ? [{ pack: 'p'.repeat(26), row: 'newer', sightings: null }] : [],
            shortIndexes: [],
            completePacks: 0,
            objects: this.objects.size,
            blocked: 0,
            newer: this.newerIndex || [...this.roots.values()].some(root => root.state === 'newer'),
        }), token)
    }

    readObjects(token: number, oids: readonly Uint8Array[]): Promise<ObjRead[]> {
        return this.call('readObjects', () => oids.map((oid): ObjRead => {
            const text = id32ToText(oid)
            this.readRequests.push(text)
            const held = this.objects.get(text)
            if (held === undefined) {
                return { status: 'missing', oid }
            }
            if (this.damaged.has(text)) {
                return { status: 'damaged', oid }
            }
            return { status: 'ok', oid, kind: held.kind, plain: held.plain }
        }), token)
    }

    need(token: number, items: readonly NeedItem[]): Promise<boolean[]> {
        return this.call('need', () => items.map(item => {
            const text = id32ToText(item.oid)
            const pendingHas = this.pendingOids.has(text)
            const present = item.inR && this.objects.has(text) && !this.damaged.has(text)
            return !(present || pendingHas)
        }), token)
    }

    baseRead(token: number): Promise<BaseReadReply> {
        return this.call('baseRead', () => {
            if (this.recordNewer) {
                throw new SyncNativeError('newer')
            }
            if (this.recordDamaged) {
                return { status: 'damaged', summary: null, table: new Uint8Array(0) }
            }
            if (this.record === null) {
                return { status: 'missing', summary: null, table: new Uint8Array(0) }
            }
            const { base, pending, verifyFailed } = this.record
            let table: 'none' | 'ok' | 'missing' | 'damaged' = 'none'
            let bytes = new Uint8Array(0)
            if (base !== null) {
                const held = this.tables.get(base.tableGen)
                if (held === undefined) {
                    table = 'missing'
                } else if (this.rottedTables.has(base.tableGen) || checkOf(held) !== base.tableCheck) {
                    table = 'damaged'
                } else {
                    table = 'ok'
                    bytes = held.slice()
                }
            }
            return {
                status: 'ok',
                summary: {
                    v: 1,
                    folderId: this.folderId,
                    base,
                    pending: pending === null ? null : {
                        kind: pending.kind,
                        snapId: pending.snapId,
                        packs: pending.packs,
                        startedAt: 1,
                        ...(pending.choice === null ? {} : { choice: pending.choice }),
                        ...(pending.tableGen === null ? {} : { tableGen: pending.tableGen }),
                        ...(pending.tableCheck === null ? {} : { tableCheck: pending.tableCheck }),
                        ...(pending.baseState === null ? {} : { baseState: pending.baseState }),
                    },
                    verifyFailed,
                    table,
                },
                table: bytes,
            }
        }, token)
    }

    recover(token: number): Promise<RecoverReply> {
        return this.call('recover', () => {
            if (this.recordNewer) {
                throw new SyncNativeError('newer')
            }
            if (this.recordDamaged) {
                throw new SyncNativeError('base-damaged')
            }
            const reply = (action: string, snapId: string | null, packs: number): RecoverReply => ({ action, snapId, packs, tablesRemoved: 0, tempsRemoved: 0 })
            const pending = this.record?.pending ?? null
            const record = this.record
            if (record === null || pending === null) {
                return reply('none', null, 0)
            }
            if (record.verifyFailed.includes(pending.snapId)) {
                return reply('verify-failed', pending.snapId, pending.packs.length)
            }
            if (!this.roots.has(pending.snapId)) {
                return reply('absent', pending.snapId, pending.packs.length)
            }
            this.phase = 'published'
            this.adoptRootBody(pending.snapId)
            return reply('present', pending.snapId, pending.packs.length)
        }, token)
    }

    // ---- push

    pushBegin(token: number, snapId: string, choice?: JsonValue): Promise<{ carried: number }> {
        return this.call('pushBegin', () => {
            if (this.phase !== 'idle' && this.phase !== 'advanced' && this.phase !== 'begun' && this.phase !== 'failed') {
                this.order()
            }
            const record = this.usableRecord()
            if (this.newerIndex || [...this.roots.values()].some(root => root.state === 'newer')) {
                throw new SyncNativeError('newer')
            }
            const carried = record.pending?.packs ?? []
            record.pending = { kind: 'push', snapId, packs: [...carried], choice: choice ?? null, tableGen: null, tableCheck: null, baseState: null }
            this.phase = 'begun'
            this.heldPacks = []
            this.heldOids = []
            return { carried: carried.length }
        }, token)
    }

    private kId(): Uint8Array | null {
        return this.keyCopies.length === 0 ? null : this.keyCopies[this.keyCopies.length - 1].kId
    }

    private classOf(kind: number): number {
        return kind === 1 ? 0 : kind === 5 ? 1 : kind === 3 || kind === 4 ? 2 : 3
    }

    /** Rust's rule: an object under an oid the open pack already holds answers ok without its bytes being read (`pack.rs` `Duplicate`). */
    private packHolds(kind: number, text: string): boolean {
        return this.packClass === this.classOf(kind) && this.heldOids.includes(text)
    }

    private store(kind: number, oid: Uint8Array, plain: Uint8Array): PutResult {
        const text = id32ToText(oid)
        if (this.packHolds(kind, text)) {
            return { status: PUT_OK, oid }
        }
        const kId = this.kId()
        const hashed = this.mismatch.has(text) || (kId !== null && id32ToText(oidOf(kId, kind, plain)) !== text)
        if (hashed) {
            // A page-built tree kind has no source to change: Rust answers internal for it.
            return { status: kind === 1 || kind === 3 || kind === 4 || kind === 5 ? PUT_MISMATCH : PUT_INTERNAL, oid }
        }
        const cls = this.classOf(kind)
        if (this.packClass !== null && this.packClass !== cls) {
            this.flushPack()
        }
        this.packClass = cls
        this.heldPacks.push({ kind, plain })
        this.heldOids.push(text)
        this.putLog.push({ oid: text, kind })
        if (this.packObjects > 0 && this.heldPacks.length >= this.packObjects) {
            this.flushPack()
        }
        return { status: PUT_OK, oid }
    }

    putObjects(token: number, frames: readonly ObjFrame[]): Promise<PutResult[]> {
        return this.call('putObjects', () => {
            if (this.phase !== 'begun' && this.phase !== 'repair') {
                this.order()
            }
            return frames.map(frame => this.store(frame.kind, frame.oid, frame.plain))
        }, token)
    }

    objOpen(token: number, kind: number, oid: Uint8Array, _plainLen: number): Promise<PutResult[]> {
        return this.call('objOpen', () => {
            if ((this.phase !== 'begun' && this.phase !== 'repair') || this.streamed !== null) {
                this.order()
            }
            this.streamed = { kind, oid, parts: [] }
            return []
        }, token)
    }

    objWrite(token: number, bytes: Uint8Array): Promise<PutResult[]> {
        return this.call('objWrite', () => {
            if (this.streamed === null) {
                this.order()
            }
            this.streamed.parts.push(bytes.slice())
            return []
        }, token)
    }

    objClose(token: number): Promise<PutResult[]> {
        return this.call('objClose', () => {
            const open = this.streamed
            if (open === null) {
                this.order()
            }
            this.streamed = null
            const plain = new Uint8Array(open.parts.reduce((n, part) => n + part.length, 0))
            let at = 0
            for (const part of open.parts) {
                plain.set(part, at)
                at += part.length
            }
            return [this.store(open.kind, open.oid, plain)]
        }, token)
    }

    hashAssets(token: number, reqs: readonly AssetReq[]): Promise<HashResult[]> {
        return this.call('hashAssets', () => reqs.map((req): HashResult => {
            if (!req.literal) {
                return { status: PUT_OK, oid: req.oid, size: 0 }
            }
            const bytes = this.assetBytes(req.key)
            const kId = this.kId()
            if (bytes === undefined || kId === null) {
                return { status: PUT_UNREADABLE, oid: req.oid, size: 0 }
            }
            return { status: PUT_OK, oid: oidOf(kId, 3, bytes), size: bytes.length }
        }), token)
    }

    putAssets(token: number, reqs: readonly AssetReq[]): Promise<AssetPutResult[]> {
        return this.call('putAssets', () => {
            if (this.phase !== 'begun' && this.phase !== 'repair') {
                this.order()
            }
            return reqs.map((req, owner) => owned(owner, this.putAsset(req)))
        }, token)
    }

    private assetBytes(key: string): Uint8Array | undefined {
        return this.assetRead?.(key) ?? this.assets.get(key)
    }

    /** Rust's rule: a source that no longer hashes to its oid is `unreadable` when hash-named, re-hashed and sealed once more when literal. */
    private putAsset(req: AssetReq): PutResult {
        const kId = this.kId()
        if (this.packHolds(3, id32ToText(req.oid)) && this.assets.has(req.key)) {
            return { status: PUT_OK, oid: req.oid }
        }
        const first = this.assetBytes(req.key)
        if (first === undefined || kId === null) {
            return { status: PUT_UNREADABLE, oid: req.oid }
        }
        if (id32ToText(oidOf(kId, 3, first)) === id32ToText(req.oid)) {
            return this.store(3, req.oid, first)
        }
        if (!req.literal) {
            return { status: PUT_UNREADABLE, oid: req.oid }
        }
        const second = this.assetBytes(req.key)
        if (second === undefined) {
            return { status: PUT_UNREADABLE, oid: req.oid }
        }
        const oid = oidOf(kId, 3, second)
        const third = this.assetBytes(req.key)
        if (third === undefined || id32ToText(oidOf(kId, 3, third)) !== id32ToText(oid)) {
            return { status: PUT_CHANGED, oid: req.oid }
        }
        return this.store(3, oid, third)
    }

    /** The oids the open pack holds; `PUT_RETURNED` is only answered by a test that scripts an abandoned pack. */
    returned(oids: readonly Uint8Array[]): PutResult[] {
        return oids.map(oid => ({ status: PUT_RETURNED, oid }))
    }

    /** The open pack is abandoned: what it holds is answered as returned, and the page sends it again. */
    abandon(): PutResult[] {
        const returned = this.heldOids.map(text => ({ status: PUT_RETURNED, oid: idBytes(text) }))
        this.heldPacks = []
        this.heldOids = []
        this.packClass = null
        return returned
    }

    private flushPack(): void {
        const pushing = (this.record?.pending ?? null) !== null
        for (let i = 0; i < this.heldPacks.length; i++) {
            this.objects.set(this.heldOids[i], this.heldPacks[i])
            if (pushing) {
                this.pendingOids.add(this.heldOids[i])
            }
            // A fresh location of the oid: the bad one no longer decides.
            this.damaged.delete(this.heldOids[i])
        }
        this.packClass = null
        const record = this.ensureRecord()
        if (this.heldPacks.length > 0 && record.pending !== null) {
            record.pending.packs.push(`pack${record.pending.packs.length}`.padEnd(26, 'a'))
        }
        this.heldPacks = []
        this.heldOids = []
    }

    pushPrepare(token: number, table: Uint8Array, baseState: string | null): Promise<{ tableGen: number }> {
        return this.call('pushPrepare', () => {
            if (this.phase !== 'begun') {
                this.order()
            }
            const record = this.usableRecord()
            if (record.pending === null || (baseState === null && record.pending.baseState === null)) {
                this.order()
            }
            this.flushPack()
            const gen = Math.max(0, ...this.tables.keys(), record.base?.tableGen ?? 0) + 1
            this.tables.set(gen, table.slice())
            record.pending.tableGen = gen
            record.pending.tableCheck = checkOf(table)
            if (baseState !== null) {
                record.pending.baseState = baseState
            }
            this.phase = 'prepared'
            return { tableGen: gen }
        }, token)
    }

    pushPublishRoot(token: number, body: Uint8Array): Promise<void> {
        return this.call('pushPublishRoot', () => {
            const record = this.usableRecord()
            if (this.phase !== 'prepared' || record.pending === null) {
                this.order()
            }
            const parsed = JSON.parse(new TextDecoder().decode(body)) as { snapId: string, lineage: string[], supersedes: string[], manifest: { oid: string } }
            if (parsed.snapId !== record.pending.snapId) {
                throw new SyncNativeError('bad-request')
            }
            this.roots.set(parsed.snapId, { snapId: parsed.snapId, state: 'ok', plain: body.slice() })
            this.adoptRootBody(parsed.snapId)
            this.phase = 'published'
        }, token)
    }

    private adoptRootBody(snapId: string): void {
        const plain = this.roots.get(snapId)?.plain
        if (plain === undefined || plain === null) {
            return
        }
        const parsed = JSON.parse(new TextDecoder().decode(plain)) as { snapId: string, lineage: string[], supersedes: string[], manifest: { oid: string } }
        this.rootBody = { snapId, lineage: parsed.lineage, supersedes: parsed.supersedes, manifestOid: parsed.manifest.oid }
    }

    pushVerify(token: number, closure: readonly Uint8Array[]): Promise<void> {
        return this.call('pushVerify', () => {
            const record = this.usableRecord()
            if (this.phase !== 'published' || record.pending === null) {
                this.order()
            }
            const snapId = record.pending.snapId
            const missing = closure.some(oid => !this.objects.has(id32ToText(oid)) || this.damaged.has(id32ToText(oid)))
            const rootOk = this.roots.get(snapId)?.state === 'ok'
            this.verifiedClosures.push({ snapId, closure: closure.map(id32ToText) })
            if (missing || !rootOk || this.failVerify.has(snapId)) {
                if (!record.verifyFailed.includes(snapId)) {
                    record.verifyFailed.push(snapId)
                }
                this.phase = 'failed'
                throw new SyncNativeError('verify-failed')
            }
            this.phase = 'verified'
        }, token)
    }

    pushAdvance(token: number): Promise<void> {
        return this.call('pushAdvance', () => {
            const record = this.usableRecord()
            const pending = record.pending
            if (this.phase !== 'verified' || pending === null || record.verifyFailed.includes(pending.snapId)
                || pending.tableGen === null || pending.tableCheck === null || pending.baseState === null || this.rootBody === null) {
                this.order()
            }
            const oldGen = record.base?.tableGen
            record.base = {
                snapId: pending.snapId,
                state: pending.baseState,
                manifestOid: this.rootBody.manifestOid,
                lineage: this.rootBody.lineage,
                tableGen: pending.tableGen,
                tableCheck: pending.tableCheck,
            }
            record.verifyFailed = record.verifyFailed.filter(id => !this.rootBody?.supersedes.includes(id))
            record.pending = null
            this.pendingOids.clear()
            if (oldGen !== undefined && oldGen !== pending.tableGen) {
                this.tables.delete(oldGen)
            }
            this.phase = 'advanced'
        }, token)
    }

    repairBegin(token: number): Promise<void> {
        return this.call('repairBegin', () => {
            if (this.phase !== 'idle' && this.phase !== 'advanced' && this.phase !== 'failed') {
                this.order()
            }
            this.usableRecord()
            this.phase = 'repair'
        }, token)
    }

    repairEnd(token: number, table: Uint8Array): Promise<void> {
        return this.call('repairEnd', () => {
            if (this.phase !== 'repair') {
                this.order()
            }
            const record = this.usableRecord()
            this.flushPack()
            if (table.length > 0 && record.base !== null) {
                const gen = Math.max(0, ...this.tables.keys()) + 1
                this.tables.set(gen, table.slice())
                this.tables.delete(record.base.tableGen)
                record.base.tableGen = gen
                record.base.tableCheck = checkOf(table)
            }
            this.phase = 'idle'
        }, token)
    }

    sessionToken(): number {
        return this.token
    }
}

// ---------------------------------------------------------------- the push harness

export const PUSH_FOLDER = 'f'.repeat(26)
export const PUSH_PASSWORD = new TextEncoder().encode('correct horse')
const PUSH_FK = Uint8Array.from({ length: 32 }, (_, i) => 0x90 + i)
const cheapKdf: Kdf = async (password, salt) => sha256(Uint8Array.from([...password, ...salt]))

class FakeForage {
    readonly data = new Map<string, unknown>()
    failKeys = false
    async ready(): Promise<void> {}
    async keys(): Promise<string[]> {
        if (this.failKeys) {
            throw new Error('keys failed')
        }
        return [...this.data.keys()]
    }
    async getItem(key: string): Promise<unknown> {
        return this.data.has(key) ? this.data.get(key) : null
    }
}

class FakeStorage {
    readonly data = new Map<string, string>()
    get length(): number {
        return this.data.size
    }
    key(index: number): string | null {
        return [...this.data.keys()][index] ?? null
    }
    getItem(key: string): string | null {
        return this.data.get(key) ?? null
    }
}

/** The side stores of a page as fakes: forage databases by name, local storage and a vector byte store. */
export interface SideFakes {
    readonly backends: SideBackends
    readonly forages: Map<string, FakeForage>
    readonly storage: FakeStorage
    readonly vectors: Map<string, Uint8Array>
    /** The forage databases the code under test opened through the backends. */
    readonly opened: string[]
    forage(config: ForageStoreConfig): FakeForage
}

export function sideFakes(): SideFakes {
    const forages = new Map<string, FakeForage>()
    const vectors = new Map<string, Uint8Array>()
    const storage = new FakeStorage()
    const opened: string[] = []
    const forage = (config: ForageStoreConfig): FakeForage => {
        const name = `${config.name}/${config.storeName ?? 'keyvaluepairs'}`
        let found = forages.get(name)
        if (found === undefined) {
            found = new FakeForage()
            forages.set(name, found)
        }
        return found
    }
    const byteStore = {
        async list(prefix: string): Promise<string[]> {
            return [...vectors.keys()].filter(key => key.startsWith(prefix))
        },
        async read(key: string): Promise<{ bytes: Uint8Array | null }> {
            return { bytes: vectors.get(key) ?? null }
        },
    } as unknown as ByteStore
    return {
        forages, storage, vectors, forage, opened,
        backends: {
            forage: config => {
                opened.push(`${config.name}/${config.storeName ?? 'keyvaluepairs'}`)
                return forage(config) as unknown as LocalForage
            },
            local: () => storage as unknown as Storage,
            vectors: async () => byteStore,
        },
    }
}

export interface PushWorld {
    readonly native: FakeSyncNative
    readonly backend: MemoryBackend
    readonly sides: SideFakes
    /** The app byte store the inlays live in. */
    readonly inlayStore: MemoryByteStore
    readonly deps: PushDeps
    /** K_id of this folder, as the page derives it. */
    readonly kId: Uint8Array
    flushes: number
    snaps: number
    /** One push with the real verify, advance and own-tip steps, unless a test names another `finish`. */
    run(extra?: Partial<PushInput>): Promise<PushResult>
}

export function snapIdOf(n: number): string {
    return `${'a'.repeat(26)}${n.toString(32)}`.slice(-26)
}

export async function pushWorld(backend: MemoryBackend, overrides: Partial<PushDeps> = {}, native?: FakeSyncNative): Promise<PushWorld> {
    const fake = native ?? new FakeSyncNative(PUSH_FOLDER)
    const slot = await buildSlotWith({ fk: PUSH_FK, folderId: PUSH_FOLDER, slotId: 's'.repeat(26), replaces: null, created: 10n, password: PUSH_PASSWORD, kdf: cheapKdf, cost: { m: 8, t: 1 } })
    fake.slotFiles.set('s'.repeat(26), slot)
    const sides = sideFakes()
    // Loaded here so the tests that only need the fake do not pull the push, the inlay store and their page modules.
    const { pushSnapshot } = await import('../syncPush')
    const { listAppInlayKeys, readAppInlayRecord } = await import('src/ts/process/files/inlayStore')
    const { createMemoryByteStore } = await import('src/ts/process/files/tests/memoryByteStore')
    const inlayStore = createMemoryByteStore()
    let clock = 1_000
    const world: PushWorld = {
        native: fake, backend, sides, inlayStore, kId: deriveKey(PUSH_FK, PUSH_FOLDER, 'id'), flushes: 0, snaps: 0,
        deps: {
            backend,
            assets: { listSized: async () => [...fake.assets].map(([key, bytes]) => ({ key, size: bytes.length })) },
            inlays: {
                ids: async () => (await listAppInlayKeys(inlayStore)).ids,
                // What `openInlay` answers for an app-store inlay: its record and its body read whole.
                open: async id => {
                    const record = await readAppInlayRecord(inlayStore, id)
                    const body = record === null ? null : (await inlayStore.read(record.body)).bytes
                    if (record === null || body === null || body.length !== record.len) {
                        return null
                    }
                    let sent = false
                    return {
                        repr: record.repr, mime: record.mime, fields: record.fields, len: record.len,
                        source: {
                            take: async () => {
                                sent = true
                                return body
                            },
                            close: async () => { void sent },
                        },
                    }
                },
            },
            sideBackends: sides.backends,
            flush: async () => { world.flushes++ },
            device: { label: 'Test PC', platform: 'test', tag: 'abcdefgh' },
            writer: 'test',
            now: () => clock++,
            newSnapId: () => snapIdOf(++world.snaps),
            ...overrides,
        },
        run: extra => pushSnapshot({
            slots: fake, session: fake, password: PUSH_PASSWORD, deps: world.deps, slotOptions: { kdf: cheapKdf }, ...extra,
        }),
    }
    return world
}

export const hex = (bytes: Uint8Array): string => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
export const bytesOfText = (value: string): Uint8Array => new TextEncoder().encode(value)

/** The name a hash-named asset has: the SHA-256 of its bytes. */
export const hashName = (bytes: Uint8Array, ext = 'png'): string => `assets/${hex(sha256(bytes))}.${ext}`

export const NAMED_BYTES = bytesOfText('named asset bytes')
export const NAMED_KEY = hashName(NAMED_BYTES)
export const LITERAL_KEY = 'assets/custom-one'
export const LITERAL_BYTES = bytesOfText('literal asset bytes')

/** A real profile whose first character names the given asset keys, so the export's referenced set holds them. */
export async function profileWith(keys: readonly string[] = [NAMED_KEY, LITERAL_KEY], seed = 3): Promise<RtbWorld> {
    const { buildSmall } = await import('src/ts/storage/tests/store2/codecFixtures')
    const { rtbWorld } = await import('src/ts/storage/tests/store2/rtbFixtures')
    const database = JSON.parse(JSON.stringify(buildSmall(2))) as Record<string, unknown>
    ;((database.characters as Record<string, unknown>[])[0]).additionalAssets = keys.map((key, index) => [`a${index}`, key, 'png'])
    // The first message names an inlay, so the referenced set holds `inlay-one.png`; two task presets are units a damage can omit.
    const first = (database.characters as Record<string, unknown>[])[0]
    const messages = ((first.chats as Record<string, unknown>[])[0]).message as Record<string, unknown>[]
    messages.push({ role: 'user', data: 'see {{inlay::inlay-one.png}}', time: 1_700_000_000_000 })
    database.taskPresets = [{ name: 'tp1', x: 1 }, { name: 'tp2', y: 2 }]
    return await rtbWorld({ layout: 1, database, seed })
}

export async function plainWorld(keys: readonly string[] = [NAMED_KEY, LITERAL_KEY]): Promise<{ push: PushWorld, store: RtbWorld }> {
    const store = await profileWith(keys)
    const push = await pushWorld(await store.open())
    push.native.assets.set(NAMED_KEY, NAMED_BYTES)
    push.native.assets.set(LITERAL_KEY, LITERAL_BYTES)
    return { push, store }
}

export function publishedOf(result: PushResult): Extract<PushResult, { kind: 'published' }> {
    if (result.kind !== 'published') {
        throw new Error(`Expected a published push, got ${result.kind}${result.kind === 'stopped' ? ` ${JSON.stringify(result.stop)}` : ''}`)
    }
    return result
}

export function rootOf(world: PushWorld, snapId: string): RootBody {
    const root = world.native.roots.get(snapId)
    const got = classifyRoot(root?.plain as Uint8Array, { snapId, folderId: world.native.folderId })
    if (got.status !== 'ok') {
        throw new Error('The published root does not classify as ok.')
    }
    return got.root
}

export async function addInlay(world: PushWorld, id: string, text: string): Promise<void> {
    const { writeAppInlay } = await import('src/ts/process/files/inlayStore')
    await writeAppInlay(world.inlayStore, id, { data: new Blob([bytesOfText(text) as unknown as Uint8Array<ArrayBuffer>], { type: 'image/png' }) })
}

