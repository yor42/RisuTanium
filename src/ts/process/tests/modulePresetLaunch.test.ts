/**
 * The module preset boot decision: marker first, launch signal second, marker set before any write. FAKED: the marker store
 * (a Map, or a throwing one) and the result function; the preset format has its own tests.
 */
import { describe, expect, test, vi } from 'vitest'
import {
    MODULE_PRESET_LAUNCH_KEY,
    launchSignalFor,
    pageLaunchMarkerStore,
    runBootModulePreset,
    type LaunchMarkerStore,
} from '../modulePresetLaunch'

function mapStore(initial: Record<string, string> = {}): LaunchMarkerStore & { map: Map<string, string> } {
    const map = new Map<string, string>(Object.entries(initial))
    return {
        map,
        getItem: (key) => map.get(key) ?? null,
        setItem: (key, value) => { map.set(key, value) },
    }
}

function hostOf(list: string[]) {
    return { enabledModules: list }
}

describe('T6: runBootModulePreset', () => {
    test('a launch writes the result and sets the marker', () => {
        const host = hostOf(['a'])
        const store = mapStore()
        const result = vi.fn(() => ['b'])
        expect(runBootModulePreset(host, true, store, 'launch', result)).toBe('written')
        expect(host.enabledModules).toEqual(['b'])
        expect(result).toHaveBeenCalledWith(host, true)
        expect(store.map.get(MODULE_PRESET_LAUNCH_KEY)).toBe('1')
    })

    test('a present marker is a reload: nothing written, result not called', () => {
        const host = hostOf(['a'])
        const result = vi.fn(() => ['b'])
        const store = mapStore({ [MODULE_PRESET_LAUNCH_KEY]: '1' })
        expect(runBootModulePreset(host, false, store, 'launch', result)).toBe('reload')
        expect(host.enabledModules).toEqual(['a'])
        expect(result).not.toHaveBeenCalled()
    })

    test('no default (null result) is none and still sets the marker', () => {
        const host = hostOf(['a'])
        const store = mapStore()
        expect(runBootModulePreset(host, false, store, 'launch', () => null)).toBe('none')
        expect(host.enabledModules).toEqual(['a'])
        expect(store.map.has(MODULE_PRESET_LAUNCH_KEY)).toBe(true)
    })

    test('a missing store writes nothing', () => {
        const host = hostOf(['a'])
        expect(runBootModulePreset(host, false, null, 'launch', () => ['b'])).toBe('no-marker')
        expect(host.enabledModules).toEqual(['a'])
    })

    test('a throwing getItem writes nothing', () => {
        const host = hostOf(['a'])
        const store: LaunchMarkerStore = { getItem: () => { throw new Error('denied') }, setItem: vi.fn() }
        expect(runBootModulePreset(host, false, store, 'launch', () => ['b'])).toBe('no-marker')
        expect(host.enabledModules).toEqual(['a'])
        expect(store.setItem).not.toHaveBeenCalled()
    })

    test('a throwing setItem writes nothing', () => {
        const host = hostOf(['a'])
        const store: LaunchMarkerStore = { getItem: () => null, setItem: () => { throw new Error('quota') } }
        expect(runBootModulePreset(host, false, store, 'launch', () => ['b'])).toBe('no-marker')
        expect(host.enabledModules).toEqual(['a'])
    })

    test.each([['restore'], ['unknown']] as const)('a %s signal writes nothing, sets the marker and does not call the result', (signal) => {
        const host = hostOf(['a'])
        const store = mapStore()
        const result = vi.fn(() => ['b'])
        expect(runBootModulePreset(host, false, store, signal, result)).toBe(signal)
        expect(host.enabledModules).toEqual(['a'])
        expect(store.map.get(MODULE_PRESET_LAUNCH_KEY)).toBe('1')
        expect(result).not.toHaveBeenCalled()
        // The first decision holds for the whole session: a later launch signal finds the marker.
        expect(runBootModulePreset(host, false, store, 'launch', result)).toBe('reload')
        expect(host.enabledModules).toEqual(['a'])
    })

    test('the marker is set before the write', () => {
        const order: string[] = []
        const store: LaunchMarkerStore = { getItem: () => null, setItem: () => { order.push('marker') } }
        const host = {
            get enabledModules() { return ['a'] },
            set enabledModules(_value: string[]) { order.push('write') },
        }
        expect(runBootModulePreset(host, false, store, 'launch', () => ['b'])).toBe('written')
        expect(order).toEqual(['marker', 'write'])
    })
})

describe('T19: launchSignalFor', () => {
    test('other is a launch and calls no reader', () => {
        const android = vi.fn(() => 'restore' as const)
        const desktop = vi.fn(() => 'restore' as const)
        expect(launchSignalFor('other', android, desktop)).toBe('launch')
        expect(android).not.toHaveBeenCalled()
        expect(desktop).not.toHaveBeenCalled()
    })

    test('android and desktop call only their own reader', () => {
        const android = vi.fn(() => 'restore' as const)
        const desktop = vi.fn(() => 'launch' as const)
        expect(launchSignalFor('android', android, desktop)).toBe('restore')
        expect(desktop).not.toHaveBeenCalled()
        expect(launchSignalFor('desktop', android, desktop)).toBe('launch')
        expect(android).toHaveBeenCalledTimes(1)
    })

    test('a throwing reader is unknown', () => {
        const boom = () => { throw new Error('bridge') }
        expect(launchSignalFor('android', boom, () => 'launch')).toBe('unknown')
        expect(launchSignalFor('desktop', () => 'launch', boom)).toBe('unknown')
    })
})

describe('pageLaunchMarkerStore', () => {
    test('is null when sessionStorage cannot be read', () => {
        vi.stubGlobal('sessionStorage', undefined)
        expect(pageLaunchMarkerStore()).toBeNull()
        vi.unstubAllGlobals()
    })
})
