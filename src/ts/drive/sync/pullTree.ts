import { decodeFrame, frameHeaderStatus, PARENT_UNIT_TYPES, refsOfWith, UNIT_TYPE } from '../../storage/store2/format'
import { WALK_TABLE } from '../../storage/store2/rtb/rows'
import { KIND_BUCKET, parseBucketBody, type BucketSet } from './buckets'
import { id32FromText, id32ToText } from './objectIds'
import { KIND_OMITTED_LIST, parseOmittedList, type OmittedItem, type RootBody } from './snapshotRoot'
import { PULL_OID_BATCH, type ObjRead, type SyncSessionNative } from './syncNative'

/**
 * The pull's walk of the target root's tree (#410 S4a, step 1.3): the S3 walker's shape (syncView.ts), but it keeps what the
 * pull needs and the S3 walker drops. Every tree object is read through `read_objects` (the manifest and its parents, the
 * buckets, the omitted list); every other oid comes from its parent unread. The result is one plan item per ref: an asset
 * key, an inlay id, a side id or an omitted ref (INV-REF); an oid is only the fetch key and is never an identity.
 *
 * A parent frame is judged by `decodeFrame`: a too-new one is `newer` (a newer writer made it; I12), never `damaged`, so the
 * invariant holds for parents as for leaves. A bucket is parsed once per reference to it, because an oid shared by two
 * references (an empty bucket is) must still be the bucket its own slot says. Replies are matched to the request by position
 * and by oid together.
 */

const KIND_LEAF = 1
const KIND_PARENT = 2

/** The manifest positions whose targets are parent units; every other position of the manifest and of a parent names a leaf. */
const MANIFEST_PARENT_PATHS: ReadonlySet<string> = new Set([
    'shards[]',
    'fixed.moduleIndex',
    'fixed.moduleBuckets[]',
    'fixed.pluginStorage.refs[]',
    'fixed.workspaces[]',
    'fixed.utilityConversations[]',
])

const DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

export type TreeRole = 'parent' | 'bucket' | 'omitted-list'

/** One ref of the target: its name, the oid its bytes have in the folder and, for a bucket item, its size. */
export interface TargetItem {
    readonly ref: string
    readonly oid: string
    /** The bucket's size of an asset or inlay; null for a side. */
    readonly size: number | null
}

export interface TreeObject {
    readonly oid: string
    readonly role: TreeRole
}

export interface TargetTree {
    /** Every tree object read, once each, in the order the walk met them. */
    readonly tree: readonly TreeObject[]
    /** The oids the manifest and its parents name at leaf positions (and the parent positions that held a leaf), once each, never a tree object. */
    readonly leaves: readonly string[]
    /** The oids of `leaves` that sat at a parent position and that the reader answered too large: only a leaf-kind object may hold such a position. */
    readonly bigParents: readonly string[]
    /** Bucket by bucket, each in its key order. */
    readonly assets: readonly TargetItem[]
    readonly inlays: readonly TargetItem[]
    /** In side id order. */
    readonly sides: readonly TargetItem[]
    /** The omitted list's refs; empty when the root names no list. */
    readonly omitted: readonly OmittedItem[]
}

/** Why a walk or a frame check stops. `newer` closes the session with `discard`. */
export interface PullTreeStop {
    readonly code: 'newer' | 'missing' | 'damaged' | 'internal'
    /** Of `damaged`: no location opens (`unreadable`), or the bytes are authentic and not what the format says (`invalid`). */
    readonly detail?: 'unreadable' | 'invalid'
    readonly discard: boolean
    /** The oid the stop is about, as text. */
    readonly oid: string | null
    readonly reason: string
}

export type PullTreeResult =
    | { readonly status: 'ok', readonly tree: TargetTree }
    | { readonly status: 'stopped', readonly stop: PullTreeStop }

/**
 * The stop a frame earns, or null when it is ok. `head: true` judges the first 16 bytes alone (a leaf above the read cap):
 * length and payload checksum are not read there.
 */
export function frameStop(bytes: Uint8Array, oid: string | null, options: { readonly head?: boolean } = {}): PullTreeStop | null {
    const result = options.head === true ? frameHeaderStatus(bytes) : decodeFrame(bytes)
    if (result.status === 'ok') {
        return null
    }
    if (result.status === 'too-new') {
        return { code: 'newer', discard: true, oid, reason: result.reason }
    }
    return { code: 'damaged', detail: 'invalid', discard: false, oid, reason: result.reason }
}

/**
 * The stop a fetched leaf earns: its frame's stop, or `damaged`/`invalid` when its frame type is the manifest or a parent unit
 * type. Store2 descends into exactly those types, so such a unit held at a leaf position would hide the subtree it names from
 * the walk, which never locates, judges or stages it (I6, I12). `head: true` reads the type from the first 16 bytes.
 */
