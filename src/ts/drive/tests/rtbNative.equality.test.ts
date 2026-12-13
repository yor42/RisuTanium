// @vitest-environment node
/**
 * The native route's file equals the page route's, byte for byte (A2, A3): plain and sealed, both entry forms across the
 * buffer limit, empty, missing and name-problem assets, batch splits and an asset that spans sealed chunks. The native
 * commands are `RtbNativeFake`, which frames with the page's own builders, so this proves the page glue (offsets, counts,
 * omissions, the foreign entries in the central directory); the Rust bytes are pinned by the shared fixture.
 * Compatibility guards of a new contract (no pre-fix base exists); each turns red on a named scratch mutant: `addForeign`
 * not advancing (M14), the page not flushing its sink before a batch (M15), a missing key not named in `lateOmitted` (M16),
 * and `seal.abandon()` not called after the open (M19).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { resetPageStorageModeForTests } from 'src/ts/storage/pageStorageMode'
import type { RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { assetWorld, hexKey, patternBytes, runBoth, NATIVE_PASSWORD, type RunOptions } from './rtbNativeHarness'
import { readRtbFile, rtbManifestOf } from 'src/ts/storage/tests/store2/rtbFixtures'
import { RTB_NATIVE_ROUTE, RtbNativeExport } from 'src/ts/drive/rtbNative'
import type { LocalWriter } from 'src/ts/globalApi.svelte'
import { fakeTarget } from './rtbNativeFake'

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
    return { LocalWriter: class { }, TauriWriter, isSaveClean: () => true, moduleCommitVerdict: () => 'saved' as const }
})
vi.mock('src/ts/alert', () => ({ alertError: vi.fn(), alertNormal: vi.fn(), alertNormalWait: vi.fn(), alertClear: vi.fn(), alertWait: vi.fn() }))
vi.mock('src/ts/stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { alertStore: writable({ type: 'none', msg: '' }) }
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
    getAppStore: async () => { throw new Error('the page store is not part of this test') },
    getAppStoreKind: async () => 'tauri',
    pageStoreIsOpfsTransitional: async () => false,
}))

// Bodies at, around and above the local-form limit, plus an empty one; the limit is 64 so both forms are small.
const SIZES = [0, 63, 64, 65, 300]
const FILES: Record<string, Uint8Array> = Object.fromEntries(SIZES.map((size, index) => [hexKey(index + 1), patternBytes(size, index + 1)]))
const MISSING = hexKey(0x20)
const NAME_PROBLEM = `assets/${'x'.repeat(1100)}.png`
const NAME_PROBLEM_BODY = patternBytes(10, 99)

let world: RtbWorld
let ready = false

beforeAll(async () => {
    world = await assetWorld([...Object.keys(FILES), MISSING, NAME_PROBLEM])
    ready = true
})

beforeEach(() => {
    resetBusyActionsForTest()
    resetPageStorageModeForTests()
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
    vi.spyOn(console, 'info').mockImplementation(() => { })
})

afterEach(() => {
    vi.restoreAllMocks()
})

function both(extra: Partial<RunOptions> = {}): Pick<RunOptions, 'pageFiles' | 'unreadable' | 'bufferLimit' | 'world'> & Partial<RunOptions> {
    return { world, pageFiles: { ...FILES, [NAME_PROBLEM]: NAME_PROBLEM_BODY }, unreadable: [MISSING], bufferLimit: 64, ...extra }
}

function saved(run: Awaited<ReturnType<typeof runBoth>>): void {
    expect(run.result.status === 'ended' && run.result.outcome.status).toBe('saved')
}

describe.each(['android', 'desktop'] as const)('the native file equals the page file (%s)', (platform) => {
    test('plain: the two files are the same bytes, with the same omissions', async () => {
        expect(ready).toBe(true)
        const page = await runBoth({ ...both({ platform }), native: false })
        const native = await runBoth({ ...both({ platform }), native: true })
        saved(page)
        saved(native)
        expect(native.fake.finished).toBe(true)
        expect(page.fake.calls).toHaveLength(0)
        expect(Buffer.from(native.bytes()).equals(Buffer.from(page.bytes()))).toBe(true)
        const manifest = rtbManifestOf(await readRtbFile(native.bytes()))
        expect(manifest.omitted.map((entry) => `${entry.kind}:${entry.reason}`).sort()).toEqual(['asset:name', 'asset:unreadable'])
        // Every local-form and descriptor-form asset is in the directory, in listing order.
        expect(manifest.sections.find((row) => row.id === 'assets')?.entries).toBe(SIZES.length)
    })

    test('plain: the batches split by key count without changing a byte', async () => {
        const page = await runBoth({ ...both({ platform }), native: false })
        const native = await runBoth({ ...both({ platform, batchKeys: 2 }), native: true })
        saved(native)
        expect(native.fake.assetBatches.length).toBeGreaterThan(1)
        expect(Buffer.from(native.bytes()).equals(Buffer.from(page.bytes()))).toBe(true)
    })

    test('a name-problem key is never sent to the native side', async () => {
        const native = await runBoth({ ...both({ platform }), native: true })
        saved(native)
        expect(native.fake.assetBatches.flat()).not.toContain(NAME_PROBLEM)
        // The unreadable key is a native `missing`; the page route read it as unreadable too, so both name it.
        expect(native.fake.assetBatches.flat()).toContain(MISSING)
    })
})

describe('sealed: the native file equals the page file', () => {
    test('the same randomness gives the same sealed bytes, across seal chunks of 64 bytes', async () => {
        const page = await runBoth({ ...both(), native: false, password: NATIVE_PASSWORD })
        const native = await runBoth({ ...both(), native: true, password: NATIVE_PASSWORD })
        saved(page)
        saved(native)
        expect(native.fake.begun).not.toBeNull()
        expect(native.fake.finished).toBe(true)
        expect(Buffer.from(native.bytes()).equals(Buffer.from(page.bytes()))).toBe(true)
        // The reported length is the sealed size, never the plaintext count.
        if (native.result.status === 'ended' && native.result.report !== null) {
            expect(native.result.report.length).toBe(native.bytes().length)
        }
    })

    test('the page seal is abandoned once the native open succeeded: its sink is never taken', async () => {
        const native = await runBoth({ ...both(), native: true, password: NATIVE_PASSWORD })
        saved(native)
        // Rust wrote the header; the page route's sink never wrote a byte to the picked output.
        expect(native.local.writes).toBe(0)
    })
})

describe('RtbNativeExport.open and the page seal (M19)', () => {
    async function openWith(reply: Record<string, unknown>) {
        const events: string[] = []
        const target = fakeTarget('desktop')
        const table = { ...RTB_NATIVE_ROUTE, desktop: { plain: true, sealed: true } }
        const native = RtbNativeExport.plan({
            platform: () => 'desktop',
            knob: () => null,
            table,
            invoke: async (command) => {
                events.push(command)
                return reply
            },
            storeIsTauri: async () => true,
            target: () => target,
        }, false)
        const seal = { abandon: () => { events.push('abandon') }, sealedSize: (length: number) => length }
        const opened = await native!.open({} as LocalWriter, seal)
        return { events, opened }
    }

    test('a successful open abandons the page seal before any put', async () => {
        const { events, opened } = await openWith({ ok: true, job: 'j1' })
        expect(opened).not.toBeNull()
        expect(events).toEqual(['rtb_native_open_path', 'abandon'])
    })

    test('a refusal leaves the page seal alone and returns null', async () => {
        const { events, opened } = await openWith({ refused: 'busy', touched: 'none' })
        expect(opened).toBeNull()
        expect(events).not.toContain('abandon')
    })
})
