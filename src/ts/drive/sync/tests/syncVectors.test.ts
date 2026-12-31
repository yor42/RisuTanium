// @vitest-environment node
/**
 * S2-VEC, the page half. This side produces the `ts` section of `syncVectors.json` (keys,
 * oids and ids the Rust side must reproduce) and opens every envelope, the pack and the index
 * of the `rust` section, which Rust writes. Each producer regenerates its section in an
 * ordinary run and compares decoded values with the committed file; the file is written
 * only under `SYNC_VECTORS_WRITE=1`, so a CRLF checkout cannot fail the check.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test, vi } from 'vitest'
import { sha256 } from '@noble/hashes/sha2.js'
import type { Kdf } from '../../rtb/sealed/kdf'
import { encodeFrame, UNIT_TYPE } from 'src/ts/storage/store2/format'
import { FRAME_CODEC, FRAME_FMT, KNOWN_REQ, UNIT_TYPE_IDS } from 'src/ts/storage/store2/format/versions'
import { WALK_TABLE, rowId } from 'src/ts/storage/store2/rtb/rows'
import { encodeSideLine } from '../../rtb/sideLines'
import { ASSET_BUCKET_COUNT, INLAY_BUCKET_COUNT, KIND_ASSET, KIND_BUCKET, assetBucketOf, assetOidFromName, bucketOids, buildBuckets, inlayBucketOf } from '../buckets'
import { encodeInlayPlain, inlayOid, KIND_INLAY } from '../inlayPlain'
import { id32FromText, id32ToText, indexId32, oidOf, rootId32 } from '../objectIds'
import { buildOmitted, classifyRoot, encodeRoot, KIND_OMITTED_LIST, LINEAGE_CAP, SUPERSEDES_CAP, type RootBody } from '../snapshotRoot'
import { stateDigest, stateText } from '../stateDigest'
import { KIND_SIDE, SIDE_VERSION, unreadableSideOid } from '../syncSides'
import { encodeSyncTable } from '../syncTable'
import { buildSlotWith, classifySlot, deriveSyncKeys, mayDelete, wipeSyncKeys, type ParsedSlot, type Rng } from '../syncKeys'
import { baseReadOf, pullBeginRefusal, pushBeginRefusal, type BaseRead } from '../baseRecord'
import {
    decodeBaseRead, decodeFlush, decodeHeads, decodeLocates, decodeProbe, decodeStageLen, decodeStageRead, decodeStaged, encodeOids, encodeProbeKeys, encodePullBegin, encodePullReplacing,
    encodeSnapOids, encodeStageRead, KEY_CAP, STAGE_LEN_CHUNK, probeBatches, probeKeyViolation, PROBE_BODY_CAP, PROBE_MAX_KEYS, pullFreeOf, PULL_OID_BATCH, type PullBeginBody, type PullReplacing,
    encodeHeldSide, encodePullCommitting, encodePullLanded, encodePushBegin, type BeginOver, type HeldSide, type HeldSides, type JsonValue, type PushOver, type PullCommitting,
    type CheckBeginReply, type CheckStepReply, type CheckStop, type CleanApplyReply, type CleanListReply, type CleanStop, type NamedSync, type RetentionStop, type SweepReply, type SweepStop, type SyncGap,
} from '../syncNative'
import { unreadableOf } from '../syncCases'
import parityTable from 'src/ts/storage/tests/assetKeyParity.json'
import { FakeSyncNative, flushPlanOf, FolderModel, type FakePending, type FakeRecord, type FakeReplacing } from './syncNativeFake'
import {
    KIND_INDEX,
    KIND_ROOT,
    chunkNonce,
    classifyEntry,
    classifyHeader,
    fromHex,
    hex,
    openInPack,
    openIndex,
    openPackObject,
    openSelf,
    type Entry,
} from './envelopeOpen'
import { buildTree, pageClosure, rowsFilled, type Tree, type TreeExtra } from './syncTreeFixture'

/** The writer layout of a module index, set per tree by `rtbWorld`. */
const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 2 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type Obj = { [key: string]: Json }

const here = path.dirname(fileURLToPath(import.meta.url))
const VECTORS = path.join(here, 'syncVectors.json')

function sorted(value: Json): Json {
    if (Array.isArray(value)) {
        return value.map(sorted)
    }
    if (value !== null && typeof value === 'object') {
        const out: Obj = {}
        for (const key of Object.keys(value).sort()) {
            out[key] = sorted(value[key])
        }
        return out
    }
    return value
}

function readVectors(): Obj {
    return JSON.parse(readFileSync(VECTORS, 'utf8')) as Obj
}

function asObj(value: Json | undefined): Obj {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('an object was expected')
    }
    return value
}

function asArr(value: Json | undefined): Json[] {
    if (!Array.isArray(value)) {
        throw new Error('an array was expected')
    }
    return value
}

const str = (value: Json | undefined): string => {
    if (typeof value !== 'string') {
        throw new Error('a string was expected')
    }
    return value
}

const num = (value: Json | undefined): number => {
    if (typeof value !== 'number') {
        throw new Error('a number was expected')
    }
    return value
}

/** The markers the Rust producer stores in place of a root body's bucket lists, and how many buckets each stands for. */
const STORED_FILLERS: ReadonlyMap<string, number> = new Map([['~A256~', 256], ['~I64~', 64]])

function fillerList(marker: string): string[] {
    const count = STORED_FILLERS.get(marker)
    if (count === undefined) {
        throw new Error(`unknown stored marker ${marker}`)
    }
    return Array<string>(count).fill('0'.repeat(52))
}

/**
 * A root plaintext as `rust` stores it (hex) or a stored `publishRoot` body, with every marker expanded
 * to the list it stands for. A value without a marker is answered as it is.
 */
function expandStored(value: Json): Json {
    if (typeof value === 'string') {
        return value.replace(/~[^~]*~?/g, marker => hex(new TextEncoder().encode(JSON.stringify(fillerList(marker)))))
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return value
    }
    return Object.fromEntries(Object.entries(value).map(([key, member]) =>
        [key, typeof member === 'string' && member.startsWith('~') ? fillerList(member) : member]))
}

function entryOf(json: Json | undefined): Entry {
    const e = asObj(json)
    return { oid: fromHex(str(e.oid)), offset: num(e.offset), len: num(e.len), plainLen: num(e.plainLen), chunkSize: num(e.chunkSize), kind: num(e.kind) }
}

function pattern(len: number, seed: number): Uint8Array {
    return Uint8Array.from({ length: len }, (_, i) => (seed + i * 7) & 0xff)
}

/** A deterministic byte source, so a rebuilt slot is byte-equal to the committed one. */
function seededRng(seed: string): Rng {
    let counter = 0
    return n => {
        const out = new Uint8Array(n)
        for (let at = 0; at < n; at += 32) {
            const block = sha256(new TextEncoder().encode(`${seed}:${counter++}`))
            out.set(block.subarray(0, Math.min(32, n - at)), at)
        }
        return out
    }
}

/** A cheap KDF: the slot bytes' structure is what the vectors pin, not Argon2id's cost. */
const vectorKdf: Kdf = async (password, salt) => sha256(Uint8Array.from([...password, ...salt]))

const SLOT_FOLDER = 'tsvectorfolder0000000000ab'
const SLOT_OTHER_FOLDER = 'tsvectorfolder0000000000ac'
const SLOT_PASSWORD = new TextEncoder().encode('vector password')

async function vectorSlot(slotId: string, replaces: string | null, created: number, folderId = SLOT_FOLDER): Promise<Uint8Array> {
    const fk = Uint8Array.from({ length: 32 }, (_, i) => 0x40 + i)
    return await buildSlotWith({ fk, folderId, slotId, replaces, created: BigInt(created), password: SLOT_PASSWORD, kdf: vectorKdf, cost: { m: 8, t: 1 }, rng: seededRng(slotId) })
}

function parsed(slotId: string, bytes: Uint8Array): ParsedSlot {
    const got = classifySlot(slotId, bytes, bytes.length, SLOT_FOLDER)
    if (got.class !== 'candidate') {
        throw new Error('a candidate was expected')
    }
    return got.slot
}

/** What `slots_prune` must answer for `keep` over the slots, by the shared rule. */
function pruneExpectation(slots: ReadonlyArray<readonly [string, Uint8Array]>, keep: string): Obj {
    const all = slots.map(([slotId, bytes]) => parsed(slotId, bytes))
    const keeper = all.find(s => s.slotId === keep)
    if (keeper === undefined) {
        return { keep, refused: 'keep-not-candidate' }
    }
    if (all.some(s => s.replaces === keep)) {
        return { keep, refused: 'keep-named' }
    }
    const deleted = all.filter(s => s.slotId !== keep && mayDelete(keeper, s)).map(s => s.slotId).sort()
    return { keep, deleted }
}

async function buildSlotsSection(): Promise<Obj> {
    const a = 'a'.repeat(26)
    const b = 'b'.repeat(26)
    const c = 'c'.repeat(26)
    const y = 's'.repeat(26)
    const x = 't'.repeat(26)
    const z = 'u'.repeat(26)
    const good = await vectorSlot(a, null, 100)
    const withBytes = (f: (bytes: Uint8Array) => void): Uint8Array => {
        const copy = good.slice()
        f(copy)
        return copy
    }
    const cases: ReadonlyArray<readonly [string, Uint8Array, string]> = [
        ['candidate', good, 'candidate'],
        ['v2', withBytes(bytes => { bytes[8] = 2 }), 'newer'],
        ['bad magic', withBytes(bytes => { bytes[0] ^= 1 }), 'damaged'],
        ['219 bytes', good.slice(0, 219), 'damaged'],
        ['reserved set', withBytes(bytes => { bytes[11] = 1 }), 'newer'],
        ['kdf 2', withBytes(bytes => { bytes[10] = 2 }), 'newer'],
        ['another folder', await vectorSlot(a, null, 100, SLOT_OTHER_FOLDER), 'foreign'],
        ['renamed', good, 'damaged'],
    ]
    // Y, and X rewrapped from Y with a clock behind Y: created = Y.created + 1.
    const yBytes = await vectorSlot(y, null, 1000)
    const xBytes = await vectorSlot(x, y, 1001)
    const zBytes = await vectorSlot(z, null, 750)
    const raceSet: ReadonlyArray<readonly [string, Uint8Array]> = [
        [a, good],
        [b, await vectorSlot(b, a, 200)],
        [c, await vectorSlot(c, a, 300)],
    ]
    const skewSet: ReadonlyArray<readonly [string, Uint8Array]> = [[y, yBytes], [x, xBytes], [z, zBytes]]
    const hex2 = (slots: ReadonlyArray<readonly [string, Uint8Array]>): Json[] => slots.map(([slotId, bytes]) => ({ slotId, bytes: hex(bytes) }))
    return {
        folderId: SLOT_FOLDER,
        cases: cases.map(([name, bytes, cls]) => ({
            name,
            // The `renamed` case is classified under another name than its slotId.
            asName: name === 'renamed' ? 'b'.repeat(26) : a,
            bytes: hex(bytes),
            class: cls,
        })),
        sets: [
            { name: 'race', slots: hex2(raceSet), runs: [b, c, a].map(keep => pruneExpectation(raceSet, keep)) },
            { name: 'skew', slots: hex2(skewSet), runs: [x, y, z].map(keep => pruneExpectation(skewSet, keep)) },
            { name: 'cycle-without-x', slots: hex2([[y, yBytes], [z, zBytes]]), runs: [pruneExpectation([[y, yBytes], [z, zBytes]], y)] },
        ],
    }
}
const textBytes = (text: string): Uint8Array => new TextEncoder().encode(text)

/** The S3 builders' outputs the Rust side recomputes: buckets, the state digest with its side order and sentinel, the inlay and side plaintexts, a portable parent, the table and the root bytes. */
function buildS3Section(kId: Uint8Array): Obj {
    const filled = (seed: number): Uint8Array => new Uint8Array(32).fill(seed)
    const assetItems = [
        { key: 'assets/literal-a.png', oid: filled(0x11), size: 5 },
        { key: 'assets/literal-b.png', oid: filled(0x12), size: 6 },
        { key: '\u{1d4b3}', oid: filled(0x13), size: 7 },
        { key: '～', oid: filled(0x14), size: 8 },
    ]
    const inlayItems = [{ key: 'inlay-one', oid: filled(0x21), size: 100 }, { key: 'inlay-two', oid: filled(0x22), size: 200 }]
    const assets = buildBuckets(kId, 'assets', assetItems)
    const inlays = buildBuckets(kId, 'inlays', inlayItems)
    const populated = (set: ReturnType<typeof buildBuckets>, count: number): Json[] => set
        .filter(bucket => bucket.body.length > 2)
        .slice(0, count)
        .map(bucket => ({ index: bucket.index, body: hex(bucket.body), oid: hex(bucket.oid) }))
    const emptyAsset = assets.find(bucket => bucket.body.length === 2)
    const emptyInlay = inlays.find(bucket => bucket.body.length === 2)
    if (emptyAsset === undefined || emptyInlay === undefined) {
        throw new Error('An empty bucket was expected.')
    }

    const hashBytes = textBytes('hash-named asset bytes')
    const hashName = hex(sha256(hashBytes))

    const sides: ReadonlyArray<readonly [string, Uint8Array]> = [
        ['side.mcp-tool-calls', filled(0x33)],
        ['side.iris', unreadableSideOid()],
        ['side.é', filled(0x34)],
        ['side.chromemory-vectors', filled(0x35)],
    ]
    const manifestOid = filled(0x01)
    const digest = stateDigest(kId, { manifestOid, assetBuckets: bucketOids(assets), inlayBuckets: bucketOids(inlays), sides: new Map(sides) })

    const inlayMeta = { id: 'inlay-one', repr: 'blob' as const, mime: 'image/png', fields: { name: 'a.png', w: 3 } }
    const inlayBody = pattern(40, 17)
    const inlayPlain = encodeInlayPlain(inlayMeta, inlayBody)

    const sideLines = new Uint8Array([...encodeSideLine('a', { n: 1 }), ...encodeSideLine('b', { n: 2 })])

    const parentFrame = encodeFrame(UNIT_TYPE.manifest, textBytes('{"portable":"parent"}'))
    const parentOid = oidOf(kId, 2, parentFrame)
    const parentRef = [id32ToText(parentOid), parentFrame.length, new DataView(parentFrame.buffer, parentFrame.byteOffset).getUint32(parentFrame.length - 4, true)]

    const table = encodeSyncTable(new Map([
        ['tail-b', { oid: filled(0x41), bytes: 77, crc: 0xdeadbeef, fmt: 1 }],
        ['tail-a', { oid: filled(0x42), bytes: 78, crc: 0x01020304, fmt: 2 }],
    ]))

    const omitted = buildOmitted(kId, [
        { kind: 'unit', ref: 'chat-1', reason: 'unreadable' },
        { kind: 'asset', ref: 'assets/x.png', reason: 'too-large' },
    ])
    const omittedList = omitted.list
    if (omittedList === null) {
        throw new Error('An omittedList was expected.')
    }
    const root: RootBody = {
        rts: 1,
        snapId: 'tssnapshot0000000000000000',
        folderId: 'tsvectorfolder0000000000ab',
        parent: null,
        lineage: [],
        supersedes: [],
        device: { label: 'Vector PC', platform: 'windows', tag: 'abcd1234' },
        writer: 'risutanium-s3',
        createdAt: 1_700_000_000_000,
        committedAt: 1_700_000_000_500,
        state: stateText(digest),
        manifest: { oid: id32ToText(manifestOid), req: ['chat-alt'] },
        max: { frameFmt: 1, codec: 0, unitTypes: [UNIT_TYPE.manifest], sideV: { 'side.iris': 1 } },
        assets: bucketOids(assets).map(id32ToText),
        inlays: bucketOids(inlays).map(id32ToText),
        side: { 'side.mcp-tool-calls': id32ToText(filled(0x33)) },
        omitted: { counts: omitted.counts, list: id32ToText(omittedList.oid) },
        counts: { objects: 9, bytes: 4321 },
    }
    const rootBytes = encodeRoot(root)

    return {
        kinds: { asset: KIND_ASSET, bucket: KIND_BUCKET, inlay: KIND_INLAY, side: KIND_SIDE, omittedList: KIND_OMITTED_LIST },
        buckets: {
            assetCount: ASSET_BUCKET_COUNT,
            inlayCount: INLAY_BUCKET_COUNT,
            assetItems: assetItems.map(item => ({ key: item.key, oid: hex(item.oid), size: item.size, bucket: assetBucketOf(item.key) })),
            inlayItems: inlayItems.map(item => ({ key: item.key, oid: hex(item.oid), size: item.size, bucket: inlayBucketOf(item.key) })),
            assets: populated(assets, 4),
            inlays: populated(inlays, 2),
            emptyAsset: { index: emptyAsset.index, body: hex(emptyAsset.body), oid: hex(emptyAsset.oid) },
            emptyInlay: { index: emptyInlay.index, body: hex(emptyInlay.body), oid: hex(emptyInlay.oid) },
            assetOids: bucketOids(assets).map(hex),
            inlayOids: bucketOids(inlays).map(hex),
        },
        hashNamed: { key: `assets/${hashName}.png`, bytes: hex(hashBytes), oid: hex(assetOidFromName(kId, `assets/${hashName}.png`) as Uint8Array) },
        sentinel: hex(unreadableSideOid()),
        state: {
            manifestOid: hex(manifestOid),
            sides: sides.map(([id, oid]) => ({ id, oid: hex(oid) })),
            digest: hex(digest),
            text: stateText(digest),
        },
        inlay: { meta: inlayMeta as unknown as Json, body: hex(inlayBody), plain: hex(inlayPlain), oid: hex(inlayOid(kId, inlayPlain)) },
        side: { lines: hex(sideLines), oid: hex(oidOf(kId, KIND_SIDE, sideLines)) },
        portableParent: { frame: hex(parentFrame), oid: hex(parentOid), ref: parentRef },
        table: { bytes: hex(table), sha256: hex(sha256(table)) },
        omittedList: { counts: omitted.counts as unknown as Json, body: hex(omittedList.body), oid: hex(omittedList.oid) },
        root: { snapId: root.snapId, folderId: root.folderId, text: new TextDecoder().decode(rootBytes), sha256: hex(sha256(rootBytes)) },
    }
}


