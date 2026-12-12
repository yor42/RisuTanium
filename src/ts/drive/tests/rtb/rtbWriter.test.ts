import { createHash } from 'node:crypto'
import { afterEach, describe, test, expect, vi } from 'vitest'
import { encodeFrame } from 'src/ts/storage/store2/format/frame'
import { KEY_ALPHABET, type KeyEnv } from 'src/ts/storage/store2/format/keys'
import { UNIT_TYPE } from 'src/ts/storage/store2/format/versions'
import type { InlayRecord } from 'src/ts/process/files/inlayStore'
import { decodeInlayMeta, pairInlayEntries } from 'src/ts/drive/rtb/inlayEntries'
import { parseManifest } from 'src/ts/drive/rtb/manifest'
import { V1_REF_STRINGS } from 'src/ts/drive/rtb/refsFingerprint'
import { classifyRtb } from 'src/ts/drive/rtb/rtbClassify'
import { CONNECTION_KEYS_ID, SIDE_SECTION_IDS, VECTORS_ID, parseStoreBlockName } from 'src/ts/drive/rtb/entryNames'
import { writeRtb, writeSettingsRtb, type RtbWriteInput, type SettingsWriteInput, type SideRecord } from 'src/ts/drive/rtb/rtbWriter'
import { decodeSideLines, type SideTagCodec } from 'src/ts/drive/rtb/sideLines'
import { prepareSideValue, RTB_SIDE_TAGS } from 'src/ts/drive/rtb/sideTags'
import { decodeBlock } from 'src/ts/drive/rtb/unitBlocks'
import { readDirectory, readEntry } from 'src/ts/drive/rtb/zip64Reader'
import type { FillPiece } from 'src/ts/drive/rtb/zip64Writer'
import { createBlockDeflater, type BlockDeflaterHandle } from 'src/ts/drive/rtbBlockClient'
import { installFakeBlockWorker, type FakeBlockController } from 'src/ts/drive/tests/fakeBlockWorker'
import { SegmentSink } from './segmentSink'
import { rangeSourceOfBytes } from './sparseSource'
import { bytesSource, parseZip } from './zipTestParser'

// Every streaming `Deflate.push` is recorded with whether it ran on the calling thread; the fake worker runs the real handler.
const deflateProbe = vi.hoisted(() => ({ inWorker: (): boolean => false, pushes: [] as { size: number, inWorker: boolean }[] }))
vi.mock('fflate', async (importOriginal) => {
    const actual = await importOriginal<typeof import('fflate')>()
    class CountingDeflate extends actual.Deflate {
        push(chunk: Uint8Array, final?: boolean): void {
            deflateProbe.pushes.push({ size: chunk.length, inWorker: deflateProbe.inWorker() })
            super.push(chunk, final)
        }
    }
    return { ...actual, Deflate: CountingDeflate }
})

const CREATED = Date.UTC(2024, 1, 3, 4, 5, 6)
const encoder = new TextEncoder()
const decoder = new TextDecoder()

const ENV: KeyEnv = { random: (n) => Uint8Array.from({ length: n }, (_, i) => (i * 11 + 5) & 255), now: () => CREATED }

async function* iterate<T>(items: readonly T[]): AsyncGenerator<T> {
    for (const item of items) {
        yield item
    }
}

async function* bodyOf(...parts: (string | Uint8Array | FillPiece)[]): AsyncGenerator<Uint8Array | FillPiece> {
    for (const part of parts) {
        yield typeof part === 'string' ? encoder.encode(part) : part
    }
}

async function* mustNotRun(): AsyncGenerator<Uint8Array> {
    throw new Error('the body of an omitted item was opened')
}

function baseInput(sink: SegmentSink, over: Partial<RtbWriteInput> = {}): RtbWriteInput {
    return {
        sink,
        clock: () => CREATED,
        keyEnv: ENV,
        writer: { app: 'risutanium', version: '1.0.0', build: 'test' },
        source: { device: { label: 'pc', platform: 'web' }, committedAt: CREATED - 1000, unsavedExcluded: false },
        store2: { units: iterate([]), root: ['t0', 40, 7], req: [], refs: [] },
        ...over,
    }
}

async function write(over: Partial<RtbWriteInput> = {}): Promise<{ bytes: Uint8Array, sink: SegmentSink, result: Awaited<ReturnType<typeof writeRtb>> }> {
    const sink = new SegmentSink()
    const result = await writeRtb(baseInput(sink, over))
    return { bytes: sink.toBytes(), sink, result }
}

function concat(parts: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
    let at = 0
    for (const part of parts) {
        out.set(part, at)
        at += part.length
    }
    return out
}

interface Opened {
    files: Map<string, Uint8Array>
    /** Entry names in local (offset) order. */
    localOrder: string[]
    /** Entry names in central order. */
    centralOrder: string[]
    methods: Map<string, number>
}

async function open(bytes: Uint8Array): Promise<Opened> {
    const source = rangeSourceOfBytes(bytes)
    const walk = await readDirectory(source)
    expect(walk.findings).toEqual([])
    const index = walk.index
    if (!index) {
        throw new Error('no index')
    }
    const files = new Map<string, Uint8Array>()
    const methods = new Map<string, number>()
    const centralOrder: string[] = []
    const offsets: { name: string, offset: number }[] = []
    for (let i = 0; i < index.count; i++) {
        const entry = index.entry(i)
        const parts: Uint8Array[] = []
        const read = await readEntry(source, index, i, (chunk) => {
            parts.push(chunk.slice())
        })
        expect(read.ok).toBe(true)
        files.set(entry.name, concat(parts))
        methods.set(entry.name, entry.method)
        centralOrder.push(entry.name)
        offsets.push({ name: entry.name, offset: entry.offset })
    }
    offsets.sort((a, b) => a.offset - b.offset)
    return { files, localOrder: offsets.map((o) => o.name), centralOrder, methods }
}

