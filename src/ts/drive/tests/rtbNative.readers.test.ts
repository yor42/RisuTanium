// @vitest-environment node
/**
 * The files of the native route are read by every reader of the page (A4): the current classifier and verifier, the
 * frozen old reader, the independent sealed reference and the product directory reader, which checks each entry's CRC.
 * Every asset body comes back with the same SHA-256 it went in with, for both entry forms, plain and sealed.
 * Compatibility guards of a new contract (no pre-fix base exists); they turn red on the scratch mutants that corrupt the
 * central directory the page builds for a foreign entry (M14) or the CRC or form a native answer carries (M31).
 */
import { createHash } from 'node:crypto'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { resetPageStorageModeForTests } from 'src/ts/storage/pageStorageMode'
import { classifyRtb } from 'src/ts/drive/rtb/rtbClassify'
import { verifyRtb } from 'src/ts/drive/rtb/rtbVerify'
import { assetEntryName } from 'src/ts/drive/rtb/assetName'
import { readRtbFile, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { classifyRtb as classifyOld } from './rtb/oldReader/rtbClassify'
import { rangeSourceOfBytes } from './rtb/sparseSource'
import { referenceOpen } from './rtb/sealed/sealedReference'
import { assetWorld, hexKey, NATIVE_PASSWORD, patternBytes, runBoth } from './rtbNativeHarness'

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

const FILES: Record<string, Uint8Array> = Object.fromEntries([0, 63, 64, 65, 300, 1000].map((size, index) => [hexKey(index + 1), patternBytes(size, index + 1)]))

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

function sha256(bytes: Uint8Array): string {
    return createHash('sha256').update(bytes).digest('hex')
}

async function expectReaders(file: Uint8Array): Promise<void> {
    expect((await classifyRtb(rangeSourceOfBytes(file))).kind).toBe('ok')
    expect((await classifyOld(rangeSourceOfBytes(file))).kind).toBe('ok')
    expect((await verifyRtb(rangeSourceOfBytes(file))).kind).toBe('ok')
    // The product directory reader walks every entry and checks its CRC; each asset equals what went in.
    const entries = await readRtbFile(file)
    for (const [key, body] of Object.entries(FILES)) {
        const name = assetEntryName(key.slice('assets/'.length))
        const read = entries.get(name)
        expect(read, name).toBeDefined()
        expect(sha256(read as Uint8Array)).toBe(sha256(body))
    }
}

describe.each(['android', 'desktop'] as const)('the readers open the native file (%s)', (platform) => {
    test('plain', async () => {
        const native = await runBoth({ world, platform, native: true, pageFiles: FILES, bufferLimit: 64 })
        expect(native.fake.finished).toBe(true)
        await expectReaders(native.bytes())
    })

    test('sealed: the reference opens it and the plaintext is the page route\'s', async () => {
        const native = await runBoth({ world, platform, native: true, password: NATIVE_PASSWORD, pageFiles: FILES, bufferLimit: 64 })
        const page = await runBoth({ world, platform, native: false, pageFiles: FILES, bufferLimit: 64 })
        expect(native.fake.finished).toBe(true)
        const inside = referenceOpen(Buffer.from(native.bytes()), NATIVE_PASSWORD)
        await expectReaders(new Uint8Array(inside))
        // The two files differ only in the snapshot identity drawn per run; sizes agree.
        expect(inside.length).toBe(page.bytes().length)
    })
})
