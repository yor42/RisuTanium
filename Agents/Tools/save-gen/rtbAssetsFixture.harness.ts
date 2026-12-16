/**
 * Synthetic .rtb with many asset entries, for restore-speed measurement (#1825). Streams through the real writeRtb into a
 * file; no real data, no key. Opt-in: RTB_GENERATE=1 RTB_ASSETS=<n> RTB_ASSET_BYTES=<min>[-<max>] RTB_OUT=<dir> RTB_SEED=<n>.
 * Run: node node_modules/vitest/vitest.mjs run --config Agents/Tools/vitest.harness.config.ts Agents/Tools/save-gen/rtbAssetsFixture.harness.ts
 */
// @vitest-environment node
import { createHash } from 'node:crypto'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { writeRtb, type AssetInput } from 'src/ts/drive/rtb/rtbWriter'
import { verifyRtb } from 'src/ts/drive/rtb/rtbVerify'
import type { RangeSource } from 'src/ts/drive/rtb/rangeSource'
import type { ZipPiece, ZipSink } from 'src/ts/drive/rtb/zip64Writer'
import { readUnit, refOfFrame, tailOfKey, UNIT_TYPE, type KeyEnv, type Manifest } from 'src/ts/storage/store2/format'
import { buildSmall, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'
import { rtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))



vi.mock('src/ts/platform', () => ({ isTauri: false, isNodeServer: false, isIOS: () => false }))
vi.mock('src/ts/globalApi.svelte', () => {
    class TauriWriter {
        touchedFile = true
        constructor(public path: string) { }
        async write(): Promise<void> { }
        async close(): Promise<void> { }
    }
    return { LocalWriter: class { }, TauriWriter, isSaveClean: () => true, moduleCommitVerdict: () => 'saved' as const, requestSaveNow: () => { } }
})
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertNormal: vi.fn(), alertNormalWait: vi.fn(), alertClear: vi.fn(), alertWait: vi.fn() }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { alertStore: writable({ type: 'none', msg: '' }), DBState: { db: {} } }
})
vi.mock('@tauri-apps/plugin-fs', () => ({ remove: vi.fn(async () => { }), writeFile: vi.fn(async () => { }), BaseDirectory: { AppData: 0 } }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined), convertFileSrc: (path: string) => path }))
vi.mock('src/ts/drive/exportModules', () => ({ ExportModuleUnreadableError: class extends Error { } }))
vi.mock('src/ts/drive/storeRestore', () => ({ saveFirst: vi.fn(async () => { }), SAVE_FIRST_BOUND_MS: 10_000 }))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => ({ modules: [] }), appVer: '0.0.0-test' }))
vi.mock('src/ts/process/files/inlayStore', () => ({
    fieldsOf: () => ({}),
    inlayBodyOf: async () => null,
    legacyInlayStore: { keys: async () => [], getItem: async () => null },
    listAppInlayKeys: async () => ({ ids: [], keys: new Set<string>() }),
    readAppInlayRecord: async () => null,
    withInlayLock: <T>(_id: string, work: () => Promise<T>) => work(),
}))
vi.mock('src/ts/storage/store/appStore', () => ({
    getAppStore: async () => { throw new Error('the page store is not part of this harness') },
    getAppStoreKind: async () => 'tauri',
    pageStoreIsOpfsTransitional: async () => false,
}))
const GENERATE = process.env.RTB_GENERATE === '1'
const KIB = 1024
const WRITE_BUFFER = 8 * 1024 * 1024
const ENV: KeyEnv = { random: (n) => Uint8Array.from({ length: n }, (_, i) => (i * 7 + 3) & 255), now: () => Date.UTC(2026, 10, 1, 12, 0, 0) }