// ---------------------------------------------------------------- S4a-VEC, the page half

const S4A_SNAP = 't'.repeat(26)
const labelOid = (label: string): Uint8Array => sha256(textBytes(`ts.s4a ${label}`))
const labelOids = (label: string, count: number): Uint8Array[] => Array.from({ length: count }, (_, i) => labelOid(`${label} ${i}`))

interface ParityCase {
    readonly key: string
    readonly fill?: string
    readonly times?: number
}

/** The key a parity case names: `{fill}` in `key` stands for `fill` repeated `times` times. */
const parityKey = (item: ParityCase): string => item.fill === undefined ? item.key : item.key.replace('{fill}', item.fill.repeat(item.times ?? 0))

/** `assets/`, then 16 segments of 240 `a` and a last one of `last`, joined by `/`: 4,096 bytes for 233 and 4,097 for 234. */
const longKey = (last: number): string => 'assets/' + [...Array.from({ length: 16 }, () => 'a'.repeat(240)), 'a'.repeat(last)].join('/')

/** The keys whose rule-1 answer both suites compare: the parity table plus S4a's own (N13). */
function s4aKeys(): string[] {
    const own = [
        'assets/a.png', 'assets/sub/dir/pic.png', 'assets/a:b.png', 'docs/x.png', 'assets/', longKey(233), longKey(234),
        'assets/risu-write-0123456789abcdef.tmp/inner.png', 'assets/cafe\u0301.png', 'assets/caf\u00e9.png',
    ]
    return [...new Set([...(parityTable as ParityCase[]).map(parityKey), ...own])]
}

/** The bodies the page encodes (each command's own Rust parser takes them) and the key rule's answers (the probe's guard must not contradict them). */
function buildS4aSection(): Obj {
    const probeKeys = ['assets/a.png', 'assets/b/c.png', 'assets/caf\u00e9.png', 'assets/d e']
    const begin: PullBeginBody = {
        snapId: S4A_SNAP,
        target: { state: 'st-t', manifestOid: 'm-t' },
        pre: {
            state: 'st-a', manifestOid: 'm-a', baseSeq: 4, sides: { 'side.iris': 'oid-1', 'side.search': 'unreadable' },
            omitted: [{ kind: 'asset', ref: 'assets/a.png', oid: 'oid-2' }, { kind: 'inlay', ref: 'inlay-1.png', oid: null }, { kind: 'side', ref: 'side.iris', oid: 'oid-1' }],
        },
    }
    const entries: PullReplacing[] = [
        { ref: 'assets/a.png', kind: 'asset', preOid: null, targetOid: 'tgt-1' },
        { ref: 'inlay-1.png', kind: 'inlay', preOid: 'pre-2', targetOid: 'tgt-2' },
        { ref: 'side.iris', kind: 'side', preOid: 'pre-3', targetOid: 'tgt-3' },
    ]
    // Per key, the platforms whose rule 1 admits it: `p` for posix, `w` for windows, `pw` for both, empty for neither.
    const keyCases: Obj = {}
    for (const key of s4aKeys()) {
        keyCases[key] = (probeKeyViolation(key, 'posix') === null ? 'p' : '') + (probeKeyViolation(key, 'windows') === null ? 'w' : '')
    }
    const decoder = new TextDecoder()
    return {
        bodies: {
            locate: [hex(encodeOids(labelOids('locate', 3))), hex(encodeOids(labelOids('locate wide', 40)))],
            leafHead: [hex(encodeOids(labelOids('head', 2)))],
            stageObjects: [hex(encodeSnapOids(S4A_SNAP, labelOids('stage', 3)))],
            stageRead: [hex(encodeStageRead(S4A_SNAP, labelOid('read'), 0)), hex(encodeStageRead(S4A_SNAP, labelOid('read'), 0x01020304)), hex(encodeStageRead(S4A_SNAP, labelOid('read'), STAGE_LEN_CHUNK))],
            addReplacing: entries.map(entry => hex(encodePullReplacing(entry))),
            pullBegin: [hex(encodePullBegin(begin))],
            probe: [{ keys: probeKeys, body: hex(encodeProbeKeys(probeKeys)) }],
            // The text of the JSON bodies, for the reader of the file; Rust parses the bytes above.
            pullBeginText: decoder.decode(encodePullBegin(begin)),
        },
        keyCases,
        limits: { pullOidBatch: PULL_OID_BATCH, keyCap: KEY_CAP, probeBodyCap: PROBE_BODY_CAP },
    }
}

/** The S5 JSON bodies as the page encodes them, each with the value it says. */
function buildS5Section(): Obj {
    const s = (c: string): string => c.repeat(26)
    const choice = { kind: 'mine', kept: s('a'), snapId: s('n'), supersedes: [s('o')] }
    const held: HeldSides = { 'side.iris': { target: 'h-1', at: null }, 'side.search': { target: 'h-2', at: 'unreadable' } }
    const pull: PullBeginBody = {
        snapId: s('t'),
        target: { state: 'st-t', manifestOid: 'm-t' },
        pre: { state: 'st-a', manifestOid: 'm-a', baseSeq: 4, sides: { 'side.iris': 'oid-1' }, omitted: [{ kind: 'asset', ref: 'assets/a.png', oid: null }] },
    }
    const committing = { baseState: 'st-new', lineage: [s('c')], omittedList: null }
    const bodies = (list: readonly Uint8Array[]): Json[] => list.map(body => ({ body: hex(body), value: JSON.parse(new TextDecoder().decode(body)) as Json }))
    return {
        bodies: {
            pushBegin: bodies([
                encodePushBegin(s('n')),
                encodePushBegin(s('n'), choice, { kind: 'pull', snapId: s('t'), phase: 'landed' }, held, 'p-1'),
                encodePushBegin(s('n'), choice, 'damaged'),
                encodePushBegin(s('n'), undefined, undefined, {}, 'p-1'),
            ]),
            pullBegin: bodies([
                encodePullBegin(pull),
                encodePullBegin({ ...pull, choice, over: { kind: 'push', snapId: s('s') }, held }),
                encodePullBegin({ ...pull, over: { kind: 'pull', snapId: s('u'), phase: 'committing' } }),
                encodePullBegin({ ...pull, over: 'damaged' }),
            ]),
            pullLanded: bodies([encodePullLanded(), encodePullLanded('m-1')]),
            heldSide: bodies([encodeHeldSide('side.iris', { target: 'h-1', at: 'o-1' }), encodeHeldSide('side.iris', { target: 'h-1', at: null }), encodeHeldSide('side.iris', null)]),
            pullCommitting: bodies([encodePullCommitting(committing), encodePullCommitting({ ...committing, omittedList: 'om-2', supersedes: [s('o')] })]),
        },
    }
}

/** The inputs and results the Rust side reproduces. */
const S6_SNAP = 'a'.repeat(26)
const S6_FOLDER = 'c'.repeat(26)
const S6_OID = id32ToText(new Uint8Array(32).fill(1))
const S6_PARENT = 'b'.repeat(26)

/** A root body; `assets` and `inlays` hold one oid here, and both consumers repeat it over every bucket. */
function s6Base(): Obj {
    return {
        rts: 1,
        snapId: S6_SNAP,
        folderId: S6_FOLDER,
        parent: S6_PARENT,
        lineage: [S6_PARENT],
        supersedes: [],
        device: { label: 'Desk', platform: 'windows', tag: 'abcd1234' },
        writer: 'risutanium-1',
        createdAt: 1_700_000_000_000,
        committedAt: 1_700_000_000_500,
        state: S6_OID,
        manifest: { oid: S6_OID, req: ['chat-alt'] },
        max: { frameFmt: FRAME_FMT, codec: FRAME_CODEC, unitTypes: [UNIT_TYPE.manifest], sideV: { 'side.iris': SIDE_VERSION } },
        assets: [S6_OID],
        inlays: [S6_OID],
        side: { 'side.iris': S6_OID },
        omitted: { counts: [{ kind: 'asset', reason: 'changed', count: 1 }], list: null },
        counts: { objects: 4, bytes: 1234 },
    }
}

/** A feature name no build has. */
const LATER_REQ = 'a-later-feature'

/** The `max` members and the feature names (`req`) this build reads, and one patch over each that only a later build would write. */
function s6MaxSection(): Obj {
    return {
        frameFmt: FRAME_FMT,
        codec: FRAME_CODEC,
        unitTypes: [...UNIT_TYPE_IDS].sort((a, b) => a - b),
        sideVersion: SIDE_VERSION,
        req: [...KNOWN_REQ].sort(),
        higher: [
            { name: 'frame format', patch: { 'max.frameFmt': FRAME_FMT + 1 } },
            { name: 'codec', patch: { 'max.codec': FRAME_CODEC + 1 } },
            { name: 'unit type', patch: { 'max.unitTypes': [UNIT_TYPE.manifest, 99] } },
            { name: 'side version', patch: { 'max.sideV': { 'side.iris': SIDE_VERSION + 1 } } },
            { name: 'feature name', patch: { 'manifest.req': ['chat-alt', LATER_REQ] } },
        ],
    }
}

function s6RootBodies(): Obj {
    const id = (letter: string): string => letter.repeat(26)
    const many = (count: number): Json[] => Array.from({ length: count }, () => id('d'))
    const patched = (name: string, expected: string, patch: Obj = {}, drop: string[] = []): Obj => ({ name, expect: expected, patch, drop })
    const raw = (name: string, text: string): Obj => ({ name, expect: 'damaged', raw: text })
    const damaged = (name: string, patch: Obj, drop: string[] = []): Obj => patched(name, 'damaged', patch, drop)
    const cases: Obj[] = [
        patched('the base', 'ok'),
        raw('not JSON', 'nonsense'),
        raw('an array', '[1]'),
        raw('no members', '{}'),
        patched('a later root version', 'newer', { rts: 2 }),
        damaged('version 0', { rts: 0 }),
        damaged('no version', {}, ['rts']),
        damaged('another snapshot', { snapId: id('e') }),
        damaged('another folder', { folderId: id('e') }),
        damaged('a lineage id', { lineage: [S6_PARENT, 'x'] }),
        damaged('a lineage over its cap', { lineage: [S6_PARENT, ...many(LINEAGE_CAP)] }),
        damaged('supersedes over its cap', { supersedes: many(SUPERSEDES_CAP + 1) }),
        patched('supersedes at its cap', 'ok', { supersedes: many(SUPERSEDES_CAP) }),
        damaged('no parent but a lineage', { parent: null }),
        damaged('another parent', { parent: id('e') }),
        damaged('no parent member', {}, ['parent']),
        patched('a first root', 'ok', { parent: null, lineage: [] }),
        damaged('no device label', {}, ['device.label']),
        damaged('a device tag that is a number', { 'device.tag': 1 }),
        damaged('a writer that is a number', { writer: 1 }),
        damaged('a negative time', { createdAt: -1 }),
        damaged('a broken time', { createdAt: 1.5 }),
        damaged('a text time', { committedAt: '1' }),
        damaged('a state that is no oid', { state: 'x' }),
        damaged('a manifest oid that is no oid', { 'manifest.oid': 'm-1' }),
        damaged('a manifest token that is a number', { 'manifest.req': [1] }),
        damaged('no max', {}, ['max']),
        damaged('a text frame format', { 'max.frameFmt': '1' }),
        damaged('a negative unit type', { 'max.unitTypes': [-1] }),
        damaged('no side versions', { 'max.sideV': null }),
        damaged('a short asset bucket list', { assets: [S6_OID] }),
        damaged('a short inlay bucket list', { inlays: [S6_OID] }),
        damaged('a side oid', { side: { 'side.iris': 'x' } }),
        damaged('no omitted list', {}, ['omitted.list']),
        damaged('an omitted list that is a number', { 'omitted.list': 5 }),
        damaged('an omitted kind', { 'omitted.counts': [{ kind: 'x', reason: 'changed', count: 1 }] }),
        damaged('an omitted reason', { 'omitted.counts': [{ kind: 'asset', reason: 'x', count: 1 }] }),
        damaged('a negative omitted count', { 'omitted.counts': [{ kind: 'asset', reason: 'changed', count: -1 }] }),
        damaged('no object count', {}, ['counts.objects']),
        patched('a higher delete-rules number', 'ok', { 'max.deleteRules': 2 }),
        patched('a malformed delete-rules number', 'ok', { 'max.deleteRules': 'x' }),
        patched('a higher frame format', 'newer', { 'max.frameFmt': FRAME_FMT + 1 }),
        patched('a higher codec', 'newer', { 'max.codec': FRAME_CODEC + 1 }),
        patched('a unit type this build does not know', 'newer', { 'max.unitTypes': [UNIT_TYPE.manifest, 99] }),
        patched('a higher side version', 'newer', { 'max.sideV': { 'side.iris': SIDE_VERSION + 1 } }),
        patched('a higher frame format and another shape', 'newer', { 'max.frameFmt': FRAME_FMT + 1, lineage: 'x' }),
        patched('a higher codec and an unknown omitted reason', 'newer', {
            'max.codec': FRAME_CODEC + 1, 'omitted.counts': [{ kind: 'asset', reason: 'x', count: 1 }],
        }),
        patched('a higher side version and no max list', 'newer', { 'max.sideV': { 'side.iris': SIDE_VERSION + 1 } }, ['max.unitTypes']),
        patched('every feature name this build knows', 'ok', { 'manifest.req': [...KNOWN_REQ].sort() }),
        patched('no feature name', 'ok', { 'manifest.req': [] }),
        patched('a feature name this build does not know', 'newer', { 'manifest.req': [LATER_REQ] }),
        patched('an unknown feature name after a known one', 'newer', { 'manifest.req': ['chat-alt', LATER_REQ] }),
        patched('a known feature name in other letters', 'newer', { 'manifest.req': ['Chat-Alt'] }),
        patched('an unknown feature name and another shape', 'newer', { 'manifest.req': [LATER_REQ], lineage: 'x' }),
        patched('an unknown feature name and a manifest oid that is no oid', 'newer', { 'manifest.req': [LATER_REQ], 'manifest.oid': 'm-1' }),
        damaged('an unknown feature name in version 0', { rts: 0, 'manifest.req': [LATER_REQ] }),
        damaged('an unknown feature name beside a number', { 'manifest.req': [LATER_REQ, 1] }),
        damaged('an unknown feature name that is no list', { 'manifest.req': LATER_REQ }),
        damaged('no feature list', {}, ['manifest.req']),
        damaged('a manifest that is a list', { manifest: [LATER_REQ] }),
    ]
    return { snapId: S6_SNAP, folderId: S6_FOLDER, base: s6Base(), cases }
}

