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
import { describe, expect, test } from 'vitest'
import { sha256 } from '@noble/hashes/sha2.js'
import type { Kdf } from '../../rtb/sealed/kdf'
import { encodeFrame, UNIT_TYPE } from 'src/ts/storage/store2/format'
import { encodeSideLine } from '../../rtb/sideLines'
import { ASSET_BUCKET_COUNT, INLAY_BUCKET_COUNT, KIND_ASSET, KIND_BUCKET, assetBucketOf, assetOidFromName, bucketOids, buildBuckets, inlayBucketOf } from '../buckets'
import { encodeInlayPlain, inlayOid, KIND_INLAY } from '../inlayPlain'
import { id32FromText, id32ToText, indexId32, oidOf, rootId32 } from '../objectIds'
import { buildOmitted, encodeRoot, KIND_OMITTED_LIST, type RootBody } from '../snapshotRoot'
import { stateDigest, stateText } from '../stateDigest'
import { KIND_SIDE, unreadableSideOid } from '../syncSides'
import { encodeSyncTable } from '../syncTable'
import { buildSlotWith, classifySlot, deriveSyncKeys, mayDelete, wipeSyncKeys, type ParsedSlot, type Rng } from '../syncKeys'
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

/** The inputs and results the Rust side reproduces. */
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
