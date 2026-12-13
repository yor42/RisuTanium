// @vitest-environment node
/**
 * The desktop native `put` when the IPC body does not arrive raw: Rust refuses with `not-raw:` before it touches the job,
 * the page resends that piece as base64 and sends every later piece of the export as base64 too; any other rejection still
 * fails the export with the file kept, and Android never sends a raw put. The native commands are `RtbNativeFake`.
 * T1 is a regression reproducer (red on the route without the base64 resend); T2 and T3 are compatibility guards that pass
 * before and after. Scratch mutant: forgetting that raw is unavailable, so later pieces try raw again (T1 fails on the raw count).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { resetPageStorageModeForTests } from 'src/ts/storage/pageStorageMode'
import type { RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { RTB_NATIVE_PUT_BYTES, RtbNativeWriter, type RtbNativeInvoke } from 'src/ts/drive/rtbNative'
import { assetWorld, hexKey, patternBytes, runBoth, type RunResult } from './rtbNativeHarness'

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

const FILES: Record<string, Uint8Array> = Object.fromEntries([3, 63, 64, 65, 200].map((size, index) => [hexKey(index + 1), patternBytes(size, index + 1)]))

let world: RtbWorld

beforeAll(async () => {
    world = await assetWorld(Object.keys(FILES))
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

function run(extra: Partial<Parameters<typeof runBoth>[0]> = {}): Promise<RunResult> {
    return runBoth({ world, pageFiles: FILES, bufferLimit: 64, native: true, platform: 'desktop', ...extra })
}

function outcome(result: RunResult): { status: string, file?: string } {
    if (result.result.status !== 'ended') {
        throw new Error('the export was refused')
    }
    return result.result.outcome as { status: string, file?: string }
}

/** A `put_raw` that refuses the first piece the way Rust does when the body did not arrive raw, and answers the rest. */
function refuseFirstRaw(): { before: (command: string) => unknown, refusals: () => number } {
    let refused = 0
    return {
        before: (command) => {
            if (command === 'rtb_native_put_raw' && refused === 0) {
                refused += 1
                throw 'not-raw: the request body is not a raw byte body'
            }
            return undefined
        },
        refusals: () => refused,
    }
}

describe('T1: desktop, the body did not arrive raw', () => {
    test('the refused piece goes again as base64, later pieces use base64 only, and the file equals the all-raw one', async () => {
        const raw = await run()
        expect(outcome(raw).status).toBe('saved')
        expect(raw.fake.count('rtb_native_put_b64')).toBe(0)
        const rawPuts = raw.fake.count('rtb_native_put_raw')
        expect(rawPuts).toBeGreaterThan(1)

        const refusal = refuseFirstRaw()
        const fallback = await run({ fake: { before: refusal.before } })
        expect(outcome(fallback).status).toBe('saved')
        expect(refusal.refusals()).toBe(1)
        // One raw attempt only; every piece, the refused one included, was then sent as base64.
        expect(fallback.fake.count('rtb_native_put_raw')).toBe(1)
        expect(fallback.fake.count('rtb_native_put_b64')).toBe(rawPuts)
        const calls = fallback.fake.calls.filter((call) => call.command === 'rtb_native_put_raw' || call.command === 'rtb_native_put_b64')
        expect(calls[0].command).toBe('rtb_native_put_raw')
        expect(calls.slice(1).every((call) => call.command === 'rtb_native_put_b64')).toBe(true)
        const firstRaw = Buffer.from(calls[0].args as Uint8Array)
        expect(Buffer.from((calls[1].args as { data: string }).data, 'base64').equals(firstRaw)).toBe(true)
        expect(Buffer.from(fallback.bytes()).equals(Buffer.from(raw.bytes()))).toBe(true)
        expect(fallback.fake.finished).toBe(true)
    })

    test('the base64 fallback keeps a piece within the command bound', async () => {
        const sent: string[] = []
        const invoke: RtbNativeInvoke = async (command, args) => {
            if (command === 'rtb_native_put_raw') {
                throw 'not-raw: the request body is not a raw byte body'
            }
            sent.push((args as { data: string }).data)
            return { ok: true, plain: sent.length * RTB_NATIVE_PUT_BYTES }
        }
        const writer = new RtbNativeWriter({ invoke, platform: 'desktop', sealedSize: null })
        writer.job = '0000000000000001'
        await writer.write(new Uint8Array(RTB_NATIVE_PUT_BYTES * 2))
        expect(sent).toHaveLength(2)
        for (const data of sent) {
            expect(Buffer.from(data, 'base64').length).toBeLessThanOrEqual(RTB_NATIVE_PUT_BYTES)
        }
        expect(writer.plain).toBe(RTB_NATIVE_PUT_BYTES * 2)
    })
})

describe('T2: any other put_raw rejection still fails the export', () => {
    test.each(['bad', 'malformed: the x-risu-job header is missing', 'disk full'])('%s fails with the file kept and no base64 resend', async (text) => {
        const result = await run({ fake: { before: (command) => { if (command === 'rtb_native_put_raw') { throw text } return undefined } } })
        expect(outcome(result)).toMatchObject({ status: 'failed', file: 'kept' })
        expect(result.fake.count('rtb_native_put_b64')).toBe(0)
        expect(result.fake.aborted.length + result.fake.boots).toBeGreaterThan(0)
    })

    test('a not-raw text inside an answer object is not a refusal', async () => {
        const result = await run({ fake: { before: (command) => (command === 'rtb_native_put_raw' ? { error: 'not-raw: x' } : undefined) } })
        expect(outcome(result)).toMatchObject({ status: 'failed', file: 'kept' })
        expect(result.fake.count('rtb_native_put_b64')).toBe(0)
    })
})

describe('T3: Android is unchanged', () => {
    test('it sends base64 only and never a raw put', async () => {
        const result = await run({ platform: 'android' })
        expect(outcome(result).status).toBe('saved')
        expect(result.fake.count('rtb_native_put_raw')).toBe(0)
        expect(result.fake.count('rtb_native_put_b64')).toBeGreaterThan(0)
    })

    test('a put_b64 rejection starting with not-raw is not retried', async () => {
        const result = await run({ platform: 'android', fake: { before: (command) => { if (command === 'rtb_native_put_b64') { throw 'not-raw: x' } return undefined } } })
        expect(outcome(result)).toMatchObject({ status: 'failed', file: 'kept' })
        expect(result.fake.count('rtb_native_put_raw')).toBe(0)
    })
})
