/**
 * Re-emits a plain synthetic .rtb with every asset entry (`a/`) deflated (ZIP method 8) and a damaged twin, for the native restore
 * device rows that inflate method-8 asset entries (#2566, DV-DEF1/DV-DEF2). Input: a file made by rtbAssetsFixture.harness.ts.
 * Asset names are kept; some bodies are replaced by deterministic compressible, low-entropy or oversized bodies so the file mixes
 * compressible and incompressible assets, including some above 1 MiB. Synthetic data only, no key, no network.
 * Writes <out>/plain-mixed.rtb (the input with those bodies, assets stored), <out>/deflated.rtb, <out>/damaged.rtb (one deflated
 * asset body overwritten in the middle, sizes and CRC kept, so only the entry read fails) and <out>/hashes.json.
 * Opt-in: DEF_GENERATE=1 DEF_IN=<plain.rtb> DEF_OUT=<dir> [DEF_DAMAGE=<asset index in name order>].
 * Run: node node_modules/vitest/vitest.mjs run --config Agents/Tools/vitest.harness.config.ts Agents/Tools/save-gen/deflateRtbFixture.harness.ts
 */
// @vitest-environment node
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { inflateSync } from 'fflate'
import { describe, expect, test } from 'vitest'
import { verifyRtb } from 'src/ts/drive/rtb/rtbVerify'
import { ASSET_PREFIX } from 'src/ts/drive/rtb/assetName'
import { readDirectory, readEntry, type ZipIndex } from 'src/ts/drive/rtb/zip64Reader'
import { Zip64Writer, type ZipMethod } from 'src/ts/drive/rtb/zip64Writer'
import type { RangeSource } from 'src/ts/drive/rtb/rangeSource'
import { SegmentSink } from 'src/ts/drive/tests/rtb/segmentSink'
import { rangeSourceOfBytes } from 'src/ts/drive/tests/rtb/sparseSource'

const GENERATE = process.env.DEF_GENERATE === '1'
const MIB = 1024 * 1024
const CREATED = Date.UTC(2026, 10, 1, 12, 0, 0)
const encoder = new TextEncoder()

interface Item { name: string, method: ZipMethod, bytes: Uint8Array }

function need(name: string): string {
    const value = process.env[name]
    if (!value) throw new Error(`${name} is required`)
    return value
}

function sha256(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex')
}

/** Incompressible body: xorshift32 words, one seed gives one body. */
function randomBody(size: number, seed: number): Uint8Array {
    const words = new Uint32Array(Math.ceil(size / 4))
    let s = (Math.imul(seed ^ 0x9E3779B9, 0x85EBCA6B) >>> 0) || 1
    for (let i = 0; i < words.length; i++) { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; words[i] = s }
    return new Uint8Array(words.buffer, 0, size).slice()
}

/** Highly compressible body: repeated text lines. */
function textBody(size: number, seed: number): Uint8Array {
    const out = new Uint8Array(size)
    const line = encoder.encode(`synthetic deflate fixture line ${seed} -- the quick brown fox jumps over the lazy dog\n`)
    for (let i = 0; i < size; i++) out[i] = line[i % line.length]
    return out
}

/** Compressible run body: a 256-byte pattern repeated. */
function patternBody(size: number, seed: number): Uint8Array {
    const pattern = randomBody(256, seed)
    const out = new Uint8Array(size)
    for (let i = 0; i < size; i++) out[i] = pattern[i % 256]
    return out
}

/** Low-entropy body: random bytes masked to 4 bits, so about half compresses away. */
function lowEntropyBody(size: number, seed: number): Uint8Array {
    const out = randomBody(size, seed)
    for (let i = 0; i < size; i++) out[i] &= 0x0F
    return out
}

/** The synthetic replacement of the asset at `at` in name order, or null to keep the input's own (incompressible) body. */
function replacement(at: number, size: number): Uint8Array | null {
    if (at === 7) return textBody(3 * MIB / 2, at)
    if (at === 101) return randomBody(5 * MIB / 4, at)
    if (at === 177) return patternBody(5 * MIB / 2, at)
    switch (at % 4) {
        case 0: return textBody(size, at)
        case 2: return patternBody(size, at)
        case 3: return lowEntropyBody(size, at)
        default: return null
    }
}