/** The plaintext of one `rootBodies` case, built as the Rust consumer builds it. */
/** A bucket list of a root as its commonest oid and the positions that differ. */
function filledList(list: readonly string[]): Obj {
    const counts = new Map<string, number>()
    for (const oid of list) {
        counts.set(oid, (counts.get(oid) ?? 0) + 1)
    }
    const fill = [...counts].sort((a, b) => b[1] - a[1])[0][0]
    return { fill, len: list.length, set: Object.fromEntries(list.flatMap((oid, at) => oid === fill ? [] : [[String(at), oid]])) }
}

/** The unit bodies and buckets of a tree the page's walk reaches, by oid text. */
function treeObjects(tree: Tree, closure: ReadonlySet<string>): [string, { kind: number, plain: Uint8Array }][] {
    return [...tree.objects].filter(([oid, object]) => (object.kind === 2 || object.kind === KIND_BUCKET) && closure.has(oid))
        .sort(([a], [b]) => a < b ? -1 : 1)
}

const vectorObject = ([oid, object]: [string, { kind: number, plain: Uint8Array }]): Json => [object.kind, oid, Buffer.from(object.plain).toString('base64')]

/**
 * `ts.s6.tree`: a tree per module layout from the real writers, under user text that imitates the walk's spellings.
 * `objects` are the unit bodies and buckets the page's own walk reaches in any of the trees, and `closure` of a tree every
 * oid it reaches there, separated by spaces. `workspaceExtra` is the root of the second tree with an unknown workspace field
 * that spells a Ref tuple; it reaches the same leaves.
 */
async function s6TreeSection(kId: Uint8Array, folderId: string): Promise<Obj> {
    const names = { kId, folderId, snapId: 'tssnapshot0000000000000000' }
    const tag = id32ToText(new Uint8Array(32).fill(0x5a))
    const hostile = `\ud800\ud83d\n\udc00 ${tag} ["${tag}",1,2]`
    const objects = new Map<string, Json>()
    const build = async (moduleLayout: 1 | 2, extra: TreeExtra): Promise<{ entry: Obj, leaves: string[] }> => {
        const tree = await buildTree(names, moduleLayout, hostile, { tag, ...extra })
        const closure = await pageClosure(tree, names)
        const held = treeObjects(tree, closure)
        for (const item of held) {
            objects.set(item[0], vectorObject(item))
        }
        const root: Obj = {
            ...(tree.root as unknown as Obj),
            assets: filledList(tree.root.assets),
            inlays: filledList(tree.root.inlays),
        }
        const heldOids = new Set(held.map(([oid]) => oid))
        return {
            entry: { layout: moduleLayout, root, closure: [...closure].sort().join(' ') },
            leaves: [...closure].filter(oid => !heldOids.has(oid)).sort(),
        }
    }
    const one = await build(1, {})
    const two = await build(2, {})
    const extra = await build(2, { wsFields: { pluginData: [tag, 1, 2] } })
    expect(extra.leaves).toEqual(two.leaves)
    return {
        snapId: names.snapId,
        named: tag,
        objects: [...objects].sort(([a], [b]) => a < b ? -1 : 1).map(([, object]) => object),
        trees: [one.entry, two.entry],
        workspaceExtra: extra.entry.root,
    }
}

function s6Plain(base: Obj, one: Obj): string {
    if (one.raw !== undefined) {
        return str(one.raw)
    }
    const body = structuredClone(base)
    body.assets = Array.from({ length: ASSET_BUCKET_COUNT }, () => asArr(base.assets)[0])
    body.inlays = Array.from({ length: INLAY_BUCKET_COUNT }, () => asArr(base.inlays)[0])
    const parentOf = (path: string): { holder: Obj, key: string } => {
        const parts = path.split('.')
        const key = parts.pop() as string
        const holder = parts.length === 0 ? body : asObj(body[parts[0]])
        return { holder, key }
    }
    for (const [path, value] of Object.entries(asObj(one.patch))) {
        const { holder, key } = parentOf(path)
        holder[key] = structuredClone(value)
    }
    for (const path of asArr(one.drop)) {
        const { holder, key } = parentOf(str(path))
        delete holder[key]
    }
    return JSON.stringify(body)
}

async function buildTsSection(): Promise<Obj> {
    const fk = Uint8Array.from({ length: 32 }, (_, i) => 0x40 + i)
    const folderId = 'tsvectorfolder0000000000ab'
    const keys = deriveSyncKeys(fk, folderId)
    const samples: ReadonlyArray<readonly [number, Uint8Array]> = [
        [1, new Uint8Array(0)],
        [2, pattern(1, 3)],
        [3, pattern(100, 5)],
        [8, pattern(1000, 9)],
    ]
    const snapId = 'tssnapshot0000000000000000'
    const packId = 'tspack0000000000000000ab12'
    const section: Obj = {
        folderId,
        fk: hex(fk),
        keys: { id: hex(keys.id), enc: hex(keys.enc), commit: hex(keys.commit) },
        oids: samples.map(([kind, plain]) => {
            const oid = oidOf(keys.id, kind, plain)
            return { kind, plain: hex(plain), oid: hex(oid), oidText: id32ToText(oid) }
        }),
        rootId: { snapId, id32: hex(rootId32(keys.id, snapId)) },
        indexId: { packId, id32: hex(indexId32(keys.id, packId)) },
        slots: await buildSlotsSection(),
        s3: buildS3Section(keys.id),
        s4a: buildS4aSection(),
        s5: buildS5Section(),
        s6: { max: s6MaxSection(), rootBodies: s6RootBodies(), tree: await s6TreeSection(keys.id, folderId) },
    }
    wipeSyncKeys(keys)
    return section
}

describe('S2-VEC producer (ts section)', () => {
    test('the ts section regenerates equal to the committed one', async () => {
        const built = sorted(await buildTsSection())
        if (process.env.SYNC_VECTORS_WRITE === '1') {
            let whole: Obj = {}
            try {
                whole = readVectors()
            } catch {
                whole = {}
            }
            whole.ts = built
            writeFileSync(VECTORS, `${JSON.stringify(sorted(whole), null, 2)}\n`)
        }
        expect(readVectors().ts).toEqual(built)
    })

    test('the committed slot cases classify as recorded, and the prune runs follow the shared rule', () => {
        const slots = asObj(asObj(readVectors().ts).slots)
        for (const raw of asArr(slots.cases)) {
            const c = asObj(raw)
            const bytes = fromHex(str(c.bytes))
            expect(classifySlot(str(c.asName), bytes, bytes.length, str(slots.folderId)).class, str(c.name)).toBe(str(c.class))
        }
        for (const raw of asArr(slots.sets)) {
            const set = asObj(raw)
            const list = asArr(set.slots).map(asObj).map(s => [str(s.slotId), fromHex(str(s.bytes))] as const)
            for (const run of asArr(set.runs).map(asObj)) {
                expect(pruneExpectation(list, str(run.keep)), str(set.name)).toEqual(run)
            }
        }
    })
})

describe('S3-VEC producer (ts.s3 section)', () => {
    const s3 = (): Obj => asObj(asObj(readVectors().ts).s3)

    test('the sentinel is 32 zero bytes and the committed state digest ignores the order the sides were given in', () => {
        const section = s3()
        expect(str(section.sentinel)).toBe('00'.repeat(32))
        const state = asObj(section.state)
        const keys = deriveSyncKeys(fromHex(str(asObj(readVectors().ts).fk)), str(asObj(readVectors().ts).folderId))
        const assets = asArr(asObj(section.buckets).assetOids).map(oid => fromHex(str(oid)))
        const inlays = asArr(asObj(section.buckets).inlayOids).map(oid => fromHex(str(oid)))
        const sides = asArr(state.sides).map(asObj).map(side => [str(side.id), fromHex(str(side.oid))] as const)
        const digest = (order: ReadonlyArray<readonly [string, Uint8Array]>): string => hex(stateDigest(keys.id, {
            manifestOid: fromHex(str(state.manifestOid)), assetBuckets: assets, inlayBuckets: inlays, sides: new Map(order),
        }))
        expect(digest(sides)).toBe(str(state.digest))
        expect(digest([...sides].reverse())).toBe(str(state.digest))
        expect(sides.some(([, oid]) => hex(oid) === str(section.sentinel))).toBe(true)
        wipeSyncKeys(keys)
    })
})

describe('S2-VEC consumer (rust section)', () => {
    const rust = asObj(readVectors().rust)
    const fk = fromHex(str(rust.fk))
    const folderId = str(rust.folderId)
    const keys = deriveSyncKeys(fk, folderId)

    test('TS derives the keys and ids Rust recorded', () => {
        const recorded = asObj(rust.keys)
        expect(hex(keys.id)).toBe(str(recorded.id))
        expect(hex(keys.enc)).toBe(str(recorded.enc))
        expect(hex(keys.commit)).toBe(str(recorded.commit))
        const root = asObj(rust.rootId)
        expect(hex(rootId32(keys.id, str(root.snapId)))).toBe(str(root.id32))
        const index = asObj(rust.indexId)
        expect(hex(indexId32(keys.id, str(index.packId)))).toBe(str(index.id32))
    })

    test('TS opens every Rust envelope, in-pack and self-describing', async () => {
        const envelopes = asArr(rust.envelopes)
        expect(envelopes.length).toBeGreaterThanOrEqual(8)
        for (const raw of envelopes) {
            const e = asObj(raw)
            const bytes = fromHex(str(e.bytes))
            const opened = e.form === 'root'
                ? await openSelf(keys, KIND_ROOT, rootId32(keys.id, str(e.snapId)), bytes)
                : await openInPack(keys, entryOf(e.entry), bytes)
            expect(opened.kind, str(e.name)).toBe('ok')
            if (opened.kind === 'ok') {
                expect(hex(opened.value), str(e.name)).toBe(str(e.plain))
            }
        }
    })

    test('TS opens the Rust pack and its index, object by object', async () => {
        const pack = asObj(rust.pack)
        const packId = str(pack.packId)
        const rtp = fromHex(str(pack.rtp))
        const index = await openIndex(keys, packId, fromHex(str(pack.rti)))
        expect(index.kind).toBe('ok')
        if (index.kind !== 'ok') {
            return
        }
        expect(index.value.packLen).toBe(rtp.length)
        expect(index.value.entries).toEqual(asArr(pack.entries).map(entryOf))
        const objects = asArr(pack.objects)
        expect(objects.length).toBe(index.value.entries.length)
        for (let i = 0; i < objects.length; i++) {
            const opened = await openPackObject(keys, index.value, rtp, i)
            expect(opened.kind).toBe('ok')
            if (opened.kind === 'ok') {
                expect(hex(opened.value)).toBe(str(asObj(objects[i]).plain))
            }
        }
    })

    test('the header and entry tables classify the same in both languages', () => {
        for (const raw of asArr(rust.headers)) {
            const c = asObj(raw)
            expect(classifyHeader(fromHex(str(c.bytes)), num(c.fileKind)), str(c.name)).toEqual({ class: str(c.class), row: str(c.row) })
        }
        for (const raw of asArr(rust.entryCases)) {
            const c = asObj(raw)
            expect(classifyEntry(entryOf(c.entry)), str(c.name)).toEqual({ class: str(c.class), row: str(c.row) })
        }
    })

    test('every header byte of a Rust root, and a renamed root, is refused', async () => {
        const root = asObj(asArr(rust.envelopes).map(asObj).find(e => e.name === 'root-192'))
        const bytes = fromHex(str(root.bytes))
        const id = rootId32(keys.id, str(root.snapId))
        for (let at = 0; at < 68; at++) {
            const cut = bytes.slice()
            cut[at] ^= 1
            expect((await openSelf(keys, KIND_ROOT, id, cut)).kind, `byte ${at}`).toBe('refused')
        }
        const renamed = await openSelf(keys, KIND_ROOT, rootId32(keys.id, 'tssnapshot0000000000000001'), bytes)
        expect(renamed).toEqual({ kind: 'refused', class: 'damaged', row: 'id' })
        const asIndex = await openSelf(keys, KIND_INDEX, id, bytes)
        expect(asIndex).toMatchObject({ kind: 'refused', row: 'kind-file' })
    })

    test('a flipped body byte, a swapped chunk and a cut tail of an in-pack envelope are refused', async () => {
        const e = asObj(asArr(rust.envelopes).map(asObj).find(x => x.name === 'in-pack-192'))
        const entry = entryOf(e.entry)
        const bytes = fromHex(str(e.bytes))
        const flipped = bytes.slice()
        flipped[20] ^= 1
        expect(await openInPack(keys, entry, flipped)).toMatchObject({ kind: 'refused', row: 'auth' })
        const swapped = bytes.slice()
        swapped.set(bytes.subarray(16 + 80, 16 + 160), 16)
        swapped.set(bytes.subarray(16, 16 + 80), 16 + 80)
        expect(await openInPack(keys, entry, swapped)).toMatchObject({ kind: 'refused', row: 'auth' })
        expect((await openInPack(keys, entry, bytes.slice(0, bytes.length - 1))).kind).toBe('refused')
        expect(await openInPack(keys, { ...entry, chunkSize: 128 }, bytes)).toMatchObject({ kind: 'refused' })
        expect(await openInPack(keys, { ...entry, kind: entry.kind === 1 ? 2 : 1 }, bytes)).toMatchObject({ kind: 'refused', row: 'auth' })
    })
})

