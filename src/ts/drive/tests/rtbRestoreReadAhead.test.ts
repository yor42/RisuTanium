/**
 * The asset copy of a `.rtb` restore from a picked File (`copyRtbEntries` over `restoreRangeSourceOf`): the copy reads
 * ahead through one windowed source per call, and every key still holds exactly its entry's bytes.
 *
 * Fixtures: real writer files (`writeRtbFile`), the real `verifyRtb` and `planAssets`, and a picked-File source
 * (`importSourceOfFile` over `new File`) wrapped to count and tamper with its reads. The tests that count underlying calls
 * are reproducers or guards as labelled; the rest are compatibility guards that pass before and after the change. A
 * `File` over memory says nothing about a device's picker (the device row covers that).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { alertStore } from 'src/ts/stores.svelte'
import { assetEntryName } from 'src/ts/drive/rtb/assetName'
import { copyRtbEntries, type CopyEnd, type RtbCopyDeps, type RtbCopyPlan } from 'src/ts/drive/rtbRestoreCopy'
import { openRestoreSource } from 'src/ts/drive/rtbSealedOpen'
import { importSourceOfFile, type ImportSource } from 'src/ts/importSource'
import { beginBusy, type BusyHandle } from 'src/ts/process/memory/busyActions'
import { resetAssetDeleteHoldForTests } from 'src/ts/storage/assetDeleteHold'
import { rtbWorld, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { dataRangeOf, loggedSource, withBrokenCrc, writeRtbFile } from './rtb/rtbRestoreFixtures'
import { MemoryByteStore, planOfBytes } from './rtb/rtbInstallFixtures'

const layout = vi.hoisted(() => ({ MODULE_INDEX_LAYOUT: 1 }))
vi.mock('src/ts/storage/store2/codec/moduleIndexParams', () => ({ MODULE_INDEX_PARAMS: layout }))
// The world fixture's Node-server helper resolves a file URL that the DOM environment's URL class refuses; this file never starts a server.
vi.mock('src/ts/storage/tests/nodeServerFixture', () => ({ startNodeServer: vi.fn() }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return {
        DBState: { db: {} },
        selectedCharID: writable(-1),
        selIdState: { selId: -1 },
        alertStore: writable({ type: 'none', msg: '' }),
        MobileGUI: writable(false),
        botMakerMode: writable(false),
        loadedStore: writable(false),
        LoadingStatusState: { text: '' },
        ReloadGUIPointer: writable(0),
        bodyIntercepterStore: writable(null),
        savingStoppedReason: writable(''),
        frozenSaveKeysStore: writable([]),
    } as unknown as typeof import('src/ts/stores.svelte')
})

let world: RtbWorld
const busyHandles: BusyHandle[] = []

beforeAll(async () => {
    world = await rtbWorld({ layout: 1 })
})

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    resetAssetDeleteHoldForTests()
    alertStore.set({ type: 'none', msg: '' })
})

afterEach(() => {
    for (const handle of busyHandles.splice(0)) {
        handle.end()
    }
    resetAssetDeleteHoldForTests()
    vi.restoreAllMocks()
})

const KIB = 1024

/** A 64-character hash key; `n` makes it unique. */
const hashKey = (n: number): string => `${'c'.repeat(60)}${n.toString(16).padStart(4, '0')}.png`

function bodyOf(seed: number, length: number): Uint8Array {
    const bytes = new Uint8Array(length)
    for (let i = 0; i < length; i++) {
        bytes[i] = (i * 31 + seed * 17 + (i >> 8)) & 255
    }
    return bytes
}

async function fileOf(assets: Record<string, Uint8Array>): Promise<Uint8Array> {
    return (await writeRtbFile({ world, assets })).bytes
}

interface Hooks {
    onRead?(start: number, end: number, bytes: Uint8Array): Uint8Array
    onRanges?(call: number, ranges: ReadonlyArray<readonly [number, number]>, parts: Uint8Array[]): Uint8Array[]
    reject?: boolean
}

interface Counted {
    source: ImportSource
    counts: { reads: number, rangeCalls: number[] }
    hooks: Hooks
}

