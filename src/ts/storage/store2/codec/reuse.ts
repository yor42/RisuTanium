import {
    canonicalJson, encodeFrame, encodeUnit, FRAME_OVERHEAD, newManifestKey, newShardKey, newUnitKey, readRef, refOfFrame, UNIT_TYPE, type KeyEnv,
    type Ref, type UnitType,
} from '../format'
import { Sha256 } from '../../../assetHash'
import { MEASURE } from '../../../process/memory/measureFlag'
import type { KeyMint } from '../commit'
import type { ChunkMemo } from './chunkMemo'
import { utf8Length } from './normalize'
import {
    CodecError, isWrittenUnit,
    type ContentIndex, type EncodedTree, type EncodedUnit, type PreviousEncoding, type ReusableUnit, type SplitRecorder, type WrittenUnit,
} from './types'

/** Which key shape a new unit gets. */
export type UnitKeyKind = 'unit' | 'shard' | 'manifest'

const KEY_ATTEMPTS = 8

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
    if (a.length !== b.length) {
        return false
    }
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) {
            return false
        }
    }
    return true
}

/** Hex digits of the SHA-256 kept as a unit's digest: 128 bits. */
const DIGEST_HEX_LENGTH = 32

/** The collision-resistant digest reuse compares: the first 128 bits of the SHA-256 of the framed bytes. */
export function unitDigest(bytes: Uint8Array): string {
    return new Sha256().update(bytes).digestHex().slice(0, DIGEST_HEX_LENGTH)
}

/**
 * Whether `bytes` is the unit `prior` describes: the same type, framed length,
 * payload CRC and digest. A Ref's CRC verifies the bytes of a known key; it does
 * not prove two contents equal, so a prior unit with no digest is never reused.
 * When the previous bytes were kept (only a written unit's are, see `previousFrom`) the comparison is also byte for byte.
 */
function isSameUnit(prior: ReusableUnit, type: UnitType, bytes: Uint8Array, digest: string): boolean {
    if (prior.type !== type || prior.digest === undefined) {
        return false
    }
    const fresh = readRef(refOfFrame(prior.key, bytes))
    if (prior.ref[1] !== fresh.bytes || prior.ref[2] !== fresh.crc) {
        return false
    }
    if (prior.digest !== digest) {
        return false
    }
    return prior.bytes === undefined || sameBytes(prior.bytes, bytes)
}

/** A reuse-only sink met a unit that is not the previous encoding's: the encode stops there. */
export class UnitNotReusedError extends CodecError {
    constructor(public readonly identity: string) {
        super('input', `The unit "${identity}" is not the previous encoding's unit.`)
        this.name = 'UnitNotReusedError'
    }
}

/** What `UnitSink.drain` keeps of a unit it handed out. */
export interface DrainedUnit {
    identity: string
    key: string
    type: UnitType
    ref: Ref
    digest: string
}

export interface UnitSinkOptions {
    /**
     * The sink only checks reuse: it copies no key of the previous encoding (its cost would grow with every unit of the
     * profile) and throws `UnitNotReusedError` at the first unit that is not reused. It never hands out a key.
     */
    reuseOnly?: boolean
    /**
     * The sink answers what an encode would produce without stopping at the first unit that is not reused: such a unit
     * gets a fresh key (never copied from the previous encoding, so no key set is built) and its identity is listed in
     * `diverged`. Nothing it hands out is ever written.
     */
    collect?: boolean
    /** Measurement builds only: counts each put and the time its framing and digest take. */
    split?: SplitRecorder
    /**
     * The saved text of earlier chunks (see `ChunkMemo`). `putReusing` skips framing and digesting a chunk whose payload
     * is the remembered one and whose previous unit carries the remembered digest. Absent, every chunk is framed.
     */
    chunkMemo?: ChunkMemo
    /**
     * The saved text of workspace files (see `putText`), a second memo beside `chunkMemo` so the save encoder can prune it
     * to the units of each adopted encoding.
     */
    workspaceMemo?: ChunkMemo
    /**
     * Stored units an import takes by content: a unit with no identity match (`put` and `putReusing` only, never
     * `putFresh` or `reuseAt`) takes the key of the first candidate of its digest that this encode has not handed out
     * and that is the same unit (type, framed length, CRC, digest). An import-only rule, so it is refused together
     * with a previous encoding, `reuseOnly` or `collect`.
     */
    content?: ContentIndex
}

