import { encodeCanonicalJson } from '../../storage/store2/format/canonicalJson'
import { FRAME_CODEC, FRAME_FMT, isKnownUnitType } from '../../storage/store2/format/versions'
import { checkReqTokens } from '../rtb/refsFingerprint'
import { ASSET_BUCKET_COUNT, INLAY_BUCKET_COUNT } from './buckets'
import { id32FromText, id32ToText, isId26, oidOf } from './objectIds'
import type { PortableMax } from './portable'
import { SIDE_VERSION } from './syncSides'

/**
 * The snapshot root of the sync folder (#410 S3, DESIGN 2.2): the sealed single object that names a snapshot. This module
 * builds its body, writes it as canonical JSON, builds the `omittedList` object and classifies a root read back as ok,
 * newer or damaged. Sealing, naming and publishing the root are Rust's.
 *
 * A root is `newer` when its `rts`, or its `max` (frame format, codec, unit types, side row versions), is above this
 * build, or its `manifest.req` holds a feature name this build does not know: the reader then writes and deletes nothing.
 * It is `damaged` when it does not parse as a root of this version or its snapId or folderId disagree with the file name or
 * the marker.
 */

/**
 * The root version this build writes and reads. A build that writes what this one would read as damaged raises it, or a
 * member of `max` other than `deleteRules`: another root shape, a new omitted kind or reason, a longer `lineage` or `supersedes`, a higher `v` of the
 * inlay meta, or another column in a bucket row. Without that, a build that does not know the change pushes beside the root
 * and can offer it for clean-up.
 */
export const ROOT_VERSION = 1
/**
 * The delete rules this build writes into `max.deleteRules`. A build raises it when an older build could delete what it
 * needs: a reference in another spelling than a Ref tuple, bucket row or root member, references below a bucket item or
 * `side`, or a new place where a live need is recorded. `classifyRoot` does not judge the number.
 */
export const DELETE_RULES = 1
/** The kind byte of the omittedList object in the pack envelope. */
export const KIND_OMITTED_LIST = 7
export const LINEAGE_CAP = 256
export const SUPERSEDES_CAP = 256

export type OmittedKind = 'unit' | 'asset' | 'inlay' | 'side'
export type OmittedReason = 'changed' | 'unreadable' | 'too-large'

export interface OmittedItem {
    kind: OmittedKind
    ref: string
    reason: OmittedReason
}

export interface OmittedCount {
    kind: OmittedKind
    reason: OmittedReason
    count: number
}

export interface RootMax {
    frameFmt: number
    codec: number
    unitTypes: number[]
    sideV: Record<string, number>
    /** A root of a build before the number has none, and it reads as 1. */
    deleteRules?: number
}

export interface RootDevice {
    label: string
    platform: string
    tag: string
}

export interface RootBody {
    rts: 1
    snapId: string
    folderId: string
    parent: string | null
    /** Newest first; `lineage[0]` is the parent. */
    lineage: string[]
    supersedes: string[]
    device: RootDevice
    writer: string
    createdAt: number
    committedAt: number
    /** The state digest text of what this root carries. */
    state: string
    manifest: { oid: string, req: string[] }
    max: RootMax
    assets: string[]
    inlays: string[]
    side: Record<string, string>
    omitted: { counts: OmittedCount[], list: string | null }
    counts: { objects: number, bytes: number }
}

export type RootClass =
    | { readonly status: 'ok', readonly root: RootBody }
    | { readonly status: 'newer', readonly reason: string }
    | { readonly status: 'damaged', readonly reason: string }

const KINDS: ReadonlySet<string> = new Set(['unit', 'asset', 'inlay', 'side'])
const REASONS: ReadonlySet<string> = new Set(['changed', 'unreadable', 'too-large'])
const ENCODER = new TextEncoder()
const DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

/**
 * The root's `max` from what the portable build carried and the sides the root names.
 *
 * A build that raises `rts` or a member of `max` other than `deleteRules`, or adds a `manifest.req` name, deletes a root that
 * carries the raised value or the name only after another root that carries it has been in the folder for 8 days: an older build may write nothing while it
 * sees such a root, so it cannot take back what it recorded about unused files.
 */
