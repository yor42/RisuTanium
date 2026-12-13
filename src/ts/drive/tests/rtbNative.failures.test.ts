// @vitest-environment node
/**
 * How the page ends a native `.rtb` export that disagrees with it (A5, A6, A7): a refusal at `begin` or at the open is a
 * silent fall back to the page route with nothing written first; an unknown answer, a rejected invoke or any disagreement
 * of a count, a form or a length at or after the open fails the export with the file kept and never writes through the page
 * route. The native commands are `RtbNativeFake` with injected faults. Compatibility guards of a new contract (no pre-fix
 * base exists); each turns red on a named scratch mutant: a fall back on an unknown answer after the open (M17, M17b), a
 * missing `reopenSize` comparison (M28, M28b) and a skipped `form` check (M31).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { resetPageStorageModeForTests } from 'src/ts/storage/pageStorageMode'
import { readRtbFile, rtbManifestOf, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { assetWorld, hexKey, patternBytes, runBoth, NATIVE_PASSWORD, type RunOptions, type RunResult } from './rtbNativeHarness'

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

// Four small bodies and one over the limit of 64, so both forms and more than one batch exist.
const FILES: Record<string, Uint8Array> = Object.fromEntries([3, 63, 64, 65, 200].map((size, index) => [hexKey(index + 1), patternBytes(size, index + 1)]))
const KEYS = Object.keys(FILES)

let world: RtbWorld

beforeAll(async () => {
    world = await assetWorld(KEYS)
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

function run(extra: Partial<RunOptions> = {}): Promise<RunResult> {
    return runBoth({ world, pageFiles: FILES, bufferLimit: 64, native: true, ...extra })
}

function ended(run: RunResult): { status: string, cause?: string, file?: string } {
    if (run.result.status !== 'ended') {
        throw new Error('the export was refused')
    }
    return run.result.outcome as { status: string, cause?: string, file?: string }
}

/** The export failed with the output kept, the page route wrote nothing and the native job was asked to let go. */
function expectFailedKept(run: RunResult, finished = false): void {
    expect(ended(run)).toMatchObject({ status: 'failed', file: 'kept' })
    expect(run.local.bytes().length).toBe(0)
    // A job that already answered inish is gone; any other still gets its abort or boot.
    if (!finished) {
        expect(run.fake.aborted.length + run.fake.boots).toBeGreaterThan(0)
    }
}

/** The page route finished the export: no native byte, and the page route wrote the file. */
async function expectPageRoute(run: RunResult): Promise<void> {
    expect(ended(run).status).toBe('saved')
    expect(run.fake.count('rtb_native_put_b64') + run.fake.count('rtb_native_put_raw') + run.fake.count('rtb_native_assets')).toBe(0)
    expect(run.fake.finished).toBe(false)
    const file = run.local.bytes()
    if (Buffer.from(file.subarray(0, 4)).toString('hex') !== '52544258') {
        expect((await readRtbFile(file)).has('manifest.json')).toBe(true)
    }
    expect(file.length).toBeGreaterThan(0)
}

describe('a count the page checks disagrees (A5)', () => {
    test.each([+1, -1])('a put whose plain count is off by %i fails the export, file kept', async (skew) => {
        const result = await run({
            fake: { tweak: (command, reply) => (command === 'rtb_native_put_b64' && typeof reply.plain === 'number' ? { ...reply, plain: reply.plain + skew } : reply) },
        })
        expectFailedKept(result)
    })

    test('the same on the desktop raw put', async () => {
        const result = await run({
            platform: 'desktop',
            fake: { tweak: (command, reply) => (command === 'rtb_native_put_raw' && typeof reply.plain === 'number' ? { ...reply, plain: reply.plain + 1 } : reply) },
        })
        expectFailedKept(result)
    })

    test('an assets answer whose plainEnd is one too far fails', async () => {
        const result = await run({
            fake: { tweak: (command, reply) => (command === 'rtb_native_assets' && typeof reply.plainEnd === 'number' ? { ...reply, plainEnd: reply.plainEnd + 1 } : reply) },
        })
        expectFailedKept(result)
    })

    test('a finish whose length is not the page count fails; the sealed expectation is the sealed size', async () => {
        const plain = await run({ fake: { tweak: (command, reply) => (command === 'rtb_native_finish' && typeof reply.length === 'number' ? { ...reply, length: reply.length + 1, reopenSize: reply.length + 1 } : reply) } })
        expectFailedKept(plain, true)
        const sealed = await run({ password: NATIVE_PASSWORD, fake: { tweak: (command, reply) => (command === 'rtb_native_finish' && typeof reply.length === 'number' ? { ...reply, length: reply.length - 16, reopenSize: reply.length - 16 } : reply) } })
        expectFailedKept(sealed, true)
    })

    test('a reopen size that differs from the on-disk length fails, for plain and sealed', async () => {
        for (const password of [undefined, NATIVE_PASSWORD]) {
            const result = await run({ password, fake: { tweak: (command, reply) => (command === 'rtb_native_finish' && typeof reply.length === 'number' ? { ...reply, reopenSize: reply.length + 5 } : reply) } })
            expectFailedKept(result, true)
        }
    })

    test('a sealed reopen size equal to the sealed length succeeds', async () => {
        const result = await run({ password: NATIVE_PASSWORD })
        expect(ended(result).status).toBe('saved')
        const finish = result.fake.calls.filter((call) => call.command === 'rtb_native_finish')
        expect(finish).toHaveLength(1)
    })

    test('a reopen code is not a failure', async () => {
        const result = await run({
            fake: { tweak: (command, reply) => (command === 'rtb_native_finish' ? { ok: true, length: reply.length, synced: true, reopen: 'open-failed' } : reply) },
        })
        expect(ended(result).status).toBe('saved')
    })

    test('an entry reported in the wrong form fails', async () => {
        const result = await run({
            fake: {
                tweak: (command, reply) => {
                    if (command !== 'rtb_native_assets' || !Array.isArray(reply.entries)) {
                        return reply
                    }
                    const entries = (reply.entries as Record<string, unknown>[]).map((entry, index) => (index === 0 ? { ...entry, form: 'descriptor' } : entry))
                    return { ...reply, entries }
                },
            },
        })
        expectFailedKept(result)
    })

    test('an assets answer with the wrong number of entries fails', async () => {
        const result = await run({
            fake: { tweak: (command, reply) => (command === 'rtb_native_assets' && Array.isArray(reply.entries) ? { ...reply, entries: reply.entries.slice(1) } : reply) },
        })
        expectFailedKept(result)
    })
})