/**
 * Collects the units of one encode. A unit whose bytes equal the previous
 * encoding's unit at the same identity keeps that unit's key and is flagged
 * `reused`, so a change that leaves a unit unchanged writes no bytes for it;
 * a chunk put through `putReusing` may also take the key of an unchanged
 * prior unit of its family at another position, each prior key at most once
 * per encode; every other unit gets a fresh key.
 *
 * With a content index, a unit that is not the previous encoding's may take the key of a stored unit of equal content.
 * One key is handed out at most once per encode across both sources (identity and content), so equal units of the
 * import take distinct keys: the first ones reuse the stored copies, the rest get fresh keys.
 */
export class UnitSink {
    readonly units: EncodedUnit[] = []
    /**
     * What `drain` kept of the units it handed out: the identity, key, type, Ref and digest, never the frame. Every
     * unit of the encode is in `drained` or in `units`, in the order it was put.
     */
    readonly drained: DrainedUnit[] = []
    private readonly identities = new Set<string>()
    private readonly keys = new Set<string>()
    private readonly claimedKeys = new Set<string>()
    private readonly reuseOnly: boolean
    private readonly collect: boolean
    /** The identities of the units a collecting sink met that are not the previous encoding's units. */
    readonly diverged = new Set<string>()
    private declare readonly split: SplitRecorder | undefined
    private readonly chunkMemo: ChunkMemo | undefined
    private readonly workspaceMemo: ChunkMemo | undefined
    private readonly content: ContentIndex | undefined
    /** How many units of this encode took a stored key (identity or content). */
    reused = 0

    constructor(
        private readonly env: KeyEnv,
        private readonly previous: PreviousEncoding | null,
        private readonly mint?: KeyMint,
        options: UnitSinkOptions = {},
    ) {
        this.reuseOnly = options.reuseOnly === true
        this.collect = options.collect === true
        this.chunkMemo = options.chunkMemo
        this.workspaceMemo = options.workspaceMemo
        if (options.content !== undefined && (previous !== null || this.reuseOnly || this.collect)) {
            throw new TypeError('A content index is an import rule: it cannot accompany a previous encoding, reuseOnly or collect.')
        }
        this.content = options.content
        if (MEASURE && options.split !== undefined) {
            this.split = options.split
        }
        if (previous !== null && !this.reuseOnly && !this.collect) {
            for (const unit of previous.units.values()) {
                this.keys.add(unit.key)
            }
        }
    }

    private freshKey(kind: UnitKeyKind): string {
        for (let attempt = 0; attempt < KEY_ATTEMPTS; attempt++) {
            const key = this.mint !== undefined
                ? (kind === 'shard' ? this.mint.shard() : kind === 'manifest' ? this.mint.manifest() : this.mint.unit())
                : (kind === 'shard' ? newShardKey(this.env) : kind === 'manifest' ? newManifestKey(this.env) : newUnitKey(this.env))
            if (!this.keys.has(key)) {
                return key
            }
        }
        throw new CodecError('input', 'The key generator returned only keys that are already in use.')
    }

