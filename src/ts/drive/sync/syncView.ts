import { decodeFrame, refsOfWith, UNIT_TYPE, type UnitType } from '../../storage/store2/format'
import { WALK_TABLE } from '../../storage/store2/rtb/rows'
import { KIND_BUCKET, parseBucketBody, type BucketSet } from './buckets'
import { id32FromText, id32ToText } from './objectIds'
import { classifyRoot, KIND_OMITTED_LIST, parseOmittedList, type RootBody } from './snapshotRoot'
import type { ObjRead, SyncSessionNative, ViewReply } from './syncNative'
import { ignoredRoots, type TipRoot } from './tips'

/**
 * The page's reading of the folder (#410 S3b, D4.3): the roots of one `view` call classified as ok, newer or damaged, and R,
 * the union of the closures of every ok root. Nothing narrows R: a root this PC's failed verify left behind still counts
 * for it (dedupe still needs a complete location not in `bad`, which Rust answers). R is walked through `read_objects` over
 * the tree objects only: the manifest and its parents (kind 2), the buckets (kind 6) and the omitted list (kind 7). Every
 * other oid (leaves, assets, inlays, sides) comes from its parent unread.
 *
 * A tree object that fails every location goes to `bad` and marks the view incomplete: the closure of the root that needs it
 * is smaller than the root says, which a caller may only treat as "not known to be there", never as a reason to write less.
 */

const KIND_PARENT = 2

/**
 * The manifest positions whose targets are parent units (shards and the bucket-like units); every other walked position of
 * the manifest, and every position of a parent unit, names a leaf. A leaf read by mistake answers kind 1 and is a leaf.
 */
const MANIFEST_PARENT_PATHS: ReadonlySet<string> = new Set([
    'shards[]',
    'fixed.moduleIndex',
    'fixed.moduleBuckets[]',
    'fixed.pluginStorage.refs[]',
    'fixed.workspaces[]',
    'fixed.utilityConversations[]',
])

/** Oids per `read_objects` request; Rust may defer part of one by size. */
const READ_BATCH = 512

export interface ViewRoot extends TipRoot {
    readonly reason: string | null
    /** Of an ok root only. */
    readonly body: RootBody | null
    /** How many runs a damaged root was seen in, from Rust. */
    readonly sightings: number | null
}

export interface SyncView {
    readonly roots: readonly ViewRoot[]
    /** The roots left after this PC's verify-failed ones are removed (for tips and the empty-folder test). */
    readonly kept: readonly ViewRoot[]
    readonly ignored: readonly ViewRoot[]
    /** R: the oids of every ok root's closure, as 52-character text. */
    readonly closure: ReadonlySet<string>
    /** The closure of each ok root by snapId. */
    readonly closures: ReadonlyMap<string, ReadonlySet<string>>
    /** Tree objects that failed every location, as oid text. */
    readonly bad: readonly string[]
    /** True when a tree object of an ok root could not be read: the closures are partial. */
    readonly incomplete: boolean
    /** Any newer root, index or envelope, as Rust and the root classifier tell. */
    readonly newer: boolean
    readonly reply: ViewReply
}

interface TreeRef {
    readonly oid: string
    readonly kind: number
    /** Of a bucket: where it sits. */
    readonly bucket?: { readonly set: BucketSet, readonly index: number }
}

interface TreeNode {
    /** Every oid this object names. */
    readonly children: readonly string[]
    /** The names among them that are tree objects to read. */
    readonly trees: readonly TreeRef[]
}

function textOf(oid: Uint8Array): string {
    return id32ToText(oid)
}

function classify(reply: ViewReply, folderId: string): ViewRoot[] {
    return reply.roots.map((root): ViewRoot => {
        const bad = (status: 'damaged' | 'newer', reason: string): ViewRoot => ({
            snapId: root.snapId, status, lineage: [], supersedes: [], reason, body: null, sightings: root.sightings,
        })
        if (root.state === 'damaged') {
            return bad('damaged', root.row ?? 'damaged')
        }
        if (root.state === 'newer') {
            return bad('newer', root.row ?? 'newer')
        }
        if (root.plain === null) {
            return bad('damaged', 'The root has no plaintext')
        }
        const got = classifyRoot(root.plain, { snapId: root.snapId, folderId })
        if (got.status !== 'ok') {
            return bad(got.status, got.reason)
        }
        return {
            snapId: root.snapId, status: 'ok', lineage: got.root.lineage, supersedes: got.root.supersedes,
            reason: null, body: got.root, sightings: root.sightings,
        }
    })
}

/** The tree objects an ok root names directly, and the oids it names that are not read. */
function topOf(body: RootBody): { trees: TreeRef[], leaves: string[] } {
    const trees: TreeRef[] = [{ oid: body.manifest.oid, kind: KIND_PARENT }]
    body.assets.forEach((oid, index) => trees.push({ oid, kind: KIND_BUCKET, bucket: { set: 'assets', index } }))
    body.inlays.forEach((oid, index) => trees.push({ oid, kind: KIND_BUCKET, bucket: { set: 'inlays', index } }))
    if (body.omitted.list !== null) {
        trees.push({ oid: body.omitted.list, kind: KIND_OMITTED_LIST })
    }
    return { trees, leaves: Object.values(body.side) }
}