describe('ids and nonces', () => {
    test('the chunk nonce is big-endian with the last flag', () => {
        expect(Array.from(chunkNonce(1, true))).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1])
        expect(Array.from(chunkNonce(0x0102, false))).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 0])
    })

    test('oid text is canonical only', () => {
        const id = Uint8Array.from({ length: 32 }, (_, i) => (i * 37 + 5) & 0xff)
        const text = id32ToText(id)
        expect(text).toHaveLength(52)
        expect(Array.from(id32FromText(text) ?? [])).toEqual(Array.from(id))
        const last = text[51]
        const value = parseInt(last, 32) | 1
        const loose = text.slice(0, 51) + value.toString(32)
        expect(loose).not.toBe(text)
        expect(id32FromText(loose)).toBeNull()
        expect(id32FromText(text.toUpperCase())).toBeNull()
        expect(id32FromText(text.slice(0, 51))).toBeNull()
        expect(id32FromText(`${text}0`)).toBeNull()
    })

    test('the three id domains differ for one input', () => {
        const kId = new Uint8Array(32).fill(7)
        const id = 'tssnapshot0000000000000000'
        expect(hex(rootId32(kId, id))).not.toBe(hex(indexId32(kId, id)))
    })
})

describe('S4a-VEC producer (ts.s4a section)', () => {
    const section = (): Obj => asObj(asObj(readVectors().ts).s4a)

    test('every body decodes back to what it encodes, with the limits the file records', () => {
        const bodies = asObj(section().bodies)
        for (const raw of asArr(bodies.locate)) {
            expect(fromHex(str(raw)).length % 32).toBe(0)
        }
        const stage = fromHex(str(asArr(bodies.stageObjects)[0]))
        expect(new TextDecoder().decode(stage.subarray(0, 26))).toBe(S4A_SNAP)
        expect((stage.length - 26) % 32).toBe(0)
        const read = fromHex(str(asArr(bodies.stageRead)[1]))
        expect(Array.from(read.subarray(58))).toEqual([4, 3, 2, 1])
        const begin = JSON.parse(str(bodies.pullBeginText)) as PullBeginBody
        expect(begin.pre.baseSeq).toBe(4)
        const probe = asObj(asArr(bodies.probe)[0])
        expect(probe.body).toBe(hex(encodeProbeKeys(asArr(probe.keys).map(str))))
        expect(asObj(section().limits)).toEqual({ pullOidBatch: PULL_OID_BATCH, keyCap: KEY_CAP, probeBodyCap: PROBE_BODY_CAP })
        const rustLimits = asObj(rustS4a().limits)
        expect(KEY_CAP).toBeLessThanOrEqual(num(rustLimits.assetRefCap))
        expect(num(rustLimits.refCap)).toBeLessThan(num(rustLimits.assetRefCap))
    })

    test('the probe answer bytes Rust committed decode to the four answers the wrapper names (guard; MA21)', () => {
        const answers = asObj(asObj(rustS4a().limits).probeAnswers)
        expect(Object.keys(answers).sort()).toEqual(['absent', 'cannot-hold', 'file', 'folder'])
        for (const [name, byte] of Object.entries(answers)) {
            expect(decodeProbe(Uint8Array.of(num(byte)), 1)).toEqual([name])
        }
        expect(() => decodeProbe(Uint8Array.of(Object.keys(answers).length), 1)).toThrow()
    })

    test('the key cases carry the parity table and S4a\'s own keys for both platforms, and the cap bounds the answer at exactly 4,096 bytes (guard; MA82)', () => {
        const cases = asObj(section().keyCases)
        const answer = (key: string, platform: 'p' | 'w'): boolean => str(cases[key]).includes(platform)
        expect(new TextEncoder().encode(longKey(233))).toHaveLength(KEY_CAP)
        expect(new TextEncoder().encode(longKey(234))).toHaveLength(KEY_CAP + 1)
        for (const platform of ['p', 'w'] as const) {
            expect(answer(longKey(233), platform)).toBe(true)
            expect(answer(longKey(234), platform)).toBe(false)
            expect(answer('docs/x.png', platform)).toBe(false)
            expect(answer('assets/a.png', platform)).toBe(true)
        }
        expect(Object.keys(cases).sort()).toEqual([...s4aKeys()].sort())
        expect(Object.keys(cases).length).toBeGreaterThanOrEqual(50)
    })
})

// ---------------------------------------------------------------- S4a-VEC, the consumer of the rust.s4a section

const rustS4a = (): Obj => asObj(asObj(readVectors().rust).s4a)
const decisionCases = (): Obj[] => asArr(asObj(rustS4a().decisions).cases).map(asObj)
const recordHexes = (section: Obj = rustS4a()): string[] => asArr(asObj(section.decisions).records).map(str)
const plain = (value: Json | undefined): Json => value === undefined ? null : value

/** The case's record as the fake holds it: the summary Rust gave, which carries no `startedAt` and no `table`. */
function recordOfSummary(summary: Obj): FakeRecord {
    const pending = summary.pending === null ? null : asObj(summary.pending)
    const loaded: FakePending | null = pending === null ? null : {
        kind: str(pending.kind) === 'pull' ? 'pull' : 'push',
        snapId: str(pending.snapId),
        packs: asArr(pending.packs).map(str),
        choice: plain(pending.choice) as FakePending['choice'],
        tableGen: pending.tableGen === undefined ? null : num(pending.tableGen),
        tableCheck: pending.tableCheck === undefined ? null : str(pending.tableCheck),
        baseState: pending.baseState === undefined ? null : str(pending.baseState),
        ...(pending.mark === undefined ? {} : { mark: str(pending.mark) }),
        ...(str(pending.kind) === 'pull' ? {
            ...(pending.supersedes === undefined ? {} : { supersedes: asArr(pending.supersedes).map(str) }),
            target: asObj(pending.target) as unknown as PullBeginBody['target'],
            pre: asObj(pending.pre) as unknown as PullBeginBody['pre'],
            replacing: asArr(pending.replacing).map(item => asObj(item) as unknown as FakeReplacing),
            committing: pending.committing === true,
            landed: pending.landed === true,
            sideStarted: typeof pending.sideStarted === 'string' ? pending.sideStarted : null,
            ...(pending.lineage === undefined ? {} : { lineage: asArr(pending.lineage).map(str) }),
            ...(pending.omittedList === undefined ? {} : { omittedList: str(pending.omittedList) }),
        } : {}),
    }
    return {
        base: summary.base === null ? null : structuredClone(asObj(summary.base)) as unknown as FakeRecord['base'],
        pending: loaded,
        verifyFailed: asArr(summary.verifyFailed).map(str),
        ...(summary.flushOwed === undefined ? {} : { flushOwed: summary.flushOwed === true }),
        ...(summary.heldSides === undefined ? {} : { heldSides: structuredClone(summary.heldSides) as unknown as Record<string, HeldSide> }),
        ...(summary.mark === undefined ? {} : { mark: str(summary.mark) }),
    }
}

/**
 * A record of the decisions table as the case shows it: its status and, for a parsed record, the summary `base_read` carried
 * without `startedAt` and `table` (the two members the fake does not model). `bytes` are the `base_read` reply itself.
 */
function recordAt(index: number, section: Obj = rustS4a()): ReturnType<typeof recordOfHex> {
    return recordOfHex(recordHexes(section)[index])
}

function recordOfHex(text: string): { readonly status: string, readonly summary: Obj | null, readonly bytes: Uint8Array } {
    const bytes = fromHex(text)
    if (bytes[0] !== 0) {
        return { status: bytes[0] === 1 ? 'missing' : 'damaged', summary: null, bytes }
    }
    const length = new DataView(bytes.buffer, bytes.byteOffset + 1, 4).getUint32(0, true)
    const summary = JSON.parse(new TextDecoder().decode(bytes.subarray(5, 5 + length))) as Obj
    delete summary.table
    if (summary.pending !== null) {
        delete asObj(summary.pending).startedAt
    }
    return { status: 'ok', summary, bytes }
}

/** What a case says of its state: the record, the roots as `snapId:state:plain`, the view's newer flag and the stage directories. */
function stateOf(item: Obj, section: Obj = rustS4a()): { readonly record: ReturnType<typeof recordAt>, readonly roots: string[], readonly newer: boolean, readonly stageDirs: string[] } {
    const state = asObj(item.state)
    return {
        record: recordAt(num(state.record), section),
        roots: asArr(state.roots).map(str),
        newer: state.newer === true,
        stageDirs: asArr(state.stageDirs ?? []).map(str),
    }
}

/** A command's entry of a case: a bare answer, or an object carrying what differs from the state (`record`, `stageDirs`) and the command's own members. */
function wantOf(item: Obj, name: string, section: Obj = rustS4a()): { readonly answer: string, readonly record: Json, readonly stageDirs: string[], readonly extra: Obj } | undefined {
    const entry = item[name]
    if (entry === undefined) {
        return undefined
    }
    const delta = typeof entry === 'string' ? { answer: entry } : asObj(entry)
    const state = asObj(item.state)
    const shown = recordAt(num(delta.record ?? state.record), section)
    return {
        answer: str(delta.answer),
        record: { status: shown.status, summary: shown.summary },
        stageDirs: asArr(delta.stageDirs ?? state.stageDirs ?? []).map(str),
        extra: delta,
    }
}

/** A fake loaded with a decision case: its record, the roots of its view and the stage directories on disk. */
function loadDecision(item: Obj, section: Obj = rustS4a()): FakeSyncNative {
    const state = stateOf(item, section)
    const record = state.record
    const fake = new FakeSyncNative(record.summary !== null ? str(record.summary.folderId) : 'f'.repeat(26))
    for (const root of state.roots) {
        const [snapId, rootState, plain] = root.split(':')
        fake.plantRoot(snapId, plain === '-' ? null : fromHex(str(expandStored(plain))), rootState as 'ok' | 'damaged' | 'newer')
    }
    // Rust's `newer` is its envelope-level judgement (a root sealed by a later root version still opens); the fake names that a newer index.
    fake.newerIndex = state.newer
    if (record.status === 'damaged') {
        fake.recordDamaged = true
    } else if (record.summary !== null) {
        fake.record = recordOfSummary(record.summary)
    }
    for (const dir of state.stageDirs) {
        fake.stageDirs.set(dir, new Map())
    }
    return fake
}

/** A session with its run view taken, as every Rust state a case runs over has one. */
async function opened(fake: FakeSyncNative): Promise<number> {
    const { token } = await fake.sessionOpen(new Uint8Array(32), new Uint8Array(32), fake.folderId)
    await fake.view(token)
    return token
}

/** `ok`, or the code a command failed with. */
async function answerOf(run: () => Promise<unknown>): Promise<string> {
    try {
        await run()
        return 'ok'
    } catch (error) {
        if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
            return error.code
        }
        throw error
    }
}

/** The record the way Rust's case shows it: status and summary without `startedAt` and `table`. */
async function recordAfter(fake: FakeSyncNative, token: number): Promise<Json> {
    const reply = await fake.baseRead(token)
    if (reply.status !== 'ok') {
        return { status: reply.status, summary: null }
    }
    const summary = structuredClone(reply.summary) as Obj
    delete summary.table
    if (summary.pending !== null) {
        delete asObj(summary.pending).startedAt
    }
    return { status: 'ok', summary }
}

const stageDirsOf = (fake: FakeSyncNative): string[] => [...fake.stageDirs.keys()].sort()
const PULL_BODY: PullBeginBody = {
    snapId: 't'.repeat(26),
    target: { state: 'st-t', manifestOid: 'm-t' },
    pre: { state: 'st-a', manifestOid: 'm-a', baseSeq: 4, sides: {}, omitted: [] },
}
const REPLACING_BODIES: PullReplacing[] = [
    { ref: 'assets/a.png', kind: 'asset', preOid: 'pre-1', targetOid: 'tgt-1' },
    { ref: 'assets/a.png', kind: 'asset', preOid: 'pre-1', targetOid: 'tgt-1' },
    { ref: 'assets/a.png', kind: 'asset', preOid: 'pre-2', targetOid: 'tgt-1' },
]