    /** Frames `body` as a unit of `type` at `identity`, reusing the previous key when the bytes are unchanged. */
    put(identity: string, type: UnitType, body: object, kind: UnitKeyKind = 'unit'): EncodedUnit {
        const started = MEASURE && this.split !== undefined ? this.split.now() : 0
        const bytes = encodeUnit(type, body)
        const framed = MEASURE && this.split !== undefined ? this.split.now() : 0
        const digest = unitDigest(bytes)
        if (MEASURE && this.split !== undefined) {
            this.split.splitUnitCost(framed - started, this.split.now() - framed, bytes.length)
        }
        const prior = this.previous?.units.get(identity)
        if (prior !== undefined && !this.claimedKeys.has(prior.key) && isSameUnit(prior, type, bytes, digest)) {
            return this.record(identity, type, prior.key, bytes, digest, true)
        }
        const stored = this.reuseByContent(identity, type, bytes, digest)
        if (stored !== null) {
            return stored
        }
        if (this.reuseOnly) {
            throw new UnitNotReusedError(identity)
        }
        this.noteDiverged(identity)
        return this.record(identity, type, this.freshKey(kind), bytes, digest, false)
    }

    /**
     * The unit as a reused one under the key of the first stored candidate of its digest whose key this encode has not
     * handed out (`keys` holds claimed and fresh keys alike) and which is the same unit. Null when there is none.
     */
    private reuseByContent(identity: string, type: UnitType, bytes: Uint8Array, digest: string): EncodedUnit | null {
        const candidates = this.content?.units.get(digest)
        if (candidates === undefined) {
            return null
        }
        for (const candidate of candidates) {
            if (!this.keys.has(candidate.key) && isSameUnit(candidate, type, bytes, digest)) {
                return this.record(identity, type, candidate.key, bytes, digest, true)
            }
        }
        return null
    }

    /** A collecting sink lists the identity of a unit it is about to give a fresh key. */
    private noteDiverged(identity: string): void {
        if (this.collect) {
            this.diverged.add(identity)
        }
    }

    /**
     * Reuse an unchanged unit at its identity or another position in the same family. `prewritten` carries canonical
     * strings the caller already holds for containers of `body` (see `canonicalJson`); the bytes are the same either way.
     */
    putReusing(identity: string, type: UnitType, body: object, family: string, prewritten?: ReadonlyMap<object, string>): EncodedUnit {
        const started = MEASURE && this.split !== undefined ? this.split.now() : 0
        let bytes: Uint8Array
        let digest: string
        // Alternatives skip the memo: it charges their whole text against the message chunks of the same character.
        const memo = type === UNIT_TYPE.chatAlt ? undefined : this.chunkMemo
        if (memo === undefined) {
            bytes = encodeUnit(type, body, prewritten)
            digest = this.digestFramed(started, bytes)
        } else {
            // The frame is a pure function of the type and the payload text, so a remembered payload has a known digest.
            const payload = canonicalJson(body, prewritten)
            const remembered = memo.digestOf(identity, type, payload)
            const previousDigest = this.previous?.units.get(identity)?.digest
            if (remembered !== undefined && remembered === previousDigest) {
                const reused = this.reuseAt(identity, type)
                if (reused !== null) {
                    if (MEASURE && this.split !== undefined) {
                        const hitMs = this.split.now() - started
                        this.split.splitUnitCost(hitMs, 0, 0)
                        this.split.splitChunk(true, false, payload.length, hitMs)
                    }
                    return reused
                }
            }
            bytes = encodeFrame(type, new TextEncoder().encode(payload))
            digest = this.digestFramed(started, bytes)
            const kept = memo.remember(identity, type, payload, digest)
            if (MEASURE && this.split !== undefined) {
                this.split.splitChunk(false, !kept, payload.length, 0)
            }
        }
        const prior = this.previous?.units.get(identity)
        if (prior !== undefined && !this.claimedKeys.has(prior.key) && isSameUnit(prior, type, bytes, digest)) {
            return this.record(identity, type, prior.key, bytes, digest, true)
        }
        if (this.previous !== null) {
            for (let index = 0; ; index++) {
                const candidate = this.previous.units.get(`${family}${index}`)
                if (candidate === undefined) {
                    break
                }
                if (!this.claimedKeys.has(candidate.key) && isSameUnit(candidate, type, bytes, digest)) {
                    return this.record(identity, type, candidate.key, bytes, digest, true)
                }
            }
        }
        const stored = this.reuseByContent(identity, type, bytes, digest)
        if (stored !== null) {
            return stored
        }
        if (this.reuseOnly) {
            throw new UnitNotReusedError(identity)
        }
        this.noteDiverged(identity)
        return this.record(identity, type, this.freshKey('unit'), bytes, digest, false)
    }