export function leafFrameStop(bytes: Uint8Array, oid: string | null, options: { readonly head?: boolean } = {}): PullTreeStop | null {
    const stop = frameStop(bytes, oid, options)
    if (stop !== null) {
        return stop
    }
    const result = options.head === true ? frameHeaderStatus(bytes) : decodeFrame(bytes)
    if (result.status === 'ok' && (result.type === UNIT_TYPE.manifest || PARENT_UNIT_TYPES.has(result.type))) {
        return { code: 'damaged', detail: 'invalid', discard: false, oid, reason: 'A leaf position holds a unit that names further units.' }
    }
    return null
}

type Ok = Extract<ObjRead, { status: 'ok' }>

interface TreeRef {
    readonly oid: string
    readonly role: TreeRole
    /** Of a bucket: where its slot sits. */
    readonly bucket?: { readonly set: BucketSet, readonly index: number }
}

/** A protocol failure that ends the walk at once. */
class WalkAbort extends Error {
    constructor(readonly stop: PullTreeStop) {
        super(stop.reason)
        this.name = 'WalkAbort'
    }
}

const internalStop = (oid: string | null, reason: string): PullTreeStop => ({ code: 'internal', discard: false, oid, reason })
const invalidStop = (oid: string, reason: string): PullTreeStop => ({ code: 'damaged', detail: 'invalid', discard: false, oid, reason })

class Walk {
    /** Reads that hold a bucket or the omitted list, until every reference to them is parsed. */
    private readonly plains = new Map<string, Ok>()
    private readonly parsed = new Set<string>()
    private readonly tooLarge = new Set<string>()
    private readonly failures = new Map<string, PullTreeStop>()
    private readonly tree = new Map<string, TreeObject>()
    private readonly leafCandidates = new Set<string>()
    private readonly bigParents = new Set<string>()
    readonly assets: TargetItem[] = []
    readonly inlays: TargetItem[] = []
    omitted: OmittedItem[] = []

    constructor(private readonly native: SyncSessionNative, private readonly token: number) {}

    /** The first stop in the order the walk met them, a `newer` one before any other. */
    stop(): PullTreeStop | null {
        const all = [...this.failures.values()]
        return all.find(stop => stop.code === 'newer') ?? all[0] ?? null
    }

    treeObjects(): TreeObject[] {
        return [...this.tree.values()]
    }

    leaves(): string[] {
        return [...this.leafCandidates].filter(oid => !this.tree.has(oid))
    }

    bigParentOids(): string[] {
        return [...this.bigParents].filter(oid => !this.tree.has(oid))
    }

    private needsRead(ref: TreeRef): boolean {
        if (this.failures.has(ref.oid) || this.tooLarge.has(ref.oid)) {
            return false
        }
        return ref.role === 'parent' ? !this.parsed.has(ref.oid) : !this.plains.has(ref.oid)
    }

    async run(start: readonly TreeRef[]): Promise<void> {
        let frontier = [...start]
        while (frontier.length > 0) {
            const wanted = new Map<string, TreeRef>()
            for (const ref of frontier) {
                if (this.needsRead(ref) && !wanted.has(ref.oid + '\u0000' + ref.role)) {
                    wanted.set(ref.oid + '\u0000' + ref.role, ref)
                }
            }
            await this.fetch([...new Set([...wanted.values()].map(ref => ref.oid))])
            const next: TreeRef[] = []
            for (const ref of frontier) {
                this.handle(ref, next)
            }
            frontier = next
        }
    }

    /** `read_objects` over `oids` in batches; a deferred oid is asked again first, as the S3 walker does. */
    private async fetch(oids: readonly string[]): Promise<void> {
        let queue = [...oids]
        while (queue.length > 0) {
            const batch = queue.slice(0, PULL_OID_BATCH)
            queue = queue.slice(PULL_OID_BATCH)
            const ids = batch.map(oid => id32FromText(oid))
            if (ids.some(id => id === null)) {
                throw new WalkAbort(internalStop(null, 'A tree object has an id that is not canonical text.'))
            }
            const reads = await this.native.readObjects(this.token, ids as Uint8Array[])
            if (reads.length !== batch.length) {
                throw new WalkAbort(internalStop(null, 'A read answered another number of objects than it was asked.'))
            }
            const deferred: string[] = []
            batch.forEach((oid, i) => {
                const read = reads[i]
                if (id32ToText(read.oid) !== oid) {
                    throw new WalkAbort(internalStop(oid, 'A read answered another object than the one asked for at that position.'))
                }
                switch (read.status) {
                    case 'ok':
                        this.plains.set(oid, read)
                        break
                    case 'deferred':
                        deferred.push(oid)
                        break
                    case 'tooLarge':
                        this.tooLarge.add(oid)
                        break
                    case 'missing':
                        this.failures.set(oid, { code: 'missing', discard: false, oid, reason: 'The object is not in the folder.' })
                        break
                    case 'damaged':
                        this.failures.set(oid, { code: 'damaged', detail: 'unreadable', discard: false, oid, reason: 'No location of the object opens.' })
                        break
                }
            })
            if (deferred.length === batch.length) {
                throw new WalkAbort(internalStop(deferred[0], 'A read deferred every object it was asked for.'))
            }
            queue = [...deferred, ...queue]
        }
    }

