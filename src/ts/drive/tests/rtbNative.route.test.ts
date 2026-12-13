// @vitest-environment node
/**
 * Which route an export takes and what crosses the page boundary on the native one (A1, A10, A13).
 * T1 and T1d are acceptance guards with a same-snapshot baseline: on the page route the same export reads every asset through
 * `readBatch` and sends its bytes through the writer, so "no `readBatch`, no asset byte in any native command, nothing written
 * through the page writer after the open" fails there (the baseline test below); on the native route it holds. This file
 * imports the new route module, so it is not a pre-change reproducer. T12 and T12b are compatibility guards of a new contract: an off cell
 * makes no `rtb_native_*` call, boot included, and the boot is issued only where a cell is on or the knob forces native.
 * Scratch mutants: an off cell routing native (M20), the section still calling `readBatch` (M21), an ungated boot (M42) and
 * a boot gate that ignores `force-native` (M43).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { resetBusyActionsForTest } from 'src/ts/process/memory/busyActions'
import { resetPageStorageModeForTests } from 'src/ts/storage/pageStorageMode'
import type { RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import { parseRtbNativeKnob, rtbNativeAtBoot, rtbNativeCellOn, RTB_NATIVE_ROUTE, type RtbNativeKnob, type RtbNativePlatform } from 'src/ts/drive/rtbNative'
import { assetWorld, hexKey, NATIVE_PASSWORD, onTable, patternBytes, runBoth, type RunResult } from './rtbNativeHarness'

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

// Six assets of distinct, recognisable bodies (one over the local-form limit of 64).
const FILES: Record<string, Uint8Array> = Object.fromEntries([40, 41, 64, 65, 120, 500].map((size, index) => [hexKey(index + 1), patternBytes(size, index + 1)]))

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

function saved(run: RunResult): void {
    expect(run.result.status === 'ended' && run.result.outcome.status).toBe('saved')
}

/** Every byte a native command carried from the page, concatenated. */
function sentToNative(run: RunResult): Buffer {
    const parts: Buffer[] = []
    for (const call of run.fake.calls) {
        if (call.command === 'rtb_native_put_b64') {
            parts.push(Buffer.from((call.args as { data: string }).data, 'base64'))
        } else if (call.command === 'rtb_native_put_raw') {
            parts.push(Buffer.from(call.args as Uint8Array))
        }
    }
    return Buffer.concat(parts)
}

describe.each([
    ['T1: Android (content:// document, base64 put)', 'android', 'rtb_native_put_b64'],
    ['T1d: desktop (path, raw put)', 'desktop', 'rtb_native_put_raw'],
] as const)('%s', (_name, platform, putCommand) => {
    const run = (native: boolean, password?: string) => runBoth({ world, platform, native, password, pageFiles: FILES, bufferLimit: 64, sized: true })

    test('the page route reads every asset through readBatch (the same-snapshot baseline)', async () => {
        const page = await run(false)
        saved(page)
        expect(page.readBatch).toHaveBeenCalled()
        expect(page.fake.calls).toHaveLength(0)
    })

    test('the native route reads no asset on the page and sends none through the writer', async () => {
        const native = await run(true)
        saved(native)
        expect(native.readBatch).not.toHaveBeenCalled()
        // After the open the page writer is never written to: the native writer replaced it.
        expect(native.local.writes).toBe(0)
        expect(native.fake.count(putCommand)).toBeGreaterThan(0)
        expect(native.fake.count(putCommand === 'rtb_native_put_b64' ? 'rtb_native_put_raw' : 'rtb_native_put_b64')).toBe(0)
        expect(native.fake.count('rtb_native_assets')).toBeGreaterThan(0)
        const sent = sentToNative(native)
        for (const body of Object.values(FILES)) {
            expect(sent.indexOf(Buffer.from(body))).toBe(-1)
        }
        // The same listing reaches the native side as keys, in listing order.
        expect(native.fake.assetBatches.flat()).toEqual(Object.keys(FILES))
    })

    test('sealed: the key crosses once, in begin, and never in any other command', async () => {
        const native = await run(true, NATIVE_PASSWORD)
        saved(native)
        expect(native.fake.count('rtb_native_begin')).toBe(1)
        expect(native.readBatch).not.toHaveBeenCalled()
        const keyHex = native.fake.begun?.keyHex ?? ''
        expect(keyHex).toHaveLength(64)
        const keyBase64 = Buffer.from(keyHex, 'hex').toString('base64')
        for (const call of native.fake.calls) {
            if (call.command !== 'rtb_native_begin') {
                expect(JSON.stringify(call.args)).not.toContain(keyBase64)
            }
        }
    })
})