    /**
     * The previous encoding's units `<family>0` to `<family>n-1` as reused units, when the `n` units of `units` are exactly
     * those and the previous encoding has no `<family>n`; otherwise null with nothing recorded, claimed or listed as
     * diverged, so the caller may put other units under the same identities. `text` is the canonical JSON of a unit's body.
     * The sequence is read up to the first difference only.
     */
    reuseAll(family: string, type: UnitType, units: Iterable<{ text: string }>): EncodedUnit[] | null {
        const previous = this.previous
        if (previous === null) {
            return null
        }
        const matched: ReusableUnit[] = []
        for (const { text } of units) {
            const prior = previous.units.get(`${family}${matched.length}`)
            // The length is compared before the text is framed and digested.
            if (prior === undefined || this.claimedKeys.has(prior.key) || prior.ref[1] !== FRAME_OVERHEAD + utf8Length(text)) {
                return null
            }
            const started = MEASURE && this.split !== undefined ? this.split.now() : 0
            const bytes = encodeFrame(type, new TextEncoder().encode(text))
            const digest = this.digestFramed(started, bytes)
            if (!isSameUnit(prior, type, bytes, digest)) {
                return null
            }
            matched.push(prior)
        }
        if (previous.units.has(`${family}${matched.length}`)) {
            return null
        }
        // `isSameUnit` proved each prior has a digest.
        return matched.map((prior, k) => this.recordUnit(`${family}${k}`, type, prior.key, [prior.ref[0], prior.ref[1], prior.ref[2]], prior.digest!, null))
    }

    /**
     * `put` for a unit whose whole payload is `text` (body `{ v: 1, text }`): the frame is a pure function of the type and
     * the text, so a remembered text has a known digest. The previous unit is taken without framing only when the memo's
     * digest for exactly this text equals the previous encoding's digest at the identity (`reuseAt` still checks the
     * prior's type, digest, bytes and claim); anything else is `put`, and the digest it produced is remembered. Without a
     * workspace memo this is `put`.
     */
    putText(identity: string, type: UnitType, text: string, body: object): EncodedUnit {
        const memo = this.workspaceMemo
        if (memo === undefined) {
            return this.put(identity, type, body)
        }
        const remembered = memo.digestOf(identity, type, text)
        if (remembered !== undefined && remembered === this.previous?.units.get(identity)?.digest) {
            const reused = this.reuseAt(identity, type)
            if (reused !== null) {
                return reused
            }
        }
        const unit = this.put(identity, type, body)
        memo.remember(identity, type, text, unit.digest)
        return unit
    }

    /**
     * Hands out the units put since the last drain that need writing (their frames included) and empties `units`, so a
     * long encode need not hold every frame until its end. The identity and key sets stay, so a drained identity or key
     * is still refused as a duplicate. What is kept of a drained unit is in `drained`.
     */
    drain(): WrittenUnit[] {
        const written: WrittenUnit[] = []
        for (const unit of this.units.splice(0)) {
            this.drained.push({ identity: unit.identity, key: unit.key, type: unit.type, ref: unit.ref, digest: unit.digest })
            if (isWrittenUnit(unit)) {
                written.push(unit)
            }
        }
        return written
    }

    /** A write-once unit (the manifest): always a fresh key. */
    putFresh(identity: string, type: UnitType, body: object, kind: UnitKeyKind): EncodedUnit {
        if (this.reuseOnly) {
            throw new UnitNotReusedError(identity)
        }
        const started = MEASURE && this.split !== undefined ? this.split.now() : 0
        const bytes = encodeUnit(type, body)
        const framed = MEASURE && this.split !== undefined ? this.split.now() : 0
        const digest = unitDigest(bytes)
        if (MEASURE && this.split !== undefined) {
            this.split.splitUnitCost(framed - started, this.split.now() - framed, bytes.length)
        }
        return this.record(identity, type, this.freshKey(kind), bytes, digest, false)
    }