/** A picked-File source that counts its `read` and `readRanges` calls and can tamper with what they return. */
function countedFile(bytes: Uint8Array, windowBytes: number, gapBytes: number): Counted {
    const base = importSourceOfFile(new File([new Uint8Array(bytes)], 'backup.rtb'), windowBytes, gapBytes)
    const counts = { reads: 0, rangeCalls: [] as number[] }
    const hooks: Hooks = {}
    const source: ImportSource = {
        ...base,
        async read(start, end) {
            counts.reads++
            if (hooks.reject) {
                throw new Error('the file went away')
            }
            const out = await base.read(start, end)
            return hooks.onRead?.(start, end, out) ?? out
        },
        async readRanges(ranges) {
            counts.rangeCalls.push(ranges.length)
            if (hooks.reject) {
                throw new Error('the file went away')
            }
            const parts = await base.readRanges!(ranges)
            return hooks.onRanges?.(counts.rangeCalls.length, ranges, parts) ?? parts
        },
    }
    return { source, counts, hooks }
}

interface Run {
    end: CopyEnd
    store: MemoryByteStore
}

async function copy(plan: RtbCopyPlan, store: MemoryByteStore, deps: Partial<RtbCopyDeps> = {}): Promise<Run> {
    const busy = beginBusy('backupLoad')
    try {
        const end = await copyRtbEntries(plan, { busy }, {
            store: async () => store,
            createPipeline: async () => null,
            error: () => { },
            wait: () => { },
            ...deps,
        })
        return { end, store }
    } finally {
        busy.end()
    }
}

const copiedOf = (end: CopyEnd): void => {
    if (end.kind !== 'copied') {
        throw new Error(`the copy ended ${end.kind} (${end.kind === 'stopped' ? end.cause : ''})`)
    }
}

const stoppedOf = (end: CopyEnd) => {
    if (end.kind !== 'stopped') {
        throw new Error('the copy did not stop')
    }
    return end
}

function sizedListing(sizes: Record<string, number>) {
    return { kind: 'tauri-sized' as const, items: Object.entries(sizes).map(([key, size]) => ({ key: `assets/${key}`, size })) }
}

/** The plan of `bytes` read through the source `openRestoreSource` hands the restore for a counted picked File. */
async function pickedPlan(bytes: Uint8Array, windowBytes: number, gapBytes: number, listing?: ReturnType<typeof sizedListing>): Promise<{ plan: RtbCopyPlan, counted: Counted }> {
    const counted = countedFile(bytes, windowBytes, gapBytes)
    const picked = { name: 'backup.rtb', size: bytes.length, lastModified: 0, source: counted.source }
    const opened = await openRestoreSource(picked, { password: async () => null, error: () => { }, wait: () => { } })
    if (opened.kind !== 'open') {
        throw new Error('the fixture file did not open')
    }
    const plan = await planOfBytes(bytes, { listing, source: () => opened.source })
    return { plan, counted }
}

function expectKeys(store: MemoryByteStore, assets: Record<string, Uint8Array>): void {
    for (const [name, body] of Object.entries(assets)) {
        expect(store.files.get(`assets/${name}`), name).toEqual(body)
    }
}

const underlyingCalls = (counted: Counted): number => counted.counts.reads + counted.counts.rangeCalls.length

describe('the number of underlying reads (T1)', () => {
    test('sixty small assets copy in a handful of underlying calls, not three per entry (reproducer: fails when copyAssets reads plan.source; M1)', async () => {
        const assets: Record<string, Uint8Array> = {}
        for (let n = 0; n < 60; n++) {
            assets[hashKey(n)] = bodyOf(n, KIB)
        }
        const { plan, counted } = await pickedPlan(await fileOf(assets), 16 * KIB, KIB)
        counted.counts.reads = 0
        counted.counts.rangeCalls.length = 0
        const { end, store } = await copy(plan, new MemoryByteStore())
        copiedOf(end)
        expectKeys(store, assets)
        expect(underlyingCalls(counted)).toBeLessThanOrEqual(12)
    })
})

describe('the bytes served (T2; M4 and M5 turn it red)', () => {
    const names = Array.from({ length: 24 }, (_, n) => hashKey(n))
    const assets: Record<string, Uint8Array> = {}
    names.forEach((name, n) => {
        assets[name] = bodyOf(n, 300 + (n * 97) % 1200)
    })

    test.each([
        { window: 512, reversed: false },
        { window: 512, reversed: true },
        { window: 16 * KIB, reversed: false },
        { window: 16 * KIB, reversed: true },
        { window: 4 * 1024 * KIB, reversed: false },
        { window: 4 * 1024 * KIB, reversed: true },
    ])('every key holds exactly its bytes at a window of $window with the plan reversed: $reversed (guard)', async ({ window, reversed }) => {
        const { plan: original } = await pickedPlan(await fileOf(assets), window, KIB)
        const plan: RtbCopyPlan = reversed
            ? { ...original, assets: { ...original.assets, copy: original.assets.copy.slice().reverse(), mode: original.assets.mode.slice().reverse() } }
            : original
        const { end, store } = await copy(plan, new MemoryByteStore())
        copiedOf(end)
        expectKeys(store, assets)
        expect(store.files.size).toBe(names.length)
    })
})