export function buildMax(portable: PortableMax, sideIds: Iterable<string>): RootMax {
    const sideV: Record<string, number> = {}
    for (const id of sideIds) {
        sideV[id] = SIDE_VERSION
    }
    return {
        frameFmt: portable.frameFmt, codec: portable.codec, unitTypes: [...portable.unitTypes].sort((a, b) => a - b), sideV,
        deleteRules: DELETE_RULES,
    }
}

export function encodeRoot(body: RootBody): Uint8Array {
    return encodeCanonicalJson(body)
}

function compareText(a: string, b: string): number {
    const x = ENCODER.encode(a)
    const y = ENCODER.encode(b)
    const common = Math.min(x.length, y.length)
    for (let i = 0; i < common; i++) {
        if (x[i] !== y[i]) {
            return x[i] - y[i]
        }
    }
    return x.length - y.length
}

export interface OmittedListBuilt {
    counts: OmittedCount[]
    /** The sealed list object; null when nothing was left out. */
    list: { body: Uint8Array, oid: Uint8Array } | null
}

/** The root's `omitted` pieces: counts by kind and reason, and the sorted list object. A repeated kind and ref keeps the last. */
export function buildOmitted(kId: Uint8Array, items: readonly OmittedItem[]): OmittedListBuilt {
    const byRef = new Map<string, OmittedItem>()
    for (const item of items) {
        byRef.set(`${item.kind}\u0000${item.ref}`, { kind: item.kind, ref: item.ref, reason: item.reason })
    }
    const sorted = [...byRef.values()].sort((a, b) => compareText(a.kind, b.kind) || compareText(a.ref, b.ref))
    const tally = new Map<string, OmittedCount>()
    for (const item of sorted) {
        const key = `${item.kind}\u0000${item.reason}`
        const found = tally.get(key)
        if (found === undefined) {
            tally.set(key, { kind: item.kind, reason: item.reason, count: 1 })
        } else {
            found.count++
        }
    }
    const counts = [...tally.values()].sort((a, b) => compareText(a.kind, b.kind) || compareText(a.reason, b.reason))
    if (sorted.length === 0) {
        return { counts, list: null }
    }
    const body = encodeCanonicalJson(sorted)
    return { counts, list: { body, oid: oidOf(kId, KIND_OMITTED_LIST, body) } }
}

/** An omittedList body read back, or null when it is not a canonical sorted list of known kinds and reasons. */
export function parseOmittedList(bytes: Uint8Array): OmittedItem[] | null {
    let parsed: unknown
    try {
        parsed = JSON.parse(DECODER.decode(bytes))
    } catch {
        return null
    }
    if (!Array.isArray(parsed)) {
        return null
    }
    const items: OmittedItem[] = []
    for (const row of parsed as unknown[]) {
        if (row === null || typeof row !== 'object' || Array.isArray(row)) {
            return null
        }
        const { kind, ref, reason } = row as Record<string, unknown>
        if (typeof kind !== 'string' || !KINDS.has(kind) || typeof ref !== 'string' || typeof reason !== 'string' || !REASONS.has(reason)) {
            return null
        }
        items.push({ kind: kind as OmittedKind, ref, reason: reason as OmittedReason })
    }
    const again = encodeCanonicalJson(items)
    return again.length === bytes.length && again.every((byte, i) => byte === bytes[i]) ? items : null
}

function isOidText(value: unknown): value is string {
    return typeof value === 'string' && id32FromText(value) !== null
}

