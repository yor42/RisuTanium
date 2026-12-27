import { decodeFrame, UNIT_TYPE, type UnitType } from '../../storage/store2/format'
import { canonicalJson } from '../../storage/store2/format/canonicalJson'
import type { BaseInfoSummary } from './baseRecord'
import { localState } from './localState'
import { id32FromText, id32ToText } from './objectIds'
import { localFrames, readFolder } from './syncDiff'
import type { LocalRun, PushBuild } from './syncPush'

/**
 * Whether this PC differs from its base only in what opening does: when a character was last used, which of its chats is
 * open, and the new-reply mark that showing a chat clears. An answer of true lets a pull replace this PC's data without a
 * question, so only what is named here may differ. A member that is not named, an unknown one, a member present on one side
 * only and anything that cannot be read all count as a change.
 */

/** A parsed unit body, or any object inside one. */
type Body = Readonly<Record<string, unknown>>

/** The bodies of the objects `oids`, each a unit of `type`; null for one that cannot be used. */
export type Read = (oids: readonly string[], type: UnitType) => Promise<readonly (Body | null)[]>

export interface Sides<T> {
    readonly base: T
    readonly here: T
}

const DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function isBody(value: unknown): value is Body {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function equal(a: unknown, b: unknown): boolean {
    return canonicalJson(a) === canonicalJson(b)
}

/** The members of either side that the two do not hold alike; present and absent differ. */
function differing(a: Body, b: Body): string[] {
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(member => (
        !Object.hasOwn(a, member) || !Object.hasOwn(b, member) || !equal(a[member], b[member])
    ))
}

const onlyMayDiffer = (a: Body, b: Body, allowed: string): boolean => differing(a, b).every(member => member === allowed)

/** Two lists of objects of one length, paired by position; null otherwise. */
function paired(base: unknown, here: unknown): (readonly [Body, Body])[] | null {
    if (!Array.isArray(base) || !Array.isArray(here) || base.length !== here.length) {
        return null
    }
    const pairs: (readonly [Body, Body])[] = []
    for (let at = 0; at < base.length; at++) {
        const before: unknown = base[at]
        const now: unknown = here[at]
        if (!isBody(before) || !isBody(now)) {
            return null
        }
        pairs.push([before, now])
    }
    return pairs
}

/** The members of a shard entry that opening writes, and the values they may hold where they differ. */
const VIEW_MEMBERS: Readonly<Record<string, (entry: Body) => boolean>> = {
    lastInteraction: entry => !Object.hasOwn(entry, 'lastInteraction') || Number.isFinite(entry.lastInteraction),
    chatPage: entry => Number.isSafeInteger(entry.chatPage) && (entry.chatPage as number) >= 0,
}

/** The tail state of a chat chunk body: absent reads as empty, any other shape cannot be judged. */
function tailStateOf(chunk: Body): Body | null {
    if (!Object.hasOwn(chunk, 'st')) {
        return {}
    }
    return isBody(chunk.st) ? chunk.st : null
}

/** Whether the last chunk here is the base's with at most its new-reply mark cleared. */
function markCleared(base: Body, here: Body): boolean {
    if (base.v !== 1 || here.v !== 1 || !onlyMayDiffer(base, here, 'st')) {
        return false
    }
    const before = tailStateOf(base)
    const now = tailStateOf(here)
    if (before === null || now === null || !onlyMayDiffer(before, now, 'unseenReply')) {
        return false
    }
    if (differing(before, now).length === 0) {
        return true
    }
    return (before.unseenReply === 'reply' || before.unseenReply === 'error') && !Object.hasOwn(now, 'unseenReply')
}

/** A chat's chunks may differ only in the last one, only by its cleared mark, and with the same message count. */
async function sameChunks(base: unknown, here: unknown, read: Sides<Read>): Promise<boolean> {
    if (!Array.isArray(base) || !Array.isArray(here) || base.length !== here.length || base.length === 0) {
        return false
    }
    const last = base.length - 1
    for (let at = 0; at < last; at++) {
        if (!equal(base[at], here[at])) {
            return false
        }
    }
    const before: unknown = base[last]
    const now: unknown = here[last]
    if (!Array.isArray(before) || !Array.isArray(now) || typeof before[0] !== 'string' || typeof now[0] !== 'string'
        || !equal(before.slice(3), now.slice(3))) {
        return false
    }
    const [[baseChunk], [hereChunk]] = [
        await read.base([before[0]], UNIT_TYPE.chatChunk), await read.here([now[0]], UNIT_TYPE.chatChunk),
    ]
    return isBody(baseChunk) && isBody(hereChunk) && markCleared(baseChunk, hereChunk)
}

async function sameChats(base: unknown, here: unknown, read: Sides<Read>): Promise<boolean> {
    const chats = paired(base, here)
    if (chats === null) {
        return false
    }
    for (const [before, now] of chats) {
        const differs = differing(before, now)
        if (differs.length === 0) {
            continue
        }
        if (differs.some(member => member !== 'chunks') || !await sameChunks(before.chunks, now.chunks, read)) {
            return false
        }
    }
    return true
}

async function sameEntry(base: Body, here: Body, read: Sides<Read>): Promise<boolean> {
    for (const member of differing(base, here)) {
        if (Object.hasOwn(VIEW_MEMBERS, member)) {
            if (!VIEW_MEMBERS[member](base) || !VIEW_MEMBERS[member](here)) {
                return false
            }
        } else if (member !== 'chats' || !await sameChats(base.chats, here.chats, read)) {
            return false
        }
    }
    return true
}

/** The oids of the shards at the positions where the two manifests' Refs differ; null when the lists cannot be paired. */
function changedShards(base: unknown, here: unknown): Sides<string[]> | null {
    if (!Array.isArray(base) || !Array.isArray(here) || base.length !== here.length) {
        return null
    }
    const changed: Sides<string[]> = { base: [], here: [] }
    for (let at = 0; at < base.length; at++) {
        const before: unknown = base[at]
        const now: unknown = here[at]
        if (equal(before, now)) {
            continue
        }
        // What a Ref holds after its checksum is not in the body it names, so it is compared here.
        if (!Array.isArray(before) || !Array.isArray(now) || typeof before[0] !== 'string' || typeof now[0] !== 'string'
            || !equal(before.slice(3), now.slice(3))) {
            return null
        }
        changed.base.push(before[0])
        changed.here.push(now[0])
    }
    return changed
}

/** Whether the portable tree under `manifests.here` is the one under `manifests.base` with nothing but openings in between. */
export async function sameButOpened(manifests: Sides<string>, read: Sides<Read>): Promise<boolean> {
    const [base] = await read.base([manifests.base], UNIT_TYPE.manifest)
    const [here] = await read.here([manifests.here], UNIT_TYPE.manifest)
    if (!isBody(base) || !isBody(here) || base.fmt !== 1 || here.fmt !== 1 || !onlyMayDiffer(base, here, 'shards')) {
        return false
    }
    const changed = changedShards(base.shards, here.shards)
    if (changed === null) {
        return false
    }
    if (changed.base.length === 0) {
        return true
    }
    const baseShards = await read.base(changed.base, UNIT_TYPE.shard)
    const hereShards = await read.here(changed.here, UNIT_TYPE.shard)
    for (let at = 0; at < changed.base.length; at++) {
        const before = baseShards[at]
        const now = hereShards[at]
        if (!isBody(before) || !isBody(now) || before.v !== 1 || now.v !== 1 || !onlyMayDiffer(before, now, 'entries')) {
            return false
        }
        const entries = paired(before.entries, now.entries)
        if (entries === null) {
            return false
        }
        for (const [baseEntry, hereEntry] of entries) {
            if (!await sameEntry(baseEntry, hereEntry, read)) {
                return false
            }
        }
    }
    return true
}

/** The body of a unit frame of `type`; null for a frame that cannot be used. Throws on a payload that is not JSON. */
function bodyOf(frame: Uint8Array | null, type: UnitType): Body | null {
    if (frame === null) {
        return null
    }
    const decoded = decodeFrame(frame)
    if (decoded.status !== 'ok' || decoded.type !== type) {
        return null
    }
    const body: unknown = JSON.parse(DECODER.decode(decoded.payload))
    return isBody(body) ? body : null
}

/**
 * The judgement over the build of a run and the base of its record. The frames read for this PC are those the build's state
 * stands for, so a pull that expects that state cannot replace anything this did not judge. Anything thrown answers false.
 */
export async function onlyOpened(run: LocalRun, build: PushBuild, base: BaseInfoSummary): Promise<boolean> {
    try {
        const manifestOid = id32FromText(base.manifestOid)
        if (manifestOid === null) {
            return false
        }
        // The state with the base's manifest in place of this PC's: equal only if no asset, inlay or side differs.
        const apartFromTree = localState(run.kId, {
            manifestOid,
            assets: build.assets.map(({ key, oid, size }) => ({ key, oid, size })),
            inlays: build.inlays.map(({ key, oid, size }) => ({ key, oid, size })),
            sides: new Map(build.sides.map(side => [side.id, side.oid])),
        })
        if (apartFromTree !== base.state) {
            return false
        }
        const mine = localFrames(run, build)
        return await sameButOpened({ base: base.manifestOid, here: id32ToText(build.portable.manifestOid) }, {
            base: async (oids, type) => {
                const frames = await readFolder(run, oids)
                return oids.map(oid => bodyOf(frames.get(oid) ?? null, type))
            },
            here: async (oids, type) => (await mine(oids)).map(frame => bodyOf(frame, type)),
        })
    } catch (error) {
        console.error(error)
        return false
    }
}