describe('S4a-VEC consumer: the decision states DS1-DS13 (guard; MA83a-e, MA21)', () => {
    test('Rust gave every state the plan names, and the fake loaded with one answers the commands it models as Rust did', () => {
        const cases = decisionCases()
        expect(cases.map(item => item.name)).toEqual(Array.from({ length: 13 }, (_, i) => `DS${i + 1}`))
    })

    /** The page's reader over a record's `base_read` bytes: what Rust's summary says, member by member. */
    function expectReaderMatches(record: ReturnType<typeof recordAt>): void {
        const read = baseReadOf(decodeBaseRead(record.bytes))
        expect(read.kind).toBe(record.status)
        if (read.kind === 'ok' && record.summary !== null) {
            const summary = record.summary
            // Rust omits an empty `supersedes`; the reader shows the empty list.
            expect(read.record.base).toEqual(summary.base === null ? null : { supersedes: [], ...asObj(summary.base) })
            expect(read.record.verifyFailed).toEqual(summary.verifyFailed)
            expect(read.record.flushOwed, 'flushOwed').toBe(summary.flushOwed === true)
            const pending = summary.pending === null ? null : asObj(summary.pending)
            if (pending === null) {
                expect(read.record.pending).toBeNull()
            } else {
                expect(read.record.pending).toMatchObject({
                    kind: pending.kind, snapId: pending.snapId, packs: pending.packs,
                    choice: pending.choice ?? null,
                    target: pending.target ?? null, pre: pending.pre ?? null,
                    replacing: asArr(pending.replacing ?? []).map(item => ({ failed: 0, ...asObj(item) })),
                    committing: pending.committing ?? false, landed: pending.landed ?? false,
                    sideStarted: typeof pending.sideStarted === 'string' ? pending.sideStarted : null,
                    lineage: pending.lineage ?? null, omittedList: pending.omittedList ?? null, baseState: pending.baseState ?? null,
                })
            }
        }
    }

    test('every record of the table, the states\' and the ones commands leave, decodes through the page\'s reader to the summary Rust holds', () => {
        const count = recordHexes().length
        expect(count).toBeGreaterThanOrEqual(13)
        for (let index = 0; index < count; index++) {
            expectReaderMatches(recordAt(index))
        }
    })

    test('every record of the table is referenced by a case, as a state or as what a command leaves, and every reference resolves', () => {
        const count = recordHexes().length
        const referenced = new Set<number>()
        for (const item of decisionCases()) {
            for (const value of Object.values(item)) {
                if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
                    const delta = asObj(value)
                    if (delta.record !== undefined) {
                        referenced.add(num(delta.record))
                    }
                }
            }
        }
        expect([...referenced].every(index => Number.isInteger(index) && index >= 0 && index < count), 'every id resolves').toBe(true)
        expect([...referenced].sort((x, y) => x - y), 'no record is left unreferenced').toEqual(Array.from({ length: count }, (_, i) => i))
    })

    test.each(Array.from({ length: 13 }, (_, i) => [i + 1, i] as const))('DS%i: the fake loaded with the state shows Rust\'s record, stage directories and view', async (_n, index) => {
        const item = decisionCases()[index]
        const state = stateOf(item)
        const fake = loadDecision(item)
        const token = await opened(fake)
        expect((await fake.view(token)).newer, 'the fake view is newer when Rust\'s was').toBe(state.newer)
        expect(stageDirsOf(fake)).toEqual(state.stageDirs)
        expect(await recordAfter(fake, token)).toEqual({ status: state.record.status, summary: state.record.summary })
    })

    test.each(Array.from({ length: 13 }, (_, i) => [i + 1, i] as const))('DS%i: pullBeginRefusal over the case classifies as Rust\'s pull_begin did', (_n, index) => {
        const item = decisionCases()[index]
        const want = wantOf(item, 'pullBegin')
        if (want === undefined) {
            return
        }
        const state = stateOf(item)
        const read: BaseRead = baseReadOf(decodeBaseRead(state.record.bytes))
        const refusal = pullBeginRefusal(read, { newer: state.newer, rootIds: new Set(state.roots.map(root => root.split(':')[0])) })
        expect(refusal ?? 'ok').toBe(want.answer)
    })

    test.each(Array.from({ length: 13 }, (_, i) => [i + 1, i] as const))('DS%i: the fake loaded with the case answers every command over it as Rust did, with the same record and stage dirs', async (_n, index) => {
        const item = decisionCases()[index]
        const pullBegin = wantOf(item, 'pullBegin')
        if (pullBegin !== undefined) {
            const fake = loadDecision(item)
            const token = await opened(fake)
            let reply: { packs: number } | null = null
            const got = await answerOf(async () => {
                reply = await fake.pullBegin(token, PULL_BODY)
            })
            expect(got, 'pullBegin').toBe(pullBegin.answer)
            if (pullBegin.answer === 'ok') {
                expect((reply as { packs: number } | null)?.packs).toBe(pullBegin.extra.packs ?? 0)
            }
            expect(await recordAfter(fake, token), 'pullBegin record').toEqual(pullBegin.record)
            expect(stageDirsOf(fake), 'pullBegin stage dirs').toEqual(pullBegin.stageDirs)
        }
        for (const [name, choice] of [['pushBeginWithout', undefined], ['pushBeginWith', { kind: 'keep' }]] as const) {
            const want = wantOf(item, name)
            if (want === undefined) {
                continue
            }
            const fake = loadDecision(item)
            const token = await opened(fake)
            expect(await answerOf(() => fake.pushBegin(token, 'c'.repeat(26), choice)), name).toBe(want.answer)
            expect(await recordAfter(fake, token), `${name} record`).toEqual(want.record)
            expect(stageDirsOf(fake), `${name} stage dirs`).toEqual(want.stageDirs)
        }
        {
            const fake = loadDecision(item)
            const token = await opened(fake)
            const want = wantOf(item, 'recover')!
            let reply: Awaited<ReturnType<FakeSyncNative['recover']>> | null = null
            expect(await answerOf(async () => {
                reply = await fake.recover(token)
            }), 'recover').toBe(want.answer)
            if (want.answer === 'ok') {
                const got = reply as unknown as { action: string, snapId: string | null, packs: number, stagesRemoved: number }
                expect({ action: got.action, snapId: got.snapId, packs: got.packs, stagesRemoved: got.stagesRemoved }, 'recover reply').toEqual({
                    action: want.extra.action ?? 'none', snapId: want.extra.snapId ?? null, packs: want.extra.packs ?? 0, stagesRemoved: want.extra.stagesRemoved ?? 0,
                })
            }
            expect(await recordAfter(fake, token), 'recover record').toEqual(want.record)
            expect(stageDirsOf(fake), 'recover stage dirs').toEqual(want.stageDirs)
        }
        {
            const fake = loadDecision(item)
            const token = await opened(fake)
            const want = wantOf(item, 'addReplacing')!
            const answers: string[] = []
            for (const entry of REPLACING_BODIES) {
                answers.push(await answerOf(() => fake.pullAddReplacing(token, entry)))
            }
            expect(answers.join(','), 'addReplacing').toBe(want.answer)
            expect(await recordAfter(fake, token), 'addReplacing record').toEqual(want.record)
            expect(stageDirsOf(fake), 'addReplacing stage dirs').toEqual(want.stageDirs)
        }
        {
            const fake = loadDecision(item)
            const token = await opened(fake)
            const want = wantOf(item, 'pullDrop')!
            expect(await answerOf(() => fake.pullDrop(token)), 'pullDrop').toBe(want.answer)
            expect(await recordAfter(fake, token), 'pullDrop record').toEqual(want.record)
            expect(stageDirsOf(fake), 'pullDrop stage dirs').toEqual(want.stageDirs)
        }
    })
})

describe('S4a-PACKS (TS half): a pull over a push pending whose root is absent or failed verification carries its packs on (guard; MA2, MA49)', () => {
    test.each([[6, 'DS7: the root is absent'], [8, 'DS9: the root failed verification']] as const)('%i (%s)', async (index, _why) => {
        const item = decisionCases()[index]
        const fake = loadDecision(item)
        const token = await opened(fake)
        const pending = asObj(asObj(stateOf(item).record.summary).pending)
        const packs = asArr(pending.packs).map(str)
        expect(packs.length).toBeGreaterThan(0)
        expect((await fake.pullBegin(token, PULL_BODY)).packs).toBe(packs.length)
        const read = baseReadOf(await fake.baseRead(token))
        expect(read.kind === 'ok' ? read.record.pending : null).toMatchObject({ kind: 'pull', packs })
    })
})

/** One family of recorded replies. An empty or missing family fails, so no loop over it passes over nothing. */
function replyFamily(replies: Obj, name: string): Obj[] {
    const cases = asArr(replies[name]).map(asObj)
    expect(cases.length, `rust.s4a.replies.${name} holds at least one case`).toBeGreaterThan(0)
    return cases
}

describe('S4a-VEC consumer: a reply family must hold a case (guard)', () => {
    test('an empty family and a missing family fail, a family with a case is returned', () => {
        expect(() => replyFamily({ probe: [] }, 'probe')).toThrow(/holds at least one case/)
        expect(() => replyFamily({}, 'probe')).toThrow()
        expect(replyFamily({ probe: [{ name: 'x' }] }, 'probe')).toEqual([{ name: 'x' }])
    })
})

describe('S4a-VEC consumer: the replies and the folder model (guard; MA21, MA86)', () => {
    const replies = (): Obj => asObj(rustS4a().replies)
    const family = (name: string): Obj[] => replyFamily(replies(), name)
    const oidsOfHex = (text: string, skip = 0): Uint8Array[] => {
        const bytes = fromHex(text)
        const out: Uint8Array[] = []
        for (let at = skip; at < bytes.length; at += 32) {
            out.push(bytes.slice(at, at + 32))
        }
        return out
    }

    test('locate: the request is what the page encodes and the reply decodes to the located states Rust listed', async () => {
        for (const item of family('locate')) {
            const requested = oidsOfHex(str(item.request))
            expect(hex(encodeOids(requested))).toBe(str(item.request))
            const got = decodeLocates(fromHex(str(item.reply)), requested)
            const want = asArr(item.expect).map(asObj)
            expect(got).toHaveLength(want.length)
            got.forEach((entry, i) => {
                const wanted = want[i]
                expect(entry.status).toBe(wanted.status === 'damaged' ? 'bad-only' : wanted.status)
                expect(hex(entry.oid)).toBe(str(wanted.oid))
                if (entry.status === 'ok') {
                    expect(entry).toMatchObject({ kind: wanted.kind, plainLen: wanted.plainLen, len: wanted.len })
                }
            })
            // The fake, at the writer's chunk size and holding each ok entry's plaintext length, answers Rust's `len`.
            const fake = new FakeSyncNative('f'.repeat(26))
            fake.stageChunk = num(item.chunkSize)
            const okOids: Uint8Array[] = []
            for (const wanted of want.filter(entry => entry.status === 'ok')) {
                fake.plantObject(fromHex(str(wanted.oid)), num(wanted.kind), new Uint8Array(num(wanted.plainLen)))
                okOids.push(fromHex(str(wanted.oid)))
            }
            expect(okOids.length).toBeGreaterThan(0)
            const located = await fake.locate(await opened(fake), okOids)
            expect(located.map(entry => (entry.status === 'ok' ? entry.len : -1))).toEqual(want.filter(entry => entry.status === 'ok').map(entry => num(entry.len)))
        }
    })

    test('leafHead: the head is the first bytes of an object, shorter for a short object', () => {
        for (const item of family('leafHead')) {
            const requested = oidsOfHex(str(item.request))
            expect(hex(encodeOids(requested))).toBe(str(item.request))
            const got = decodeHeads(fromHex(str(item.reply)), requested)
            expect(got.map(entry => entry.status)).toEqual(['ok', 'missing', 'ok'])
            const first = got[0]
            const third = got[2]
            expect(first.status === 'ok' ? hex(first.plain) : null).toBe(str(item.head0))
            expect(third.status === 'ok' ? hex(third.plain) : null).toBe(str(item.plain2))
        }
    })

    test('stageObjects and stageRead: the requests are the page\'s bytes, the replies decode to the statuses Rust gave', () => {
        for (const item of family('stageObjects')) {
            const request = fromHex(str(item.request))
            const requested = oidsOfHex(str(item.request), 26)
            expect(hex(encodeSnapOids(new TextDecoder().decode(request.subarray(0, 26)), requested))).toBe(str(item.request))
            const got = decodeStaged(fromHex(str(item.reply)), requested)
            const code = { staged: 0, missing: 1, damaged: 2 } as const
            expect(got.map(entry => ({ status: code[entry.status], oid: hex(entry.oid) }))).toEqual(asArr(item.statuses))
        }
        const reads = family('stageRead')
        expect(reads.map(item => item.name)).toEqual(['ok', 'past the last chunk', 'a flipped byte in chunk 1', 'a removed stage file'])
        for (const item of reads) {
            const request = fromHex(str(item.request))
            const chunk = new DataView(request.buffer, request.byteOffset + 58, 4).getUint32(0, true)
            expect(hex(encodeStageRead(new TextDecoder().decode(request.subarray(0, 26)), request.slice(26, 58), chunk))).toBe(str(item.request))
        }
        const decoded = reads.map(item => decodeStageRead(fromHex(str(item.reply)), 300))
        expect(decoded.map(entry => entry.status)).toEqual(['ok', 'damaged', 'damaged', 'missing'])
        const first = decoded[0]
        expect(first.status === 'ok' ? first.plain.length : 0).toBe(64)
    })

    test('stageLen: the request is the page\'s bytes with the length chunk, the replies decode to the length and the statuses Rust gave', async () => {
        const lengths = family('stageLen')
        // The fake answers what Rust answered: the staged object's length, and missing for an object that is not staged.
        const stagedOid = fromHex(str(lengths[0].request)).slice(26, 58)
        const fake = new FakeSyncNative('f'.repeat(26))
        const token = await opened(fake)
        const snapId = new TextDecoder().decode(fromHex(str(lengths[0].request)).subarray(0, 26))
        fake.plantObject(stagedOid, 3, new Uint8Array(300))
        expect(await fake.stageLen(token, snapId, stagedOid)).toEqual({ status: 'missing' })
        await fake.stageObjects(token, snapId, [stagedOid])
        expect(await fake.stageLen(token, snapId, stagedOid)).toEqual(decodeStageLen(fromHex(str(lengths[0].reply))))
        expect(await fake.stageLen(token, snapId, new Uint8Array(32).fill(7))).toEqual(decodeStageLen(fromHex(str(lengths[1].reply))))
        expect(lengths.map(item => item.name)).toEqual(['length of a staged object', 'length of a removed stage file'])
        for (const item of lengths) {
            const request = fromHex(str(item.request))
            expect(new DataView(request.buffer, request.byteOffset + 58, 4).getUint32(0, true)).toBe(STAGE_LEN_CHUNK)
            expect(hex(encodeStageRead(new TextDecoder().decode(request.subarray(0, 26)), request.slice(26, 58), STAGE_LEN_CHUNK))).toBe(str(item.request))
        }
        expect(lengths.map(item => decodeStageLen(fromHex(str(item.reply))))).toEqual([{ status: 'ok', plainLen: 300 }, { status: 'missing' }])
        const bodies = asArr(asObj(asObj(asObj(readVectors().ts).s4a).bodies).stageRead)
        expect(new DataView(fromHex(str(bodies[2])).buffer).getUint32(58, true)).toBe(STAGE_LEN_CHUNK)
    })

    test('decodeStageLen: damaged is its own status; an empty, short, long or unknown reply is internal', () => {
        expect(decodeStageLen(Uint8Array.of(2))).toEqual({ status: 'damaged' })
        expect(decodeStageLen(Uint8Array.of(1))).toEqual({ status: 'missing' })
        expect(() => decodeStageLen(new Uint8Array(0))).toThrow()
        expect(() => decodeStageLen(Uint8Array.of(0, 1, 0, 0, 0, 0, 0, 0))).toThrow()
        expect(() => decodeStageLen(Uint8Array.of(0, 1, 0, 0, 0, 0, 0, 0, 0, 0))).toThrow()
        expect(() => decodeStageLen(Uint8Array.of(1, 0))).toThrow()
        expect(() => decodeStageLen(Uint8Array.of(3))).toThrow()
        expect(() => decodeStageLen(Uint8Array.of(0, 255, 255, 255, 255, 255, 255, 255, 255))).toThrow()
    })

    test('probe: the request is the page\'s encoding and the reply decodes per key: folder, folder, file, absent, cannot-hold', () => {
        for (const item of family('probe')) {
            const keys = asArr(item.keys).map(str)
            expect(hex(encodeProbeKeys(keys))).toBe(str(item.request))
            expect(decodeProbe(fromHex(str(item.reply)), keys.length)).toEqual(['folder', 'folder', 'file', 'absent', 'cannot-hold'])
        }
    })

    test('free: both values read back, an unknown one is null', () => {
        const [known, unknown] = family('free')
        expect(pullFreeOf(known.reply)).toStrictEqual({ appDir: 4096, stage: Number.MAX_SAFE_INTEGER, folder: 8192 })
        expect(pullFreeOf(unknown.reply)).toStrictEqual({ appDir: null, stage: 0, folder: null })
    })

    test('the folder model answers every operation sequence as Rust did on a real directory (N12)', () => {
        const cases = asArr(rustS4a().folderCases).map(asObj)
        expect(cases.length).toBeGreaterThanOrEqual(6)
        for (const item of cases) {
            const model = new FolderModel()
            const outcomes = asArr(item.ops).map(asObj).map(op => {
                const key = str(op.key)
                const done = {
                    write: () => model.write(key),
                    open: () => model.open(key),
                    abort: () => model.abort(key),
                    finish: () => model.finish(key, str(op.finalKey)),
                    remove: () => model.remove(key),
                }[str(op.op) as 'write' | 'open' | 'abort' | 'finish' | 'remove']()
                return done ? 'ok' : 'refused'
            })
            expect(outcomes, str(item.name)).toEqual(item.outcomes)
            for (const probe of asArr(item.probes).map(asObj)) {
                const code = { absent: 0, file: 1, folder: 2, 'cannot-hold': 3 }[model.probe(str(probe.key))]
                expect(code, `${str(item.name)}: ${str(probe.key)}`).toBe(probe.answer)
            }
        }
    })

    test('the limits Rust holds are the copies the page uses (guard; MA82)', () => {
        const limits = asObj(rustS4a().limits)
        expect(PULL_OID_BATCH).toBeLessThanOrEqual(num(limits.maxRequestOids))
        expect(PROBE_MAX_KEYS).toBe(limits.maxRequestOids)
        expect(KEY_CAP).toBe(limits.keyCap)
        expect(PROBE_BODY_CAP).toBe(limits.probeBodyCap)
    })
})

