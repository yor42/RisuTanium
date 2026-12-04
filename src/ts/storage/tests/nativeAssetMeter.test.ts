/**
 * The asset-save meter module of a measurement build (`src/ts/storage/nativeAssetMeter.ts`): the knob parsers and
 * readers, the record ring and the lazily installed global. The save integration is tested with `saveAssetFromBlob`.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const flag = vi.hoisted(() => ({ measure: true }))

vi.mock('src/ts/process/memory/measureFlag', () => ({
    get MEASURE() {
        return flag.measure
    },
}))

import {
    assetPieceBytesKnob,
    assetPieceKnob,
    installAssetSaveMeter,
    nativeAssetRouteKnob,
    nativeAssetRouteSwitch,
    recordAssetSave,
    type AssetSaveMeterHandle,
    type AssetSaveRecord,
} from 'src/ts/storage/nativeAssetMeter'

type MeterGlobal = { __risuAssetSaveMeter?: AssetSaveMeterHandle }

function meterOf(): AssetSaveMeterHandle | undefined {
    return (globalThis as MeterGlobal).__risuAssetSaveMeter
}

function record(size: number): AssetSaveRecord {
    return { route: 'page', reason: null, size, pieceBytes: 4194304, key: `assets/${size}.png`, outcome: 'ok', ms: 1, rust: null }
}

beforeEach(() => {
    flag.measure = true
    installAssetSaveMeter()
    meterOf()?.reset()
    delete (globalThis as MeterGlobal).__risuAssetSaveMeter
    localStorage.clear()
})

afterEach(() => {
    vi.restoreAllMocks()
    delete (globalThis as MeterGlobal).__risuAssetSaveMeter
})

describe('knob parsers', () => {
    test('AM1 guard: without measure both parsers answer null whatever the text', () => {
        expect(nativeAssetRouteKnob(false, 'off')).toBeNull()
        expect(assetPieceKnob(false, '8')).toBeNull()
        expect(assetPieceKnob(false, '4')).toBeNull()
    })

    test('AM1 guard: with measure the route knob reads off, and the piece knob reads 4 and 8 as bytes', () => {
        expect(nativeAssetRouteKnob(true, 'off')).toBe('off')
        expect(assetPieceKnob(true, '4')).toBe(4194304)
        expect(assetPieceKnob(true, '8')).toBe(8388608)
    })

    test.each(['on', 'OFF', ' off', '', null])('AM1 guard: the route knob ignores %j', (raw) => {
        expect(nativeAssetRouteKnob(true, raw)).toBeNull()
    })

    test.each(['3', '16', '48', '', ' 8', '8.0', null])('AM1 guard: the piece knob ignores %j', (raw) => {
        expect(assetPieceKnob(true, raw)).toBeNull()
    })
})

describe('knob readers', () => {
    test('AM1 guard: with the flag on the readers follow localStorage; with it off they ignore it', () => {
        localStorage.setItem('risu-measure-native-asset', 'off')
        localStorage.setItem('risu-measure-asset-piece', '8')

        expect(nativeAssetRouteSwitch()).toBe('off')
        expect(assetPieceBytesKnob()).toBe(8388608)

        flag.measure = false
        const read = vi.spyOn(Storage.prototype, 'getItem')

        expect(nativeAssetRouteSwitch()).toBeNull()
        expect(assetPieceBytesKnob()).toBeNull()
        expect(read).not.toHaveBeenCalled()
    })

    test('guard: a storage that throws gives no knob', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('blocked')
        })

        expect(nativeAssetRouteSwitch()).toBeNull()
        expect(assetPieceBytesKnob()).toBeNull()
    })
})

describe('record ring and global', () => {
    test('AM5 guard: the global is absent until the first record, then answers last, all and reset', () => {
        expect(meterOf()).toBeUndefined()

        recordAssetSave(record(1))
        recordAssetSave(record(2))

        const meter = meterOf()
        expect(meter?.last()).toEqual(record(2))
        expect(meter?.all()).toEqual([record(1), record(2)])
        meter?.reset()
        expect(meter?.last()).toBeNull()
        expect(meter?.all()).toEqual([])
    })

    test('AM5 guard: all returns a copy', () => {
        recordAssetSave(record(1))
        const copy = meterOf()?.all() ?? []
        copy.length = 0

        expect(meterOf()?.all()).toHaveLength(1)
    })

    test('AM5 guard: the ring keeps the newest 1000 records', () => {
        for (let i = 0; i < 1005; i++) {
            recordAssetSave(record(i))
        }

        const all = meterOf()?.all() ?? []
        expect(all).toHaveLength(1000)
        expect(all[0].size).toBe(5)
        expect(meterOf()?.last()?.size).toBe(1004)
    })

    test('guard: installAssetSaveMeter puts the handle on the given target and not on globalThis', () => {
        const target: MeterGlobal = {}

        installAssetSaveMeter(target)

        expect(target.__risuAssetSaveMeter?.last()).toBeNull()
        expect(meterOf()).toBeUndefined()
    })

    test('guard: a global deleted after the first record is installed again by the next one', () => {
        recordAssetSave(record(1))
        delete (globalThis as MeterGlobal).__risuAssetSaveMeter

        recordAssetSave(record(2))

        expect(meterOf()?.all().map((item) => item.size)).toEqual([1, 2])
    })
})