describe('an answer after the open that is not ok fails with no fallback (I7)', () => {
    test.each(['bad', 'noJob', 'busy'])('{error: %s} on a put', async (error) => {
        const result = await run({ fake: { before: (command) => (command === 'rtb_native_put_b64' ? { error } : undefined) } })
        expectFailedKept(result)
    })

    test('{error: bad} on the assets call and a rejected finish', async () => {
        expectFailedKept(await run({ fake: { before: (command) => (command === 'rtb_native_assets' ? { error: 'bad' } : undefined) } }))
        expectFailedKept(await run({
            fake: { before: (command) => { if (command === 'rtb_native_finish') { throw 'the command failed' } return undefined } },
        }))
    })

    test('an unknown answer or a rejection on a put', async () => {
        expectFailedKept(await run({ fake: { before: (command) => (command === 'rtb_native_put_b64' ? { weird: true } : undefined) } }))
        expectFailedKept(await run({ fake: { before: (command) => { if (command === 'rtb_native_put_b64') { throw 'gone' } return undefined } } }))
    })

    test('{changed} fails the export and names nothing as saved', async () => {
        const result = await run({ fake: { before: (command) => (command === 'rtb_native_assets' ? { changed: KEYS[0] } : undefined) } })
        expectFailedKept(result)
    })

    test('{cancelled} from a put ends the export as cancelled with the file kept', async () => {
        const result = await run({ fake: { before: (command) => (command === 'rtb_native_put_b64' ? { cancelled: true } : undefined) } })
        expect(ended(result)).toMatchObject({ status: 'declined', cause: 'export-cancelled', file: 'kept' })
        expect(result.fake.aborted.length).toBe(1)
    })
})

describe('a refusal at begin or at the open falls back silently (A6)', () => {
    const touchedStates = ['none', 'removed', 'kept'] as const
    const reasons = ['exportBusy', 'busy', 'pending'] as const

    for (const touched of touchedStates) {
        for (const reason of reasons) {
            test(`plain open refused ${reason}/${touched}`, async () => {
                const result = await run({ fake: { before: (command) => (command === 'rtb_native_open_uri' ? { refused: reason, touched } : undefined) } })
                await expectPageRoute(result)
                expect(result.target.touched).toBe(touched === 'kept')
            })
        }
    }

    test('a sealed open refusal falls back with the page seal intact and lets the keyed job go', async () => {
        const result = await run({ password: NATIVE_PASSWORD, fake: { before: (command) => (command === 'rtb_native_open_uri' ? { refused: 'pending', touched: 'none' } : undefined) } })
        await expectPageRoute(result)
        expect(result.fake.begun).not.toBeNull()
        expect(result.fake.aborted.length).toBe(1)
        // The page route sealed the file: it carries the sealed magic, not a zip.
        expect(Buffer.from(result.local.bytes().subarray(0, 4)).toString('hex')).toBe('52544258')
    })

    test.each(['exportBusy', 'busy', 'pending', 'platform', 'bad'])('a sealed begin refused %s falls back and opens nothing natively', async (reason) => {
        const result = await run({ password: NATIVE_PASSWORD, fake: { before: (command) => (command === 'rtb_native_begin' ? { refused: reason, touched: 'none' } : undefined) } })
        await expectPageRoute(result)
        expect(result.fake.count('rtb_native_open_uri')).toBe(0)
    })

    test.each([
        ['an unknown answer', () => ({ weird: 1 })],
        ['a rejection', () => { throw 'unregistered' }],
    ])('a sealed begin with %s falls back to the page route and boots the native side', async (_name, answer) => {
        const result = await run({ password: NATIVE_PASSWORD, fake: { before: (command) => (command === 'rtb_native_begin' ? answer() : undefined) } })
        await expectPageRoute(result)
        expect(result.fake.boots).toBe(1)
    })

    test('the picked output is not a native target: the page route runs and nothing native is asked', async () => {
        const result = await run({ noTarget: true })
        await expectPageRoute(result)
        expect(result.fake.calls).toHaveLength(0)
    })

    test('a page store that is not the Tauri store keeps the page route', async () => {
        const result = await run({ storeIsTauri: false })
        await expectPageRoute(result)
        expect(result.fake.calls).toHaveLength(0)
    })
})