// ---------------------------------------------------------------- S4b-VEC, the consumer of the rust.s4b section

const rustS4b = (): Obj => asObj(asObj(readVectors().rust).s4b)
const s4bCases = (): Obj[] => asArr(asObj(rustS4b().decisions).cases).map(asObj)
const S4B_NAMES = [...Array.from({ length: 8 }, (_, i) => `DS${i + 14}`), 'DS22', 'DS22b', 'DS23']

/** The bodies the Rust producer ran its commands with (`rust.s4b.decisions`). */
const COMMIT_BODY = { baseState: 'st-new', lineage: ['c'.repeat(26)], omittedList: 'om-2' }
const SIDE_ID = 'side.hypa-vector'
const TABLE_V2 = new TextEncoder().encode('table-v2')

const S4B_COMMANDS: readonly (readonly [string, (fake: FakeSyncNative, token: number) => Promise<unknown>])[] = [
    ['committing', (fake, token) => fake.pullCommitting(token, COMMIT_BODY)],
    ['uncommit', (fake, token) => fake.pullUncommit(token)],
    ['landed', (fake, token) => fake.pullLanded(token)],
    ['sideStarted', (fake, token) => fake.pullSideStarted(token, SIDE_ID)],
    ['itemFailed', (fake, token) => fake.pullItemFailed(token, { kind: 'asset', ref: 'assets/a.png' })],
    ['advance', (fake, token) => fake.pullAdvance(token, TABLE_V2)],
    ['pullDrop', (fake, token) => fake.pullDrop(token)],
]

describe('S4b-VEC consumer: the decision states DS14-DS21 and DS22-DS23 (S4b-1 and S4b-D rows; MB1-MB7, MB82, MB83, PR1)', () => {
    test('Rust gave every state the plan names, and every record of the table is referenced by a case and resolves', () => {
        const cases = s4bCases()
        expect(cases.map(item => item.name)).toEqual(S4B_NAMES)
        const count = recordHexes(rustS4b()).length
        const referenced = new Set<number>()
        for (const item of cases) {
            for (const value of Object.values(item)) {
                if (typeof value === 'object' && value !== null && !Array.isArray(value) && asObj(value).record !== undefined) {
                    referenced.add(num(asObj(value).record))
                }
            }
            referenced.add(num(asObj(item.state).record))
        }
        expect([...referenced].sort((x, y) => x - y)).toEqual(Array.from({ length: count }, (_, i) => i))
    })

    test.each(S4B_NAMES.map((name, i) => [name, i] as const))('%s: the fake loaded with the state shows Rust\'s record, stage directories and view', async (_name, index) => {
        const item = s4bCases()[index]
        const state = stateOf(item, rustS4b())
        const fake = loadDecision(item, rustS4b())
        const token = await opened(fake)
        expect(stageDirsOf(fake)).toEqual(state.stageDirs)
        expect((await fake.view(token)).newer).toBe(state.newer)
        expect(await recordAfter(fake, token)).toEqual({ status: state.record.status, summary: state.record.summary })
    })

    test.each(S4B_NAMES.map((name, i) => [name, i] as const))('%s: every commit command over the state answers, writes and cleans up as Rust did', async (_name, index) => {
        const item = s4bCases()[index]
        for (const [name, run] of S4B_COMMANDS) {
            const want = wantOf(item, name, rustS4b())!
            const fake = loadDecision(item, rustS4b())
            const token = await opened(fake)
            expect(await answerOf(() => run(fake, token)), name).toBe(want.answer)
            expect(await recordAfter(fake, token), `${name} record`).toEqual(want.record)
            expect(stageDirsOf(fake), `${name} stage dirs`).toEqual(want.stageDirs)
        }
    })

    test.each(S4B_NAMES.map((name, i) => [name, i] as const))('%s: the S4a commands over the new states are the same decisions (PUSHGATE guard)', async (_name, index) => {
        const item = s4bCases()[index]
        const begin = wantOf(item, 'pullBegin', rustS4b())!
        const pull = loadDecision(item, rustS4b())
        expect(await answerOf(async () => pull.pullBegin(await opened(pull), PULL_BODY)), 'pullBegin').toBe(begin.answer)
        expect(await recordAfter(pull, 1), 'pullBegin record').toEqual(begin.record)
        const push = wantOf(item, 'pushBegin', rustS4b())!
        const pushed = loadDecision(item, rustS4b())
        expect(await answerOf(async () => pushed.pushBegin(await opened(pushed), 'c'.repeat(26))), 'pushBegin').toBe(push.answer)
        expect(await recordAfter(pushed, 1), 'pushBegin record').toEqual(push.record)
        const recovered = loadDecision(item, rustS4b())
        const want = wantOf(item, 'recover', rustS4b())!
        let action = ''
        const got = await answerOf(async () => {
            action = (await recovered.recover(await opened(recovered))).action
        })
        expect(got === 'ok' ? `ok:${action}` : got, 'recover').toBe(want.answer)
        expect(await recordAfter(recovered, 1), 'recover record').toEqual(want.record)
        expect(stageDirsOf(recovered), 'recover stage dirs').toEqual(want.stageDirs)
    })

    test('the page\'s pullBeginRefusal over every state classifies as Rust\'s pull_begin did', () => {
        for (const item of s4bCases()) {
            const state = stateOf(item, rustS4b())
            const read: BaseRead = baseReadOf(decodeBaseRead(state.record.bytes))
            const refusal = pullBeginRefusal(read, { newer: state.newer, rootIds: new Set(state.roots.map(root => root.split(':')[0])) })
            expect(refusal ?? 'ok', str(item.name)).toBe(wantOf(item, 'pullBegin', rustS4b())!.answer)
        }
    })

    test('every record of the table decodes through the page\'s reader to the summary Rust holds, a damaged one to damaged', () => {
        for (let index = 0; index < recordHexes(rustS4b()).length; index++) {
            const record = recordAt(index, rustS4b())
            const read = baseReadOf(decodeBaseRead(record.bytes))
            expect(read.kind, `record ${index}`).toBe(record.status)
            if (read.kind === 'ok' && record.summary !== null && record.summary.pending !== null) {
                const pending = asObj(record.summary.pending)
                const pull = pending.kind === 'pull'
                expect(read.record.pending, `record ${index}`).toMatchObject({
                    committing: pull ? pending.committing : false, landed: pull ? pending.landed : false, baseState: pending.baseState ?? null,
                    lineage: pending.lineage ?? null, omittedList: pending.omittedList ?? null,
                    sideStarted: typeof pending.sideStarted === 'string' ? pending.sideStarted : null,
                    replacing: asArr(pending.replacing ?? []).map(entry => ({ failed: 0, ...asObj(entry) })),
                })
            }
            if (read.kind === 'ok' && record.summary !== null) {
                expect(read.record.flushOwed, `record ${index} flushOwed`).toBe(record.summary.flushOwed === true)
            }
        }
    })
})

describe('S4b-VEC consumer: frozen S4a records (DS19; LENIENT guard)', () => {
    const frozen = (): string[] => asArr(asObj(rustS4b().frozen).records).map(str)

    test('the six records S4a\'s begin_pull wrote read as a pull with no side, and the fake loaded with each shows the same record back', async () => {
        expect(frozen()).toHaveLength(6)
        for (const [index, text] of frozen().entries()) {
            const record = recordOfHex(text)
            expect(record.status, `frozen ${index}`).toBe('ok')
            expect(JSON.stringify(record.summary)).toContain('"sideStarted":false')
            const read = baseReadOf(decodeBaseRead(record.bytes))
            expect(read.kind === 'ok' ? read.record.pending : null, `frozen ${index}`).toMatchObject({ kind: 'pull', sideStarted: null, lineage: null, omittedList: null })
            const fake = new FakeSyncNative(str(asObj(record.summary).folderId))
            fake.record = recordOfSummary(asObj(record.summary))
            expect(await recordAfter(fake, await opened(fake)), `frozen ${index}`).toEqual({ status: 'ok', summary: record.summary })
        }
    })
})

describe('S4b-VEC consumer: rust.s4b.replies.baseRead (LENIENT; MB10a-d, PR2)', () => {
    const family = (): Obj[] => replyFamily(asObj(rustS4b().replies), 'baseRead')
    const want: Readonly<Record<string, 'damaged' | Record<string, unknown>>> = {
        s4aFalse: { sideStarted: null, replacing: [{ failed: 0 }] },
        sideAbsent: { sideStarted: null },
        sideNull: { sideStarted: null },
        sideId: { sideStarted: 'side.iris' },
        sideTrue: 'damaged',
        failedCounted: { replacing: [{ failed: 3 }] },
        committed: { committing: true, baseState: 'st-after', lineage: ['a'.repeat(26), 'b'.repeat(26)], omittedList: 'om-1' },
        lineageBad: 'damaged',
        flushOwedTrue: { sideStarted: null },
        flushOwedFalse: { sideStarted: null },
        flushOwedBad: 'damaged',
    }
    /** The record-level `flushOwed` each arm means (S4b-LENIENT flushOwed arms); the arms that carry no member mean false. */
    const owed: Readonly<Record<string, boolean>> = { flushOwedTrue: true }

    test('the replies are the eleven the plan names', () => {
        expect(family().map(item => item.name)).toEqual(Object.keys(want))
    })

    test('the reply bytes decode through the page to what Rust meant, one status each (mapped-wrong status fails here)', () => {
        for (const item of family()) {
            const name = str(item.name)
            const reply = fromHex(str(item.reply))
            const read = baseReadOf(decodeBaseRead(reply))
            const expected = want[name]
            if (expected === 'damaged') {
                expect(reply[0], name).toBe(2)
                expect(read, name).toEqual({ kind: 'damaged' })
            } else {
                expect(reply[0], name).toBe(0)
                expect(read.kind === 'ok' ? read.record.pending : null, name).toMatchObject(expected)
                expect(read.kind === 'ok' ? read.record.flushOwed : null, `${name} flushOwed`).toBe(owed[name] ?? false)
            }
        }
    })

    test('the page\'s reader agrees with Rust on the record text itself, so its own leniency does not rest on Rust\'s verdict', () => {
        for (const item of family()) {
            const name = str(item.name)
            const summary = { ...(JSON.parse(str(item.record)) as Obj), table: 'none' }
            const fromText = baseReadOf({ status: 'ok', summary, table: new Uint8Array(0) })
            const fromReply = baseReadOf(decodeBaseRead(fromHex(str(item.reply))))
            expect(fromText.kind, name).toBe(fromReply.kind)
            if (fromText.kind === 'ok' && fromReply.kind === 'ok') {
                expect(fromText.record.pending, name).toEqual(fromReply.record.pending)
                expect(fromText.record.flushOwed, name).toBe(fromReply.record.flushOwed)
            }
        }
    })
})

// ---------------------------------------------------------------- S4b-VEC-FLUSH, the consumer of rust.s4b.replies.flush and rust.s4b.flushPlan

describe('S4b-VEC-FLUSH consumer: rust.s4b.replies.flush (N24; MB59d, MB11r)', () => {
    const flush = (): Obj => asObj(asObj(rustS4b().replies).flush)
    const cases = (): Obj[] => asArr(flush().cases).map(asObj)
    const refused = (): Obj[] => asArr(flush().refused).map(asObj)
    /** The keys a request body carries, or null when it is not a whole list of UTF-8 keys. */
    function keysOfBody(bytes: Uint8Array): string[] | null {
        const out: string[] = []
        for (let at = 0; at < bytes.length;) {
            if (at + 4 > bytes.length) {
                return null
            }
            const len = new DataView(bytes.buffer, bytes.byteOffset + at, 4).getUint32(0, true)
            if (at + 4 + len > bytes.length) {
                return null
            }
            try {
                out.push(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(at + 4, at + 4 + len)))
            } catch {
                return null
            }
            at += 4 + len
        }
        return out
    }
    const pulling = async (): Promise<{ fake: FakeSyncNative, token: number }> => {
        const fake = new FakeSyncNative('f'.repeat(26))
        const token = await opened(fake)
        await fake.pullBegin(token, PULL_BODY)
        return { fake, token }
    }

    test('the status bytes Rust froze are the ones the page decodes: 0 flushed, 1 absent, 2 failed, and a byte above 2 is no answer', () => {
        const statuses = asObj(flush().statuses)
        expect(Object.keys(statuses).sort()).toEqual(['absent', 'failed', 'flushed'])
        for (const [name, byte] of Object.entries(statuses)) {
            expect(decodeFlush(Uint8Array.of(num(byte)), 1), name).toEqual([name])
        }
        expect(() => decodeFlush(Uint8Array.of(3), 1)).toThrow()
    })

    test('each case: the request is what the page encodes, the reply decodes to the statuses Rust meant, and the fake answers the same over the same files', async () => {
        const statuses = asObj(flush().statuses)
        const names = Object.keys(statuses)
        const seen = new Set<string>()
        expect(cases().length).toBeGreaterThanOrEqual(3)
        for (const item of cases()) {
            const keys = asArr(item.keys).map(str)
            expect(hex(encodeProbeKeys(keys)), str(item.name)).toBe(str(item.request))
            const reply = fromHex(str(item.reply))
            const got = decodeFlush(reply, keys.length)
            got.forEach((answer, i) => {
                expect(num(statuses[answer]), `${str(item.name)} ${keys[i]}`).toBe(reply[i])
                seen.add(answer)
            })
            const { fake, token } = await pulling()
            for (const key of keys) {
                if (key === 'assets/f.png' || key.startsWith('inlays/') || key.startsWith('derived/chromemory-vectors/') && key.length > 'derived/chromemory-vectors/'.length) {
                    fake.folders.write(key)
                }
            }
            if (keys.includes('assets/dir')) {
                fake.folders.makeDir('assets/dir')
            }
            expect(await fake.pullFlush(token, keys), str(item.name)).toEqual(got)
        }
        expect([...seen].sort(), 'every status is exercised').toEqual(names.sort())
    })

    test('every refused request: a body the page never builds does not decode to keys; a key the fake refuses is bad-request; no pull pending is order; a generated body is split by the page under both caps', async () => {
        expect(refused().length).toBeGreaterThanOrEqual(10)
        for (const item of refused()) {
            const name = str(item.name)
            if (item.generate !== undefined) {
                const spec = asObj(item.generate)
                const keys = Array.from({ length: num(spec.count) }, () => str(spec.key))
                const whole = encodeProbeKeys(keys)
                expect(whole.length > PROBE_BODY_CAP || keys.length > PROBE_MAX_KEYS, `${name}: one request is over a cap`).toBe(true)
                if (spec.bytesOver !== undefined) {
                    expect(whole.length - PROBE_BODY_CAP, name).toBe(num(spec.bytesOver))
                }
                const batches = probeBatches(keys)
                expect(batches.length, name).toBeGreaterThan(1)
                expect(batches.flat(), name).toEqual(keys)
                for (const batch of batches) {
                    expect(batch.length, name).toBeLessThanOrEqual(PROBE_MAX_KEYS)
                    expect(encodeProbeKeys(batch).length, name).toBeLessThanOrEqual(PROBE_BODY_CAP)
                }
                continue
            }
            const keys = keysOfBody(fromHex(str(item.request)))
            if (keys === null) {
                expect(str(item.code), name).toBe('bad-request')
                continue
            }
            if (keys.some(key => new TextEncoder().encode(key).length > KEY_CAP)) {
                expect(() => probeBatches(keys), name).toThrow()
                continue
            }
            if (str(item.code) === 'order') {
                const fake = new FakeSyncNative('f'.repeat(26))
                expect(await answerOf(async () => fake.pullFlush(await opened(fake), keys)), name).toBe('order')
                continue
            }
            const { fake, token } = await pulling()
            expect(await answerOf(() => fake.pullFlush(token, keys)), name).toBe(str(item.code))
            expect(fake.flushLog, name).toEqual([])
        }
    })
})