describe('a read of at most the window that crosses a window cut (T2-cut; M3 turns it red)', () => {
    test('layout (a): 450-byte bodies at a 512-byte window copy exactly (guard)', async () => {
        const assets: Record<string, Uint8Array> = {}
        for (let n = 0; n < 4; n++) {
            assets[hashKey(n)] = bodyOf(n, 450)
        }
        const { plan } = await pickedPlan(await fileOf(assets), 512, 1024)
        const { end, store } = await copy(plan, new MemoryByteStore())
        copiedOf(end)
        expectKeys(store, assets)
    })

    test('layout (b): a body of 1 MiB and 1000 bytes between two small ones copies exactly through the large path (guard)', async () => {
        const assets: Record<string, Uint8Array> = {
            [hashKey(0)]: bodyOf(0, KIB),
            [hashKey(1)]: bodyOf(1, 1024 * KIB + 1000),
            [hashKey(2)]: bodyOf(2, KIB),
        }
        const { plan, counted } = await pickedPlan(await fileOf(assets), 16 * KIB, KIB)
        counted.counts.reads = 0
        counted.counts.rangeCalls.length = 0
        const { end, store } = await copy(plan, new MemoryByteStore(), { chunkMax: 64 * KIB })
        copiedOf(end)
        expect(store.log.some((entry) => entry === `open:assets/${hashKey(1)}`)).toBe(true)
        expectKeys(store, assets)
        // One fetch per small entry, and the large entry's header and name share one fetch before its two exact body blocks;
        // reading the large entry through the plain source would take one more.
        expect(underlyingCalls(counted)).toBeLessThanOrEqual(5)
    })
})

/** Copy items C (hash, mode 0), Leq (literal, equal content, mode 1) and Lne (literal, other content, mode 1), each followed by a present hash P. */
function gapLayout(copyItems: number) {
    const cycle = ['C', 'C', 'Leq', 'C', 'Lne'] as const
    const assets: Record<string, Uint8Array> = {}
    const seeded: Record<string, Uint8Array> = {}
    const listed: Record<string, number> = {}
    const written: Record<string, Uint8Array> = {}
    const untouched: Record<string, Uint8Array> = {}
    let id = 0
    for (let k = 0; k < copyItems; k++) {
        const kind = cycle[k % cycle.length]
        const name = kind === 'C' ? hashKey(id++) : `lit-${String(k).padStart(2, '0')}.png`
        const body = bodyOf(k, KIB)
        assets[name] = body
        if (kind === 'C') {
            written[name] = body
        } else {
            listed[name] = KIB
            if (kind === 'Leq') {
                seeded[`assets/${name}`] = body
                untouched[name] = body
            } else {
                seeded[`assets/${name}`] = bodyOf(k + 500, KIB)
                written[name] = body
            }
        }
        const present = hashKey(id++)
        const presentBody = bodyOf(k + 900, 4 * KIB)
        assets[present] = presentBody
        listed[present] = presentBody.length
        seeded[`assets/${present}`] = new Uint8Array([7, 7, 7])
        untouched[present] = new Uint8Array([7, 7, 7])
    }
    return { assets, seeded, listed, written, untouched }
}