async function bodyOf(source: RangeSource, index: ZipIndex, i: number): Promise<Uint8Array> {
    const parts: Uint8Array[] = []
    const read = await readEntry(source, index, i, (chunk) => { parts.push(chunk.slice()) })
    if (!read.ok) throw new Error(`the entry ${index.name(i)} does not read: ${read.finding.code} ${read.finding.detail}`)
    return concat(parts)
}

function concat(parts: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
    let at = 0
    for (const part of parts) { out.set(part, at); at += part.length }
    return out
}

/** Every entry of a file in file order, as `repackRtb` reads them. */
async function readAll(bytes: Uint8Array): Promise<Item[]> {
    const source = rangeSourceOfBytes(bytes)
    const walk = await readDirectory(source)
    if (walk.findings.length > 0 || !walk.index) throw new Error('the base file does not read')
    const index = walk.index
    const items: { item: Item, offset: number }[] = []
    for (let i = 0; i < index.count; i++) {
        const entry = index.entry(i)
        items.push({ item: { name: entry.name, method: entry.method === 0 ? 0 : 8, bytes: await bodyOf(source, index, i) }, offset: entry.offset })
    }
    return items.sort((a, b) => a.offset - b.offset).map((x) => x.item)
}

/** Re-emits `items` through the product's `Zip64Writer`, rows' `entries` and `bytes` recomputed from the entries under each prefix. */
async function emit(items: Item[]): Promise<Uint8Array> {
    const manifestAt = items.findIndex((item) => item.name === 'manifest.json')
    const manifest = JSON.parse(new TextDecoder().decode(items[manifestAt].bytes)) as Record<string, unknown>
    const rows = manifest.sections as { prefix: string, entries: number, bytes: number }[]
    for (const row of rows) {
        const under = items.filter((item) => item.name.startsWith(row.prefix))
        row.entries = under.length
        row.bytes = under.reduce((sum, item) => sum + item.bytes.length, 0)
    }
    const ordered = items.slice()
    ordered[manifestAt] = { name: 'manifest.json', method: 8, bytes: encoder.encode(JSON.stringify(manifest)) }
    const sink = new SegmentSink()
    const zip = new Zip64Writer({ sink, createdAt: CREATED })
    for (const item of ordered) await zip.addBuffered(item.name, item.method, item.bytes, item.bytes.length)
    await zip.finish({ firstCentral: 'manifest.json' })
    return sink.toBytes()
}

function u16(bytes: Uint8Array, at: number): number {
    return bytes[at] | (bytes[at + 1] << 8)
}