describe('S4b-VEC-FLUSH consumer: rust.s4b.flushPlan (flushPlanOf parity; PR1)', () => {
    const plans = (): Obj[] => asArr(asObj(rustS4b()).flushPlan).map(asObj)
    /** `syncs` as Rust defines it: the plan flattened in order, a folder kept at its first occurrence, files kept as often as named. */
    function distinct(plan: string[][]): string[] {
        const seen = new Set<string>()
        return plan.flat().filter(step => {
            if (!step.startsWith('d:')) {
                return true
            }
            const first = !seen.has(step)
            seen.add(step)
            return first
        })
    }

    test('the fake\'s plan is Rust\'s for every case: steps per entry, and the syncs a call makes', () => {
        expect(plans().length).toBeGreaterThanOrEqual(6)
        for (const item of plans()) {
            const world = asObj(item.world)
            const entries = asArr(item.entries).map(str)
            const plan = flushPlanOf(entries, { dirs: asArr(world.dirs).map(str), files: asArr(world.files).map(str) })
            expect(plan, str(item.name)).toEqual(asArr(item.plan).map(steps => asArr(steps).map(str)))
            expect(distinct(plan), str(item.name)).toEqual(asArr(item.syncs).map(str))
        }
    })

    test('the fake flushing over the same files makes exactly the syncs Rust planned, and a removed tree is durable once its parent is', async () => {
        for (const item of plans()) {
            const world = asObj(item.world)
            const fake = new FakeSyncNative('f'.repeat(26))
            const token = await opened(fake)
            await fake.pullBegin(token, PULL_BODY)
            for (const dir of asArr(world.dirs).map(str)) {
                fake.folders.makeDir(dir)
            }
            for (const key of [...asArr(world.files).map(str), ...asArr(item.entries).map(str).filter(key => !key.endsWith('/'))]) {
                fake.folders.write(key)
            }
            const entries = asArr(item.entries).map(str)
            expect(await fake.pullFlush(token, entries), str(item.name)).toEqual(entries.map(() => 'flushed'))
            expect(fake.flushLog, str(item.name)).toEqual(asArr(item.syncs).map(str))
        }
    })
})

// ---------------------------------------------------------------- S5-VEC, the consumer of the rust.s5 section

const rustS5 = (): Obj => asObj(asObj(readVectors().rust).s5)
const s5Cases = (): Obj[] => asArr(asObj(rustS5().decisions).cases).map(asObj)
/** The plan's decision states DS24 to DS48 (DS32m and DS48b are second states of DS32 and DS48), then DS49 to DS58, the refusals of the commands. */
const S5_NAMES = Array.from({ length: 35 }, (_, i) => `DS${i + 24}`).flatMap(name => name === 'DS32' ? [name, 'DS32m'] : name === 'DS48' ? [name, 'DS48b'] : [name])
/** The state whose bodies are outside their bounds: the classifiers judge a record and a view, not a body. */
const S5_OUTSIDE_BOUNDS = 'DS56'
const S5_PHASES: Readonly<Record<string, 'prepared' | 'published' | 'verified' | 'failed'>> = {
    prepared: 'prepared', published: 'published', 'failed-verify': 'failed', verified: 'verified', 'verified-with-mark': 'verified',
}

/** A fake at a case's state, its session opened, viewed and at the phase the case's own session had reached. */
async function s5Fake(item: Obj): Promise<{ readonly fake: FakeSyncNative, readonly token: number }> {
    const fake = loadDecision(item, rustS5())
    fake.assets.set('assets/a.bin', new TextEncoder().encode('literal bytes'))
    // `no-view`: the case's own session takes no view.
    if (item.after === 'no-view') {
        const { token } = await fake.sessionOpen(new Uint8Array(32), new Uint8Array(32), fake.folderId)
        return { fake, token }
    }
    const token = await opened(fake)
    if (item.after !== undefined) {
        fake.atPhase(S5_PHASES[str(item.after)], 'd'.repeat(26))
    }
    return { fake, token }
}

async function s5Command(fake: FakeSyncNative, token: number, command: string, body: Json | undefined): Promise<unknown> {
    const value = (): Obj => asObj(body)
    const optional = (key: string): Json | undefined => value()[key]
    switch (command) {
        case 'pushBegin':
            return fake.pushBegin(
                token, str(value().snapId), optional('choice') as JsonValue | undefined, optional('over') as unknown as PushOver | undefined,
                optional('held') as unknown as HeldSides | undefined, optional('mark') as string | undefined,
            )
        case 'pullBegin':
            return fake.pullBegin(token, value() as unknown as PullBeginBody)
        case 'choiceDrop':
            return fake.choiceDrop(token)
        case 'pullCommitting':
            return fake.pullCommitting(token, value() as unknown as PullCommitting)
        case 'pullLanded':
            return fake.pullLanded(token, optional('mark') as string | undefined)
        case 'heldSide':
            return fake.heldSide(token, str(value().id), value().entry as unknown as HeldSide | null)
        case 'pullAdvance':
            return fake.pullAdvance(token, TABLE_V2)
        case 'publishRoot':
            return fake.pushPublishRoot(token, new TextEncoder().encode(JSON.stringify(expandStored(body ?? null))))
        case 'pushAdvance':
            return fake.pushAdvance(token)
        case 'hashAssets': {
            // `mode u8 | oid[32] | keyLen u32le | key` of one literal asset.
            const bytes = fromHex(str(body))
            const key = new TextDecoder().decode(bytes.subarray(37))
            return fake.hashAssets(token, [{ literal: bytes[0] === 0, oid: bytes.slice(1, 33), key }])
        }
        default:
            throw new Error(`no command ${command}`)
    }
}

describe('S5-VEC consumer: the decision states DS24-DS58 (guard; MS1-MS10, MS68)', () => {
    test('Rust gave every state the plan names, and every record of the table is referenced and resolves', () => {
        const cases = s5Cases()
        expect(cases.map(item => item.name)).toEqual(S5_NAMES)
        const count = recordHexes(rustS5()).length
        const referenced = new Set<number>()
        for (const item of cases) {
            referenced.add(num(asObj(item.state).record))
            for (const run of asArr(item.runs).map(asObj)) {
                if (typeof run.outcome === 'object' && run.outcome !== null && asObj(run.outcome).record !== undefined) {
                    referenced.add(num(asObj(run.outcome).record))
                }
            }
        }
        expect([...referenced].sort((x, y) => x - y)).toEqual(Array.from({ length: count }, (_, i) => i))
    })

    test('every record of the table reads through the page\'s reader to what Rust holds', () => {
        for (let index = 0; index < recordHexes(rustS5()).length; index++) {
            const record = recordAt(index, rustS5())
            const read = baseReadOf(decodeBaseRead(record.bytes))
            expect(read.kind, `record ${index}`).toBe(record.status)
            if (read.kind === 'ok' && record.summary !== null) {
                expectS5Members(read.record, record.summary, `record ${index}`)
            }
        }
    })

    test.each(S5_NAMES.map((name, i) => [name, i] as const))('%s: the fake loaded with the state shows Rust\'s record and stage directories', async (_name, index) => {
        const item = s5Cases()[index]
        const state = stateOf(item, rustS5())
        const { fake, token } = await s5Fake(item)
        expect(stageDirsOf(fake)).toEqual(state.stageDirs)
        expect(await recordAfter(fake, token)).toEqual({ status: state.record.status, summary: state.record.summary })
    })

    test.each(S5_NAMES.map((name, i) => [name, i] as const))('%s: the fake answers every command as Rust did, with the same record, stage directories and aside copies', async (_name, index) => {
        const item = s5Cases()[index]
        for (const run of asArr(item.runs).map(asObj)) {
            const command = str(run.command)
            const outcome = typeof run.outcome === 'string' ? { answer: run.outcome } : asObj(run.outcome)
            const want = wantOf({ state: item.state, run: outcome }, 'run', rustS5())!
            const { fake, token } = await s5Fake(item)
            let reply: unknown = null
            expect(await answerOf(async () => {
                reply = await s5Command(fake, token, command, run.body)
            }), command).toBe(want.answer)
            expect(await recordAfter(fake, token), `${command} record`).toEqual(want.record)
            expect(stageDirsOf(fake), `${command} stage dirs`).toEqual(want.stageDirs)
            expect(fake.asideRecords.length, `${command} aside copies`).toBe(outcome.aside === undefined ? 0 : num(outcome.aside))
            if (outcome.reply !== undefined) {
                // The oid is keyed by this PC's own K_id; the status byte and the size's presence are what the two sides share.
                expect((reply as { status: number }[])[0].status, `${command} status`).toBe(fromHex(str(outcome.reply))[0])
            }
        }
    })

    test('both classifiers of a begin answer each pushBegin and pullBegin run as Rust did', async () => {
        let classified = 0
        for (const item of s5Cases()) {
            // The classifiers have no run view to judge and no body bounds.
            if (item.after === 'no-view' || item.name === S5_OUTSIDE_BOUNDS) {
                continue
            }
            const state = stateOf(item, rustS5())
            for (const run of asArr(item.runs).map(asObj)) {
                if (run.command !== 'pushBegin' && run.command !== 'pullBegin') {
                    continue
                }
                const outcome = typeof run.outcome === 'string' ? run.outcome : str(asObj(run.outcome).answer)
                const body = asObj(run.body)
                const read = baseReadOf(decodeBaseRead(state.record.bytes))
                const { fake } = await s5Fake(item)
                const got = run.command === 'pushBegin'
                    ? pushBeginRefusal(read, fake.pushViewOf(), { choice: body.choice as JsonValue | undefined, over: body.over as unknown as PushOver | undefined })
                    : pullBeginRefusal(read, { newer: state.newer, rootIds: new Set(state.roots.map(root => root.split(':')[0])) }, body.over as unknown as BeginOver | undefined)
                expect(got ?? 'ok', `${str(item.name)} ${str(run.command)}`).toBe(outcome)
                classified++
            }
        }
        expect(classified).toBeGreaterThanOrEqual(20)
    })
})

/** The members S5 adds, as the page's reader shows them against Rust's summary. */
function expectS5Members(record: Extract<BaseRead, { kind: 'ok' }>['record'], summary: Obj, name: string): void {
    expect(record.heldSides, `${name} heldSides`).toEqual(summary.heldSides ?? {})
    expect(record.mark, `${name} mark`).toBe(summary.mark ?? null)
    expect(record.base?.supersedes ?? [], `${name} base supersedes`).toEqual(summary.base === null ? [] : asObj(summary.base).supersedes ?? [])
    const pending = summary.pending === null ? null : asObj(summary.pending)
    expect(record.pending?.mark ?? null, `${name} pending mark`).toBe(pending?.mark ?? null)
    expect(record.pending?.supersedes ?? [], `${name} pending supersedes`).toEqual(pending?.supersedes ?? [])
}

describe('S5-VEC consumer: rust.s5.replies (guard; MS68, MS72)', () => {
    const replies = (): Obj => asObj(rustS5().replies)

    test('view: sightings, firstSeen, damaged indexes and markerCopies', async () => {
        const reply = asObj(replies().view)
        const fake = new FakeSyncNative('f'.repeat(26))
        const roots = asArr(reply.roots).map(asObj)
        for (const root of roots) {
            fake.plantRoot(str(root.snapId), root.plain === null ? null : new Uint8Array(1), str(root.state) as 'ok' | 'damaged')
        }
        const indexes = asArr(reply.damagedIndexes).map(asObj)
        fake.damagedIndexes.push(...indexes.map(index => str(index.pack)))
        fake.markerCopies = num(reply.markerCopies)
        fake.viewNow = 7
        const got = await fake.view(await opened(fake))
        const seen = (item: { sightings: number | null, firstSeen: number | null }): Obj => ({ sightings: item.sightings, firstSeen: item.firstSeen })
        const bySnap = new Map(got.roots.map(root => [root.snapId, seen(root)]))
        expect(roots.map(root => bySnap.get(str(root.snapId)))).toEqual(roots.map(root => ({ sightings: root.sightings, firstSeen: root.firstSeen })))
        expect(got.damagedIndexes.map(index => ({ pack: index.pack, ...seen(index) }))).toEqual(
            indexes.map(index => ({ pack: index.pack, sightings: index.sightings, firstSeen: index.firstSeen })),
        )
        expect(got.markerCopies).toBe(2)
        expect(roots.some(root => root.firstSeen !== null)).toBe(true)
    })

    test('flush: allowed while a side is held with no pull pending, and order once it is removed', async () => {
        const [held, none] = asArr(replies().flush).map(asObj)
        const fake = loadDecision(s5Cases()[S5_NAMES.indexOf('DS39')], rustS5())
        const token = await opened(fake)
        const keys = ['assets/f.png', 'assets/n.png']
        expect(hex(encodeProbeKeys(keys))).toBe(str(held.request))
        fake.folders.write('assets/f.png')
        expect(await fake.pullFlush(token, keys)).toEqual(decodeFlush(fromHex(str(held.reply)), keys.length))
        await fake.heldSide(token, 'side.a', null)
        expect(await answerOf(() => fake.pullFlush(token, keys))).toBe(str(none.code))
    })

    test('base_read: each record\'s members read through the page\'s reader and the fake shows the same record back', async () => {
        const cases = asArr(replies().baseRead).map(asObj)
        expect(cases.map(item => item.name)).toEqual(['heldSides', 'mark and pending mark', 'pending supersedes', 'base supersedes'])
        for (const item of cases) {
            const name = str(item.name)
            const record = recordOfHex(str(item.reply))
            const written = JSON.parse(str(item.record)) as Obj
            const read = baseReadOf(decodeBaseRead(record.bytes))
            expect(read.kind, name).toBe('ok')
            if (read.kind === 'ok' && record.summary !== null) {
                expectS5Members(read.record, record.summary, name)
                expectS5Members(read.record, written, `${name} against the file`)
                const fake = new FakeSyncNative(str(record.summary.folderId))
                fake.record = recordOfSummary(record.summary)
                expect(await recordAfter(fake, await opened(fake)), name).toEqual({ status: 'ok', summary: record.summary })
            }
        }
    })
})

// ---------------------------------------------------------------- S6-BODY-VEC, the page half of ts.s6

