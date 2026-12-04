import { MEASURE } from '../process/memory/measureFlag'
import type { NativeFillTimings } from './store/contract'

/**
 * The asset-save meter of a measurement build: one record per `saveAssetFromBlob` call that reaches route selection
 * (the route taken, why a native attempt fell back, the size, the piece size, the key, the outcome, the elapsed time
 * and the native fill's own timings), and the two localStorage knobs that steer it. It exists only in a measurement
 * build: the caller records only under `if (MEASURE) { try { ... } catch {} }`, so a normal build folds the call away
 * and drops this module and the global name with it. The readers below also read a knob only when `MEASURE` holds,
 * so a normal build never consults storage.
 *
 * Use: in the console of the page, `__risuAssetSaveMeter.last()`, `.all()` and `.reset()`. Builds strip `console.*`,
 * so the global is the only readable output on a device.
 *
 * Knobs (read at each save, never written):
 * - `risu-measure-native-asset`: `off` makes the save skip the native attempt entirely.
 * - `risu-measure-asset-piece`: `4` or `8` sets the page route's piece size to 4 or 8 MiB.
 */

export type AssetSaveRoute = 'native' | 'page' | 'whole'

export interface AssetSaveRecord {
    route: AssetSaveRoute
    /** `forcedOff`, the native fallback reason or `storageFull`; `null` when nothing special happened. */
    reason: string | null
    size: number
    pieceBytes: number | null
    key: string | null
    outcome: 'ok' | 'threw'
    ms: number
    /** The native fill's phase timings; `null` when no native fill answered `ok`. */
    rust: NativeFillTimings | null
}

export interface AssetSaveMeterHandle {
    last(): AssetSaveRecord | null
    all(): AssetSaveRecord[]
    reset(): void
}

const NATIVE_ROUTE_KEY = 'risu-measure-native-asset'
const PIECE_KEY = 'risu-measure-asset-piece'
const RECORD_LIMIT = 1000

//#region knobs

/** `off` only in a measurement build whose storage says `off`; `null` otherwise. */
export function nativeAssetRouteKnob(measure: boolean, raw: string | null): 'off' | null {
    return measure && raw === 'off' ? 'off' : null
}

/** The page route's piece size in bytes a measurement build asks for: `4` gives 4 MiB, `8` gives 8 MiB, anything else `null`. */
export function assetPieceKnob(measure: boolean, raw: string | null): number | null {
    if (!measure) {
        return null
    }
    if (raw === '4') {
        return 4 * 1024 * 1024
    }
    if (raw === '8') {
        return 8 * 1024 * 1024
    }
    return null
}

function readKnob(key: string): string | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage.getItem(key)
    } catch {
        return null
    }
}

/** The route switch of this save: `off` skips the native attempt; always `null` in a normal build. */
export function nativeAssetRouteSwitch(): 'off' | null {
    return MEASURE ? nativeAssetRouteKnob(true, readKnob(NATIVE_ROUTE_KEY)) : null
}

/** The piece-size knob in bytes; always `null` in a normal build. */
export function assetPieceBytesKnob(): number | null {
    return MEASURE ? assetPieceKnob(true, readKnob(PIECE_KEY)) : null
}

//#endregion

const records: AssetSaveRecord[] = []

const handle: AssetSaveMeterHandle = {
    last: () => records.length === 0 ? null : records[records.length - 1],
    all: () => [...records],
    reset: () => { records.length = 0 },
}

/** Puts the meter on `target` as `__risuAssetSaveMeter`; `recordAssetSave` does it on the first record. */
export function installAssetSaveMeter(target: object = globalThis): void {
    ;(target as { __risuAssetSaveMeter?: AssetSaveMeterHandle }).__risuAssetSaveMeter = handle
}

/**
 * Adds one record, installing the global on the first call. The caller guards it with `MEASURE` and a try/catch;
 * the ring keeps the newest 1000.
 */
export function recordAssetSave(record: AssetSaveRecord): void {
    if ((globalThis as { __risuAssetSaveMeter?: AssetSaveMeterHandle }).__risuAssetSaveMeter !== handle) {
        installAssetSaveMeter()
    }
    records.push(record)
    if (records.length > RECORD_LIMIT) {
        records.shift()
    }
}
