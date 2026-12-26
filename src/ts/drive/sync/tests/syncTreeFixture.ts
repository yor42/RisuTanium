/**
 * A store whose user text reaches every position of a parent body, written by the real writers, with the children the page's
 * own walk finds. Shared by the shape test of the walk and by the `ts.s6.tree` vectors. A test file that uses it mocks
 * `moduleIndexParams` with a mutable layout, so that `rtbWorld` can pick one.
 */
import { expect } from 'vitest'
import { decodeFrame, refsOfWith, type UnitType } from 'src/ts/storage/store2/format'
import { WALK_TABLE, rowId } from 'src/ts/storage/store2/rtb/rows'
import { buildSmall, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'
import { rtbWorld, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { bucketOids, buildBuckets, KIND_ASSET, KIND_BUCKET, type BucketItem } from '../buckets'
import { id32FromText, id32ToText, oidOf } from '../objectIds'
import { buildPortable, KIND_PARENT } from '../portable'
import { buildMax, buildOmitted, encodeRoot, KIND_OMITTED_LIST, type RootBody } from '../snapshotRoot'
import { stateDigest, stateText } from '../stateDigest'
import { readView } from '../syncView'
import { FakeSyncNative } from './syncNativeFake'

/** The keys and names a tree is built under. */
export interface TreeNames {
    readonly kId: Uint8Array
    readonly folderId: string
    readonly snapId: string
}

/** What a tree can carry beside its hostile text. */
export interface TreeExtra {
    readonly tag?: string
    readonly wsFields?: Obj
    readonly fileFields?: Obj
}

const textOf = (oid: Uint8Array): string => id32ToText(oid)

export function payloadOf(plain: Uint8Array): Uint8Array {
    const frame = decodeFrame(plain)
    if (frame.status !== 'ok') {
        throw new Error('A parent frame does not decode.')
    }
    return frame.payload
}

/** A store whose user text carries `hostile` in every position that reaches a parent body. */
function databaseOf(hostile: string, extra: TreeExtra = {}): Obj {
    const db = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
    const characters = db.characters as Obj[]
    const first = characters[0]
    const second = characters[1]
    ;((first.chats as Obj[])[0]).alt = [{ m: { role: 'char', data: 'alternative', time: 1 }, p: null, a: 1 }]
    first.name = `${first.name as string}${hostile}`
    first.tags = extra.tag === undefined ? ['t', hostile] : ['t', hostile, extra.tag]
    first.creator = hostile
    first.image = hostile
    if (hostile !== '') {
        ;((first.chats as Obj[])[0]).id = hostile
    }
    second.type = 'group'
    second.characters = [first.chaId, hostile]
    const modules = db.modules as Obj[]
    modules[0].name = hostile
    modules[0].description = hostile
    modules[0].namespace = hostile
    modules[0].icon = hostile
    db.taskPresets = [{ name: 'tp1', x: 1 }, { name: 'tp2', y: 2 }]
    db.utilityWorkspaces = [{
        id: 'w1', name: `Docs${hostile}`, createdAt: 1, ...extra.wsFields,
        files: [
            { id: 'f1', path: `notes/${hostile}.md`, text: 'rules', size: 5, mtime: 2, ...extra.fileFields },
            { id: 'f2', path: 'notes/a.md', text: 'note', size: 4, mtime: 3 },
        ],
    }]
    db.chatDrafts = [{ cha: 'draft-cha', chat: 'draft-chat', shown: true, drafts: [{ m: 'id:m1', text: 'unsent edit', bh: '0123456789abcdef0123456789abcdef', at: 1 }] }]
    db.utilityConversations = [
        { id: 'c1', record: { mode: 'utility', workspaceId: null, preset: null, title: `First${hostile}`, createdAt: 1, updatedAt: 2 }, turns: [{ id: 't1', role: 'user', content: 'hello', at: 10, state: 'done' }] },
    ]
    db.loadouts = [{ name: 'lo1' }]
    db.statics = { s: 1 }
    db.pluginCustomStorage = { ...(db.pluginCustomStorage as Obj), [`key${hostile}`]: hostile, [hostile]: 1 }
    return db
}

export interface Tree {
    /** Plaintext and kind of every tree object, by oid text. */
    objects: Map<string, { kind: number, plain: Uint8Array }>
    root: RootBody
    rootPlain: Uint8Array
}

async function treeOf(world: RtbWorld, names: TreeNames, hostile: string): Promise<Tree> {
    const { kId, folderId, snapId } = names
    const portable = await buildPortable({ backend: await world.open(), kId, table: null })
    const objects: Tree['objects'] = new Map()
    for (const [text, source] of portable.sources) {
        if (source.kind === 'parent') {
            objects.set(text, { kind: KIND_PARENT, plain: source.frame })
        }
    }
    const item = (key: string, seed: number): BucketItem => ({ key, oid: oidOf(kId, KIND_ASSET, Uint8Array.of(seed)), size: seed })
    const assets = buildBuckets(kId, 'assets', [item('assets/a.png', 1), item(`assets/${hostile}k.png`, 2)])
    const inlays = buildBuckets(kId, 'inlays', [item('inlay-1', 3), item(hostile === '' ? 'inlay-2' : hostile, 4)])
    for (const bucket of [...assets, ...inlays]) {
        objects.set(textOf(bucket.oid), { kind: KIND_BUCKET, plain: bucket.body })
    }
    const omitted = buildOmitted(kId, [{ kind: 'asset', ref: hostile === '' ? 'gone' : hostile, reason: 'too-large' }])
    if (omitted.list === null) {
        throw new Error('The omitted list is empty.')
    }
    objects.set(textOf(omitted.list.oid), { kind: KIND_OMITTED_LIST, plain: omitted.list.body })
    const side = oidOf(kId, 5, Uint8Array.of(9))
    const manifestOid = portable.manifestOid
    const root: RootBody = {
        rts: 1,
        snapId,
        folderId,
        parent: null,
        lineage: [],
        supersedes: [],
        device: { label: 'd', platform: 'test', tag: 'abcdefgh' },
        writer: 'test',
        createdAt: 1,
        committedAt: 2,
        state: stateText(stateDigest(kId, { manifestOid, assetBuckets: bucketOids(assets), inlayBuckets: bucketOids(inlays), sides: new Map() })),
        manifest: { oid: textOf(manifestOid), req: portable.req },
        max: buildMax(portable.max, ['side.iris']),
        assets: bucketOids(assets).map(textOf),
        inlays: bucketOids(inlays).map(textOf),
        side: { 'side.iris': textOf(side) },
        omitted: { counts: omitted.counts, list: textOf(omitted.list.oid) },
        counts: { objects: 1, bytes: 1 },
    }
    return { objects, root, rootPlain: encodeRoot(root) }
}

/** The closure the page itself computes for the root, read through `readView`. */
export async function pageClosure(tree: Tree, names: TreeNames): Promise<ReadonlySet<string>> {
    const { kId, folderId, snapId } = names
    const native = new FakeSyncNative(folderId)
    for (const [text, object] of tree.objects) {
        native.plantObject(id32FromText(text) as Uint8Array, object.kind, object.plain)
    }
    native.plantRoot(snapId, tree.rootPlain)
    await native.sessionOpen(kId, kId, folderId)
    const view = await readView({ native, token: native.sessionToken(), folderId, verifyFailed: [] })
    expect(view.roots.map(root => root.status)).toEqual(['ok'])
    expect(view.bad).toEqual([])
    expect(view.incomplete).toBe(false)
    return view.closures.get(snapId) as ReadonlySet<string>
}

/** The `WALK_TABLE` rows that have at least one target in a parent body of the tree. */
export function rowsFilled(tree: Pick<Tree, 'objects'>): Set<string> {
    const filled = new Set<string>()
    for (const object of tree.objects.values()) {
        if (object.kind !== KIND_PARENT) {
            continue
        }
        const type = object.plain[5] as UnitType
        const body = JSON.parse(new TextDecoder().decode(payloadOf(object.plain))) as object
        for (const row of WALK_TABLE) {
            if (row.type === type && refsOfWith([row], type, body).length > 0) {
                filled.add(rowId(row))
            }
        }
    }
    return filled
}

export const buildTree = async (names: TreeNames, moduleLayout: 1 | 2, hostile = '', extra: TreeExtra = {}): Promise<Tree> =>
    await treeOf(await rtbWorld({ layout: moduleLayout, database: databaseOf(hostile, extra) }), names, hostile)