function parseNode(ref: TreeRef, read: Extract<ObjRead, { status: 'ok' }>): TreeNode | null {
    if (ref.kind === KIND_BUCKET && ref.bucket !== undefined && read.kind === KIND_BUCKET) {
        const items = parseBucketBody(ref.bucket.set, ref.bucket.index, read.plain)
        return items === null ? null : { children: items.map(item => textOf(item.oid)), trees: [] }
    }
    if (ref.kind === KIND_OMITTED_LIST && read.kind === KIND_OMITTED_LIST) {
        return parseOmittedList(read.plain) === null ? null : { children: [], trees: [] }
    }
    if (ref.kind === KIND_PARENT && read.kind !== KIND_PARENT) {
        // A position taken for a parent held a leaf: it has no children to walk.
        return read.kind === 1 ? { children: [], trees: [] } : null
    }
    if (ref.kind === KIND_PARENT) {
        const frame = decodeFrame(read.plain)
        if (frame.status !== 'ok') {
            return null
        }
        const type = read.plain[5] as UnitType
        let targets: ReturnType<typeof refsOfWith>
        try {
            const body = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(frame.payload)) as object
            targets = refsOfWith(WALK_TABLE, type, body)
        } catch {
            return null
        }
        const children = targets.map(target => target.tail)
        if (children.some(oid => id32FromText(oid) === null)) {
            return null
        }
        const trees = type === UNIT_TYPE.manifest
            ? targets.filter(target => MANIFEST_PARENT_PATHS.has(target.path)).map((target): TreeRef => ({ oid: target.tail, kind: KIND_PARENT }))
            : []
        return { children, trees }
    }
    return null
}

class Walker {
    readonly nodes = new Map<string, TreeNode>()
    readonly failed = new Set<string>()

    constructor(private readonly native: SyncSessionNative, private readonly token: number) {}

    /** Reads every tree object of `start` and of what they name that is not read yet. */
    async load(start: readonly TreeRef[]): Promise<void> {
        let frontier = start.filter(ref => !this.nodes.has(ref.oid) && !this.failed.has(ref.oid))
        while (frontier.length > 0) {
            const unique = new Map<string, TreeRef>()
            for (const ref of frontier) {
                unique.set(ref.oid, unique.get(ref.oid) ?? ref)
            }
            const next: TreeRef[] = []
            let queue = [...unique.values()]
            while (queue.length > 0) {
                const batch = queue.slice(0, READ_BATCH)
                queue = queue.slice(READ_BATCH)
                const oids = batch.map(ref => id32FromText(ref.oid))
                if (oids.some(oid => oid === null)) {
                    for (const ref of batch) {
                        this.failed.add(ref.oid)
                    }
                    continue
                }
                const reads = await this.native.readObjects(this.token, oids as Uint8Array[])
                const deferred: TreeRef[] = []
                batch.forEach((ref, i) => {
                    const read = reads[i]
                    if (read === undefined || textOf(read.oid) !== ref.oid) {
                        this.failed.add(ref.oid)
                    } else if (read.status === 'deferred') {
                        deferred.push(ref)
                    } else if (read.status !== 'ok') {
                        this.failed.add(ref.oid)
                    } else {
                        const node = parseNode(ref, read)
                        if (node === null) {
                            this.failed.add(ref.oid)
                        } else {
                            this.nodes.set(ref.oid, node)
                            next.push(...node.trees.filter(tree => !this.nodes.has(tree.oid) && !this.failed.has(tree.oid)))
                        }
                    }
                })
                queue = [...deferred, ...queue]
            }
            frontier = next
        }
    }
}

/** The closure of one ok root over the walked nodes; the second value says whether a tree object was missing from it. */
function closureOf(body: RootBody, walker: Walker): { oids: Set<string>, complete: boolean } {
    const { trees, leaves } = topOf(body)
    const oids = new Set<string>(leaves)
    let complete = true
    const seen = new Set<string>()
    const visit = (ref: TreeRef): void => {
        if (seen.has(ref.oid)) {
            return
        }
        seen.add(ref.oid)
        oids.add(ref.oid)
        const node = walker.nodes.get(ref.oid)
        if (node === undefined) {
            complete = false
            return
        }
        for (const child of node.children) {
            oids.add(child)
        }
        node.trees.forEach(visit)
    }
    trees.forEach(visit)
    return { oids, complete }
}

export interface ReadViewInput {
    readonly native: SyncSessionNative
    readonly token: number
    readonly folderId: string
    /** This PC's `verifyFailed` snapIds from the base record. */
    readonly verifyFailed: readonly string[]
}

/** One `view` call, the classification of its roots, and R over every ok root. */
export async function readView(input: ReadViewInput): Promise<SyncView> {
    const reply = await input.native.view(input.token)
    const roots = classify(reply, input.folderId)
    const split = ignoredRoots(roots, input.verifyFailed)
    const walker = new Walker(input.native, input.token)
    const starts: TreeRef[] = []
    for (const root of roots) {
        if (root.body !== null) {
            starts.push(...topOf(root.body).trees)
        }
    }
    await walker.load(starts)
    const closure = new Set<string>()
    const closures = new Map<string, ReadonlySet<string>>()
    let incomplete = false
    for (const root of roots) {
        if (root.body === null) {
            continue
        }
        const got = closureOf(root.body, walker)
        incomplete = incomplete || !got.complete
        closures.set(root.snapId, got.oids)
        for (const oid of got.oids) {
            closure.add(oid)
        }
    }
    return {
        roots,
        kept: split.kept,
        ignored: split.ignored,
        closure,
        closures,
        bad: [...walker.failed],
        incomplete,
        newer: reply.newer || roots.some(root => root.status === 'newer') || reply.newerIndexes.length > 0,
        reply,
    }
}