function intEnv(name: string, fallback: number): number {
    const raw = process.env[name]
    const value = raw === undefined || raw === '' ? fallback : Number(raw)
    if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${name} must be a positive whole number`)
    return value
}
function rangeEnv(): [number, number] {
    const [lo, hi] = (process.env.RTB_ASSET_BYTES ?? '45568-136704').split('-').map(Number)
    const a = lo, b = hi ?? lo
    if (!(a >= 256 && b >= a)) throw new Error('RTB_ASSET_BYTES is MIN[-MAX], MIN >= 256')
    return [a, b]
}

/** Seeded incompressible body: xorshift32 words, so one seed and index give one body. */
function bodyOf(size: number, seed: number, index: number): Uint8Array {
    const words = new Uint32Array(Math.ceil(size / 4))
    let s = (Math.imul(seed ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(index + 1, 0xC2B2AE35)) >>> 0 || 1
    for (let i = 0; i < words.length; i++) { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; words[i] = s }
    return new Uint8Array(words.buffer, 0, size)
}
function sizeOf(i: number, seed: number, lo: number, hi: number): number {
    if (hi === lo) return lo
    const h = (Math.imul(i + 1, 0x9E3779B1) ^ seed) >>> 0
    return lo + (h % (hi - lo + 1))
}

class BufferedFileSink implements ZipSink {
    private buf = new Uint8Array(WRITE_BUFFER); private at = 0; written = 0
    constructor(private readonly fd: number) {}
    private flush(): void { for (let d = 0; d < this.at;) d += fs.writeSync(this.fd, this.buf, d, this.at - d); this.at = 0 }
    write(chunk: Uint8Array): void {
        this.written += chunk.length
        if (chunk.length >= WRITE_BUFFER) { this.flush(); for (let d = 0; d < chunk.length;) d += fs.writeSync(this.fd, chunk, d, chunk.length - d); return }
        if (this.at + chunk.length > WRITE_BUFFER) this.flush()
        this.buf.set(chunk, this.at); this.at += chunk.length
    }
    close(): void { this.flush() }
}

function fileSource(file: string): RangeSource {
    const fd = fs.openSync(file, 'r'); const size = fs.fstatSync(fd).size
    return { size, async read(offset, length) { const out = new Uint8Array(length); let d = 0; while (d < length) { const n = fs.readSync(fd, out, d, length - d, offset + d); if (n === 0) throw new Error('short read'); d += n } return out } }
}

describe.skipIf(!GENERATE)('synthetic .rtb with many assets (RTB_GENERATE=1)', () => {
    test('writes, then verifies with verifyRtb', async () => {
        const count = intEnv('RTB_ASSETS', 50000), seed = intEnv('RTB_SEED', 1337), [lo, hi] = rangeEnv()
        const out = process.env.RTB_OUT ?? fs.mkdtempSync(path.join(os.tmpdir(), 'rtb-assets-'))
        fs.mkdirSync(out, { recursive: true })
        let estimate = 0; for (let i = 0; i < count; i++) estimate += sizeOf(i, seed, lo, hi) + 300
        const free = fs.statfsSync(out); if (free.bavail * free.bsize < estimate * 1.1) throw new Error('not enough free space for the tier')

        const database = JSON.parse(JSON.stringify(buildSmall(1))) as Obj
        database.archiveCharacters = false; database.didFirstSetup = true
        const world = await rtbWorld({ layout: 1, database, seed })
        const manifestFrame = world.store.get(world.manifestKey) as Uint8Array
        const parsed = readUnit(manifestFrame, UNIT_TYPE.manifest)
        const req = parsed.status === 'ok' || parsed.status === 'stale' ? (parsed.value.body as Manifest).req : []
        const own = refOfFrame(world.manifestKey, manifestFrame)
        const frames = [...world.store].map(([key, bytes]) => ({ tail: tailOfKey(key), frame: bytes }))

        let hashes = 0
        async function* assets(): AsyncGenerator<AssetInput> {
            for (let i = 0; i < count; i++) {
                const body = bodyOf(sizeOf(i, seed, lo, hi), seed, i)
                const key = createHash('sha256').update(body).digest('hex') // bare 64-hex = a hash name
                hashes++
                yield { key, size: body.length, body: (async function* (): AsyncGenerator<ZipPiece> { yield body })() }
            }
        }
        const file = path.join(out, `assets-${count}-${lo}-${hi}-s${seed}.rtb`)
        const fd = fs.openSync(file, 'wx'); const sink = new BufferedFileSink(fd)
        const started = Date.now()
        try {
            await writeRtb({
                sink, clock: () => Date.UTC(2026, 10, 1, 12, 0, 0), keyEnv: ENV,
                writer: { app: 'risutanium', version: '1.0.0', build: 'fixture' },
                source: { device: { label: 'Synthetic PC', platform: 'web' }, committedAt: Date.UTC(2026, 10, 1, 11, 59, 0), unsavedExcluded: false },
                store2: { units: (async function* () { for (const f of frames) yield f })(), root: [own[0], own[1], own[2]], req: [...req].filter((t) => t !== 'x-test'), refs: [...world.refsByRow.keys()] },
                assets: assets(),
            })
            sink.close()
        } finally { fs.closeSync(fd) }
        const wrote = Date.now() - started
        const verdict = await verifyRtb(fileSource(file))
        expect(verdict.kind).toBe('ok')
        console.log(`${file}: ${count} assets, ${sink.written} bytes, written in ${wrote} ms, verify ${Date.now() - started - wrote} ms, ${hashes} hashed`)
    }, 7_200_000)
})
