/**
 * Runs the real `runRtbExportGuarded` (real busy registry, shell, `writeRtb`, sealing engine) over fake stores, either on
 * the page route or on the native route over `RtbNativeFake`, so a test compares the two. Only the stores, the picked
 * output and the native commands are fake. The calling test file carries the module mocks (they are hoisted per file).
 */
import { vi } from 'vitest'
import type { ExportCancelToken } from 'src/ts/exportCancel'
import { runRtbExportGuarded, type RtbExportDeps, type RtbExportOptions, type RtbExportProgress, type RtbExportResult } from 'src/ts/drive/rtbExport'
import type { RtbNativeDeps, RtbNativeKnob, RtbNativePlatform, RtbNativeTable } from 'src/ts/drive/rtbNative'
import { buildSmall, type Obj } from 'src/ts/storage/tests/store2/codecFixtures'
import { createClock, testEnv } from 'src/ts/storage/tests/store2/commitFixtures'
import { rtbDeps, rtbWorld, type RtbWorld } from 'src/ts/storage/tests/store2/rtbFixtures'
import type { ByteStore } from 'src/ts/storage/store/contract'
import type { AssetReadResult, SizedAssetKey } from 'src/ts/storage/tauriAssetBatch'
import { DelegatingLocalWriter, fakeTarget, RtbNativeFake, type RtbNativeFakeOptions } from './rtbNativeFake'
import { sequenceRandom, VECTOR_INPUT } from './rtb/sealed/sealedReference'

export const NATIVE_PASSWORD = 'rtb-native-pw'
export const NATIVE_CHUNK = 64
export const NATIVE_SEAL_PARAMS = { m: 256, t: 2, chunkSize: NATIVE_CHUNK }

/** A database whose first character references `keys` (store keys with their `assets/` folder), so the closure carries them. */
export function databaseWithAssets(keys: readonly string[]): Obj {
    const db = JSON.parse(JSON.stringify(buildSmall(2))) as Obj
    ;((db.characters as Obj[])[0]).additionalAssets = keys.map((key, index) => [`extra${index}`, key, 'png'])
    return db
}

export function assetWorld(keys: readonly string[]): Promise<RtbWorld> {
    return rtbWorld({ layout: 1, database: databaseWithAssets(keys) })
}

export function onTable(platform: RtbNativePlatform, on: boolean): RtbNativeTable {
    const both = { plain: on, sealed: on }
    return platform === 'android' ? { android: both, desktop: { plain: false, sealed: false } } : { android: { plain: false, sealed: false }, desktop: both }
}

export interface RunOptions {
    world: RtbWorld
    platform?: RtbNativePlatform
    /** The native route is on; false runs the page route with the native seam still present. */
    native: boolean
    password?: string
    /** The page store's files: listed and read by the page route. */
    pageFiles: Readonly<Record<string, Uint8Array>>
    /** Listed by the page but unreadable (the store answers `null` bytes). */
    unreadable?: readonly string[]
    /** What the native side can read; defaults to `pageFiles`. */
    nativeFiles?: Readonly<Record<string, Uint8Array>>
    bufferLimit?: number
    batchKeys?: number
    /** Gives the page a sized listing and a `readBatch` that counts. */
    sized?: boolean
    knob?: RtbNativeKnob
    fake?: Pick<RtbNativeFakeOptions, 'before' | 'tweak'>
    /** The picked output is a page-route-only target (no native target). */
    noTarget?: boolean
    storeIsTauri?: boolean
    cancelAt?: (event: RtbExportProgress) => boolean
    /** Filled with a function that cancels the run's token, for a fake that cancels in the middle of a command. */
    holder?: { cancel: () => void }
    over?: Partial<RtbExportDeps>
}

export interface RunResult {
    result: RtbExportResult
    fake: RtbNativeFake
    local: DelegatingLocalWriter
    target: ReturnType<typeof fakeTarget>
    readBatch: ReturnType<typeof vi.fn>
    invoke: ReturnType<typeof vi.fn>
    /** The finished file: the native job's output when the native route ran, the page route's otherwise. */
    bytes(): Uint8Array
    cancelled(): boolean
}

export async function runBoth(options: RunOptions): Promise<RunResult> {
    const platform = options.platform ?? 'android'
    const local = new DelegatingLocalWriter()
    const target = fakeTarget(platform)
    const fake = new RtbNativeFake({ platform, files: options.nativeFiles ?? options.pageFiles, ...options.fake })
    const invoke = vi.fn(fake.invoke)
    const unreadable = new Set(options.unreadable ?? [])
    const store = {
        list: async (prefix: string) => [...Object.keys(options.pageFiles), ...unreadable].filter((key) => key.startsWith(prefix)),
        read: async (key: string) => ({ bytes: unreadable.has(key) ? null : (options.pageFiles[key] ?? null) }),
    } as unknown as ByteStore
    const readBatch = vi.fn(async (keys: readonly string[]): Promise<AssetReadResult[]> =>
        keys.map((key) => (unreadable.has(key) || options.pageFiles[key] === undefined ? { status: 'missing' as const } : { status: 'ok' as const, bytes: options.pageFiles[key] })))
    const listSized = async (): Promise<SizedAssetKey[] | null> =>
        options.sized === true ? [...Object.keys(options.pageFiles), ...unreadable].map((key) => ({ key, size: options.pageFiles[key]?.length ?? 0 })) : null
    const native: RtbNativeDeps = {
        platform: () => platform,
        knob: () => options.knob ?? null,
        table: onTable(platform, options.native),
        invoke,
        storeIsTauri: async () => options.storeIsTauri ?? true,
        target: () => (options.noTarget === true ? null : target),
    }
    const built = rtbDeps({ backend: await options.world.open(), env: testEnv(createClock(), 5) })
    let token: ExportCancelToken | null = null
    let cancelled = false
    const deps: RtbExportDeps = {
        ...built.deps,
        store: async () => store,
        assets: { listSized, readBatch, readerLimits: {}, pieceSource: async () => null, bufferLimit: options.bufferLimit },
        openWriter: async (session) => {
            local.cancel = session.cancel
            token = session.cancel
            session.writer = local as never
            return local as never
        },
        bufferLimit: options.bufferLimit,
        nativeBatchKeys: options.batchKeys,
        native,
        seal: options.password === undefined
            ? undefined
            : { params: NATIVE_SEAL_PARAMS, random: sequenceRandom([VECTOR_INPUT.master, VECTOR_INPUT.salt, VECTOR_INPUT.wrapNonce, VECTOR_INPUT.fileId]) },
        ...options.over,
    }
    if (options.holder !== undefined) {
        options.holder.cancel = () => token?.cancel()
    }
    const exportOptions: RtbExportOptions = {
        fileName: 'test.rtb',
        password: options.password,
        onProgress: (event) => {
            if (!cancelled && options.cancelAt?.(event) === true) {
                cancelled = true
                token?.cancel()
            }
        },
    }
    const result = await runRtbExportGuarded(deps, exportOptions)
    return {
        result,
        fake,
        local,
        target,
        readBatch,
        invoke,
        bytes: () => (fake.finished ? fake.output() : local.bytes()),
        cancelled: () => cancelled,
    }
}

/** Deterministic bytes: a repeatable pattern of the given length, seeded so two assets differ. */
export function patternBytes(length: number, seed: number): Uint8Array {
    const out = new Uint8Array(length)
    let state = (seed * 2654435761) >>> 0
    for (let i = 0; i < length; i++) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        out[i] = state >>> 24
    }
    return out
}

export function hexKey(index: number): string {
    return `assets/${index.toString(16).padStart(2, '0').repeat(32)}.png`
}