    private fail(stop: PullTreeStop): void {
        if (stop.oid !== null && !this.failures.has(stop.oid)) {
            this.failures.set(stop.oid, stop)
        }
    }

    private handle(ref: TreeRef, next: TreeRef[]): void {
        if (this.failures.has(ref.oid)) {
            return
        }
        if (ref.role === 'parent') {
            this.handleParent(ref, next)
            return
        }
        const read = this.plains.get(ref.oid)
        if (read === undefined) {
            // Over the read cap: no bucket or list is that large.
            this.fail(invalidStop(ref.oid, 'A bucket or list is larger than the read cap.'))
            return
        }
        if (ref.role === 'bucket' && ref.bucket !== undefined) {
            const items = read.kind === KIND_BUCKET ? parseBucketBody(ref.bucket.set, ref.bucket.index, read.plain) : null
            if (items === null) {
                this.fail(invalidStop(ref.oid, 'The bucket is not the bucket its slot names.'))
                return
            }
            const target = ref.bucket.set === 'assets' ? this.assets : this.inlays
            for (const item of items) {
                target.push({ ref: item.key, oid: id32ToText(item.oid), size: item.size })
            }
        } else {
            const list = read.kind === KIND_OMITTED_LIST ? parseOmittedList(read.plain) : null
            if (list === null) {
                this.fail(invalidStop(ref.oid, 'The omitted list is not a canonical list.'))
                return
            }
            this.omitted = list
        }
        this.tree.set(ref.oid, { oid: ref.oid, role: ref.role })
    }

    private handleParent(ref: TreeRef, next: TreeRef[]): void {
        if (this.parsed.has(ref.oid)) {
            return
        }
        if (this.tooLarge.has(ref.oid)) {
            // Too large to read whole, so its kind is unknown here: it is judged with the leaves, and `locate` must then answer a
            // leaf kind, because a parent-kind object at this position would hide its children from the walk (I12).
            this.leafCandidates.add(ref.oid)
            this.bigParents.add(ref.oid)
            return
        }
        const read = this.plains.get(ref.oid)
        if (read === undefined) {
            return
        }
        if (read.kind === KIND_LEAF) {
            this.leafCandidates.add(ref.oid)
            this.plains.delete(ref.oid)
            return
        }
        if (read.kind !== KIND_PARENT) {
            this.fail(invalidStop(ref.oid, 'A parent position holds an object of another kind.'))
            return
        }
        const frame = decodeFrame(read.plain)
        if (frame.status !== 'ok') {
            this.fail(frameStop(read.plain, ref.oid) ?? invalidStop(ref.oid, frame.reason))
            return
        }
        let targets: ReturnType<typeof refsOfWith>
        try {
            targets = refsOfWith(WALK_TABLE, frame.type, JSON.parse(DECODER.decode(frame.payload)) as object)
        } catch {
            this.fail(invalidStop(ref.oid, 'The parent body does not parse.'))
            return
        }
        if (targets.some(target => id32FromText(target.tail) === null)) {
            this.fail(invalidStop(ref.oid, 'A parent names an id that is not canonical text.'))
            return
        }
        const isManifest = frame.type === UNIT_TYPE.manifest
        for (const target of targets) {
            if (isManifest && MANIFEST_PARENT_PATHS.has(target.path)) {
                next.push({ oid: target.tail, role: 'parent' })
            } else {
                this.leafCandidates.add(target.tail)
            }
        }
        this.parsed.add(ref.oid)
        this.plains.delete(ref.oid)
        this.tree.set(ref.oid, { oid: ref.oid, role: 'parent' })
    }
}

export interface WalkTargetInput {
    readonly native: SyncSessionNative
    readonly token: number
    readonly root: RootBody
}

/** The tree of one ok root, or the first thing that stops the pull before any write. */
export async function walkTarget(input: WalkTargetInput): Promise<PullTreeResult> {
    const { root } = input
    const start: TreeRef[] = [{ oid: root.manifest.oid, role: 'parent' }]
    root.assets.forEach((oid, index) => start.push({ oid, role: 'bucket', bucket: { set: 'assets', index } }))
    root.inlays.forEach((oid, index) => start.push({ oid, role: 'bucket', bucket: { set: 'inlays', index } }))
    if (root.omitted.list !== null) {
        start.push({ oid: root.omitted.list, role: 'omitted-list' })
    }
    const walk = new Walk(input.native, input.token)
    try {
        await walk.run(start)
    } catch (error) {
        if (error instanceof WalkAbort) {
            return { status: 'stopped', stop: error.stop }
        }
        throw error
    }
    const stop = walk.stop()
    if (stop !== null) {
        return { status: 'stopped', stop }
    }
    return {
        status: 'ok',
        tree: {
            tree: walk.treeObjects(),
            leaves: walk.leaves(),
            bigParents: walk.bigParentOids(),
            assets: walk.assets,
            inlays: walk.inlays,
            sides: Object.keys(root.side).sort().map((id): TargetItem => ({ ref: id, oid: root.side[id], size: null })),
            omitted: walk.omitted,
        },
    }
}
