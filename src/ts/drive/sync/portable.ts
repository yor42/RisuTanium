import type { Store2Backend } from '../../storage/store2/backend/types'
import {
    encodeUnit, readUnit, refOfFrame, refsOfWith, UNIT_TYPE,
    type Manifest, type Ref, type UnitBody, type UnitType,
} from '../../storage/store2/format'
import { withReplacedRefs } from '../../storage/store2/recoveryPick'
import {
    exportClosure, ExportClosureError, type ExportClosure, type ExportFailureKind, type OmittedUnit,
} from '../../storage/store2/rtb/exportClosure'
import type { ReferencedSet } from '../../storage/store2/rtb/referencedSet'
import { withoutOmitted } from '../../storage/store2/rtb/restoreBuild'
import { WALK_PARENT_TYPES, WALK_TABLE } from '../../storage/store2/rtb/rows'
import { id32FromText, id32ToText, oidOf } from './objectIds'
import type { SyncTable, TableEntry } from './syncTable'

/**
 * The portable form of the store2 tree (#410 S3): the same walk, judge and omission rules as the `.rtb` export (it runs
 * `exportClosure` itself and rewrites with the restore's own `withoutOmitted`), with every unit key replaced by an object id.
 *
 *  - A leaf (a unit with no walkable Ref) keeps its stored frame; its oid is `oidOf(K_id, 1, frame)`. Store2 keys are
 *    write-once, so a table entry whose length and checksum equal the Ref that names the leaf stands in for reading it.
 *  - A parent is rewritten bottom-up: omitted units are removed, every walked Ref becomes `[childOid, portableLen,
 *    portableCrc, ...rest]` (the elements after the checksum are kept) and the result is framed again; its oid is
 *    `oidOf(K_id, 2, frame)`.
 *  - The manifest additionally loses what a device owns: `seq`, `createdAt`, `fixed.legacyKeep` and `req` (the last one
 *    travels in the root), so two devices holding the same content build the same manifest oid.
 *
 * A caller discards everything when `buildPortable` throws; it writes nothing.
 */

export type PortableFailureCode = 'store-damaged' | 'newer' | 'moved' | 'io'

export class PortableError extends Error {
    constructor(readonly code: PortableFailureCode, message: string, readonly closure?: ExportClosureError) {
        super(message)
        this.name = 'PortableError'
    }
}

/**
 * The stop an export failure becomes (MC-14970): a damaged or missing unit outside the omittable rows, a manifest or commit
 * key the export cannot use and a conflicting Ref are `store-damaged`; a newer unit is `newer`; a moved `current` is
 * `moved`; a backend failure is `io`.
 */
export function portableCodeOf(kind: ExportFailureKind): PortableFailureCode {
    switch (kind) {
        case 'too-new': return 'newer'
        case 'moved': return 'moved'
        case 'unreadable': return 'io'
        case 'root':
        case 'missing':
        case 'damaged':
        case 'conflict':
            return 'store-damaged'
    }
}

/** Where the bytes of an object come from when it is sealed. */
export type PortableSource =
    /** A leaf read again from its store2 key at seal time. */
    | { readonly kind: 'leaf', readonly tail: string, readonly bytes: number, readonly crc: number }
    /** A rewritten parent, held as its portable frame. */
    | { readonly kind: 'parent', readonly frame: Uint8Array }

/** The kind byte of an object in the pack envelope. */
export const KIND_LEAF = 1
export const KIND_PARENT = 2

/** The entry of the root's omittedList for a unit left out of the tree. */
export interface OmittedUnitItem {
    kind: 'unit'
    ref: string
    reason: 'unreadable'
}

export interface PortableMax {
    frameFmt: number
    codec: number
    /** The unit types the portable tree carries, ascending. */
    unitTypes: number[]
}

export interface PortableResult {
    manifestOid: Uint8Array
    /** Every object the portable manifest reaches by oid text, with the source of its bytes. */
    sources: Map<string, PortableSource>
    /** Every leaf this walk saw, hits and hashed, omitted tails excluded: the device's next table. */
    table: Map<string, TableEntry>
    omitted: OmittedUnitItem[]
    max: PortableMax
    /** Leaves the table was asked about and the ones it knew: the inputs of `restoreSignal`. */
    eligible: number
    hits: number
    req: string[]
    referenced: ReferencedSet
}

export interface PortableInput {
    backend: Store2Backend
    kId: Uint8Array
    /** Null hashes every leaf (no table, or a table that failed its check). */
    table: SyncTable | null
    yield?: () => Promise<void>
}

interface LeafInfo {
    oid: Uint8Array
    bytes: number
    crc: number
    fmt: number
    /** Absent for a leaf the table vouched for: a frame with another codec never reaches a table. */
    codec: number | null
    type: UnitType
}

interface ParentInfo {
    type: UnitType
    body: UnitBody
}

function itemsOf(omitted: readonly OmittedUnit[]): OmittedUnitItem[] {
    const byRef = new Map<string, OmittedUnitItem>()
    for (const unit of omitted) {
        const ref = unit.conversation !== undefined ? unit.conversation : `${unit.row}/${unit.name}`
        byRef.set(ref, { kind: 'unit', ref, reason: 'unreadable' })
    }
    return [...byRef.values()].sort((a, b) => a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0)
}

