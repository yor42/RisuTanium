// @vitest-environment node
// The boot purge: deferred past the first paint, guarded by the live-id check, never throwing and never
// loud about an absent store. Runs against the memory double through the real store ops.
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { botPreset } from 'src/ts/storage/database.svelte'
import { createPresetKeepStore, type PresetKeepStore } from '../adapter'
import { schedulePresetKeepBootPurge } from '../bootPurge'
import { DAY_MS, markerKey, pointKey } from '../layout'
import { createMemoryBackend } from '../memory'

function preset(name: string): botPreset {
    return { name, mainPrompt: 'm' } as botPreset
}

function manual(): { run(): void; afterPaint(callback: () => void): void } {
    let pending: (() => void) | null = null
    return {
        afterPaint(callback) {
            pending = callback
        },
        run() {
            pending?.()
        },
    }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

const originalRaf = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame')

function setRaf(value: unknown): void {
    Object.defineProperty(globalThis, 'requestAnimationFrame', { value, configurable: true, writable: true })
}

afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    if (originalRaf) {
        Object.defineProperty(globalThis, 'requestAnimationFrame', originalRaf)
    } else {
        delete (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame
    }
})

describe('deferral', () => {
    test('A3: nothing runs before the paint callback, then the purge gets the live-id set', async () => {
        const store = createPresetKeepStore(createMemoryBackend())
        const purge = vi.spyOn(store, 'purge')
        const getBotPresets = vi.fn(() => [{ id: 'live' }, { id: 'other' }])
        const paint = manual()
        schedulePresetKeepBootPurge({ getBotPresets, now: () => 777, open: async () => store, afterPaint: paint.afterPaint })
        await settle()
        expect(purge).not.toHaveBeenCalled()
        expect(getBotPresets).not.toHaveBeenCalled()
        paint.run()
        await settle()
        expect(purge).toHaveBeenCalledWith({ now: 777, liveIds: new Set(['live', 'other']) })
    })

    test('A3: the default deferral waits for a frame and then a timer', async () => {
        vi.useFakeTimers()
        const frames: (() => void)[] = []
        setRaf((callback: () => void) => frames.push(callback))
        const store = createPresetKeepStore(createMemoryBackend())
        const purge = vi.spyOn(store, 'purge')
        schedulePresetKeepBootPurge({ getBotPresets: () => [], open: async () => store })
        await vi.advanceTimersByTimeAsync(50)
        expect(purge).not.toHaveBeenCalled()
        frames[0]()
        expect(purge).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1)
        expect(purge).toHaveBeenCalledTimes(1)
    })

    test('without requestAnimationFrame a timer alone defers it', async () => {
        vi.useFakeTimers()
        setRaf(undefined)
        const store = createPresetKeepStore(createMemoryBackend())
        const purge = vi.spyOn(store, 'purge')
        schedulePresetKeepBootPurge({ getBotPresets: () => [], open: async () => store })
        expect(purge).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1)
        expect(purge).toHaveBeenCalledTimes(1)
    })
})

describe('guards and failures', () => {
    test.each([[undefined], ['text'], [{ length: 2 }], [null]])('L1: botPresets %j is not an array, so nothing is purged', async (value) => {
        const store = createPresetKeepStore(createMemoryBackend())
        const purge = vi.spyOn(store, 'purge')
        const paint = manual()
        schedulePresetKeepBootPurge({ getBotPresets: () => value, open: async () => store, afterPaint: paint.afterPaint })
        paint.run()
        await settle()
        expect(purge).not.toHaveBeenCalled()
    })

    test('an absent store is silent', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const paint = manual()
        expect(() => schedulePresetKeepBootPurge({ getBotPresets: () => [], open: async () => null, afterPaint: paint.afterPaint })).not.toThrow()
        paint.run()
        await settle()
        expect(warn).not.toHaveBeenCalled()
    })

    test('a purge that rejects, an open that rejects and an afterPaint that throws warn and never throw', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const store = createPresetKeepStore(createMemoryBackend())
        vi.spyOn(store, 'purge').mockRejectedValue(new Error('boom'))
        const paint = manual()
        schedulePresetKeepBootPurge({ getBotPresets: () => [], open: async () => store, afterPaint: paint.afterPaint })
        paint.run()
        await settle()
        expect(warn).toHaveBeenCalledTimes(1)
        const paint2 = manual()
        schedulePresetKeepBootPurge({ getBotPresets: () => [], open: () => Promise.reject(new Error('open')), afterPaint: paint2.afterPaint })
        paint2.run()
        await settle()
        expect(warn).toHaveBeenCalledTimes(2)
        expect(() =>
            schedulePresetKeepBootPurge({
                getBotPresets: () => [],
                afterPaint: () => {
                    throw new Error('no frame')
                },
            }),
        ).not.toThrow()
        expect(warn).toHaveBeenCalledTimes(3)
    })

    test('an unreadable store warns once', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const backend = createMemoryBackend()
        backend.data.set('v1/hdr', '{"v":2,"counter":0}')
        const paint = manual()
        schedulePresetKeepBootPurge({ getBotPresets: () => [], open: async () => createPresetKeepStore(backend), afterPaint: paint.afterPaint })
        paint.run()
        await settle()
        expect(warn).toHaveBeenCalledTimes(1)
    })
})

describe('effect', () => {
    test('an expired marker goes; the points of a live preset stay', async () => {
        const backend = createMemoryBackend()
        const store: PresetKeepStore = createPresetKeepStore(backend)
        await store.trash({ pid: 'live', preset: preset('a'), now: 0 })
        await store.trash({ pid: 'dead', preset: preset('b'), now: 0 })
        await store.capture(
            [{ pid: 'live', kind: 'quiet', name: 'n', slot: preset('a') }, { pid: 'dead', kind: 'quiet', name: 'n', slot: preset('b') }],
            { now: 0, liveIds: new Set(), protect: [] },
        )
        const paint = manual()
        schedulePresetKeepBootPurge({ getBotPresets: () => [{ id: 'live' }], now: () => 31 * DAY_MS, open: async () => store, afterPaint: paint.afterPaint })
        paint.run()
        await settle()
        expect(backend.data.has(markerKey('live'))).toBe(false)
        expect(backend.data.has(markerKey('dead'))).toBe(false)
        expect(backend.data.has(pointKey('live', 1))).toBe(true)
        expect(backend.data.has(pointKey('dead', 2))).toBe(false)
    })
})