describe('an unknown answer at the open fails with the file kept (I7)', () => {
    test.each([
        ['an unknown answer', () => ({ weird: 1 })],
        ['a rejection', () => { throw 'unregistered' }],
        ['an error', () => ({ error: 'internal' })],
    ])('plain: %s asks Rust to let go through the boot', async (_name, answer) => {
        const result = await run({ fake: { before: (command) => (command === 'rtb_native_open_uri' ? answer() : undefined) } })
        expectFailedKept(result)
        expect(result.fake.boots).toBe(1)
    })

    test('sealed: a rejected open aborts the keyed job by its token', async () => {
        const result = await run({ password: NATIVE_PASSWORD, fake: { before: (command) => { if (command === 'rtb_native_open_uri') { throw 'unregistered' } return undefined } } })
        expectFailedKept(result)
        expect(result.fake.aborted.length).toBe(1)
    })
})

describe('an opener answer that is not a plain job fails closed (I7)', () => {
    test('{cancelled} at the open ends the export as cancelled, with no fallback to the page route', async () => {
        const result = await run({ fake: { before: (command) => (command === 'rtb_native_open_uri' ? { cancelled: true } : undefined) } })
        expect(ended(result)).toMatchObject({ status: 'declined', cause: 'export-cancelled', file: 'kept' })
        expect(result.local.bytes().length).toBe(0)
        expect(result.fake.count('rtb_native_put_b64') + result.fake.count('rtb_native_put_raw') + result.fake.count('rtb_native_assets')).toBe(0)
        expect(result.fake.finished).toBe(false)
    })

    test('sealed: an opener that answers another job than the keyed one fails and sends no byte under that token', async () => {
        const result = await run({
            password: NATIVE_PASSWORD,
            fake: { tweak: (command, reply) => (command === 'rtb_native_open_uri' && typeof reply.job === 'string' ? { ...reply, job: `${reply.job}-other` } : reply) },
        })
        expectFailedKept(result)
        expect(result.fake.count('rtb_native_put_b64') + result.fake.count('rtb_native_put_raw') + result.fake.count('rtb_native_assets')).toBe(0)
        expect(result.fake.finished).toBe(false)
    })
})

describe('what the native copy could not read is named, not failed', () => {
    test('a key the native side cannot read is an unreadable omission and the export saves', async () => {
        const without = { ...FILES }
        delete without[KEYS[2]]
        const result = await run({ nativeFiles: without })
        expect(ended(result).status).toBe('saved')
        const manifest = rtbManifestOf(await readRtbFile(result.bytes()))
        expect(manifest.omitted).toContainEqual({ kind: 'asset', name: KEYS[2].slice('assets/'.length), reason: 'unreadable' })
    })
})

describe('a cancel stops the native export (A7: no Tauri user path, a code-level guard)', () => {
    test('a cancel between batches ends cancelled, the job is aborted and the file is kept', async () => {
        const result = await run({ batchKeys: 2, cancelAt: (event) => event.phase === 'assets' && event.done === 2 })
        expect(ended(result)).toMatchObject({ status: 'declined', cause: 'export-cancelled', file: 'kept' })
        expect(result.fake.aborted.length).toBe(1)
        expect(result.fake.finished).toBe(false)
        // The batches after the cancel were never sent.
        expect(result.fake.assetBatches.length).toBe(1)
    })

    test('a cancel that lands during a native assets call ends cancelled with an abort', async () => {
        const holder = { cancel: () => { } }
        const result = await run({
            holder,
            fake: { before: (command) => { if (command === 'rtb_native_assets') { holder.cancel() } return undefined } },
        })
        expect(ended(result)).toMatchObject({ status: 'declined', cause: 'export-cancelled' })
        expect(result.fake.aborted.length).toBe(1)
    })

    test('an abort that answers stopping is a success of the abort', async () => {
        const result = await run({
            fake: { tweak: (command, reply) => (command === 'rtb_native_abort' ? { ok: true, stopping: true } : reply), before: (command) => (command === 'rtb_native_put_b64' ? { error: 'bad' } : undefined) },
        })
        expectFailedKept(result)
    })
})