describe('the gap layout, where readRanges runs (T2-gap, T5(i); M12 and M13 turn it red)', () => {
    test('batches of several segments are read by readRanges and every written key is exact; present and equal keys are untouched (guard)', async () => {
        const fixture = gapLayout(16)
        const { plan, counted } = await pickedPlan(await fileOf(fixture.assets), 16 * KIB, KIB, sizedListing(fixture.listed))
        counted.counts.reads = 0
        counted.counts.rangeCalls.length = 0
        const store = new MemoryByteStore({}, fixture.seeded)
        const { end } = await copy(plan, store)
        copiedOf(end)
        expect(counted.counts.rangeCalls.length).toBeGreaterThanOrEqual(1)
        expect(counted.counts.rangeCalls[0]).toBeGreaterThanOrEqual(2)
        expectKeys(store, fixture.written)
        for (const [name, body] of Object.entries(fixture.untouched)) {
            expect(store.files.get(`assets/${name}`), name).toEqual(body)
            expect(store.log).not.toContain(`write:assets/${name}`)
        }
    })

    test('a gap wider than the present extents merges segments across them, so fewer ranges are requested (guard)', async () => {
        const rangeItems = async (gap: number): Promise<number> => {
            const fixture = gapLayout(16)
            const { plan, counted } = await pickedPlan(await fileOf(fixture.assets), 16 * KIB, gap, sizedListing(fixture.listed))
            counted.counts.reads = 0
            counted.counts.rangeCalls.length = 0
            const { end, store } = await copy(plan, new MemoryByteStore({}, fixture.seeded))
            copiedOf(end)
            expectKeys(store, fixture.written)
            return counted.counts.rangeCalls.reduce((sum, items) => sum + items, 0)
        }
        expect(await rangeItems(8 * KIB)).toBeLessThan(await rangeItems(KIB))
    })

    test('a part one byte short in the first readRanges call is never served: the batch is dropped and later reads are exact (guard)', async () => {
        const fixture = gapLayout(16)
        const { plan, counted } = await pickedPlan(await fileOf(fixture.assets), 16 * KIB, KIB, sizedListing(fixture.listed))
        counted.counts.reads = 0
        counted.counts.rangeCalls.length = 0
        counted.hooks.onRanges = (call, _ranges, parts) => call === 1 ? [parts[0].slice(0, parts[0].length - 1), ...parts.slice(1)] : parts
        const store = new MemoryByteStore({}, fixture.seeded)
        const { end } = await copy(plan, store)
        copiedOf(end)
        expectKeys(store, fixture.written)
        expect(counted.counts.rangeCalls.length).toBe(1)
        expect(counted.counts.reads).toBeGreaterThan(0)
    })
})

describe('mode-1 entries (T3)', () => {
    test('an equal literal is skipped without a write and the next copied entry is exact (guard)', async () => {
        const same = bodyOf(1, 600)
        const other = bodyOf(2, 600)
        const assets: Record<string, Uint8Array> = {
            'lit-a.png': same,
            [hashKey(1)]: bodyOf(3, 700),
            'lit-b.png': other,
            [hashKey(2)]: bodyOf(4, 800),
        }
        const listing = sizedListing({ 'lit-a.png': 600, 'lit-b.png': 600 })
        const { plan } = await pickedPlan(await fileOf(assets), 16 * KIB, KIB, listing)
        const store = new MemoryByteStore({}, { 'assets/lit-a.png': same.slice(), 'assets/lit-b.png': bodyOf(9, 600) })
        const { end } = await copy(plan, store)
        copiedOf(end)
        expect(store.log).not.toContain('write:assets/lit-a.png')
        expectKeys(store, assets)
        if (end.kind === 'copied') {
            expect(end.facts.assetsPresent).toBe(1)
        }
    })
})

describe('a CRC mismatch (T4)', () => {
    test('the small path writes no key and the copy stops corrupt-entry (guard)', async () => {
        const assets: Record<string, Uint8Array> = {
            [hashKey(0)]: bodyOf(0, 100),
            [hashKey(1)]: bodyOf(1, 100),
            [hashKey(2)]: bodyOf(2, 100),
        }
        const broken = await withBrokenCrc(await fileOf(assets), assetEntryName(hashKey(1)))
        const { plan } = await pickedPlan(broken, 16 * KIB, KIB)
        const { end, store } = await copy(plan, new MemoryByteStore())
        const stopped = stoppedOf(end)
        expect(stopped.cause).toBe('corrupt-entry')
        expect(stopped.outcome).toBe('nothing-replaced')
        expect(store.files.has(`assets/${hashKey(1)}`)).toBe(false)
        expect(store.files.has(`assets/${hashKey(2)}`)).toBe(false)
        expect(store.files.get(`assets/${hashKey(0)}`)).toEqual(assets[hashKey(0)])
    })

    test('the large path aborts its writer and the copy stops corrupt-entry (guard)', async () => {
        const assets: Record<string, Uint8Array> = {
            [hashKey(0)]: bodyOf(0, 100),
            [hashKey(1)]: bodyOf(1, 3000),
            [hashKey(2)]: bodyOf(2, 100),
        }
        const broken = await withBrokenCrc(await fileOf(assets), assetEntryName(hashKey(1)))
        const { plan } = await pickedPlan(broken, 16 * KIB, KIB)
        const { end, store } = await copy(plan, new MemoryByteStore(), { chunkMax: 1000 })
        expect(stoppedOf(end).cause).toBe('corrupt-entry')
        expect(store.log).toContain(`abort:assets/${hashKey(1)}`)
        expect(store.files.has(`assets/${hashKey(1)}`)).toBe(false)
        expect(store.files.has(`assets/${hashKey(2)}`)).toBe(false)
    })
})