function portableRefOf(oid: Uint8Array, frame: Uint8Array): Ref {
    const crc = new DataView(frame.buffer, frame.byteOffset, frame.byteLength).getUint32(frame.length - 4, true)
    return [id32ToText(oid), frame.length, crc]
}

export async function buildPortable(input: PortableInput): Promise<PortableResult> {
    const { kId, table } = input
    const leaves = new Map<string, LeafInfo>()
    const parents = new Map<string, ParentInfo>()
    const matched = new Map<string, TableEntry>()
    let eligible = 0
    let hits = 0

    let closure: ExportClosure
    try {
        closure = await exportClosure(input.backend, {
            yield: input.yield,
            trust: (child) => {
                eligible++
                const entry = table?.get(child.tail)
                if (entry === undefined || entry.bytes !== child.bytes || entry.crc !== child.crc) {
                    return false
                }
                matched.set(child.tail, entry)
                return true
            },
            onTrusted: (child) => {
                const entry = matched.get(child.tail)
                if (entry === undefined) {
                    throw new Error('A trusted leaf has no table entry.')
                }
                hits++
                leaves.set(child.tail, { oid: entry.oid, bytes: entry.bytes, crc: entry.crc, fmt: entry.fmt, codec: null, type: child.type })
            },
            onUnits: async (batch) => {
                for (const unit of batch) {
                    if (unit.type === UNIT_TYPE.manifest || WALK_PARENT_TYPES.has(unit.type)) {
                        const parsed = readUnit(unit.bytes, unit.type)
                        if (parsed.status !== 'ok' && parsed.status !== 'stale') {
                            throw new PortableError('store-damaged', `${unit.key} does not parse: ${parsed.reason}`)
                        }
                        parents.set(unit.tail, { type: unit.type, body: parsed.value.body })
                        continue
                    }
                    const ref = refOfFrame(unit.key, unit.bytes)
                    leaves.set(unit.tail, {
                        oid: oidOf(kId, KIND_LEAF, unit.bytes), bytes: ref[1], crc: ref[2], fmt: unit.bytes[4], codec: unit.bytes[6], type: unit.type,
                    })
                }
            },
        })
    } catch (error) {
        if (error instanceof ExportClosureError) {
            throw new PortableError(portableCodeOf(error.kind), error.message, error)
        }
        throw error
    }

    const omittedTails = new Set(closure.omitted.map(unit => unit.name))
    const refs = new Map<string, Ref>()
    const sources = new Map<string, PortableSource>()
    const types = new Set<number>()
    const max: PortableMax = { frameFmt: 0, codec: 0, unitTypes: [] }
    const note = (type: number, fmt: number, codec: number | null): void => {
        types.add(type)
        max.frameFmt = Math.max(max.frameFmt, fmt)
        if (codec !== null) {
            max.codec = Math.max(max.codec, codec)
        }
    }

    const build = (tail: string): Ref => {
        const done = refs.get(tail)
        if (done !== undefined) {
            return done
        }
        const leaf = leaves.get(tail)
        if (leaf !== undefined) {
            const ref: Ref = [id32ToText(leaf.oid), leaf.bytes, leaf.crc]
            sources.set(ref[0], { kind: 'leaf', tail, bytes: leaf.bytes, crc: leaf.crc })
            note(leaf.type, leaf.fmt, leaf.codec)
            refs.set(tail, ref)
            return ref
        }
        const parent = parents.get(tail)
        if (parent === undefined) {
            throw new PortableError('store-damaged', `The unit ${tail} was named but not walked.`)
        }
        const kept = withoutOmitted(parent.type, parent.body, omittedTails)
        for (const target of refsOfWith(WALK_TABLE, parent.type, kept)) {
            build(target.tail)
        }
        let body: object = withReplacedRefs(parent.type, kept, refs, WALK_TABLE)
        if (parent.type === UNIT_TYPE.manifest) {
            const { seq: _seq, createdAt: _createdAt, req: _req, fixed, ...rest } = body as Manifest
            const { legacyKeep: _legacyKeep, ...fixedRest } = fixed
            body = { ...rest, fixed: fixedRest }
        }
        const frame = encodeUnit(parent.type, body)
        const oid = oidOf(kId, KIND_PARENT, frame)
        const ref = portableRefOf(oid, frame)
        sources.set(ref[0], { kind: 'parent', frame })
        note(parent.type, frame[4], frame[6])
        refs.set(tail, ref)
        return ref
    }

    const manifestRef = build(closure.root[0])
    max.unitTypes = [...types].sort((a, b) => a - b)

    const next = new Map<string, TableEntry>()
    for (const [tail, leaf] of leaves) {
        next.set(tail, { oid: leaf.oid, bytes: leaf.bytes, crc: leaf.crc, fmt: leaf.fmt })
    }

    return {
        manifestOid: manifestOidOf(manifestRef),
        sources,
        table: next,
        omitted: itemsOf(closure.omitted),
        max,
        eligible,
        hits,
        req: closure.req,
        referenced: closure.referenced,
    }
}

function manifestOidOf(ref: Ref): Uint8Array {
    const oid = id32FromText(ref[0])
    if (oid === null) {
        throw new Error('A portable Ref names an oid that is not canonical text.')
    }
    return oid
}