describe('T12: an off cell makes no native call', () => {
    test.each([
        ['android', undefined],
        ['android', 'force-page'],
        ['desktop', undefined],
        ['desktop', 'force-page'],
    ] as const)('%s with the knob %s: both modes run on the page route and call nothing', async (platform, knob) => {
        for (const password of [undefined, NATIVE_PASSWORD]) {
            // The table of `runBoth` is on for `native: true`; an off table (the shipped one) or a page knob must route to the page.
            const result = await runBoth({ world, platform, native: knob === 'force-page', knob, password, pageFiles: FILES, bufferLimit: 64 })
            saved(result)
            expect(result.fake.calls).toHaveLength(0)
        }
    })

    test('the shipped table has every measured cell on', () => {
        for (const platform of ['android', 'desktop'] as const) {
            expect(RTB_NATIVE_ROUTE[platform]).toEqual({ plain: true, sealed: true })
        }
    })

    test('the knob names exactly force-native and force-page, and only in a measurement build', () => {
        expect(parseRtbNativeKnob(true, 'force-native')).toBe('force-native')
        expect(parseRtbNativeKnob(true, 'force-page')).toBe('force-page')
        expect(parseRtbNativeKnob(true, 'Force-Native')).toBeNull()
        expect(parseRtbNativeKnob(true, '')).toBeNull()
        expect(parseRtbNativeKnob(true, null)).toBeNull()
        expect(parseRtbNativeKnob(false, 'force-native')).toBeNull()
    })

    test('the knob outranks the table, and the table decides without a knob', () => {
        const off = onTable('android', false)
        const on = onTable('android', true)
        expect(rtbNativeCellOn(off, 'android', 'plain', null)).toBe(false)
        expect(rtbNativeCellOn(on, 'android', 'sealed', null)).toBe(true)
        expect(rtbNativeCellOn(off, 'android', 'plain', 'force-native')).toBe(true)
        expect(rtbNativeCellOn(on, 'android', 'plain', 'force-page')).toBe(false)
        expect(rtbNativeCellOn(on, 'desktop', 'plain', null)).toBe(false)
    })

    test('the knob can force the native route over an off table', async () => {
        const forced = await runBoth({ world, native: false, knob: 'force-native', pageFiles: FILES, bufferLimit: 64 })
        saved(forced)
        expect(forced.fake.finished).toBe(true)
    })
})

describe('T12 and T12b: the boot is gated', () => {
    function bootDeps(platform: RtbNativePlatform | null, table: ReturnType<typeof onTable>, knob: RtbNativeKnob) {
        const invoke = vi.fn(async () => ({ disposed: false }))
        return { invoke, deps: { platform: () => platform, knob: () => knob, table, invoke } }
    }

    test('with every cell off and no knob, boot invokes nothing', async () => {
        for (const platform of ['android', 'desktop'] as const) {
            const { invoke, deps } = bootDeps(platform, onTable(platform, false), null)
            await rtbNativeAtBoot(deps)
            expect(invoke).not.toHaveBeenCalled()
        }
    })

    test('a cell that is on issues the boot', async () => {
        for (const platform of ['android', 'desktop'] as const) {
            const table = { android: { plain: false, sealed: false }, desktop: { plain: false, sealed: false } }
            table[platform].sealed = true
            const { invoke, deps } = bootDeps(platform, table, null)
            await rtbNativeAtBoot(deps)
            expect(invoke).toHaveBeenCalledTimes(1)
            expect(invoke.mock.calls[0]).toEqual(['rtb_native_boot', {}, undefined])
        }
    })

    test('the force-native knob issues the boot over an off table; force-page over an off table does not', async () => {
        const forced = bootDeps('android', onTable('android', false), 'force-native')
        await rtbNativeAtBoot(forced.deps)
        expect(forced.invoke).toHaveBeenCalledTimes(1)
        const paged = bootDeps('android', onTable('android', false), 'force-page')
        await rtbNativeAtBoot(paged.deps)
        expect(paged.invoke).not.toHaveBeenCalled()
    })

    test('an ineligible platform never boots, even with a cell on or the knob forcing native', async () => {
        const { invoke, deps } = bootDeps(null, onTable('android', true), 'force-native')
        await rtbNativeAtBoot(deps)
        expect(invoke).not.toHaveBeenCalled()
    })

    test('the command leaves before the call yields, and a rejection never escapes', async () => {
        const invoke = vi.fn(async () => { throw 'unregistered' })
        const pending = rtbNativeAtBoot({ platform: () => 'android', knob: () => null, table: onTable('android', true), invoke })
        expect(invoke).toHaveBeenCalledTimes(1)
        await expect(pending).resolves.toBeUndefined()
    })
})