function isCount(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Why `max` is above what this build reads, over each member that can be read; null when none is. */
function maxAboveBuild(max: unknown): string | null {
    if (!isRecord(max)) {
        return null
    }
    const { frameFmt, codec, unitTypes, sideV } = max
    if (isCount(frameFmt) && frameFmt > FRAME_FMT) {
        return `Frame format ${frameFmt} is newer than this build`
    }
    if (isCount(codec) && codec > FRAME_CODEC) {
        return `Codec ${codec} is newer than this build`
    }
    if (Array.isArray(unitTypes) && unitTypes.some(type => isCount(type) && !isKnownUnitType(type))) {
        return 'The root carries a unit type this build does not know'
    }
    if (isRecord(sideV) && Object.values(sideV).some(version => isCount(version) && version > SIDE_VERSION)) {
        return 'The root carries a side row version newer than this build'
    }
    return null
}

function idList(value: unknown, cap: number): string[] | null {
    if (!Array.isArray(value) || value.length > cap || !value.every(isId26)) {
        return null
    }
    return value as string[]
}

/** Root plaintext as ok, newer or damaged, against the snapId in the file name and the folderId of the marker. */
export function classifyRoot(plain: Uint8Array, expected: { snapId: string, folderId: string }): RootClass {
    const damaged = (reason: string): RootClass => ({ status: 'damaged', reason })
    let parsed: unknown
    try {
        parsed = JSON.parse(DECODER.decode(plain))
    } catch {
        return damaged('The root is not JSON')
    }
    if (!isRecord(parsed)) {
        return damaged('The root is not an object')
    }
    const rts = parsed.rts
    if (typeof rts === 'number' && Number.isInteger(rts) && rts > ROOT_VERSION) {
        return { status: 'newer', reason: `Root version ${rts} is newer than this build` }
    }
    if (rts !== ROOT_VERSION) {
        return damaged('The root version is not 1')
    }
    // `max` is read before the shape, so a later build that also changed the shape is newer and not damaged.
    const above = maxAboveBuild(parsed.max)
    if (above !== null) {
        return { status: 'newer', reason: above }
    }
    // So is `req`. Only an unknown name counts here: a list that is broken is left to the shape.
    if (isRecord(parsed.manifest) && checkReqTokens(parsed.manifest.req).kind === 'newer') {
        return { status: 'newer', reason: 'The root needs a feature this build does not know' }
    }
    const { snapId, folderId, parent, device, writer, createdAt, committedAt, state, manifest, max, assets, inlays, side, omitted, counts } = parsed
    if (snapId !== expected.snapId || folderId !== expected.folderId) {
        return damaged('The root names another snapshot or folder than its file and marker')
    }
    const lineage = idList(parsed.lineage, LINEAGE_CAP)
    const supersedes = idList(parsed.supersedes, SUPERSEDES_CAP)
    if (lineage === null || supersedes === null) {
        return damaged('The lineage or supersedes list is malformed')
    }
    if (parent === null ? lineage.length !== 0 : (typeof parent !== 'string' || !isId26(parent) || lineage[0] !== parent)) {
        return damaged('The parent and the lineage disagree')
    }
    if (!isRecord(device) || typeof device.label !== 'string' || typeof device.platform !== 'string' || typeof device.tag !== 'string') {
        return damaged('The device is malformed')
    }
    if (typeof writer !== 'string' || !isCount(createdAt) || !isCount(committedAt) || !isOidText(state)) {
        return damaged('A root field is malformed')
    }
    if (!isRecord(manifest) || !isOidText(manifest.oid) || !Array.isArray(manifest.req) || !manifest.req.every(token => typeof token === 'string')) {
        return damaged('The manifest entry is malformed')
    }
    if (!isRecord(max) || !isCount(max.frameFmt) || !isCount(max.codec) || !Array.isArray(max.unitTypes)
        || !max.unitTypes.every(isCount) || !isRecord(max.sideV) || !Object.values(max.sideV).every(isCount)) {
        return damaged('The max entry is malformed')
    }
    if (!Array.isArray(assets) || assets.length !== ASSET_BUCKET_COUNT || !assets.every(isOidText)
        || !Array.isArray(inlays) || inlays.length !== INLAY_BUCKET_COUNT || !inlays.every(isOidText)) {
        return damaged('The bucket lists are malformed')
    }
    if (!isRecord(side) || !Object.values(side).every(isOidText)) {
        return damaged('The side map is malformed')
    }
    if (!isRecord(omitted) || !Array.isArray(omitted.counts) || (omitted.list !== null && !isOidText(omitted.list))) {
        return damaged('The omitted entry is malformed')
    }
    for (const row of omitted.counts as unknown[]) {
        if (!isRecord(row) || typeof row.kind !== 'string' || !KINDS.has(row.kind) || typeof row.reason !== 'string'
            || !REASONS.has(row.reason) || !isCount(row.count)) {
            return damaged('An omitted count is malformed')
        }
    }
    if (!isRecord(counts) || !isCount(counts.objects) || !isCount(counts.bytes)) {
        return damaged('The counts entry is malformed')
    }
    return { status: 'ok', root: parsed as unknown as RootBody }
}

/** The oid text of 32 bytes, for filling a root body. */
export function oidText(oid: Uint8Array): string {
    return id32ToText(oid)
}