describe('S6-BODY-VEC: a stored root body expands to one classifyRoot reads as ok (guard; mutant: a marker expanded to another list)', () => {
    const table = (): Obj => asObj(asObj(asObj(readVectors().ts).s6).rootBodies)
    const zeros = (count: number): string[] => Array<string>(count).fill('0'.repeat(52))
    const utf8Hex = (value: Json): string => hex(new TextEncoder().encode(JSON.stringify(value)))
    const full = (): Obj => ({ ...asObj(table().base), assets: zeros(256), inlays: zeros(64) })
    const status = (bytes: Uint8Array): string => classifyRoot(bytes, { snapId: str(table().snapId), folderId: str(table().folderId) }).status

    test('the stored hex and the stored body expand to the full body', () => {
        const storedHex = utf8Hex(full()).replace(utf8Hex(zeros(256)), '~A256~').replace(utf8Hex(zeros(64)), '~I64~')
        expect(storedHex).toContain('~A256~')
        expect(storedHex).toContain('~I64~')
        expect(expandStored(storedHex)).toBe(utf8Hex(full()))
        expect(status(fromHex(str(expandStored(storedHex))))).toBe('ok')
        const storedBody = { ...full(), assets: '~A256~', inlays: '~I64~' }
        expect(expandStored(storedBody)).toEqual(full())
        expect(status(new TextEncoder().encode(JSON.stringify(expandStored(storedBody))))).toBe('ok')
    })

    test('an unknown marker throws in both forms, and a value without one is unchanged', () => {
        expect(() => expandStored('00~A255~11')).toThrow('unknown stored marker')
        expect(() => expandStored({ assets: '~A255~' })).toThrow('unknown stored marker')
        expect(expandStored('00ff')).toBe('00ff')
        expect(expandStored({ rts: 2 })).toEqual({ rts: 2 })
    })
})

describe('S6-BODY-VEC: every root body of the table classifies as recorded (guard; mutant: a rule of classifyRoot skipped)', () => {
    test('classifyRoot answers ok, newer and damaged as the Rust half must', () => {
        const table = asObj(asObj(asObj(readVectors().ts).s6).rootBodies)
        const expected = { snapId: str(table.snapId), folderId: str(table.folderId) }
        const cases = asArr(table.cases)
        expect(cases.length).toBeGreaterThan(40)
        for (const raw of cases) {
            const one = asObj(raw)
            const plain = new TextEncoder().encode(s6Plain(asObj(table.base), one))
            expect(classifyRoot(plain, expected).status, str(one.name)).toBe(str(one.expect))
        }
    })
})

// ---------------------------------------------------------------- S6-MARK, the page half of ts.s6.tree

describe('S6-MARK: the two committed trees give every WALK_TABLE row a target (guard; mutant: a tree left out)', () => {
    test('the rows filled by both trees together are all of them', () => {
        const section = asObj(asObj(asObj(readVectors().ts).s6).tree)
        const trees = asArr(section.trees).map(asObj)
        expect(trees.map(tree => tree.layout)).toEqual([1, 2])
        const objects = new Map(asArr(section.objects).map(asArr).map(([kind, oid, plain]) => [str(oid), { kind: Number(kind), plain: new Uint8Array(Buffer.from(str(plain), 'base64')) }]))
        const filled = trees.flatMap(tree => {
            const reached = str(tree.closure).split(' ')
            return [...rowsFilled({ objects: new Map([...objects].filter(([oid]) => reached.includes(oid))) })]
        })
        const all = WALK_TABLE.map(rowId)
        expect(all.filter(id => !filled.includes(id))).toEqual([])
    })
})

// ---------------------------------------------------------------- S6-WIRE and S6-RECORD, the page half of rust.s6

const rustS6 = (): Obj => asObj(asObj(readVectors().rust).s6)

/** The closed unions of the wrappers, as a key each: a code added or dropped here fails to type or to compare. */
const SWEEP_STOPS: Record<SweepStop, true> = {
    'newer': true, 'set-up-twice': true, 'delete-rules': true, 'clock': true, 'io': true, 'blocked': true, 'vanished': true,
    'no-head': true, 'absence': true, 'damaged-root': true, 'damaged-index': true, 'arriving': true, 'incomplete': true, 'not-verified': true,
}
const RETENTION_STOPS: Record<RetentionStop, true> = {
    'newer': true, 'set-up-twice': true, 'delete-rules': true, 'io': true, 'blocked': true, 'vanished': true, 'damaged-root': true,
    'no-head': true, 'not-verified': true,
}
const CLEAN_STOPS: Record<CleanStop, true> = {
    'newer': true, 'set-up-twice': true, 'delete-rules': true, 'clock': true, 'io': true, 'blocked': true, 'vanished': true,
    'no-head': true, 'absence': true, 'damaged-root': true, 'damaged-index': true, 'arriving': true, 'incomplete': true, 'record': true,
}

const CHECK_STOPS: Record<CheckStop, true> = { 'newer': true, 'set-up-twice': true }

describe('S6-WIRE: the replies of the sweep and the clean-up are the wrappers\' types (guard; mutant G-W1: a reply field renamed)', () => {
    const replies = (): Obj => asObj(rustS6().replies)
    const named: NamedSync = { snapId: 's'.repeat(26), device: 'Test PC', createdAt: 13 }
    const gap: SyncGap = { snapId: 'g'.repeat(26), device: 'Laptop', createdAt: 14, count: 15 }
    const none = { deleted: 0, failed: 0 }

    test('sweep: every member filled once, every optional one null once', () => {
        const filled: SweepReply = {
            stop: 'clock', retention: { stop: 'no-head', deleted: 1, failed: 2 }, packs: { deleted: 3, failed: 4 }, halves: { deleted: 5, failed: 6 },
            temps: { deleted: 7, failed: 8 }, freedBytes: 9, deadBytes: 10, waiting: { count: 11, bytes: 12 }, by: named, gaps: [gap], logged: true,
        }
        const empty: SweepReply = {
            stop: null, retention: { stop: null, ...none }, packs: none, halves: none, temps: none, freedBytes: 0, deadBytes: 0,
            waiting: { count: 0, bytes: 0 }, by: null, gaps: [], logged: false,
        }
        expect(replies().sweep).toStrictEqual([filled, empty])
    })

    test('clean list: every item kind, both reasons of a root, and the stop for everything', () => {
        const item = (kind: CleanListReply['items'][number]['kind'], name: string, why: 'bytes' | 'body' | null = null): CleanListReply['items'][number] =>
            ({ kind, name, size: 1, bytes: 2, firstSeen: 3, why })
        const filled: CleanListReply = {
            stop: 'damaged-root', by: named,
            items: [
                item('root', `${'r'.repeat(26)}.rts`, 'bytes'), item('root', `${'s'.repeat(26)}.rts`, 'body'), item('index', `${'i'.repeat(26)}.rti`),
                item('pack', `${'p'.repeat(26)}.rtp`), item('half', `${'h'.repeat(26)}.rtp`), item('temp', `abcdefgh-${'t'.repeat(26)}.tmp`),
                item('stray', 'a copy.rtp'),
            ],
            held: [{ name: 'a root copy.rts', size: 4 }], waiting: { count: 11, bytes: 12 }, gaps: [gap],
        }
        const empty: CleanListReply = { stop: null, by: null, items: [], held: [], waiting: null, gaps: [] }
        expect(replies().cleanList).toStrictEqual([filled, empty])
    })

    test('clean apply', () => {
        const filled: CleanApplyReply = { stop: 'arriving', by: named, moved: 1, deleted: 2, failed: 3, skipped: 4, freedBytes: 5, logged: true }
        const empty: CleanApplyReply = { stop: null, by: null, moved: 0, deleted: 0, failed: 0, skipped: 0, freedBytes: 0, logged: false }
        expect(replies().cleanApply).toStrictEqual([filled, empty])
    })

    test('check begin and check step: every list filled once and empty once', () => {
        const stopped: CheckBeginReply = { stop: 'set-up-twice', objects: 1, bytes: 2, incomplete: true }
        const clear: CheckBeginReply = { stop: null, objects: 0, bytes: 0, incomplete: false }
        expect(replies().checkBegin).toStrictEqual([stopped, clear])
        const last: CheckStepReply = {
            done: true, bytes: 1, checked: 2, damaged: [`${'d'.repeat(51)}0`], missing: [`${'m'.repeat(51)}0`], unchecked: [`${'u'.repeat(51)}0`],
        }
        const middle: CheckStepReply = { done: false, bytes: 0, checked: 0, damaged: [], missing: [], unchecked: [] }
        expect(replies().checkStep).toStrictEqual([last, middle])
    })

    test('pull free carries the sync folder\'s free bytes', () => {
        const [known, unknown] = asArr(replies().pullFree)
        expect(pullFreeOf(known)).toStrictEqual({ appDir: 1, stage: 2, folder: 3 })
        expect(pullFreeOf(unknown)).toStrictEqual({ appDir: null, stage: null, folder: null })
    })

    test('every stop code Rust answers is in the union, and the unions hold no other', () => {
        const stops = asObj(rustS6().stops)
        const sorted = (list: Json | undefined): string[] => asArr(list).map(str).sort()
        expect(sorted(stops.sweep)).toEqual(Object.keys(SWEEP_STOPS).sort())
        expect(sorted(stops.retention)).toEqual(Object.keys(RETENTION_STOPS).sort())
        expect(sorted(stops.clean)).toEqual(Object.keys(CLEAN_STOPS).sort())
        expect(sorted(stops.check)).toEqual(Object.keys(CHECK_STOPS).sort())
    })
})

describe('S6-CHECK: the fake answers a Check as Rust does', () => {
    const FOLDER = 'f'.repeat(26)
    const manifest = `${'1'.repeat(51)}0`
    const asset = `${'2'.repeat(51)}0`
    const gone = `${'3'.repeat(51)}0`
    const stray = `${'4'.repeat(51)}0`
    const oid = (text: string): Uint8Array => {
        const out = id32FromText(text)
        if (out === null) {
            throw new Error('Not an oid text')
        }
        return out
    }
    const text = new TextEncoder()

    async function checked(): Promise<{ native: FakeSyncNative, token: number }> {
        const native = new FakeSyncNative(FOLDER)
        native.plantObject(oid(manifest), 2, new Uint8Array([...new Uint8Array(16), ...text.encode(`{"a":["${asset}","${gone}"]}`)]))
        native.plantObject(oid(asset), 1, text.encode('asset'))
        native.plantObject(oid(stray), 1, text.encode('not in use'))
        native.plantRoot('s'.repeat(26), text.encode(JSON.stringify({
            rts: 1, snapId: 's'.repeat(26), folderId: FOLDER, lineage: [], supersedes: [], manifest: { oid: manifest },
        })))
        const { token } = await native.sessionOpen(new Uint8Array(32), new Uint8Array(32), FOLDER)
        return { native, token }
    }

    test('what is damaged, missing and unreadable is listed with the last step, and a place that reads well leaves `bad`', async () => {
        const { native, token } = await checked()
        native.damaged.add(asset)
        native.bad.add(manifest)
        native.bad.add(stray)
        const begin = await native.checkBegin(token)
        // The manifest has no location known good, so the walk could not be sure of what it names.
        expect(begin).toMatchObject({ stop: null, objects: 4, incomplete: true })
        native.checkStepBytes = 1
        const steps: CheckStepReply[] = []
        do {
            steps.push(await native.checkStep(token))
        } while (!steps.at(-1)?.done)
        expect(steps.length).toBe(3)
        expect(steps.reduce((sum, step) => sum + step.bytes, 0)).toBe(begin.bytes)
        expect(steps[0]).toMatchObject({ done: false, damaged: [], missing: [], unchecked: [] })
        expect(steps[2]).toMatchObject({ done: true, checked: 4, damaged: [asset], missing: [gone], unchecked: [] })
        expect([...native.bad]).toEqual([asset])
        await expect(native.checkStep(token)).rejects.toMatchObject({ code: 'order' })
    })

    test('a place that cannot be read is unchecked and keeps its entry of `bad`', async () => {
        const { native, token } = await checked()
        native.bad.add(asset)
        native.unreadable.add(asset)
        await native.checkBegin(token)
        expect(await native.checkStep(token)).toMatchObject({ done: true, checked: 2, damaged: [], missing: [gone], unchecked: [asset] })
        expect([...native.bad]).toEqual([asset])
    })

    test('a newer root and a second marker stop the begin, and a new session drops the list', async () => {
        for (const stop of ['newer', 'set-up-twice'] as const) {
            const { native, token } = await checked()
            if (stop === 'newer') {
                native.newerIndex = true
            } else {
                native.markerCopies = 1
            }
            expect(await native.checkBegin(token)).toMatchObject({ stop, objects: 0 })
            await expect(native.checkStep(token)).rejects.toMatchObject({ code: 'order' })
        }
        const { native, token } = await checked()
        await native.checkBegin(token)
        await native.sessionClose(token)
        const next = await native.sessionOpen(new Uint8Array(32), new Uint8Array(32), FOLDER)
        await expect(native.checkStep(next.token)).rejects.toMatchObject({ code: 'order' })
    })
})

describe('S6-RECORD: a record with every kind of age reads on the page and adds no member an S5 record lacks (guard; mutant G-A5)', () => {
    const section = (): Obj => asObj(rustS6().record)

    function replyBytes(): Uint8Array {
        const reply = asObj(section().reply)
        const text = new TextEncoder().encode(JSON.stringify(reply.summary))
        const out = new Uint8Array(5 + text.length)
        out[0] = num(reply.status)
        new DataView(out.buffer).setUint32(1, text.length, true)
        out.set(text, 5)
        return out
    }

    test('the page\'s reader takes the summary and the fake shows the same record back', async () => {
        const record = asObj(section().record)
        const gc = asObj(record.gc)
        expect(Object.keys(gc).map(key => key.split(':')[0]).sort()).toEqual(['lastCount', 'pack', 'rti', 'rts', 'stray', 'tmp'])
        expect(Object.values(gc).filter(entry => typeof entry === 'object' && entry !== null && 'ripeAt' in entry)).toHaveLength(2)
        expect(Object.keys(asObj(record.seen))).toHaveLength(2)

        const read = baseReadOf(decodeBaseRead(replyBytes()))
        if (read.kind !== 'ok') {
            throw new Error(`The record read as ${read.kind}.`)
        }
        expect(read.record.base?.snapId).toBe(asObj(record.base).snapId)
        const shown = recordOfHex(hex(replyBytes()))
        const summary = asObj(shown.summary ?? undefined)
        const fake = new FakeSyncNative(str(summary.folderId))
        fake.record = recordOfSummary(summary)
        expect(await recordAfter(fake, await opened(fake))).toEqual({ status: 'ok', summary })
    })

    test('no top-level member is new against the S5 records', () => {
        const earlier = new Set(asArr(asObj(rustS5().replies).baseRead).flatMap(item => Object.keys(JSON.parse(str(asObj(item).record)) as Obj)))
        expect(earlier.size).toBeGreaterThan(0)
        expect(Object.keys(asObj(section().record)).filter(key => !earlier.has(key))).toEqual([])
    })
})

describe('S6: the page calls a damaged sync "still arriving" for exactly as long as Rust waits (guard; mutant: another time on one side)', () => {
    test('arriving until graceMs after it was first seen', () => {
        const graceMs = num(rustS6().graceMs)
        const arriving = (age: number): boolean => unreadableOf([{ snapId: 's'.repeat(26), state: 'damaged', sightings: 2, firstSeen: 1_000 }], 1_000 + age)[0].arriving
        expect(arriving(graceMs - 1)).toBe(true)
        expect(arriving(graceMs)).toBe(false)
    })
})