    /**
     * The previous encoding's unit at `identity` as a reused unit, without framing or digesting anything. The caller
     * vouches that the unit `put` would build is that unit (same type, same canonical frame); this checks only what the
     * sink itself holds: the prior has the type and a digest, kept bytes (a byte-for-byte comparison this path cannot
     * make) are absent, and its key is not yet claimed. Null means the caller goes on to `put`. It never mints a key, so
     * a reuse-only sink may use it too.
     */
    reuseAt(identity: string, type: UnitType): EncodedUnit | null {
        const prior = this.previous?.units.get(identity)
        if (prior === undefined || prior.type !== type || prior.digest === undefined || prior.bytes !== undefined
            || this.claimedKeys.has(prior.key)) {
            return null
        }
        return this.recordUnit(identity, type, prior.key, [prior.ref[0], prior.ref[1], prior.ref[2]], prior.digest, null)
    }

    /** The digest of `bytes`; a measurement build records the framing time since `started` and the digest time. */
    private digestFramed(started: number, bytes: Uint8Array): string {
        const framed = MEASURE && this.split !== undefined ? this.split.now() : 0
        const digest = unitDigest(bytes)
        if (MEASURE && this.split !== undefined) {
            this.split.splitUnitCost(framed - started, this.split.now() - framed, bytes.length)
        }
        return digest
    }

    private record(identity: string, type: UnitType, key: string, bytes: Uint8Array, digest: string, reused: boolean): EncodedUnit {
        return this.recordUnit(identity, type, key, refOfFrame(key, bytes), digest, reused ? null : bytes)
    }

    /** `bytes` null records a reused unit. */
    private recordUnit(identity: string, type: UnitType, key: string, ref: Ref, digest: string, bytes: Uint8Array | null): EncodedUnit {
        const reused = bytes === null
        if (this.identities.has(identity)) {
            throw new CodecError('input', `The unit identity "${identity}" is used twice in one encode.`)
        }
        this.identities.add(identity)
        this.keys.add(key)
        if (reused) {
            this.claimedKeys.add(key)
            this.reused++
        }
        // A reused unit drops the frame here: the tree outlives the pass's `put` calls and must not pin it.
        const unit: EncodedUnit = reused
            ? { identity, key, type, ref, digest, reused: true }
            : { identity, key, type, bytes, ref, digest, reused: false }
        this.units.push(unit)
        return unit
    }
}

/** The units an encode must write: the new ones. The manifest is always new, so it is part of the answer. */
export function unitsToWrite(tree: EncodedTree): WrittenUnit[] {
    return tree.units.filter(isWrittenUnit)
}

/**
 * Whether no unit but the (always new) manifest needs writing. This says nothing about the manifest itself: a list
 * that lost its last ref leaves every unit reused, so a caller deciding to skip a commit must also compare the manifest
 * (`manifestStateEquals`).
 */
export function isUnchanged(tree: EncodedTree): boolean {
    return tree.units.every(unit => unit.reused || unit.type === UNIT_TYPE.manifest)
}

/**
 * The `previous` of the next encode. `keepBytes` retains the bytes of the units the
 * encode wrote, for a byte-for-byte comparison, at the memory cost of holding them.
 * A reused unit holds no bytes, so it is compared again by type, Ref and digest
 * only, as every unit is without `keepBytes`.
 */
export function previousFrom(tree: EncodedTree, keepBytes = false): PreviousEncoding {
    // `index.units` also holds the units a scoped encode carried without encoding them; they have no bytes to keep.
    const units = new Map<string, ReusableUnit>(tree.index.units)
    for (const unit of tree.units) {
        units.set(unit.identity, keepBytes && unit.reused === false
            ? { key: unit.key, type: unit.type, ref: unit.ref, digest: unit.digest, bytes: unit.bytes }
            : { key: unit.key, type: unit.type, ref: unit.ref, digest: unit.digest })
    }
    return { units, entities: tree.index.entities, objects: tree.index.objects }
}