function manifestOf(opened: Opened): ReturnType<typeof JSON.parse> {
    return JSON.parse(decoder.decode(opened.files.get('manifest.json')))
}

function group(name: string): number {
    if (name === 'mimetype') {
        return 0
    }
    if (name === 'manifest.json') {
        return 5
    }
    const groups: Record<string, number> = { u: 1, s: 2, i: 3, a: 4 }
    return groups[name[0]] ?? -1
}

/** The side sections written even with no lines: every one but the two that are written only with lines. */
const STORE_SIDE_IDS = SIDE_SECTION_IDS.filter((id) => id !== CONNECTION_KEYS_ID && id !== VECTORS_ID)

const F64: SideTagCodec = {
    tag: 'f64',
    encode: (value) => {
        if (typeof value !== 'number') {
            return null
        }
        const out = new Uint8Array(8)
        new DataView(out.buffer).setFloat64(0, value, true)
        return out
    },
    decode: (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getFloat64(0, true),
}

function inlayRecord(over: Partial<InlayRecord> = {}): InlayRecord {
    return { v: 1, repr: 'blob', mime: 'image/png', len: 8, body: 'inlays/b-x.0123456789abcdef', fields: { name: 'one.png' }, ...over }
}

function standardInput(): Partial<RtbWriteInput> {
    return {
        store2: {
            units: iterate([
                { tail: 'tail-a', frame: encodeFrame(UNIT_TYPE.shard, encoder.encode('shard-one')) },
                { tail: 'tail-b', frame: encodeFrame(UNIT_TYPE.lore, encoder.encode('lore-one')) },
                { tail: 'tail-c', frame: encodeFrame(UNIT_TYPE.shard, encoder.encode('shard-two')) },
            ]),
            root: ['tail-a', 41, 99],
            req: ['chat-alt'],
            refs: [...V1_REF_STRINGS].slice(0, 6),
        },
        assets: iterate([
            { key: 'Foo.png', size: 9, body: bodyOf('png-bytes') },
            { key: 'dir/x y', size: 3, body: bodyOf('abc') },
        ]),
        inlays: iterate([
            { id: 'inl-1', record: inlayRecord({ repr: 'blob', len: 8 }), body: bodyOf('body-one') },
            { id: 'inl-2', record: inlayRecord({ repr: 'string', mime: 'text/plain', len: 5, fields: { k: [1] } }), body: bodyOf('hello') },
            { id: 'inl-3', record: inlayRecord({ repr: 'string16', mime: 'text/plain', len: 4 }), body: bodyOf(Uint8Array.of(1, 0, 2, 0)) },
        ]),
        sides: {
            'side.iris': { records: iterate<SideRecord>([{ key: 'a', value: { x: 1 } }, { key: 'b', value: 'two' }]) },
            'side.google-search': { records: iterate<SideRecord>([{ key: 'neg', value: -0 }]) },
            'side.hypa-vector': { unreadable: true },
        },
        sideTags: [F64],
    }
}

describe('writeRtb with empty stores (T-asm, T40w, T10w, T-sew)', () => {
    test('the three reserved rows and the eight store-backed side sections are written, each side as one 0-byte deflated data.jsonl, and the connection keys section is not', async () => {
        const { bytes } = await write()
        const opened = await open(bytes)
        const manifest = manifestOf(opened)
        expect(manifest.sections.map((row: { id: string }) => row.id)).toEqual(['store2', 'assets', 'inlays', ...STORE_SIDE_IDS])
        const byId = new Map<string, Record<string, unknown>>(manifest.sections.map((row: { id: string }) => [row.id, row]))
        for (const id of ['store2', 'assets', 'inlays']) {
            expect(byId.get(id)).toMatchObject({ v: 1, required: true, entries: 0, bytes: 0 })
        }
        for (const id of STORE_SIDE_IDS) {
            expect(byId.get(id)).toMatchObject({ v: 1, required: false, entries: 1, bytes: 0, prefix: `s/${id.slice(5)}/` })
            const name = `s/${id.slice(5)}/data.jsonl`
            expect(opened.methods.get(name)).toBe(8)
            expect(opened.files.get(name)?.length).toBe(0)
        }
    })

    // T22 writer part and T23 (guard of the new rule: the row exists only with lines)
    test('the connection keys section is written only when it has lines, as {k, j:{e, p}} in the order given', async () => {
        const lines: SideRecord[] = [{ key: 'conn-1', value: { e: 'SYNTH-ENV-1', p: 'SYNTH-PLAIN-1' } }, { key: 'conn-2', value: { e: 'SYNTH-ENV-2', p: 'SYNTH-PLAIN-2' } }]
        const { bytes } = await write({ sides: { [CONNECTION_KEYS_ID]: { records: iterate(lines) } } })
        const opened = await open(bytes)
        const manifest = manifestOf(opened)
        expect(manifest.sections.find((row: { id: string }) => row.id === CONNECTION_KEYS_ID)).toMatchObject({ v: 1, required: false, entries: 1, prefix: 's/connection-keys/' })
        const text = decoder.decode(opened.files.get('s/connection-keys/data.jsonl'))
        expect(text.trimEnd().split('\n').map((line) => JSON.parse(line))).toEqual([
            { k: 'conn-1', j: { e: 'SYNTH-ENV-1', p: 'SYNTH-PLAIN-1' } },
            { k: 'conn-2', j: { e: 'SYNTH-ENV-2', p: 'SYNTH-PLAIN-2' } },
        ])
    })

    test('a connection keys section with no lines, or no input, leaves no row, no entry and no manifest mention', async () => {
        const absent = await open((await write()).bytes)
        const empty = await open((await write({ sides: { [CONNECTION_KEYS_ID]: { records: iterate<SideRecord>([]) } } })).bytes)
        for (const opened of [absent, empty]) {
            expect(manifestOf(opened).sections.map((row: { id: string }) => row.id)).not.toContain(CONNECTION_KEYS_ID)
            expect([...opened.files.keys()].some((name) => name.startsWith('s/connection-keys/'))).toBe(false)
            expect(JSON.stringify(manifestOf(opened))).not.toContain('connection-keys')
        }
        // identical to a file written with no sides at all, apart from nothing: byte-identical
        const none = (await write()).bytes
        const emptyBytes = (await write({ sides: { [CONNECTION_KEYS_ID]: { records: iterate<SideRecord>([]) } } })).bytes
        expect(Buffer.from(emptyBytes).equals(Buffer.from(none))).toBe(true)
    })

    // G1b: a file with no vectors input, or an input with no lines, is byte-identical to one written before the row existed.
    test('a vectors section with no lines, or no input, leaves no row, no entry and no manifest mention and the bytes are those of a file with no sides', async () => {
        const none = (await write()).bytes
        const empty = (await write({ sides: { [VECTORS_ID]: { records: iterate<SideRecord>([]) } } })).bytes
        expect(Buffer.from(empty).equals(Buffer.from(none))).toBe(true)
        for (const bytes of [none, empty]) {
            const opened = await open(bytes)
            expect(manifestOf(opened).sections.map((row: { id: string }) => row.id)).not.toContain(VECTORS_ID)
            expect([...opened.files.keys()].some((name) => name.startsWith('s/chromemory-vectors/'))).toBe(false)
            expect(JSON.stringify(manifestOf(opened))).not.toContain('chromemory-vectors')
        }
    })

    test('a vectors section with lines is the last side row, one entry, and an unreadable one is named omitted', async () => {
        const lines: SideRecord[] = [{ key: 'seg/c1', value: await prepareSideValue(Uint8Array.of(1, 2, 3)) }, { key: 'seg/head', value: await prepareSideValue(Uint8Array.of(4)) }]
        const written = await open((await write({ sides: { [VECTORS_ID]: { records: iterate(lines) } }, sideTags: RTB_SIDE_TAGS })).bytes)
        const rows = manifestOf(written).sections as { id: string, prefix: string, entries: number, required: boolean }[]
        expect(rows.at(-1)).toMatchObject({ id: VECTORS_ID, prefix: 's/chromemory-vectors/', entries: 1, required: false })
        expect(written.files.get('s/chromemory-vectors/data.jsonl')?.length).toBeGreaterThan(0)

        const unreadable = await open((await write({ sides: { [VECTORS_ID]: { unreadable: true } } })).bytes)
        expect(manifestOf(unreadable).sections.map((row: { id: string }) => row.id)).not.toContain(VECTORS_ID)
        expect(manifestOf(unreadable).omitted).toContainEqual({ kind: 'side', name: VECTORS_ID, reason: 'unreadable' })
    })

    test('the file classifies ok with an empty notice', async () => {
        const { bytes } = await write()
        const classified = await classifyRtb(rangeSourceOfBytes(bytes))
        expect(classified.kind).toBe('ok')
        expect(classified.kind === 'ok' && classified.notice).toEqual({ unknownOptionalRows: [], outsideEntryCount: 0 })
    })

    test('the manifest parses with the reader and carries the injected clock, snapshot and source fields', async () => {
        const { bytes, result } = await write()
        const opened = await open(bytes)
        const parsed = parseManifest(opened.files.get('manifest.json') ?? new Uint8Array(0))
        expect(parsed.kind).toBe('ok')
        if (parsed.kind !== 'ok') {
            return
        }
        expect(parsed.manifest.rtb).toBe(1)
        expect(parsed.manifest.createdAt).toBe(CREATED)
        expect(parsed.manifest.snapshot.id).toMatch(new RegExp(`^[${KEY_ALPHABET}]{26}$`))
        expect(parsed.manifest.snapshot.id).toBe(result.snapshotId)
        expect(parsed.manifest.snapshot.parent).toBeNull()
        expect(parsed.manifest.snapshot.lineage).toEqual([])
        expect(parsed.manifest.source).toEqual({ device: { label: 'pc', platform: 'web' }, committedAt: CREATED - 1000, unsavedExcluded: false })
        expect(parsed.manifest.writer).toEqual({ app: 'risutanium', version: '1.0.0', build: 'test' })
        expect(parseZip(bytesSource(bytes)).entries[0].dosDate >> 9).toBe(2024 - 1980)
    })

    test('a lineage longer than 32 is cut to the 32 newest, and a parent is written', async () => {
        const ids = Array.from({ length: 40 }, (_, i) => `${KEY_ALPHABET[i % 32]}`.repeat(26))
        const { bytes } = await write({ snapshot: { parent: ids[0], lineage: ids } })
        const manifest = manifestOf(await open(bytes))
        expect(manifest.snapshot.parent).toBe(ids[0])
        expect(manifest.snapshot.lineage).toEqual(ids.slice(0, 32))
    })
})

describe('writeRtb with content (T-asm, T24w, T20, T-refsw)', () => {
    test('the local order is mimetype, u/, s/, i/, a/, manifest.json and the manifest is first in the central directory', async () => {
        const { bytes } = await write(standardInput())
        const opened = await open(bytes)
        expect(opened.localOrder[0]).toBe('mimetype')
        expect(opened.localOrder[opened.localOrder.length - 1]).toBe('manifest.json')
        const groups = opened.localOrder.map(group)
        expect(groups).toEqual([...groups].sort((a, b) => a - b))
        expect(groups).not.toContain(-1)
        expect(new Set(groups).size).toBe(6)
        expect(opened.centralOrder[0]).toBe('manifest.json')
    })

    test('methods: mimetype, a/ and i/*.body are stored; the manifest, u/, s/ and i/*.meta are deflated', async () => {
        const { bytes } = await write(standardInput())
        const opened = await open(bytes)
        for (const [name, method] of opened.methods) {
            const stored = name === 'mimetype' || name.startsWith('a/') || name.endsWith('.body')
            expect(method, name).toBe(stored ? 0 : 8)
        }
    })

    test('the file classifies ok and the manifest counts equal what is in the file', async () => {
        const { bytes } = await write(standardInput())
        const classified = await classifyRtb(rangeSourceOfBytes(bytes))
        expect(classified.kind).toBe('ok')
        const opened = await open(bytes)
        const manifest = manifestOf(opened)
        for (const row of manifest.sections as { prefix: string, entries: number, bytes: number }[]) {
            const own = [...opened.files].filter(([name]) => name.startsWith(row.prefix))
            expect(row.entries, row.prefix).toBe(own.length)
            expect(row.bytes, row.prefix).toBe(own.reduce((sum, [, data]) => sum + data.length, 0))
        }
    })

    test('store2: units are grouped by frame type into canonical blocks, and the row counts blocks and units', async () => {
        const { bytes } = await write(standardInput())
        const opened = await open(bytes)
        const names = [...opened.files.keys()].filter((name) => name.startsWith('u/'))
        expect(names.sort()).toEqual([`u/${UNIT_TYPE.shard}/0.blk`, `u/${UNIT_TYPE.lore}/0.blk`].sort())
        names.forEach((name) => expect(parseStoreBlockName(name)).not.toBeNull())
        const shard = decodeBlock(opened.files.get(`u/${UNIT_TYPE.shard}/0.blk`) ?? new Uint8Array(0))
        expect(shard.kind === 'ok' && shard.units.map((u) => u.tail)).toEqual(['tail-a', 'tail-c'])
        const manifest = manifestOf(opened)
        const store2 = manifest.sections.find((row: { id: string }) => row.id === 'store2')
        expect(store2.entries).toBe(2)
        expect(store2.meta).toEqual({
            root: ['tail-a', 41, 99],
            req: ['chat-alt'],
            frameFmt: 1,
            units: 3,
            refs: [...new Set([...V1_REF_STRINGS].slice(0, 6))].sort(),
        })
    })

    test('assets: a/ plus the escaped key, stored, with the bytes given', async () => {
        const { bytes } = await write(standardInput())
        const opened = await open(bytes)
        expect(decoder.decode(opened.files.get('a/%46oo.png'))).toBe('png-bytes')
        expect(decoder.decode(opened.files.get('a/dir%2Fx%20y'))).toBe('abc')
    })

    test('inlays: a deflated meta without body, a stored body, and the pair is canonical and sized', async () => {
        const { bytes } = await write(standardInput())
        const opened = await open(bytes)
        const infos = [...opened.files].filter(([name]) => name.startsWith('i/')).map(([name, data]) => ({ name, size: data.length }))
        const pairing = pairInlayEntries(infos)
        expect(pairing.kind).toBe('ok')
        if (pairing.kind !== 'ok') {
            return
        }
        expect(pairing.pairs.map((p) => p.id).sort()).toEqual(['inl-1', 'inl-2', 'inl-3'])
        const expected: Record<string, InlayRecord> = {
            'inl-1': inlayRecord({ repr: 'blob', len: 8 }),
            'inl-2': inlayRecord({ repr: 'string', mime: 'text/plain', len: 5, fields: { k: [1] } }),
            'inl-3': inlayRecord({ repr: 'string16', mime: 'text/plain', len: 4 }),
        }
        for (const pair of pairing.pairs) {
            const meta = decodeInlayMeta(opened.files.get(pair.metaName) ?? new Uint8Array(0), pair.bodySize)
            expect(meta.kind).toBe('ok')
            const want = expected[pair.id]
            expect(meta.kind === 'ok' && meta.meta).toEqual({ v: 1, repr: want.repr, mime: want.mime, len: want.len, fields: want.fields, unknown: {} })
        }
        expect(decoder.decode(opened.files.get('i/inl-1.body'))).toBe('body-one')
    })

    test('side sections: records are written as lines, an unreadable store is omitted with its row left out, the rest are empty', async () => {
        const { bytes } = await write(standardInput())
        const opened = await open(bytes)
        const manifest = manifestOf(opened)
        const ids = manifest.sections.map((row: { id: string }) => row.id)
        expect(ids).not.toContain('side.hypa-vector')
        expect(ids).toContain('side.ui-prefs')
        expect(manifest.omitted).toEqual([{ kind: 'side', name: 'side.hypa-vector', reason: 'unreadable' }])
        const iris = decodeSideLines(opened.files.get('s/iris/data.jsonl') ?? new Uint8Array(0), [F64])
        expect(iris.kind === 'ok' && iris.values).toEqual([{ key: 'a', value: { x: 1 } }, { key: 'b', value: 'two' }])
        const search = decodeSideLines(opened.files.get('s/google-search/data.jsonl') ?? new Uint8Array(0), [F64])
        expect(search.kind === 'ok' && Object.is(search.values[0].value, -0)).toBe(true)
        expect(opened.files.has('s/hypa-vector/data.jsonl')).toBe(false)
    })

    test('meta.refs is written sorted by the default string order and without repeats', async () => {
        const pool = V1_REF_STRINGS.filter((text) => text.startsWith('2:') || text.startsWith('10:') || text.startsWith('9:') || text.startsWith('15:'))
        expect(pool.length).toBeGreaterThan(3)
        const refs = [...pool].reverse().concat(pool[0], pool[1])
        const { bytes } = await write({ store2: { units: iterate([]), root: ['t', 1, 2], req: [], refs } })
        const written: string[] = manifestOf(await open(bytes)).sections[0].meta.refs
        expect(new Set(written)).toEqual(new Set(pool))
        expect(written.length).toBe(pool.length)
        for (let i = 1; i < written.length; i++) {
            expect(written[i - 1] < written[i]).toBe(true)
        }
        expect(written.indexOf(pool.find((t) => t.startsWith('10:')) as string)).toBeLessThan(written.indexOf(pool.find((t) => t.startsWith('2:')) as string))
    })

    test('a refs string that is malformed or that the table lacks, or an unknown req token, fails the export', async () => {
        for (const refs of [['02:x'], ['999:path'], ['9:no.such.path'], ['x']]) {
            await expect(write({ store2: { units: iterate([]), root: ['t', 1, 2], req: [], refs } })).rejects.toThrow()
        }
        await expect(write({ store2: { units: iterate([]), root: ['t', 1, 2], req: ['future-token'], refs: [] } })).rejects.toThrow()
    })
})

describe('writeRtb names and omissions (T24w)', () => {
    test('a name of 1,024 bytes is written and a name of 1,025 bytes goes to omitted with reason name', async () => {
        const fits = 'k'.repeat(1022)
        const tooLong = 'k'.repeat(1023)
        const { bytes } = await write({
            assets: iterate([
                { key: fits, size: 1, body: bodyOf('x') },
                { key: tooLong, size: 1, body: mustNotRun() },
                { key: 'ok', size: 1, body: bodyOf('y') },
            ]),
        })
        const opened = await open(bytes)
        expect(opened.files.has(`a/${fits}`)).toBe(true)
        expect(opened.files.has(`a/${tooLong}`)).toBe(false)
        const manifest = manifestOf(opened)
        expect(manifest.omitted).toEqual([{ kind: 'asset', name: tooLong, reason: 'name' }])
        expect(manifest.sections.find((row: { id: string }) => row.id === 'assets').entries).toBe(2)
        expect((await classifyRtb(rangeSourceOfBytes(bytes))).kind).toBe('ok')
    })

    test('an inlay id with no store key and an asset key that is not well-formed text are omitted by name', async () => {
        const longId = 'x'.repeat(300)
        const { bytes } = await write({
            inlays: iterate([{ id: longId, record: inlayRecord(), body: mustNotRun() }]),
            assets: iterate([{ key: 'bad\uD800key', size: 1, body: mustNotRun() }, { key: '', size: 1, body: mustNotRun() }]),
        })
        const manifest = manifestOf(await open(bytes))
        expect(manifest.omitted).toEqual([
            { kind: 'inlay', name: longId, reason: 'name' },
            { kind: 'asset', name: 'bad\uD800key', reason: 'name' },
            { kind: 'asset', name: '', reason: 'name' },
        ])
        expect((await classifyRtb(rangeSourceOfBytes(bytes))).kind).toBe('ok')
    })

    test('omitted entries from the caller come first, then the writer\'s, in the order met', async () => {
        const caller = [{ kind: 'unit', name: 'tail-x', reason: 'damaged' }]
        const { bytes } = await write({
            omitted: caller,
            sides: { 'side.iris': { unreadable: true } },
            assets: iterate([{ key: 'k'.repeat(2000), size: 1, body: mustNotRun() }]),
        })
        expect(manifestOf(await open(bytes)).omitted).toEqual([
            caller[0],
            { kind: 'side', name: 'side.iris', reason: 'unreadable' },
            { kind: 'asset', name: 'k'.repeat(2000), reason: 'name' },
        ])
    })
})

describe('writeRtb inlay record version (T20v)', () => {
    test('an input record carrying v 2 fails the export with an error naming its inlay id', async () => {
        const wrongVersion: number = 2
        const odd = { ...inlayRecord(), v: wrongVersion } as unknown as InlayRecord
        await expect(write({ inlays: iterate([{ id: 'the-odd-inlay', record: odd, body: bodyOf('body-one') }]) })).rejects.toThrow(/the-odd-inlay/)
    })

    test('a record with v 1 is written with meta v 1', async () => {
        const { bytes } = await write({ inlays: iterate([{ id: 'fine', record: inlayRecord(), body: bodyOf('body-one') }]) })
        const opened = await open(bytes)
        expect(JSON.parse(decoder.decode(opened.files.get('i/fine.meta'))).v).toBe(1)
    })

    test('a body that does not have the record\'s len fails the export, longer or shorter', async () => {
        await expect(write({ inlays: iterate([{ id: 'a', record: inlayRecord({ len: 8 }), body: bodyOf('body-one-and-more') }]) })).rejects.toThrow()
        await expect(write({ inlays: iterate([{ id: 'a', record: inlayRecord({ len: 8 }), body: bodyOf('short') }]) })).rejects.toThrow()
    })
})

describe('writeRtb self-check and caps (T-asm, T-mcap)', () => {
    test('a duplicate input fails at finish and no directory is written', async () => {
        const sink = new SegmentSink()
        await expect(writeRtb(baseInput(sink, {
            assets: iterate([{ key: 'dup', size: 1, body: bodyOf('a') }, { key: 'dup', size: 1, body: bodyOf('b') }]),
        }))).rejects.toThrow(/duplicate/)
        const tail = sink.length >= 22 ? sink.read(sink.length - 22, 4) : new Uint8Array(4)
        expect(Array.from(tail)).not.toEqual([0x50, 0x4B, 0x05, 0x06])
    })

    test('two inlays with one id fail at finish too', async () => {
        await expect(write({
            inlays: iterate([
                { id: 'same', record: inlayRecord(), body: bodyOf('body-one') },
                { id: 'same', record: inlayRecord(), body: bodyOf('body-one') },
            ]),
        })).rejects.toThrow(/duplicate/)
    })

    test('a manifest over the cap fails the export before the manifest or the directory is written', async () => {
        const first = await write()
        const exact = first.result.manifestBytes
        const ok = await write({ manifestCap: exact })
        expect(ok.result.manifestBytes).toBe(exact)

        const sink = new SegmentSink()
        await expect(writeRtb(baseInput(sink, { manifestCap: exact - 1 }))).rejects.toThrow(/manifest/)
        const everything = sink.toBytes()
        expect(decoder.decode(everything)).not.toContain('manifest.json')
        expect(Array.from(everything.subarray(everything.length - 22, everything.length - 18))).not.toEqual([0x50, 0x4B, 0x05, 0x06])
    })

    test('an omitted list that pushes the manifest over the cap fails the export', async () => {
        const omitted = Array.from({ length: 50 }, (_, i) => ({ kind: 'unit', name: `tail-${i}`, reason: 'damaged' }))
        await expect(write({ omitted, manifestCap: 1500 })).rejects.toThrow(/manifest/)
    })

    test('an unknown side id in the input is refused', async () => {
        await expect(write({ sides: { 'side.nope': { records: iterate<SideRecord>([]) } } })).rejects.toThrow()
    })

    test('a side value no codec can write fails the export and names the key', async () => {
        await expect(write({ sides: { 'side.iris': { records: iterate<SideRecord>([{ key: 'broken-key', value: undefined }]) } } })).rejects.toThrow(/broken-key/)
    })

    test('a unit tail used twice fails the export', async () => {
        const frame = encodeFrame(UNIT_TYPE.shard, encoder.encode('x'))
        await expect(write({ store2: { units: iterate([{ tail: 'same', frame }, { tail: 'same', frame }]), root: ['t', 1, 2], req: [], refs: [] } })).rejects.toThrow(/same/)
    })
})

describe('writeRtb entry forms', () => {
    test('a body above the buffer limit is a descriptor entry and a smaller one is not; the file still classifies ok', async () => {
        const big = 'z'.repeat(5000)
        const lines: SideRecord[] = Array.from({ length: 200 }, (_, i) => ({ key: `key-${i}`, value: { n: i, pad: 'p'.repeat(20) } }))
        const { bytes } = await write({
            bufferLimit: 1024,
            assets: iterate([{ key: 'big', size: big.length, body: bodyOf(big) }, { key: 'small', size: 3, body: bodyOf('abc') }]),
            sides: {
                'side.iris': { records: iterate(lines) },
                'side.ui-prefs': { records: iterate<SideRecord>([{ key: 'a', value: 1 }]) },
            },
        })
        const zip = parseZip(bytesSource(bytes))
        const flagsOf = (name: string) => zip.entries.find((entry) => entry.name === name)?.flags ?? -1
        expect(flagsOf('a/big') & 8).toBe(8)
        expect(flagsOf('a/small') & 8).toBe(0)
        expect(flagsOf('s/iris/data.jsonl') & 8).toBe(8)
        expect(flagsOf('s/ui-prefs/data.jsonl') & 8).toBe(0)
        const opened = await open(bytes)
        const iris = decodeSideLines(opened.files.get('s/iris/data.jsonl') ?? new Uint8Array(0), [])
        expect(iris.kind === 'ok' && iris.values.length).toBe(200)
        expect((await classifyRtb(rangeSourceOfBytes(bytes))).kind).toBe('ok')
    })

    test('a side section above the buffer limit is written while its records are still being read', async () => {
        const events: string[] = []
        async function* records(): AsyncGenerator<SideRecord> {
            for (let i = 0; i < 100; i++) {
                events.push('pull')
                yield { key: `key-${i}`, value: { n: i, pad: 'p'.repeat(40) } }
            }
        }
        const sink = new SegmentSink()
        const watched = {
            write: (chunk: Uint8Array) => {
                events.push('write')
                sink.write(chunk)
            },
        }
        await writeRtb(baseInput(sink, { sink: watched, bufferLimit: 1024, sides: { 'side.iris': { records: records() } } }))
        const firstPull = events.indexOf('pull')
        const lastPull = events.lastIndexOf('pull')
        expect(events.slice(firstPull, lastPull).includes('write')).toBe(true)
    })

    test('the same input written twice gives the same bytes', async () => {
        const first = await write(standardInput())
        const second = await write(standardInput())
        expect(Array.from(first.bytes)).toEqual(Array.from(second.bytes))
    })

    test('eager byte pin: a fixed eager input hashes to the digest the pre-deferral writer produced (compatibility guard)', async () => {
        const { bytes } = await write({
            ...standardInput(),
            omitted: [{ kind: 'unit', name: 'tail-x', reason: 'damaged' }],
        })
        expect(createHash('sha256').update(bytes).digest('hex')).toBe('cff92dd729a888680af387c3515fa8af5d1c1f4ad1b49070404b1bf7086edbf1')
    })
})

/** The entry name of a local file header chunk, or null for any other chunk. */
function localHeaderName(chunk: Uint8Array): string | null {
    if (chunk.length < 30 || chunk[0] !== 0x50 || chunk[1] !== 0x4b || chunk[2] !== 3 || chunk[3] !== 4) {
        return null
    }
    const nameLength = chunk[26] | (chunk[27] << 8)
    return decoder.decode(chunk.subarray(30, 30 + nameLength))
}

interface WatchedWrite {
    sink: SegmentSink
    /** Local header names, in the order written. */
    headers: string[]
    events: string[]
}

function watchedSink(): WatchedWrite {
    const sink = new SegmentSink()
    const headers: string[] = []
    const events: string[] = []
    const plainWrite = sink.write.bind(sink)
    sink.write = (chunk: Uint8Array) => {
        const name = localHeaderName(chunk)
        if (name !== null) {
            headers.push(name)
            events.push(`header:${name}`)
        }
        plainWrite(chunk)
    }
    return { sink, headers, events }
}

const DEFERRED_UNITS = [
    { tail: 'tail-a', frame: encodeFrame(UNIT_TYPE.shard, encoder.encode('shard-one')) },
    { tail: 'tail-b', frame: encodeFrame(UNIT_TYPE.lore, encoder.encode('lore-one')) },
]

describe('writeRtb deferred store2 input and late source (T-S8-6)', () => {
    function deferred(events: string[], over: Partial<{ refs: string[], req: string[], units: number, omitted: { kind: string, name: string, reason: string }[] }> = {}) {
        async function* units(): AsyncGenerator<(typeof DEFERRED_UNITS)[number]> {
            for (const unit of DEFERRED_UNITS) {
                events.push('unit')
                yield unit
            }
        }
        const calls = { summary: 0 }
        return {
            calls,
            store2: {
                units: units(),
                summary: () => {
                    calls.summary++
                    events.push('summary')
                    return {
                        root: ['tail-a', 41, 99] as const,
                        req: over.req ?? ['chat-alt'],
                        refs: over.refs ?? [...V1_REF_STRINGS].slice(0, 3),
                        units: over.units ?? DEFERRED_UNITS.length,
                        omitted: over.omitted ?? [],
                    }
                },
            },
        }
    }

    test('summary is called once, after the last unit and before the first s/ entry, and its values fill the store2 row', async () => {
        const watch = watchedSink()
        const input = deferred(watch.events, { refs: [...V1_REF_STRINGS].slice(0, 3).reverse() })
        const result = await writeRtb(baseInput(watch.sink, { store2: input.store2 }))
        expect(input.calls.summary).toBe(1)
        const at = watch.events.indexOf('summary')
        expect(at).toBeGreaterThan(watch.events.lastIndexOf('unit'))
        const lastBlock = watch.events.map((e) => e.startsWith('header:u/')).lastIndexOf(true)
        expect(at).toBeGreaterThan(lastBlock)
        expect(at).toBeLessThan(watch.events.findIndex((e) => e.startsWith('header:s/')))
        const row = result.manifest.sections.find((s) => s.id === 'store2')
        expect(row?.meta).toMatchObject({ root: ['tail-a', 41, 99], req: ['chat-alt'], units: 2 })
        expect(row?.meta?.refs).toEqual([...V1_REF_STRINGS].slice(0, 3).sort())
        expect((await classifyRtb(rangeSourceOfBytes(watch.sink.toBytes()))).kind).toBe('ok')
    })

    test('a summary with unknown refs or req tokens fails the export before any s/ entry', async () => {
        for (const over of [{ refs: ['nope:x'] }, { req: ['not-a-token'] }]) {
            const watch = watchedSink()
            const input = deferred(watch.events, over)
            await expect(writeRtb(baseInput(watch.sink, { store2: input.store2 }))).rejects.toThrow(RangeError)
            expect(watch.headers.some((name) => name.startsWith('s/'))).toBe(false)
        }
    })

    test('a summary whose unit count differs from what the writer counted fails the export', async () => {
        const watch = watchedSink()
        const input = deferred(watch.events, { units: 3 })
        await expect(writeRtb(baseInput(watch.sink, { store2: input.store2 }))).rejects.toThrow(/counts 3 units, 2 were written/)
    })

    test('late is called once, at the manifest, after the last a/ entry; its source replaces the input and its omissions sit between the summary units and the writer\'s own', async () => {
        const watch = watchedSink()
        const input = deferred(watch.events, { omitted: [{ kind: 'unit', name: 'tail-u', reason: 'damaged' }] })
        const lateList: { kind: string, name: string, reason: string }[] = []
        const lateCalls: { headersSeen: string[] }[] = []
        async function* assets(): AsyncGenerator<{ key: string, size: number, body: AsyncGenerator<Uint8Array> }> {
            yield { key: 'k'.repeat(2000), size: 1, body: mustNotRun() }
            lateList.push({ kind: 'asset', name: 'gone', reason: 'unreadable' })
            yield { key: 'ok.png', size: 3, body: bodyOf('abc') as AsyncGenerator<Uint8Array> }
        }
        const lateSource = { device: { label: 'Late device', platform: 'node' }, committedAt: 12345, unsavedExcluded: true }
        const { source: _unused, ...rest } = baseInput(watch.sink)
        const result = await writeRtb({
            ...rest,
            store2: input.store2,
            omitted: [{ kind: 'unit', name: 'tail-x', reason: 'damaged' }],
            sides: { 'side.iris': { unreadable: true } },
            assets: assets(),
            late: () => {
                lateCalls.push({ headersSeen: [...watch.headers] })
                return { source: lateSource, omitted: [...lateList] }
            },
        })
        expect(lateCalls).toHaveLength(1)
        expect(lateCalls[0].headersSeen.at(-1)?.startsWith('a/')).toBe(true)
        expect(lateCalls[0].headersSeen).not.toContain('manifest.json')
        expect(result.manifest.source).toEqual(lateSource)
        expect(result.manifest.omitted).toEqual([
            { kind: 'unit', name: 'tail-x', reason: 'damaged' },
            { kind: 'unit', name: 'tail-u', reason: 'damaged' },
            { kind: 'asset', name: 'gone', reason: 'unreadable' },
            { kind: 'side', name: 'side.iris', reason: 'unreadable' },
            { kind: 'asset', name: 'k'.repeat(2000), reason: 'name' },
        ])
    })
})

describe('writeRtb and writeSettingsRtb stream descriptor-form deflate through the worker seam (#1786)', () => {
    const BLOCK_MIN = 256 * 1024
    let fake: FakeBlockController | null = null
    let handle: BlockDeflaterHandle | null = null

    afterEach(() => {
        handle?.terminate()
        handle = null
        fake?.uninstall()
        fake = null
        deflateProbe.inWorker = () => false
        deflateProbe.pushes.length = 0
    })

    function withWorker(): BlockDeflaterHandle {
        fake = installFakeBlockWorker()
        const installed = fake
        deflateProbe.inWorker = () => installed.inWorker()
        handle = createBlockDeflater({})
        return handle
    }

    const mainBig = () => deflateProbe.pushes.filter((push) => !push.inWorker && push.size >= BLOCK_MIN)

    /** Seeded printable text that compresses but is not constant. */
    function lorem(length: number, seed: number): string {
        const words = ['alpha', 'beta', 'gamma', 'delta', 'iris', 'lorem', 'ipsum', 'dolor']
        let state = seed
        let text = ''
        while (text.length < length) {
            state = (Math.imul(state, 1664525) + 1013904223) >>> 0
            text += `${words[state >>> 29]} `
        }
        return text.slice(0, length)
    }

    const irisRecords = (): SideRecord[] => Array.from({ length: 24 }, (_, i) => ({ key: `k${i}`, value: lorem(128 * 1024, i + 1) }))

    test('R-W a store2 block over the buffer limit streams in the worker and the bytes equal the file without the seam', async () => {
        const units = () => iterate([{ tail: 'tail-big', frame: encodeFrame(UNIT_TYPE.shard, encoder.encode(lorem(300 * 1024, 7))) }])
        const store2 = (): RtbWriteInput['store2'] => ({ units: units(), root: ['tail-big', 40, 7], req: [], refs: [] })
        const plain = await write({ bufferLimit: 1024, store2: store2() })
        const worker = withWorker()
        deflateProbe.pushes.length = 0
        const seamed = await write({ bufferLimit: 1024, store2: store2(), streamDeflate: worker.stream })
        expect(mainBig()).toEqual([])
        expect(fake?.streamJobs()).toBeGreaterThanOrEqual(1)
        expect(Buffer.from(seamed.bytes).equals(Buffer.from(plain.bytes))).toBe(true)
    })

    test('R-S a side section spill streams in the worker within the round-trip bound and the bytes equal the file without the seam', async () => {
        const plain = await write({ bufferLimit: 64 * 1024, sides: { 'side.iris': { records: iterate(irisRecords()) } } })
        const worker = withWorker()
        deflateProbe.pushes.length = 0
        const seamed = await write({ bufferLimit: 64 * 1024, sides: { 'side.iris': { records: iterate(irisRecords()) } }, streamDeflate: worker.stream })
        expect(mainBig()).toEqual([])
        const posts = fake?.streamPosts ?? []
        const posted = posts.reduce((sum, post) => sum + post.length, 0)
        expect(posts.length).toBeGreaterThanOrEqual(2)
        expect(posts.length).toBeLessThanOrEqual(Math.ceil(posted / (1024 * 1024)) + 1)
        expect(Buffer.from(seamed.bytes).equals(Buffer.from(plain.bytes))).toBe(true)
        expect((await classifyRtb(rangeSourceOfBytes(seamed.bytes))).kind).toBe('ok')
    })

    test('R-T2 the settings-only writer\'s spill streams in the worker and the bytes equal the file without the seam', async () => {
        const input = (over: Partial<SettingsWriteInput>): SettingsWriteInput => ({
            sink: new SegmentSink(),
            writer: { app: 'risutanium', version: '1.0.0', build: 'test' },
            clock: () => CREATED,
            keyEnv: ENV,
            settings: irisRecords(),
            uiPrefs: irisRecords().slice(0, 12),
            source: { device: { label: 'pc', platform: 'web' }, committedAt: CREATED - 1000, unsavedExcluded: false },
            bufferLimit: 64 * 1024,
            ...over,
        })
        const plainSink = new SegmentSink()
        await writeSettingsRtb(input({ sink: plainSink }))
        const worker = withWorker()
        deflateProbe.pushes.length = 0
        const seamedSink = new SegmentSink()
        await writeSettingsRtb(input({ sink: seamedSink, streamDeflate: worker.stream }))
        expect(mainBig()).toEqual([])
        expect(fake?.streamJobs()).toBeGreaterThanOrEqual(2)
        expect(Buffer.from(seamedSink.toBytes()).equals(Buffer.from(plainSink.toBytes()))).toBe(true)
    })
})