describe.skipIf(!GENERATE)('deflated and damaged .rtb fixtures (DEF_GENERATE=1)', () => {
    test('writes plain-mixed.rtb, deflated.rtb, damaged.rtb and hashes.json', async () => {
        const input = need('DEF_IN'), out = need('DEF_OUT')
        fs.mkdirSync(out, { recursive: true })
        const base = new Uint8Array(fs.readFileSync(input))
        const items = await readAll(base)
        const assetNames = items.filter((item) => item.name.startsWith(ASSET_PREFIX)).map((item) => item.name).sort()
        expect(assetNames.length).toBeGreaterThan(2)

        // plain-mixed: the input with chosen bodies replaced, every asset stored (method 0)
        const replaced = new Set<string>()
        const plainItems = items.map((item) => {
            if (!item.name.startsWith(ASSET_PREFIX)) return item
            const at = assetNames.indexOf(item.name)
            const body = replacement(at, item.bytes.length)
            if (body !== null) replaced.add(item.name)
            return { name: item.name, method: 0 as ZipMethod, bytes: body ?? item.bytes }
        })
        const plain = await emit(plainItems)
        const deflatedItems = plainItems.map((item) => item.name.startsWith(ASSET_PREFIX) ? { ...item, method: 8 as ZipMethod } : item)
        const deflated = await emit(deflatedItems)

        // the product's own verification and a byte-equal re-read of every asset through readEntry
        const deflatedSource = rangeSourceOfBytes(deflated)
        const verdict = await verifyRtb(deflatedSource)
        expect(verdict.kind).toBe('ok')
        const walk = await readDirectory(deflatedSource)
        expect(walk.findings.length).toBe(0)
        const index = walk.index as ZipIndex
        const plainByName = new Map(plainItems.map((item) => [item.name, item.bytes]))
        const stats: Record<string, { bytes: number, sha256: string, stored: number, method: number }> = {}
        let incompressible = 0, big = 0
        for (let i = 0; i < index.count; i++) {
            const entry = index.entry(i)
            if (!entry.name.startsWith(ASSET_PREFIX)) continue
            expect(entry.method).toBe(8)
            const body = await bodyOf(deflatedSource, index, i)
            const want = plainByName.get(entry.name) as Uint8Array
            expect(body.length).toBe(want.length)
            expect(Buffer.compare(Buffer.from(body), Buffer.from(want))).toBe(0)
            // independent check: fflate inflateSync over the raw method-8 body (local header + data)
            const local = entry.offset
            const dataStart = local + 30 + u16(deflated, local + 26) + u16(deflated, local + 28)
            const raw = inflateSync(deflated.subarray(dataStart, dataStart + entry.compressedSize))
            expect(Buffer.compare(Buffer.from(raw), Buffer.from(want))).toBe(0)
            if (entry.compressedSize >= entry.uncompressedSize) incompressible++
            if (entry.uncompressedSize > MIB) big++
            stats[entry.name] = { bytes: want.length, sha256: sha256(want), stored: entry.compressedSize, method: entry.method }
        }
        expect(big).toBeGreaterThanOrEqual(2)

        // damaged: one middle deflated asset's compressed body overwritten; central and local sizes and CRC unchanged
        const wanted = process.env.DEF_DAMAGE === undefined ? Math.floor(assetNames.length / 2) : Number(process.env.DEF_DAMAGE)
        expect(wanted).toBeGreaterThan(0)
        expect(wanted).toBeLessThan(assetNames.length - 1)
        let victim = wanted
        let damaged = deflated
        let finding = ''
        for (; victim < assetNames.length - 1; victim++) {
            const found = index.find(assetNames[victim])
            expect(found.length).toBe(1)
            const entry = index.entry(found[0])
            if (entry.compressedSize < 64 || entry.compressedSize >= entry.uncompressedSize) continue
            const dataStart = entry.offset + 30 + u16(deflated, entry.offset + 26) + u16(deflated, entry.offset + 28)
            const copy = deflated.slice()
            const mid = dataStart + Math.floor(entry.compressedSize / 2)
            for (let k = 0; k < 16; k++) copy[mid + k] ^= 0xFF
            const check = rangeSourceOfBytes(copy)
            const walked = await readDirectory(check)
            const hit = await readEntry(check, walked.index as ZipIndex, found[0], () => { })
            if (!hit.ok) { damaged = copy; finding = `${hit.finding.code}: ${hit.finding.detail}`; break }
        }
        expect(damaged).not.toBe(deflated)
        const victimName = assetNames[victim]
        // the whole-file verification the restore runs before copying must still pass; no other entry may fail
        const damagedSource = rangeSourceOfBytes(damaged)
        expect((await verifyRtb(damagedSource)).kind).toBe('ok')
        const damagedWalk = await readDirectory(damagedSource)
        expect(damagedWalk.findings.length).toBe(0)
        const failing: string[] = []
        for (let i = 0; i < (damagedWalk.index as ZipIndex).count; i++) {
            const read = await readEntry(damagedSource, damagedWalk.index as ZipIndex, i, () => { })
            if (!read.ok) failing.push(read.finding.code + ' ' + (damagedWalk.index as ZipIndex).name(i))
        }
        expect(failing).toEqual([`${finding.split(':')[0]} ${victimName}`])

        fs.writeFileSync(path.join(out, 'plain-mixed.rtb'), plain)
        fs.writeFileSync(path.join(out, 'deflated.rtb'), deflated)
        fs.writeFileSync(path.join(out, 'damaged.rtb'), damaged)
        const file = (bytes: Uint8Array) => ({ bytes: bytes.length, sha256: sha256(bytes) })
        fs.writeFileSync(path.join(out, 'hashes.json'), JSON.stringify({
            note: 'synthetic fixtures; asset sha256 is over the uncompressed bytes',
            input: file(base),
            files: { 'plain-mixed.rtb': file(plain), 'deflated.rtb': file(deflated), 'damaged.rtb': file(damaged) },
            assetCount: assetNames.length,
            replacedBodies: replaced.size,
            assetsAbove1MiB: big,
            incompressibleAssets: incompressible,
            damagedAsset: { name: victimName, index: victim, finding },
            assets: Object.fromEntries(assetNames.map((name) => [name, stats[name]])),
        }, null, 2))
    }, 30 * 60 * 1000)
})