describe('a source that cannot serve the bytes (T5)', () => {
    const assets: Record<string, Uint8Array> = {}
    for (let n = 0; n < 20; n++) {
        assets[hashKey(n)] = bodyOf(n, KIB)
    }

    test('(ii) every read covering one byte of entry 10 is short: could-not-read, nothing under that key, earlier keys kept (guard)', async () => {
        const bytes = await fileOf(assets)
        const range = await dataRangeOf(bytes, assetEntryName(hashKey(10)))
        const x = range.start + 500
        const { plan, counted } = await pickedPlan(bytes, 16 * KIB, KIB)
        counted.hooks.onRead = (start, end, out) => start <= x && x < end ? out.slice(0, x - start) : out
        counted.hooks.onRanges = (_call, ranges, parts) => parts.map((part, k) => ranges[k][0] <= x && x < ranges[k][1] ? part.slice(0, x - ranges[k][0]) : part)
        const { end, store } = await copy(plan, new MemoryByteStore())
        expect(stoppedOf(end).cause).toBe('could-not-read')
        expect(store.files.has(`assets/${hashKey(10)}`)).toBe(false)
        for (let n = 0; n < 10; n++) {
            expect(store.files.get(`assets/${hashKey(n)}`)).toEqual(assets[hashKey(n)])
        }
    })

    test('(iii) a source whose reads reject: could-not-read and no key (guard)', async () => {
        const { plan, counted } = await pickedPlan(await fileOf(assets), 16 * KIB, KIB)
        counted.hooks.reject = true
        const { end, store } = await copy(plan, new MemoryByteStore())
        expect(stoppedOf(end).cause).toBe('could-not-read')
        expect(store.files.size).toBe(0)
    })
})

describe('two copies never share a window (T6a; M2 turns it red)', () => {
    test('two files with the same keys and offsets but other bytes each copy their own bytes (guard)', async () => {
        const first: Record<string, Uint8Array> = {}
        const second: Record<string, Uint8Array> = {}
        for (let n = 0; n < 10; n++) {
            first[hashKey(n)] = bodyOf(n, 700)
            second[hashKey(n)] = bodyOf(n + 50, 700)
        }
        const planA = (await pickedPlan(await fileOf(first), 16 * KIB, KIB)).plan
        const planB = (await pickedPlan(await fileOf(second), 16 * KIB, KIB)).plan
        const a = await copy(planA, new MemoryByteStore())
        const b = await copy(planB, new MemoryByteStore())
        copiedOf(a.end)
        copiedOf(b.end)
        expectKeys(a.store, first)
        expectKeys(b.store, second)
    })
})

describe('sources without a window (T8)', () => {
    test('a source that does not window keeps three reads per entry and has no windowed member (guard)', async () => {
        const assets: Record<string, Uint8Array> = {}
        for (let n = 0; n < 8; n++) {
            assets[hashKey(n)] = bodyOf(n, KIB)
        }
        const bytes = await fileOf(assets)
        let logged = loggedSource(bytes)
        const plan = await planOfBytes(bytes, { source: (data) => { logged = loggedSource(data); return logged.source } })
        expect(plan.source.windowed).toBeUndefined()
        logged.reads.length = 0
        const { end, store } = await copy(plan, new MemoryByteStore())
        copiedOf(end)
        expectKeys(store, assets)
        expect(logged.reads.length).toBe(3 * 8)
    })
})

describe('the copy extents (T9a; M10a turns it red)', () => {
    test('one extent per copy entry in plan order, ending at the next local header or the directory (guard)', async () => {
        // Dynamic import: only this test needs copyRanges directly.
        const { copyRanges } = await import('src/ts/drive/rtb/readAheadSource')
        const fixture = gapLayout(10)
        const { plan } = await pickedPlan(await fileOf(fixture.assets), 16 * KIB, KIB, sizedListing(fixture.listed))
        const { index } = plan
        const starts: number[] = []
        for (let i = 0; i < index.count; i++) {
            starts.push(index.entry(i).offset)
        }
        const ranges = copyRanges(index, plan.assets.copy)
        expect(ranges.length).toBe(plan.assets.copy.length * 2)
        expect(plan.assets.copy.length).toBe(10)
        for (let n = 0; n < plan.assets.copy.length; n++) {
            const start = index.entry(plan.assets.copy[n]).offset
            const following = starts.filter((offset) => offset > start)
            const end = following.length === 0 ? index.directoryOffset : Math.min(...following, index.directoryOffset)
            expect([ranges[2 * n], ranges[2 * n + 1]]).toEqual([start, end])
        }
    })
})
